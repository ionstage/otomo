// Instruments made in code: reading a recipe, and the waves, envelope and
// notes it makes. Pure, so it can be tested, and so the sound tool renders
// the same notes the game plays with oscillators, to set their level. See
// "More instruments" in section 9 of docs/design.md for the recipes.
//
// A recipe gives its oscillators, each a wave with an optional width (for a
// pulse), detune in cents, level and phase, the share of a cycle it starts
// into, so that detuned copies need not start in step; how long its note takes to rise and,
// once released, to end; an optional punch, a start louder than the note
// that settles to it; an optional filter, softening harmonics above a
// cutoff as a filter of `slope` poles would; and its gain, set when it is
// prepared so that it sits with the recorded instruments.

export const WAVES = ['sine', 'square', 'sawtooth', 'triangle', 'pulse', 'nes-triangle'];

// How many harmonics a wave is made of. The game's oscillators leave out
// those above half the sample rate, as the renderer does.
export const HARMONICS = 512;

function fail(name, message) {
  throw new Error(`Instrument ${name}: ${message}`);
}

function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

// A recipe, checked. Throws with a message naming what is wrong.
export function readRecipe(name, json) {
  if (!json || typeof json !== 'object') {
    fail(name, 'its recipe must be an object.');
  }
  if (!Array.isArray(json.oscillators) || json.oscillators.length === 0) {
    fail(name, 'its recipe needs at least one oscillator.');
  }
  const oscillators = json.oscillators.map((oscillator, i) => {
    const where = `oscillator ${i + 1}`;
    if (!WAVES.includes(oscillator?.wave)) {
      fail(name, `${where}'s wave must be one of ${WAVES.join(', ')}.`);
    }
    const width = oscillator.width ?? 0.5;
    if (!isNumber(width) || width <= 0 || width >= 1) {
      fail(name, `${where}'s width must be between 0 and 1.`);
    }
    const detune = oscillator.detune ?? 0;
    const level = oscillator.level ?? 1;
    const phase = oscillator.phase ?? 0;
    if (!isNumber(phase) || phase < 0 || phase >= 1) {
      fail(name, `${where}'s phase must be a share of a cycle, from 0 to below 1.`);
    }
    if (!isNumber(detune)) {
      fail(name, `${where}'s detune must be a number of cents.`);
    }
    if (!isNumber(level) || level < 0) {
      fail(name, `${where}'s level must be a number from 0.`);
    }
    return { wave: oscillator.wave, width, detune, level, phase };
  });
  for (const key of ['attack', 'release', 'gain']) {
    if (!isNumber(json[key]) || json[key] < 0) {
      fail(name, `its recipe's ${key} must be a number from 0.`);
    }
  }
  let punch = null;
  if (json.punch !== undefined) {
    if (!isNumber(json.punch?.level) || json.punch.level < 1 || !isNumber(json.punch.settle) || json.punch.settle <= 0) {
      fail(name, 'its recipe\'s punch needs a level from 1 and a time to settle.');
    }
    punch = { level: json.punch.level, settle: json.punch.settle };
  }
  let filter = null;
  if (json.filter !== undefined) {
    if (!isNumber(json.filter?.cutoff) || json.filter.cutoff <= 0 || !Number.isInteger(json.filter.slope) || json.filter.slope < 1) {
      fail(name, 'its recipe\'s filter needs a cutoff in Hz and a whole number of poles.');
    }
    filter = { cutoff: json.filter.cutoff, slope: json.filter.slope };
  }
  return { oscillators, attack: json.attack, release: json.release, punch, filter, gain: json.gain };
}

// The NES triangle channel's wave: 32 steps of 4 bits, from 15 down to 0
// and back up, centred on zero and scaled to ±1.
function nesTriangleSteps() {
  const steps = [];
  for (let i = 0; i < 32; i += 1) {
    const value = i < 16 ? 15 - i : i - 16;
    steps.push((value - 7.5) / 7.5);
  }
  return steps;
}

// A wave's harmonics, as a PeriodicWave takes them: the wave is the sum,
// for each harmonic k from 1, of real[k] cos(k x) + imag[k] sin(k x).
export function waveHarmonics({ wave, width = 0.5 }, count = HARMONICS) {
  const real = new Float64Array(count + 1);
  const imag = new Float64Array(count + 1);
  if (wave === 'nes-triangle') {
    // Each step's share, integrated exactly over its 32nd of the cycle.
    const steps = nesTriangleSteps();
    for (let k = 1; k <= count; k += 1) {
      let a = 0;
      let b = 0;
      for (let j = 0; j < 32; j += 1) {
        const from = (2 * Math.PI * k * j) / 32;
        const to = (2 * Math.PI * k * (j + 1)) / 32;
        a += steps[j] * (Math.sin(to) - Math.sin(from));
        b += steps[j] * (Math.cos(from) - Math.cos(to));
      }
      real[k] = a / (Math.PI * k);
      imag[k] = b / (Math.PI * k);
    }
    return { real, imag };
  }
  for (let k = 1; k <= count; k += 1) {
    if (wave === 'sine') {
      imag[k] = k === 1 ? 1 : 0;
    } else if (wave === 'sawtooth') {
      imag[k] = 2 / (Math.PI * k);
    } else if (wave === 'triangle') {
      imag[k] = k % 2 === 1 ? ((8 / (Math.PI * Math.PI * k * k)) * (((k - 1) / 2) % 2 === 0 ? 1 : -1)) : 0;
    } else {
      // A pulse, the square being one of half width.
      real[k] = (2 * Math.sin(Math.PI * k * (wave === 'square' ? 0.5 : width))) / (Math.PI * k);
    }
  }
  return { real, imag };
}

// How much a recipe's filter keeps of a harmonic at `frequency` Hz.
export function filterGain(filter, frequency) {
  return filter ? 1 / Math.sqrt(1 + (frequency / filter.cutoff) ** (2 * filter.slope)) : 1;
}

// An oscillator's harmonics for a note of `frequency` Hz, with the
// recipe's filter, scaled by its level, and started its phase into the
// cycle: the wave at x is the plain wave at x plus the phase.
export function oscillatorHarmonics(recipe, oscillator, frequency, count = HARMONICS) {
  const { real, imag } = waveHarmonics(oscillator, count);
  const phase = oscillator.phase ?? 0;
  for (let k = 1; k <= count; k += 1) {
    const keep = filterGain(recipe.filter, k * frequency) * (oscillator.level ?? 1);
    const turn = 2 * Math.PI * k * phase;
    const a = real[k];
    const b = imag[k];
    real[k] = (a * Math.cos(turn) + b * Math.sin(turn)) * keep;
    imag[k] = (b * Math.cos(turn) - a * Math.sin(turn)) * keep;
  }
  return { real, imag };
}

// The level a note has `time` seconds after it starts, while held, as a
// share of its gain: a rise over the attack, eased in and out, to the
// punch's level, then settling to 1.
export function envelopeAt(recipe, time) {
  const top = recipe.punch ? recipe.punch.level : 1;
  if (time < recipe.attack) {
    return top * (0.5 - 0.5 * Math.cos((Math.PI * time) / recipe.attack));
  }
  if (!recipe.punch) {
    return 1;
  }
  return 1 + (top - 1) * Math.exp(-(time - recipe.attack) / (recipe.punch.settle / 3));
}

// The shape of the attack, for the game to play as a curve of `points`.
export function attackCurve(recipe, points = 32) {
  return Float32Array.from({ length: points }, (_, i) => envelopeAt(recipe, (recipe.attack * i) / (points - 1)));
}

export function midiFrequency(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

// A note held for `seconds`, at `rate`, with the recipe's gain, as the
// game plays it: each oscillator one cycle of its harmonics below half the
// rate, read at its own detuned frequency, all starting together.
export function renderNote(recipe, midi, seconds, rate) {
  const length = Math.round(seconds * rate);
  const out = new Float32Array(length);
  const frequency = midiFrequency(midi);
  const size = 4096;
  for (const oscillator of recipe.oscillators) {
    const own = frequency * 2 ** (oscillator.detune / 1200);
    const { real, imag } = oscillatorHarmonics(recipe, oscillator, frequency);
    const table = new Float64Array(size + 1);
    for (let k = 1; k < real.length && k * own < rate / 2; k += 1) {
      if (real[k] === 0 && imag[k] === 0) {
        continue;
      }
      for (let i = 0; i <= size; i += 1) {
        const x = (2 * Math.PI * k * i) / size;
        table[i] += real[k] * Math.cos(x) + imag[k] * Math.sin(x);
      }
    }
    const step = (own / rate) * size;
    let phase = 0;
    for (let i = 0; i < length; i += 1) {
      const at = Math.floor(phase);
      const frac = phase - at;
      out[i] += table[at] + (table[at + 1] - table[at]) * frac;
      phase += step;
      if (phase >= size) {
        phase -= size;
      }
    }
  }
  for (let i = 0; i < length; i += 1) {
    out[i] *= envelopeAt(recipe, i / rate) * recipe.gain;
  }
  return out;
}
