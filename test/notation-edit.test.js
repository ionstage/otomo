import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transpose } from '../js/notation-edit.js';

const SONG = `title: T
tempo: 100
time: 4/4
part: Melody
positions:
  1: C4
| C4 [D4@90 E4] F4 B4 | C5 - - . |  // up | C4
part: Chords
C = C3 E3 G3
F = F3 A3 C4  // F major
| C - F - |
part: Drums
B | BD SD BD SD |
`;

// Applies an edit's result to the text.
const apply = (text, result) => text.slice(0, result.from) + result.insert + text.slice(result.to);

test('the selected notes move a semitone, keeping velocity', () => {
  const from = SONG.indexOf('| C4 [');
  const to = SONG.indexOf('|  // up') + 1;
  const result = transpose(SONG, from, to, 1);
  const after = apply(SONG, result);
  assert.match(after, /\| C#4 \[D#4@90 F4\] F#4 C5 \| C#5 - - \. \|  \/\/ up \| C4/);
  // The selection covers the changed text.
  assert.equal(after.slice(...result.select), '| C#4 [D#4@90 F4] F#4 C5 | C#5 - - . |');
  // Headings, such as scale positions, are left alone.
  assert.match(after, /1: C4/);
});

test('down, and with flats', () => {
  const from = SONG.indexOf('| C4 [');
  const to = from + '| C4 [D4@90 E4]'.length;
  assert.match(apply(SONG, transpose(SONG, from, to, -1, { flats: true })), /\| B3 \[Db4@90 Eb4\] F4/);
  assert.match(apply(SONG, transpose(SONG, from, to, -1)), /\| B3 \[C#4@90 D#4\] F4/);
});

test("a chord part's definitions move, and its chord names stay", () => {
  const from = SONG.indexOf('C = C3');
  const to = SONG.indexOf('| C - F - |') + '| C - F - |'.length;
  const after = apply(SONG, transpose(SONG, from, to, 2));
  assert.match(after, /C = D3 F#3 A3\nF = G3 B3 D4  \/\/ F major\n\| C - F - \|/);
});

test('drums and selections with no notes are refused', () => {
  const from = SONG.indexOf('B | BD');
  assert.match(transpose(SONG, from, from + 15, 1).error, /no notes/);
  assert.match(transpose(SONG, 0, 10, 1).error, /no notes/);
});

test('a note at the edge of the range is refused', () => {
  const text = 'title: T\ntempo: 1\ntime: 4/4\npart: P\n| G9 - - - |\n';
  assert.match(transpose(text, text.indexOf('|'), text.length, 1).error, /G9 cannot go higher/);
});
