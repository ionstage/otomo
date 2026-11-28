import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRUM_KIT, drumGroup, drumNotes } from '../js/drums.js';
import { SongError, resolveSong } from '../js/song.js';
import { arrangeSong } from '../tools/arrange-songs.js';

// At 60 BPM one beat is one second.
export function drumSong(events) {
  return {
    format: 1,
    title: 'Test',
    tempo: 60,
    beatsPerBar: 4,
    parts: [{ name: 'Drums', buttons: 'drums', events }],
  };
}

export function drumPart(events) {
  return resolveSong(drumSong(events)).parts[0];
}

test('the kit has ten sounds in two groups', () => {
  assert.deepEqual(Object.keys(DRUM_KIT).map(Number).sort(), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual([1, 2, 3, 4, 9, 0].map(drumGroup), ['A', 'A', 'A', 'A', 'A', 'A']);
  assert.deepEqual([5, 6, 7, 8].map(drumGroup), ['B', 'B', 'B', 'B']);
});

test('drum hits resolve to notes sorted by time, group A first in a pair', () => {
  const part = drumPart([
    { at: 0, button: 5 },
    { at: 0, button: 4 },
    { at: 0.5, button: 0 },
    { at: 1, button: 6 },
  ]);
  assert.equal(part.buttons, 'drums');
  assert.deepEqual(part.notes.map((note) => [note.start, note.button, note.group]), [
    [0, 4, 'A'], [0, 5, 'B'], [0.5, 0, 'A'], [1, 6, 'B'],
  ]);
  // A hit is drawn a sixteenth wide, and the song still ends on a bar line.
  assert.equal(part.notes[3].lengthBeats, 0.25);
});

test('a hit on the last beat of a bar keeps the bar', () => {
  assert.equal(resolveSong(drumSong([{ at: 4, button: 0 }])).lengthBeats, 8);
});

test('each group has one hit at a time, a sixteenth note apart at least', () => {
  assert.doesNotThrow(() => drumPart([{ at: 0, button: 4 }, { at: 0.25, button: 9 }, { at: 0.25, button: 5 }]));
  assert.throws(() => drumPart([{ at: 0, button: 4 }, { at: 0, button: 1 }]), /two hits at once/);
  assert.throws(() => drumPart([{ at: 0, button: 5 }, { at: 0, button: 6 }]), /two hits at once/);
  // Triplets are a third apart, which is enough.
  assert.doesNotThrow(() => drumPart([{ at: 0, button: 6 }, { at: 0.3333, button: 6 }, { at: 0.6667, button: 6 }]));
  // A sixteenth note and a triplet together are closer than a sixteenth.
  assert.throws(() => drumPart([{ at: 0.25, button: 3 }, { at: 0.3333, button: 2 }]), /closer than a sixteenth/);
});

test('invalid drum parts are rejected', () => {
  const invalid = [
    [{ at: 0, button: 10 }],
    [{ at: 0, button: -1 }],
    [{ at: 0, button: '5' }],
    [{ at: 0 }],
    [{ at: 0, length: 1, button: 5 }],
    [{ at: 0, button: 5, sharp: true }],
    [{ at: 0, do: 'C4' }, { at: 0, button: 5 }],
    [{ at: 0.1, button: 5 }],
    [{ at: 1 / 6, button: 5 }],
    [],
  ];
  for (const events of invalid) {
    assert.throws(() => resolveSong(drumSong(events)), SongError, JSON.stringify(events));
  }
});

test('beginner and intermediate merge a pair into its group B note', () => {
  const part = drumPart([{ at: 0, button: 4 }, { at: 0, button: 5 }, { at: 1, button: 9 }, { at: 2, button: 6 }]);
  assert.equal(drumNotes(part, 'advanced'), part.notes);
  for (const difficulty of ['beginner', 'intermediate']) {
    const notes = drumNotes(part, difficulty);
    assert.deepEqual(notes.map((note) => [note.button, note.sounds]), [[5, [4, 5]], [9, [9]], [6, [6]]], difficulty);
  }
});

test('the arrangement tool leaves drums parts alone', () => {
  const data = drumSong([{ at: 0, button: 5 }]);
  const [report] = arrangeSong(data);
  assert.equal(report.skipped, 'it is a drums part');
});
