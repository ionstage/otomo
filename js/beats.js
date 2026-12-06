// The beats of a recording, from taps: the recording is played back and the
// person taps once a beat. See "Recording a phrase" under "Composition
// tool" in section 9 of docs/design.md. Pure, so it can be tested.
//
// A tap near where the next beat was expected is that beat, and moves the
// beat to it, so the beats follow a recording whose tempo drifts. A tap
// about two beats after the last means a beat was skipped, which is put
// half way. With no tap, the beat goes on at the last tempo, before the
// first tap and after the last. So the taps settle whether a beat is at 60
// or at 120 a minute.

// A tap this far from the next beat, as a share of a beat, is that beat.
const NEAR = 0.4;
// Tempo changes under this share are dropped, as by the converter.
const TEMPO_THRESHOLD = 0.03;
// A new tempo is kept only if it holds this many beats.
const STEADY_BEATS = 4;

// The beat times, in seconds, that `taps` mark in a recording `length`
// seconds long. The first beat is at or before the start, and the last at
// or after the end. Needs two taps or more, or returns null.
export function beatsFromTaps(taps, length) {
  const sorted = [...taps].filter(Number.isFinite).sort((a, b) => a - b);
  if (sorted.length < 2) {
    return null;
  }
  // The first two taps set the beat's length, as a person starts tapping
  // steadily. A double tap, far shorter than a beat, is passed over.
  const gaps = sorted.slice(1).map((tap, i) => tap - sorted[i]).filter((gap) => gap > 0.15);
  if (gaps.length === 0) {
    return null;
  }
  let period = gaps[0];
  const beats = [sorted[0]];
  for (const tap of sorted.slice(1)) {
    const from = beats[beats.length - 1];
    const steps = (tap - from) / period;
    const whole = Math.round(steps);
    if (whole < 1 || Math.abs(steps - whole) > NEAR) {
      // A stray tap, between beats.
      continue;
    }
    // Beats with no tap, as a skipped one or a stretch left untapped, are
    // shared out evenly up to the tap.
    for (let i = 1; i < whole; i++) {
      beats.push(from + ((tap - from) * i) / whole);
    }
    beats.push(tap);
    period = (tap - from) / whole;
  }
  // Before the first tap and after the last, at the tempo there.
  const firstPeriod = beats.length > 1 ? beats[1] - beats[0] : period;
  while (beats[0] > 0) {
    beats.unshift(beats[0] - firstPeriod);
  }
  while (beats[beats.length - 1] < length) {
    beats.push(beats[beats.length - 1] + period);
  }
  return beats;
}

// Beats at a fixed tempo, as against a click, from `start` seconds, to
// cover a recording `length` seconds long.
export function beatsAtTempo(tempo, start, length) {
  const period = 60 / tempo;
  const beats = [];
  let time = start;
  while (time > 0) {
    time -= period;
  }
  for (; beats.length < 2 || beats[beats.length - 1] < length; time += period) {
    beats.push(time);
  }
  return beats;
}

// The position in beats of `time` seconds, between the beats around it,
// counted from `beats[origin]`.
export function beatAt(beats, time, origin = 0) {
  let i = 1;
  while (i < beats.length - 1 && beats[i] < time) {
    i++;
  }
  const [a, b] = [beats[i - 1], beats[i]];
  return i - 1 + (time - a) / (b - a) - origin;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function round(value) {
  return Math.round(value * 10) / 10;
}

// The tempo of `beats` from `origin`: the median, rounded to a tenth, and
// the changes, each { beat, tempo } counted from `origin`, where the tempo
// stays changed by 3% or more over several beats.
export function tempoOf(beats, origin = 0) {
  const tempos = beats.slice(origin + 1).map((time, i) => 60 / (time - beats[origin + i]));
  if (tempos.length === 0) {
    return { tempo: null, changes: [] };
  }
  const tempo = round(median(tempos));
  const changes = [];
  let current = tempo;
  for (let i = 0; i + STEADY_BEATS <= tempos.length; i++) {
    const steady = median(tempos.slice(i, i + STEADY_BEATS));
    const settled = tempos.slice(i, i + STEADY_BEATS).every((each) => Math.abs(each / steady - 1) < TEMPO_THRESHOLD);
    if (settled && Math.abs(steady / current - 1) >= TEMPO_THRESHOLD) {
      current = round(steady);
      changes.push({ beat: i, tempo: current });
      i += STEADY_BEATS - 1;
    }
  }
  // The first change is the tempo at the start, when it comes there.
  if (changes[0]?.beat === 0) {
    return { tempo: changes[0].tempo, changes: changes.slice(1) };
  }
  return { tempo, changes };
}

// Estimating the beats from the notes alone, before any tap: the tempo and
// the placing of the beats on which the notes' starts fall best on the
// grid. A start on a beat counts most, then on an eighth note, then on a
// sixteenth or a triplet. The same music fits a tempo and its double
// alike, so tempos far from `around`, such as the song's, count less, by
// a gentle preference, and the person can double or halve the result.

const SLOWEST = 40;
const FASTEST = 240;
// How far, in seconds, a start may be from a grid point and still count,
// as a person plays a little off the beat.
const SPREAD = 0.035;
// What a start counts for at each place in the beat.
const PLACES = [
  { at: 0, weight: 1 },
  { at: 1 / 2, weight: 0.6 },
  { at: 1 / 4, weight: 0.3 },
  { at: 3 / 4, weight: 0.3 },
  { at: 1 / 3, weight: 0.3 },
  { at: 2 / 3, weight: 0.3 },
];
// How quickly the preference falls off away from `around`, in octaves.
const PREFERENCE_WIDTH = 1.2;
// Placings of the beat tried within one beat.
const PHASES = 48;

// What `starts`, in seconds, count for with beats `period` seconds long,
// one of them at `phase`.
function fit(starts, period, phase) {
  let sum = 0;
  for (const start of starts) {
    const place = (((start - phase) / period) % 1 + 1) % 1;
    let best = 0;
    for (const { at, weight } of PLACES) {
      // The distance round the beat, in seconds.
      const distance = Math.min(Math.abs(place - at), 1 - Math.abs(place - at)) * period;
      best = Math.max(best, weight * Math.exp(-((distance / SPREAD) ** 2)));
    }
    sum += best;
  }
  return sum;
}

// The tempo and one beat's time, { tempo, phase }, that `starts`, the
// notes' start times in seconds, fit best, preferring tempos near
// `around`. Needs three starts or more, or returns null.
export function estimateTempo(starts, { around = 100 } = {}) {
  if (starts.length < 3) {
    return null;
  }
  let best = null;
  for (let tempo = SLOWEST; tempo <= FASTEST; tempo += 0.5) {
    const period = 60 / tempo;
    const preference = Math.exp(-((Math.log2(tempo / around) / PREFERENCE_WIDTH) ** 2));
    for (let step = 0; step < PHASES; step++) {
      const phase = (step / PHASES) * period;
      const score = fit(starts, period, phase) * preference;
      if (!best || score > best.score) {
        best = { score, tempo, phase };
      }
    }
  }
  return { tempo: best.tempo, phase: best.phase };
}
