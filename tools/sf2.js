// Reading SoundFont 2 files: where the recordings and the mapping are, and
// which recordings a preset plays for a key and velocity, with their root
// notes, tuning and loops. Only what preparing sounds needs is read (see
// docs/sounds-plan.md). Pure: it reads bytes it is given, so a large file
// can be fetched in pieces.

// The generators read, by number, from the SoundFont 2.04 specification.
const GEN = {
  startAddrsOffset: 0,
  endAddrsOffset: 1,
  startloopAddrsOffset: 2,
  endloopAddrsOffset: 3,
  startAddrsCoarseOffset: 4,
  endAddrsCoarseOffset: 12,
  pan: 17,
  releaseVolEnv: 38,
  instrument: 41,
  keyRange: 43,
  velRange: 44,
  startloopAddrsCoarseOffset: 45,
  initialAttenuation: 48,
  endloopAddrsCoarseOffset: 50,
  coarseTune: 51,
  fineTune: 52,
  sampleID: 53,
  sampleModes: 54,
  overridingRootKey: 58,
};

const RANGE_GENERATORS = new Set([GEN.keyRange, GEN.velRange]);
const UNSIGNED_GENERATORS = new Set([GEN.instrument, GEN.sampleID, GEN.sampleModes]);

// The preset generators that are added to an instrument's. Addresses, the
// sample modes and the root key are only set by instruments.
const ADDITIVE = [GEN.pan, GEN.releaseVolEnv, GEN.initialAttenuation, GEN.coarseTune, GEN.fineTune];

const DEFAULT_RELEASE = -12000;

function text(view, offset, length) {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    const code = view.getUint8(offset + i);
    if (code === 0) {
      break;
    }
    out += String.fromCharCode(code);
  }
  return out;
}

function viewOf(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

// Where the sample data and the mapping's list are, from the start of the
// file: enough bytes to hold the RIFF header, the INFO list and the headers
// of the sdta list. `samples` is the 16-bit samples' offset in bytes and
// `mappingList` the offset of the pdta list, which follows sdta.
export function sf2Layout(bytes) {
  const view = viewOf(bytes);
  if (text(view, 0, 4) !== 'RIFF' || text(view, 8, 4) !== 'sfbk') {
    throw new Error('Not a SoundFont 2 file.');
  }
  let offset = 12;
  while (offset + 20 <= bytes.byteLength) {
    const id = text(view, offset, 4);
    const size = view.getUint32(offset + 4, true);
    if (id !== 'LIST') {
      throw new Error(`Unexpected chunk ${id}.`);
    }
    if (text(view, offset + 8, 4) === 'sdta') {
      if (text(view, offset + 12, 4) !== 'smpl') {
        throw new Error('The sample data does not start with smpl.');
      }
      return { samples: offset + 20, mappingList: offset + 8 + size + (size % 2) };
    }
    offset += 8 + size + (size % 2);
  }
  throw new Error('The sample data was not found in the bytes given.');
}

// The pdta list's size, from its 12-byte list header.
export function sf2ListSize(bytes) {
  const view = viewOf(bytes);
  if (text(view, 0, 4) !== 'LIST' || text(view, 8, 4) !== 'pdta') {
    throw new Error('Not the pdta list.');
  }
  return view.getUint32(4, true) - 4;
}

function records(view, offset, size, length, read) {
  const out = [];
  for (let at = offset; at + length <= offset + size; at += length) {
    out.push(read(at));
  }
  return out;
}

function generator(view, at) {
  const operator = view.getUint16(at, true);
  if (RANGE_GENERATORS.has(operator)) {
    return { operator, amount: [view.getUint8(at + 2), view.getUint8(at + 3)] };
  }
  const amount = UNSIGNED_GENERATORS.has(operator) ? view.getUint16(at + 2, true) : view.getInt16(at + 2, true);
  return { operator, amount };
}

// The mapping: the pdta list's contents, without its list header.
export function readMapping(bytes) {
  const view = viewOf(bytes);
  const chunks = {};
  let offset = 0;
  while (offset + 8 <= bytes.byteLength) {
    const id = text(view, offset, 4);
    const size = view.getUint32(offset + 4, true);
    chunks[id] = { offset: offset + 8, size };
    offset += 8 + size + (size % 2);
  }
  for (const id of ['phdr', 'pbag', 'pgen', 'inst', 'ibag', 'igen', 'shdr']) {
    if (!chunks[id]) {
      throw new Error(`The mapping has no ${id}.`);
    }
  }
  const read = (id, length, fn) => records(view, chunks[id].offset, chunks[id].size, length, fn);
  const presets = read('phdr', 38, (at) => ({
    name: text(view, at, 20),
    program: view.getUint16(at + 20, true),
    bank: view.getUint16(at + 22, true),
    bag: view.getUint16(at + 24, true),
  }));
  const bag = (at) => view.getUint16(at, true);
  const presetBags = read('pbag', 4, bag);
  const presetGenerators = read('pgen', 4, (at) => generator(view, at));
  const instruments = read('inst', 22, (at) => ({ name: text(view, at, 20), bag: view.getUint16(at + 20, true) }));
  const instrumentBags = read('ibag', 4, bag);
  const instrumentGenerators = read('igen', 4, (at) => generator(view, at));
  const samples = read('shdr', 46, (at) => ({
    name: text(view, at, 20),
    start: view.getUint32(at + 20, true),
    end: view.getUint32(at + 24, true),
    loopStart: view.getUint32(at + 28, true),
    loopEnd: view.getUint32(at + 32, true),
    rate: view.getUint32(at + 36, true),
    originalPitch: view.getUint8(at + 40),
    pitchCorrection: view.getInt8(at + 41),
    link: view.getUint16(at + 42, true),
    type: view.getUint16(at + 44, true),
  }));
  // The last record of phdr, inst and shdr only marks the end.
  return {
    presets: presets.slice(0, -1).map((preset, i) => ({
      ...preset,
      zones: zones(presetBags, presetGenerators, preset.bag, presets[i + 1].bag),
    })),
    instruments: instruments.slice(0, -1).map((instrument, i) => ({
      ...instrument,
      zones: zones(instrumentBags, instrumentGenerators, instrument.bag, instruments[i + 1].bag),
    })),
    samples: samples.slice(0, -1),
  };
}

// Each zone as a map from generator to amount.
function zones(bags, generators, first, last) {
  const out = [];
  for (let i = first; i < last; i += 1) {
    const zone = new Map();
    for (let g = bags[i]; g < bags[i + 1]; g += 1) {
      zone.set(generators[g].operator, generators[g].amount);
    }
    out.push(zone);
  }
  return out;
}

// A list's zones split into its global zone, which has no instrument or
// sample, and the rest.
function splitGlobal(list, key) {
  if (list.length > 0 && !list[0].has(key)) {
    return { global: list[0], local: list.slice(1) };
  }
  return { global: new Map(), local: list.filter((zone) => zone.has(key)) };
}

function inRange(range, value) {
  return !range || (value >= range[0] && value <= range[1]);
}

// The recordings a preset plays for a key and velocity. Each has its
// sample header, root note, tuning in cents, loop in frames from the
// recording's start (or null), attenuation in dB, pan from -0.5 to 0.5 and
// release in seconds, as the preset and instrument zones combine them.
export function sf2Zones(mapping, bank, program, key, velocity) {
  const preset = mapping.presets.find((p) => p.bank === bank && p.program === program);
  if (!preset) {
    throw new Error(`No preset ${bank}:${program}.`);
  }
  const out = [];
  const presetZones = splitGlobal(preset.zones, GEN.instrument);
  for (const presetLocal of presetZones.local) {
    const presetZone = new Map([...presetZones.global, ...presetLocal]);
    if (!inRange(presetZone.get(GEN.keyRange), key) || !inRange(presetZone.get(GEN.velRange), velocity)) {
      continue;
    }
    const instrument = mapping.instruments[presetZone.get(GEN.instrument)];
    const instrumentZones = splitGlobal(instrument.zones, GEN.sampleID);
    for (const instrumentLocal of instrumentZones.local) {
      const zone = new Map([...instrumentZones.global, ...instrumentLocal]);
      if (!inRange(zone.get(GEN.keyRange), key) || !inRange(zone.get(GEN.velRange), velocity)) {
        continue;
      }
      for (const operator of ADDITIVE) {
        if (presetZone.has(operator)) {
          const base = zone.get(operator) ?? (operator === GEN.releaseVolEnv ? DEFAULT_RELEASE : 0);
          zone.set(operator, base + presetZone.get(operator));
        }
      }
      out.push(resolveZone(mapping, zone, key));
    }
  }
  return out;
}

function resolveZone(mapping, zone, key) {
  const sample = mapping.samples[zone.get(GEN.sampleID)];
  const get = (operator) => zone.get(operator) ?? 0;
  const start = sample.start + get(GEN.startAddrsOffset) + get(GEN.startAddrsCoarseOffset) * 32768;
  const end = sample.end + get(GEN.endAddrsOffset) + get(GEN.endAddrsCoarseOffset) * 32768;
  const loopStart = sample.loopStart + get(GEN.startloopAddrsOffset) + get(GEN.startloopAddrsCoarseOffset) * 32768;
  const loopEnd = sample.loopEnd + get(GEN.endloopAddrsOffset) + get(GEN.endloopAddrsCoarseOffset) * 32768;
  const modes = get(GEN.sampleModes) & 3;
  const looped = (modes === 1 || modes === 3) && loopEnd > loopStart;
  const root = zone.has(GEN.overridingRootKey) && zone.get(GEN.overridingRootKey) >= 0
    ? zone.get(GEN.overridingRootKey)
    : sample.originalPitch === 255 ? 60 : sample.originalPitch;
  return {
    sample,
    start,
    end,
    loop: looped ? [loopStart - start, loopEnd - start] : null,
    note: root,
    tune: get(GEN.coarseTune) * 100 + get(GEN.fineTune) + sample.pitchCorrection,
    attenuation: get(GEN.initialAttenuation) / 10,
    pan: Math.max(-500, Math.min(500, get(GEN.pan))) / 1000,
    release: 2 ** ((zone.get(GEN.releaseVolEnv) ?? DEFAULT_RELEASE) / 1200),
    key,
  };
}
