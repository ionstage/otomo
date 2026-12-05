import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_CHORD_NOTES, MAX_LOUDNESS, readNote } from '../js/remote.js';

test('a note or chord starts with its sound and pitches', () => {
  assert.deepEqual(readNote({ action: 'on', sound: 'lead', midis: [62], loudness: 0.5 }), { action: 'on', sound: 'lead', midis: [62], loudness: 0.5 });
  assert.deepEqual(readNote({ action: 'on', sound: 'soft', midis: [50, 54, 57], loudness: 1.5 }), { action: 'on', sound: 'soft', midis: [50, 54, 57], loudness: 1.5 });
});

test('a single midi, as older devices sent, is read as one pitch', () => {
  assert.deepEqual(readNote({ action: 'on', sound: 'lead', midi: 62 }), { action: 'on', sound: 'lead', midis: [62], loudness: 1 });
  assert.deepEqual(readNote({ action: 'pitch', midi: 63 }), { action: 'pitch', midis: [63] });
});

test('modifiers pressed just after change the pitches', () => {
  assert.deepEqual(readNote({ action: 'pitch', midis: [48, 51, 55] }), { action: 'pitch', midis: [48, 51, 55] });
});

test('a note ends with off', () => {
  assert.deepEqual(readNote({ action: 'off', midis: [1] }), { action: 'off' });
});

test('a drum hit carries its button, 0 to 9', () => {
  assert.deepEqual(readNote({ action: 'hit', drum: 0, loudness: 1.2 }), { action: 'hit', drum: 0, loudness: 1.2 });
  assert.deepEqual(readNote({ action: 'hit', drum: 9, loudness: 0 }), { action: 'hit', drum: 9, loudness: 0 });
});

test('a note or hit with no loudness, from an older device, is at 1', () => {
  assert.deepEqual(readNote({ action: 'on', sound: 'lead', midis: [62] }), { action: 'on', sound: 'lead', midis: [62], loudness: 1 });
  assert.deepEqual(readNote({ action: 'hit', drum: 4 }), { action: 'hit', drum: 4, loudness: 1 });
});

test('only the fields a note needs are kept', () => {
  assert.deepEqual(readNote({ action: 'hit', drum: 5, loudness: 1, type: 'note', from: 3, extra: 'x' }), { action: 'hit', drum: 5, loudness: 1 });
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
    { action: 'on', sound: 'lead', midis: [60], loudness: -0.1 },
    { action: 'on', sound: 'lead', midis: [60], loudness: MAX_LOUDNESS + 0.1 },
    { action: 'on', sound: 'lead', midis: [60], loudness: '1' },
    { action: 'hit', drum: 5, loudness: NaN },
    { action: 'hit', drum: 5, loudness: Infinity },
  ];
  for (const message of invalid) {
    assert.equal(readNote(message), null, JSON.stringify(message));
  }
});
