import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { convertMidi } from '../js/convert.js';
import { readMidi } from '../js/midi.js';
import { DRUM_KIT } from '../js/drums.js';
import { DIVISION, writeMidi } from '../js/midi-write.js';

const DRUM_NOTES = Object.fromEntries(Object.entries(DRUM_KIT).map(([button, sound]) => [button, sound.note]));
import { readSong } from '../js/notation.js';
import { resolveSong } from '../js/song.js';

const songFile = (file) => JSON.parse(readFileSync(new URL(`../songs/${file}`, import.meta.url), 'utf8'));
const SONGS = JSON.parse(readFileSync(new URL('../songs/index.json', import.meta.url), 'utf8'));

function song(text) {
  const result = readSong(text);
  assert.deepEqual(result.mistakes, []);
  return result.song;
}

// Reads `json` written as MIDI back into a song, each part from its own
// track as the kind it was.
function roundTrip(json) {
  const midi = readMidi(writeMidi(json));
  const parts = json.parts.map((part, index) => ({
    name: part.name,
    kind: part.buttons,
    source: { track: index + 1, channel: null },
    ...(part.sound ? { sound: part.sound } : {}),
  }));
  return convertMidi(midi, { title: json.title, composer: json.composer, parts }).song;
}

// What a part plays: each note's start, length, pitches and velocity, and
// how loud it sounds.
function played(part) {
  return part.notes.map((note) => ({
    start: Math.round(note.startBeat * 12),
    length: part.buttons === 'drums' ? null : Math.round(note.lengthBeats * 12),
    pitches: part.buttons === 'drums' ? note.sounds : part.buttons === 'chords' ? note.midis : [note.midi],
    velocity: note.velocity,
    loudness: Math.round(note.loudness * 100) / 100,
  }));
}

test('the file has a conductor track, then a track for each part', () => {
  const json = song(`title: Mixed
tempo: 100
time: 3/4
tempo changes:
  2: 80
part: acoustic-bass
volume: 50
pan: -100
reverb: 40
positions:
  1: G3
| G3 A3 B3 | C4 - - |
part:
C = C3 E3 G3
| C - - | C@100 - - |
part:
A | HH OH CY |
B | BD SD . |
`);
  const midi = readMidi(writeMidi(json));
  assert.equal(midi.format, 1);
  assert.equal(midi.division, DIVISION);
  assert.equal(midi.tracks.length, 4);
  assert.deepEqual(midi.tracks.map((track) => track.name), ['Mixed', 'Acoustic bass', 'Strings', 'Pop drums']);
  assert.deepEqual(midi.timeSignatures.map((s) => [s.numerator, s.denominator]), [[3, 4]]);
  assert.deepEqual(midi.tempos.map((t) => [t.tick, Math.round(t.tempo)]), [[0, 100], [3 * DIVISION, 80]]);
  // G major: one sharp.
  assert.deepEqual(midi.keySignatures.map((k) => k.sharps), [1]);
  const [, melody, chords, drums] = midi.tracks;
  // Each instrument's General MIDI program, and the chord part's default,
  // strings.
  assert.deepEqual(melody.programs.map((p) => p.program), [32]);
  assert.deepEqual(chords.programs.map((p) => p.program), [48]);
  // A drum kit's program, on channel 10.
  assert.deepEqual(drums.programs.map((p) => [p.channel, p.program]), [[9, 0]]);
  // Channels in order, the drums on channel 10.
  assert.deepEqual([melody, chords, drums].map((track) => track.channels), [[0], [1], [9]]);
  // The mix volume as controller 7, and the part's volume as 11.
  assert.equal(melody.controllers.find((c) => c.controller === 7).value, 64);
  assert.equal(chords.notes.length, 6);
  assert.deepEqual(chords.notes.slice(3).map((n) => n.velocity), [127, 127, 127]);
  assert.deepEqual(drums.notes.map((n) => n.pitch).sort(), [DRUM_NOTES[4], DRUM_NOTES[5], DRUM_NOTES[9], DRUM_NOTES[6], DRUM_NOTES[0]].sort());
});

test('triplets fall on whole ticks', () => {
  const json = song('title: T\ntempo: 100\ntime: 4/4\npart:\n| [C4 D4 E4] [F4 - G4] [- A4 -] B4 |\n');
  const notes = readMidi(writeMidi(json)).tracks[1].notes;
  assert.deepEqual(notes.map((n) => [n.start, n.end]), [
    [0, 160], [160, 320], [320, 480], [480, 800], [800, 1120], [1120, 1440], [1440, 1920],
  ]);
});

test('tempo and volume changes on the triplet grid are written and read back where they were', () => {
  const json = song(`title: T
tempo: 100
time: 4/4
tempo changes:
  1.2.t2: 80
  1.3.t3: 120
part:
volume changes:
  1.2.t3: 50
| C4 [D4 E4 F4] G4 [A4 B4 C5] |
`);
  const original = resolveSong(json);
  const back = resolveSong(roundTrip(json));
  assert.deepEqual(back.tempoChanges.map((c) => [c.beat, c.tempo]), [[4 / 3, 80], [8 / 3, 120]]);
  assert.deepEqual(back.tempoChanges.map((c) => [c.beat, c.tempo]), original.tempoChanges.map((c) => [c.beat, c.tempo]));
  assert.deepEqual(back.parts[0].volumes, original.parts[0].volumes);
  assert.deepEqual(played(back.parts[0]), played(original.parts[0]));
});

for (const file of SONGS) {
  test(`${file} written as MIDI and read back gives the same notes, tempo and dynamics`, () => {
    const original = resolveSong(songFile(file));
    const back = resolveSong(roundTrip(songFile(file)));
    assert.equal(back.tempo, original.tempo);
    assert.deepEqual(back.tempoChanges.map((c) => [c.beat, c.tempo]), original.tempoChanges.map((c) => [c.beat, c.tempo]));
    assert.equal(back.beatsPerBar, original.beatsPerBar);
    assert.equal(back.parts.length, original.parts.length);
    original.parts.forEach((part, index) => {
      assert.deepEqual(played(back.parts[index]), played(part), part.name);
    });
  });
}
