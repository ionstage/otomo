import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beatsAtTempo, beatsFromTaps } from '../js/beats.js';
import { readSong } from '../js/notation.js';
import { phraseText } from '../js/phrase.js';
// A melody as notes a note finder would give: each [midi, beats] at
// `tempo`, with null for a rest, each note a little off the beat and
// ending a little early, as a person leaves a short gap between notes.
// Returns the notes, in seconds, and the recording's length.
function melody(notes, tempo) {
  const beat = 60 / tempo;
  const found = [];
  let time = 0;
  notes.forEach(([midi, beats], i) => {
    const length = beats * beat;
    if (midi !== null) {
      const off = (i % 3 - 1) * 0.008;
      found.push({ start: time + off, end: time + length - 0.03, midi });
    }
    time += length;
  });
  return { notes: found, length: time + 0.25 };
}

function reads(lines) {
  const result = readSong(`title: T\ntempo: 120\ntime: 4/4\npart: P\n${lines.join('\n')}\n`);
  assert.deepEqual(result.mistakes, []);
}

test('a phrase against a click becomes the notation', () => {
  const { notes, length } = melody([
    [67, 1], [69, 1], [71, 0.5], [72, 0.5], [74, 1],
    [72, 2], [null, 1], [71, 1],
  ], 120);
  const beats = beatsAtTempo(120, 0, length);
  const { lines, tempo, snapped } = phraseText(notes, beats);
  assert.equal(tempo, 120);
  assert.equal(snapped, false);
  assert.deepEqual(lines, ['| G4 A4 [B4 C5] D5 | C5 - . B4 |']);
  reads(lines);
});

test('taps set the beats, and the first tap is the start of a bar', () => {
  // The melody starts on beat 4, a pickup, and the taps start on the next
  // bar.
  const { notes, length } = melody([[null, 3], [60, 1], [64, 1], [67, 1], [72, 2]], 100);
  const beat = 60 / 100;
  const taps = [4, 5, 6, 7].map((i) => i * beat + 0.01);
  const beats = beatsFromTaps(taps, length);
  const origin = beats.findIndex((time) => Math.abs(time - taps[0]) < 1e-9);
  const { lines, tempo } = phraseText(notes, beats, { origin });
  // The pickup note before the first tap goes in the bar before.
  assert.deepEqual(lines, ['| . . . C4 | E4 G4 C5 - |']);
  assert.ok(Math.abs(tempo - 100) < 1, String(tempo));
  reads(lines);
});

test('triplets are written as triplets', () => {
  const { notes, length } = melody([[64, 1 / 3], [65, 1 / 3], [67, 1 / 3], [72, 1], [null, 2]], 90);
  const { lines } = phraseText(notes, beatsAtTempo(90, 0, length));
  assert.deepEqual(lines, ['| [E4 F4 G4] C5 . . |']);
});

test('3/4, and flats for a flat key', () => {
  const { notes, length } = melody([[70, 1], [68, 1], [66, 1], [65, 3]], 120);
  const { lines } = phraseText(notes, beatsAtTempo(120, 0, length), { bpb: 3, flats: true });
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

test('the phrase moves by sixteenth notes, to set where it falls in the bar', () => {
  const { notes, length } = melody([[60, 1], [62, 1], [64, 1], [65, 1]], 120);
  const beats = beatsAtTempo(120, 0, length);
  assert.deepEqual(phraseText(notes, beats).lines, ['| C4 D4 E4 F4 |']);
  // A sixteenth later: the last note runs into the next bar.
  assert.deepEqual(phraseText(notes, beats, { offset: 1 }).lines, ['| [. C4 - -] [- D4 - -] [- E4 - -] [- F4 - -] | [- . . .] . . . |']);
  // A beat later: a pickup.
  assert.deepEqual(phraseText(notes, beats, { offset: 4 }).lines, ['| . C4 D4 E4 | F4 . . . |']);
  // Three beats earlier: the first notes go in the bar before.
  assert.deepEqual(phraseText(notes, beats, { offset: -12 }).lines, ['| . C4 D4 E4 | F4 . . . |']);
});
