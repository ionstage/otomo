import assert from 'node:assert/strict';
import { test } from 'node:test';
import { instrumentFiles, readInstrument } from '../js/instruments.js';
import { attackCurve, envelopeAt, filterGain, oscillatorHarmonics, readRecipe, renderNote, waveHarmonics } from '../js/synth.js';
import { estimatePitch } from '../tools/sound-prep.js';

const recipe = (extra = {}) => ({ oscillators: [{ wave: 'square' }], attack: 0.004, release: 0.04, gain: 0.2, ...extra });

// A wave at `x`, from 0 to 1 of its cycle, summed from its harmonics.
function waveAt({ real, imag }, x) {
  let value = 0;
  for (let k = 1; k < real.length; k += 1) {
    value += real[k] * Math.cos(2 * Math.PI * k * x) + imag[k] * Math.sin(2 * Math.PI * k * x);
  }
  return value;
}

test('a recipe is read with its defaults, and a wrong one is refused', () => {
  const read = readRecipe('lead', recipe({ oscillators: [{ wave: 'square' }, { wave: 'pulse', width: 0.25, detune: 8, level: 0.7 }] }));
  assert.deepEqual(read.oscillators, [
    { wave: 'square', width: 0.5, detune: 0, level: 1, phase: 0 },
    { wave: 'pulse', width: 0.25, detune: 8, level: 0.7, phase: 0 },
  ]);
  assert.throws(() => readRecipe('x', recipe({ oscillators: [{ wave: 'square', phase: 1 }] })), /phase/);
  assert.equal(read.punch, null);
  assert.equal(read.filter, null);
  assert.deepEqual(readRecipe('saw', recipe({ punch: { level: 1.6, settle: 0.08 } })).punch, { level: 1.6, settle: 0.08 });
  assert.throws(() => readRecipe('x', recipe({ oscillators: [] })), /at least one oscillator/);
  assert.throws(() => readRecipe('x', recipe({ oscillators: [{ wave: 'noise' }] })), /wave must be one of/);
  assert.throws(() => readRecipe('x', recipe({ oscillators: [{ wave: 'pulse', width: 1 }] })), /width/);
  assert.throws(() => readRecipe('x', recipe({ gain: undefined })), /gain/);
  assert.throws(() => readRecipe('x', recipe({ punch: { level: 0.5, settle: 0.1 } })), /punch/);
  assert.throws(() => readRecipe('x', recipe({ filter: { cutoff: 1000, slope: 1.5 } })), /filter/);
});

test('the waves are made of their harmonics', () => {
  // A square of half width sits at +0.5 for half its cycle and −0.5 for the other.
  const square = waveHarmonics({ wave: 'square' });
  assert.ok(Math.abs(waveAt(square, 0.1) - 0.5) < 0.01);
  assert.ok(Math.abs(waveAt(square, 0.6) + 0.5) < 0.01);
  assert.ok(Math.abs(square.real[2]) < 1e-12);
  // A sawtooth falls steadily from 1 to −1 over its cycle.
  const saw = waveHarmonics({ wave: 'sawtooth' });
  assert.ok(Math.abs(waveAt(saw, 0.25) - 0.5) < 0.01);
  assert.ok(Math.abs(waveAt(saw, 0.75) + 0.5) < 0.01);
  // A sine is its first harmonic alone.
  assert.equal(waveHarmonics({ wave: 'sine' }).imag[1], 1);
  assert.equal(waveHarmonics({ wave: 'sine' }).imag[2], 0);
  // A pulse of a quarter width is high for a quarter of its cycle.
  const pulse = waveHarmonics({ wave: 'pulse', width: 0.25 });
  assert.ok(waveAt(pulse, 0) > 0.5 && waveAt(pulse, 0.5) < -0.1);
});

test('the NES triangle is its 32 steps of 4 bits', () => {
  const wave = waveHarmonics({ wave: 'nes-triangle' });
  for (let j = 0; j < 32; j += 1) {
    const value = j < 16 ? 15 - j : j - 16;
    // The middle of each step.
    assert.ok(Math.abs(waveAt(wave, (j + 0.5) / 32) - (value - 7.5) / 7.5) < 0.02, `step ${j}`);
  }
});

test('an oscillator starts its phase into the cycle', () => {
  const plain = { filter: null };
  const saw = oscillatorHarmonics(plain, { wave: 'sawtooth', level: 1 }, 440);
  const later = oscillatorHarmonics(plain, { wave: 'sawtooth', level: 1, phase: 0.25 }, 440);
  for (const x of [0, 0.1, 0.3, 0.6]) {
    assert.ok(Math.abs(waveAt(later, x) - waveAt(saw, x + 0.25)) < 1e-9);
  }
});

test('the filter keeps the harmonics below its cutoff and softens those above', () => {
  const filter = { cutoff: 2400, slope: 2 };
  assert.equal(filterGain(null, 10000), 1);
  assert.ok(Math.abs(filterGain(filter, 2400) - Math.SQRT1_2) < 1e-9);
  assert.ok(filterGain(filter, 100) > 0.999);
  assert.ok(filterGain(filter, 24000) < 0.011);
});

test('a note rises over its attack, and a punch settles to the note\'s level', () => {
  const plain = readRecipe('lead', recipe());
  assert.equal(envelopeAt(plain, 0), 0);
  assert.equal(envelopeAt(plain, 0.004), 1);
  assert.equal(envelopeAt(plain, 1), 1);
  const curve = attackCurve(plain);
  assert.equal(curve[0], 0);
  assert.equal(curve.at(-1), 1);
  const punched = readRecipe('saw', recipe({ attack: 0.001, punch: { level: 1.6, settle: 0.08 } }));
  assert.ok(Math.abs(envelopeAt(punched, 0.001) - 1.6) < 1e-9);
  assert.ok(envelopeAt(punched, 0.03) > 1.1);
  assert.ok(envelopeAt(punched, 0.1) < 1.02);
});

test('a rendered note is in tune and at its gain', () => {
  const rate = 44100;
  const read = readRecipe('lead', recipe({ oscillators: [{ wave: 'sawtooth' }] }));
  const samples = renderNote(read, 57, 1, rate);
  assert.equal(samples.length, rate);
  assert.ok(Math.abs(estimatePitch(samples.subarray(rate / 4), rate) - 57) < 0.05);
  const louder = renderNote({ ...read, gain: 0.4 }, 57, 1, rate);
  assert.ok(Math.abs(louder[5000] - 2 * samples[5000]) < 1e-6);
  // A wave has no harmonics above half the rate, so a high note's
  // sawtooth is smoother than its harmonics would make it.
  const high = renderNote(read, 108, 0.1, rate);
  assert.ok(Math.max(...high.map(Math.abs)) < 0.3);
});

test('an instrument made in code gives its recipe in place of recordings', () => {
  const json = {
    name: 'square-lead', label: 'Square lead', program: 80, range: [48, 96], slide: 'bend', release: 0.04,
    synth: recipe(),
  };
  const instrument = readInstrument(json);
  assert.equal(instrument.kind, 'pitched');
  assert.deepEqual(instrument.recordings, []);
  assert.equal(instrument.synth.gain, 0.2);
  assert.deepEqual(instrumentFiles(instrument), []);
  assert.throws(() => readInstrument({ ...json, recordings: [] }), /a recipe or recordings, not both/);
  assert.throws(() => readInstrument({ ...json, synth: { oscillators: [] } }), /at least one oscillator/);
});
