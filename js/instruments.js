// Sampled instruments: reading an instrument's description and choosing
// which recording plays a note, and how fast. Pure, so it can be tested.
// See "Sounds" in section 9 of docs/design.md, and docs/sounds-plan.md for
// how the folders are prepared.
//
// A pitched instrument's description, instrument.json, gives each
// recording's file, the note it is, its tuning in cents (added when it is
// played) and its loop in seconds, or null for a recording played once.
// It also gives the instrument's range, whether a slide bends a sounding
// note or starts it afresh, and how long a released note takes to fade.
// A drum kit gives a list of hits for each of its sounds, each with its
// tuning, and may give its buttons, slides and cut-offs (see readKit in
// js/drums.js); one that gives none has the built kit's. An instrument made in code
// gives a recipe (`synth`, see js/synth.js) in place of recordings, and
// the game plays it with oscillators.

import { readKit } from './drums.js';
import { INSTRUMENTS } from './instrument-list.js';
import { readRecipe } from './synth.js';

const SLIDES = ['bend', 'afresh'];

// How far, in semitones, a bend may take a recording from its note before
// the voice changes to a nearer recording.
export const BEND_REACH = 3;

function fail(name, message) {
  throw new Error(`Instrument ${name}: ${message}`);
}

function isNote(value) {
  return Number.isInteger(value) && value >= 0 && value <= 127;
}

function readFile(name, value, where) {
  if (typeof value !== 'string' || value === '' || value.includes('..') || value.startsWith('/')) {
    fail(name, `${where} needs a file in its folder.`);
  }
  return value;
}

function readTune(name, value, where) {
  if (value === undefined) {
    return 0;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(name, `${where}'s tuning must be a number of cents.`);
  }
  return value;
}

function readLoop(name, value, where) {
  if (value === null || value === undefined) {
    return null;
  }
  if (!Array.isArray(value) || value.length !== 2 || !value.every((t) => typeof t === 'number' && Number.isFinite(t))
    || value[0] < 0 || value[1] <= value[0]) {
    fail(name, `${where}'s loop must be a start and a later end, in seconds.`);
  }
  return [value[0], value[1]];
}

// An instrument's description, checked, with its recordings in order of
// note. Throws with a message naming what is wrong.
export function readInstrument(json) {
  if (!json || typeof json !== 'object') {
    throw new Error('An instrument\'s description must be an object.');
  }
  const name = typeof json.name === 'string' && json.name !== '' ? json.name : fail('(no name)', 'it needs a name.');
  if (json.kind === 'click') {
    // The count-in's sound, sticks clicked together: not an instrument a
    // part plays, so it has no program, only its hits, taken in turn.
    const hits = json.sounds?.click;
    if (!Array.isArray(hits) || hits.length === 0) {
      fail(name, 'a click needs at least one hit.');
    }
    return {
      name,
      label: typeof json.label === 'string' ? json.label : name,
      description: typeof json.description === 'string' ? json.description : '',
      kind: 'click',
      source: json.source ?? null,
      sounds: { click: hits.map((hit, i) => ({ file: readFile(name, hit?.file, `click hit ${i + 1}`), tune: readTune(name, hit.tune, `click hit ${i + 1}`) })) },
    };
  }
  const common = {
    name,
    // The common name players see for a part that plays it.
    label: typeof json.label === 'string' && json.label !== '' ? json.label : fail(name, 'it needs a label, the name players see.'),
    description: typeof json.description === 'string' ? json.description : '',
    program: isNote(json.program) ? json.program : fail(name, 'its General MIDI program must be from 0 to 127.'),
    source: json.source ?? null,
  };
  if (json.kind === 'drums') {
    if (!json.sounds || typeof json.sounds !== 'object') {
      fail(name, 'a drum kit needs its sounds.');
    }
    // Its buttons, or the built kit's.
    let kit;
    try {
      kit = readKit(name, json);
    } catch (error) {
      throw new Error(`Instrument ${error.message}`);
    }
    const ids = new Set(Object.values(kit.buttons).map((drum) => drum.sound));
    const sounds = {};
    for (const [sound, hits] of Object.entries(json.sounds)) {
      if (!ids.has(sound)) {
        fail(name, `${sound} is not one of its buttons' sounds.`);
      }
      if (!Array.isArray(hits) || hits.length === 0) {
        fail(name, `${sound} needs at least one hit.`);
      }
      sounds[sound] = hits.map((hit, i) => ({
        file: readFile(name, hit?.file, `${sound} hit ${i + 1}`),
        tune: readTune(name, hit.tune, `${sound} hit ${i + 1}`),
      }));
    }
    return { ...common, kind: 'drums', sounds, kit };
  }
  if (!SLIDES.includes(json.slide)) {
    fail(name, 'its slide must be "bend" or "afresh".');
  }
  if (typeof json.release !== 'number' || !(json.release >= 0)) {
    fail(name, 'its release must be a number of seconds.');
  }
  if (!Array.isArray(json.range) || json.range.length !== 2 || !json.range.every(isNote) || json.range[0] > json.range[1]) {
    fail(name, 'its range must be a lowest and a highest note.');
  }
  if (json.synth !== undefined) {
    if (json.recordings !== undefined) {
      fail(name, 'it has a recipe or recordings, not both.');
    }
    return {
      ...common,
      kind: 'pitched',
      range: [json.range[0], json.range[1]],
      slide: json.slide,
      release: json.release,
      recordings: [],
      synth: readRecipe(name, json.synth),
    };
  }
  if (!Array.isArray(json.recordings) || json.recordings.length === 0) {
    fail(name, 'it needs at least one recording.');
  }
  const recordings = json.recordings.map((recording, i) => {
    const where = `recording ${i + 1}`;
    if (!isNote(recording?.note)) {
      fail(name, `${where} needs its note, from 0 to 127.`);
    }
    if (recording.release !== undefined && (typeof recording.release !== 'number' || !(recording.release >= 0))) {
      fail(name, `${where}'s release must be a number of seconds.`);
    }
    const keys = recording.keys;
    if (keys !== undefined && !(Array.isArray(keys) && keys.length === 2 && isNote(keys[0]) && isNote(keys[1]) && keys[0] <= keys[1])) {
      fail(name, `${where}'s keys must be its lowest and highest, from 0 to 127.`);
    }
    return {
      file: readFile(name, recording.file, where),
      note: recording.note,
      tune: readTune(name, recording.tune, where),
      loop: readLoop(name, recording.loop, where),
      // A recording may fade in its own time, as a SoundFont's zones do;
      // otherwise in the instrument's.
      release: recording.release ?? json.release,
      // The keys it plays, as a SoundFont's author set them, or, without
      // them, those it is nearest.
      keys: keys ?? null,
    };
  }).sort((a, b) => a.note - b.note);
  return {
    ...common,
    kind: 'pitched',
    range: [json.range[0], json.range[1]],
    slide: json.slide,
    release: json.release,
    recordings,
    synth: null,
  };
}

// The files an instrument needs.
export function instrumentFiles(instrument) {
  const files = instrument.kind === 'drums' || instrument.kind === 'click'
    ? Object.values(instrument.sounds).flat().map((hit) => hit.file)
    : instrument.recordings.map((recording) => recording.file);
  return [...new Set(files)];
}

// The rate a recording plays at to sound `midi`, with its tuning.
export function playbackRate(recording, midi) {
  return 2 ** ((midi - recording.note) / 12 + recording.tune / 1200);
}

// The recording that plays a note, and the rate it plays at: the one whose
// keys include it, or else the nearest. Of two as near, the lower is
// taken, as a recording sounds more natural raised a little than lowered.
export function chooseRecording(instrument, midi) {
  const set = instrument.recordings.find((recording) => recording.keys && midi >= recording.keys[0] && midi <= recording.keys[1]);
  if (set) {
    return { recording: set, rate: playbackRate(set, midi) };
  }
  let best = null;
  for (const recording of instrument.recordings) {
    const distance = Math.abs(recording.note - midi);
    if (!best || distance < best.distance) {
      best = { recording, distance };
    }
  }
  return { recording: best.recording, rate: playbackRate(best.recording, midi) };
}

// The recording a bend to `midi` plays: the one already sounding while the
// note is within BEND_REACH of it, and otherwise the one that plays it
// (see chooseRecording).
export function bendRecording(instrument, current, midi) {
  if (Math.abs(midi - current.note) <= BEND_REACH) {
    return { recording: current, rate: playbackRate(current, midi) };
  }
  return chooseRecording(instrument, midi);
}

// Where to start a recording taken over in the middle of a note, at
// `elapsed` seconds into it: the same place, or inside its loop, or null
// if a recording played once has already ended there.
export function takeOverOffset(recording, elapsed, duration) {
  if (recording.loop) {
    const [start, end] = recording.loop;
    return elapsed < end ? elapsed : start + ((elapsed - start) % (end - start));
  }
  return elapsed < duration ? elapsed : null;
}

// The hit a drum kit plays for a sound, the `round`th time it is struck,
// taking the kit's hits in turn, and the rate it plays at. Null if the kit
// does not have the sound.
export function chooseHit(kit, sound, round = 0) {
  const hits = kit.sounds[sound];
  if (!hits) {
    return null;
  }
  const hit = hits[round % hits.length];
  return { hit, rate: 2 ** (hit.tune / 1200) };
}

// --- Instrument names in songs ---

// The instrument a part plays when it names none, or names one the game
// does not have for its kind.
export const DEFAULT_INSTRUMENTS = { scale: 'piano', chords: 'strings', drums: 'pop-drums' };

// The instruments a kind of part can name: drum kits for a drums part,
// and the others for scale and chord parts.
export function instrumentsFor(kind) {
  return INSTRUMENTS.filter((instrument) => (instrument.kind === 'drums') === (kind === 'drums'));
}

// The common name players see for the instrument named `name`.
export function instrumentLabel(name) {
  return INSTRUMENTS.find((instrument) => instrument.name === name)?.label ?? name;
}

// The instrument a part of `kind` plays for the name it gives: that
// instrument, or the default for its kind with `unknown` set when the
// name is not one of them. A part that gives no name plays the default.
export function partInstrument(name, kind) {
  if (name === undefined || name === null) {
    return { name: DEFAULT_INSTRUMENTS[kind], unknown: false };
  }
  if (instrumentsFor(kind).some((instrument) => instrument.name === name)) {
    return { name, unknown: false };
  }
  return { name: DEFAULT_INSTRUMENTS[kind], unknown: true };
}

// An instrument's General MIDI program, or null for a name not in the
// list.
export function instrumentProgram(name) {
  return INSTRUMENTS.find((instrument) => instrument.name === name)?.program ?? null;
}

// Whether an instrument is a bass: General MIDI's programs 32 to 39.
export function isBass(name) {
  const program = instrumentProgram(name);
  return program !== null && program >= 32 && program <= 39;
}

// General MIDI's programs gathered by how they are played, for a program
// no instrument has: keyboards and plucked strings; organs, bowed strings,
// ensembles, choirs and pads; basses; brass; reeds, pipes and synth
// leads. The rest, such as sound effects, have no group.
const PROGRAM_GROUPS = [
  [[0, 15], [24, 31]],
  [[16, 23], [40, 55], [88, 95]],
  [[32, 39]],
  [[56, 63]],
  [[64, 87]],
];

function inGroup(group, program) {
  return group.some(([low, high]) => program >= low && program <= high);
}

// The instrument a General MIDI program plays as: the one with that
// program, or else the one with the nearest program in its group, or null
// when its group has none, so that the part plays its kind's default.
export function instrumentForProgram(program) {
  const pitched = INSTRUMENTS.filter((instrument) => instrument.kind === 'pitched');
  const exact = pitched.find((instrument) => instrument.program === program);
  if (exact) {
    return exact.name;
  }
  const group = PROGRAM_GROUPS.find((each) => inGroup(each, program));
  if (!group) {
    return null;
  }
  let best = null;
  for (const instrument of pitched.filter((each) => inGroup(group, each.program))) {
    if (!best || Math.abs(instrument.program - program) < Math.abs(best.program - program)) {
      best = instrument;
    }
  }
  return best?.name ?? null;
}

// The instruments a song plays, once each, in the order of its parts: a
// resolved song's parts each name one (see partInstrument).
export function songInstruments(song) {
  return [...new Set(song.parts.map((part) => part.sound))];
}
