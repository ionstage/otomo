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
  modLfoToPitch: 5,
  vibLfoToPitch: 6,
  modEnvToPitch: 7,
  initialFilterFc: 8,
  initialFilterQ: 9,
  modLfoToFilterFc: 10,
  modEnvToFilterFc: 11,
  endAddrsCoarseOffset: 12,
  modLfoToVolume: 13,
  pan: 17,
  delayModLFO: 21,
  freqModLFO: 22,
  delayVibLFO: 23,
  freqVibLFO: 24,
  delayModEnv: 25,
  attackModEnv: 26,
  holdModEnv: 27,
  decayModEnv: 28,
  sustainModEnv: 29,
  releaseModEnv: 30,
  keynumToModEnvHold: 31,
  keynumToModEnvDecay: 32,
  delayVolEnv: 33,
  attackVolEnv: 34,
  holdVolEnv: 35,
  decayVolEnv: 36,
  sustainVolEnv: 37,
  releaseVolEnv: 38,
  keynumToVolEnvHold: 39,
  keynumToVolEnvDecay: 40,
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
  scaleTuning: 56,
  overridingRootKey: 58,
};

const RANGE_GENERATORS = new Set([GEN.keyRange, GEN.velRange]);
const UNSIGNED_GENERATORS = new Set([GEN.instrument, GEN.sampleID, GEN.sampleModes]);

// The generators that shape the sound as it plays: the filter, the
// modulation envelope, the two LFOs and the volume envelope. A preset's
// are added to an instrument's, and modulators add to them.
const SHAPING = [
  GEN.modLfoToPitch, GEN.vibLfoToPitch, GEN.modEnvToPitch, GEN.initialFilterFc, GEN.initialFilterQ, GEN.modLfoToFilterFc,
  GEN.modEnvToFilterFc, GEN.modLfoToVolume, GEN.delayModLFO, GEN.freqModLFO, GEN.delayVibLFO, GEN.freqVibLFO,
  GEN.delayModEnv, GEN.attackModEnv, GEN.holdModEnv, GEN.decayModEnv, GEN.sustainModEnv, GEN.releaseModEnv,
  GEN.keynumToModEnvHold, GEN.keynumToModEnvDecay,
  GEN.delayVolEnv, GEN.attackVolEnv, GEN.holdVolEnv, GEN.decayVolEnv, GEN.sustainVolEnv, GEN.releaseVolEnv,
  GEN.keynumToVolEnvHold, GEN.keynumToVolEnvDecay,
];

// The preset generators that are added to an instrument's. Addresses, the
// sample modes and the root key are only set by instruments.
const ADDITIVE = [GEN.pan, ...SHAPING, GEN.initialAttenuation, GEN.coarseTune, GEN.fineTune];

// Envelope and LFO times default to -12000 timecents, about a
// millisecond, and the filter's cutoff to 13500 cents, about 20 kHz, which
// leaves it open; every other generator read defaults to 0.
const DEFAULT_TIME = -12000;
const TIMES = new Set([
  GEN.delayVolEnv, GEN.attackVolEnv, GEN.holdVolEnv, GEN.decayVolEnv, GEN.releaseVolEnv,
  GEN.delayModEnv, GEN.attackModEnv, GEN.holdModEnv, GEN.decayModEnv, GEN.releaseModEnv,
  GEN.delayModLFO, GEN.delayVibLFO,
]);
const DEFAULT_CUTOFF = 13500;

function defaultOf(operator) {
  if (TIMES.has(operator)) {
    return DEFAULT_TIME;
  }
  return operator === GEN.initialFilterFc ? DEFAULT_CUTOFF : 0;
}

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
  const bag = (at) => ({ generator: view.getUint16(at, true), modulator: view.getUint16(at + 2, true) });
  // A file may have no modulators at all.
  const readModulators = (id) => (chunks[id] ? read(id, 10, (at) => modulator(view, at)) : []);
  const presetBags = read('pbag', 4, bag);
  const presetGenerators = { generators: read('pgen', 4, (at) => generator(view, at)), modulators: readModulators('pmod') };
  const instruments = read('inst', 22, (at) => ({ name: text(view, at, 20), bag: view.getUint16(at + 20, true) }));
  const instrumentBags = read('ibag', 4, bag);
  const instrumentGenerators = { generators: read('igen', 4, (at) => generator(view, at)), modulators: readModulators('imod') };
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

function modulator(view, at) {
  return {
    source: view.getUint16(at, true),
    destination: view.getUint16(at + 2, true),
    amount: view.getInt16(at + 4, true),
    amountSource: view.getUint16(at + 6, true),
    transform: view.getUint16(at + 8, true),
  };
}

// Each zone as a map from generator to amount, with its modulators as
// `modulators`.
function zones(bags, { generators, modulators }, first, last) {
  const out = [];
  for (let i = first; i < last; i += 1) {
    const zone = new Map();
    for (let g = bags[i].generator; g < bags[i + 1].generator; g += 1) {
      zone.set(generators[g].operator, generators[g].amount);
    }
    // The last record of pmod and imod only marks the end.
    zone.modulators = modulators.slice(bags[i].modulator, bags[i + 1].modulator).filter((m) => m.destination !== 0 || m.source !== 0);
    out.push(zone);
  }
  return out;
}

// --- Modulators ---

// The generators modulators are applied to: those that shape the sound
// and the attenuation. Pan, reverb, chorus and tuning are not, as the
// recordings are mono, the game has its own reverb, and the pitch wheel
// rests in the middle.
const MODULATED = new Set([...SHAPING, GEN.initialAttenuation]);

// FluidSynth's default modulators, as MuseScore plays SoundFonts with it,
// those that reach the generators above: velocity and the volume and
// expression controllers to the attenuation, velocity to the filter's
// cutoff (with a switch, as FluidSynth has it), and channel pressure and
// the modulation wheel to vibrato. An instrument's modulator that is the
// same but for its amount replaces one of these.
const DEFAULT_MODULATORS = [
  { source: 0x0502, destination: GEN.initialAttenuation, amount: 960, amountSource: 0, transform: 0 },
  { source: 0x0102, destination: GEN.initialFilterFc, amount: -2400, amountSource: 0x0c02, transform: 0 },
  { source: 0x000d, destination: GEN.vibLfoToPitch, amount: 50, amountSource: 0, transform: 0 },
  { source: 0x0081, destination: GEN.vibLfoToPitch, amount: 50, amountSource: 0, transform: 0 },
  { source: 0x0587, destination: GEN.initialAttenuation, amount: 960, amountSource: 0, transform: 0 },
  { source: 0x058b, destination: GEN.initialAttenuation, amount: 960, amountSource: 0, transform: 0 },
];

// Controllers at their defaults, as a song starts: volume 100, pan in the
// middle, expression full, the pitch wheel centred with a range of 2.
const CONTROLLER_DEFAULTS = { 7: 100, 10: 64, 11: 127 };

// FluidSynth's concave curve, from 0 to 1 over 0 to 127.
function concave(value) {
  if (value <= 0) {
    return 0;
  }
  if (value >= 127) {
    return 1;
  }
  return Math.min(1, Math.max(0, (-400 / 960) * Math.log10((127 - value) / 127)));
}

function convex(value) {
  return 1 - concave(127 - value);
}

// A modulator's source, from 0 to 1 (or -1 to 1 if bipolar), for a key and
// velocity, by its curve, direction and polarity, as the specification
// and FluidSynth have them. `null` is a source of none.
function sourceValue(source, key, velocity) {
  const index = source & 127;
  const isController = (source & 128) !== 0;
  let raw;
  let range = 128;
  if (isController) {
    raw = CONTROLLER_DEFAULTS[index] ?? 0;
  } else if (index === 0) {
    return null;
  } else if (index === 2) {
    raw = velocity;
  } else if (index === 3) {
    raw = key;
  } else if (index === 14) {
    raw = 8192;
    range = 16384;
  } else if (index === 16) {
    raw = 2;
  } else {
    raw = 0;
  }
  const x = raw / range;
  const negative = (source & 256) !== 0;
  const bipolar = (source & 512) !== 0;
  const type = source >> 10;
  const curve = type === 1 ? concave : type === 2 ? convex : null;
  if (type === 3) {
    const on = x >= 0.5;
    const value = negative ? !on : on;
    return bipolar ? (value ? 1 : -1) : value ? 1 : 0;
  }
  if (!curve) {
    const value = negative ? 1 - x : x;
    return bipolar ? 2 * value - 1 : value;
  }
  if (!bipolar) {
    return negative ? curve(127 - 127 * x) : curve(127 * x);
  }
  const up = x > 0.5 ? curve(2 * 127 * (x - 0.5)) : -curve(127 - 2 * 127 * x);
  return negative ? -up : up;
}

// What a modulator adds to its destination for a key and velocity: its
// amount times its source, times its amount source if it has one. A
// modulator whose source is none adds nothing.
export function modulatorValue(mod, key, velocity) {
  const value = sourceValue(mod.source, key, velocity);
  if (value === null) {
    return 0;
  }
  const scale = sourceValue(mod.amountSource, key, velocity);
  // Only a linear transform is defined; the absolute value is the other.
  const out = mod.amount * value * (scale === null ? 1 : scale);
  return mod.transform === 2 ? Math.abs(out) : out;
}

// Modulators with others they override, one replacing another that is the
// same but for its amount, as FluidSynth compares them: by their sources
// and destination.
function mergeModulators(under, over) {
  const same = (a, b) => a.source === b.source && a.destination === b.destination && a.amountSource === b.amountSource;
  return [...under.filter((u) => !over.some((o) => same(u, o))), ...over];
}

// The modulators' amounts added to the generators they reach: the
// instrument's, and the preset's on top of them. What they add to the
// attenuation is returned, in centibels, rather than added, as FluidSynth
// takes only 0.4 of the attenuation generator but all of what modulators
// add (see sf2Layers in tools/prepare-sounds.js).
function applyModulators(zone, modulators, key, velocity) {
  let attenuation = 0;
  for (const mod of modulators) {
    if (!MODULATED.has(mod.destination)) {
      continue;
    }
    const value = modulatorValue(mod, key, velocity);
    if (mod.destination === GEN.initialAttenuation) {
      attenuation += value;
    } else {
      zone.set(mod.destination, (zone.get(mod.destination) ?? defaultOf(mod.destination)) + value);
    }
  }
  return attenuation;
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
// recording's start (or null), attenuation in dB and what modulators add
// to it, pan from -0.5 to 0.5, release in seconds, volume envelope (see
// volumeEnvelope) and shaping (see shaping), as the preset and instrument
// zones combine them, with what their modulators, and FluidSynth's
// default ones, add for the key and velocity.
export function sf2Zones(mapping, bank, program, key, velocity) {
  const preset = mapping.presets.find((p) => p.bank === bank && p.program === program);
  if (!preset) {
    throw new Error(`No preset ${bank}:${program}.`);
  }
  const out = [];
  const presetZones = splitGlobal(preset.zones, GEN.instrument);
  for (const presetLocal of presetZones.local) {
    const presetZone = new Map([...presetZones.global, ...presetLocal]);
    const presetModulators = mergeModulators(presetZones.global.modulators ?? [], presetLocal.modulators ?? []);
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
      const instrumentModulators = mergeModulators(
        DEFAULT_MODULATORS,
        mergeModulators(instrumentZones.global.modulators ?? [], instrumentLocal.modulators ?? []),
      );
      let modulatedAttenuation = applyModulators(zone, instrumentModulators, key, velocity);
      for (const operator of ADDITIVE) {
        if (presetZone.has(operator)) {
          const base = zone.get(operator) ?? defaultOf(operator);
          zone.set(operator, base + presetZone.get(operator));
        }
      }
      modulatedAttenuation += applyModulators(zone, presetModulators, key, velocity);
      out.push({ ...resolveZone(mapping, zone, key), modulatedAttenuation: modulatedAttenuation / 10 });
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
    // Cents a key moves the pitch, 100 unless the zone says.
    scaleTuning: zone.has(GEN.scaleTuning) ? zone.get(GEN.scaleTuning) : 100,
    attenuation: get(GEN.initialAttenuation) / 10,
    pan: Math.max(-500, Math.min(500, get(GEN.pan))) / 1000,
    release: seconds(zone.get(GEN.releaseVolEnv)),
    envelope: volumeEnvelope(zone, key),
    shaping: shaping(zone, key),
    key,
  };
}

// How the sound is shaped as it plays, besides its volume envelope: a
// low-pass filter, with its cutoff in absolute cents (8.176 Hz at 0) and
// its resonance in centibels; the modulation envelope, which moves the
// filter and the pitch; and the modulation LFO, which moves the pitch,
// the filter and the volume, and the vibrato LFO, the pitch. Pitch and
// cutoff changes are in cents at the envelope's or LFO's peak, the
// volume's in centibels.
function shaping(zone, key) {
  const get = (operator) => zone.get(operator) ?? defaultOf(operator);
  const hertz = (cents) => 8.176 * 2 ** (cents / 1200);
  return {
    filter: { cutoff: get(GEN.initialFilterFc), resonance: get(GEN.initialFilterQ) },
    modEnvelope: {
      delay: seconds(get(GEN.delayModEnv)),
      attack: seconds(get(GEN.attackModEnv)),
      hold: seconds(get(GEN.holdModEnv) + get(GEN.keynumToModEnvHold) * (60 - key)),
      decay: seconds(get(GEN.decayModEnv) + get(GEN.keynumToModEnvDecay) * (60 - key)),
      // The level it falls to, from 1 at its peak.
      sustain: 1 - Math.max(0, Math.min(1000, get(GEN.sustainModEnv))) / 1000,
      toPitch: get(GEN.modEnvToPitch),
      toFilter: get(GEN.modEnvToFilterFc),
    },
    modLfo: {
      delay: seconds(get(GEN.delayModLFO)),
      frequency: hertz(get(GEN.freqModLFO)),
      toPitch: get(GEN.modLfoToPitch),
      toFilter: get(GEN.modLfoToFilterFc),
      toVolume: get(GEN.modLfoToVolume),
    },
    vibLfo: {
      delay: seconds(get(GEN.delayVibLFO)),
      frequency: hertz(get(GEN.freqVibLFO)),
      toPitch: get(GEN.vibLfoToPitch),
    },
  };
}

// Timecents as seconds.
function seconds(timecents = DEFAULT_TIME) {
  return 2 ** (timecents / 1200);
}

// A zone's volume envelope before its release: a delay, an attack rising
// in amplitude from silence, a hold at full level, and a decay falling in
// dB towards the sustain level, `decay` being the time it takes to fall by
// 100 dB, as the specification has it. The sustain is in dB below full
// level, at most 100. A key's hold and decay are lengthened or shortened
// by the keynumTo generators, from middle C.
function volumeEnvelope(zone, key) {
  const get = (operator) => zone.get(operator) ?? defaultOf(operator);
  return {
    delay: seconds(get(GEN.delayVolEnv)),
    attack: seconds(get(GEN.attackVolEnv)),
    hold: seconds(get(GEN.holdVolEnv) + get(GEN.keynumToVolEnvHold) * (60 - key)),
    decay: seconds(get(GEN.decayVolEnv) + get(GEN.keynumToVolEnvDecay) * (60 - key)),
    sustain: Math.max(0, Math.min(1000, get(GEN.sustainVolEnv))) / 10,
  };
}
