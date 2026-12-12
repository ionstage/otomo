// The pure parts of preparing sounds (see docs/sounds-plan.md): reading note
// names in file names, choosing which recordings to keep, trimming,
// looping, finding a recording's pitch and writing an instrument's
// description. tools/prepare-sounds.js fetches, decodes and encodes.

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
// in samples, and the fade, which must fit before the start, too. Returns
// the new samples, ending where the loop ends.
export function crossfadeLoop(samples, start, end, fade) {
  if (fade > start || end - start < fade || end > samples.length) {
    throw new Error('The loop does not leave room for its crossfade.');
  }
  const out = Float32Array.from(samples.subarray(0, end));
  for (let i = 0; i < fade; i += 1) {
    const t = (i + 1) / fade;
    // Equal power, as the two sounds are not the same wave.
    const into = Math.sin((t * Math.PI) / 2);
    const away = Math.cos((t * Math.PI) / 2);
    const at = end - fade + i;
    out[at] = samples[at] * away + samples[start - fade + i] * into;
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
// sampler plays several recordings at once, such as microphones.
export function mixLayers(layers) {
  const length = Math.max(0, ...layers.map((layer) => layer.samples.length));
  const out = new Float32Array(length);
  for (const { samples, gain = 0 } of layers) {
    const factor = dbToGain(gain);
    for (let i = 0; i < samples.length; i += 1) {
      out[i] += samples[i] * factor;
    }
  }
  return out;
}

// Rounds seconds to the microsecond, enough for a loop at 44.1 kHz.
function seconds(value) {
  return Math.round(value * 1e6) / 1e6;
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
  if (candidate.kind === 'drums') {
    description.kind = 'drums';
    description.sounds = {};
    for (const recording of recordings) {
      const hits = description.sounds[recording.sound] ?? [];
      hits.push({ file: recording.file, ...(recording.tune ? { tune: recording.tune } : {}) });
      description.sounds[recording.sound] = hits;
    }
  } else {
    description.range = candidate.range;
    description.slide = candidate.slide;
    description.release = candidate.release;
    description.recordings = recordings.map((recording) => ({
      file: recording.file,
      note: recording.note,
      tune: Math.round(recording.tune ?? 0),
      loop: recording.loop ? recording.loop.map((frame) => seconds(frame / rate)) : null,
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
  const entries = descriptions.map((d) => {
    const kind = d.kind === 'drums' ? 'drums' : 'pitched';
    return `  { name: ${quote(d.name)}, label: ${quote(d.label)}, kind: '${kind}', program: ${d.program}, description: ${quote(d.description)} },`;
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
export function drumGains(peaks, balance, { levels, peakLimit }) {
  const gains = {};
  const limited = [];
  for (const [sound, loudest] of Object.entries(peaks)) {
    if (balance === 'match') {
      gains[sound] = (peakLimit * levels[sound]) / levels.kick / loudest;
    } else if (balance === 'source') {
      const shared = peakLimit / peaks.kick;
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
