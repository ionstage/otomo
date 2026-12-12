import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  attributionList, chooseLoop, chooseRecordings, crossfadeLoop, cut, describeInstrument, drumGains, estimatePitch, mixLayers,
  hashedName, instrumentList, noteFileName, noteFromName, recordingGains, soundBounds, steadyPart, unrollLoop,
} from '../tools/sound-prep.js';

const RATE = 44100;

function sine(frequency, seconds, level = 0.5) {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = level * Math.sin((2 * Math.PI * frequency * i) / RATE);
  }
  return out;
}

test('note names are read with C4 as 60, and can be shifted by an octave', () => {
  assert.equal(noteFromName('C4'), 60);
  assert.equal(noteFromName('F#2'), 42);
  assert.equal(noteFromName('Db4'), 61);
  assert.equal(noteFromName('A3', 12), 69);
  assert.throws(() => noteFromName('H2'));
});

test('file names say the note', () => {
  assert.equal(noteFileName(60), 'c4');
  assert.equal(noteFileName(61), 'cs4');
  assert.equal(noteFileName(21), 'a0');
});

test('a recording every three semitones is kept, the nearest for each note', () => {
  const recordings = [];
  for (let note = 21; note <= 108; note += 1) {
    recordings.push({ note });
  }
  const chosen = chooseRecordings(recordings, [21, 108], 3);
  assert.equal(chosen[0].note, 21);
  assert.equal(chosen[1].note, 24);
  // The highest note is always covered.
  assert.equal(chosen[chosen.length - 1].note, 108);
  assert.equal(chosen.length, 30);
});

test('a recording chosen for several notes is kept once, and of two as near the lower is taken', () => {
  const recordings = [{ note: 60 }, { note: 66 }];
  assert.deepEqual(chooseRecordings(recordings, [57, 66], 3).map((r) => r.note), [60, 66]);
  assert.deepEqual(chooseRecordings([{ note: 62 }, { note: 64 }], [63, 63], 3).map((r) => r.note), [62]);
});

test('a recording for its own notes, as a section of strings, is preferred for them', () => {
  const recordings = [
    { note: 48, low: 36, high: 50 },
    { note: 52, low: 51, high: 60 },
  ];
  // 51 is nearer the first recording, but the second is for it.
  assert.deepEqual(chooseRecordings(recordings, [51, 51], 3).map((r) => r.note), [52]);
});

test('where two sections have the same note, the one whose range holds it is kept', () => {
  const viola = { note: 59, low: 48, high: 59 };
  const violin = { note: 59, low: 60, high: 61 };
  assert.deepEqual(chooseRecordings([viola, violin], [57, 61], 3), [viola]);
});

test('the sound\'s bounds leave out silence, keeping a lead before the start', () => {
  const samples = new Float32Array(1000);
  samples.fill(0.5, 100, 900);
  assert.deepEqual(soundBounds(samples, { lead: 10 }), { start: 90, end: 900 });
});

test('cutting fades in and out', () => {
  const out = cut(new Float32Array(10).fill(1), 0, 10, { fadeIn: 2, fadeOut: 2 });
  assert.deepEqual([...out], [0, 0.5, 1, 1, 1, 1, 1, 1, 0.5, 0]);
});

test('a crossfaded loop ends where it starts, so jumping back is smooth', () => {
  const samples = sine(441, 1);
  const fade = 1000;
  const out = crossfadeLoop(samples, 10000, 30123, fade);
  assert.equal(out.length, 30123);
  // The last sample flows into the loop's start as the one before it did.
  const step = out[10000] - out[9999];
  assert.ok(Math.abs(out[10000] - out[30122] - step) < 0.01);
  assert.throws(() => crossfadeLoop(samples, 500, 30000, fade), /room/);
});

test('a loop is chosen in the steady part, at rising zero crossings', () => {
  const samples = sine(441, 2);
  const { start, end } = chooseLoop(samples, RATE, { from: 5000, to: 60000 });
  assert.ok(samples[start - 1] < 0 && samples[start] >= 0);
  assert.ok(samples[end - 1] < 0 && samples[end] >= 0);
  assert.throws(() => chooseLoop(samples, RATE, { from: 5000, to: 6000 }), /too short/);
});

test('a loop that repeats a known period is a whole number of them', () => {
  const samples = sine(441, 2);
  const period = RATE / 441;
  const { start, end } = chooseLoop(samples, RATE, { from: 5000, to: 60000, period });
  const repeats = (end - start) / period;
  assert.ok(Math.abs(repeats - Math.round(repeats)) < 0.05);
});

test('the steady part starts after the attack and ends before the release', () => {
  const samples = new Float32Array(RATE * 3);
  const tone = sine(220, 3);
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / RATE;
    const level = t < 0.2 ? t / 0.2 : t < 2.5 ? 1 : Math.max(0, 1 - (t - 2.5) * 4);
    samples[i] = tone[i] * level;
  }
  const { from, to } = steadyPart(samples, RATE, { longest: 10 });
  assert.ok(from / RATE > 0.2 && from / RATE < 0.5);
  assert.ok(to / RATE > 2.3 && to / RATE <= 2.6);
});

test('a SoundFont\'s loop is written out until long enough', () => {
  const samples = Int16Array.from([1, 2, 3, 4, 5]);
  assert.deepEqual([...unrollLoop(samples, 1, 3, 8)], [1, 2, 3, 2, 3, 2, 3, 2, 3]);
});

test('layers are added at their gains', () => {
  const out = mixLayers([
    { samples: Float32Array.from([1, 1]), gain: 0 },
    { samples: Float32Array.from([1, 1, 1]), gain: -6.0206 },
  ]);
  assert.ok(Math.abs(out[0] - 1.5) < 1e-4);
  assert.ok(Math.abs(out[2] - 0.5) < 1e-4);
});

test('a steady tone\'s pitch is found', () => {
  for (const midi of [28, 45, 60, 81]) {
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    const found = estimatePitch(sine(frequency, 0.5), RATE);
    assert.ok(Math.abs(found - midi) < 0.1, `${midi} was found as ${found}`);
  }
  assert.equal(estimatePitch(new Float32Array(RATE)), null);
});

const piano = {
  name: 'piano', label: 'Piano', title: 'A piano', description: 'an acoustic grand piano', program: 0,
  range: [21, 108], slide: 'afresh', release: 0.3,
  source: { work: 'Piano samples', author: 'Someone', url: 'https://example.com', licence: 'CC BY 3.0', licenceUrl: 'https://creativecommons.org/licenses/by/3.0/', changes: 'trimmed' },
};

test('a description gives each recording\'s note, tuning and loop in seconds, and the source', () => {
  const description = describeInstrument(piano, [
    { file: 'c4.m4a', note: 60, tune: -4.6, loop: null },
    { file: 'ds4.m4a', note: 63, loop: [44100, 88200] },
  ], RATE);
  assert.deepEqual(description, {
    name: 'piano',
    label: 'Piano',
    title: 'A piano',
    description: 'an acoustic grand piano',
    program: 0,
    range: [21, 108],
    slide: 'afresh',
    release: 0.3,
    recordings: [
      { file: 'c4.m4a', note: 60, tune: -5, loop: null },
      { file: 'ds4.m4a', note: 63, tune: 0, loop: [1, 2] },
    ],
    source: piano.source,
  });
});

test('a drum kit\'s description lists each sound\'s hits', () => {
  const kit = { name: 'pop-kit', kind: 'drums', title: 'A kit', description: 'a drum kit for pop', program: 0, source: piano.source };
  const description = describeInstrument(kit, [
    { sound: 'kick', file: 'kick-1.m4a', tune: 0 },
    { sound: 'kick', file: 'kick-2.m4a', tune: 0 },
    { sound: 'tom-mid', file: 'tom-mid-1.m4a', tune: -300 },
  ], RATE);
  assert.equal(description.kind, 'drums');
  assert.deepEqual(description.sounds, {
    kick: [{ file: 'kick-1.m4a' }, { file: 'kick-2.m4a' }],
    'tom-mid': [{ file: 'tom-mid-1.m4a', tune: -300 }],
  });
  assert.equal(description.recordings, undefined);
});

test('a hashed name keeps the name and extension', () => {
  assert.equal(hashedName('c4.m4a', '0123456789abcdef'), 'c4.0123456789.m4a');
  assert.equal(hashedName('tom-mid-1.m4a', 'ffffffffffff'), 'tom-mid-1.ffffffffff.m4a');
});

test('the attribution list names each source once, with the instruments using it', () => {
  const strings = { ...piano, name: 'strings', title: 'Some strings' };
  const kit = {
    name: 'pop-kit', kind: 'drums', title: 'A kit', description: 'a drum kit for pop', program: 0, source: piano.source,
    otherSources: [{ work: 'Tambourines', author: 'Another', url: 'https://example.org', licence: 'CC0 1.0' }],
  };
  const list = attributionList([piano, strings, kit].map((x) => describeInstrument(x, [], RATE)).map((d, i) => (i === 2 ? { ...d, otherSources: kit.otherSources } : d)));
  assert.equal((list.match(/^## /gm) ?? []).length, 2);
  assert.match(list, /## Piano samples\n\n- By: Someone\n- From: https:\/\/example\.com\n- Licence: CC BY 3\.0 \(https:\/\/creativecommons\.org\/licenses\/by\/3\.0\/\)\n- Changed: trimmed\n- Used for: `piano` \(A piano\), `strings` \(Some strings\), `pop-kit` \(A kit\)/);
  assert.match(list, /## Tambourines[\s\S]*- Used for: `pop-kit` \(A kit\)/);
});

test('an instrument whose recordings have their own credit is credited with it', () => {
  const credited = { ...piano, source: { ...piano.source, recordings: 'Grand samples, public domain' } };
  assert.match(attributionList([describeInstrument(credited, [], RATE)]), /- Used for: `piano` \(A piano, recordings: Grand samples, public domain\)/);
});

test('the instrument list gives each instrument\'s name, label, kind, program and description', async () => {
  const kit = { name: 'pop-kit', label: 'Drum kit', kind: 'drums', title: 'A kit', description: 'a drum kit for pop', program: 0, source: piano.source };
  const text = instrumentList([piano, kit].map((x) => describeInstrument(x, [], RATE)));
  const { INSTRUMENTS } = await import(`data:text/javascript,${encodeURIComponent(text)}`);
  assert.deepEqual(INSTRUMENTS, [
    { name: 'piano', label: 'Piano', kind: 'pitched', program: 0, description: 'an acoustic grand piano' },
    { name: 'pop-kit', label: 'Drum kit', kind: 'drums', program: 0, description: 'a drum kit for pop' },
  ]);
});

test('matched, each recording reaches the loudness on its own', () => {
  const measures = [{ level: -26, peak: 0.1 }, { level: -14, peak: 0.1 }];
  const { gains, limited } = recordingGains(measures, 'match', { loudness: -20, peakLimit: 0.9 });
  assert.deepEqual(limited, []);
  assert.ok(Math.abs(gains[0] - 10 ** (6 / 20)) < 1e-9);
  assert.ok(Math.abs(gains[1] - 10 ** (-6 / 20)) < 1e-9);
});

test('with the source\'s balance, every recording has the one gain, of the typical recording', () => {
  const measures = [{ level: -30, peak: 0.01 }, { level: -20, peak: 0.01 }, { level: -22, peak: 0.01 }];
  const { gains } = recordingGains(measures, 'source', { loudness: -20, peakLimit: 0.9 });
  // The median recording, at -22, needs 2 dB.
  for (const gain of gains) {
    assert.ok(Math.abs(gain - 10 ** (2 / 20)) < 1e-9);
  }
});

test('no gain lets a peak pass the limit', () => {
  const { gains, limited } = recordingGains([{ level: -40, peak: 0.5 }], 'match', { loudness: -20, peakLimit: 0.9 });
  assert.ok(Math.abs(gains[0] - 1.8) < 1e-9);
  assert.equal(limited.length, 1);
  assert.equal(limited[0].index, 0);
  // 20 dB wanted, and 0.9 / 0.5 allows 5.1.
  assert.ok(Math.abs(limited[0].by - (20 - 20 * Math.log10(1.8))) < 1e-9);
  assert.throws(() => recordingGains([], 'loudest', { loudness: -20, peakLimit: 0.9 }), /No balance/);
});

const LEVELS = { kick: 1.4, snare: 0.7, cymbal: 0.5 };

test('a kit matched to the synthesised kit peaks each sound at its share of the limit', () => {
  const { gains, limited } = drumGains({ kick: 0.5, snare: 0.1, cymbal: 0.2 }, 'match', { levels: LEVELS, peakLimit: 0.9 });
  assert.ok(Math.abs(gains.kick * 0.5 - 0.9) < 1e-9);
  assert.ok(Math.abs(gains.snare * 0.1 - 0.45) < 1e-9);
  assert.deepEqual(limited, []);
});

test('a kit with its library\'s balance has one gain, the kick peaking at the limit', () => {
  const { gains, limited } = drumGains({ kick: 0.5, snare: 0.1, cymbal: 0.2 }, 'source', { levels: LEVELS, peakLimit: 0.9 });
  for (const sound of ['kick', 'snare', 'cymbal']) {
    assert.ok(Math.abs(gains[sound] - 1.8) < 1e-9, sound);
  }
  assert.deepEqual(limited, []);
});

test('with its library\'s balance, a sound peaking above the kick is held at the limit, and says by how much', () => {
  const { gains, limited } = drumGains({ kick: 0.25, cymbal: 0.5 }, 'source', { levels: LEVELS, peakLimit: 0.9 });
  assert.ok(Math.abs(gains.cymbal * 0.5 - 0.9) < 1e-9);
  assert.equal(limited.length, 1);
  assert.equal(limited[0].sound, 'cymbal');
  assert.ok(Math.abs(limited[0].by - 20 * Math.log10(2)) < 1e-9);
  assert.throws(() => drumGains({ kick: 1 }, 'loudest', { levels: LEVELS, peakLimit: 0.9 }), /No balance/);
});
