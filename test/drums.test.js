import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRUM_KIT, drumGroup, drumNotes, drumPressSounds } from '../js/drums.js';
import { createPartJudge, playedNotes } from '../js/judge.js';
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

// The buttons of the sounds a press plays.
const pressButtons = (...args) => drumPressSounds(...args).map((sound) => sound.button);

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

const hit = (button) => ({ button, sharp: false, octave: false });

// A pair of closed hi-hat and bass drum on beat 1, an open hi-hat on beat 2
// and a snare on beat 3.
function kitPart() {
  return drumPart([{ at: 1, button: 4 }, { at: 1, button: 5 }, { at: 2, button: 9 }, { at: 3, button: 6 }]);
}

test('only timing is judged, with duration counted as 100', () => {
  const part = drumPart([{ at: 1, button: 6 }, { at: 2, button: 6 }]);
  const judge = createPartJudge(part, 'advanced');
  assert.equal(judge.press(1, hit(6)).correct, true);
  assert.equal(judge.states[0].score, 100);
  judge.press(2.125, hit(6));
  // Timing 50, duration 100, with no release.
  assert.equal(judge.states[1].score, 75);
  judge.release(2.13);
  assert.equal(judge.states[1].score, 75);
  assert.equal(judge.finish(4).score, 87.5);
});

test('advanced: each group is judged on its own, both buttons of a pair', () => {
  const part = kitPart();
  const judge = createPartJudge(part, 'advanced');
  assert.equal(judge.press(1.01, hit(5)).note, part.notes[1]);
  assert.equal(judge.press(1.02, hit(4)).note, part.notes[0]);
  assert.deepEqual(judge.states.slice(0, 2).map((state) => state.result), ['correct', 'correct']);
  // A press is matched only within its own group: there is no group B note
  // near beat 2.
  assert.equal(judge.press(2, hit(8)).note, null);
  assert.equal(judge.states[2].result, null);
  // The open hi-hat is a sound button of group A.
  assert.equal(judge.press(2, hit(9)).correct, true);
  // A wrong button in the right group is wrong.
  assert.equal(judge.press(3, hit(7)).correct, false);
});

test('advanced: an unplayed tom before a pair does not take the cymbal press', () => {
  // At 110 BPM, as in "When the Saints Go Marching In": a fill of 3, 2, 1 in
  // sixteenths, then the cymbal with the bass drum.
  const part = resolveSong({
    ...drumSong([
      { at: 1.25, button: 3 }, { at: 1.5, button: 2 }, { at: 1.75, button: 1 },
      { at: 2, button: 0 }, { at: 2, button: 5 },
    ]),
    tempo: 110,
  }).parts[0];
  const judge = createPartJudge(part, 'advanced');
  const cymbal = part.notes[3];
  // The fill is left unplayed, and the pair is pressed 80 ms early, nearer
  // to the low tom than to the cymbal.
  assert.equal(judge.press(cymbal.start - 0.08, hit(5)).correct, true);
  const { note, correct } = judge.press(cymbal.start - 0.08, hit(0));
  assert.equal(note, cymbal);
  assert.equal(correct, true);
  judge.update(cymbal.start + 0.5);
  assert.deepEqual(judge.states.map((state) => state.result), ['missed', 'missed', 'missed', 'correct', 'correct']);
});

test('advanced: a wrong button in one group leaves the other group alone', () => {
  const part = kitPart();
  const judge = createPartJudge(part, 'advanced');
  assert.equal(judge.press(1, hit(3)).correct, false);
  assert.equal(judge.press(1, hit(5)).correct, true);
  assert.deepEqual(judge.states.slice(0, 2).map((state) => state.result), ['wrong', 'correct']);
  assert.equal(judge.finish(4).score, 25);
});

test('advanced sounds exactly the button pressed', () => {
  const part = kitPart();
  const notes = playedNotes(part, 'advanced');
  assert.deepEqual(pressButtons(notes, 'advanced', hit(4), notes[0], 1), [4]);
  assert.deepEqual(pressButtons(notes, 'advanced', hit(0), null, 5), [0]);
});

test('intermediate: a pair is one note on its group B button, which sounds both', () => {
  const part = kitPart();
  const notes = playedNotes(part, 'intermediate');
  assert.equal(notes.length, 3);
  const judge = createPartJudge(part, 'intermediate');
  const result = judge.press(1, hit(5));
  assert.equal(result.correct, true);
  assert.deepEqual(pressButtons(notes, 'intermediate', hit(5), result.note, 1), [4, 5]);
  // 9 and 0 are pressed like any other button.
  assert.equal(judge.press(2, hit(9)).correct, true);
  assert.equal(judge.finish(4).score, 200 / 3);
});

test("intermediate: the pair's group A button is wrong and plays only its own sound", () => {
  const part = kitPart();
  const notes = playedNotes(part, 'intermediate');
  const judge = createPartJudge(part, 'intermediate');
  const result = judge.press(1, hit(4));
  assert.equal(result.correct, false);
  assert.deepEqual(pressButtons(notes, 'intermediate', hit(4), result.note, 1), [4]);
  // Any other wrong button plays its own sound too.
  const other = createPartJudge(part, 'intermediate').press(3, hit(8));
  assert.equal(other.correct, false);
  assert.deepEqual(pressButtons(notes, 'intermediate', hit(8), other.note, 3), [8]);
  // So does a press with no note in range.
  assert.deepEqual(pressButtons(notes, 'intermediate', hit(6), null, 5), [6]);
});

test('intermediate: the player presses one button at each moment', () => {
  const part = kitPart();
  const judge = createPartJudge(part, 'intermediate');
  judge.press(1, hit(5));
  // A second press at the pair finds no note left to match.
  assert.equal(judge.press(1.01, hit(4)).note, null);
});

test('beginner: any button at the right moment plays the written sounds', () => {
  const part = kitPart();
  const notes = playedNotes(part, 'beginner');
  const judge = createPartJudge(part, 'beginner');
  const pair = judge.press(1, hit(2));
  assert.equal(pair.correct, true);
  assert.deepEqual(pressButtons(notes, 'beginner', hit(2), pair.note, 1), [4, 5]);
  const snare = judge.press(3.05, hit(8));
  assert.equal(snare.correct, true);
  assert.deepEqual(pressButtons(notes, 'beginner', hit(8), snare.note, 3.05), [6]);
  // With no note in range, the nearest note's sounds.
  assert.deepEqual(pressButtons(notes, 'beginner', hit(1), null, 2.4), [9]);
});

test('an unplayed hit is missed once its window has passed', () => {
  const judge = createPartJudge(kitPart(), 'advanced');
  judge.update(1.4);
  assert.deepEqual(judge.states.slice(0, 2).map((state) => state.result), ['missed', 'missed']);
  assert.equal(judge.states[2].result, null);
});

test('a drum press sounds each written sound at its own loudness, and a wrong one at the nearest note’s', () => {
  const part = drumPart([{ at: 1, button: 4, velocity: 0.4 }, { at: 1, button: 5, velocity: 1 }, { at: 3, button: 6 }]);
  const [hat, kick, snare] = part.notes;
  const advanced = playedNotes(part, 'advanced');
  assert.deepEqual(drumPressSounds(advanced, 'advanced', hit(5), kick, 1), [{ button: 5, loudness: kick.loudness }]);
  // The kick pressed at the hi-hat's note is wrong, and sounds at the nearest note's loudness.
  assert.deepEqual(drumPressSounds(advanced, 'advanced', hit(1), hat, 2.9), [{ button: 1, loudness: snare.loudness }]);
  const pairs = playedNotes(part, 'intermediate');
  assert.equal(pairs[0].loudness, kick.loudness);
  const both = [{ button: 4, loudness: hat.loudness }, { button: 5, loudness: kick.loudness }];
  assert.deepEqual(drumPressSounds(pairs, 'intermediate', hit(5), pairs[0], 1), both);
  assert.deepEqual(drumPressSounds(pairs, 'beginner', hit(2), pairs[0], 1), both);
  // The pair's group A button alone is wrong, and sounds at the pair's louder level.
  assert.deepEqual(drumPressSounds(pairs, 'intermediate', hit(4), pairs[0], 1), [{ button: 4, loudness: kick.loudness }]);
});
