import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignChords, chordAt, chordKey } from '../js/chords.js';
import { createPartJudge, pressChord } from '../js/judge.js';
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

// Nine chords, so the ninth takes button 1 with the octave modifier. C is
// pressed most, then the eight others once each in order. The last, at beat
// 9, is the ninth: C3–E3–A3, on 1 with "0".
function nineChordPart() {
  const others = [F, G, ['A2', 'C3', 'E3'], ['D3', 'F3', 'A3'], ['E3', 'G3', 'B3'], ['B2', 'D3', 'F3'], ['C3', 'F3', 'A3'], ['C3', 'E3', 'A3']];
  return resolveSong(chordSong(eventsOf(C, C, ...others))).parts[0];
}

const press = (button, sharp = false, octave = false) => ({ button, sharp, octave });

test('chord notes take the button and group of their chord', () => {
  const part = nineChordPart();
  const ninth = part.notes[9];
  assert.deepEqual([ninth.button, ninth.sharp, ninth.octave], [1, false, true]);
  assert.equal(ninth.chord, part.chords[8]);
});

test('beginner: any button plays the written chord', () => {
  const part = nineChordPart();
  const judge = createPartJudge(part, 'beginner');
  const result = judge.press(9, press(5, true, false));
  assert.equal(result.correct, true);
  assert.deepEqual(pressChord(part, 'beginner', press(5, true, false), result.note, 9), [48, 52, 57]);
});

test('intermediate: the button decides, and the game supplies the group', () => {
  const part = nineChordPart();
  // The written chord is 1 with "0". Button 1 alone is right.
  const judge = createPartJudge(part, 'intermediate');
  const right = judge.press(9, press(1));
  assert.equal(right.correct, true);
  assert.deepEqual(pressChord(part, 'intermediate', press(1), right.note, 9), [48, 52, 57]);
  // A wrong button is wrong, and sounds its own chord in the written group:
  // there is none on 2 with "0", so it is silent.
  const other = createPartJudge(part, 'intermediate');
  const wrong = other.press(9, press(2));
  assert.equal(wrong.correct, false);
  assert.deepEqual(pressChord(part, 'intermediate', press(2), wrong.note, 9), []);
  // In the group with no modifier, a wrong button sounds its own chord.
  const first = createPartJudge(part, 'intermediate');
  const early = first.press(2, press(3, true, true));
  assert.equal(early.correct, false);
  assert.deepEqual(pressChord(part, 'intermediate', press(3, true, true), early.note, 2), part.chords[2].midis);
  // Modifiers pressed in intermediate do not matter.
  assert.equal(createPartJudge(part, 'intermediate').press(0, press(1, true, true)).correct, true);
});

test('advanced: the button and modifiers must match, with one way to play each chord', () => {
  const part = nineChordPart();
  const cases = [
    [press(1, false, true), true],
    [press(1), false],
    [press(1, true, true), false],
    [press(1, true, false), false],
  ];
  for (const [input, expected] of cases) {
    assert.equal(createPartJudge(part, 'advanced').press(9, input).correct, expected, JSON.stringify(input));
  }
  // It sounds exactly the chord pressed, or nothing where no chord is.
  assert.deepEqual(pressChord(part, 'advanced', press(2), null, 9), part.chords[1].midis);
  assert.deepEqual(pressChord(part, 'advanced', press(1, false, true), null, 0), part.chords[8].midis);
  assert.deepEqual(pressChord(part, 'advanced', press(4, true, false), null, 0), []);
});

test('advanced: a modifier pressed just after the button still picks the group', () => {
  const part = nineChordPart();
  const judge = createPartJudge(part, 'advanced');
  assert.equal(judge.press(9, press(1)).correct, false);
  const { correct, changed } = judge.amend(9.04, { sharp: false, octave: true });
  assert.equal(correct, true);
  assert.equal(changed, true);
  judge.release(10);
  assert.equal(judge.states[9].score, 100);
});

test('a chord is scored on timing and duration, like a note', () => {
  const part = resolveSong(chordSong([{ at: 1, length: 2, notes: C }])).parts[0];
  const judge = createPartJudge(part, 'advanced');
  judge.press(1.125, press(1));
  judge.release(1.625);
  // Timing 50, duration 25.
  assert.equal(judge.states[0].score, 37.5);
});

test('a new press replaces the held chord', () => {
  const part = resolveSong(chordSong(eventsOf(C, F))).parts[0];
  const judge = createPartJudge(part, 'advanced');
  judge.press(0, press(1));
  judge.press(0.6, press(2));
  assert.equal(judge.states[0].releaseTime, 0.6);
  assert.equal(judge.states[1].result, null);
});
