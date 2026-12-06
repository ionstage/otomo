import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beatAt, beatsAtTempo, beatsFromTaps, tempoOf } from '../js/beats.js';

const close = (actual, expected, tolerance = 0.01) => {
  assert.equal(actual.length, expected.length, `${actual} vs ${expected}`);
  actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < tolerance, `beat ${i}: ${value} vs ${expected[i]}`));
};

test('steady taps are the beats, carried on before the first and after the last', () => {
  const beats = beatsFromTaps([1, 1.5, 2, 2.5, 3], 4);
  close(beats, [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);
});

test('the taps settle the tempo: the same music tapped at 60 or at 120 a minute', () => {
  assert.equal(tempoOf(beatsFromTaps([0, 1, 2, 3, 4], 4)).tempo, 60);
  assert.equal(tempoOf(beatsFromTaps([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4], 4)).tempo, 120);
});

test('a tap about two beats after the last means a beat was skipped', () => {
  const beats = beatsFromTaps([0, 0.5, 1, 2, 2.5], 2.5);
  close(beats, [0, 0.5, 1, 1.5, 2, 2.5]);
});

test('a stretch with no taps goes on at the last tempo', () => {
  const beats = beatsFromTaps([0, 0.5, 1, 3.5, 4], 4);
  close(beats, [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4]);
});

test('a stray tap between beats is ignored, and a double tap too', () => {
  close(beatsFromTaps([0, 0.5, 0.74, 1, 1.5], 1.5), [0, 0.5, 1, 1.5]);
  close(beatsFromTaps([0, 0.5, 0.55, 1, 1.5], 1.5), [0, 0.5, 1, 1.5]);
});

test('taps off the beat move it, so the beats follow a drifting tempo', () => {
  // Slowing gradually from 120 to about 100.
  const taps = [0];
  for (let i = 1; i <= 16; i++) {
    taps.push(taps[i - 1] + 0.5 + i * 0.006);
  }
  const beats = beatsFromTaps(taps, taps[16]);
  close(beats, taps, 1e-9);
  const { tempo } = tempoOf(beats);
  assert.ok(tempo < 120 && tempo > 100, String(tempo));
});

test('a tempo change is written only where the tempo stays changed', () => {
  // Eight beats at 120, then eight at 90.
  const taps = [];
  for (let i = 0; i <= 8; i++) {
    taps.push(i * 0.5);
  }
  for (let i = 1; i <= 8; i++) {
    taps.push(4 + i * (60 / 90));
  }
  const { tempo, changes } = tempoOf(beatsFromTaps(taps, taps.at(-1)));
  assert.equal(tempo, changes.length ? 120 : tempo);
  assert.deepEqual(changes, [{ beat: 8, tempo: 90 }]);
  // Uneven tapping round one tempo changes nothing.
  const wobbly = [0, 0.51, 0.99, 1.52, 2.0, 2.49, 3.01, 3.5, 4.0];
  assert.deepEqual(tempoOf(beatsFromTaps(wobbly, 4)).changes, []);
});

test('beats at a fixed tempo, as against a click', () => {
  close(beatsAtTempo(120, 1, 2.2), [0, 0.5, 1, 1.5, 2, 2.5]);
});

test('a time as a position in beats, between the beats around it', () => {
  const beats = [0, 0.5, 1, 2];
  assert.equal(beatAt(beats, 0.25), 0.5);
  assert.equal(beatAt(beats, 1.5), 2.5);
  // Counted from a later beat.
  assert.equal(beatAt(beats, 1.5, 2), 0.5);
  // Past the last beat, at the last beat's length.
  assert.equal(beatAt(beats, 3), 4);
});

test('too few taps give no beats', () => {
  assert.equal(beatsFromTaps([1], 4), null);
  assert.equal(beatsFromTaps([], 4), null);
});
