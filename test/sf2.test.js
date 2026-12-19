import assert from 'node:assert/strict';
import { test } from 'node:test';
import { modulatorValue, readMapping, sf2Layout, sf2ListSize, sf2Zones } from '../tools/sf2.js';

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

// Zones as lists of generators, written as bags, generators and
// modulators. A zone's modulators, if any, are given by its index in
// `modulatorLists`.
function zoneChunks(prefix, zoneLists, modulatorLists = {}) {
  const bags = [];
  const all = [];
  const mods = [];
  zoneLists.forEach((zone, i) => {
    bags.push([all.length, mods.length]);
    all.push(...zone);
    mods.push(...(modulatorLists[i] ?? []));
  });
  bags.push([all.length, mods.length]);
  all.push(gen(0, 0));
  mods.push({ source: 0, destination: 0, amount: 0, amountSource: 0, transform: 0 });
  const bagBytes = records(bags, ([g, m]) => {
    const out = Buffer.alloc(4);
    out.writeUInt16LE(g, 0);
    out.writeUInt16LE(m, 2);
    return out;
  });
  const modBytes = records(mods, (mod) => {
    const out = Buffer.alloc(10);
    out.writeUInt16LE(mod.source, 0);
    out.writeUInt16LE(mod.destination, 2);
    out.writeInt16LE(mod.amount, 4);
    out.writeUInt16LE(mod.amountSource, 6);
    out.writeUInt16LE(mod.transform, 8);
    return out;
  });
  return { bags: chunk(`${prefix}bag`, bagBytes), gens: chunk(`${prefix}gen`, generators(all)), mods: chunk(`${prefix}mod`, modBytes) };
}

// Velocity, linear and rising, to the attack: a modulator as MuseScore
// General's strings have.
const VELOCITY_TO_ATTACK = { source: 0x0002, destination: 34, amount: -1200, amountSource: 0, transform: 0 };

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
    // A global zone tuning the instrument and shaping its volume, then
    // two zones by key.
    [[gen(52, 7), gen(34, 0), gen(36, 1200), gen(37, 300), gen(40, 10)], [range(43, 0, 64), gen(54, 1), gen(53, 0)], [range(43, 65, 127), gen(58, 72), gen(0, 4), gen(53, 0)]],
    [[gen(48, 30), gen(53, 1)]],
  ];
  const presets = [
    { name: 'Flute', program: 73, bank: 0, zones: [[gen(52, 3), gen(34, 1200), gen(41, 0)]] },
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
  // The flute's preset zone shortens the attack with velocity.
  const presetZones = zoneChunks('p', presets.flatMap((preset) => preset.zones), { 0: [VELOCITY_TO_ATTACK] });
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
    chunk('phdr', phdr), presetZones.bags, presetZones.mods, presetZones.gens,
    chunk('inst', inst), instrumentZones.bags, instrumentZones.mods, instrumentZones.gens,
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

test('a zone gives its volume envelope, the preset\'s times added to the instrument\'s', () => {
  const { mapping } = mappingOf(font);
  const [zone] = sf2Zones(mapping, 0, 73, 60, 0);
  // The instrument's attack of 0 timecents, a second, and the preset's
  // 1200 make 1200, which doubles it: 2 s. At velocity 0 its modulator
  // adds nothing.
  assert.equal(zone.envelope.attack, 2);
  assert.equal(zone.envelope.decay, 2);
  assert.equal(zone.envelope.sustain, 30);
  // Times not given are -12000 timecents, about a millisecond.
  assert.ok(Math.abs(zone.envelope.hold - 0.000977) < 1e-6);
  assert.ok(Math.abs(zone.envelope.delay - 0.000977) < 1e-6);
  // Lower keys decay more slowly, by 10 timecents a key below middle C.
  const [low] = sf2Zones(mapping, 0, 73, 48, 100);
  assert.ok(Math.abs(low.envelope.decay - 2 ** (1320 / 1200)) < 1e-9);
});

test('a zone with no envelope of its own sounds at once and holds its level', () => {
  const { mapping } = mappingOf(font);
  const [kick] = sf2Zones(mapping, 128, 0, 36, 100);
  assert.ok(kick.envelope.attack < 0.001);
  assert.equal(kick.envelope.sustain, 0);
  assert.ok(Math.abs(kick.release - 0.000977) < 1e-6);
});

test('a modulator changes the envelope by the velocity, as the preset\'s does the attack', () => {
  const { mapping } = mappingOf(font);
  // At velocity 64, half of 128, the -1200 timecents add -600: the 2 s
  // attack is shortened by half an octave of time.
  const [zone] = sf2Zones(mapping, 0, 73, 60, 64);
  assert.ok(Math.abs(zone.envelope.attack - 2 * 2 ** (-600 / 1200)) < 1e-9);
  // The kit has no modulators.
  const [kick] = sf2Zones(mapping, 128, 0, 36, 64);
  assert.ok(kick.envelope.attack < 0.001);
});

test('a modulator\'s source follows its curve, direction and polarity', () => {
  const mod = (source, amountSource = 0, transform = 0) => ({ source, destination: 34, amount: 1000, amountSource, transform });
  // Velocity, linear: unipolar rising, falling, and bipolar.
  assert.equal(modulatorValue(mod(0x0002), 60, 64), 500);
  assert.equal(modulatorValue(mod(0x0102), 60, 32), 750);
  assert.equal(modulatorValue(mod(0x0202), 60, 32), -500);
  // The key, as a source.
  assert.equal(modulatorValue(mod(0x0003), 64, 100), 500);
  // Concave rises slowly, convex quickly; both reach 1 at the top.
  assert.ok(modulatorValue(mod(0x0402), 60, 64) < 200);
  assert.ok(modulatorValue(mod(0x0802), 60, 64) > 800);
  assert.equal(modulatorValue(mod(0x0402), 60, 127.99), 1000);
  // A switch is off below half way and on above.
  assert.equal(modulatorValue(mod(0x0c02), 60, 32), 0);
  assert.equal(modulatorValue(mod(0x0c02), 60, 100), 1000);
  // No source adds nothing; an amount source scales it.
  assert.equal(modulatorValue(mod(0x0000), 60, 100), 0);
  assert.equal(modulatorValue(mod(0x0002, 0x0003), 64, 64), 250);
  // A controller at its default: volume, CC7, is 100.
  assert.ok(Math.abs(modulatorValue(mod(0x0087), 60, 100) - (1000 * 100) / 128) < 1e-9);
  // The absolute value transform.
  assert.equal(modulatorValue(mod(0x0202, 0, 2), 60, 32), 500);
});
