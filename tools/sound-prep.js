// The pure parts of preparing sounds (see docs/sounds-plan.md): reading note
// names in file names, choosing which recordings to keep, trimming,
// looping, finding a recording's pitch and writing an instrument's
// description. tools/prepare-sounds.js fetches, decodes and encodes.

import { DEFAULT_KIT } from '../js/drums.js';

const NOTE_STEPS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// A note name such as C4, F#2 or Db4 as a MIDI number, C4 being 60.
// `octaveShift` corrects libraries that name notes an octave off: VSCO 2
// CE names 440 Hz A3, so its names need 12.
export function noteFromName(name, octaveShift = 0) {
  const match = /^([A-Ga-g])([#b]?)(-?\d+)$/.exec(name);
  if (!match) {
    throw new Error(`Not a note name: ${name}`);
  }
  const accidental = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  return (Number(match[3]) + 1) * 12 + NOTE_STEPS[match[1].toUpperCase()] + accidental + octaveShift;
}

// The recordings to keep: one for every `step` semitones from the lowest
// note of `range` to its highest, each the recording nearest that note. A
// recording may say which notes it is for, as `low` and `high`, and is
// then preferred for them, as strings are where each section has its own
// range. A recording chosen for several notes is kept once. The result is
// in order of note.
export function chooseRecordings(recordings, range, step) {
  const [lowest, highest] = range;
  const targets = [];
  for (let note = lowest; note <= highest; note += step) {
    targets.push(note);
  }
  if (targets[targets.length - 1] !== highest) {
    targets.push(highest);
  }
  const chosen = new Set();
  for (const target of targets) {
    const covering = recordings.filter((r) => r.low !== undefined && target >= r.low && target <= r.high);
    const pool = covering.length > 0 ? covering : recordings;
    let best = null;
    for (const recording of pool) {
      const distance = Math.abs(recording.note - target);
      // Of two as near, the lower is taken: a recording sounds more
      // natural raised a little than lowered.
      if (!best || distance < best.distance || (distance === best.distance && recording.note < best.recording.note)) {
        best = { recording, distance };
      }
    }
    if (best) {
      chosen.add(best.recording);
    }
  }
  // Two sections may each have a recording of the same note, where their
  // ranges meet. The one whose range holds the note is kept.
  const byNote = new Map();
  for (const recording of chosen) {
    const other = byNote.get(recording.note);
    const holds = (r) => r.low !== undefined && r.note >= r.low && r.note <= r.high;
    if (!other || (!holds(other) && holds(recording))) {
      byNote.set(recording.note, recording);
    }
  }
  return [...byNote.values()].sort((a, b) => a.note - b.note);
}

export function peak(samples, from = 0, to = samples.length) {
  let max = 0;
  for (let i = from; i < to; i += 1) {
    max = Math.max(max, Math.abs(samples[i]));
  }
  return max;
}

export function rms(samples, from = 0, to = samples.length) {
  let sum = 0;
  for (let i = from; i < to; i += 1) {
    sum += samples[i] * samples[i];
  }
  return to > from ? Math.sqrt(sum / (to - from)) : 0;
}

export function dbToGain(db) {
  return 10 ** (db / 20);
}

export function gainToDb(gain) {
  return 20 * Math.log10(gain);
}

// Where the sound starts and ends: the first and last samples within
// `floor` dB of the recording's peak. The start keeps `lead` samples before
// the first, so the attack is not cut.
export function soundBounds(samples, { floor = -50, lead = 0 } = {}) {
  const threshold = peak(samples) * dbToGain(floor);
  let start = 0;
  while (start < samples.length && Math.abs(samples[start]) <= threshold) {
    start += 1;
  }
  let end = samples.length;
  while (end > start && Math.abs(samples[end - 1]) <= threshold) {
    end -= 1;
  }
  return { start: Math.max(0, start - lead), end };
}

// A copy of the samples from `start` to `end`, faded in over `fadeIn`
// samples and out over `fadeOut`.
export function cut(samples, start, end, { fadeIn = 0, fadeOut = 0 } = {}) {
  const out = Float32Array.from(samples.subarray(start, end));
  for (let i = 0; i < fadeIn && i < out.length; i += 1) {
    out[i] *= i / fadeIn;
  }
  for (let i = 0; i < fadeOut && i < out.length; i += 1) {
    out[out.length - 1 - i] *= i / fadeOut;
  }
  return out;
}

// The nearest place at or after `from`, and before `to`, where the
// waveform crosses zero going up, or `from` if there is none.
export function risingZero(samples, from, to = samples.length) {
  for (let i = Math.max(1, from); i < to; i += 1) {
    if (samples[i - 1] < 0 && samples[i] >= 0) {
      return i;
    }
  }
  return from;
}

// The nearest rising zero crossing to `at`, looking both ways up to
// `reach` samples.
export function nearestRisingZero(samples, at, reach) {
  for (let d = 0; d <= reach; d += 1) {
    for (const i of [at - d, at + d]) {
      if (i >= 1 && i < samples.length && samples[i - 1] < 0 && samples[i] >= 0) {
        return i;
      }
    }
  }
  return at;
}

// A loop for a held note: the recording up to the loop's end, with the
// end crossfaded into the sound just before the loop's start, so that
// jumping from the end back to the start is smooth. `start` and `end` are
// in samples, and the fade, which must fit before the start, too. The
// fade keeps the power even, as two different waves add by their power,
// unless `same`, when the two ends are the same wave, which add by their
// amplitude, so it keeps the amplitude even instead: equal power would
// swell them by 3 dB halfway through. Returns the new samples, ending
// where the loop ends.
export function crossfadeLoop(samples, start, end, fade, { same = false, level = null } = {}) {
  if (fade > start || end - start < fade || end > samples.length) {
    throw new Error('The loop does not leave room for its crossfade.');
  }
  const out = Float32Array.from(samples.subarray(0, end));
  for (let i = 0; i < fade; i += 1) {
    const t = (i + 1) / fade;
    const into = same ? t : Math.sin((t * Math.PI) / 2);
    const away = same ? 1 - t : Math.cos((t * Math.PI) / 2);
    const at = end - fade + i;
    out[at] = samples[at] * away + samples[start - fade + i] * into;
  }
  // Two stretches of one sound, partly in step, cancel or add as they
  // blend, so the seam dips or swells. With `level`, a window's length in
  // samples, the blend is kept, window by window, at the level the two
  // stretches have alone, eased from the one to the other, its gains eased
  // between windows' middles and limited to 12 dB.
  if (level) {
    const rms = (from, length, source) => {
      let total = 0;
      for (let i = from; i < from + length; i += 1) {
        total += source[i] * source[i];
      }
      return Math.sqrt(total / length);
    };
    const count = Math.max(1, Math.floor(fade / level));
    const size = fade / count;
    const gains = Array.from({ length: count }, (_, w) => {
      const from = Math.round(w * size);
      const length = Math.max(1, Math.round((w + 1) * size) - from);
      const t = (w + 0.5) / count;
      const away = rms(end - fade + from, length, samples);
      const into = rms(start - fade + from, length, samples);
      const want = Math.exp(Math.log(Math.max(away, 1e-9)) * (1 - t) + Math.log(Math.max(into, 1e-9)) * t);
      const has = rms(end - fade + from, length, out);
      return has > 0 ? Math.min(Math.max(want / has, 10 ** (-12 / 20)), 10 ** (12 / 20)) : 1;
    });
    // Eased to 1 at the blend's two ends, so that it joins the sound.
    const at = (position) => {
      const p = position / size - 0.5;
      if (p < 0) {
        return 1 + (gains[0] - 1) * Math.max(0, 1 + p * 2);
      }
      if (p > count - 1) {
        return gains[count - 1] + (1 - gains[count - 1]) * Math.min(1, (p - count + 1) * 2);
      }
      const a = Math.floor(p);
      const b = Math.min(count - 1, a + 1);
      return gains[a] + (gains[b] - gains[a]) * (p - a);
    };
    for (let i = 0; i < fade; i += 1) {
      out[end - fade + i] *= at(i);
    }
  }
  return out;
}

// Where to loop a held note that has no loop of its own: in its steady
// part, after the attack and before it fades, at rising zero crossings.
// `period`, in samples, is the length of a loop it already repeats, such
// as a SoundFont's, so that the new loop is a whole number of them.
export function chooseLoop(samples, rate, { from, to, period = null, minimum = 0.5 } = {}) {
  const start = risingZero(samples, from, to);
  let end;
  if (period) {
    const repeats = Math.max(1, Math.floor((to - start) / period));
    end = Math.round(start + repeats * period);
    end = nearestRisingZero(samples, end, 2);
  } else {
    end = nearestRisingZero(samples, to, Math.round(rate * 0.01));
  }
  if (end - start < minimum * rate) {
    throw new Error('The steady part is too short to loop.');
  }
  return { start, end };
}

// The pitch of a steady sound, as a MIDI number with a fraction, from the
// first strong peak of its autocorrelation, or null if it has none.
export function estimatePitch(samples, rate, { lowest = 25, highest = 4200 } = {}) {
  const minLag = Math.floor(rate / highest);
  const maxLag = Math.ceil(rate / lowest);
  const length = Math.min(samples.length - maxLag, Math.round(rate * 0.2));
  if (length <= 0) {
    return null;
  }
  const correlation = new Float64Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag + 1; lag += 1) {
    let sum = 0;
    for (let i = 0; i < length; i += 1) {
      sum += samples[i] * samples[i + lag];
    }
    correlation[lag] = sum;
  }
  let max = 0;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    max = Math.max(max, correlation[lag]);
  }
  if (max <= 0) {
    return null;
  }
  for (let lag = minLag + 1; lag <= maxLag; lag += 1) {
    const value = correlation[lag];
    if (value > 0.85 * max && value >= correlation[lag - 1] && value >= correlation[lag + 1]) {
      // A parabola through the peak and its neighbours finds it between
      // samples.
      const before = correlation[lag - 1];
      const after = correlation[lag + 1];
      const shift = (before - after) / (2 * (before - 2 * value + after) || 1);
      const frequency = rate / (lag + shift);
      return 69 + 12 * Math.log2(frequency / 440);
    }
  }
  return null;
}

// A recording's tuning in cents, the `tune` that plays it at `note`, from
// its pitch measured every `step` seconds between samples `from` and `to`,
// its steady part: the middle of the readings within `near` semitones of
// the pitch it is expected to sound. Null, with the reason, unless there
// are at least `fewest` readings and they lie within `steady` semitones
// of one another: a sound whose pitch wobbles, beats or has overtones out
// of tune, such as a choir, a pad or a marimba's low bars, has no one
// pitch to tune by.
export function measureTuning(samples, rate, { from, to, note, expected, step = 0.1, near = 0.4, fewest = 3, steady = 0.1 }) {
  const span = Math.round(rate * 0.25);
  const readings = [];
  for (let at = from; at + span <= to; at += Math.round(rate * step)) {
    const pitch = estimatePitch(samples.subarray(at, at + span), rate);
    if (pitch !== null && Math.abs(pitch - expected) <= near) {
      readings.push(pitch);
    }
  }
  if (readings.length < fewest) {
    return { tune: null, reason: `its pitch was measured only ${readings.length} times` };
  }
  readings.sort((a, b) => a - b);
  const spread = readings[readings.length - 1] - readings[0];
  if (spread > steady) {
    return { tune: null, reason: `its pitch moves over ${Math.round(spread * 100)} cents` };
  }
  const middle = readings[Math.floor(readings.length / 2)];
  return { tune: Math.round((note - middle) * 100), reason: null };
}

const NAMES = ['c', 'cs', 'd', 'ds', 'e', 'f', 'fs', 'g', 'gs', 'a', 'as', 'b'];

// A note's name for a file, such as c4 or fs4.
export function noteFileName(note) {
  return `${NAMES[note % 12]}${Math.floor(note / 12) - 1}`;
}

// The level of each `window` seconds of the samples, in dB.
export function envelope(samples, rate, window = 0.05) {
  const size = Math.max(1, Math.round(rate * window));
  const levels = [];
  for (let at = 0; at < samples.length; at += size) {
    const level = rms(samples, at, Math.min(samples.length, at + size));
    levels.push(level > 0 ? gainToDb(level) : -Infinity);
  }
  return { levels, size };
}

// The steady part of a held note, in samples: from shortly after its
// attack reaches its full level to before its release starts to fade,
// and no longer than `longest` seconds.
export function steadyPart(samples, rate, { settle = 0.15, longest = 2.5 } = {}) {
  const { levels, size } = envelope(samples, rate);
  const loudest = Math.max(...levels);
  const attack = levels.findIndex((level) => level >= loudest - 3);
  let last = levels.length - 1;
  while (last > attack && levels[last] < loudest - 10) {
    last -= 1;
  }
  const from = Math.min(samples.length, attack * size + Math.round(settle * rate));
  const to = Math.min(last * size, from + Math.round(longest * rate));
  return { from, to };
}

// The steadiest stretch of `length` seconds in a recording, from `from`
// seconds on: where its level, measured every `window` seconds, moves
// least. Returns its start in samples.
export function steadiestStretch(samples, rate, { length, from = 0, window = 0.05 }) {
  const { levels, size } = envelope(samples, rate, window);
  const count = Math.max(1, Math.round((length * rate) / size));
  let best = { start: Math.round(from * rate), swing: Infinity };
  for (let first = Math.ceil((from * rate) / size); first + count <= levels.length; first += 1) {
    const stretch = levels.slice(first, first + count);
    const swing = Math.max(...stretch) - Math.min(...stretch);
    if (swing < best.swing) {
      best = { start: first * size, swing };
    }
  }
  return best.start;
}

// A sound held at one level, its median, measured every `window` seconds,
// each window raised or lowered by at most `most` dB, the gain eased
// between windows' middles, as a brush stirred in circles swells and dips.
export function evenLevel(samples, rate, { window = 0.05, most = 12 } = {}) {
  const { levels, size } = envelope(samples, rate, window);
  const finite = levels.filter(Number.isFinite).sort((a, b) => a - b);
  const target = finite[Math.floor(finite.length / 2)];
  const gains = levels.map((level) => (Number.isFinite(level) ? Math.max(-most, Math.min(most, target - level)) : 0));
  const out = Float32Array.from(samples);
  for (let i = 0; i < samples.length; i += 1) {
    const position = Math.max(0, i / size - 0.5);
    const a = Math.min(gains.length - 1, Math.floor(position));
    const b = Math.min(gains.length - 1, a + 1);
    out[i] = samples[i] * dbToGain(gains[a] + (gains[b] - gains[a]) * (position - a));
  }
  return out;
}

// A recording whose fall is evened out from `from` seconds on, so that it
// holds the level it had there, as a held note of a sound that dies away.
// Its level is measured every `window` seconds and the gain between is
// eased, and is raised by at most `most` dB, so that a tail of noise is
// not brought up.
export function evenOut(samples, rate, { from, window = 0.05, most = 24 }) {
  const { levels, size } = envelope(samples, rate, window);
  const first = Math.min(levels.length - 1, Math.floor((from * rate) / size));
  const target = levels[first];
  const gains = levels.map((level, i) => (i <= first || !Number.isFinite(level) ? 0 : Math.min(most, target - level)));
  const out = Float32Array.from(samples);
  for (let i = 0; i < samples.length; i += 1) {
    // Each window's gain sits at its middle, eased linearly between.
    const position = Math.max(0, i / size - 0.5);
    const a = Math.min(gains.length - 1, Math.floor(position));
    const b = Math.min(gains.length - 1, a + 1);
    const db = gains[a] + (gains[b] - gains[a]) * (position - a);
    out[i] = samples[i] * dbToGain(db);
  }
  return out;
}

// A sound's tone kept as it is at `from` seconds: split at `split` Hz into
// a lower and an upper part that add back to it, the upper part is raised
// window by window, by at most `most` dB, so that its share of the sound
// stays what it was, as a recording that dulls while held would not. The
// share is measured over `window` seconds, each window's gain eased into
// the next. A tone that brightens is left. With `raise: 'lower'`, the
// lower part is kept at its share instead, as a note's body that sags for
// a moment after its attack.
export function evenTone(samples, rate, { from, split = 2000, window = 0.1, most = 24, raise = 'upper' }) {
  // Two poles, run forward and back, so that the parts line up in time.
  const lowpassOnce = (x) => {
    const w = (2 * Math.PI * split) / rate;
    const alpha = Math.sin(w) / Math.SQRT2;
    const a0 = 1 + alpha;
    const b0 = (1 - Math.cos(w)) / 2 / a0;
    const b1 = (1 - Math.cos(w)) / a0;
    const a1 = (-2 * Math.cos(w)) / a0;
    const a2 = (1 - alpha) / a0;
    const y = new Float32Array(x.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < x.length; i += 1) {
      const v = b0 * x[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x[i];
      y2 = y1;
      y1 = v;
      y[i] = v;
    }
    return y;
  };
  const low = lowpassOnce(lowpassOnce(samples).reverse()).reverse();
  const rest = samples.map((value, i) => value - low[i]);
  const [kept, other] = raise === 'lower' ? [low, rest] : [rest, low];
  const size = Math.max(1, Math.round(window * rate));
  const count = Math.ceil(samples.length / size);
  const energy = (part, w) => {
    let total = 0;
    for (let i = w * size; i < Math.min(samples.length, (w + 1) * size); i += 1) {
      total += part[i] * part[i];
    }
    return total;
  };
  const first = Math.min(count - 1, Math.floor((from * rate) / size));
  const share = (w) => energy(kept, w) / Math.max(1e-20, energy(other, w));
  const target = share(first);
  const gains = Array.from({ length: count }, (_, w) => {
    if (w <= first) {
      return 0;
    }
    const now = share(w);
    return now > 0 ? Math.max(0, Math.min(most, 10 * Math.log10(target / now))) : 0;
  });
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const position = Math.max(0, i / size - 0.5);
    const a = Math.min(count - 1, Math.floor(position));
    const b = Math.min(count - 1, a + 1);
    const db = gains[a] + (gains[b] - gains[a]) * (position - a);
    out[i] = other[i] + kept[i] * dbToGain(db);
  }
  return out;
}

// A held note of a struck instrument that rolls: its strike as it is,
// then from `from` seconds the strike repeated `speed` times a second,
// each cut to `cut` seconds, rising over `rise` seconds until the roll is
// `level` dB quieter than the strike's first quarter second, as measured,
// since its strikes overlap. The first strike fades over `cut` once the roll begins.
// Each strike is off its beat by up to `timing` of the gap between them
// and off its level by up to `spread` dB, as two hands are, and every
// other one is 0.5 dB softer. The variations repeat every `loop`
// seconds, so once the roll has risen the sound repeats exactly, and its
// loop is that stretch, with room for a crossfade of `fade` seconds
// before it. `random` gives numbers from 0 to 1. Returns the samples, up
// to the loop's end, and the loop's start and end in samples.
export function rollNote(strike, rate, { from, speed, level, rise, cut, loop, timing = 0.1, spread = 1.5 }, random, fade = 0.12) {
  const gap = Math.round(rate / speed);
  const count = Math.max(2, Math.round(loop * speed));
  const pattern = Array.from({ length: count }, (_, j) => ({
    shift: Math.round((random() * 2 - 1) * timing * gap),
    gain: dbToGain((random() * 2 - 1) * spread - (j % 2 ? 0.5 : 0)),
  }));
  const start = Math.round(from * rate);
  const length = Math.round(cut * rate);
  const settled = start + Math.round(rise * rate) + length + gap + Math.round(fade * rate);
  const end = settled + count * gap;
  const out = new Float32Array(end);
  const rolled = new Float32Array(end);
  // A strike cut to its length, faded out over the last third of it.
  const tail = Math.max(1, Math.round(length / 3));
  const shape = (i) => (i < length - tail ? 1 : Math.max(0, (length - i) / tail));
  for (let i = 0; i < Math.min(strike.length, end); i += 1) {
    out[i] = strike[i] * (i < start ? 1 : shape(i - start));
  }
  for (let n = 0; ; n += 1) {
    const { shift, gain } = pattern[n % count];
    const at = start + n * gap + shift;
    if (at >= end) {
      break;
    }
    // The roll rises from half its level.
    const rising = Math.min(1, 0.5 + (0.5 * n * gap) / Math.max(1, rise * rate));
    for (let i = 0; i < length && i < strike.length && at + i < end; i += 1) {
      if (at + i >= 0) {
        rolled[at + i] += strike[i] * shape(i) * gain * rising;
      }
    }
  }
  // The roll at its level, by its loudness over the loop against the
  // strike's; the pattern's own variations stay as they are.
  const struck = rms(strike, 0, Math.min(strike.length, Math.round(0.25 * rate)));
  const steady = rms(rolled, settled, end);
  const scale = steady > 0 ? (struck / steady) * dbToGain(-level) : 0;
  for (let i = 0; i < end; i += 1) {
    out[i] += rolled[i] * scale;
  }
  return { samples: out, start: settled, end };
}

// Numbers from 0 to 1 that are the same for the same seed, so that a
// note is made alike each time (mulberry32).
export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A recording that repeats a loop of its own, such as a SoundFont's,
// written out until it is at least `length` samples long, so that it can
// be resampled and looped afresh.
export function unrollLoop(samples, loopStart, loopEnd, length) {
  const loop = loopEnd - loopStart;
  const total = Math.max(length, loopEnd);
  const repeats = Math.ceil((total - loopStart) / loop);
  const out = new samples.constructor(loopStart + repeats * loop);
  out.set(samples.subarray(0, loopStart));
  for (let i = 0; i < repeats; i += 1) {
    out.set(samples.subarray(loopStart, loopEnd), loopStart + i * loop);
  }
  return out;
}

// Layers of one note or hit added together, each at its gain in dB, as a
// sampler plays several recordings at once, such as microphones. A layer
// may start `offset` samples after the others, which joins recordings
// into one, such as a scratch's push and pull: it is added as it is, with
// no fade.
export function mixLayers(layers) {
  const length = Math.max(0, ...layers.map((layer) => (layer.offset ?? 0) + layer.samples.length));
  const out = new Float32Array(length);
  for (const { samples, gain = 0, offset = 0 } of layers) {
    const factor = dbToGain(gain);
    for (let i = 0; i < samples.length; i += 1) {
      out[offset + i] += samples[i] * factor;
    }
  }
  return out;
}

// The frames of 16-bit samples before the first louder than `threshold`,
// all of them if none is.
export function leadingSilence(pcm, threshold = 0) {
  const index = pcm.findIndex((value) => Math.abs(value) > threshold);
  return index === -1 ? pcm.length : index;
}

// How far a layer must be pitched, in semitones, to sit `interval`
// semitones above the recording it is mixed into. Each is a root note
// and a tuning in cents, as a recording's description has them: played
// as it is, a recording sounds at its note less its tuning. A preset's
// layers each have their own root and tuning, and a power chord's fifth
// and octave are other recordings.
export function layerShift(layer, reference, interval = 0) {
  return reference.note - reference.tune / 100 + interval - (layer.note - layer.tune / 100);
}

// A SoundFont's volume envelope, from sf2Zones, applied to samples
// starting with the note: silent through the delay, rising in amplitude
// over the attack, full through the hold, then falling by 100 dB over each
// `decay` seconds until it reaches the sustain level, where it stays. A
// sustain of 100 dB falls to silence. Samples that begin `elapsed`
// seconds after the note meet the envelope that far along.
export function applyEnvelope(samples, rate, envelope, elapsed = 0) {
  const { delay, attack, hold, decay, sustain } = envelope;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const t = i / rate + elapsed - delay;
    let gain;
    if (t < 0) {
      gain = 0;
    } else if (t < attack) {
      gain = t / attack;
    } else if (t < attack + hold) {
      gain = 1;
    } else {
      const fall = Math.min(sustain, (100 * (t - attack - hold)) / decay);
      gain = fall >= 100 ? 0 : dbToGain(-fall);
    }
    out[i] = samples[i] * gain;
  }
  return out;
}

// --- Playing a SoundFont zone as a synth does ---

// The modulation envelope's level at `t` seconds, from 0 to 1: a delay, an
// attack rising straight to 1, a hold, then a decay falling straight
// towards the sustain level, `decay` being the time a fall from 1 to 0
// takes, as FluidSynth has it.
export function modEnvelopeAt(envelope, t) {
  const { delay, attack, hold, decay, sustain } = envelope;
  const at = t - delay;
  if (at < 0) {
    return 0;
  }
  if (at < attack) {
    return at / attack;
  }
  if (at < attack + hold) {
    return 1;
  }
  return Math.max(sustain, 1 - (at - attack - hold) / decay);
}

// An LFO's value at `t` seconds, from -1 to 1: silent through its delay,
// then a triangle starting at 0 and rising, as FluidSynth's.
export function lfoAt(lfo, t) {
  const at = t - lfo.delay;
  if (at < 0) {
    return 0;
  }
  const phase = (at * lfo.frequency) % 1;
  if (phase < 0.25) {
    return phase * 4;
  }
  if (phase < 0.75) {
    return 2 - phase * 4;
  }
  return phase * 4 - 4;
}

// Whether a zone's shaping moves the pitch or the volume at all, so that
// a sound it does not change is left as it is.
function moves(shaping) {
  const { modEnvelope, modLfo, vibLfo } = shaping;
  return {
    pitch: modEnvelope.toPitch !== 0 || modLfo.toPitch !== 0 || vibLfo.toPitch !== 0,
    volume: modLfo.toVolume !== 0,
  };
}

// Whether a zone's shaping moves its pitch within `within` seconds, so
// that its sound no longer repeats its sample's loop exactly.
export function movesPitch(shaping, within) {
  const { modEnvelope, modLfo, vibLfo } = shaping;
  return modEnvelope.toPitch !== 0 || (modLfo.toPitch !== 0 && modLfo.delay < within)
    || (vibLfo.toPitch !== 0 && vibLfo.delay < within);
}

// The pitch change at `t` seconds, in cents, from the modulation envelope
// and both LFOs.
function pitchAt(shaping, t) {
  const { modEnvelope, modLfo, vibLfo } = shaping;
  return modEnvelope.toPitch * modEnvelopeAt(modEnvelope, t)
    + modLfo.toPitch * lfoAt(modLfo, t) + vibLfo.toPitch * lfoAt(vibLfo, t);
}

// The samples played at a pitch that changes over time, by `centsAt(t)`,
// read between samples with a cubic curve.
export function varyPitch(samples, rate, centsAt) {
  const out = [];
  const at = (i) => samples[Math.max(0, Math.min(samples.length - 1, i))];
  let position = 0;
  for (let n = 0; position < samples.length - 1; n += 1) {
    const i = Math.floor(position);
    const f = position - i;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    // Catmull-Rom between b and c.
    out.push(b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))));
    position += 2 ** (centsAt(n / rate) / 1200);
  }
  return Float32Array.from(out);
}

// A SoundFont's low-pass filter, as FluidSynth makes it: two poles, its
// cutoff in absolute cents given over time by `cutoffAt(t)`, kept between
// 5 Hz and 0.45 of the rate, and its resonance in centibels, 3.01 dB less
// as the specification asks, with the level lowered by half the
// resonance's height in dB. The cutoff is updated every 64 samples, as
// FluidSynth does.
export function lowpass(samples, rate, cutoffAt, resonance) {
  const out = new Float32Array(samples.length);
  const q = 10 ** ((resonance / 10 - 3.01) / 20);
  const gain = 1 / Math.sqrt(q);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let block = 0; block < samples.length; block += 64) {
    const hertz = Math.min(0.45 * rate, Math.max(5, 8.176 * 2 ** (cutoffAt(block / rate) / 1200)));
    const w = (2 * Math.PI * hertz) / rate;
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    const b0 = (1 - Math.cos(w)) / 2 / a0;
    const b1 = (1 - Math.cos(w)) / a0;
    const a1 = (-2 * Math.cos(w)) / a0;
    const a2 = (1 - alpha) / a0;
    for (let i = block; i < Math.min(samples.length, block + 64); i += 1) {
      const x = samples[i];
      const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
      out[i] = y * gain;
    }
  }
  return out;
}

// A zone's sound shaped as a synth plays it, before its volume envelope:
// its pitch moved by the modulation envelope and LFOs, then filtered,
// then its volume moved by the modulation LFO. What the zone does not
// move is left as it is.
export function shapeSound(samples, rate, shaping) {
  const { pitch, volume } = moves(shaping);
  const { filter, modEnvelope, modLfo } = shaping;
  let out = pitch ? varyPitch(samples, rate, (t) => pitchAt(shaping, t)) : samples;
  out = lowpass(out, rate, (t) => filter.cutoff + modEnvelope.toFilter * modEnvelopeAt(modEnvelope, t)
    + modLfo.toFilter * lfoAt(modLfo, t), filter.resonance);
  if (volume) {
    for (let i = 0; i < out.length; i += 1) {
      out[i] *= 10 ** ((-modLfo.toVolume * lfoAt(modLfo, i / rate)) / 200);
    }
  }
  return out;
}

// The LFO a held note's loop must repeat a whole number of times, so that
// its wobble carries on smoothly, from a recording's layers' shaping: the
// one that moves the sound most that starts within `within` seconds, or
// null. A cent of pitch or filter counts as a centibel of volume.
export function loopLfo(shapings, within) {
  let best = null;
  for (const shaping of shapings) {
    const { modLfo, vibLfo } = shaping;
    const candidates = [
      { lfo: modLfo, depth: Math.abs(modLfo.toPitch) + Math.abs(modLfo.toFilter) / 10 + Math.abs(modLfo.toVolume) },
      { lfo: vibLfo, depth: Math.abs(vibLfo.toPitch) },
    ];
    for (const { lfo, depth } of candidates) {
      if (depth > 0 && lfo.delay < within && (!best || depth > best.depth)) {
        best = { delay: lfo.delay, frequency: lfo.frequency, depth };
      }
    }
  }
  return best;
}

// How many times a held note's loop repeats its sample's own loop of
// `period` seconds: a loop between `shortest` and `longest` seconds long
// (or one period, if that is longer), as near as can be to a whole number
// of cycles of an LFO at `frequency`, if one moves the sound, so that its
// wobble carries on through the seam, or else as near to `target`
// seconds as can be.
export function loopRepeats(period, frequency = null, { shortest = 1, longest = 3, target = 2 } = {}) {
  const lowest = Math.max(1, Math.ceil(shortest / period));
  const highest = Math.max(lowest, Math.floor(longest / period));
  let best = lowest;
  let bestScore = Infinity;
  for (let repeats = lowest; repeats <= highest; repeats += 1) {
    const length = repeats * period;
    const cycles = frequency ? length * frequency : 0;
    const score = frequency
      ? Math.abs(cycles - Math.round(cycles)) + (Math.round(cycles) === 0 ? 1 : 0)
      : Math.abs(length - target);
    if (score < bestScore - 1e-9) {
      best = repeats;
      bestScore = score;
    }
  }
  return best;
}

// How much louder, in dB, `length` samples from `b` are than as many
// from `a`.
export function levelDifference(samples, a, b, length) {
  const level = (from) => {
    let sum = 0;
    for (let i = from; i < from + length; i += 1) {
      sum += samples[i] * samples[i];
    }
    return 10 * Math.log10(sum / length + 1e-20);
  };
  return level(b) - level(a);
}

// How well a held note's loop joins, measured before its crossfade: how
// much its level changes from its start to its end, in dB (negative if it
// falls), and how much brighter, as a ratio, the sound just before its end
// is than the sound just before its start, which the crossfade blends.
// Brightness is the typical frequency the wave's steepness implies.
export function loopJoin(samples, rate, start, end, fade) {
  const span = Math.max(1, Math.min(Math.round(rate * 0.2), Math.floor((end - start - fade) / 3)));
  const level = (from, to) => {
    let sum = 0;
    for (let i = from; i < to; i += 1) {
      sum += samples[i] * samples[i];
    }
    return 10 * Math.log10(sum / (to - from) + 1e-20);
  };
  const near = Math.max(2, Math.min(Math.round(rate * 0.05), start));
  const brightness = (to) => {
    let steep = 0;
    let sum = 0;
    for (let i = to - near + 1; i < to; i += 1) {
      steep += (samples[i] - samples[i - 1]) ** 2;
      sum += samples[i] * samples[i];
    }
    return Math.asin(Math.min(1, Math.sqrt(steep / (sum + 1e-20)) / 2));
  };
  return {
    level: level(end - fade - span, end - fade) - level(start, start + span),
    brightness: brightness(end) / brightness(start),
  };
}

// When a zone's sound has settled, in seconds: its volume envelope has
// reached its sustain level and its modulation envelope, if it moves
// anything, has too.
export function settleTime(envelope, shaping = null) {
  const volume = envelope.delay + envelope.attack + envelope.hold + (envelope.decay * Math.min(envelope.sustain, 100)) / 100;
  const mod = shaping?.modEnvelope;
  if (!mod || (mod.toPitch === 0 && mod.toFilter === 0)) {
    return volume;
  }
  return Math.max(volume, mod.delay + mod.attack + mod.hold + mod.decay * (1 - mod.sustain));
}

// What the pitch check makes of a recording that should sound at
// `expected` and was measured at `measured` (null if it could not be),
// both MIDI numbers with fractions. A recording further off than `wrong`
// semitones is the wrong note and dropped, and one further off than
// `tolerance` is reported. A candidate whose recordings confuse the
// measure, such as a distorted guitar or a bell, can have its check only
// warn, keeping every recording, or be skipped, as `check.mode` says.
export function pitchVerdict(measured, expected, { tolerance, wrong, check = null }) {
  const mode = check?.mode ?? 'drop';
  if (mode === 'skip') {
    return { drop: false, warning: null };
  }
  if (measured === null) {
    return { drop: false, warning: 'its pitch could not be measured' };
  }
  const off = Math.abs(measured - expected);
  const said = `sounds at ${measured.toFixed(2)}, not ${expected.toFixed(2)}`;
  if (off > wrong) {
    return mode === 'warn' ? { drop: false, warning: `${said}, kept` } : { drop: true, warning: `${said}, left out` };
  }
  return { drop: false, warning: off > tolerance ? said : null };
}

// Rounds seconds to the microsecond, enough for a loop at 44.1 kHz.
function seconds(value) {
  return Math.round(value * 1e6) / 1e6;
}

// A kit candidate's buttons, slides and cut-offs in full: the buttons it
// gives over the built kit's, and the built kit's slides and cut-offs
// where it gives none.
export function kitDescription(candidate) {
  const buttons = {};
  for (const [button, sound] of Object.entries(DEFAULT_KIT.buttons)) {
    buttons[button] = { ...sound, ...(candidate.buttons?.[button] ?? {}) };
  }
  return {
    buttons,
    slides: candidate.slides ?? DEFAULT_KIT.slides,
    cuts: candidate.cuts ?? DEFAULT_KIT.cuts,
  };
}

// An instrument's description, as instrument.json holds it. Pitched
// recordings are { file, note, tune, loop } and drum sounds are a list of
// hits for each sound, by its name in js/drums.js.
export function describeInstrument(candidate, recordings, rate) {
  const description = {
    name: candidate.name,
    label: candidate.label,
    title: candidate.title,
    description: candidate.description,
    program: candidate.program,
  };
  if (candidate.kind === 'drums' || candidate.kind === 'click') {
    // The count-in's click is described as a kit of one sound, `click`.
    description.kind = candidate.kind;
    // A kit with sounds of its own gives all its buttons, slides and
    // cut-offs (see readKit in js/drums.js). A candidate gives only the
    // buttons it changes from the built kit's.
    if (candidate.kind === 'drums' && (candidate.buttons || candidate.slides || candidate.cuts)) {
      Object.assign(description, kitDescription(candidate));
    }
    description.sounds = {};
    for (const recording of recordings) {
      const hits = description.sounds[recording.sound] ?? [];
      hits.push({ file: recording.file, ...(recording.tune ? { tune: recording.tune } : {}) });
      description.sounds[recording.sound] = hits;
    }
  } else if (candidate.synth) {
    // Made in code: a recipe the game plays with oscillators.
    description.range = candidate.range;
    description.slide = candidate.slide;
    description.release = candidate.release;
    description.synth = candidate.synth;
  } else {
    description.range = candidate.range;
    description.slide = candidate.slide;
    description.release = candidate.release;
    description.recordings = recordings.map((recording) => ({
      file: recording.file,
      note: recording.note,
      tune: Math.round(recording.tune ?? 0),
      loop: recording.loop ? recording.loop.map((frame) => seconds(frame / rate)) : null,
      // A recording may fade on release in its own time, as a
      // SoundFont's zones do.
      ...(recording.release !== undefined && recording.release !== null ? { release: seconds(recording.release) } : {}),
      // The keys it plays, where the source sets them.
      ...(recording.keys ? { keys: recording.keys } : {}),
    }));
  }
  description.source = { ...candidate.source };
  return description;
}

// A file's name with a hash of its content before the extension, such as
// c4.1a2b3c4d5e.m4a, so that a changed recording gets a new name and the
// browser's cache never serves the old one.
export function hashedName(file, hash) {
  const dot = file.lastIndexOf('.');
  return `${file.slice(0, dot)}.${hash.slice(0, 10)}${file.slice(dot)}`;
}

// The attribution list, in Markdown: every source the instruments use,
// once each, with its author, licence, what was changed and which
// instruments use it. A drum kit may use a second source, for a sound
// its own lacks.
export function attributionList(descriptions) {
  const sources = new Map();
  for (const description of descriptions) {
    for (const source of [description.source, ...(description.otherSources ?? [])]) {
      const entry = sources.get(source.work) ?? { source, uses: [] };
      const recordings = source.recordings ? `, recordings: ${source.recordings}` : '';
      entry.uses.push(`\`${description.name}\` (${description.title}${recordings})`);
      sources.set(source.work, entry);
    }
  }
  const lines = [
    '# Sounds: sources and licences',
    '',
    'The recordings in these folders come from the works below. Each',
    'folder\'s LICENSE.txt holds its source\'s licence in full.',
  ];
  for (const { source, uses } of sources.values()) {
    lines.push('', `## ${source.work}`, '');
    lines.push(`- By: ${source.author}`);
    lines.push(`- From: ${source.url}`);
    lines.push(`- Licence: ${source.licence}${source.licenceUrl ? ` (${source.licenceUrl})` : ''}`);
    if (source.changes) {
      lines.push(`- Changed: ${source.changes}`);
    }
    lines.push(`- Used for: ${uses.join(', ')}`);
  }
  return `${lines.join('\n')}\n`;
}

// js/instrument-list.js: each instrument's name, kind, General MIDI
// program and description in everyday words, for code that must know
// the instruments without fetching their folders.
export function instrumentList(descriptions) {
  const quote = (text) => `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  // The count-in's click is in sounds/ but is no part's instrument.
  const entries = descriptions.filter((d) => d.kind !== 'click').map((d) => {
    const kind = d.kind === 'drums' ? 'drums' : 'pitched';
    // A kit with sounds of its own lists them, for the text and MIDI.
    const kit = d.buttons ? `, kit: ${JSON.stringify({ buttons: d.buttons, slides: d.slides, cuts: d.cuts })}` : '';
    return `  { name: ${quote(d.name)}, label: ${quote(d.label)}, kind: '${kind}', program: ${d.program}, description: ${quote(d.description)}${kit} },`;
  });
  return [
    '// The instruments in sounds/, from their descriptions. Written by',
    '// node tools/prepare-sounds.js --chosen: change the instruments there,',
    '// not here. See "Sounds" in section 9 of docs/design.md.',
    '',
    'export const INSTRUMENTS = [',
    ...entries,
    '];',
    '',
  ].join('\n');
}

// --- Balancing an instrument's recordings ---

function median(values) {
  const sorted = [...values].sort((x, y) => x - y);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// The gain for each of an instrument's recordings, `gains`, from each one's
// `level` (loudness over its first second, or null) and `peak`, by
// `balance`:
// - match: each recording at `loudness` over its first second.
// - source: one gain for them all, keeping the balance between notes the
//   library gave them, such as a SoundFont's attenuation.
// `source` is set so that its typical recording, the median, is as loud
// as `match` makes it. No peak passes `peakLimit`, which in `source`
// holds that recording below the others, and is reported as `limited`.
export function recordingGains(measures, balance, { loudness, peakLimit }) {
  const matchDb = measures.map((m) => (m.level === null ? 0 : loudness - m.level));
  let gainsDb;
  if (balance === 'match') {
    gainsDb = matchDb;
  } else if (balance === 'source') {
    const shared = median(matchDb);
    gainsDb = measures.map(() => shared);
  } else {
    throw new Error(`No balance ${balance}.`);
  }
  const gains = gainsDb.map((db, i) => Math.min(dbToGain(db), peakLimit / measures[i].peak));
  // Each recording held down, with by how much, in dB.
  const limited = gains.flatMap((gain, i) => (gain < dbToGain(gainsDb[i]) ? [{ index: i, by: gainsDb[i] - gainToDb(gain) }] : []));
  return { gains, limited };
}

// The gain for each of a drum kit's sounds, from the peak of each sound's
// loudest hit, by `balance`, with the sounds that a peak limit held down
// and by how much, in dB:
// - match: each sound peaks at its share of `peakLimit`, by `levels`, the
//   balance of the synthesised kit, the kick at the limit.
// - source: one gain for them all, keeping the balance the library gave
//   the sounds, set so that the kick peaks at the limit as in `match`.
// A set leads with its own deep sound, `lead`, in place of the kick, and
// a sound from another library, in `shares`, peaks at its share of the
// lead's peak, as it has no place in the library's balance. A set's
// library sounds share one gain, set so that the loudest of them peaks at
// the limit, as the set is lowered to the kits' loudness after.
export function drumGains(peaks, balance, { levels, peakLimit, lead = 'kick', shares = {} }) {
  const gains = {};
  const limited = [];
  const own = Object.keys(peaks).filter((sound) => shares[sound] === undefined);
  const shared = peakLimit / (lead === 'kick' ? peaks.kick : Math.max(...own.map((sound) => peaks[sound])));
  for (const [sound, loudest] of Object.entries(peaks)) {
    if (shares[sound] !== undefined) {
      gains[sound] = Math.min(shared * peaks[lead] * shares[sound], peakLimit) / loudest;
    } else if (balance === 'match') {
      gains[sound] = (peakLimit * levels[sound]) / levels[lead] / loudest;
    } else if (balance === 'source') {
      gains[sound] = Math.min(shared, peakLimit / loudest);
      if (gains[sound] < shared) {
        limited.push({ sound, by: gainToDb(shared / gains[sound]) });
      }
    } else {
      throw new Error(`No balance ${balance}.`);
    }
  }
  return { gains, limited };
}
