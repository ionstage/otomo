#!/usr/bin/env node
// Prepares the candidate instruments for the listening page (see
// docs/sounds-plan.md, step 1): fetches only the recordings each candidate
// needs, checks each source's licence as it is fetched, trims, loops,
// matches loudness and encodes each recording with ffmpeg, and writes each
// candidate as an instrument folder with its description.
//
//   node tools/prepare-sounds.js                 every candidate
//   node tools/prepare-sounds.js piano-salamander strings-vsco
//   node tools/prepare-sounds.js --list          the candidates' names
//   node tools/prepare-sounds.js --chosen        the chosen instruments
//
// The candidates go to trial/sounds/candidates/, and what is fetched is
// kept in .cache/sounds/, so running it again fetches nothing. Both are
// ignored by git. The chosen instruments (CHOSEN in
// tools/sound-candidates.js) go to sounds/, one folder each by the
// instrument's name, with sounds/ATTRIBUTION.md gathered from their
// descriptions, and js/instrument-list.js lists them for the song check,
// the notation, the converter and MIDI export. ffmpeg must be installed.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CANDIDATES, CHOSEN, SOUNDFONT_VELOCITY, SOURCE_LIST, STEP, VELOCITY } from './sound-candidates.js';
import { readMapping, sf2Layout, sf2ListSize, sf2Zones } from './sf2.js';
import { readRecipe, renderNote } from '../js/synth.js';
import { renderNoise } from './nes-noise.js';
import { defaultControllers, parseSfz, regionGain, regionPitch, regionsFor, sequenceLength, sfzIncludes } from './sfz.js';
import {
  applyEnvelope, attributionList, levelDifference, loopJoin, loopLfo, loopRepeats, movesPitch, settleTime, shapeSound, chooseLoop, chooseRecordings, crossfadeLoop, cut, dbToGain, describeInstrument, drumGains,
  estimatePitch, gainToDb, hashedName, instrumentList, layerShift, leadingSilence, mixLayers, noteFileName, noteFromName, measureTuning, peak, pitchVerdict,
  recordingGains, rollNote, evenLevel, evenTone, seededRandom, steadiestStretch, soundBounds, steadyPart, unrollLoop, evenOut,
} from './sound-prep.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache', 'sounds');
const OUT = path.join(ROOT, 'trial', 'sounds', 'candidates');
const SOUNDS = path.join(ROOT, 'sounds');

// Every recording is mono at this rate, encoded as AAC in MP4. MP3 moved
// loops: decoded by Core Audio, as Safari does, it starts 584 samples
// late, and decoded by FFmpeg, as Chrome does, it does not. AAC and FLAC
// start on time in both, and AAC is the smaller.
const RATE = 44100;
const EXTENSION = 'm4a';
const BITRATE = '128k';

// Each pitched recording is brought to this loudness, in LUFS, and no peak
// is let past PEAK_LIMIT.
const LOUDNESS = -20;
// The loudness is measured over this many seconds from a note's start.
const LOUDNESS_SPAN = 1;
const PEAK_LIMIT = dbToGain(-1);

// The drum sounds keep the balance of the synthesised kit in js/audio.js:
// each sound's loudest hit peaks at its level there, the kick at
// PEAK_LIMIT.
// Every kit is as loud as the built kit, pop-drums, over one hit of each of
// its sounds in turn, keeping its own balance between them, as pitched
// instruments are all brought to TARGET_LOUDNESS.
const KIT_LOUDNESS = -25.4;
// The longest recording a kit sound's stretch is looked for in, in seconds.
const EXCERPT_LONGEST = 15;

// The sounds a kit has in place of the built kit's take the level of the
// sound they replace, a ride or brush swirl that of the cymbal.
const DRUM_LEVELS = {
  kick: 1.4, snare: 0.9, 'tom-low': 1, 'tom-mid': 1, 'tom-high': 1,
  hihat: 0.45, 'open-hihat': 0.45, cymbal: 0.5, rim: 0.7, tambourine: 0.5,
  ride: 0.5, scratch: 0.7, 'brush-swirl': 0.5, hiss: 0.7,
};

// The longest a note may be, for one that never fades, in seconds. Notes
// otherwise last until they have faded.
const LONGEST = 60;

// A note that settles rather than fading is looped over this many
// seconds once it has settled.
const SETTLED_LOOP = 2;

// A volume envelope whose sustain is this many dB down dies away while
// held, and a layer that does so beside lasting ones is let fall this many
// dB before the note loops (see soundFontLoopPlan).
const SILENT_SUSTAIN = 96;
const FADED_BY = 40;

// A SoundFont note's loop starts this many seconds in at the earliest.
const MIN_LOOP_START = 0.2;

// A loop whose level changes by more than this many dB from its start to
// its end, or whose end is brighter or duller than its start by more than
// this share, is reported, as it would be heard at each repeat.
const LOOP_LEVEL_CHANGE = 2;
const LOOP_BRIGHTNESS_CHANGE = 0.15;
const SAME_WAVE_DIFFERENCE = 0.5;

// An LFO that starts within this many seconds is looped smoothly.
const LFO_WITHIN = 2;

// A held note's loop is crossfaded over this many seconds at most.
const LOOP_FADE = 0.12;

// The most hits kept of each drum sound.
const HITS = 3;

// How far off a recording's pitch may be, in semitones, before it is
// reported.
const PITCH_TOLERANCE = 0.4;

// A recording further off than this, in semitones, is the wrong note, and
// is left out.
const WRONG_NOTE = 1;

// Above C7, a sample lasts too few samples for the measure to be sure,
// so higher recordings are not checked.
const HIGHEST_MEASURED = 96;

// A recording's pitch must hold within this many semitones over its
// steady part for it to be tuned by it (see measureTuning).
const TUNING_STEADY = 0.1;

const SECONDS_FETCHED_FOR_HELD_NOTES = 6;

// How long after its fall is evened out a held note's loop starts (see
// `evenOut` in tools/sound-candidates.js).
const EVENED_LOOP_DELAY = 1;

// A recording that never comes within 80 dB of full scale is silent.
const SILENT = dbToGain(-80);

// --- Fetching ---

function cachePath(key) {
  return path.join(CACHE, createHash('sha256').update(key).digest('hex').slice(0, 32));
}

async function cached(key, make) {
  const file = cachePath(key);
  try {
    return { file, bytes: await fs.readFile(file) };
  } catch {
    const bytes = await make();
    await fs.mkdir(CACHE, { recursive: true });
    await fs.writeFile(file, bytes);
    return { file, bytes };
  }
}

async function download(url, range) {
  const headers = range ? { Range: `bytes=${range[0]}-${range[1]}` } : {};
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { headers });
      if (!response.ok) {
        throw new Error(`${response.status} ${response.statusText}`);
      }
      let bytes = Buffer.from(await response.arrayBuffer());
      // A server that ignores the range sends the whole file.
      if (range && response.status === 200) {
        bytes = bytes.subarray(range[0], range[1] + 1);
      }
      return bytes;
    } catch (error) {
      if (attempt >= 3) {
        throw new Error(`Fetching ${url} failed: ${error.message}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
}

// The bytes of a URL, or of a range of it, fetched once.
async function fetchBytes(url, range = null) {
  return cached(`${url} ${range ? range.join('-') : ''}`, () => download(url, range));
}

function rawUrl(source, file) {
  const encoded = file.split('/').map(encodeURIComponent).join('/');
  return `https://raw.githubusercontent.com/${source.repo}/${source.branch}/${encoded}`;
}

async function fetchText(url) {
  return (await fetchBytes(url)).bytes.toString('utf8');
}

// Every source's licence is fetched and checked once a run: the licence
// file must still say what it did when the candidate was chosen.
const licences = new Map();

async function checkLicence(name) {
  if (!licences.has(name)) {
    const source = SOURCE_LIST[name];
    // The project's own sounds, made in code, carry its own licence.
    const url = source.local ? null : source.licenceFile.startsWith('https:') ? source.licenceFile : rawUrl(source, source.licenceFile);
    // Fetched afresh, not from the cache, so a changed licence is seen.
    const text = source.local ? await fs.readFile(path.join(ROOT, source.licenceFile), 'utf8') : (await download(url)).toString('utf8');
    if (!text.includes(source.licenceMark)) {
      throw new Error(`The licence of ${source.work} at ${url} no longer says "${source.licenceMark}". Check it before going on.`);
    }
    licences.set(name, text);
  }
  return licences.get(name);
}

// --- ffmpeg ---

function run(command, args, input = null) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    child.stdout.on('data', (chunk) => out.push(chunk));
    child.stderr.on('data', (chunk) => err.push(chunk));
    child.on('error', reject);
    child.on('close', (code) => {
      const stderr = Buffer.concat(err).toString();
      if (code === 0) {
        resolve({ stdout: Buffer.concat(out), stderr });
      } else {
        reject(new Error(`${command} failed: ${stderr.slice(-800)}`));
      }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? undefined);
  });
}

function floats(buffer) {
  const copy = Buffer.from(buffer);
  return new Float32Array(copy.buffer, copy.byteOffset, copy.length / 4);
}

// A file decoded to mono samples at RATE. `from` and `to` are frames at
// the file's own rate, as SFZ offsets are. A recording fetched only in
// part ends early, which ffmpeg reports and is not an error here. A
// `ratio` other than 1 plays it that much faster, and so higher.
async function decodeFile(file, { from = 0, to = null, ratio = 1 } = {}) {
  const trim = to ? `atrim=start_sample=${from}:end_sample=${to}` : `atrim=start_sample=${from}`;
  const pitch = ratio === 1 ? '' : `,asetrate=${Math.round(RATE * ratio)},aresample=${RATE}`;
  const { stdout } = await run('ffmpeg', [
    '-v', 'quiet', '-i', file, '-af', `${trim},aresample=${RATE}${pitch}`, '-ac', '1', '-f', 'f32le', '-',
  ]);
  return floats(stdout);
}

// 16-bit samples at a rate, as a SoundFont holds them, resampled to RATE.
async function decodePcm16(samples, rate) {
  const { stdout } = await run('ffmpeg', [
    '-v', 'quiet', '-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', '-', '-ar', String(RATE), '-f', 'f32le', '-',
  ], Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
  return floats(stdout);
}

// Samples followed by silence to at least `length` samples.
function padded(samples, length) {
  const out = new Float32Array(Math.max(length, samples.length));
  out.set(samples);
  return out;
}

// The loudness of a sound too short for the measure's 0.4 s blocks, such
// as a short swirl: over the sound repeated to a second.
async function shortLoudness(samples) {
  const repeats = Math.max(1, Math.ceil(RATE / samples.length));
  const long = new Float32Array(samples.length * repeats);
  for (let i = 0; i < repeats; i += 1) {
    long.set(samples, i * samples.length);
  }
  return loudness(long);
}

async function loudness(samples) {
  const { stderr } = await run('ffmpeg', [
    '-v', 'info', '-nostats', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-',
    '-af', 'ebur128=framelog=quiet', '-f', 'null', '-',
  ], Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
  const match = /I:\s+(-?[\d.]+) LUFS/.exec(stderr.slice(stderr.lastIndexOf('Summary')));
  const value = match ? Number(match[1]) : NaN;
  return Number.isFinite(value) && value > -70 ? value : null;
}

async function encode(samples, file) {
  await run('ffmpeg', [
    '-v', 'error', '-y', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', '-',
    '-c:a', 'aac', '-b:a', BITRATE, file,
  ], Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
}

// --- Reading sources ---

// An SFZ file parsed, with the files it includes fetched first. Included
// paths are from the folder of the file the sampler loads.
async function loadSfz(sourceName, sfzPath) {
  const source = SOURCE_LIST[sourceName];
  const folder = path.posix.dirname(sfzPath);
  const texts = new Map();
  const pending = [sfzPath];
  while (pending.length > 0) {
    const file = pending.shift();
    if (texts.has(file)) {
      continue;
    }
    const text = await fetchText(rawUrl(source, file));
    texts.set(file, text);
    for (const include of sfzIncludes(text)) {
      pending.push(path.posix.join(folder, include.replace(/\\/g, '/')));
    }
  }
  const read = (include) => texts.get(path.posix.join(folder, include.replace(/\\/g, '/'))) ?? '';
  const parsed = parseSfz(texts.get(sfzPath), read);
  return { parsed, controllers: defaultControllers(parsed.control), folder, source };
}

// Each layer has the pitch it sounds at played as it is, as `note` and
// `tune`, for pitching it to another (see layerShift). `shift` is the
// library's octave, as a part gives it.
function sfzLayers(sfz, regions, exclude, shift = 0) {
  return regions
    .filter((region) => !exclude || !region.sample.includes(exclude))
    .map((region) => {
      const pitch = regionPitch(region);
      return {
        type: 'file',
        url: rawUrl(sfz.source, path.posix.normalize(path.posix.join(sfz.folder, region.sample))),
        from: Number(region.offset ?? 0),
        to: region.end !== undefined ? Number(region.end) : null,
        gain: regionGain(region, sfz.controllers),
        note: pitch.note + shift,
        tune: pitch.tune,
      };
    })
    .filter((layer) => layer.gain > -Infinity);
}

const soundFonts = new Map();

// A SoundFont's mapping, read with range requests, and where its samples
// start.
async function loadSf2(sourceName) {
  if (!soundFonts.has(sourceName)) {
    const url = SOURCE_LIST[sourceName].file;
    const head = (await fetchBytes(url, [0, 8191])).bytes;
    const layout = sf2Layout(head);
    const listHead = (await fetchBytes(url, [layout.mappingList, layout.mappingList + 11])).bytes;
    const size = sf2ListSize(listHead);
    const start = layout.mappingList + 12;
    const mapping = readMapping((await fetchBytes(url, [start, start + size - 1])).bytes);
    soundFonts.set(sourceName, { url, mapping, samples: layout.samples });
  }
  return soundFonts.get(sourceName);
}

// A SoundFont's zones as layers, each at its attenuation times `scale`
// and what modulators add to it. FluidSynth, as MuseScore plays
// SoundFonts, takes 0.4 of the attenuation generator, as the E-MU hardware
// the format came from did, against the specification, but all of what
// modulators add. Each keeps its volume envelope, shaping and release, to
// be played as a synth plays it (see "Short looped samples" in
// docs/instruments-plan.md).
// A layer whose sample's name starts with one in `held` holds its level
// once it has risen, rather than falling to its sustain level (see `holdLayers` in
// tools/sound-candidates.js). A layer named in `filters`, the same way,
// has its modulation envelope settle at that share of its peak, so that a
// filter it opens closes only so far (see `filterSustain`). A layer named
// in `levels`, the same way, is that many dB louder (see `layerLevels`).
function sf2Layers(font, zones, scale = 1, held = [], filters = {}, levels = {}) {
  const sustainOf = (name) => Object.entries(filters).find(([prefix]) => name.startsWith(prefix))?.[1];
  const levelOf = (name) => Object.entries(levels).find(([prefix]) => name.startsWith(prefix))?.[1] ?? 0;
  const shaped = (zone) => {
    const sustain = sustainOf(zone.sample.name);
    return sustain === undefined ? zone.shaping
      : { ...zone.shaping, modEnvelope: { ...zone.shaping.modEnvelope, sustain: Math.max(sustain, zone.shaping.modEnvelope.sustain) } };
  };
  return zones.map((zone) => ({
    type: 'sf2',
    font,
    start: zone.start,
    end: zone.end,
    rate: zone.sample.rate,
    loop: zone.loop,
    gain: -zone.attenuation * scale - zone.modulatedAttenuation + levelOf(zone.sample.name),
    note: zone.note,
    tune: zone.tune,
    envelope: held.some((name) => zone.sample.name.startsWith(name)) ? { ...zone.envelope, sustain: 0 } : zone.envelope,
    shaping: shaped(zone),
    release: zone.release,
  }));
}

// The layers a pitched candidate's source plays for a key, or none.
async function layersAt(candidate, key, part) {
  if (candidate.type === 'sfz') {
    const sfz = await loadSfz(candidate.sourceName, part.sfz);
    const shift = part.shift ?? 0;
    // A library mapped an octave off is played at the key that sounds
    // the note.
    const regions = regionsFor(sfz.parsed, key - shift, VELOCITY);
    return sfzLayers(sfz, regions, candidate.exclude, shift);
  }
  const font = await loadSf2(candidate.sourceName);
  // Every zone is kept, both sides of a stereo pair mixed to mono, held
  // or fading alike. A held note's sides loop differently, so each is
  // written out and the mix is looped afresh (see mixedRecording).
  const zones = sf2Zones(font.mapping, candidate.bank, candidate.program, key, SOUNDFONT_VELOCITY);
  return sf2Layers(font, zones, candidate.attenuationScale, candidate.holdLayers, candidate.filterSustain, candidate.layerLevels);
}

// A SoundFont layer whose sample begins with at least this long a
// silence, at its own rate, has it as a delay (see `leadDelay` in
// tools/sound-candidates.js).
const MIN_LEAD = 0.005;

// A layer that begins with silence, starting past it and `delay` seconds
// after the note, its envelope running from the note, so that the delay
// does not change as it is pitched. Its shaping is not moved with it:
// keep to presets whose delayed layers' modulation does not move.
async function delayedLead(layer, delay) {
  const frames = Math.min(layer.end - layer.start, Math.ceil(0.5 * layer.rate));
  const from = layer.font.samples + layer.start * 2;
  const { bytes } = await fetchBytes(layer.font.url, [from, from + frames * 2 - 1]);
  const lead = leadingSilence(new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + frames * 2)));
  if (lead < MIN_LEAD * layer.rate || lead >= frames) {
    return layer;
  }
  return {
    ...layer,
    start: layer.start + lead,
    loop: layer.loop && [layer.loop[0] - lead, layer.loop[1] - lead],
    at: delay,
    elapsed: delay,
  };
}

// The layers of one recording for a key, and its pitch. Most are the
// source's own layers as they are, at the first one's pitch. A preset
// kept in layers is the key itself, as a synth plays it: each layer
// pitched from its own root and tuning to the key, as they differ. A
// candidate that joins notes (see `join` in tools/sound-candidates.js)
// has the root's layers, at the root's pitch, and each other note's, from
// the key that far above the root's recording, pitched to sit that far
// above it, each at its gain.
async function recordingAt(candidate, key, part) {
  const root = await layersAt(candidate, key, part);
  if (root.length === 0) {
    return null;
  }
  if (candidate.layers) {
    const pitch = { note: key, tune: 0 };
    const layers = root.map((layer) => ({ ...layer, shift: layerShift(layer, pitch) }));
    return { pitch, layers: candidate.leadDelay === undefined ? layers : await Promise.all(layers.map((layer) => delayedLead(layer, candidate.leadDelay))) };
  }
  const pitch = { note: root[0].note, tune: root[0].tune };
  if (!candidate.join) {
    return { pitch, layers: root };
  }
  const layers = [];
  for (const { interval, gain = 0 } of candidate.join) {
    const notes = interval === 0 ? root : await layersAt(candidate, pitch.note + interval, part);
    if (notes.length === 0) {
      return null;
    }
    for (const layer of notes) {
      layers.push({ ...layer, gain: layer.gain + gain, shift: layerShift(layer, pitch, interval) });
    }
  }
  return { pitch, layers };
}

// The recordings a pitched candidate can play, each with the notes it is
// for, as `low` and `high`, and the layers that make it.
async function pitchedRecordings(candidate) {
  const [lowest, highest] = candidate.range;
  const byLayers = new Map();
  const add = (note, pitch, layers, part) => {
    if (layers.length === 0) {
      return;
    }
    const key = JSON.stringify(layers.map((layer) => [layer.url, layer.start, layer.from, layer.shift]));
    let recording = byLayers.get(key);
    if (!recording) {
      recording = { note: pitch.note, tune: pitch.tune, layers, notes: [] };
      byLayers.set(key, recording);
    }
    if (!part || (note >= (part.low ?? 0) && note <= (part.high ?? 127))) {
      recording.notes.push(note);
    }
  };
  if (candidate.type === 'sfz' || candidate.type === 'sf2') {
    for (const part of candidate.type === 'sfz' ? candidate.parts : [null]) {
      for (let note = lowest; note <= highest; note += 1) {
        const recording = await recordingAt(candidate, note, part);
        if (recording) {
          add(note, recording.pitch, recording.layers, part);
        }
      }
    }
  } else if (candidate.type === 'files') {
    const source = SOURCE_LIST[candidate.sourceName];
    const listing = JSON.parse(await fetchText(`https://api.github.com/repos/${source.repo}/contents/${candidate.folder}?ref=${source.branch}`));
    const files = listing
      .map((entry) => ({ name: entry.name, match: /^([A-G]b?\d)\.mp3$/.exec(entry.name) }))
      .filter((entry) => entry.match)
      .map((entry) => ({ note: noteFromName(entry.match[1]), url: rawUrl(source, `${candidate.folder}/${entry.name}`) }));
    for (let note = lowest; note <= highest; note += 1) {
      const file = files.find((f) => f.note === note);
      if (file) {
        add(note, { note, tune: 0 }, [{ type: 'file', url: file.url, from: 0, to: null, gain: 0 }]);
      }
    }
  }
  const recordings = [...byLayers.values()].filter((recording) => recording.notes.length > 0);
  for (const recording of recordings) {
    recording.low = Math.min(...recording.notes);
    recording.high = Math.max(...recording.notes);
  }
  return recordings;
}

// --- Preparing recordings ---

// The bytes worth fetching of a recording: enough for `seconds`, at up to
// 96 kHz in 24-bit stereo, which covers every library here.
function bytesFor(seconds) {
  return Math.ceil(seconds * 96000 * 2 * 3) + 65536;
}

// A layer decoded, pitched by its `shift` in semitones, if it has one,
// and, for a SoundFont's, shaped as a synth plays it (see shapeSound) and
// by its volume envelope.
async function decodeLayer(layer, seconds, unrollTo = 0) {
  const ratio = 2 ** ((layer.shift ?? 0) / 12);
  let decoded;
  if (layer.type === 'file') {
    const { file } = await fetchBytes(layer.url, [0, bytesFor(seconds * ratio)]);
    decoded = { samples: await decodeFile(file, { from: layer.from, to: layer.to, ratio }), period: null };
  } else {
    // A SoundFont's samples, fetched by range. A held note's loop is
    // written out before resampling, so the new loop can be a whole
    // number of the old. A pitched layer is read as if recorded at a
    // rate that much higher.
    const rate = layer.rate * ratio;
    const frames = Math.min(layer.end - layer.start, unrollTo > 0 ? Infinity : Math.ceil(seconds * rate));
    const from = layer.font.samples + layer.start * 2;
    const { bytes } = await fetchBytes(layer.font.url, [from, from + frames * 2 - 1]);
    let pcm = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + frames * 2));
    let period = null;
    if (unrollTo > 0 && layer.loop) {
      pcm = unrollLoop(pcm, layer.loop[0], layer.loop[1], Math.ceil(unrollTo * rate));
      period = ((layer.loop[1] - layer.loop[0]) * RATE) / rate;
    }
    decoded = { samples: await decodePcm16(pcm, Math.round(rate)), period };
  }
  if (layer.shaping) {
    decoded.samples = shapeSound(decoded.samples, RATE, layer.shaping);
  }
  if (layer.envelope) {
    decoded.samples = applyEnvelope(decoded.samples, RATE, layer.envelope, layer.elapsed ?? 0);
  }
  return decoded;
}

// A recording's layers mixed, each starting `at` seconds in, if it says.
// A loop's period is kept only for a single layer, as layers' loops
// differ.
async function mixedRecording(layers, seconds, unrollTo = 0) {
  const decoded = await Promise.all(layers.map((layer) => decodeLayer(layer, seconds, unrollTo)));
  return {
    samples: mixLayers(decoded.map((d, i) => ({ samples: d.samples, gain: layers[i].gain, offset: Math.round((layers[i].at ?? 0) * RATE) }))),
    period: layers.length === 1 ? decoded[0].period : null,
  };
}

// Where a SoundFont's held or settling note may loop, in seconds from its
// start, as its layers say: after their own loops have begun, with room
// for the crossfade before, after the sound has settled and after any LFO
// has begun. When every layer repeats a loop of the same length, and none
// bends its pitch, the sound repeats exactly from there, so the loop is a
// whole number of those (see loopRepeats); otherwise `period` is null and
// the loop is found in the sound.
function soundFontLoopPlan(allLayers) {
  // A layer that dies away while held, beside others that last, such as a
  // bell's strike over a pad, is let fade first, FADED_BY dB, and the loop
  // is made of the others. So is one that does not loop, such as a bow's
  // attack over a looped note, which is let end.
  const rateOf = (layer) => layer.rate * 2 ** ((layer.shift ?? 0) / 12);
  const dies = (layer) => !layer.loop || (layer.envelope && layer.envelope.sustain >= SILENT_SUSTAIN);
  const lasting = allLayers.filter((layer) => !dies(layer));
  const layers = lasting.length > 0 ? lasting : allLayers;
  const gone = (layer) => {
    const at = layer.at ?? 0;
    if (!layer.loop) {
      return at + (layer.end - layer.start) / rateOf(layer);
    }
    const e = layer.envelope;
    return at + e.delay + e.attack + e.hold + (e.decay * FADED_BY) / 100;
  };
  const faded = lasting.length > 0 ? allLayers.filter(dies).map(gone) : [];
  const looped = layers.filter((layer) => layer.loop);
  const starts = looped.map((layer) => (layer.at ?? 0) + layer.loop[0] / rateOf(layer));
  const periods = looped.map((layer) => (layer.loop[1] - layer.loop[0]) / rateOf(layer));
  const settled = Math.max(0, ...layers.filter((layer) => layer.envelope).map((layer) => settleTime(layer.envelope, layer.shaping)));
  const lfo = loopLfo(layers.map((layer) => layer.shaping).filter(Boolean), LFO_WITHIN);
  // The crossfade takes in the sound before the loop's start, so that too
  // must have settled and be inside the layers' own loops.
  const from = Math.max(MIN_LOOP_START, lfo ? lfo.delay : 0, ...[settled, ...faded, ...starts].map((t) => t + LOOP_FADE));
  const repeating = looped.length > 0 && looped.length === layers.length
    && periods.every((period) => Math.abs(period - periods[0]) < 1e-6)
    && !layers.some((layer) => layer.shaping && movesPitch(layer.shaping, from + 4));
  if (!repeating) {
    return { from, settled, lfo, period: null, length: 3 };
  }
  const repeats = loopRepeats(periods[0], lfo ? lfo.frequency : null);
  return { from, settled, lfo, period: periods[0], repeats, length: repeats * periods[0] };
}

// A loop chosen by a plan (see soundFontLoopPlan) in a sound trimmed
// `offset` samples from its start: a whole number of its layers' loops.
function plannedLoop(samples, plan, offset) {
  const from = Math.max(1, Math.round(plan.from * RATE) - offset);
  const period = plan.period * RATE;
  return chooseLoop(samples, RATE, { from, to: Math.round(from + (plan.repeats + 0.5) * period), period, minimum: 0 });
}

// A pitched recording made ready: trimmed, looped if held, at the
// loudness, checked for pitch and encoded. Returns its description and
// any warnings.
async function preparePitched(candidate, recording) {
  const warnings = [];
  const plan = candidate.type === 'sf2' ? soundFontLoopPlan(recording.layers) : null;
  // A note that rolls is made from its strike, which is fetched as a
  // fading note is.
  const holds = candidate.sustained && !candidate.roll;
  // A held note's loops are written out past where it will loop, at least
  // to 4 s, and a SoundFont's fading note's to the longest a note may be,
  // as it fades by its envelope. A held note is fetched that far too, if
  // it settles late.
  const unrollTo = holds
    ? Math.max(4, plan ? plan.from + plan.length + 1 : 0)
    : candidate.type === 'sf2' ? LONGEST : 0;
  const seconds = holds ? Math.max(SECONDS_FETCHED_FOR_HELD_NOTES, unrollTo) : LONGEST;
  const mix = await mixedRecording(recording.layers, seconds, unrollTo);
  const mixed = mix.samples;
  let period = mix.period;
  // Some libraries have silent files for notes they do not play.
  if (peak(mixed) < SILENT) {
    return { dropped: true, warnings: [`${noteFileName(recording.note)}: silent, left out`] };
  }
  const bounds = soundBounds(mixed, { floor: -50, lead: Math.round(RATE * 0.002) });
  // A held note that settles far below its peak keeps its sound to where
  // its planned loop ends, though it is then quieter than the floor.
  if (holds && plan) {
    bounds.end = Math.min(mixed.length, Math.max(bounds.end, Math.ceil((plan.from + plan.length + 0.5) * RATE)));
  }
  let samples = mixed.subarray(bounds.start, bounds.end);
  if (candidate.sustained && candidate.evenOut) {
    // Its tone first, so that the level is kept with the tone it has.
    // A note's body first, split just above its fundamental, so that its
    // upper part is then kept against a note whose body has not sagged.
    if (candidate.evenBody) {
      const fundamental = 440 * 2 ** ((recording.note - 69) / 12);
      samples = evenTone(samples, RATE, { ...candidate.evenBody, split: fundamental * 1.5, raise: 'lower' });
    }
    if (candidate.evenTone) {
      samples = evenTone(samples, RATE, candidate.evenTone);
    }
    samples = evenOut(samples, RATE, candidate.evenOut);
  }
  let loop = null;
  const note = noteFileName(recording.note);
  // A loop is crossfaded into the sound just before its start, and the
  // join is checked first (see loopJoin).
  // A planned loop's ends are the same wave (see crossfadeLoop).
  // A loop whose ends should be the same wave is checked for being so:
  // the two stretches the crossfade blends must match.
  const join = (chosen, fade, same = false) => {
    if (same) {
      const differ = levelDifference(samples, chosen.start - fade, chosen.end - fade, fade);
      if (Math.abs(differ) > SAME_WAVE_DIFFERENCE) {
        warnings.push(`${note}: its loop's ends should match, but differ by ${Math.abs(differ).toFixed(1)} dB`);
      }
      samples = crossfadeLoop(samples, chosen.start, chosen.end, fade, { same });
      loop = [chosen.start, chosen.end];
      return;
    }
    const { level, brightness } = loopJoin(samples, RATE, chosen.start, chosen.end, fade);
    if (Math.abs(level) > LOOP_LEVEL_CHANGE) {
      warnings.push(`${note}: its loop ${level < 0 ? 'falls' : 'rises'} by ${Math.abs(level).toFixed(1)} dB, so it jumps at each repeat`);
    }
    if (Math.abs(Math.log(brightness)) > Math.log(1 + LOOP_BRIGHTNESS_CHANGE)) {
      warnings.push(`${note}: its loop's end is ${Math.round(Math.abs(brightness - 1) * 100)}% ${brightness > 1 ? 'brighter' : 'duller'} than its start`);
    }
    samples = crossfadeLoop(samples, chosen.start, chosen.end, fade, {
      same, level: candidate.levelFade ? Math.round(RATE * 0.05) : null,
    });
    loop = [chosen.start, chosen.end];
  };
  if (candidate.roll) {
    // A held note rolls: its strike, then the strike repeated, which
    // repeats exactly once it has risen (see rollNote).
    const rolled = rollNote(samples, RATE, candidate.roll, seededRandom(recording.note), LOOP_FADE);
    samples = rolled.samples;
    join({ start: rolled.start, end: rolled.end }, Math.round(LOOP_FADE * RATE), true);
  } else if (candidate.sustained && plan?.period && !candidate.loopEarly) {
    // A SoundFont's note that repeats its loops exactly loops a whole
    // number of them, once it has settled.
    const chosen = plannedLoop(samples, plan, bounds.start);
    join(chosen, Math.min(Math.round(LOOP_FADE * RATE), chosen.start), true);
  } else if (candidate.sustained) {
    const steady = steadyPart(samples, RATE);
    // A note evened out loops well after its attack, where its tone has
    // steadied too.
    if (candidate.evenOut) {
      steady.from = Math.max(steady.from, Math.round((candidate.evenOut.from + EVENED_LOOP_DELAY) * RATE));
      steady.to = Math.min(samples.length - 2, steady.from + Math.round(RATE * 2));
    }
    // A SoundFont's note loops only once its layers' loops have begun and
    // it has settled (see soundFontLoopPlan), unless it is to loop early,
    // from its own sound, before a recording whose tone dulls for
    // seconds has dulled (`loopEarly`).
    if (plan && !candidate.loopEarly) {
      steady.from = Math.max(steady.from, Math.round(plan.from * RATE) - bounds.start);
      steady.to = Math.min(samples.length - 2, Math.max(steady.to, steady.from + Math.round(RATE * 2)));
    }
    // An LFO's wobble carries on through the loop when the loop is a
    // whole number of its cycles, starting once it has begun.
    const lfo = loopLfo(recording.layers.map((layer) => layer.shaping).filter(Boolean), LFO_WITHIN);
    if (lfo) {
      const cycle = RATE / lfo.frequency;
      steady.from = Math.max(steady.from, Math.ceil(lfo.delay * RATE));
      steady.to = Math.max(steady.to, Math.min(samples.length - 2, Math.ceil(steady.from + cycle) + 2));
      if (steady.to - steady.from >= cycle) {
        period = cycle;
      } else {
        warnings.push(`${noteFileName(recording.note)}: its LFO's cycle, ${(1 / lfo.frequency).toFixed(2)} s, is longer than its steady part`);
      }
    }
    const fade = Math.min(Math.round(LOOP_FADE * RATE), steady.from, Math.floor((steady.to - steady.from) / 3));
    let chosen;
    try {
      chosen = chooseLoop(samples, RATE, { ...steady, period });
    } catch {
      chosen = chooseLoop(samples, RATE, { ...steady, period, minimum: 0.2 });
      warnings.push(`${noteFileName(recording.note)}: the steady part is short, so its loop is ${((chosen.end - chosen.start) / RATE).toFixed(2)} s`);
    }
    // A note evened out may crossfade for longer, up to half its loop, so
    // that a tone that still changes is blended across the seam gradually.
    join(chosen, candidate.evenOut?.fade
      ? Math.min(Math.round(candidate.evenOut.fade * RATE), chosen.start, Math.floor((chosen.end - chosen.start) / 2))
      : fade);
  } else {
    // A fading note lasts until it has faded, 50 dB below its peak (see
    // soundBounds). A SoundFont's note that settles at its sustain level
    // instead is looped from when it has settled, as a synth holds it.
    // Another that never fades is cut at the longest a note may be, which
    // is reported.
    const longest = Math.round(LONGEST * RATE);
    const shortened = samples.length >= longest;
    if (shortened && plan && plan.from + plan.length < LONGEST) {
      const from = Math.round(plan.from * RATE) - bounds.start;
      const chosen = plan.period
        ? plannedLoop(samples, plan, bounds.start)
        : chooseLoop(samples, RATE, { from, to: from + Math.round(SETTLED_LOOP * RATE) });
      join(chosen, Math.min(Math.round(LOOP_FADE * RATE), chosen.start), Boolean(plan.period));
      warnings.push(`${noteFileName(recording.note)}: it settles rather than fading, so it loops from ${(chosen.start / RATE).toFixed(1)} s`);
    } else {
      if (shortened) {
        warnings.push(`${noteFileName(recording.note)}: it does not fade, so it is cut at ${LONGEST} s`);
      }
      samples = cut(samples, 0, Math.min(samples.length, longest), {
        fadeOut: Math.round(RATE * (shortened ? 0.5 : 0.01)),
      });
    }
  }
  // The pitch is measured where the note is steady.
  const expected = recording.note - recording.tune / 100;
  const at = loop ? loop[0] : Math.round(RATE * 0.15);
  // A library may name a recording wrongly, such as an octave off, and
  // the wrong note is left out, unless the candidate's check says
  // otherwise (see pitchVerdict).
  const check = candidate.pitchCheck ?? null;
  const measured = check?.mode === 'skip' || expected > HIGHEST_MEASURED
    ? expected
    : estimatePitch(samples.subarray(at, at + RATE), RATE);
  const verdict = pitchVerdict(measured, expected, { tolerance: PITCH_TOLERANCE, wrong: WRONG_NOTE, check });
  if (verdict.drop) {
    return { dropped: true, warnings: [`${noteFileName(recording.note)}: ${verdict.warning}`] };
  }
  if (verdict.warning) {
    warnings.push(`${noteFileName(recording.note)}: ${verdict.warning}`);
  }
  // Its tuning is the pitch it is measured at over its steady part, its
  // loop or, played once, from 0.15 s to 1.5 s, rather than its source's,
  // which may leave it some cents out of tune with other instruments. A
  // recording whose pitch cannot be measured steadily keeps its source's,
  // as does one whose check is skipped, one above C7, and every one of a
  // candidate that keeps its source's tuning (`sourceTuning`).
  let tune = recording.tune;
  if (!candidate.sourceTuning && check?.mode !== 'skip' && expected <= HIGHEST_MEASURED) {
    const measuredTuning = measureTuning(samples, RATE, {
      from: at,
      to: loop ? loop[1] : Math.min(samples.length, Math.round(RATE * 1.5)),
      note: recording.note,
      expected,
      near: PITCH_TOLERANCE,
      steady: TUNING_STEADY,
    });
    if (measuredTuning.tune === null) {
      warnings.push(`${noteFileName(recording.note)}: ${measuredTuning.reason}, so it keeps its source's tuning`);
    } else {
      tune = measuredTuning.tune;
    }
  }
  // Every note is measured over its first second, as a song's notes are
  // mostly short: a held note that swells slowly would otherwise sound
  // quieter in a song than one that starts at once. Its peak is measured
  // too, for the candidate's balance (see recordingGains).
  const level = await loudness(samples.subarray(0, Math.round(RATE * LOUDNESS_SPAN)));
  const measures = { level, peak: peak(samples) };
  // A SoundFont's note fades on release as its zones say, the longest of
  // its layers', unless the candidate sets its own (`releaseTime`).
  // A roll stops on release, its last strikes ringing over the roll's own
  // release.
  const releases = recording.layers.map((layer) => layer.release).filter((r) => r !== undefined);
  const release = candidate.roll ? candidate.roll.release : candidate.releaseTime ?? (releases.length > 0 ? Math.max(...releases) : null);
  return { samples, measures, description: { note: recording.note, tune, loop, release }, warnings };
}

// The hits of each drum sound: each a list of layers.
async function drumHits(candidate) {
  const hits = {};
  for (const [sound, spec] of Object.entries(candidate.keys)) {
    const setting = typeof spec === 'number' ? { key: spec } : spec;
    const list = [];
    if (setting.excerpt) {
      // Stretches of long recordings from another source, a hit from each
      // file, such as a brush stirred on a snare (see `excerpt` in
      // tools/sound-candidates.js).
      const { source, files, from, length, steadiest } = setting.excerpt;
      for (const file of files) {
        // The steadiest stretch is looked for in the whole recording.
        list.push([{
          type: 'file',
          url: rawUrl(SOURCE_LIST[source], file),
          from: steadiest ? 0 : Math.round(from * RATE),
          to: steadiest ? null : Math.round((from + length) * RATE),
          gain: 0,
        }]);
      }
      hits[sound] = { layers: list, tune: 0, excerpt: setting.excerpt };
      continue;
    }
    if (setting.files) {
      // Whole recordings from another source, a hit from each file, such
      // as VCSL's congas in a set of MuseScore General's sounds, cut to
      // `length` seconds if it says, and pitched by `shift` semitones.
      for (const file of setting.files) {
        list.push([{ type: 'file', url: rawUrl(SOURCE_LIST[setting.source], file), from: 0, to: null, gain: 0, shift: setting.shift ?? 0 }]);
      }
      hits[sound] = { layers: list.slice(0, HITS), tune: 0, length: setting.length, fadeOut: setting.fadeOut };
      continue;
    }
    if (candidate.type === 'sf2') {
      // A sound may join several keys into one recording, each starting
      // `at` seconds in, as the scratch is a push and then a pull.
      const font = await loadSf2(candidate.sourceName);
      const layers = [];
      for (const part of setting.join ?? [setting]) {
        // A sound may come from another of the font's kits, as a set's
        // cymbal roll from its marching cymbals.
        const zones = sf2Zones(font.mapping, setting.bank ?? candidate.bank, setting.program ?? candidate.program, part.key, SOUNDFONT_VELOCITY);
        if (zones.length === 0) {
          throw new Error(`${candidate.id}: nothing plays ${sound} at key ${part.key}.`);
        }
        // Each layer at the key's pitch, as a synth plays it: its distance
        // from the sample's root, by the zone's scale tuning, and its tune.
        // Some kits play one sample on several keys, as the electronic
        // kit's toms are one tom.
        layers.push(...sf2Layers(font, zones, candidate.attenuationScale).map((layer, i) => ({
          ...layer,
          at: part.at ?? 0,
          // A sound may be pitched by `shift` semitones, as a middle
          // conga from a high one.
          shift: ((part.key - zones[i].note) * zones[i].scaleTuning + zones[i].tune) / 100 + (setting.shift ?? 0),
        })));
      }
      list.push(layers);
    } else if (setting.join) {
      throw new Error(`${candidate.id}: only a SoundFont kit can join sounds.`);
    } else {
      const sourceName = setting.source ?? candidate.sourceName;
      const files = setting.sfz ?? [candidate.sfz];
      for (const sfzPath of Array.isArray(files) ? files : [files]) {
        const sfz = await loadSfz(sourceName, sfzPath);
        const length = Math.min(HITS, sequenceLength(regionsFor(sfz.parsed, setting.key, VELOCITY)));
        const seen = new Set();
        for (let sequence = 1; sequence <= length; sequence += 1) {
          for (const random of [0, 0.34, 0.67]) {
            const layers = sfzLayers(sfz, regionsFor(sfz.parsed, setting.key, VELOCITY, { sequence, random }), candidate.exclude);
            const key = layers.map((layer) => layer.url).join(' ');
            if (layers.length > 0 && !seen.has(key)) {
              seen.add(key);
              list.push(layers);
            }
          }
        }
      }
    }
    if (list.length === 0) {
      throw new Error(`${candidate.id}: nothing plays ${sound} at key ${setting.key}.`);
    }
    hits[sound] = { layers: list.slice(0, HITS), tune: setting.tune ?? 0, length: setting.length, fadeOut: setting.fadeOut };
  }
  return hits;
}

async function prepareDrums(candidate, folder) {
  const recordings = [];
  const warnings = [];
  // The NES noise drums are rendered whole, a hit each.
  const hits = candidate.type === 'noise' ? {} : await drumHits(candidate);
  const prepared = {};
  for (const [sound, setting] of Object.entries(candidate.noise ?? {})) {
    prepared[sound] = [renderNoise(setting, RATE)];
  }
  for (const [sound, { layers, excerpt }] of Object.entries(hits)) {
    prepared[sound] = [];
    let firstLevel = null;
    for (const hit of layers) {
      if (excerpt) {
        // A stretch of a longer sound, its steadiest from `from` on if it
        // says, held at one level and one tone if it says, and faded in
        // and out over its length.
        const length = Math.round(excerpt.length * RATE);
        const { samples } = await mixedRecording(hit, excerpt.steadiest ? EXCERPT_LONGEST : excerpt.from + excerpt.length);
        const start = excerpt.steadiest ? steadiestStretch(samples, RATE, { length: excerpt.length, from: excerpt.from }) : 0;
        let stretch = samples.slice(start, start + length);
        if (excerpt.even) {
          stretch = evenLevel(stretch, RATE);
        }
        if (excerpt.tone) {
          stretch = evenLevel(evenTone(stretch, RATE, { from: excerpt.length / 2, split: excerpt.tone, most: 12, raise: 'upper' }), RATE);
        }
        stretch = fadeEnds(stretch, excerpt.fadeIn, excerpt.fadeOut);
        const level = await shortLoudness(stretch);
        if (prepared[sound].length === 0) {
          firstLevel = level;
        }
        // Held level, each take is as loud as the first, so that one swirl
        // sounds as the next.
        if (excerpt.even && prepared[sound].length > 0) {
          stretch = stretch.map((value) => value * dbToGain(firstLevel - level));
        }
        prepared[sound].push(stretch);
        continue;
      }
      const { samples: mixed } = await mixedRecording(hit, LONGEST, candidate.type === 'sf2' ? LONGEST : 0);
      const bounds = soundBounds(mixed, { floor: -60, lead: Math.round(RATE * 0.001) });
      // A sound that gives its length, as a long roll or a gong, is cut
      // there and faded over its last `fadeOut` seconds.
      const { length: given, fadeOut } = hits[sound];
      const longest = Math.round((given ?? LONGEST) * RATE);
      if (bounds.end - bounds.start > longest && given === undefined) {
        warnings.push(`${sound}: it does not fade, so it is cut at ${LONGEST} s`);
      }
      const end = Math.min(bounds.end, bounds.start + longest);
      prepared[sound].push(cut(mixed, bounds.start, end, {
        fadeOut: Math.round(RATE * (bounds.end - bounds.start > longest ? (given !== undefined ? fadeOut ?? 0.5 : 0.5) : 0.01)),
      }));
    }
  }
  // One gain for all of a sound's hits, so they keep their differences,
  // by the kit's balance between its sounds (see drumGains).
  const peaks = Object.fromEntries(Object.entries(prepared).map(([sound, list]) => [sound, Math.max(...list.map((samples) => peak(samples)))]));
  const shares = Object.fromEntries(Object.entries(candidate.keys ?? {}).filter(([, spec]) => spec?.peak !== undefined).map(([sound, spec]) => [sound, spec.peak]));
  const { gains, limited } = drumGains(peaks, candidate.balance ?? 'match', { levels: DRUM_LEVELS, peakLimit: PEAK_LIMIT, lead: candidate.lead ?? 'kick', shares });
  // A sound may be set `level` dB from its place in the balance, by ear.
  for (const [sound, spec] of Object.entries(candidate.keys ?? {})) {
    if (spec?.level !== undefined) {
      gains[sound] *= dbToGain(spec.level);
    }
  }
  // The whole kit to KIT_LOUDNESS, no louder than its peaks allow, measured
  // without the sounds that set their own loudness.
  const own = (sound) => hits[sound]?.excerpt?.loudness !== undefined;
  const firsts = Object.entries(prepared).filter(([sound]) => !own(sound)).map(([sound, list]) => list[0].map((value) => value * gains[sound]));
  const joined = new Float32Array(firsts.reduce((sum, samples) => sum + samples.length, 0));
  firsts.reduce((at, samples) => (joined.set(samples, at), at + samples.length), 0);
  // The count-in's click is as loud as the beep it replaces, measured as
  // one hit in a second of silence, as the beep was (see `loudness` in
  // tools/sound-candidates.js).
  const level = candidate.loudness !== undefined ? await loudness(padded(joined, RATE)) : await loudness(joined);
  const target = candidate.loudness ?? KIT_LOUDNESS;
  // A kit within a twentieth of a dB of it, as the built kit is, is left
  // as it is.
  let kitGain = Math.min(dbToGain(target - level), PEAK_LIMIT / peak(joined));
  if (candidate.loudness === undefined) {
    if (Math.abs(gainToDb(kitGain)) < 0.05) {
      kitGain = 1;
    } else {
      warnings.push(`the kit is ${gainToDb(kitGain) > 0 ? 'raised' : 'lowered'} ${Math.abs(gainToDb(kitGain)).toFixed(1)} dB to the built kit's loudness`);
    }
  }
  for (const sound of Object.keys(gains)) {
    gains[sound] *= kitGain;
  }
  // A stretch of another source's recording is set to its loudness, over
  // its first hit, as it has no balance with the kit's own sounds.
  for (const sound of Object.keys(prepared).filter(own)) {
    const first = prepared[sound][0];
    const peaks = Math.max(...prepared[sound].map((samples) => peak(samples)));
    gains[sound] = Math.min(dbToGain(hits[sound].excerpt.loudness - await shortLoudness(first)), PEAK_LIMIT / peaks);
  }
  // Less than a twentieth of a dB is rounding, not a peak held down.
  for (const { sound, by } of limited.filter((entry) => entry.by >= 0.05)) {
    warnings.push(`${sound}: its peak holds it ${by.toFixed(1)} dB below the kit's balance`);
  }
  for (const [sound, list] of Object.entries(prepared)) {
    for (const [i, samples] of list.entries()) {
      const file = `${sound}-${i + 1}.${EXTENSION}`;
      await encode(samples.map((value) => value * gains[sound]), path.join(folder, file));
      recordings.push({ sound, file, tune: hits[sound]?.tune ?? 0 });
    }
  }
  return { recordings, warnings };
}

// Runs `work` over the items, a few at a time, in order.
async function inTurn(items, work, width = 4) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: width }, async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      results[i] = await work(items[i]);
    }
  }));
  return results;
}

async function folderSize(folder) {
  let total = 0;
  for (const name of await fs.readdir(folder)) {
    total += (await fs.stat(path.join(folder, name))).size;
  }
  return total;
}

// Gives each recording a name carrying a hash of its content, and
// changes the description to match.
async function hashFiles(folder, description) {
  const renamed = new Map();
  const rename = async (file) => {
    if (!renamed.has(file)) {
      const bytes = await fs.readFile(path.join(folder, file));
      const name = hashedName(file, createHash('sha256').update(bytes).digest('hex'));
      await fs.rename(path.join(folder, file), path.join(folder, name));
      renamed.set(file, name);
    }
    return renamed.get(file);
  };
  for (const recording of description.recordings ?? []) {
    recording.file = await rename(recording.file);
  }
  for (const hits of Object.values(description.sounds ?? {})) {
    for (const hit of hits) {
      hit.file = await rename(hit.file);
    }
  }
}

// A kit's sound settings that are objects, rather than a key alone.
function kitSpecs(candidate) {
  return Object.values(candidate.keys ?? {}).filter((spec) => typeof spec === 'object');
}

// Samples faded in over `fadeIn` seconds and out over `fadeOut`, each a
// half cosine.
function fadeEnds(samples, fadeIn, fadeOut) {
  const out = Float32Array.from(samples);
  const rise = Math.round(fadeIn * RATE);
  const fall = Math.round(fadeOut * RATE);
  for (let i = 0; i < rise && i < out.length; i += 1) {
    out[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / rise);
  }
  for (let i = 0; i < fall && i < out.length; i += 1) {
    out[out.length - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fall);
  }
  return out;
}

// What was done to a candidate's recordings, for its credit.
function changesMade(candidate) {
  if (candidate.type === 'synth') {
    return 'made in code from its recipe, played live with oscillators, its level matched';
  }
  if (candidate.type === 'noise') {
    return 'made in code: the NES noise channel, rendered, each sound at its level in the built kit';
  }
  const changes = ['trimmed', 'mixed to mono'];
  if (candidate.type === 'sf2') {
    changes.push('played as a synth plays it, with its envelopes, filter, vibrato and tremolo');
  }
  if (candidate.layers) {
    changes.push('layers pitched to one note and mixed');
  }
  if (candidate.leadDelay !== undefined) {
    changes.push(`a layer's leading silence played as a fixed ${Math.round(candidate.leadDelay * 1000)} ms delay`);
  }
  if (candidate.step === 1) {
    changes.push('one recording per key');
  }
  if (candidate.filterSustain) {
    changes.push(Object.entries(candidate.filterSustain).map(([name, share]) => (share >= 1
      ? `${name} layers' filter held open` : `${name} layers' filter closing only ${Math.round((1 - share) * 100)}% of the way`)).join(', '));
  }
  if (candidate.holdLayers) {
    changes.push(`${candidate.holdLayers.join(', ')} layers held rather than fading`);
  }
  if (candidate.layerLevels) {
    changes.push(Object.entries(candidate.layerLevels).map(([name, db]) => `${name} layers ${Math.abs(db)} dB ${db > 0 ? 'louder' : 'quieter'}`).join(', '));
  }
  if (candidate.releaseTime !== undefined) {
    changes.push(`fading on release over ${candidate.releaseTime} s`);
  }
  if (candidate.join) {
    changes.push('notes joined into chords');
  }
  if (candidate.roll) {
    changes.push(`a held note rolls, its strike repeated from ${candidate.roll.from} s`);
  }
  if (candidate.louder) {
    changes.push(`${candidate.louder} dB louder than its measured loudness`);
  }
  if (candidate.evenBody) {
    changes.push(`each note's body, below 1.5 times its pitch, kept at its share from ${candidate.evenBody.from} s, raised where it sags`);
  }
  if (candidate.levelFade) {
    changes.push('each loop\'s crossfade kept at the level of what it blends');
  }
  if (candidate.evenTone) {
    changes.push(`each note's tone kept as it is at ${candidate.evenTone.from} s, its part above ${candidate.evenTone.split ?? 2000} Hz raised as it dulls`);
  }
  if (candidate.evenOut) {
    changes.push(`each note's fall evened out from ${candidate.evenOut.from} s, so it holds`);
  }
  if (candidate.kind === 'drums' && Object.values(candidate.keys ?? {}).some((spec) => spec.join)) {
    changes.push('sounds joined');
  }
  changes.push('loudness matched', 'held notes looped with a crossfade', 'encoded as AAC');
  return changes.join(', ');
}

// An instrument made in code: its recipe, with the gain that brings its
// typical note to the loudness the recordings have, measured as theirs
// are, over a note's first second, on notes every STEP semitones across
// its range rendered as the game plays them (see js/synth.js). No peak is
// let past the limit.
async function prepareSynth(candidate) {
  const warnings = [];
  const recipe = readRecipe(candidate.name, { ...candidate.recipe, release: candidate.release, gain: 1 });
  const measures = [];
  for (let note = candidate.range[0]; note <= candidate.range[1]; note += STEP) {
    const samples = renderNote(recipe, note, LOUDNESS_SPAN, RATE);
    measures.push({ level: await loudness(samples), peak: peak(samples) });
  }
  const { gains, limited } = recordingGains(measures, 'source', { loudness: LOUDNESS, peakLimit: PEAK_LIMIT });
  // A sound the ear hears as quieter than its measure, as a pure tone
  // is, may be raised by `louder` dB, no further than its peaks allow.
  const peakRoom = Math.min(...measures.map((m) => PEAK_LIMIT / m.peak));
  const gain = Math.min(Math.min(...gains) * dbToGain(candidate.louder ?? 0), peakRoom);
  if (limited.length > 0) {
    warnings.push(`its peaks hold it ${Math.max(...limited.map((l) => l.by)).toFixed(1)} dB below the loudness`);
  }
  // Each oscillator with only the settings it uses.
  const oscillators = recipe.oscillators.map(({ wave, width, detune, level, phase }) => ({
    wave,
    ...(wave === 'pulse' ? { width } : {}),
    ...(detune ? { detune } : {}),
    ...(level !== 1 ? { level } : {}),
    ...(phase ? { phase } : {}),
  }));
  const { attack, release, punch, filter } = recipe;
  return {
    recipe: {
      oscillators, attack, release,
      ...(punch ? { punch } : {}),
      ...(filter ? { filter } : {}),
      gain: Number(gain.toPrecision(4)),
    },
    warnings,
  };
}

async function prepare(candidate, folder = path.join(OUT, candidate.id)) {
  if (candidate.pitchCheck && !candidate.pitchCheck.reason) {
    throw new Error(`${candidate.id}: a pitch check that only warns or is skipped needs its reason.`);
  }
  if (candidate.sourceTuning !== undefined && !candidate.sourceTuning?.reason) {
    throw new Error(`${candidate.id}: keeping its source's tuning needs its reason.`);
  }
  const sourceName = candidate.sourceName;
  const licence = await checkLicence(sourceName);
  await fs.rm(folder, { recursive: true, force: true });
  await fs.mkdir(folder, { recursive: true });
  let description;
  let warnings = [];
  const settings = { ...candidate, source: { ...candidate.source, changes: changesMade(candidate) } };
  if (candidate.kind === 'drums' || candidate.kind === 'click') {
    const result = await prepareDrums(candidate, folder);
    warnings = result.warnings;
    description = describeInstrument(settings, result.recordings, RATE);
  } else if (candidate.type === 'synth') {
    const result = await prepareSynth(candidate);
    warnings = result.warnings;
    description = describeInstrument({ ...settings, synth: result.recipe }, [], RATE);
  } else {
    const available = await pitchedRecordings(candidate);
    if (available.length === 0) {
      throw new Error(`${candidate.id}: no recordings in its range.`);
    }
    const covered = [Math.min(...available.map((r) => r.low)), Math.max(...available.map((r) => r.high))];
    // A SoundFont keeps each of its zones' recordings, as it plays them;
    // a layered preset, made key by key, and the other sources keep one
    // every STEP semitones, or every `step` if the candidate says.
    const step = candidate.step ?? (candidate.type === 'sf2' && !candidate.layers ? 1 : STEP);
    const chosen = chooseRecordings(available, covered, step);
    const results = await inTurn(chosen, (recording) => preparePitched(candidate, recording).catch((error) => {
      throw new Error(`${candidate.id}, ${noteFileName(recording.note)}: ${error.message}`);
    }));
    warnings = results.flatMap((result) => result.warnings);
    const kept = chosen.filter((recording, i) => !results[i].dropped);
    if (kept.length < chosen.length) {
      covered[0] = Math.min(...kept.map((r) => r.low));
      covered[1] = Math.max(...kept.map((r) => r.high));
    }
    // Each recording's gain, by the candidate's balance between notes, and
    // then its file.
    const prepared = results.filter((result) => !result.dropped);
    const { gains, limited } = recordingGains(prepared.map((result) => result.measures), candidate.balance ?? 'match', {
      loudness: LOUDNESS, peakLimit: PEAK_LIMIT,
    });
    if (candidate.balance === 'source') {
      for (const { index, by } of limited) {
        warnings.push(`${noteFileName(prepared[index].description.note)}: its peak holds it ${by.toFixed(1)} dB below the instrument's balance`);
      }
    }
    // A SoundFont that keeps each zone's recording keeps the keys each
    // plays too, as its author set them, so the game plays the same
    // recording for a key as a synth would.
    const keysOf = (result) => {
      const recording = kept[prepared.indexOf(result)];
      return step === 1 && candidate.type === 'sf2' && !candidate.layers ? { keys: [recording.low, recording.high] } : {};
    };
    const descriptions = await inTurn(prepared, async (result) => {
      const gain = gains[prepared.indexOf(result)];
      const file = `${noteFileName(result.description.note)}.${EXTENSION}`;
      await encode(result.samples.map((value) => value * gain), path.join(folder, file));
      return { file, ...result.description, ...keysOf(result) };
    });
    // A SoundFont's instrument fades on release as its typical recording
    // does; each recording keeps its own.
    const releases = descriptions.map((d) => d.release).filter((r) => r !== null).sort((a, b) => a - b);
    const release = releases.length > 0 ? releases[Math.floor(releases.length / 2)] : settings.release;
    description = describeInstrument({ ...settings, range: covered, release }, descriptions, RATE);
  }
  // The tambourine of a kit may come from another source, credited too.
  const others = candidate.kind === 'drums'
    ? [...new Set(kitSpecs(candidate).map((spec) => spec.source ?? spec.excerpt?.source).filter(Boolean))]
    : [];
  const licenceTexts = [licence];
  if (others.length > 0) {
    description.otherSources = [];
    for (const other of others) {
      const { repo, branch, file, licenceFile, licenceMark, ...credit } = SOURCE_LIST[other];
      // Stretches of its recordings, as a stirred brush, say what was done
      // to them rather than to the kit's own.
      const excerpts = Object.values(candidate.keys ?? {}).filter((spec) => spec.excerpt?.source === other).map((spec) => spec.excerpt);
      const whole = kitSpecs(candidate).filter((spec) => spec.files && spec.source === other);
      const changes = whole.length > 0
        ? ['trimmed', 'mixed to mono', ...(whole.some((spec) => spec.length !== undefined) ? ['shortened with a fade'] : []),
          ...(whole.some((spec) => spec.shift) ? ['retuned'] : []), 'balanced with the set', 'its loudness set', 'encoded as AAC'].join(', ')
        : excerpts.length > 0
        ? ['a stretch of each recording taken', ...(excerpts.some((e) => e.steadiest) ? ['its steadiest'] : []),
          ...(excerpts.some((e) => e.even) ? ['held at one level'] : []), ...(excerpts.some((e) => e.tone) ? ['its tone kept'] : []),
          'faded in and out', 'its loudness set', 'encoded as AAC'].join(', ')
        : settings.source.changes;
      description.otherSources.push({ ...credit, changes });
      licenceTexts.push(await checkLicence(other));
    }
  }
  description.candidate = candidate.id;
  await hashFiles(folder, description);
  await fs.writeFile(path.join(folder, 'instrument.json'), `${JSON.stringify(description, null, 2)}\n`);
  await fs.writeFile(path.join(folder, 'LICENSE.txt'), licenceTexts.join('\n\n----\n\n'));
  const bytes = await folderSize(folder);
  return { candidate, description, bytes, warnings };
}

function report(id, result, started) {
  const { description } = result;
  const what = description.synth
    ? `a recipe of ${description.synth.oscillators.length} oscillators at gain ${description.synth.gain}`
    : `${description.recordings?.length ?? Object.values(description.sounds).reduce((sum, hits) => sum + hits.length, 0)} recordings`;
  const range = description.range ? ` ${noteFileName(description.range[0])}-${noteFileName(description.range[1])}` : '';
  console.log(`${id}: ${what}${range}, ${(result.bytes / 1024).toFixed(0)} KB, ${description.source.licence}, ${((Date.now() - started) / 1000).toFixed(0)} s`);
  const check = result.candidate.pitchCheck;
  if (check) {
    console.log(`  pitch check ${check.mode === 'skip' ? 'skipped' : 'only warns'}: ${check.reason}`);
  }
  for (const warning of result.warnings) {
    console.log(`  ${warning}`);
  }
}

// The chosen instruments, into sounds/, each in a folder by its name,
// with the attribution list. Folders of instruments no longer chosen are
// removed.
async function prepareChosen() {
  await fs.mkdir(SOUNDS, { recursive: true });
  for (const entry of await fs.readdir(SOUNDS, { withFileTypes: true })) {
    if (entry.isDirectory() && !(entry.name in CHOSEN)) {
      await fs.rm(path.join(SOUNDS, entry.name), { recursive: true });
    }
  }
  const descriptions = [];
  let total = 0;
  for (const [name, id] of Object.entries(CHOSEN)) {
    const candidate = CANDIDATES.find((c) => c.id === id);
    if (!candidate || candidate.name !== name) {
      throw new Error(`${name}: ${id} is not a candidate for it.`);
    }
    const started = Date.now();
    const result = await prepare(candidate, path.join(SOUNDS, name));
    report(name, result, started);
    descriptions.push(result.description);
    total += result.bytes;
  }
  await fs.writeFile(path.join(SOUNDS, 'ATTRIBUTION.md'), attributionList(descriptions));
  await fs.writeFile(path.join(ROOT, 'js', 'instrument-list.js'), instrumentList(descriptions));
  console.log(`sounds/: ${descriptions.length} instruments, ${(total / 1024 / 1024).toFixed(2)} MB in all`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--list')) {
    for (const candidate of CANDIDATES) {
      console.log(`${candidate.id}\t${candidate.title}`);
    }
    return;
  }
  if (args.includes('--chosen')) {
    await prepareChosen();
    return;
  }
  for (const id of args) {
    if (!CANDIDATES.some((candidate) => candidate.id === id)) {
      throw new Error(`No candidate ${id}. See --list.`);
    }
  }
  const chosen = args.length > 0 ? CANDIDATES.filter((candidate) => args.includes(candidate.id)) : CANDIDATES;
  await fs.mkdir(OUT, { recursive: true });
  for (const candidate of chosen) {
    const started = Date.now();
    const result = await prepare(candidate);
    report(candidate.id, result, started);
  }
  // The listening page reads the list of every candidate prepared so far.
  const index = [];
  for (const candidate of CANDIDATES) {
    const folder = path.join(OUT, candidate.id);
    try {
      const description = JSON.parse(await fs.readFile(path.join(folder, 'instrument.json'), 'utf8'));
      index.push({
        id: candidate.id,
        name: description.name,
        title: description.title,
        licence: description.source.licence,
        range: description.range ?? null,
        bytes: await folderSize(folder),
        // Whether the game uses it: true or false where its instrument has
        // a chosen source, and null where none is chosen yet.
        chosen: CHOSEN[candidate.instrument] ? CHOSEN[candidate.instrument] === candidate.id : null,
        // Whether its notes are held, looping while the key is down, or
        // fade; null for a kit.
        held: candidate.kind === 'drums' || candidate.kind === 'click' ? null : Boolean(candidate.sustained),
      });
    } catch {
      // Not prepared yet.
    }
  }
  await fs.writeFile(path.join(OUT, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

