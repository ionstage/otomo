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
// A recording is analysed at about this rate, enough for the highest
// pitch looked for, which takes far less work than its own rate.
const ANALYSIS_RATE = 11025;

// The pitches looked for, in Hz: below a bass voice's lowest notes, and
// above a whistle's highest.
const LOWEST = 55;
const HIGHEST = 3000;
// YIN's threshold: a lag whose normalized difference is below this is a
// period. Lower is stricter.
const THRESHOLD = 0.15;
// A frame quieter than this, as RMS on a scale where full scale is 1, is
// silence.
const SILENCE = 0.01;

// The frequency of `frame`, a run of samples, at `sampleRate`, or null if
// it has no clear pitch, as in silence or noise. `clarity` is from 0 to 1.
export function detectPitch(frame, sampleRate) {
  const maxLag = Math.min(Math.floor(sampleRate / LOWEST), Math.floor(frame.length / 2));
  const minLag = Math.max(2, Math.floor(sampleRate / HIGHEST));
  const window = frame.length - maxLag;
  if (window <= 0) {
    return null;
  }
  // The difference function, and its cumulative mean normalized form.
  const normalized = new Float64Array(maxLag + 1);
  normalized[0] = 1;
  let sum = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    let difference = 0;
    for (let i = 0; i < window; i++) {
      const delta = frame[i] - frame[i + lag];
      difference += delta * delta;
    }
    sum += difference;
    normalized[lag] = sum > 0 ? (difference * lag) / sum : 1;
  }
  // The first dip below the threshold, followed to its lowest point.
  let lag = -1;
  for (let candidate = minLag; candidate <= maxLag; candidate++) {
    if (normalized[candidate] < THRESHOLD) {
      while (candidate + 1 <= maxLag && normalized[candidate + 1] < normalized[candidate]) {
        candidate++;
      }
      lag = candidate;
      break;
    }
  }
  if (lag < 0) {
    return null;
  }
  // Parabolic interpolation between neighbouring lags, for a pitch finer
  // than whole samples.
  let exact = lag;
  if (lag > 1 && lag < maxLag) {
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

// Each frame of `samples`: { time } of its middle in seconds, its `level`
// as RMS, and its pitch as a fractional MIDI number, or null.
export function analyse(samples, sampleRate) {
  const factor = Math.max(1, Math.floor(sampleRate / ANALYSIS_RATE));
  const data = factor > 1 ? downsample(samples, factor) : samples;
  const rate = sampleRate / factor;
  const frame = Math.round(FRAME_SECONDS * rate);
  const hop = Math.max(1, Math.round(HOP_SECONDS * rate));
  const frames = [];
  for (let start = 0; start + frame <= data.length; start += hop) {
    const level = rms(data, start, frame);
    const pitch = level < SILENCE ? null : detectPitch(data.subarray(start, start + frame), rate);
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
// A pitch must hold a new semitone this long to start a note, so that a
// glide between two notes gives the two notes, not every semitone between.
const SETTLE = 0.05;
// A note starts again on the same pitch where the level rises by this
// factor after falling, as when a note is played twice.
const REATTACK = 2;

// The notes in `frames`, from analyse: each { start, end } in seconds and
// its `midi` number, with a `level`, its loudest, in order.
export function findNotes(frames) {
  const notes = [];
  let current = null;
  let candidate = null;
  let quietest = Infinity;
  const finish = (end) => {
    if (current && end - current.start >= MIN_NOTE) {
      notes.push({ ...current, end });
    }
    current = null;
  };
  for (const frame of frames) {
    if (frame.midi === null) {
      finish(frame.time);
      candidate = null;
      quietest = Infinity;
      continue;
    }
    const semitone = Math.round(frame.midi);
    if (current && semitone === current.midi) {
      candidate = null;
      // Played again: the level dipped and rose again on the same pitch.
      if (frame.level > quietest * REATTACK && quietest < current.level / REATTACK) {
        finish(frame.time);
        current = { start: frame.time, midi: semitone, level: frame.level };
        quietest = Infinity;
        continue;
      }
      current.level = Math.max(current.level, frame.level);
      quietest = Math.min(quietest, frame.level);
      continue;
    }
    // A new semitone counts once it has held long enough, and the note
    // starts where it began. Until then the frames belong to the note
    // before, if any.
    if (!candidate || candidate.midi !== semitone) {
      candidate = { start: frame.time, midi: semitone, level: frame.level };
    } else {
      candidate.level = Math.max(candidate.level, frame.level);
    }
    if (frame.time - candidate.start >= SETTLE) {
      finish(candidate.start);
      current = candidate;
      candidate = null;
      quietest = Infinity;
    }
  }
  finish(frames.length > 0 ? frames[frames.length - 1].time : 0);
  return notes;
}
