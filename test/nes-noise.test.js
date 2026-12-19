import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NES_CLOCK, NOISE_PERIODS, noiseStep, renderNoise } from '../tools/nes-noise.js';

const RATE = 44100;

// How many steps until the register comes back to where it started.
function cycle(short) {
  let register = 1;
  for (let steps = 1; steps < 40000; steps += 1) {
    register = noiseStep(register, short);
    if (register === 1) {
      return steps;
    }
  }
  return null;
}

test('the shift register repeats after 32767 steps, or 93 in short mode', () => {
  assert.equal(cycle(false), 32767);
  assert.equal(cycle(true), 93);
  // Bit 0 XOR bit 1, shifted in at bit 14.
  assert.equal(noiseStep(1), 0b100000000000000);
  assert.equal(noiseStep(0b11), 0b1);
});

test('the noise steps its volume down from full to silence over its length', () => {
  const samples = renderNoise({ from: 1, length: 0.1 }, RATE);
  assert.equal(samples.length, Math.ceil(0.12 * RATE));
  // Plus or minus its volume: full at the start, in 16 steps, and silent
  // from its length on.
  const levels = new Set(Array.from(samples, (value) => Math.round(Math.abs(value) * 15)));
  assert.deepEqual([...levels].sort((a, b) => a - b), [...Array(16).keys()]);
  assert.equal(Math.abs(samples[0]), 1);
  assert.ok(samples.slice(Math.ceil(0.1 * RATE)).every((value) => value === 0));
});

test('the noise is clocked at its period, moving to another over its sweep', () => {
  // The register changes about as often as its rate, a sample at a time
  // where that is slower than the samples.
  const changes = (samples, from, to) => {
    let count = 0;
    for (let i = from + 1; i < to; i += 1) {
      count += Math.sign(samples[i]) !== Math.sign(samples[i - 1]) ? 1 : 0;
    }
    return count / ((to - from) / RATE);
  };
  // A period ten times shorter changes about ten times as often. The
  // register starts at 1, so its first steps change less than later ones.
  const slow = changes(renderNoise({ from: 15, length: 1 }, RATE), 0, RATE * 0.9);
  const fast = changes(renderNoise({ from: 10, length: 1 }, RATE), 0, RATE * 0.9);
  const ratio = NOISE_PERIODS[15] / NOISE_PERIODS[10];
  assert.ok(fast / slow > ratio * 0.6 && fast / slow < ratio * 1.6, `${fast / slow} against ${ratio}`);
  assert.ok(slow < NES_CLOCK / NOISE_PERIODS[15]);
  // Swept from a faster period to a slower one.
  const swept = renderNoise({ from: 12, to: 15, sweep: 0.2, length: 1 }, RATE);
  assert.ok(changes(swept, 0, RATE * 0.02) > changes(swept, RATE * 0.3, RATE * 0.5) * 2);
});

test('a strike raises the volume again, stepping down from there', () => {
  const plain = renderNoise({ from: 0, length: 0.2, short: true }, RATE);
  const struck = renderNoise({ from: 0, length: 0.2, short: true, strikes: [{ at: 0.035, volume: 14 }] }, RATE);
  const level = (x, at) => Math.round(Math.abs(x[Math.round(at * RATE)]) * 15);
  assert.equal(level(struck, 0.02), level(plain, 0.02));
  assert.equal(level(struck, 0.036), 14);
  assert.ok(level(struck, 0.1) > level(plain, 0.1));
  assert.equal(level(struck, 0.21), 0);
  assert.throws(() => renderNoise({ from: 0, length: 0.2, strikes: [{ at: 0.3, volume: 10 }] }, RATE), /strike/);
});

test('a noise drum with a wrong setting says so', () => {
  assert.throws(() => renderNoise({ from: 16, length: 0.1 }, RATE), /period index/);
  assert.throws(() => renderNoise({ from: 1, length: 0 }, RATE), /length/);
});

