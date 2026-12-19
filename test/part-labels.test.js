import assert from 'node:assert/strict';
import { test } from 'node:test';
import { partLabels } from '../js/part-labels.js';

test('a part is shown by its instrument, with its kind', () => {
  assert.deepEqual(partLabels([
    { buttons: 'scale', sound: 'flute', melody: true },
    { buttons: 'scale', sound: 'piano' },
    { buttons: 'chords', sound: 'strings' },
    { buttons: 'scale', sound: 'acoustic-bass' },
    { buttons: 'drums', sound: 'pop-drums' },
  ]), [
    { label: 'Flute', kind: 'melody' },
    { label: 'Piano', kind: 'scale' },
    { label: 'Strings', kind: 'chords' },
    { label: 'Acoustic bass', kind: 'scale' },
    { label: 'Pop drums', kind: 'drums' },
  ]);
});

test('parts on the same instrument are numbered from 1 in the song\'s order, the melody too', () => {
  assert.deepEqual(partLabels([
    { buttons: 'scale', sound: 'piano', melody: true },
    { buttons: 'chords', sound: 'strings' },
    { buttons: 'scale', sound: 'piano' },
    { buttons: 'chords', sound: 'piano' },
  ]).map(({ label }) => label), ['Piano 1', 'Strings', 'Piano 2', 'Piano 3']);
});

test('a part with no instrument, or one the game does not have, shows the one it plays', () => {
  assert.deepEqual(partLabels([
    { buttons: 'scale' },
    { buttons: 'chords', sound: 'kazoo' },
    { buttons: 'scale', sound: 'kazoo' },
  ]).map(({ label }) => label), ['Piano 1', 'Strings', 'Piano 2']);
});

test('only a scale part is the melody', () => {
  assert.deepEqual(partLabels([{ buttons: 'chords', sound: 'piano', melody: true }]), [{ label: 'Piano', kind: 'chords' }]);
});
