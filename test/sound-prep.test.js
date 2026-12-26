import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyEnvelope, attributionList, peak, rms, envelope, evenOut, evenTone, rollNote, seededRandom, levelDifference, lfoAt, loopJoin, loopLfo, loopRepeats, movesPitch, lowpass, modEnvelopeAt, settleTime, shapeSound, varyPitch, chooseLoop, chooseRecordings, crossfadeLoop, cut, describeInstrument, drumGains, estimatePitch,
  hashedName, instrumentList, layerShift, leadingSilence, measureTuning, mixLayers, noteFileName, noteFromName, pitchVerdict, recordingGains, soundBounds,
  steadyPart, steadiestStretch, evenLevel, unrollLoop,
} from '../tools/sound-prep.js';
import { readInstrument } from '../js/instruments.js';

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

test('a layer can start later, joining two recordings into one with no fade', () => {
  const out = mixLayers([
    { samples: Float32Array.from([1, 1, 1]) },
    { samples: Float32Array.from([0.5, 0.5, 0.5]), offset: 2 },
  ]);
  assert.deepEqual([...out], [1, 1, 1.5, 0.5, 0.5]);
});

test('a layer is pitched by its own root and tuning to the recording\'s', () => {
  // The same root and tuning: nothing to do.
  assert.equal(layerShift({ note: 60, tune: 0 }, { note: 60, tune: 0 }), 0);
  // A layer rooted an octave higher is pitched down an octave.
  assert.equal(layerShift({ note: 72, tune: 0 }, { note: 60, tune: 0 }), -12);
  // A tuning of +50 cents corrects a recording that sounds 50 cents flat,
  // so a layer with it already sits half a semitone lower.
  assert.equal(layerShift({ note: 60, tune: 50 }, { note: 60, tune: 0 }), 0.5);
  assert.equal(layerShift({ note: 60, tune: 0 }, { note: 60, tune: 50 }), -0.5);
  // A power chord's fifth, from a recording two semitones above it.
  assert.equal(layerShift({ note: 69, tune: 0 }, { note: 60, tune: 0 }, 7), -2);
});

test('a volume envelope rises over its attack, holds, and decays in dB to its sustain', () => {
  const rate = 1000;
  const ones = new Float32Array(rate * 3).fill(1);
  const out = applyEnvelope(ones, rate, { delay: 0.1, attack: 0.2, hold: 0.1, decay: 1, sustain: 30 });
  assert.equal(out[50], 0);
  // Half way up the attack, half the amplitude.
  assert.ok(Math.abs(out[200] - 0.5) < 1e-6);
  assert.equal(out[350], 1);
  // 0.1 s into a decay of 100 dB a second, 10 dB down.
  assert.ok(Math.abs(out[500] - 10 ** (-10 / 20)) < 1e-6);
  // The sustain is reached 0.3 s into the decay and kept.
  assert.ok(Math.abs(out[2900] - 10 ** (-30 / 20)) < 1e-6);
});

test('a sustain of 100 dB decays to silence', () => {
  const ones = new Float32Array(3000).fill(1);
  const out = applyEnvelope(ones, 1000, { delay: 0, attack: 0, hold: 0, decay: 1, sustain: 100 });
  assert.ok(out[500] > 0);
  assert.equal(out[1500], 0);
});

test('a layer that begins after the note meets its envelope that far along', () => {
  const ones = new Float32Array(1000).fill(1);
  const out = applyEnvelope(ones, 1000, { delay: 0, attack: 0, hold: 0, decay: 1, sustain: 100 }, 0.05);
  // 0.05 s into a decay of 100 dB a second, 5 dB down from its first sample.
  assert.ok(Math.abs(out[0] - 10 ** (-5 / 20)) < 1e-6);
});

test('a sample\'s leading silence is the frames before its first sound', () => {
  assert.equal(leadingSilence(new Int16Array([0, 0, 0, 5, 0, -9])), 3);
  assert.equal(leadingSilence(new Int16Array([2, -3, 1, 40, 0]), 3), 3);
  assert.equal(leadingSilence(new Int16Array([0, 0])), 2);
});

test('the pitch check drops the wrong note, unless it only warns or is skipped', () => {
  const limits = { tolerance: 0.4, wrong: 1 };
  assert.deepEqual(pitchVerdict(60.1, 60, limits), { drop: false, warning: null });
  assert.deepEqual(pitchVerdict(60.6, 60, limits), { drop: false, warning: 'sounds at 60.60, not 60.00' });
  assert.deepEqual(pitchVerdict(72, 60, limits), { drop: true, warning: 'sounds at 72.00, not 60.00, left out' });
  assert.deepEqual(pitchVerdict(null, 60, limits), { drop: false, warning: 'its pitch could not be measured' });
  const warn = { ...limits, check: { mode: 'warn', reason: 'distortion confuses the measure' } };
  assert.deepEqual(pitchVerdict(72, 60, warn), { drop: false, warning: 'sounds at 72.00, not 60.00, kept' });
  const skip = { ...limits, check: { mode: 'skip', reason: 'a bell is inharmonic' } };
  assert.deepEqual(pitchVerdict(72, 60, skip), { drop: false, warning: null });
});

test('a steady tone\'s pitch is found', () => {
  for (const midi of [28, 45, 60, 81]) {
    const frequency = 440 * 2 ** ((midi - 69) / 12);
    const found = estimatePitch(sine(frequency, 0.5), RATE);
    assert.ok(Math.abs(found - midi) < 0.1, `${midi} was found as ${found}`);
  }
  assert.equal(estimatePitch(new Float32Array(RATE)), null);
});

test('a recording\'s tuning is the pitch it is measured at over its steady part', () => {
  const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);
  const options = { from: 0, to: 2 * RATE, note: 66 };
  // A recording of F#4 sounding 12 cents flat is tuned up by 12 cents.
  assert.deepEqual(measureTuning(sine(freq(65.88), 2), RATE, { ...options, expected: 66 }), { tune: 12, reason: null });
  // One named an octave below what it sounds, with its source's tuning
  // saying so, is tuned from where it sounds.
  assert.equal(measureTuning(sine(freq(78.05), 2), RATE, { ...options, expected: 78 }).tune, -1205);
  // Silence has no pitch, and a note too short has too few readings.
  assert.equal(measureTuning(new Float32Array(2 * RATE), RATE, { ...options, expected: 66 }).tune, null);
  assert.equal(measureTuning(sine(freq(66), 0.4), RATE, { ...options, to: 0.4 * RATE, expected: 66 }).tune, null);
});

test('a recording whose pitch moves is not tuned by it', () => {
  // A second whose pitch rises by 30 cents halfway.
  const low = sine(440, 1);
  const high = sine(440 * 2 ** (0.3 / 12), 1);
  const both = new Float32Array(2 * RATE);
  both.set(low);
  both.set(high, RATE);
  const result = measureTuning(both, RATE, { from: 0, to: 2 * RATE, note: 69, expected: 69 });
  assert.equal(result.tune, null);
  assert.match(result.reason, /moves over 30 cents/);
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
  const kit = { name: 'pop-drums', kind: 'drums', title: 'A kit', description: 'a drum kit for pop', program: 0, source: piano.source };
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
    name: 'pop-drums', kind: 'drums', title: 'A kit', description: 'a drum kit for pop', program: 0, source: piano.source,
    otherSources: [{ work: 'Tambourines', author: 'Another', url: 'https://example.org', licence: 'CC0 1.0' }],
  };
  const list = attributionList([piano, strings, kit].map((x) => describeInstrument(x, [], RATE)).map((d, i) => (i === 2 ? { ...d, otherSources: kit.otherSources } : d)));
  assert.equal((list.match(/^## /gm) ?? []).length, 2);
  assert.match(list, /## Piano samples\n\n- By: Someone\n- From: https:\/\/example\.com\n- Licence: CC BY 3\.0 \(https:\/\/creativecommons\.org\/licenses\/by\/3\.0\/\)\n- Changed: trimmed\n- Used for: `piano` \(A piano\), `strings` \(Some strings\), `pop-drums` \(A kit\)/);
  assert.match(list, /## Tambourines[\s\S]*- Used for: `pop-drums` \(A kit\)/);
});

test('an instrument whose recordings have their own credit is credited with it', () => {
  const credited = { ...piano, source: { ...piano.source, recordings: 'Grand samples, public domain' } };
  assert.match(attributionList([describeInstrument(credited, [], RATE)]), /- Used for: `piano` \(A piano, recordings: Grand samples, public domain\)/);
});

test('the instrument list gives each instrument\'s name, label, kind, program and description', async () => {
  const kit = { name: 'pop-drums', label: 'Pop drums', kind: 'drums', title: 'A kit', description: 'a drum kit for pop', program: 0, source: piano.source };
  const text = instrumentList([piano, kit].map((x) => describeInstrument(x, [], RATE)));
  const { INSTRUMENTS } = await import(`data:text/javascript,${encodeURIComponent(text)}`);
  assert.deepEqual(INSTRUMENTS, [
    { name: 'piano', label: 'Piano', kind: 'pitched', program: 0, description: 'an acoustic grand piano' },
    { name: 'pop-drums', label: 'Pop drums', kind: 'drums', program: 0, description: 'a drum kit for pop' },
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

const quiet = { delay: 0, attack: 0, hold: 0, decay: 1, sustain: 1, toPitch: 0, toFilter: 0 };
const still = { delay: 0, frequency: 5, toPitch: 0, toFilter: 0, toVolume: 0 };
const OPEN = { filter: { cutoff: 13500, resonance: 0 }, modEnvelope: quiet, modLfo: still, vibLfo: { delay: 0, frequency: 5, toPitch: 0 } };

test('the modulation envelope rises, holds and falls straight to its sustain', () => {
  const env = { delay: 0.1, attack: 0.2, hold: 0.1, decay: 1, sustain: 0.4 };
  assert.equal(modEnvelopeAt(env, 0.05), 0);
  assert.ok(Math.abs(modEnvelopeAt(env, 0.2) - 0.5) < 1e-9);
  assert.equal(modEnvelopeAt(env, 0.35), 1);
  // 0.3 s into the decay, which falls from 1 to 0 in 1 s.
  assert.ok(Math.abs(modEnvelopeAt(env, 0.7) - 0.7) < 1e-9);
  assert.equal(modEnvelopeAt(env, 5), 0.4);
});

test('an LFO waits for its delay, then is a triangle starting at 0 and rising', () => {
  const lfo = { delay: 1, frequency: 1 };
  assert.equal(lfoAt(lfo, 0.5), 0);
  assert.ok(Math.abs(lfoAt(lfo, 1.25) - 1) < 1e-9);
  assert.ok(Math.abs(lfoAt(lfo, 1.5)) < 1e-9);
  assert.ok(Math.abs(lfoAt(lfo, 1.75) + 1) < 1e-9);
});

test('a pitch raised by 1200 cents plays an octave higher, in half the time', () => {
  const tone = sine(220, 1);
  const up = varyPitch(tone, RATE, () => 1200);
  assert.ok(Math.abs(up.length - tone.length / 2) < 2);
  assert.ok(Math.abs(estimatePitch(up, RATE) - estimatePitch(tone, RATE) - 12) < 0.05);
});

test('the low-pass filter keeps what is below its cutoff and lowers what is above', () => {
  // A cutoff of 6900 cents is about 440 Hz.
  const low = lowpass(sine(110, 0.5), RATE, () => 6900, 0);
  const high = lowpass(sine(3520, 0.5), RATE, () => 6900, 0);
  const level = (x) => Math.sqrt(x.slice(RATE * 0.1).reduce((sum, v) => sum + v * v, 0) / (x.length - RATE * 0.1));
  assert.ok(level(low) > 0.3);
  assert.ok(level(high) < 0.01);
});

test('a zone that moves nothing keeps its pitch and length, its filter open', () => {
  const tone = sine(440, 0.5);
  const out = shapeSound(tone, RATE, OPEN);
  assert.equal(out.length, tone.length);
  assert.ok(Math.abs(estimatePitch(out, RATE) - estimatePitch(tone, RATE)) < 0.02);
});

test('a tremolo moves the volume by its depth in centibels', () => {
  const ones = new Float32Array(RATE).fill(1);
  const out = shapeSound(ones, RATE, { ...OPEN, filter: { cutoff: 20000, resonance: 0 }, modLfo: { ...still, frequency: 1, toVolume: 60 } });
  // At the LFO's peak, a quarter of a second in, 6 dB down.
  const at = Math.round(RATE * 0.25);
  assert.ok(Math.abs(out[at] / out[Math.round(RATE * 0.5)] - 10 ** (-6 / 20)) < 0.02);
});

test('a held note loops over the LFO that moves it most, if it starts in time', () => {
  const vibrato = { ...OPEN, vibLfo: { delay: 0.5, frequency: 5, toPitch: 20 } };
  const tremolo = { ...OPEN, modLfo: { ...still, delay: 0.2, frequency: 4, toVolume: 8 } };
  assert.equal(loopLfo([OPEN], 2), null);
  assert.equal(loopLfo([vibrato, tremolo], 2).frequency, 5);
  assert.equal(loopLfo([{ ...OPEN, vibLfo: { delay: 30, frequency: 5, toPitch: 20 } }], 2), null);
});

test('a sound has settled when its envelopes reach their sustain', () => {
  const envelope = { delay: 0, attack: 0.1, hold: 0.4, decay: 10, sustain: 40 };
  assert.ok(Math.abs(settleTime(envelope) - 4.5) < 1e-9);
  const filtered = { ...OPEN, modEnvelope: { ...quiet, hold: 1, decay: 10, sustain: 0.2, toFilter: 1200 } };
  assert.ok(Math.abs(settleTime(envelope, filtered) - 9) < 1e-9);
});

test('a held loop repeats its sample\'s loop near a whole number of LFO cycles, or near 2 s', () => {
  // The flute's: 0.2385 s loops and a 1.18 Hz tremolo; 7 loops are 1.97 cycles.
  assert.equal(loopRepeats(0.2385, 1.18), 7);
  assert.equal(loopRepeats(0.25), 8);
  // A loop longer than the longest is repeated once.
  assert.equal(loopRepeats(3.5), 1);
});

test('a loop\'s join reports a fall in level and a change in brightness', () => {
  const falling = sine(440, 2).map((v, i) => v * 10 ** (-(6 * i) / RATE / 20));
  const steady = sine(440, 2);
  const start = Math.round(RATE * 0.5);
  const end = Math.round(RATE * 1.5);
  const fade = Math.round(RATE * 0.1);
  // Its first 0.2 s and its last before the crossfade are 0.7 s apart.
  assert.ok(Math.abs(loopJoin(falling, RATE, start, end, fade).level + 4.2) < 0.1);
  const even = loopJoin(steady, RATE, start, end, fade);
  assert.ok(Math.abs(even.level) < 0.1 && Math.abs(even.brightness - 1) < 0.01);
  const brighter = Float32Array.from(steady.map((v, i) => (i < end - RATE * 0.06 ? v : Math.sin((2 * Math.PI * 880 * i) / RATE))));
  assert.ok(Math.abs(loopJoin(brighter, RATE, start, end, fade).brightness - 2) < 0.05);
});

test('a zone moves its pitch only by what reaches it in time', () => {
  assert.equal(movesPitch(OPEN, 10), false);
  assert.equal(movesPitch({ ...OPEN, modLfo: { ...still, delay: 28, toPitch: 10 } }, 10), false);
  assert.equal(movesPitch({ ...OPEN, vibLfo: { delay: 0.5, frequency: 5, toPitch: 10 } }, 10), true);
});

test('a loop whose ends are the same wave is crossfaded without a swell', () => {
  // 100 cycles of 441 Hz in a second: the loop's ends are the same wave.
  const tone = sine(441, 2);
  const start = RATE / 2;
  const end = start + RATE;
  const fade = Math.round(RATE * 0.1);
  const level = (x) => Math.max(...x.subarray(end - fade, end).map(Math.abs));
  assert.ok(Math.abs(level(crossfadeLoop(tone, start, end, fade, { same: true })) - 0.5) < 0.001);
  // Equal power swells it by about 3 dB halfway through.
  assert.ok(Math.abs(level(crossfadeLoop(tone, start, end, fade)) - 0.5 * Math.SQRT2) < 0.01);
});


test('the level of one stretch against another is measured in dB', () => {
  const tone = Float32Array.from(sine(441, 1), (v, i) => (i < RATE / 2 ? v : v / 2));
  // Whole cycles: 100 samples each.
  assert.ok(Math.abs(levelDifference(tone, 0, RATE / 2, 4400) + 6.02) < 0.01);
  assert.ok(Math.abs(levelDifference(tone, 0, 4400, 4400)) < 0.01);
});

test('evenOut holds the level a falling recording had, from its point on', () => {
  const rate = 1000;
  // A tone falling by 10 dB a second for 3 seconds.
  const samples = Float32Array.from({ length: 3 * rate }, (_, i) => Math.sin(i * 0.3) * 10 ** ((-10 * (i / rate)) / 20));
  const { levels } = envelope(evenOut(samples, rate, { from: 1 }), rate);
  const at = (t) => levels[Math.floor((t * rate) / 50)];
  assert.ok(Math.abs(at(2) - at(1)) < 0.5);
  assert.ok(Math.abs(at(2.8) - at(1)) < 0.5);
  // Before the point it is untouched.
  assert.ok(at(0.2) - at(0.8) > 5);
  // And never raised by more than `most`.
  const capped = envelope(evenOut(samples, rate, { from: 0, most: 6 }), rate).levels;
  assert.ok(capped[0] - capped[50] > 15);
});

test('rollNote keeps the strike, then repeats it in a roll that loops exactly', () => {
  const rate = 1000;
  // A strike: a click falling over a second.
  const strike = Float32Array.from({ length: rate }, (_, i) => Math.sin(i * 0.9) * (1 - i / rate));
  const roll = { from: 0.5, speed: 10, level: 6, rise: 0.2, cut: 0.3, loop: 1 };
  const { samples, start, end } = rollNote(strike, rate, roll, seededRandom(1), 0.05);
  // Untouched before the roll.
  assert.deepEqual([...samples.subarray(0, 500)], [...strike.subarray(0, 500)]);
  // The loop is ten strikes, after the rise, the strikes' length and room
  // for the crossfade, and the sound repeats across it.
  assert.equal(end - start, 1000);
  assert.ok(start >= 500 + 200 + 300 + 50);
  assert.equal(samples.length, end);
  // The stretch the crossfade blends, before the start, is the same as
  // the one before the end.
  for (let k = 1; k <= 50; k += 1) {
    assert.ok(Math.abs(samples[start - k] - samples[end - k]) < 1e-6);
  }
  // The roll is `level` dB quieter than the strike's first quarter second.
  const struck = 20 * Math.log10(rms(strike, 0, 250));
  const rolled = 20 * Math.log10(rms(samples, start, end));
  assert.ok(Math.abs(struck - rolled - 6) < 0.5);
  // The same seed makes the same note.
  assert.deepEqual([...rollNote(strike, rate, roll, seededRandom(1), 0.05).samples], [...samples]);
});

test('evenTone keeps a dulling sound\'s upper part at its share from a time on', () => {
  const rate = 44100;
  // A low tone steady, and a high one fading 20 dB a second.
  const samples = Float32Array.from({ length: rate * 2 }, (_, i) => {
    const t = i / rate;
    return 0.5 * Math.sin(2 * Math.PI * 200 * t) + 0.2 * 10 ** (-t) * Math.sin(2 * Math.PI * 6000 * t);
  });
  const share = (x, from, to) => {
    let high = 0;
    let all = 0;
    for (let i = Math.round(from * rate); i < Math.round(to * rate); i += 1) {
      const h = x[i] - (x[i - 1] + x[i + 1]) / 2;
      high += h * h;
      all += x[i] * x[i];
    }
    return 10 * Math.log10(high / all);
  };
  const even = evenTone(samples, rate, { from: 0.3 });
  // Before its time, the sound is as it was.
  assert.ok(Math.abs(even[4410] - samples[4410]) < 1e-3);
  // After it, the share holds, where the recording's falls.
  assert.ok(share(samples, 0.3, 0.4) - share(samples, 1, 1.1) > 12);
  assert.ok(Math.abs(share(even, 0.3, 0.4) - share(even, 1, 1.1)) < 1);
  // A raise is limited, by default to 24 dB.
  const limited = evenTone(samples, rate, { from: 0.3, most: 6 });
  assert.ok(share(limited, 0.3, 0.4) - share(limited, 1, 1.1) > 6);
  assert.ok(share(even, 0.3, 0.4) - share(even, 1.8, 1.9) > 4);
});

test('evenTone can keep the lower part instead, as a body that sags', () => {
  const rate = 44100;
  // A low tone that sags 12 dB from 0.2 to 0.6 s, under a steady high one.
  const sag = (t) => (t > 0.2 && t < 0.6 ? 10 ** (-12 / 20) : 1);
  const samples = Float32Array.from({ length: rate }, (_, i) => {
    const t = i / rate;
    return 0.3 * sag(t) * Math.sin(2 * Math.PI * 150 * t) + 0.3 * Math.sin(2 * Math.PI * 3000 * t);
  });
  const lowLevel = (x, from, to) => {
    let total = 0;
    let smooth = 0;
    for (let i = 0; i < Math.round(to * rate); i += 1) {
      smooth += (x[i] - smooth) * 0.02;
      if (i >= Math.round(from * rate)) {
        total += smooth * smooth;
      }
    }
    return 10 * Math.log10(total);
  };
  const even = evenTone(samples, rate, { from: 0, split: 500, raise: 'lower' });
  assert.ok(lowLevel(samples, 0.05, 0.15) - lowLevel(samples, 0.35, 0.45) > 10);
  assert.ok(Math.abs(lowLevel(even, 0.05, 0.15) - lowLevel(even, 0.35, 0.45)) < 1.5);
});

test('crossfadeLoop can keep a blend of one sound partly in step at its level', () => {
  const rate = 8000;
  // One tone, so that the loop's end and the stretch before its start are
  // 150° apart, and a plain crossfade dips about 9 dB in its middle.
  const samples = Float32Array.from({ length: rate * 2 }, (_, i) => Math.sin(2 * Math.PI * 100 * i / rate));
  const [start, end, fade] = [4000, 12033, 2000];
  const rms = (x, from, to) => Math.sqrt(x.slice(from, to).reduce((t, v) => t + v * v, 0) / (to - from));
  const middle = [end - fade / 2 - 200, end - fade / 2 + 200];
  const plain = crossfadeLoop(samples, start, end, fade);
  const kept = crossfadeLoop(samples, start, end, fade, { level: 200 });
  assert.ok(rms(plain, ...middle) < 0.4);
  assert.ok(Math.abs(rms(kept, ...middle) - Math.SQRT1_2) < 0.1);
  // Outside the blend, nothing changes.
  assert.equal(kept[1000], samples[1000]);
});

test('a kit with sounds of its own is described with all its buttons, and listed with them', () => {
  const candidate = {
    name: 'k', label: 'K', title: 'T', description: 'a kit', program: 40, kind: 'drums', source: { work: 'W' },
    buttons: { 7: { sound: 'ride', code: 'RD', name: 'Ride', note: 51 } },
  };
  const description = describeInstrument(candidate, [{ sound: 'ride', file: 'ride-1.m4a' }], 44100);
  assert.deepEqual(description.buttons[7], { sound: 'ride', code: 'RD', name: 'Ride', note: 51 });
  assert.deepEqual(description.buttons[6], { sound: 'snare', code: 'SD', name: 'Snare', note: 38 });
  assert.deepEqual(description.slides, [1, 2, 3]);
  assert.deepEqual(description.cuts, { hihat: ['open-hihat'] });
  assert.equal(readInstrument(description).kit.buttons[7].sound, 'ride');
  const list = instrumentList([description]);
  assert.match(list, /kit: \{"buttons":\{"0":\{"sound":"cymbal"/);
  // The built kit gives none.
  const plain = describeInstrument({ ...candidate, buttons: undefined }, [], 44100);
  assert.equal(plain.buttons, undefined);
  assert.doesNotMatch(instrumentList([plain]), /kit:/);
});

test('the steadiest stretch of a swelling sound is where its level moves least', () => {
  // A tone that swells and dips for 2 s, then holds for 1 s, then swells again.
  const samples = Float32Array.from({ length: RATE * 4 }, (_, i) => {
    const t = i / RATE;
    const swell = t >= 2 && t < 3 ? 1 : 1 + 0.8 * Math.sin(2 * Math.PI * 1.5 * t);
    return 0.2 * swell * Math.sin(2 * Math.PI * 220 * t);
  });
  const start = steadiestStretch(samples, RATE, { length: 0.8, from: 0.2 });
  assert.ok(start / RATE >= 1.95 && start / RATE <= 2.25, String(start / RATE));
});

test('a sound held at its median level stops swelling', () => {
  const samples = Float32Array.from({ length: RATE * 2 }, (_, i) => {
    const t = i / RATE;
    return 0.2 * (1 + 0.6 * Math.sin(2 * Math.PI * 1.5 * t)) * Math.sin(2 * Math.PI * 440 * t);
  });
  const swing = (x) => {
    const levels = [];
    for (let at = RATE * 0.2; at + RATE * 0.05 <= RATE * 1.8; at += RATE * 0.05) {
      levels.push(20 * Math.log10(rms(x, at, at + RATE * 0.05)));
    }
    return Math.max(...levels) - Math.min(...levels);
  };
  assert.ok(swing(samples) > 10);
  assert.ok(swing(evenLevel(samples, RATE)) < 1.5, String(swing(evenLevel(samples, RATE))));
});

test('a set keeps its library\'s balance from its loudest sound, and a borrowed sound peaks at its share of the lead', () => {
  const peaks = { conga: 0.4, cowbell: 0.8, snap: 0.3 };
  const { gains, limited } = drumGains(peaks, 'source', { levels: {}, peakLimit: 0.9, lead: 'conga', shares: { snap: 0.5 } });
  assert.ok(Math.abs(peaks.cowbell * gains.cowbell - 0.9) < 1e-9);
  assert.ok(Math.abs(gains.conga - gains.cowbell) < 1e-9);
  assert.ok(Math.abs(peaks.snap * gains.snap - 0.5 * peaks.conga * gains.conga) < 1e-9);
  assert.deepEqual(limited, []);
});

test('the count-in is described as a click of its hits, and left out of the instrument list', () => {
  const candidate = { name: 'count-in', label: 'Count-in', kind: 'click', title: 'Sticks', description: 'drumsticks clicked together', source: { work: 'Sticks' } };
  const description = describeInstrument(candidate, [{ sound: 'click', file: 'click-1.abc.m4a', tune: 0 }], RATE);
  assert.equal(description.kind, 'click');
  assert.deepEqual(description.sounds, { click: [{ file: 'click-1.abc.m4a' }] });
  assert.equal(description.buttons, undefined);
  assert.equal(readInstrument(description).kind, 'click');
  assert.doesNotMatch(instrumentList([description]), /count-in/);
});
