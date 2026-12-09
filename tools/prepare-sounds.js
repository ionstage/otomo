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
import { CANDIDATES, CHOSEN, SOURCE_LIST, STEP, VELOCITY } from './sound-candidates.js';
import { readMapping, sf2Layout, sf2ListSize, sf2Zones } from './sf2.js';
import { defaultControllers, parseSfz, regionGain, regionPitch, regionsFor, sequenceLength, sfzIncludes } from './sfz.js';
import {
  attributionList, chooseLoop, chooseRecordings, crossfadeLoop, cut, dbToGain, describeInstrument, drumGains, estimatePitch,
  hashedName, instrumentList, mixLayers, noteFileName, noteFromName, peak, recordingGains, soundBounds, steadyPart, unrollLoop,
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
const DRUM_LEVELS = {
  kick: 1.4, snare: 0.9, 'tom-low': 1, 'tom-mid': 1, 'tom-high': 1,
  hihat: 0.45, 'open-hihat': 0.45, cymbal: 0.5, rim: 0.7, tambourine: 0.5,
};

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

const SECONDS_FETCHED_FOR_HELD_NOTES = 6;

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
    const url = source.licenceFile.startsWith('https:') ? source.licenceFile : rawUrl(source, source.licenceFile);
    // Fetched afresh, not from the cache, so a changed licence is seen.
    const text = (await download(url)).toString('utf8');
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
// part ends early, which ffmpeg reports and is not an error here.
async function decodeFile(file, { from = 0, to = null } = {}) {
  const trim = to ? `atrim=start_sample=${from}:end_sample=${to}` : `atrim=start_sample=${from}`;
  const { stdout } = await run('ffmpeg', [
    '-v', 'quiet', '-i', file, '-af', `${trim},aresample=${RATE}`, '-ac', '1', '-f', 'f32le', '-',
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

function sfzLayers(sfz, regions, exclude) {
  return regions
    .filter((region) => !exclude || !region.sample.includes(exclude))
    .map((region) => ({
      type: 'file',
      url: rawUrl(sfz.source, path.posix.normalize(path.posix.join(sfz.folder, region.sample))),
      from: Number(region.offset ?? 0),
      to: region.end !== undefined ? Number(region.end) : null,
      gain: regionGain(region, sfz.controllers),
    }))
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

// A SoundFont's zones as layers, each at its attenuation times `scale`.
// FluidSynth, as MuseScore plays SoundFonts, takes 0.4 of it, as the E-MU
// hardware the format came from did, against the specification.
function sf2Layers(font, zones, scale = 1) {
  return zones.map((zone) => ({
    type: 'sf2',
    font,
    start: zone.start,
    end: zone.end,
    rate: zone.sample.rate,
    loop: zone.loop,
    gain: -zone.attenuation * scale,
  }));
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
    const key = JSON.stringify(layers.map((layer) => [layer.url, layer.start, layer.from]));
    let recording = byLayers.get(key);
    if (!recording) {
      recording = { note: pitch.note, tune: pitch.tune, layers, notes: [] };
      byLayers.set(key, recording);
    }
    if (!part || (note >= (part.low ?? 0) && note <= (part.high ?? 127))) {
      recording.notes.push(note);
    }
  };
  if (candidate.type === 'sfz') {
    for (const part of candidate.parts) {
      const sfz = await loadSfz(candidate.sourceName, part.sfz);
      const shift = part.shift ?? 0;
      for (let note = lowest; note <= highest; note += 1) {
        // A library mapped an octave off is played at the key that sounds
        // the note.
        const regions = regionsFor(sfz.parsed, note - shift, VELOCITY);
        if (regions.length === 0) {
          continue;
        }
        const pitch = regionPitch(regions[0]);
        add(note, { note: pitch.note + shift, tune: pitch.tune }, sfzLayers(sfz, regions, candidate.exclude), part);
      }
    }
  } else if (candidate.type === 'sf2') {
    const font = await loadSf2(candidate.sourceName);
    for (let note = lowest; note <= highest; note += 1) {
      let zones = sf2Zones(font.mapping, candidate.bank, candidate.program, note, VELOCITY);
      if (zones.length === 0) {
        continue;
      }
      // A held note keeps only the first of a stereo pair, as the two
      // sides' loops differ and could not be looped as one.
      if (candidate.sustained) {
        zones = zones.slice(0, 1);
      }
      add(note, { note: zones[0].note, tune: zones[0].tune }, sf2Layers(font, zones, candidate.attenuationScale));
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

async function decodeLayer(layer, seconds, unrollTo = 0) {
  if (layer.type === 'file') {
    const { file } = await fetchBytes(layer.url, [0, bytesFor(seconds)]);
    return { samples: await decodeFile(file, { from: layer.from, to: layer.to }), period: null };
  }
  // A SoundFont's samples, fetched by range. A held note's loop is
  // written out before resampling, so the new loop can be a whole number
  // of the old.
  const frames = Math.min(layer.end - layer.start, unrollTo > 0 ? Infinity : Math.ceil(seconds * layer.rate));
  const from = layer.font.samples + layer.start * 2;
  const { bytes } = await fetchBytes(layer.font.url, [from, from + frames * 2 - 1]);
  let pcm = new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + frames * 2));
  let period = null;
  if (unrollTo > 0 && layer.loop) {
    pcm = unrollLoop(pcm, layer.loop[0], layer.loop[1], Math.ceil(unrollTo * layer.rate));
    period = ((layer.loop[1] - layer.loop[0]) * RATE) / layer.rate;
  }
  return { samples: await decodePcm16(pcm, layer.rate), period };
}

async function mixedRecording(layers, seconds, unrollTo = 0) {
  const decoded = await Promise.all(layers.map((layer) => decodeLayer(layer, seconds, unrollTo)));
  return {
    samples: mixLayers(decoded.map((d, i) => ({ samples: d.samples, gain: layers[i].gain }))),
    period: decoded[0].period,
  };
}

// A pitched recording made ready: trimmed, looped if held, at the
// loudness, checked for pitch and encoded. Returns its description and
// any warnings.
async function preparePitched(candidate, recording) {
  const warnings = [];
  const seconds = candidate.sustained ? SECONDS_FETCHED_FOR_HELD_NOTES : candidate.seconds + 0.5;
  const { samples: mixed, period } = await mixedRecording(recording.layers, seconds, candidate.sustained ? 4 : 0);
  // Some libraries have silent files for notes they do not play.
  if (peak(mixed) < SILENT) {
    return { dropped: true, warnings: [`${noteFileName(recording.note)}: silent, left out`] };
  }
  const bounds = soundBounds(mixed, { floor: -50, lead: Math.round(RATE * 0.002) });
  let samples = mixed.subarray(bounds.start, bounds.end);
  let loop = null;
  if (candidate.sustained) {
    const steady = steadyPart(samples, RATE);
    const fade = Math.min(Math.round(LOOP_FADE * RATE), steady.from, Math.floor((steady.to - steady.from) / 3));
    let chosen;
    try {
      chosen = chooseLoop(samples, RATE, { ...steady, period });
    } catch {
      chosen = chooseLoop(samples, RATE, { ...steady, period, minimum: 0.2 });
      warnings.push(`${noteFileName(recording.note)}: the steady part is short, so its loop is ${((chosen.end - chosen.start) / RATE).toFixed(2)} s`);
    }
    samples = crossfadeLoop(samples, chosen.start, chosen.end, fade);
    loop = [chosen.start, chosen.end];
  } else {
    const longest = Math.round(candidate.seconds * RATE);
    const shortened = samples.length > longest;
    samples = cut(samples, 0, Math.min(samples.length, longest), {
      fadeOut: Math.round(RATE * (shortened ? 0.5 : 0.01)),
    });
  }
  // The pitch is measured where the note is steady.
  const expected = recording.note - recording.tune / 100;
  const at = loop ? loop[0] : Math.round(RATE * 0.15);
  const measured = expected <= HIGHEST_MEASURED ? estimatePitch(samples.subarray(at, at + RATE), RATE) : expected;
  if (measured === null) {
    warnings.push(`${noteFileName(recording.note)}: its pitch could not be measured`);
  } else if (Math.abs(measured - expected) > WRONG_NOTE) {
    // A library may name a recording wrongly, such as an octave off.
    return { dropped: true, warnings: [`${noteFileName(recording.note)}: sounds at ${measured.toFixed(2)}, not ${expected.toFixed(2)}, left out`] };
  } else if (Math.abs(measured - expected) > PITCH_TOLERANCE) {
    warnings.push(`${noteFileName(recording.note)}: sounds at ${measured.toFixed(2)}, not ${expected.toFixed(2)}`);
  }
  // Every note is measured over its first second, as a song's notes are
  // mostly short: a held note that swells slowly would otherwise sound
  // quieter in a song than one that starts at once. Its peak is measured
  // too, for the candidate's balance (see recordingGains).
  const level = await loudness(samples.subarray(0, Math.round(RATE * LOUDNESS_SPAN)));
  const measures = { level, peak: peak(samples) };
  return { samples, measures, description: { note: recording.note, tune: recording.tune, loop }, warnings };
}

// The hits of each drum sound: each a list of layers.
async function drumHits(candidate) {
  const hits = {};
  for (const [sound, spec] of Object.entries(candidate.keys)) {
    const setting = typeof spec === 'number' ? { key: spec } : spec;
    const list = [];
    if (candidate.type === 'sf2') {
      const font = await loadSf2(candidate.sourceName);
      const zones = sf2Zones(font.mapping, candidate.bank, candidate.program, setting.key, VELOCITY);
      list.push(sf2Layers(font, zones, candidate.attenuationScale));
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
    hits[sound] = { layers: list.slice(0, HITS), tune: setting.tune ?? 0 };
  }
  return hits;
}

async function prepareDrums(candidate, folder) {
  const recordings = [];
  const warnings = [];
  const hits = await drumHits(candidate);
  const prepared = {};
  for (const [sound, { layers }] of Object.entries(hits)) {
    prepared[sound] = [];
    for (const hit of layers) {
      const { samples: mixed } = await mixedRecording(hit, candidate.seconds + 0.5);
      const bounds = soundBounds(mixed, { floor: -60, lead: Math.round(RATE * 0.001) });
      const longest = Math.round(candidate.seconds * RATE);
      const end = Math.min(bounds.end, bounds.start + longest);
      prepared[sound].push(cut(mixed, bounds.start, end, {
        fadeOut: Math.round(RATE * (bounds.end - bounds.start > longest ? 0.5 : 0.01)),
      }));
    }
  }
  // One gain for all of a sound's hits, so they keep their differences,
  // by the kit's balance between its sounds (see drumGains).
  const peaks = Object.fromEntries(Object.entries(prepared).map(([sound, list]) => [sound, Math.max(...list.map((samples) => peak(samples)))]));
  const { gains, limited } = drumGains(peaks, candidate.balance ?? 'match', { levels: DRUM_LEVELS, peakLimit: PEAK_LIMIT });
  for (const { sound, by } of limited) {
    warnings.push(`${sound}: its peak holds it ${by.toFixed(1)} dB below the kit's balance`);
  }
  for (const [sound, list] of Object.entries(prepared)) {
    for (const [i, samples] of list.entries()) {
      const file = `${sound}-${i + 1}.${EXTENSION}`;
      await encode(samples.map((value) => value * gains[sound]), path.join(folder, file));
      recordings.push({ sound, file, tune: hits[sound].tune });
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

async function prepare(candidate, folder = path.join(OUT, candidate.id)) {
  const sourceName = candidate.sourceName;
  const licence = await checkLicence(sourceName);
  await fs.rm(folder, { recursive: true, force: true });
  await fs.mkdir(folder, { recursive: true });
  let description;
  let warnings = [];
  const settings = { ...candidate, source: { ...candidate.source, changes: 'trimmed, mixed to mono, loudness matched, held notes looped with a crossfade, encoded as AAC' } };
  if (candidate.kind === 'drums') {
    const result = await prepareDrums(candidate, folder);
    warnings = result.warnings;
    description = describeInstrument(settings, result.recordings, RATE);
  } else {
    const available = await pitchedRecordings(candidate);
    if (available.length === 0) {
      throw new Error(`${candidate.id}: no recordings in its range.`);
    }
    const covered = [Math.min(...available.map((r) => r.low)), Math.max(...available.map((r) => r.high))];
    const chosen = chooseRecordings(available, covered, STEP);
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
    const descriptions = await inTurn(prepared, async (result) => {
      const gain = gains[prepared.indexOf(result)];
      const file = `${noteFileName(result.description.note)}.${EXTENSION}`;
      await encode(result.samples.map((value) => value * gain), path.join(folder, file));
      return { file, ...result.description };
    });
    description = describeInstrument({ ...settings, range: covered }, descriptions, RATE);
  }
  // The tambourine of a kit may come from another source, credited too.
  const others = candidate.kind === 'drums'
    ? [...new Set(Object.values(candidate.keys).map((spec) => spec.source).filter(Boolean))]
    : [];
  const licenceTexts = [licence];
  if (others.length > 0) {
    description.otherSources = [];
    for (const other of others) {
      const { repo, branch, file, licenceFile, licenceMark, ...credit } = SOURCE_LIST[other];
      description.otherSources.push({ ...credit, changes: settings.source.changes });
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
  const count = result.description.recordings?.length
    ?? Object.values(result.description.sounds).reduce((sum, hits) => sum + hits.length, 0);
  const range = result.description.range ? ` ${noteFileName(result.description.range[0])}-${noteFileName(result.description.range[1])}` : '';
  console.log(`${id}: ${count} recordings${range}, ${(result.bytes / 1024).toFixed(0)} KB, ${result.description.source.licence}, ${((Date.now() - started) / 1000).toFixed(0)} s`);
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

