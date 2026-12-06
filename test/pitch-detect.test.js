import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FRAME, analyse, detectPitch, findNotes, frequencyToMidi } from '../js/pitch-detect.js';

const RATE = 44100;
const midiFrequency = (midi) => 440 * 2 ** ((midi - 69) / 12);

// Samples for `parts`, each { seconds, midi (or [from, to] for a glide),
// level, harmonics, cents (out of tune), vibrato (depth in semitones, at
// 5.5 Hz), tremolo (a share of the level, at 4 Hz), noise (noise instead of
// a pitch) }, one after another, with a short fade at each end so that
// joins do not click.
function sound(parts) {
  const total = parts.reduce((sum, part) => sum + part.seconds, 0);
  const samples = new Float32Array(Math.round(total * RATE));
  let offset = 0;
  let phase = 0;
  let seed = 1;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  for (const { seconds, midi = null, level = 0.5, harmonics = [1], fade = 0.005, cents = 0, vibrato = 0, tremolo = 0, noise = false } of parts) {
    const length = Math.round(seconds * RATE);
    for (let i = 0; i < length; i++) {
      if (midi === null && !noise) {
        continue;
      }
      const time = (offset + i) / RATE;
      const edge = Math.min(1, i / (fade * RATE), (length - i) / (fade * RATE));
      const swell = 1 + tremolo * Math.sin(2 * Math.PI * 4 * time);
      if (noise) {
        samples[offset + i] = level * edge * 2 * random();
        continue;
      }
      const progress = i / length;
      const pitch = (Array.isArray(midi) ? midi[0] + (midi[1] - midi[0]) * progress : midi)
        + cents / 100 + vibrato * Math.sin(2 * Math.PI * 5.5 * time);
      phase += (2 * Math.PI * midiFrequency(pitch)) / RATE;
      let value = 0;
      harmonics.forEach((amplitude, h) => {
        value += amplitude * Math.sin(phase * (h + 1));
      });
      samples[offset + i] = level * edge * swell * value;
    }
    offset += length;
  }
  return samples;
}

const notesOf = (samples) => findNotes(analyse(samples, RATE));

test('the pitch of a steady tone, from a bass note to a whistle', () => {
  for (const midi of [40, 48, 57, 69, 76, 88, 98]) {
    const samples = sound([{ seconds: 0.2, midi }]);
    // A frame from the middle, clear of the fade at the start.
    const pitch = detectPitch(samples.subarray(2000, 2000 + FRAME), RATE);
    assert.ok(pitch, `midi ${midi}`);
    assert.ok(Math.abs(frequencyToMidi(pitch.frequency) - midi) < 0.1, `midi ${midi}: ${frequencyToMidi(pitch.frequency)}`);
  }
});

test('a tone rich in harmonics, as a voice or an instrument, is not taken an octave up', () => {
  const samples = sound([{ seconds: 0.1, midi: 52, harmonics: [0.4, 1, 0.8, 0.6, 0.3] }]);
  const pitch = detectPitch(samples.subarray(0, FRAME), RATE);
  assert.ok(Math.abs(frequencyToMidi(pitch.frequency) - 52) < 0.1);
});

test('silence and noise have no pitch', () => {
  assert.equal(detectPitch(new Float32Array(FRAME), RATE), null);
  let seed = 7;
  const noise = Float32Array.from({ length: FRAME }, () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647 - 0.5;
  });
  assert.equal(detectPitch(noise, RATE), null);
});

test('a melody of separate tones gives its notes, with their timing', () => {
  const samples = sound([
    { seconds: 0.2 },
    { seconds: 0.4, midi: 67 }, { seconds: 0.1 },
    { seconds: 0.4, midi: 69 }, { seconds: 0.1 },
    { seconds: 0.8, midi: 71 },
  ]);
  const notes = notesOf(samples);
  assert.deepEqual(notes.map((note) => note.midi), [67, 69, 71]);
  const near = (a, b) => Math.abs(a - b) < 0.04;
  assert.ok(near(notes[0].start, 0.2) && near(notes[0].end, 0.6), JSON.stringify(notes[0]));
  assert.ok(near(notes[1].start, 0.7) && near(notes[2].start, 1.2));
});

test('tones joined without a gap change note where the pitch changes', () => {
  const notes = notesOf(sound([{ seconds: 0.3, midi: 60 }, { seconds: 0.3, midi: 64 }, { seconds: 0.3, midi: 62 }]));
  assert.deepEqual(notes.map((note) => note.midi), [60, 64, 62]);
  assert.ok(Math.abs(notes[1].start - 0.3) < 0.04);
});

test('a glide between two notes gives the two notes, not the semitones between', () => {
  const notes = notesOf(sound([
    { seconds: 0.4, midi: 60 },
    { seconds: 0.12, midi: [60, 67] },
    { seconds: 0.4, midi: 67 },
  ]));
  assert.deepEqual(notes.map((note) => note.midi), [60, 67]);
});

test('a slow slide holds each semitone long enough to be a note', () => {
  const notes = notesOf(sound([{ seconds: 1.2, midi: [60, 64] }]));
  assert.deepEqual(notes.map((note) => note.midi), [60, 61, 62, 63, 64].filter((midi) => notes.some((note) => note.midi === midi)));
  assert.ok(notes.length >= 3);
});

test('the same pitch played twice, with or without a gap, is two notes', () => {
  // With a short gap.
  assert.deepEqual(notesOf(sound([{ seconds: 0.3, midi: 64 }, { seconds: 0.05 }, { seconds: 0.3, midi: 64 }])).map((n) => n.midi), [64, 64]);
  // Without a gap: the level dips and rises again.
  const notes = notesOf(sound([
    { seconds: 0.3, midi: 64, level: 0.5 },
    { seconds: 0.06, midi: 64, level: 0.05, fade: 0.001 },
    { seconds: 0.3, midi: 64, level: 0.5 },
  ]));
  assert.deepEqual(notes.map((n) => n.midi), [64, 64]);
});

test('a slip shorter than a note is left out', () => {
  const notes = notesOf(sound([{ seconds: 0.3, midi: 60 }, { seconds: 0.03, midi: 72 }, { seconds: 0.3, midi: 60 }]));
  assert.ok(notes.every((note) => note.midi === 60));
});

// Sounds as people make them.

test('high whistled notes are told apart by semitone', () => {
  const pitches = [86, 88, 90, 91, 93, 95, 96, 98];
  const notes = notesOf(sound(pitches.flatMap((midi) => [{ seconds: 0.25, midi }, { seconds: 0.05 }])));
  assert.deepEqual(notes.map((note) => note.midi), pitches);
});

test('a melody sung out of tune throughout keeps its intervals', () => {
  // 40 and 60 cents flat. Sung 60 cents flat, it is as much 40 cents sharp
  // of the semitone below, so it may come out a semitone lower, but every
  // note moves together.
  const pitches = [60, 62, 64, 65, 67, 64, 60];
  for (const cents of [-40, -60, 45]) {
    const notes = notesOf(sound(pitches.flatMap((midi) => [{ seconds: 0.3, midi, cents }, { seconds: 0.05 }])));
    const shift = notes[0].midi - pitches[0];
    assert.ok(Math.abs(shift) <= 1, `${cents} cents`);
    assert.deepEqual(notes.map((note) => note.midi - shift), pitches, `${cents} cents`);
  }
});

test('vibrato does not break a note into others, also a little out of tune', () => {
  // 30 cents sharp, so the vibrato crosses half way to the semitone above.
  const notes = notesOf(sound([
    { seconds: 0.8, midi: 64, vibrato: 0.4, cents: 30 },
    { seconds: 0.8, midi: 67, vibrato: 0.4, cents: 30 },
  ]));
  assert.deepEqual(notes.map((note) => note.midi), [64, 67]);
});

test('a short stretch with no clear pitch inside a note does not end it', () => {
  const notes = notesOf(sound([
    { seconds: 0.4, midi: 62 },
    { seconds: 0.04, noise: true, level: 0.2 },
    { seconds: 0.4, midi: 62 },
  ]));
  assert.equal(notes.length, 1);
  assert.ok(notes[0].end - notes[0].start > 0.75, JSON.stringify(notes));
});

test('a brief jump of an octave is passed over', () => {
  const notes = notesOf(sound([
    { seconds: 0.4, midi: 57 },
    { seconds: 0.012, midi: 69 },
    { seconds: 0.4, midi: 57 },
  ]));
  assert.deepEqual(notes.map((note) => note.midi), [57]);
});

test('a note swelling and fading in loudness stays one note', () => {
  // A held string note's natural wobble, about 15% four times a second. A
  // far stronger, quicker swell looks like a new bow stroke.
  assert.deepEqual(notesOf(sound([{ seconds: 1, midi: 65, tremolo: 0.15 }])).map((note) => note.midi), [65]);
});

test('a note played three times with only a shallow dip between, as bow strokes, is three notes', () => {
  // Each stroke dips to about two thirds and rises again within 40 ms.
  const strokes = [0, 1, 2].flatMap(() => [
    { seconds: 0.03, midi: 65, level: 0.33, fade: 0.001 },
    { seconds: 0.15, midi: 65, level: 0.5, fade: 0.02 },
  ]);
  const notes = notesOf(sound([{ seconds: 0.1 }, ...strokes, { seconds: 0.1 }]));
  assert.deepEqual(notes.map((note) => note.midi), [65, 65, 65]);
});

test('a hummed melody, rich in harmonics, with vibrato and a little out of tune', () => {
  const pitches = [55, 57, 59, 60, 62, 60, 59];
  const notes = notesOf(sound(pitches.flatMap((midi) => [
    { seconds: 0.35, midi, cents: 25, vibrato: 0.25, harmonics: [1, 0.7, 0.5, 0.3, 0.2] },
    { seconds: 0.04 },
  ])));
  assert.deepEqual(notes.map((note) => note.midi), pitches);
});

test('strings of several voices a little out of tune with each other keep their octave', () => {
  // Three voices 8 cents apart, rich in harmonics, as electronic strings.
  const pitches = [75, 72, 77, 74, 79, 77, 75, 74];
  const voice = (cents) => pitches.flatMap((midi) => [
    { seconds: 0.4, midi, cents, harmonics: [1, 0.6, 0.45, 0.35, 0.3, 0.25, 0.2], level: 0.15 },
    { seconds: 0.05 },
  ]);
  const [a, b, c] = [voice(-8), voice(0), voice(8)].map(sound);
  const strings = a.map((value, i) => value + b[i] + c[i]);
  const frames = analyse(strings, RATE);
  // Equal voices this close beat deeply and evenly, which can read as new
  // bow strokes on one pitch, so the test checks the octave and the order
  // of the pitches, with repeats merged.
  const order = findNotes(frames).map((note) => note.midi).filter((midi, i, all) => midi !== all[i - 1]);
  assert.deepEqual(order, pitches);
});

test('a quiet recording, as speakers heard from across a room, gives its notes', () => {
  const pitches = [67, 69, 71, 72];
  const loud = sound(pitches.flatMap((midi) => [{ seconds: 0.3, midi, harmonics: [1, 0.5, 0.3] }, { seconds: 0.05 }]));
  const quiet = loud.map((value) => value * 0.02);
  assert.deepEqual(notesOf(quiet).map((note) => note.midi), pitches);
  // Near silence stays silence.
  assert.deepEqual(notesOf(loud.map((value) => value * 0.001)), []);
});
