import assert from 'node:assert/strict';
import { test } from 'node:test';
import { itemAt, itemsIn, mapText, positionAt } from '../js/notation-map.js';

const SONG = `title: T
tempo: 100
time: 3/4

part: Melody
| C4 [D4 E4] F4 | G4 - . |  // a comment | not music
| [A4 B4 C5] - - |

part: Drums
A | HH HH OH |
B | BD SD BD |
`;

const at = (text, needle, nth = 0) => {
  let index = -1;
  for (let i = 0; i <= nth; i++) {
    index = text.indexOf(needle, index + 1);
  }
  return index;
};

test('each item of music has its position, part and place in the text', () => {
  const map = mapText(SONG);
  assert.equal(map.bpb, 3);
  assert.deepEqual(map.parts.map((part) => part.name), ['Melody', 'Drums']);
  const melody = map.parts[0].items;
  assert.deepEqual(melody.map((item) => [item.text, item.ticks, item.size]), [
    ['C4', 0, 12], ['D4', 12, 6], ['E4', 18, 6], ['F4', 24, 12],
    ['G4', 36, 12], ['-', 48, 12], ['.', 60, 12],
    ['A4', 72, 4], ['B4', 76, 4], ['C5', 80, 4], ['-', 84, 12], ['-', 96, 12],
  ]);
  assert.equal(SONG.slice(melody[2].from, melody[2].to), 'E4');
  // A comment, even one with a |, is not music.
  assert.ok(melody.every((item) => item.text !== 'not'));
  // A drums part's groups count their bars apart.
  const drums = map.parts[1].items;
  assert.deepEqual(drums.map((item) => [item.text, item.group, item.ticks]), [
    ['HH', 'A', 0], ['HH', 'A', 12], ['OH', 'A', 24], ['BD', 'B', 0], ['SD', 'B', 12], ['BD', 'B', 24],
  ]);
});

test('the position at a place in the text', () => {
  const map = mapText(SONG);
  assert.deepEqual(positionAt(map, at(SONG, 'E4')), { part: 0, ticks: 18 });
  // Inside a note's name, and in the space after it.
  assert.deepEqual(positionAt(map, at(SONG, 'E4') + 1), { part: 0, ticks: 18 });
  assert.deepEqual(positionAt(map, at(SONG, 'F4') - 2), { part: 0, ticks: 18 });
  // At the start of a line, its first item.
  assert.deepEqual(positionAt(map, at(SONG, '| [A4')), { part: 0, ticks: 72 });
  // A part's heading gives the part, with no position.
  assert.deepEqual(positionAt(map, at(SONG, 'part: Drums')), { part: 1, ticks: null });
  assert.deepEqual(positionAt(map, at(SONG, 'BD SD')), { part: 1, ticks: 0 });
  // The song's heading belongs to no part.
  assert.deepEqual(positionAt(map, 0), { part: null, ticks: null });
});

test('the item sounding at a position, a held note giving its hold', () => {
  const map = mapText(SONG);
  assert.equal(itemAt(map, 0, 18).text, 'E4');
  // Between E4's start and F4's.
  assert.equal(itemAt(map, 0, 21).text, 'E4');
  // During G4's hold.
  assert.equal(itemAt(map, 0, 50).ticks, 48);
  assert.equal(itemAt(map, 5, 0), null);
});

test('the items within a selection', () => {
  const map = mapText(SONG);
  const from = at(SONG, 'D4');
  const to = at(SONG, 'F4') + 2;
  const { part, items } = itemsIn(map, from, to);
  assert.equal(part, 0);
  assert.deepEqual(items.map((item) => item.text), ['D4', 'E4', 'F4']);
  assert.equal(itemsIn(map, 0, 5), null);
});

test('a text with mistakes is still mapped', () => {
  const map = mapText('title: T\ntempo: 1\ntime: 4/4\npart: P\n| C4 D4 | E4 [F4 G4 |\n');
  assert.deepEqual(map.parts[0].items.map((item) => [item.text, item.ticks]), [['C4', 0], ['D4', 12], ['E4', 48], ['F4', 60], ['G4', 66]]);
});
