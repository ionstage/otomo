import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FRAME, analyse, detectPitch, findNotes, frequencyToMidi } from '../js/pitch-detect.js';

const RATE = 44100;
const midiFrequency = (midi) => 440 * 2 ** ((midi - 69) / 12);

// Samples for `parts`, each { seconds, midi (or [from, to] for a glide),
// level, harmonics }, one after another, with a short fade at each end so
// that joins do not click.
function sound(parts) {
  const total = parts.reduce((sum, part) => sum + part.seconds, 0);
  const samples = new Float32Array(Math.round(total * RATE));
  let offset = 0;
  let phase = 0;
  for (const { seconds, midi = null, level = 0.5, harmonics = [1], fade = 0.005 } of parts) {
    const length = Math.round(seconds * RATE);
    for (let i = 0; i < length; i++) {
      if (midi === null) {
        continue;
      }
      const progress = i / length;
      const pitch = Array.isArray(midi) ? midi[0] + (midi[1] - midi[0]) * progress : midi;
      phase += (2 * Math.PI * midiFrequency(pitch)) / RATE;
      const edge = Math.min(1, i / (fade * RATE), (length - i) / (fade * RATE));
      let value = 0;
      harmonics.forEach((amplitude, h) => {
        value += amplitude * Math.sin(phase * (h + 1));
      });
      samples[offset + i] = level * edge * value;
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
