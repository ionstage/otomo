// Reads a song written as text, in the project's notation, into song JSON.
// The notation is defined under "Composition tool" in section 9 of
// docs/design.md. Every mistake found is collected with its line and its
// position in the music, rather than stopping at the first, and no text
// makes the reader throw. Pure, so it can be tested.
//
//   title: Ode to Joy
//   tempo: 120
//   time: 4/4
//
//   part: flute, melody
//   | F#4 F#4 G4 A4 | A4 G4 F#4 E4 | D4 D4 E4 F#4 | F#4 [- E4] E4 - |

import { arrangeWithShifts, planNotesAt, ways } from './arrange.js';
import { MAX_CHORD_NOTES } from './chords.js';
import { drumGroup, drumKits, kitNamed } from './drums.js';
import { DEFAULT_INSTRUMENTS, instrumentsFor } from './instruments.js';
import { parseNoteName, scalePosition } from './pitch.js';
import { partLabels } from './part-labels.js';
import { SongError, resolveSong } from './song.js';

// Positions are counted in ticks, twelve to a beat, so that sixteenth
// notes (3 ticks) and triplets (4 ticks) are whole numbers.
const TICKS = 12;
const SIXTEENTH_TICKS = 3;
const TRIPLET_TICKS = 4;

// A beat cell splits a beat evenly into this many.
const SPLITS = [2, 3, 4];


// A kit's sounds by group, each by its two-letter name with its button.
// The same sound may be on a button in each group.
function kitCodes(kit) {
  const codes = { A: new Map(), B: new Map() };
  for (const button of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) {
    codes[drumGroup(button)].set(kit.buttons[button].code, button);
  }
  return codes;
}

// Do's letter for each major key, those with fewest sharps or flats first.
const KEYS = ['C', 'G', 'F', 'D', 'Bb', 'A', 'Eb', 'E', 'Ab', 'B', 'Db', 'F#'];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];

const SONG_SETTINGS = ['title', 'tempo', 'time'];
// `sound:` is how older files named a part's instrument, under a heading
// that gave the part a name (see readPart).
const PART_SETTINGS = ['sound', 'volume', 'pan', 'reverb'];
// Settings followed by a list of `position: value` lines.
const SONG_LISTS = ['tempo changes'];
const PART_LISTS = ['volume changes', 'positions'];

// Reads `text`. Returns { song, mistakes, notices }: the song JSON, or
// null if there are mistakes; each mistake as { line, at, message }, where
// `line` counts from 1 (null for the whole text) and `at` is the position
// in the music, such as "17.3.2", or null; and notices of what the reader
// chose, such as scale positions, as { part, message }.
//
// An instrument name the game does not have is a mistake, which the
// composition page shows. With `unknownInstruments`, as the game reads
// songs, it is kept as written instead, and the game plays the part with
// its kind's default and says so (see soundMessages in js/song.js).
export function readSong(text, { unknownInstruments = false } = {}) {
  const mistakes = [];
  const notices = [];
  const mistake = (line, at, message) => mistakes.push({ line, at, message });
  const { song, parts } = readLines(String(text ?? ''), mistake);

  const time = readTime(song, mistake);
  const bpb = time ?? 4;
  const head = readSongHeading(song, bpb, mistake);

  // An older file named its parts in their headings and their instruments
  // with "sound:", which it wrote for every part but a drums part on the
  // default kit. A song with any "sound:" line is read that way.
  const older = parts.some((part) => part.settings.has('sound'));
  const partData = parts.map((part) => readPart(part, bpb, mistake, unknownInstruments, older));
  if (parts.length === 0) {
    mistake(null, null, 'The song needs at least one part. Start one with a line such as "part: piano".');
  }
  // One part at most is the melody.
  for (const part of partData.filter((each) => each.melody).slice(1)) {
    mistake(part.line, null, 'Only one part can be the melody.');
  }
  // Written scale positions are checked in every part read without a
  // mistake, so that they are reported with the rest.
  for (const part of partData) {
    if (part.clean && part.kind === 'scale' && part.positionEntries) {
      placeWrittenPositions(part, bpb, mistake);
    }
  }
  if (mistakes.length > 0 || time === null) {
    return { song: null, mistakes, notices };
  }
  chooseScalePositions(partData, mistake, notices, bpb);
  if (mistakes.length > 0) {
    return { song: null, mistakes, notices };
  }

  const json = { format: 1, title: head.title };
  json.tempo = head.tempo;
  if (head.tempoChanges.length > 0) {
    json.tempoChanges = head.tempoChanges;
  }
  json.beatsPerBar = bpb;
  json.parts = partData.map(partJson);
  try {
    resolveSong(json);
  } catch (error) {
    if (!(error instanceof SongError)) {
      throw error;
    }
    mistake(null, null, error.message);
    return { song: null, mistakes, notices };
  }
  return { song: json, mistakes, notices };
}

// A mistake as one line of text, such as "Line 12, 17.3.2: …".
export function describeMistake({ line, at, message }) {
  const where = [line ? `Line ${line}` : '', at ? `at ${at}` : ''].filter(Boolean).join(', ');
  return where ? `${where}: ${message}` : message;
}

// --- Lines ---------------------------------------------------------------

function stripComment(line) {
  const index = line.indexOf('//');
  return (index < 0 ? line : line.slice(0, index)).trim();
}

// Sorts the lines into the song's heading and each part's heading, chord
// definitions and music.
function readLines(text, mistake) {
  const song = { settings: new Map(), lists: { 'tempo changes': [] } };
  const parts = [];
  let part = null;
  let list = null;
  const lines = text.split(/\r\n|\r|\n/);
  lines.forEach((raw, index) => {
    const line = index + 1;
    const content = stripComment(raw);
    if (content === '') {
      return;
    }
    const drums = /^([AB])\s*(\|.*)$/.exec(content);
    if (content.startsWith('|') || drums) {
      list = null;
      if (!part) {
        mistake(line, null, 'Music goes under a part. Start one above it with a line such as "part: piano".');
        return;
      }
      if (drums) {
        part.drums[drums[1]].push({ line, text: drums[2] });
      } else {
        part.music.push({ line, text: content });
      }
      return;
    }
    const entry = /^(\d[\d.t]*)\s*:\s*(.*)$/.exec(content);
    if (entry) {
      if (!list) {
        mistake(line, null, 'A line such as "17: 126" goes under "tempo changes:", "volume changes:" or "positions:".');
        return;
      }
      list.push({ line, position: entry[1], value: entry[2].trim() });
      return;
    }
    const setting = /^([A-Za-z][A-Za-z ]*?)\s*:\s*(.*)$/.exec(content);
    if (setting) {
      list = null;
      const [, written, value] = setting;
      const name = written.toLowerCase().replace(/\s+/g, ' ');
      if (name === 'part') {
        part = {
          line,
          name: value.trim(),
          settings: new Map(),
          lists: { 'volume changes': [], positions: [] },
          chords: [],
          music: [],
          drums: { A: [], B: [] },
        };
        parts.push(part);
      } else if (name === 'composer' && !part) {
        // An older file's composer, in the song's heading, is ignored: the
        // format has no composer for now.
      } else if (!SONG_SETTINGS.includes(name) && !SONG_LISTS.includes(name) && !PART_SETTINGS.includes(name) && !PART_LISTS.includes(name)) {
        mistake(line, null, `"${written}:" is not a setting. ${part ? `A part has ${listWords(['volume:', 'pan:', 'reverb:', 'volume changes:', 'positions:'])}.` : `The song has ${listWords(['title:', 'tempo:', 'time:', 'tempo changes:'])}.`}`);
      } else if (written !== name) {
        mistake(line, null, `Setting names are written in lowercase: "${name}:".`);
      } else if (!part && (PART_SETTINGS.includes(name) || PART_LISTS.includes(name))) {
        mistake(line, null, `"${name}:" belongs to a part. Write it under the part's "part:" line.`);
      } else if (part && (SONG_SETTINGS.includes(name) || SONG_LISTS.includes(name))) {
        mistake(line, null, `"${name}:" belongs to the song. Write it above the first part.`);
      } else {
        const owner = part ?? song;
        if (owner.settings.has(name) || (owner.lists[name]?.started)) {
          mistake(line, null, `"${name}:" is written twice.`);
          return;
        }
        if (name in owner.lists) {
          owner.lists[name].started = true;
          list = owner.lists[name];
          if (value.trim() !== '') {
            mistake(line, null, `Write each entry on its own line below "${name}:", such as "17: ${name === 'positions' ? 'D3' : name === 'tempo changes' ? '126' : '60'}".`);
          }
        } else {
          owner.settings.set(name, { line, value: value.trim() });
        }
      }
      return;
    }
    const chord = /^([^\s=]+)\s*=\s*(.*)$/.exec(content);
    if (chord) {
      list = null;
      if (!part) {
        mistake(line, null, 'A chord is defined in its part. Start one above it with a line such as "part: strings".');
        return;
      }
      part.chords.push({ line, name: chord[1], notes: chord[2].trim() });
      return;
    }
    mistake(line, null, 'This line cannot be read. A line is a setting such as "tempo: 120", music between | signs, A or B drum lines, or a chord such as "D = D3 F#3 A3".');
  });
  return { song, parts };
}

function listWords(words) {
  if (words.length === 1) {
    return words[0];
  }
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

// --- Numbers and positions -------------------------------------------------

function readNumber(text) {
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
}

// A level from `min` to `max` in the text, as the JSON's share, or null.
function readLevel(text, min = 0, max = 100) {
  const value = readNumber(text);
  return value === null || value < min || value > max ? null : round(value / 100);
}

function round(value, places = 4) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function beats(ticks) {
  return round(ticks / TICKS);
}

// A position in ticks as `bar.beat.sixteenth`, counted from 1, with the
// parts at the end left out when they are 1. A position on the triplet
// grid inside a beat is `bar.beat.tN`, where t2 and t3 are a third and two
// thirds of the way through the beat. Any other position is given by its
// beat.
export function positionName(ticks, bpb) {
  const barTicks = bpb * TICKS;
  const bar = Math.floor(ticks / barTicks) + 1;
  const beat = Math.floor((ticks % barTicks) / TICKS) + 1;
  const within = ticks % TICKS;
  if (within > 0 && within % SIXTEENTH_TICKS === 0) {
    return `${bar}.${beat}.${within / SIXTEENTH_TICKS + 1}`;
  }
  if (within > 0 && within % TRIPLET_TICKS === 0) {
    return `${bar}.${beat}.t${within / TRIPLET_TICKS + 1}`;
  }
  return beat > 1 ? `${bar}.${beat}` : `${bar}`;
}

// A written position, such as "17.3.2" or "17.3.t2", in ticks, or { error }.
export function readPosition(text, bpb) {
  const match = /^(\d+)(?:\.(\d+)(?:\.(t?)(\d+))?)?$/.exec(text);
  if (!match) {
    return { error: `"${text}" is not a position. Positions are bar.beat.sixteenth, such as 17, 17.3 or 17.3.2, or bar.beat.t and a third of the beat for a triplet, such as 17.3.t2.` };
  }
  const triplet = match[3] === 't';
  const [bar, beat, step] = [match[1], match[2] ?? '1', match[4] ?? '1'].map(Number);
  if (bar < 1) {
    return { error: `${text}: bars are counted from 1.` };
  }
  if (beat < 1 || beat > bpb) {
    return { error: `${text}: a bar of ${bpb}/4 has beats 1 to ${bpb}.` };
  }
  if (triplet && (step < 1 || step > 3)) {
    return { error: `${text}: a beat has triplet thirds t1 to t3.` };
  }
  if (!triplet && (step < 1 || step > 4)) {
    return { error: `${text}: a beat has sixteenths 1 to 4.` };
  }
  return { ticks: (bar - 1) * bpb * TICKS + (beat - 1) * TICKS + (step - 1) * (triplet ? TRIPLET_TICKS : SIXTEENTH_TICKS) };
}

// --- The song's heading ----------------------------------------------------

function readTime(song, mistake) {
  const setting = song.settings.get('time');
  if (!setting) {
    mistake(null, null, 'The song needs its time, such as "time: 4/4", above the first part.');
    return null;
  }
  const match = /^([234])\s*\/\s*4$/.exec(setting.value);
  if (!match) {
    mistake(setting.line, null, 'The time is 2/4, 3/4 or 4/4.');
    return null;
  }
  return Number(match[1]);
}

function readSongHeading(song, bpb, mistake) {
  const head = { tempoChanges: [] };
  const title = song.settings.get('title');
  if (!title || title.value === '') {
    mistake(title?.line ?? null, null, 'The song needs a title, such as "title: Ode to Joy", above the first part.');
  } else {
    head.title = title.value;
  }
  const tempo = song.settings.get('tempo');
  if (!tempo) {
    mistake(null, null, 'The song needs a tempo in beats a minute, such as "tempo: 120", above the first part.');
  } else {
    const value = readNumber(tempo.value);
    if (value === null || value <= 0) {
      mistake(tempo.line, null, 'The tempo is a number of beats a minute, such as 120.');
    } else {
      head.tempo = value;
    }
  }
  head.tempoChanges = readChanges(song.lists['tempo changes'], bpb, mistake, (entry) => {
    const value = readNumber(entry.value);
    return value === null || value <= 0 ? { error: 'A tempo is a number of beats a minute, such as 126.' } : { value };
  }, 'tempo').map(({ ticks, value }) => ({ at: beats(ticks), tempo: value }));
  if (head.tempoChanges.some((change) => change.at === 0)) {
    mistake(song.lists['tempo changes'].find((entry) => readPosition(entry.position, bpb).ticks === 0).line, null, 'A tempo change comes after the start. The tempo at the start is set by "tempo:".');
  }
  return head;
}

// The entries of a list of changes, read by `readValue`, in order of
// position, with two at one position reported.
function readChanges(entries, bpb, mistake, readValue, what) {
  const changes = [];
  for (const entry of entries) {
    const position = readPosition(entry.position, bpb);
    if (position.error) {
      mistake(entry.line, null, position.error);
      continue;
    }
    const read = readValue(entry);
    if (read.error) {
      mistake(entry.line, entry.position, read.error);
      continue;
    }
    if (changes.some((change) => change.ticks === position.ticks)) {
      mistake(entry.line, entry.position, `There are two ${what} changes at ${entry.position}.`);
      continue;
    }
    changes.push({ ticks: position.ticks, line: entry.line, position: entry.position, ...read });
  }
  return changes.sort((a, b) => a.ticks - b.ticks);
}

// --- Parts -------------------------------------------------------------------

function readPart(part, bpb, mistake, unknownInstruments, older) {
  const hasDrums = part.drums.A.length + part.drums.B.length > 0;
  const kind = hasDrums ? 'drums' : part.chords.length > 0 ? 'chords' : 'scale';
  const data = { kind, line: part.line, events: [], notes: [], positions: [], clean: true };
  const partMistake = (line, at, message) => {
    data.clean = false;
    mistake(line, at, message);
  };

  // The heading: the part's instrument, or its drum kit, and when not
  // given the default for its kind, which a drums part leaves unwritten,
  // then "melody" for the song's melody: "part: flute, melody". In an
  // older file, the heading is the part's name, which is ignored.
  const [written, ...marks] = older ? [''] : part.name.split(',').map((word) => word.trim());
  const sound = part.settings.get('sound') ?? (written === '' ? undefined : { line: part.line, value: written });
  for (const mark of marks) {
    if (mark === 'melody') {
      data.melody = true;
    } else if (mark.toLowerCase() === 'melody') {
      partMistake(part.line, null, 'Write "melody" in lowercase.');
    } else {
      partMistake(part.line, null, `"${mark}" is not something a part's heading says. After the instrument, it can say "melody".`);
    }
  }
  if (data.melody && kind !== 'scale') {
    partMistake(part.line, null, `A ${kind === 'drums' ? 'drums' : 'chord'} part cannot be the melody. Only a part of single notes can.`);
  }
  const names = instrumentsFor(kind).map((instrument) => instrument.name);
  if (!sound) {
    if (kind !== 'drums') {
      data.sound = DEFAULT_INSTRUMENTS[kind];
    }
  } else if (names.includes(sound.value)) {
    data.sound = sound.value;
  } else if (unknownInstruments) {
    data.sound = sound.value;
  } else if (names.includes(sound.value.toLowerCase())) {
    partMistake(sound.line, null, `Instrument names are written in lowercase: "${sound.value.toLowerCase()}".`);
  } else if (kind === 'drums') {
    partMistake(sound.line, null, `"${sound.value}" is not a drum kit. ${names.length === 1 ? 'The kit is' : 'The kits are'} ${listWords(names)}.`);
  } else {
    partMistake(sound.line, null, `"${sound.value}" is not an instrument. The instruments are ${listWords(names)}.`);
  }
  const mix = {};
  for (const [name, min] of [['volume', 0], ['pan', -100], ['reverb', 0]]) {
    const setting = part.settings.get(name);
    if (!setting) {
      continue;
    }
    const value = readLevel(setting.value, min);
    if (value === null) {
      partMistake(setting.line, null, name === 'pan'
        ? 'The pan is from -100 (left) to 100 (right), with 0 in the centre.'
        : `The ${name} is from 0 to 100.`);
    } else {
      mix[name] = value;
    }
  }
  if (Object.keys(mix).length > 0) {
    data.mix = mix;
  }
  data.volumes = readChanges(part.lists['volume changes'], bpb, partMistake, (entry) => {
    const value = readLevel(entry.value);
    return value === null ? { error: 'A volume is from 0 to 100.' } : { value };
  }, 'volume').map(({ ticks, value }) => ({ ticks, event: { at: beats(ticks), volume: value } }));

  // The music.
  if (kind === 'drums') {
    for (const line of part.music) {
      partMistake(line.line, null, 'This part has A and B lines, so it is a drums part: write all its music on A and B lines.');
    }
    for (const chord of part.chords) {
      partMistake(chord.line, null, 'A drums part has no chords.');
    }
    readDrums(part, data, bpb, partMistake);
  } else {
    const chords = kind === 'chords' ? readChordDefinitions(part, partMistake) : null;
    readMelody(part, data, bpb, chords, partMistake);
  }
  if (part.lists.positions.length > 0) {
    if (kind !== 'scale') {
      partMistake(part.lists.positions[0].line, null, `A ${kind === 'drums' ? 'drums' : 'chord'} part has no scale positions. Only a part of single notes has them.`);
    } else {
      data.positionEntries = part.lists.positions;
    }
  }
  if (part.music.length + part.drums.A.length + part.drums.B.length === 0) {
    partMistake(part.line, null, 'The part has no music.');
  } else if (data.clean && data.notes.length === 0) {
    partMistake(part.line, null, 'The part has no notes.');
  }
  return data;
}

// A chord part's chords by name, each { notes, line }.
function readChordDefinitions(part, mistake) {
  const chords = new Map();
  for (const { line, name, notes } of part.chords) {
    if (/[[\]|@]/.test(name) || name === '-' || name === '.') {
      mistake(line, null, `"${name}" cannot be a chord's name. A name is a word without spaces, [ ], |, @, and not - or .`);
      continue;
    }
    if (chords.has(name)) {
      mistake(line, null, `The chord ${name} is defined twice.`);
      continue;
    }
    const names = notes.split(/\s+/).filter(Boolean);
    if (names.length === 0) {
      mistake(line, null, `The chord ${name} needs its notes, such as "${name} = D3 F#3 A3".`);
      chords.set(name, null);
      continue;
    }
    let ok = true;
    const midis = new Set();
    for (const noteName of names) {
      const pitch = readNoteName(noteName);
      if (pitch.error) {
        mistake(line, null, pitch.error);
        ok = false;
      } else if (midis.has(pitch.midi)) {
        mistake(line, null, `The chord ${name} has the same pitch twice.`);
        ok = false;
      } else {
        midis.add(pitch.midi);
      }
    }
    if (ok && midis.size > MAX_CHORD_NOTES) {
      mistake(line, null, `The chord ${name} has ${midis.size} notes. A chord has at most ${MAX_CHORD_NOTES}.`);
      ok = false;
    }
    chords.set(name, ok ? { notes: names, line } : null);
  }
  return chords;
}

// A note name such as "F#4", as { midi }, or { error } in words that say
// what to write.
function readNoteName(text) {
  const pitch = parseNoteName(text);
  if (pitch) {
    if (pitch.midi < 0 || pitch.midi > 127) {
      return { error: `${text} is too ${pitch.midi < 0 ? 'low' : 'high'} to play.` };
    }
    return { midi: pitch.midi };
  }
  const upper = text.charAt(0).toUpperCase() + text.slice(1);
  if (upper !== text && parseNoteName(upper)) {
    return { error: `Note letters are uppercase, so that a flat b is never read as the note B: write ${upper}.` };
  }
  if (/^[A-Ga-g](#|b)?$/.test(text)) {
    return { error: `${text} needs its octave, such as ${upper}4.` };
  }
  return { error: `"${text}" is not a note name. Notes are written such as F#4 or Bb3.` };
}

// A cell's item, such as "D4@90", as { name, velocity }, with the velocity
// from 0 to 1, or { error }.
function readItem(text) {
  const at = text.indexOf('@');
  if (at < 0) {
    return { name: text };
  }
  const name = text.slice(0, at);
  if (name === '') {
    return { name, error: 'A velocity follows a note, such as D4@90.' };
  }
  if (name === '-') {
    return { name, error: 'A held note keeps the velocity written where it starts: write @ after the note, not after -.' };
  }
  if (name === '.') {
    return { name, error: 'A rest has no velocity.' };
  }
  const velocity = readLevel(text.slice(at + 1));
  if (velocity === null) {
    return { name, error: `The velocity after @ is from 0 to 100, such as ${name}@90.` };
  }
  return { name, velocity };
}

// The units of the bars in `lines`, in order, where every
// unit is { line, ticks, size, text }, and the number of bars. Reports
// bars with the wrong number of beats, and cells that cannot be read.
function readBars(lines, bpb, mistake) {
  const units = [];
  let bar = 0;
  for (const { line, text } of lines) {
    const body = text.trim();
    if (body === '|' || !body.startsWith('|')) {
      mistake(line, null, 'A line of music is whole bars between | signs, such as "| D4 E4 F#4 G4 |".');
      continue;
    }
    const closed = body.endsWith('|');
    if (!closed) {
      mistake(line, null, 'A line of music ends with |, after its last bar.');
    }
    const bars = body.slice(1, closed ? -1 : undefined).split('|');
    for (const barText of bars) {
      const start = bar * bpb * TICKS;
      const cells = readCells(barText);
      cells.problems.forEach(({ beat, message }) => mistake(line, positionName(start + beat * TICKS, bpb), message));
      if (cells.beats.length !== bpb) {
        mistake(line, positionName(start, bpb), `Bar ${bar + 1} has ${cells.beats.length} ${cells.beats.length === 1 ? 'beat' : 'beats'}, and a bar of ${bpb}/4 has ${bpb}.`);
      }
      cells.beats.forEach((items, beat) => {
        const size = TICKS / items.length;
        items.forEach((item, i) => {
          units.push({ line, ticks: start + beat * TICKS + i * size, size, text: item });
        });
      });
      bar++;
    }
  }
  return { units, bars: bar };
}

// A bar's beats, each a list of the items it is split into. An item that
// cannot be read is null, which holds nothing.
function readCells(text) {
  const tokens = text.replace(/\[/g, ' [ ').replace(/\]/g, ' ] ').split(/\s+/).filter(Boolean);
  const beats = [];
  const problems = [];
  let group = null;
  for (const token of tokens) {
    if (token === '[') {
      if (group) {
        problems.push({ beat: beats.length, message: 'A [ cannot be inside another. [ ] splits one beat.' });
        continue;
      }
      group = [];
    } else if (token === ']') {
      if (!group) {
        problems.push({ beat: Math.max(0, beats.length - 1), message: 'This ] has no [ before it.' });
        continue;
      }
      if (!SPLITS.includes(group.length)) {
        problems.push({ beat: beats.length, message: `[ ] splits a beat into 2, 3 or 4, and this one has ${group.length}.` });
        beats.push([null]);
      } else {
        beats.push(group);
      }
      group = null;
    } else if (group) {
      group.push(token);
    } else {
      beats.push([token]);
    }
  }
  if (group) {
    problems.push({ beat: beats.length, message: 'This [ is not closed with ].' });
    beats.push(SPLITS.includes(group.length) ? group : [null]);
  }
  return { beats, problems };
}

// A scale or chord part's notes, each { ticks, end, line, ...what plays }.
// `chords` is a chord part's chords by name, or null for a scale part.
function readMelody(part, data, bpb, chords, mistake) {
  const { units } = readBars(part.music, bpb, mistake);
  let held = null;
  for (const unit of units) {
    const at = positionName(unit.ticks, bpb);
    if (unit.text === null) {
      held = { broken: true };
      continue;
    }
    const item = readItem(unit.text);
    if (item.error) {
      mistake(unit.line, at, item.error);
    }
    if (item.name === '-') {
      if (!held) {
        mistake(unit.line, at, 'This - has no note before it to hold. A rest is written as .');
      } else if (!held.broken) {
        held.end = unit.ticks + unit.size;
      }
      continue;
    }
    if (item.name === '.') {
      held = null;
      continue;
    }
    held = { broken: true };
    let note = null;
    if (chords) {
      const chord = chords.get(item.name);
      if (chord === undefined) {
        mistake(unit.line, at, `${item.name} is not one of this part's chords. Define it above the music, such as "${item.name} = D3 F#3 A3".`);
      } else if (chord) {
        note = { notes: chord.notes };
      }
    } else {
      const pitch = readNoteName(item.name);
      if (pitch.error) {
        mistake(unit.line, at, pitch.error);
      } else {
        note = { midi: pitch.midi };
      }
    }
    if (note && !item.error) {
      held = { ...note, name: item.name, ticks: unit.ticks, end: unit.ticks + unit.size, line: unit.line, at, velocity: item.velocity };
      data.notes.push(held);
    }
  }
  // A note starts and ends on one grid: sixteenth notes or triplets.
  for (const note of data.notes) {
    const onGrid = (step) => note.ticks % step === 0 && note.end % step === 0;
    if (!onGrid(SIXTEENTH_TICKS) && !onGrid(TRIPLET_TICKS)) {
      const starts = note.ticks % SIXTEENTH_TICKS === 0 ? 'a sixteenth' : 'a triplet';
      const ends = starts === 'a triplet' ? 'a sixteenth' : 'a triplet';
      mistake(note.line, note.at, `${note.name} starts on ${starts} and is held to ${ends}. A note starts and ends on the same grid: hold it to a whole beat, or split the beats alike.`);
    }
  }
}

// A drums part's hits, from its A and B lines.
function readDrums(part, data, bpb, mistake) {
  // The names are the part's kit's, as its heading comes first.
  const kitName = data.sound ?? DEFAULT_INSTRUMENTS.drums;
  const codes = kitCodes(kitNamed(kitName));
  const read = {};
  for (const group of ['A', 'B']) {
    if (part.drums[group].length === 0) {
      continue;
    }
    const { units, bars } = readBars(part.drums[group], bpb, mistake);
    read[group] = { bars, lastLine: part.drums[group][part.drums[group].length - 1].line };
    for (const unit of units) {
      const at = positionName(unit.ticks, bpb);
      if (unit.text === null) {
        continue;
      }
      const item = readItem(unit.text);
      if (item.error) {
        mistake(unit.line, at, item.error);
        continue;
      }
      if (item.name === '.') {
        continue;
      }
      if (item.name === '-') {
        mistake(unit.line, at, 'A hit has no length, so - is not used in drums. A rest is written as .');
        continue;
      }
      const button = codes[group].get(item.name);
      if (button === undefined) {
        mistake(unit.line, at, drumMistake(item.name, group, codes, kitName));
        continue;
      }
      data.notes.push({ ticks: unit.ticks, group, button, velocity: item.velocity });
    }
  }
  if (read.A && read.B && read.A.bars !== read.B.bars) {
    const shorter = read.A.bars < read.B.bars ? 'A' : 'B';
    mistake(read[shorter].lastLine, null, `The A lines have ${read.A.bars} bars and the B lines ${read.B.bars}. They must cover the same bars.`);
  }
  data.notes.sort((a, b) => a.ticks - b.ticks || (a.group === 'A' ? -1 : 1));
}

// Why `name` is not a sound on line `group` of the kit `kitName`: in the
// other group, in lowercase, another kit's, or no drum sound at all.
function drumMistake(name, group, codes, kitName) {
  const other = group === 'A' ? 'B' : 'A';
  if (codes[other].has(name)) {
    return `${name} is in group ${other}: write it on the ${other} line.`;
  }
  const upper = name.toUpperCase();
  if (codes.A.has(upper) || codes.B.has(upper)) {
    return `Drum names are uppercase: ${upper}.`;
  }
  const others = drumKits().filter(([kit]) => kit !== kitName)
    .filter(([, kit]) => Object.values(kit.buttons).some((sound) => sound.code === name))
    .map(([kit]) => kit);
  if (others.length > 0) {
    return `${name} is not in ${kitName}: ${listWords(others)} ${others.length === 1 ? 'has' : 'have'} it.`;
  }
  return `${name} is not a drum sound. In ${kitName} line A has ${listWords([...codes.A.keys()])}, and line B ${listWords([...codes.B.keys()])}.`;
}

// --- Scale positions ---------------------------------------------------------

// Chooses the scale positions of the scale parts that list none, by the
// arrangement rules, with Do chosen once for all of them, and works out
// how each note is played.
function chooseScalePositions(parts, mistake, notices, bpb) {
  const chosen = parts.filter((part) => part.kind === 'scale' && !part.positionEntries);
  if (chosen.length === 0) {
    return;
  }
  const doLetter = chooseDo(chosen);
  // Notices name each part as players see it.
  const labels = partLabels(parts.map((part) => ({ buttons: part.kind, sound: part.sound, melody: part.melody })));
  for (const part of chosen) {
    const line = part.notes.map((note) => ({ pitch: note.midi, start: note.ticks / TICKS, end: note.end / TICKS }));
    let segments;
    try {
      segments = arrangeWithShifts(line, doLetter);
    } catch (error) {
      mistake(part.line, null, error.message);
      continue;
    }
    const positions = segments.map(({ from, arrangement }) => ({ note: from, ...arrangement.doEvent }));
    const ways = segments.flatMap(({ arrangement }) => arrangement.notes);
    setPositions(part, positions, ways);
    const names = segments.map(({ from, arrangement }) => {
      const ticks = from === 0 ? 0 : part.notes[from].ticks;
      return `${positionName(ticks, bpb)}: ${positionText(arrangement.doEvent)}`;
    });
    notices.push({ part: labels[parts.indexOf(part)].label, message: `Scale positions chosen: ${names.join(', ')}.` });
  }
}

// A scale position as the text writes it, such as "D from A3" or "D3".
export function positionText(doEvent) {
  return doEvent.button1 ? `${doEvent.do.replace(/-?\d+$/, '')} from ${doEvent.button1}` : doEvent.do;
}

// A written scale position, such as "D from A3" or "D3", as a `do` event,
// or { error }. Do is given in the octave that lies on buttons 1 to 8.
export function readScalePosition(text) {
  const from = /^([A-Ga-g](?:#|b)?)\s+from\s+(\S+)$/.exec(text);
  if (!from) {
    const pitch = readNoteName(text);
    if (pitch.error) {
      return { error: `${pitch.error} A scale position is written such as "D3", with Do on button 1, or "D from A3".` };
    }
    return { do: text };
  }
  const [, letter, button1] = from;
  const tonic = parseNoteName(`${letter}4`);
  if (!tonic) {
    return { error: `Note letters are uppercase: write ${letter.toUpperCase()}.` };
  }
  const first = readNoteName(button1);
  if (first.error) {
    return { error: first.error };
  }
  let doMidi = tonic.midi;
  while (doMidi < first.midi) {
    doMidi += 12;
  }
  while (doMidi - 12 >= first.midi) {
    doMidi -= 12;
  }
  const doName = `${letter}${4 + (doMidi - tonic.midi) / 12}`;
  if (!scalePosition(doName, button1)) {
    return { error: `${button1} is not in the major scale of ${letter}, so it cannot be on button 1.` };
  }
  return doMidi === first.midi ? { do: doName } : { do: doName, button1 };
}

// Checks a scale part's written positions against its notes, and works out
// how each note is played.
function placeWrittenPositions(part, bpb, mistake) {
  const entries = [];
  for (const entry of part.positionEntries) {
    const position = readPosition(entry.position, bpb);
    if (position.error) {
      mistake(entry.line, null, position.error);
      continue;
    }
    const doEvent = readScalePosition(entry.value);
    if (doEvent.error) {
      mistake(entry.line, entry.position, doEvent.error);
      continue;
    }
    if (entries.some((other) => other.ticks === position.ticks)) {
      mistake(entry.line, entry.position, `There are two scale positions at ${entry.position}.`);
      continue;
    }
    entries.push({ ...entry, ticks: position.ticks, doEvent });
  }
  if (entries.length < part.positionEntries.length || part.notes.length === 0) {
    return;
  }
  entries.sort((a, b) => a.ticks - b.ticks);
  // The first applies from the start, so it comes at or before the first
  // note. Every later one is where a note starts.
  const placed = [];
  let ok = true;
  entries.forEach((entry, i) => {
    const index = part.notes.findIndex((note) => note.ticks === entry.ticks);
    if (i === 0) {
      if (entry.ticks > part.notes[0].ticks) {
        mistake(entry.line, entry.position, `The first scale position applies from the start, so it comes at or before the first note, at ${part.notes[0].at}.`);
        ok = false;
      }
      placed.push({ note: 0, ...entry.doEvent, entry });
    } else if (index < 0) {
      mistake(entry.line, entry.position, `A scale position is placed where a note starts, and no note starts at ${entry.position}.`);
      ok = false;
    } else {
      placed.push({ note: index, ...entry.doEvent, entry });
    }
  });
  if (!ok) {
    return;
  }
  // Every note must be playable in the position it falls in.
  const notePositions = [];
  let current = -1;
  part.notes.forEach((note, i) => {
    while (current + 1 < placed.length && placed[current + 1].note <= i) {
      current++;
    }
    notePositions.push(placed[current]);
  });
  const scales = notePositions.map((position) => scalePosition(position.do, position.button1 ?? position.do));
  part.notes.forEach((note, i) => {
    if (ways(scales[i], note.midi).length === 0) {
      ok = false;
      const position = notePositions[i];
      mistake(note.line, note.at, `${note.name} cannot be played in the scale position written at ${position.entry.position} (${positionText(position)}). List a scale position where it can be, or list none and they are all chosen.`);
    }
  });
  if (!ok) {
    return;
  }
  const plan = planNotesAt(scales, part.notes.map((note) => note.midi));
  setPositions(part, placed.map(({ entry, ...doEvent }) => doEvent), plan.notes);
}

// Records a scale part's positions, each { note, do, button1 } starting at
// note index `note`, and how each note is played.
function setPositions(part, positions, plan) {
  part.positions = positions.map(({ note, ...doEvent }) => ({ ticks: note === 0 ? 0 : part.notes[note].ticks, doEvent }));
  part.notes.forEach((note, i) => {
    note.way = plan[i];
  });
}

// Do for the scale parts whose positions are chosen: the key whose major
// scale holds most of their notes, counted by length. On a tie, Do is the
// first part's last note, or the La below it, for a song in the relative
// minor, or else the key with the fewest sharps or flats.
export function chooseDo(parts) {
  const notes = parts.flatMap((part) => part.notes);
  const fit = (letter) => {
    const tonic = parseNoteName(`${letter}4`).midi;
    return notes.reduce((sum, note) => sum + (MAJOR.includes((((note.midi - tonic) % 12) + 12) % 12) ? note.end - note.ticks : 0), 0);
  };
  const scores = KEYS.map((letter) => ({ letter, fit: fit(letter) }));
  const best = Math.max(...scores.map((score) => score.fit));
  const tied = scores.filter((score) => score.fit === best).map((score) => score.letter);
  const first = parts.find((part) => part.notes.length > 0);
  if (tied.length > 1 && first) {
    const last = first.notes[first.notes.length - 1].midi;
    const pitchClass = (letter) => ((parseNoteName(`${letter}4`).midi % 12) + 12) % 12;
    const asDo = tied.find((letter) => pitchClass(letter) === last % 12);
    const asLa = tied.find((letter) => pitchClass(letter) === (last + 3) % 12);
    return asDo ?? asLa ?? tied[0];
  }
  return tied[0];
}

// --- JSON --------------------------------------------------------------------

function velocity(event, value) {
  if (value !== undefined) {
    event.velocity = value;
  }
  return event;
}

function partJson(part) {
  const json = { buttons: part.kind };
  if (part.melody) {
    json.melody = true;
  }
  if (part.sound) {
    json.sound = part.sound;
  }
  if (part.mix) {
    json.mix = part.mix;
  }
  const events = [];
  for (const { ticks, doEvent } of part.positions) {
    events.push({ ticks, order: 0, event: { at: beats(ticks), ...doEvent } });
  }
  for (const { ticks, event } of part.volumes) {
    events.push({ ticks, order: 1, event });
  }
  for (const note of part.notes) {
    let event;
    if (part.kind === 'drums') {
      event = { at: beats(note.ticks), button: note.button };
    } else {
      event = { at: beats(note.ticks), length: beats(note.end - note.ticks) };
      if (part.kind === 'chords') {
        event.notes = note.notes;
      } else {
        event.button = note.way.button;
        if (note.way.sharp) {
          event.sharp = true;
        }
        if (note.way.octave) {
          event.octave = true;
        }
      }
    }
    events.push({ ticks: note.ticks, order: 2, event: velocity(event, note.velocity) });
  }
  // Positions come first at a moment, then volume changes, then notes,
  // which keep their order.
  json.events = events
    .map((entry, index) => ({ ...entry, index }))
    .sort((a, b) => a.ticks - b.ticks || a.order - b.order || a.index - b.index)
    .map((entry) => entry.event);
  return json;
}
