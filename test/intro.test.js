import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INTRO_PAUSE, LONGEST_REVEAL, introStrength, revealLength } from '../js/intro.js';
import { createTempoMap } from '../js/tempo.js';

test('the animation takes longer where the modifier row slides up', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  assert.ok(near(revealLength({ difficulty: 'beginner' }), 0.5));
  assert.ok(near(revealLength({ difficulty: 'intermediate' }), 0.7));
  assert.ok(near(revealLength({ difficulty: 'advanced', modifierRow: true }), 1.15));
  assert.ok(near(revealLength({ difficulty: 'advanced', modifierRow: true, reducedMotion: true }), 0.3));
  assert.ok(near(LONGEST_REVEAL, 1.15));
});

test('the count-in in advanced mode starts when it did with the earlier fixed pause', () => {
  // The earlier pause was 1.5 s after a 0.2 s start delay.
  assert.ok(Math.abs(revealLength({ modifierRow: true }) + INTRO_PAUSE - 1.7) < 1e-9);
});

test('the fade starts when the roll scrolls and takes the same time at any tempo', () => {
  for (const tempo of [120, 80]) {
    const timing = { fadeStart: -4, tempoMap: createTempoMap(tempo), fade: 1 };
    assert.equal(introStrength(-5, timing), 1);
    assert.equal(introStrength(-4, timing), 1);
    assert.ok(Math.abs(introStrength(-3.25, timing) - 0.25) < 1e-12);
    assert.equal(introStrength(-3, timing), 0);
    assert.equal(introStrength(0, timing), 0);
  }
});

test('a fade that would run late is cut short to end a beat before the song', () => {
  const timing = { fadeStart: -2.5, tempoMap: createTempoMap(120), fade: 4 };
  assert.equal(introStrength(-2.5, timing), 1);
  assert.ok(Math.abs(introStrength(-1.5, timing) - 0.5) < 1e-12);
  assert.equal(introStrength(-0.5, timing), 0);
});

test('with no fade the explanations go as the roll starts to scroll', () => {
  const timing = { fadeStart: -4, tempoMap: createTempoMap(120), fade: 0 };
  assert.equal(introStrength(-4.01, timing), 1);
  assert.equal(introStrength(-4, timing), 0);
});

test('the fade ends a beat before the song at the start tempo, whatever comes later', () => {
  const timing = { fadeStart: -2.5, tempoMap: createTempoMap(120, [{ beat: 0.5, tempo: 60 }]), fade: 4 };
  assert.equal(introStrength(-0.5, timing), 0);
  assert.ok(Math.abs(introStrength(-1.5, timing) - 0.5) < 1e-12);
});
