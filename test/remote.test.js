import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_CHORD_NOTES, readNote } from '../js/remote.js';

test('a note or chord starts with its sound and pitches', () => {
  assert.deepEqual(readNote({ action: 'on', sound: 'lead', midis: [62] }), { action: 'on', sound: 'lead', midis: [62] });
  assert.deepEqual(readNote({ action: 'on', sound: 'soft', midis: [50, 54, 57] }), { action: 'on', sound: 'soft', midis: [50, 54, 57] });
});

test('a single midi, as older devices sent, is read as one pitch', () => {
  assert.deepEqual(readNote({ action: 'on', sound: 'lead', midi: 62 }), { action: 'on', sound: 'lead', midis: [62] });
  assert.deepEqual(readNote({ action: 'pitch', midi: 63 }), { action: 'pitch', midis: [63] });
});

test('modifiers pressed just after change the pitches', () => {
  assert.deepEqual(readNote({ action: 'pitch', midis: [48, 51, 55] }), { action: 'pitch', midis: [48, 51, 55] });
});

test('a note ends with off', () => {
  assert.deepEqual(readNote({ action: 'off', midis: [1] }), { action: 'off' });
});

test('a drum hit carries its button, 0 to 9', () => {
  assert.deepEqual(readNote({ action: 'hit', drum: 0 }), { action: 'hit', drum: 0 });
  assert.deepEqual(readNote({ action: 'hit', drum: 9 }), { action: 'hit', drum: 9 });
});

test('only the fields a note needs are kept', () => {
  assert.deepEqual(readNote({ action: 'hit', drum: 5, type: 'note', from: 3, extra: 'x' }), { action: 'hit', drum: 5 });
});

test('invalid notes are rejected', () => {
  const invalid = [
    null,
    'on',
    {},
    { action: 'play', midis: [60] },
    { action: 'on', midis: [60] },
    { action: 'on', sound: 3, midis: [60] },
    { action: 'on', sound: 'lead', midis: [] },
    { action: 'on', sound: 'lead', midis: [60.5] },
    { action: 'on', sound: 'lead', midis: [128] },
    { action: 'on', sound: 'lead', midis: [-1] },
    { action: 'on', sound: 'lead', midis: Array.from({ length: MAX_CHORD_NOTES + 1 }, (_, i) => 40 + i) },
    { action: 'on', sound: 'lead' },
    { action: 'pitch', midis: 'C4' },
    { action: 'hit', drum: 10 },
    { action: 'hit', drum: -1 },
    { action: 'hit', drum: '5' },
    { action: 'hit' },
  ];
  for (const message of invalid) {
    assert.equal(readNote(message), null, JSON.stringify(message));
  }
});
