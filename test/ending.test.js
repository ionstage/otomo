import assert from 'node:assert/strict';
import { test } from 'node:test';
import { END_SCROLL, SINK, endScrollLength, endScrollOffset, sinkLength } from '../js/ending.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

test('the keys sink in turn, together in beginner mode, or fade with reduced motion', () => {
  close(sinkLength({ difficulty: 'intermediate' }), 7 * SINK.step + SINK.sink);
  close(sinkLength({ difficulty: 'advanced' }), 7 * SINK.step + SINK.sink);
  assert.equal(sinkLength({ difficulty: 'beginner' }), SINK.sink);
  assert.equal(sinkLength({ difficulty: 'advanced', reducedMotion: true }), SINK.fade);
});

// The speed at `elapsed`, measured from the offsets either side.
function speedAt(elapsed, ...scroll) {
  const step = 1e-4;
  return (endScrollOffset(elapsed + step, ...scroll) - endScrollOffset(elapsed - step, ...scroll)) / (2 * step);
}

// A row 150 px tall, so the target is a row every 2 s, and a scroll of a
// row and a little more.
const ROW = 150;
const TARGET = ROW / END_SCROLL.rowTime;
const DISTANCE = ROW + 40;

// The speed after a song at `bpm` in 4/4, a row a bar.
const songSpeed = (bpm) => ROW / ((4 * 60) / bpm);

test('the scroll starts at the song\'s speed and moves to a row every 2 s', () => {
  for (const bpm of [60, 120, 200]) {
    const scroll = [DISTANCE, songSpeed(bpm), TARGET];
    assert.ok(Math.abs(speedAt(0.0002, ...scroll) - songSpeed(bpm)) < 0.1, `${bpm} BPM starts at its speed`);
    assert.ok(Math.abs(speedAt(END_SCROLL.change + 0.05, ...scroll) - TARGET) < 1e-6, `${bpm} BPM reaches the target`);
  }
});

test('the speed changes smoothly, and slows to a stop at the distance', () => {
  for (const bpm of [50, 90, 160, 240]) {
    const scroll = [DISTANCE, songSpeed(bpm), TARGET];
    const length = endScrollLength(...scroll);
    let before = speedAt(0.001, ...scroll);
    for (let t = 0.011; t < length - 0.01; t += 0.01) {
      const now = speedAt(t, ...scroll);
      // No jump in speed anywhere.
      assert.ok(Math.abs(now - before) < 5, `${bpm} BPM at ${t.toFixed(2)} s`);
      before = now;
    }
    assert.ok(speedAt(length - 0.001, ...scroll) < 1);
    close(endScrollOffset(length, ...scroll), DISTANCE);
    close(endScrollOffset(length + 3, ...scroll), DISTANCE);
  }
});

test('every song\'s scroll takes about the same time, whatever its tempo', () => {
  const lengths = [40, 60, 90, 120, 160, 200, 240].map((bpm) => endScrollLength(DISTANCE, songSpeed(bpm), TARGET));
  assert.ok(Math.max(...lengths) - Math.min(...lengths) < 0.8, lengths.join(', '));
  // At 120 BPM it is the change, the stop, and the rest at a row every 2 s.
  const steady = DISTANCE - (END_SCROLL.change * 2 * TARGET) / 2 - (END_SCROLL.stop * TARGET) / 2;
  close(endScrollLength(DISTANCE, TARGET, TARGET), END_SCROLL.change + steady / TARGET + END_SCROLL.stop);
});

test('a very fast song changes speed over less time, to keep to the distance', () => {
  const scroll = [DISTANCE, songSpeed(900), TARGET];
  const length = endScrollLength(...scroll);
  close(endScrollOffset(length, ...scroll), DISTANCE);
  let before = 0;
  for (let t = 0; t <= length; t += 0.01) {
    const now = endScrollOffset(t, ...scroll);
    assert.ok(now >= before - 1e-9 && now <= DISTANCE + 1e-9);
    before = now;
  }
});

test('nothing to scroll takes no time', () => {
  assert.equal(endScrollLength(0, 100, 75), 0);
  assert.equal(endScrollOffset(1, 0, 100, 75), 0);
  assert.equal(endScrollOffset(0, 150, 100, 75), 0);
});
