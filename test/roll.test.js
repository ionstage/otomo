import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bounce, drumHeadCorners, drumHeadShape, drumHeadSize, litArrow, rowLayout, rowSpace, scrollRows, scrollStartBeat, squash, arrangeArrows, tempoMarkerSpan } from '../js/roll.js';

test('scroll keeps the first row at the top', () => {
  assert.equal(scrollRows(0, 8), 0);
  assert.equal(scrollRows(4, 8), 0);
  assert.equal(scrollRows(8, 8), 0);
});

test('scroll moves one row per row of music after the first', () => {
  assert.equal(scrollRows(12, 8), 0.5);
  assert.equal(scrollRows(16, 8), 1);
  assert.equal(scrollRows(20, 8), 1.5);
});

test('with a title, scroll starts earlier at the same pace', () => {
  // A title half a row tall: the view starts on it and moves from halfway
  // through the first row, so it reaches the first row with the line at
  // the second.
  assert.equal(scrollRows(0, 8, 0.5), -0.5);
  assert.equal(scrollRows(4, 8, 0.5), -0.5);
  assert.equal(scrollRows(6, 8, 0.5), -0.25);
  assert.equal(scrollRows(8, 8, 0.5), 0);
  assert.equal(scrollRows(12, 8, 0.5), 0.5);
});

test('scroll ends with the last row at the top', () => {
  // A song of three rows ends at beat 24.
  assert.equal(scrollRows(24, 8), 2);
});

// At full scale a sixteenth note is 44.5 px wide, so the narrowest row of
// four beats is 712 px and the widest 890 px. The canvas has 16 px margins.
test('a row of four beats grows to 1.25 times its narrowest width', () => {
  assert.deepEqual(rowLayout(1600, 4), { scale: 1, beatWidth: 222.5, width: 890 });
  assert.deepEqual(rowLayout(832, 4), { scale: 1, beatWidth: 200, width: 800 });
});

test('a row of three beats is three quarters as wide as one of four', () => {
  assert.deepEqual(rowLayout(1600, 3), { scale: 1, beatWidth: 222.5, width: 667.5 });
});

test('a row that does not fit is scaled down, but not below 0.75', () => {
  assert.deepEqual(rowLayout(566, 4), { scale: 0.75, beatWidth: 133.5, width: 534 });
  assert.deepEqual(rowLayout(432, 4), { scale: 0.75, beatWidth: 100, width: 400 });
});

test('the triangles are closest to the line exactly on each beat', () => {
  assert.equal(bounce(0), 0);
  assert.equal(bounce(3), 0);
  assert.equal(bounce(-4), 0);
});

test('the triangles are furthest from the line halfway between beats', () => {
  assert.equal(bounce(0.5), 1);
  assert.equal(bounce(-2.5), 1);
  assert.equal(bounce(1.25), 0.75);
});

test('the bounce is the same through the count-in as in the song', () => {
  assert.equal(bounce(-3.75), bounce(0.25));
});

test('the display area reaches past the modifier marks on every screen', () => {
  // The marks reach 26 px above the head.
  assert.equal(rowSpace(false).reach, 40);
  assert.equal(rowSpace(true).reach, 30);
});

test('rows are 16 px apart on every screen', () => {
  assert.equal(rowSpace(false).gap, 16);
  assert.equal(rowSpace(true).gap, 16);
});

test('short screens keep less space above the first row', () => {
  assert.equal(rowSpace(false).top, 40);
  assert.equal(rowSpace(true).top, 24);
});

// A row is the head plus the space above and below it and the gap: 34 + 80 +
// 16 = 130 px at its narrowest, or 34 + 60 + 16 = 110 px on short screens.
test('a row grows only while two and a half rows still show', () => {
  // On a short screen 309 px tall, (309 - 24) / 2.5 = 114 px a row leaves a
  // 38 px head, so a sixteenth note of 49.5 px and a row of 792 px.
  assert.deepEqual(rowLayout(1600, 4, true, 309), { scale: 1, beatWidth: 198, width: 792 });
  // The same head with the larger space: (375 - 40) / 2.5 = 134 px a row.
  assert.deepEqual(rowLayout(1600, 4, false, 375), { scale: 1, beatWidth: 198, width: 792 });
});

test('a tall enough roll still caps a row at 1.25 times its narrowest', () => {
  assert.deepEqual(rowLayout(1600, 4, true, 1000), { scale: 1, beatWidth: 222.5, width: 890 });
});

test('a short roll does not make a row narrower than its narrowest', () => {
  assert.deepEqual(rowLayout(1600, 4, true, 200), { scale: 1, beatWidth: 178, width: 712 });
  assert.deepEqual(rowLayout(566, 4, true, 200), { scale: 0.75, beatWidth: 133.5, width: 534 });
});

test('the triangles squash fully as they touch on the beat', () => {
  assert.equal(squash(0), 1);
  assert.equal(squash(-2), 1);
});

test('the triangles are back in shape for the middle of the bounce', () => {
  assert.equal(squash(0.5), 0);
  assert.equal(squash(0.25), 0);
  assert.ok(squash(0.05) > 0 && squash(0.05) < 1);
});

test('drum heads are a sixteenth note wide, using the space above and below the notes', () => {
  // The narrowest full-scale row: a 34 px head, so a sixteenth note is
  // 34 * 1.25 + 2 = 44.5 px wide, and the display area reaches 40 px.
  assert.equal(drumHeadSize({ headSize: 34, sixteenth: 44.5, reach: 40, separator: 1 }), 43.5);
});

test('drum heads shrink to keep a margin clear on short screens', () => {
  // A short screen reaches 30 px, and a wide row has a larger head.
  const head = drumHeadSize({ headSize: 42.5, sixteenth: 55.125, reach: 30, separator: 1 });
  assert.equal(head, (42.5 + 2 * (30 - 6) - 1) / 2);
});

test('group A heads are square, group B round, and 9 and 0 rounded at their top left and top right', () => {
  for (const difficulty of ['intermediate', 'advanced']) {
    assert.deepEqual([1, 2, 3, 4].map((button) => drumHeadShape(button, difficulty)), ['square', 'square', 'square', 'square']);
    assert.deepEqual([5, 6, 7, 8].map((button) => drumHeadShape(button, difficulty)), ['circle', 'circle', 'circle', 'circle']);
    assert.equal(drumHeadShape(9, difficulty), 'pad9');
    assert.equal(drumHeadShape(0, difficulty), 'pad0');
  }
  assert.deepEqual(drumHeadCorners('square', 40, 6), [6, 6, 6, 6]);
  assert.deepEqual(drumHeadCorners('circle', 40, 6), [20, 20, 20, 20]);
  assert.deepEqual(drumHeadCorners('pad9', 40, 6), [20, 6, 6, 6]);
  assert.deepEqual(drumHeadCorners('pad0', 40, 6), [6, 20, 6, 6]);
});

test('beginner heads are all circles', () => {
  assert.deepEqual([1, 5, 9, 0].map((button) => drumHeadShape(button, 'beginner')), ['circle', 'circle', 'circle', 'circle']);
});

test('the view begins to scroll a title’s height before the end of the first row', () => {
  assert.equal(scrollStartBeat(4), 4);
  assert.equal(scrollStartBeat(4, 0.25), 3);
  assert.equal(scrollStartBeat(4, 1.5), 0);
  for (const lead of [0, 0.25, 0.6]) {
    const beat = scrollStartBeat(4, lead);
    assert.equal(scrollRows(beat, 4, lead) + lead, 0);
    assert.ok(scrollRows(beat + 0.01, 4, lead) > -lead);
  }
});

test('a tempo marker is a third of a beat wide from its change, on either grid', () => {
  assert.deepEqual(tempoMarkerSpan(4), { start: 4, end: 4 + 1 / 3 });
  assert.deepEqual(tempoMarkerSpan(4.75), { start: 4.75, end: 4.75 + 1 / 3 });
  assert.deepEqual(tempoMarkerSpan(4 + 2 / 3), { start: 4 + 2 / 3, end: 5 });
});

test('a marker closer than a stripe to the one before moves to overlap it by a stripe, cutting the arrow before', () => {
  const arrow = (start, end, faster = true, lit = false) => ({ start, end, faster, lit });
  // Spacing 4, arrows 3 thick, stripes 1.
  const marker = (from, faster = true, lit = -1) => [0, 1, 2].map((i) => arrow(from + i * 4, from + i * 4 + 3, faster, i === lit));
  // Consecutive triplet markers' arrows are all a stripe apart, and stay so.
  assert.deepEqual(arrangeArrows([marker(0), marker(12)], 1), [...marker(0), ...marker(12)]);
  // Consecutive sixteenth-note markers, 9 apart: each moves to overlap the
  // last arrow before by a stripe, which is cut a stripe before it, so the
  // moves add up along the run.
  assert.deepEqual(arrangeArrows([marker(0), marker(9, false, 0), marker(18)], 1), [
    arrow(0, 3), arrow(4, 7), arrow(8, 9),
    arrow(10, 13, false, true), arrow(14, 17, false), arrow(18, 19, false),
    arrow(20, 23), arrow(24, 27), arrow(28, 31),
  ]);
  // A marker further on, after the run, stays where it is.
  assert.deepEqual(arrangeArrows([marker(0), marker(9), marker(40)], 1).slice(6), marker(40));
});

test('a tempo marker lights its arrows in turn, once per beat of the new tempo', () => {
  // At 120 a beat is 0.5 s, so each arrow is lit for a sixth of a second.
  assert.equal(litArrow(0, 120), 0);
  assert.equal(litArrow(0.17, 120), 1);
  assert.equal(litArrow(0.34, 120), 2);
  assert.equal(litArrow(0.5, 120), 0);
  // Before the change too, so the marker moves as it comes into view.
  assert.equal(litArrow(-0.1, 120), 2);
  assert.equal(litArrow(-0.5, 120), 0);
  // At 60, twice as slow.
  assert.equal(litArrow(0.34, 60), 1);
});
