import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beatsAtTempo, beatsFromTaps } from '../js/beats.js';
import { readSong } from '../js/notation.js';
import { phraseText } from '../js/phrase.js';
import { analyse, findNotes } from '../js/pitch-detect.js';

const RATE = 44100;

// A melody as samples: each [midi, beats] at `tempo`, with null for a
// rest, and a short gap before each note, as a person leaves between
// notes when whistling.
function melody(notes, tempo) {
  const beat = 60 / tempo;
  const total = notes.reduce((sum, [, beats]) => sum + beats * beat, 0);
  const samples = new Float32Array(Math.ceil(total * RATE) + RATE / 4);
  let time = 0;
  let phase = 0;
  for (const [midi, beats] of notes) {
    const length = beats * beat;
    if (midi !== null) {
      const frequency = 440 * 2 ** ((midi - 69) / 12);
      const from = Math.round(time * RATE);
      const to = Math.round((time + length - 0.03) * RATE);
      for (let i = from; i < to; i++) {
        phase += (2 * Math.PI * frequency) / RATE;
        const edge = Math.min(1, (i - from) / (0.005 * RATE), (to - i) / (0.005 * RATE));
        samples[i] = 0.5 * edge * Math.sin(phase);
      }
    }
    time += length;
  }
  return samples;
}

function reads(lines) {
  const result = readSong(`title: T\ntempo: 120\ntime: 4/4\npart: P\n${lines.join('\n')}\n`);
  assert.deepEqual(result.mistakes, []);
}

test('a recording against a click becomes the phrase in the notation', () => {
  const samples = melody([
    [67, 1], [69, 1], [71, 0.5], [72, 0.5], [74, 1],
    [72, 2], [null, 1], [71, 1],
  ], 120);
  const notes = findNotes(analyse(samples, RATE));
  const beats = beatsAtTempo(120, 0, samples.length / RATE);
  const { lines, tempo, snapped } = phraseText(notes, beats);
  assert.equal(tempo, 120);
  assert.equal(snapped, false);
  assert.deepEqual(lines, ['| G4 A4 [B4 C5] D5 | C5 - . B4 |']);
  reads(lines);
});

test('taps set the beats, and the first tap is the start of a bar', () => {
  // The melody starts on beat 4, a pickup, and the taps start on the next
  // bar.
  const samples = melody([[null, 3], [60, 1], [64, 1], [67, 1], [72, 2]], 100);
  const notes = findNotes(analyse(samples, RATE));
  const beat = 60 / 100;
  const taps = [4, 5, 6, 7].map((i) => i * beat + 0.01);
  const beats = beatsFromTaps(taps, samples.length / RATE);
  const origin = beats.findIndex((time) => Math.abs(time - taps[0]) < 1e-9);
  const { lines, tempo } = phraseText(notes, beats, { origin });
  // The pickup note before the first tap goes in the bar before.
  assert.deepEqual(lines, ['| . . . C4 | E4 G4 C5 - |']);
  assert.ok(Math.abs(tempo - 100) < 1, String(tempo));
  reads(lines);
});

test('triplets are written as triplets', () => {
  const samples = melody([[64, 1 / 3], [65, 1 / 3], [67, 1 / 3], [72, 1], [null, 2]], 90);
  const notes = findNotes(analyse(samples, RATE));
  const { lines } = phraseText(notes, beatsAtTempo(90, 0, samples.length / RATE));
  assert.deepEqual(lines, ['| [E4 F4 G4] C5 . . |']);
});

test('3/4, and flats for a flat key', () => {
  const samples = melody([[70, 1], [68, 1], [66, 1], [65, 3]], 120);
  const notes = findNotes(analyse(samples, RATE));
  const { lines } = phraseText(notes, beatsAtTempo(120, 0, samples.length / RATE), { bpb: 3, flats: true });
  assert.deepEqual(lines, ['| Bb4 Ab4 Gb4 | F4 - - |']);
});

test('a beat mixing sixteenths and triplets is put on sixteenths', () => {
  // A triplet note followed by a sixteenth note inside one beat cannot be
  // written, so the phrase is written on sixteenths.
  // A beat a second: a triplet eighth note, a rest, then a sixteenth note
  // half way through the same beat.
  const beats = [0, 1, 2, 3, 4];
  const notes = [
    { start: 0, end: 1 / 3, midi: 60 },
    { start: 0.5, end: 0.75, midi: 62 },
    { start: 1, end: 4, midi: 64 },
  ];
  const { lines, snapped } = phraseText(notes, beats);
  assert.equal(snapped, true);
  reads(lines);
});

test('no notes, no lines', () => {
  assert.deepEqual(phraseText([], [0, 1, 2]).lines, []);
});

test('one line from notes heard at once: the stronger note is kept', async () => {
  const { singleLine } = await import('../js/phrase.js');
  const notes = [
    { start: 0, end: 1, midi: 72, level: 0.7 },
    // A faint copy an octave up, under the note.
    { start: 0.4, end: 0.5, midi: 84, level: 0.35 },
    { start: 1, end: 2, midi: 67, level: 0.6 },
    // A note ringing on briefly into the next, mostly on its own.
    { start: 1.9, end: 3, midi: 65, level: 0.5 },
    // A weaker note mostly under a stronger one.
    { start: 2.2, end: 2.9, midi: 53, level: 0.3 },
  ];
  assert.deepEqual(singleLine(notes).map((note) => note.midi), [72, 67, 65]);
  assert.deepEqual(singleLine([]), []);
});
