// The pitch of one sound at a time, and the notes in a recording of a
// single-note performance: whistling, humming or an instrument. See
// "Recording a phrase" under "Composition tool" in section 9 of
// docs/design.md. Pure, so it can be tested: it works on samples, and the
// page records them.
//
// The pitch of each short frame is found with YIN (de Cheveigné and
// Kawahara, 2002): the period is the lag at which the sound best repeats
// itself. Notes then come from the frames: a note starts where the pitch
// settles on a new semitone, or where the sound grows loud again after
// dying away, as when one pitch is played twice.

// Frames are this many samples long, and start this many apart, at
// 44.1 kHz: about 46 ms and 6 ms. Other sample rates take the same times.
export const FRAME = 2048;
export const HOP = 256;
const FRAME_SECONDS = FRAME / 44100;
const HOP_SECONDS = HOP / 44100;
// A recording is analysed at about this rate, which takes less work than
// its own rate. A whistle's period is then still a dozen samples or more,
// so it is measured finely enough to tell its semitones apart.
const ANALYSIS_RATE = 22050;

// The pitches looked for, in Hz: below a bass voice's lowest notes, and
// above a whistle's highest.
const LOWEST = 55;
const HIGHEST = 3000;
// YIN's threshold: a lag whose normalized difference is below this is a
// period. Lower is stricter. A sound of several voices a little out of
// tune with each other, as strings or a chorus, never repeats exactly, so
// a strict threshold misses its period, or finds twice it and an octave
// too low.
const THRESHOLD = 0.25;
// A frame quieter than this, as RMS on a scale where full scale is 1, is
// silence, once the recording is at a normal level (see LEVEL).
const SILENCE = 0.01;
// A recording is scaled so that its loud samples reach this level, as a
// quiet one, such as speakers heard by a computer's microphone, would
// otherwise be taken for silence. The 99.5th percentile is taken as loud,
// so that one knock on the microphone does not set the scale.
const LEVEL = 0.5;
const LOUD_PERCENTILE = 0.995;
// A recording whose loud samples are quieter than this is silence, and is
// not scaled up.
const QUIETEST = 0.002;

// The frequency of `frame`, a run of samples, at `sampleRate`, or null if
// it has no clear pitch, as in silence or noise. `clarity` is from 0 to 1.
export function detectPitch(frame, sampleRate, { threshold = THRESHOLD } = {}) {
  const maxLag = Math.min(Math.floor(sampleRate / LOWEST), Math.floor(frame.length / 2));
  const minLag = Math.max(2, Math.floor(sampleRate / HIGHEST));
  const window = frame.length - maxLag;
  if (window <= 0) {
    return null;
  }
  // The difference function, and its cumulative mean normalized form,
  // lag by lag. The first dip below the threshold, followed to its lowest
  // point, is the period, so lags beyond it are not needed.
  const normalized = new Float64Array(maxLag + 1);
  normalized[0] = 1;
  let sum = 0;
  let lag = -1;
  let computed = 0;
  for (let candidate = 1; candidate <= maxLag; candidate++) {
    let difference = 0;
    for (let i = 0; i < window; i++) {
      const delta = frame[i] - frame[i + candidate];
      difference += delta * delta;
    }
    sum += difference;
    normalized[candidate] = sum > 0 ? (difference * candidate) / sum : 1;
    computed = candidate;
    if (lag < 0 && candidate >= minLag && normalized[candidate] < threshold) {
      lag = candidate;
    } else if (lag > 0) {
      if (normalized[candidate] < normalized[lag]) {
        lag = candidate;
      } else {
        break;
      }
    }
  }
  if (lag < 0) {
    return null;
  }
  // Parabolic interpolation between neighbouring lags, for a pitch finer
  // than whole samples.
  let exact = lag;
  if (lag > 1 && lag < computed) {
    const [a, b, c] = [normalized[lag - 1], normalized[lag], normalized[lag + 1]];
    const denominator = a - 2 * b + c;
    if (denominator !== 0) {
      exact = lag + (a - c) / (2 * denominator);
    }
  }
  return { frequency: sampleRate / exact, clarity: 1 - normalized[lag] };
}

export function frequencyToMidi(frequency) {
  return 69 + 12 * Math.log2(frequency / 440);
}

function rms(samples, start, length) {
  let sum = 0;
  for (let i = start; i < start + length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.sqrt(sum / length);
}

// `samples` at a rate `factor` times lower, each the average of the
// samples it stands for, which also filters out what the lower rate
// cannot hold.
function downsample(samples, factor) {
  const result = new Float32Array(Math.floor(samples.length / factor));
  for (let i = 0; i < result.length; i++) {
    let sum = 0;
    for (let j = 0; j < factor; j++) {
      sum += samples[i * factor + j];
    }
    result[i] = sum / factor;
  }
  return result;
}

// `samples` scaled so that its loud samples reach LEVEL, in place.
function normalize(samples) {
  if (samples.length === 0) {
    return samples;
  }
  const sizes = Float32Array.from(samples, Math.abs).sort();
  const loud = sizes[Math.min(sizes.length - 1, Math.floor(sizes.length * LOUD_PERCENTILE))];
  if (loud >= QUIETEST) {
    const scale = LEVEL / loud;
    for (let i = 0; i < samples.length; i++) {
      samples[i] *= scale;
    }
  }
  return samples;
}

// Each frame of `samples`: { time } of its middle in seconds, its `level`
// as RMS, and its pitch as a fractional MIDI number, or null.
export function analyse(samples, sampleRate, options = {}) {
  const factor = Math.max(1, Math.floor(sampleRate / ANALYSIS_RATE));
  const data = normalize(factor > 1 ? downsample(samples, factor) : Float32Array.from(samples));
  const rate = sampleRate / factor;
  const frame = Math.round(FRAME_SECONDS * rate);
  const hop = Math.max(1, Math.round(HOP_SECONDS * rate));
  const frames = [];
  for (let start = 0; start + frame <= data.length; start += hop) {
    const level = rms(data, start, frame);
    const pitch = level < SILENCE ? null : detectPitch(data.subarray(start, start + frame), rate, options);
    frames.push({
      time: (start + frame / 2) / rate,
      level,
      midi: pitch ? frequencyToMidi(pitch.frequency) : null,
    });
  }
  return frames;
}

// A note lasts at least this long, in seconds. Anything shorter is a slip
// or a glide passing through.
const MIN_NOTE = 0.06;
// A pitch must hold a new note this long to start it, so that a glide
// between two notes gives the two notes, not every semitone between.
const SETTLE = 0.05;
// A pitch is a new note only this far, in semitones, from the note
// sounding: past half way, so that a voice slightly out of tune, or with
// vibrato, does not flicker between two notes.
const CHANGE = 0.75;
// A note goes on over a gap with no pitch this short, in seconds, as a
// breath, a consonant or a frame the detector could not read.
const GAP = 0.08;
// A note starts again on the same pitch where the level, after falling to
// this share of the note's loudest, rises by this factor, as when a note
// is played twice. Swells in a held note are far smaller.
const REATTACK = 4;
// A note also starts again on the same pitch where the level rises
// quickly by this factor over its quietest in the last ONSET_WINDOW
// seconds, as a new bow stroke on strings, which rarely dips far between
// repeated notes. The new note starts at that quietest point, at least
// ONSET_GAP seconds after the note before began, so a note's own attack
// does not count twice.
const RISE = 1.25;
const ONSET_WINDOW = 0.04;
const ONSET_GAP = 0.1;
// The pitch of each frame is the median of this many around it, which
// takes out single wrong frames, such as a jump of an octave.
const SMOOTHING = 5;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// Each frame's pitch as the median of the frames with a pitch around it.
function smooth(frames) {
  const half = Math.floor(SMOOTHING / 2);
  return frames.map((frame, i) => {
    if (frame.midi === null) {
      return frame;
    }
    const around = frames.slice(Math.max(0, i - half), i + half + 1).filter((other) => other.midi !== null);
    return { ...frame, midi: median(around.map((other) => other.midi)) };
  });
}

// The notes must agree this well on one tuning for it to be used: the
// length of their average round the circle, from 0, spread evenly, to 1,
// all alike.
const AGREEMENT = 0.5;

// How far, in semitones, `notes` sit from standard tuning, from -0.5 to
// 0.5: the average of each note's pitch, `pitch`, from its nearest
// semitone, weighted by its length and taken round the circle, so that
// +0.45 and -0.45 average to 0.5, not 0. Notes that do not agree on a
// tuning give 0. Each note's pitch is the median of its frames, which a
// vibrato does not move.
export function tuningOffset(notes) {
  let x = 0;
  let y = 0;
  let weight = 0;
  for (const note of notes) {
    const length = note.end - note.start;
    const angle = 2 * Math.PI * (note.pitch - Math.round(note.pitch));
    x += length * Math.cos(angle);
    y += length * Math.sin(angle);
    weight += length;
  }
  if (weight === 0 || Math.hypot(x, y) / weight < AGREEMENT) {
    return 0;
  }
  return Math.atan2(y, x) / (2 * Math.PI);
}

// The notes in `frames`, from analyse: each { start, end } in seconds and
// its `midi` number, with a `level`, its loudest, in order. The notes are
// found twice: the first time to learn how the whole recording is tuned
// (see tuningOffset), and the second with that allowed for, so that a
// voice slightly out of tune throughout keeps to the same notes.
export function findNotes(frames) {
  const smoothed = smooth(frames);
  const offset = tuningOffset(segment(smoothed));
  const tuned = offset === 0 ? smoothed : smoothed.map((frame) => (frame.midi === null ? frame : { ...frame, midi: frame.midi - offset }));
  return segment(tuned).map(({ start, end, pitch, level }) => ({ start, end, midi: Math.round(pitch), level }));
}

// The notes in pitched frames, each { start, end, pitch, level }, where
// `pitch` is the median of its frames, unrounded.
function segment(frames) {
  const notes = [];
  let current = null;
  let candidate = null;
  const finish = (end) => {
    if (current && end - current.start >= MIN_NOTE) {
      notes.push({ start: current.start, end, pitch: median(current.pitches), level: current.level });
    }
    current = null;
  };
  // A note's pitch is the median of its frames so far, which settles in
  // the middle of a vibrato, and lags behind a slide so that the slide
  // moves on to new notes.
  const begin = (from) => {
    current = { start: from.start, pitches: from.pitches, level: from.level, quietest: Infinity, last: from.last, recent: [] };
  };
  for (const frame of frames) {
    if (frame.midi === null) {
      // Silence ends the note where its pitch was last heard. Sound with no
      // clear pitch, as a consonant or a frame the detector could not
      // read, is passed over if short.
      if (current && (frame.level < SILENCE || frame.time - current.last > GAP)) {
        finish(current.last);
      }
      // A rise after a gap with no pitch is not a stroke: measure afresh.
      if (current) {
        current.recent = [];
      }
      candidate = null;
      continue;
    }
    if (current && Math.abs(frame.midi - median(current.pitches)) < CHANGE) {
      candidate = null;
      // Played again: the level fell far and rose again on the same pitch.
      if (current.quietest < current.level / REATTACK && frame.level > current.quietest * REATTACK) {
        finish(frame.time);
        begin({ start: frame.time, pitches: [frame.midi], level: frame.level, last: frame.time });
        continue;
      }
      // Or it rose quickly from a shallow dip, as a new bow stroke: tested
      // once a whole window of pitched frames has passed since any gap,
      // so that sound coming back after a gap is not a stroke.
      current.recent.push({ time: frame.time, level: frame.level });
      const full = frame.time - current.recent[0].time >= ONSET_WINDOW;
      current.recent = current.recent.filter((earlier) => frame.time - earlier.time <= ONSET_WINDOW);
      const low = full ? current.recent.reduce((lowest, earlier) => (!lowest || earlier.level < lowest.level ? earlier : lowest), null) : null;
      if (low && frame.level >= low.level * RISE && low.time - current.start >= ONSET_GAP) {
        finish(low.time);
        begin({ start: low.time, pitches: [frame.midi], level: frame.level, last: frame.time });
        continue;
      }
      current.pitches.push(frame.midi);
      current.level = Math.max(current.level, frame.level);
      current.quietest = Math.min(current.quietest, frame.level);
      current.last = frame.time;
      continue;
    }
    // A new note counts once it has held long enough, and starts where it
    // began. Until then the frames belong to the note before, if any.
    if (!candidate || Math.abs(frame.midi - median(candidate.pitches)) >= CHANGE) {
      candidate = { start: frame.time, pitches: [frame.midi], level: frame.level, last: frame.time };
    } else {
      candidate.pitches.push(frame.midi);
      candidate.level = Math.max(candidate.level, frame.level);
      candidate.last = frame.time;
    }
    if (frame.time - candidate.start >= SETTLE) {
      if (current) {
        finish(candidate.start);
      }
      begin(candidate);
      candidate = null;
    }
  }
  if (current) {
    finish(current.last);
  }
  return notes;
}
