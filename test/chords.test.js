import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignChords, chordAt, chordKey } from '../js/chords.js';
import { SongError, resolveSong } from '../js/song.js';
import { arrangeSong } from '../tools/arrange-songs.js';

function chordSong(events) {
  return {
    format: 1,
    title: 'Test',
    tempo: 60,
    beatsPerBar: 4,
    parts: [{ name: 'Chords', buttons: 'chords', sound: 'soft', events }],
  };
}

const C = ['C3', 'E3', 'G3'];
const F = ['F3', 'A3', 'C4'];
const G = ['G3', 'B3', 'D4'];

// One chord event a beat, in the order given.
function eventsOf(...chords) {
  return chords.map((notes, at) => ({ at, length: 1, notes }));
}

function label({ button, sharp, octave }) {
  return `${button}${sharp ? '9' : ''}${octave ? '0' : ''}`;
}

test('chordKey compares sorted pitches, so the order written does not matter', () => {
  assert.equal(chordKey([67, 60, 64]), chordKey([60, 64, 67]));
  assert.notEqual(chordKey([60, 64, 67]), chordKey([64, 67, 72]));
});

test('chords take buttons from the most pressed, ties in order of first appearance', () => {
  const part = resolveSong(chordSong(eventsOf(G, C, F, C, F, C))).parts[0];
  // C three times, then F and G twice and once. F appears after G but is
  // pressed more.
  assert.deepEqual(part.chords.map((chord) => [chord.names.join(' '), label(chord)]), [
    ['C3 E3 G3', '1'],
    ['F3 A3 C4', '2'],
    ['G3 B3 D4', '3'],
  ]);
  assert.deepEqual(part.notes.map((note) => note.button), [3, 1, 2, 1, 2, 1]);
  assert.deepEqual(part.chords.map((chord) => chord.count), [3, 2, 1]);
});

test('a tie goes to the chord that appears first', () => {
  const part = resolveSong(chordSong(eventsOf(F, G, G, F))).parts[0];
  assert.deepEqual(part.chords.map((chord) => chord.names[0]), ['F3', 'G3']);
});

test('the notes of a chord may be written in any order', () => {
  const part = resolveSong(chordSong(eventsOf(['G3', 'C3', 'E3'], C))).parts[0];
  assert.equal(part.chords.length, 1);
  assert.deepEqual(part.notes[0].midis, [48, 52, 55]);
  assert.deepEqual(part.notes[0].names, ['C3', 'E3', 'G3']);
});

test('the octave makes two chords different', () => {
  const part = resolveSong(chordSong(eventsOf(C, ['E3', 'G3', 'C4'], ['C4', 'E4', 'G4']))).parts[0];
  assert.equal(part.chords.length, 3);
  assert.deepEqual(part.notes.map((note) => note.button), [1, 2, 3]);
});

test('chords beyond eight take the octave group, then semitone, then both', () => {
  // 32 different chords, each one note higher than the last, pressed fewer
  // times the later they come.
  const events = [];
  let at = 0;
  for (let i = 0; i < 32; i++) {
    for (let n = 0; n < 32 - i; n++) {
      events.push({ at: at++, length: 1, notes: [`C${2 + Math.floor(i / 12)}`, `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][i % 12]}5`] });
    }
  }
  const { chords } = resolveSong(chordSong(events)).parts[0];
  assert.equal(chords.length, 32);
  const labels = chords.map(label);
  assert.deepEqual(labels.slice(0, 8), ['1', '2', '3', '4', '5', '6', '7', '8']);
  assert.deepEqual(labels.slice(8, 16), ['10', '20', '30', '40', '50', '60', '70', '80']);
  assert.deepEqual(labels.slice(16, 24), ['19', '29', '39', '49', '59', '69', '79', '89']);
  assert.deepEqual(labels.slice(24), ['190', '290', '390', '490', '590', '690', '790', '890']);
  assert.equal(chordAt(chords, 3, false, true), chords[10]);
  assert.equal(chordAt(chords, 3, true, false), chords[18]);
});

test('a part with more than 32 chords is rejected', () => {
  const events = [];
  for (let i = 0; i < 33; i++) {
    events.push({ at: i, length: 1, notes: ['C2', `${['C', 'D', 'E', 'F', 'G', 'A', 'B'][i % 7]}${3 + Math.floor(i / 7)}`] });
  }
  assert.throws(() => resolveSong(chordSong(events)), /33 chords, more than 32/);
  assert.doesNotThrow(() => resolveSong(chordSong(events.slice(0, 32))));
});

test('assignChords counts each event as one press', () => {
  const chord = { midis: [60, 64, 67], names: ['C4', 'E4', 'G4'] };
  assert.equal(assignChords([chord, chord, chord, chord])[0].count, 4);
});

test('invalid chord parts are rejected', () => {
  const invalid = [
    [{ at: 0, length: 1, notes: [] }],
    [{ at: 0, length: 1 }],
    [{ at: 0, length: 1, notes: ['C3', 'H3'] }],
    [{ at: 0, length: 1, notes: ['C3', 'C3'] }],
    [{ at: 0, length: 1, notes: ['C3', 'B#2'] }],
    [{ at: 0, length: 1, notes: C, button: 1 }],
    [{ at: 0, length: 1, notes: C, octave: true }],
    [{ at: 0, do: 'C4' }, { at: 0, length: 1, notes: C }],
    [{ at: 0, notes: C }],
    [{ at: 0.1, length: 1, notes: C }],
    [{ at: 0, length: 2, notes: C }, { at: 1, length: 1, notes: F }],
    [],
  ];
  for (const events of invalid) {
    assert.throws(() => resolveSong(chordSong(events)), SongError, JSON.stringify(events));
  }
});

test('the arrangement tool leaves chord parts alone and counts their chords', () => {
  const data = chordSong(eventsOf(C, F, C));
  const before = JSON.stringify(data);
  const [report] = arrangeSong(data);
  assert.equal(JSON.stringify(data), before);
  assert.deepEqual(report.chords, { chords: 2, modifierPresses: 0 });
});
