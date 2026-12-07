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

// --- Lengthening and moving ---

import { changeSelection } from '../js/notation-edit.js';

const head = 'title: T\ntempo: 100\ntime: 4/4\npart: P\n';

// The text after changing the selection from the first `start` to the end
// of `end`, and the text selected after.
function changed(text, start, end, change) {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from) + end.length;
  const result = changeSelection(text, from, to, change);
  if (result.error) {
    return { error: result.error };
  }
  const after = text.slice(0, result.from) + result.insert + text.slice(result.to);
  return { text: after, selected: after.slice(...result.select) };
}

test('a note lengthened grows into the rest after it, and moves no note', () => {
  const text = `${head}| C4 . D4 E4 |\n`;
  const grown = changed(text, 'C4', 'C4', 'longer');
  assert.equal(grown.text, `${head}| C4 [- . . .] D4 E4 |\n`);
  assert.equal(grown.selected, 'C4');
  // With no rest after it, there is nothing to grow into.
  assert.match(changed(text, 'D4', 'D4', 'longer').error, /no rest after the selected notes/);
});

test('of several notes lengthened, those with a rest after them grow, and the others stay', () => {
  const text = `${head}| C4 D4 . E4 |\n`;
  assert.equal(changed(text, 'C4', 'E4', 'longer').text, `${head}| C4 D4 [- . . .] E4 | [- . . .] . . . |\n`);
  // The last note of the part grows past its last bar.
  assert.equal(changed(`${head}| C4 D4 E4 F4 |\n`, 'C4', 'F4', 'longer').text, `${head}| C4 D4 E4 F4 | [- . . .] . . . |\n`);
});

test('a note shortened leaves a rest, but not below a sixteenth', () => {
  const text = `${head}| C4 D4 [E4 F4 . G4] A4 |\n`;
  assert.equal(changed(text, 'C4', 'C4', 'shorter').text, `${head}| [C4 - - .] D4 [E4 F4 . G4] A4 |\n`);
  assert.match(changed(text, 'E4', 'E4', 'shorter').error, /E4 is already a sixteenth/);
});

test('notes move later or earlier together, across a bar line', () => {
  const text = `${head}| C4 D4 E4 F4 | G4 - - - |\n`;
  const later = changed(text, 'E4', 'F4', 'later');
  assert.equal(later.text, `${head}| C4 D4 [. E4 - -] [- F4 - -] | [- G4 - -] - - - |\n`);
  assert.equal(later.selected, 'E4 - -] [- F4');
  const earlier = changed(text, 'D4', 'D4', 'earlier');
  assert.equal(earlier.text, `${head}| [C4 - - D4] [- - - .] E4 F4 | G4 - - - |\n`);
  assert.match(changed(text, 'C4', 'C4', 'earlier').error, /at the start/);
});

test('a neighbour that would be shorter than a sixteenth stops the change', () => {
  const text = `${head}| [C4 D4 E4 F4] G4 A4 B4 |\n`;
  assert.match(changed(text, 'C4', 'C4', 'later').error, /D4 would be shorter than a sixteenth/);
});

test('triplet notes are refused, with the reason', () => {
  const text = `${head}| [C4 D4 E4] F4 G4 A4 |\n`;
  assert.match(changed(text, 'D4', 'D4', 'longer').error, /D4 is a triplet note/);
  // A neighbour on triplets cannot be shortened by a sixteenth either.
  assert.match(changed(`${head}| C4 [D4 E4 F4] G4 A4 |\n`, 'C4', 'C4', 'later').error, /D4 is a triplet note/);
});

test('only the lines changed are rewritten, keeping their comments', () => {
  const text = `${head}| C4 D4 E4 . |  // first\n| [G4 A4] B4 - - |  // second\n`;
  const result = changed(text, 'E4', 'E4', 'longer');
  assert.equal(result.text, `${head}| C4 D4 E4 [- . . .] |  // first\n| [G4 A4] B4 - - |  // second\n`);
});

test('a note moved past the last bar adds a bar to the last line', () => {
  const text = `${head}| C4 D4 E4 F4 |\n`;
  assert.equal(changed(text, 'F4', 'F4', 'later').text, `${head}| C4 D4 E4 [. F4 - -] | [- . . .] . . . |\n`);
});

test('drum hits move, each group in its line, and have no length', () => {
  const text = `${head.replace('part: P', 'part: D')}A | HH HH HH HH |\nB | BD . SD . |\n`;
  const moved = changed(text, 'SD', 'SD', 'later');
  assert.equal(moved.text, `${head.replace('part: P', 'part: D')}A | HH HH HH HH |\nB | BD . [. SD . .] . |\n`);
  assert.match(changed(text, 'SD', 'SD', 'longer').error, /no length/);
  // A hit cannot land on another of its group.
  assert.match(changed(`${head.replace('part: P', 'part: D')}B | [BD SD . .] . . . |\n`, 'BD', 'BD', 'later').error, /would land on SD/);
});

test('a selection with no notes is refused', () => {
  assert.match(changeSelection(`${head}| C4 - - - |\n`, 0, 5, 'longer').error, /Select some music/);
  const text = `${head}| . . . . |\n`;
  assert.match(changeSelection(text, text.indexOf('|'), text.length, 'later').error, /no notes/);
});
