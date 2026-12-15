// The roll drawn with stand-ins for the page, as the game and the
// composition page use it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { playedNotes } from '../js/judge.js';
import { resolveSong } from '../js/song.js';

// A 2D context that accepts every call and gives back a measured width.
const context = new Proxy({}, {
  get: (target, name) => (name in target ? target[name] : () => ({ width: 10 })),
  set: (target, name, value) => { target[name] = value; return true; },
});
const element = () => ({ style: { setProperty() {} }, offsetHeight: 20 });
globalThis.window = { devicePixelRatio: 1 };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.ResizeObserver = class { observe() {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#000' });
globalThis.document = { documentElement: {} };

const { Roll } = await import('../js/roll.js');

function roll(scoreArea) {
  const canvas = { clientWidth: 800, clientHeight: 400, parentElement: {}, getContext: () => context };
  const result = new Roll(canvas, element(), scoreArea);
  const song = resolveSong(JSON.parse(readFileSync(new URL('../songs/ode-to-joy.json', import.meta.url), 'utf8')));
  const part = song.parts[0];
  result.setPart(song, { ...part, notes: playedNotes(part, 'advanced') }, 'advanced');
  return result;
}

const states = (r) => r.part.notes.map(() => ({ result: null, pressTime: null, releaseTime: null, timing: 0, score: null }));

test('the roll draws without a score area, as on the composition page', () => {
  const r = roll();
  assert.doesNotThrow(() => r.draw(0, states(r)));
});

test('without a score area, the roll stays where the song ends', () => {
  const r = roll();
  r.draw(r.song.length, states(r));
  const atEnd = r.top;
  r.draw(r.song.length + 0.5, states(r));
  assert.equal(r.top, atEnd);
});

test('with a score area, the roll scrolls on to it after the end', () => {
  const scoreArea = element();
  const r = roll(scoreArea);
  r.draw(r.song.length, states(r));
  const atEnd = r.top;
  r.draw(r.song.length + 0.5, states(r));
  assert.ok(r.top > atEnd);
  assert.match(scoreArea.style.transform, /^translateY\(/);
});
