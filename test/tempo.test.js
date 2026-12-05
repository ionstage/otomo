import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTempoMap } from '../js/tempo.js';

const near = (a, b) => Math.abs(a - b) < 1e-12;

test('at one tempo, beats and seconds are in proportion', () => {
  const map = createTempoMap(120);
  assert.equal(map.timeAt(4), 2);
  assert.equal(map.beatAt(2), 4);
  assert.equal(map.beatLength(10), 0.5);
});

test('the count-in before beat 0 is at the start tempo', () => {
  const map = createTempoMap(120, [{ beat: 0.25, tempo: 30 }]);
  assert.equal(map.timeAt(-12), -6);
  assert.equal(map.beatAt(-6), -12);
  assert.equal(map.beatLength(-1), 0.5);
});

test('each step starts where the one before ends', () => {
  const map = createTempoMap(120, [{ beat: 4, tempo: 60 }, { beat: 6, tempo: 240 }]);
  assert.deepEqual(map.steps.map((step) => [step.beat, step.time, step.tempo]), [[0, 0, 120], [4, 2, 60], [6, 4, 240]]);
  assert.equal(map.timeAt(5), 3);
  assert.equal(map.timeAt(8), 4.5);
  assert.equal(map.beatAt(3), 5);
  assert.equal(map.beatAt(4.5), 8);
  assert.equal(map.beatLength(4), 1);
  assert.equal(map.beatLength(3.75), 0.5);
});

test('a beat with a change inside it is partly at each tempo', () => {
  // A change at the second sixteenth of beat 1: a quarter of the beat at 120,
  // three quarters at 60.
  const map = createTempoMap(120, [{ beat: 1.25, tempo: 60 }]);
  assert.equal(map.timeAt(1), 0.5);
  assert.equal(map.timeAt(1.25), 0.625);
  assert.equal(map.timeAt(2), 1.375);
  assert.ok(near(map.beatAt(1.375), 2));
  assert.ok(near(map.beatAt(1), 1.625));
  assert.equal(map.beatLength(1), 0.5);
  assert.equal(map.beatLength(1.25), 1);
});

test('beats to seconds and back return the beat', () => {
  const map = createTempoMap(96, [{ beat: 3.5, tempo: 132 }, { beat: 17.75, tempo: 70 }, { beat: 30, tempo: 101 }]);
  for (let beat = -9; beat <= 40; beat += 0.25) {
    assert.ok(near(map.beatAt(map.timeAt(beat)), beat), String(beat));
  }
});
