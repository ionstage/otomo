import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readMapping, sf2Layout, sf2ListSize, sf2Zones } from '../tools/sf2.js';

// A small SoundFont, written as the specification lays it out.

function chunk(id, body) {
  const out = Buffer.alloc(8 + body.length + (body.length % 2));
  out.write(id, 0, 'latin1');
  out.writeUInt32LE(body.length, 4);
  body.copy(out, 8);
  return out;
}

function list(type, chunks) {
  return chunk('LIST', Buffer.concat([Buffer.from(type, 'latin1'), ...chunks]));
}

function name(text) {
  const out = Buffer.alloc(20);
  out.write(text, 'latin1');
  return out;
}

function records(items, write) {
  return Buffer.concat(items.map(write));
}

const gen = (operator, amount) => ({ operator, amount });
const range = (operator, low, high) => ({ operator, range: [low, high] });

function generators(list) {
  return records(list, ({ operator, amount, range: r }) => {
    const out = Buffer.alloc(4);
    out.writeUInt16LE(operator, 0);
    if (r) {
      out.writeUInt8(r[0], 2);
      out.writeUInt8(r[1], 3);
    } else {
      out.writeInt16LE(amount, 2);
    }
    return out;
  });
}

// Zones as lists of generators, written as bags and generators.
function zoneChunks(prefix, zoneLists) {
  const bags = [];
  const all = [];
  for (const zone of zoneLists) {
    bags.push(all.length);
    all.push(...zone);
  }
  bags.push(all.length);
  all.push(gen(0, 0));
  const bagBytes = records(bags, (index) => {
    const out = Buffer.alloc(4);
    out.writeUInt16LE(index, 0);
    return out;
  });
  return { bags: chunk(`${prefix}bag`, bagBytes), gens: chunk(`${prefix}gen`, generators(all)) };
}

function buildSoundFont() {
  // Two samples: a looped one with its root at 60 and a drum hit.
  const samples = [
    { name: 'Flute C4', start: 0, end: 100, loopStart: 20, loopEnd: 80, rate: 22050, pitch: 60, correction: -3 },
    { name: 'Kick', start: 120, end: 200, loopStart: 120, loopEnd: 120, rate: 44100, pitch: 36, correction: 0 },
  ];
  const smpl = Buffer.alloc(220 * 2);
  for (let i = 0; i < 220; i += 1) {
    smpl.writeInt16LE(i, i * 2);
  }
  const instruments = [
    // A global zone tuning the instrument, then two zones by key.
    [[gen(52, 7)], [range(43, 0, 64), gen(54, 1), gen(53, 0)], [range(43, 65, 127), gen(58, 72), gen(0, 4), gen(53, 0)]],
    [[gen(48, 30), gen(53, 1)]],
  ];
  const presets = [
    { name: 'Flute', program: 73, bank: 0, zones: [[gen(52, 3), gen(41, 0)]] },
    { name: 'Kit', program: 0, bank: 128, zones: [[range(43, 36, 36), gen(48, 10), gen(41, 1)]] },
  ];
  const instrumentZones = zoneChunks('i', instruments.flat());
  let bag = 0;
  const inst = records([...instruments.map((zones, i) => ({ text: `Inst ${i}`, zones })), { text: 'EOI', zones: [] }], ({ text, zones }) => {
    const out = Buffer.concat([name(text), Buffer.alloc(2)]);
    out.writeUInt16LE(bag, 20);
    bag += zones.length;
    return out;
  });
  const presetZones = zoneChunks('p', presets.flatMap((preset) => preset.zones));
  bag = 0;
  const phdr = records([...presets, { name: 'EOP', program: 0, bank: 0, zones: [] }], (preset) => {
    const out = Buffer.concat([name(preset.name), Buffer.alloc(18)]);
    out.writeUInt16LE(preset.program, 20);
    out.writeUInt16LE(preset.bank, 22);
    out.writeUInt16LE(bag, 24);
    bag += preset.zones.length;
    return out;
  });
  const shdr = records([...samples, { name: 'EOS', start: 0, end: 0, loopStart: 0, loopEnd: 0, rate: 0, pitch: 0, correction: 0 }], (s) => {
    const out = Buffer.concat([name(s.name), Buffer.alloc(26)]);
    out.writeUInt32LE(s.start, 20);
    out.writeUInt32LE(s.end, 24);
    out.writeUInt32LE(s.loopStart, 28);
    out.writeUInt32LE(s.loopEnd, 32);
    out.writeUInt32LE(s.rate, 36);
    out.writeUInt8(s.pitch, 40);
    out.writeInt8(s.correction, 41);
    out.writeUInt16LE(1, 44);
    return out;
  });
  const info = list('INFO', [chunk('ifil', Buffer.from([2, 0, 1, 0]))]);
  const sdta = list('sdta', [chunk('smpl', smpl)]);
  const pdta = list('pdta', [
    chunk('phdr', phdr), presetZones.bags, chunk('pmod', Buffer.alloc(10)), presetZones.gens,
    chunk('inst', inst), instrumentZones.bags, chunk('imod', Buffer.alloc(10)), instrumentZones.gens,
    chunk('shdr', shdr),
  ]);
  const body = Buffer.concat([Buffer.from('sfbk', 'latin1'), info, sdta, pdta]);
  return chunk('RIFF', body);
}

const font = buildSoundFont();

function mappingOf(bytes) {
  const layout = sf2Layout(bytes.subarray(0, 64));
  const size = sf2ListSize(bytes.subarray(layout.mappingList, layout.mappingList + 12));
  return { layout, mapping: readMapping(bytes.subarray(layout.mappingList + 12, layout.mappingList + 12 + size)) };
}

test('the layout is found from the start of the file alone', () => {
  const { layout } = mappingOf(font);
  // The first sample, 0, then 1, as written.
  assert.equal(font.readInt16LE(layout.samples + 2), 1);
  assert.equal(font.toString('latin1', layout.mappingList + 8, layout.mappingList + 12), 'pdta');
});

test('a file that is not a SoundFont is refused', () => {
  assert.throws(() => sf2Layout(Buffer.from('RIFF\0\0\0\0WAVEfmt ')), /Not a SoundFont/);
});

test('the mapping lists presets, instruments and samples, without their end records', () => {
  const { mapping } = mappingOf(font);
  assert.deepEqual(mapping.presets.map((p) => [p.name, p.bank, p.program]), [['Flute', 0, 73], ['Kit', 128, 0]]);
  assert.equal(mapping.instruments.length, 2);
  assert.deepEqual(mapping.samples.map((s) => s.name), ['Flute C4', 'Kick']);
  assert.equal(mapping.samples[0].pitchCorrection, -3);
});

test('a zone gives its sample, root note, tuning and loop, with the preset\'s tuning added', () => {
  const { mapping } = mappingOf(font);
  const [zone] = sf2Zones(mapping, 0, 73, 60, 100);
  assert.equal(zone.sample.name, 'Flute C4');
  assert.equal(zone.note, 60);
  // The instrument's 7 cents, the preset's 3 and the sample's -3.
  assert.equal(zone.tune, 7);
  assert.deepEqual(zone.loop, [20, 80]);
  assert.equal(zone.start, 0);
});

test('a zone may override the root note and move the start, and is not looped without its mode', () => {
  const { mapping } = mappingOf(font);
  const [zone] = sf2Zones(mapping, 0, 73, 80, 100);
  assert.equal(zone.note, 72);
  assert.equal(zone.start, 4);
  assert.equal(zone.loop, null);
});

test('key ranges of presets and instruments both apply, and attenuations add', () => {
  const { mapping } = mappingOf(font);
  assert.equal(sf2Zones(mapping, 128, 0, 38, 100).length, 0);
  const [kick] = sf2Zones(mapping, 128, 0, 36, 100);
  assert.equal(kick.sample.name, 'Kick');
  assert.equal(kick.attenuation, 4);
  assert.throws(() => sf2Zones(mapping, 0, 1, 60, 100), /No preset/);
});
