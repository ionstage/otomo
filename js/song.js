// Loads and validates song data, and resolves each part's events into notes
// with absolute pitch and time. See section 6 of docs/design.md.

import { MAX_CHORDS, assignChords, chordKey, withDummyChords } from './chords.js';
import { drumGroup, isDrumButton } from './drums.js';
import { buttonMidi, parseNoteName, scalePosition } from './pitch.js';

const OVERLAP_TOLERANCE = 1e-9;

// A beat is a quarter note, and a sixteenth note is the shortest note allowed.
export const SIXTEENTH = 0.25;

// Before every song comes a count-in of three bars. It is not part of the
// song data and holds no notes: the roll shows it as empty bars, with bar
// lines in the song's own time signature, and the counts are heard as clicks.
// Every click sounds the same. Click beats are counted from the start of the
// song, so they are negative.
//
// A 3/4 song counts in with three bars of 3/4: the first is silent, the
// second counts beats 1 and 3, the third every beat. Any other song, 2/4
// included, counts in with three bars of 4/4: the first is silent, the second
// counts two half notes, the third four quarter notes. Before a 2/4 song the
// roll shows that as six bars of 2/4.
const COUNT_IN_3_4 = { beats: 9, clicks: [-6, -4, -3, -2, -1] };
const COUNT_IN_4_4 = { beats: 12, clicks: [-8, -6, -4, -3, -2, -1] };

export function countIn(beatsPerBar) {
  return beatsPerBar === 3 ? COUNT_IN_3_4 : COUNT_IN_4_4;
}

// A note starts and ends on the sixteenth-note grid, or both on the triplet
// grid that splits each beat into three. JSON cannot hold a third exactly, so a
// position this close to the grid is moved onto it.
const GRID_TOLERANCE = 1e-3;
const GRID_DIVISIONS = [1 / SIXTEENTH, 3];

export class SongError extends Error {}

function fail(message) {
  throw new SongError(message);
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isOptionalBoolean(value) {
  return value === undefined || typeof value === 'boolean';
}

// The position on the grid with `division` steps per beat, or null if `beat`
// is not on it.
function snap(beat, division) {
  const snapped = Math.round(beat * division) / division;
  return Math.abs(snapped - beat) <= GRID_TOLERANCE ? snapped : null;
}

// The steps per beat of the one grid both ends of a note are on, or null.
// Whole beats are on both grids, and count as the sixteenth-note grid.
function noteDivision(start, end) {
  return GRID_DIVISIONS.find((division) => snap(start, division) !== null && snap(end, division) !== null) ?? null;
}

export function resolveSong(data) {
  if (!isObject(data)) {
    fail('The song must be a JSON object.');
  }
  if (data.format !== 1) {
    fail(`Unsupported song format: ${data.format}.`);
  }
  if (typeof data.title !== 'string' || data.title === '') {
    fail('The song needs a title.');
  }
  if (!isPositiveNumber(data.tempo)) {
    fail('The tempo must be a positive number.');
  }
  if (!Number.isInteger(data.beatsPerBar) || data.beatsPerBar < 1) {
    fail('beatsPerBar must be a positive whole number.');
  }
  if (!Array.isArray(data.parts) || data.parts.length === 0) {
    fail('The song needs at least one part.');
  }
  const secondsPerBeat = 60 / data.tempo;
  const parts = data.parts.map((part, index) => resolvePart(part, index, secondsPerBeat));
  const lastBeat = Math.max(...parts.map((part) => {
    const last = part.notes[part.notes.length - 1];
    return last.startBeat + last.lengthBeats;
  }));
  const lengthBeats = Math.ceil(lastBeat / data.beatsPerBar) * data.beatsPerBar;
  // The roll lays out rows in groups of bars: a 2/4 song's rows hold whole
  // pairs of bars, so they are as wide as a 4/4 song's. Each bar still has its
  // own bar line.
  const beatsPerGroup = data.beatsPerBar === 2 ? 4 : data.beatsPerBar;
  return {
    title: data.title,
    composer: typeof data.composer === 'string' ? data.composer : '',
    tempo: data.tempo,
    beatsPerBar: data.beatsPerBar,
    beatsPerGroup,
    countIn: countIn(data.beatsPerBar),
    secondsPerBeat,
    lengthBeats,
    length: lengthBeats * secondsPerBeat,
    parts,
  };
}

const PART_KINDS = ['scale', 'chords', 'drums'];

function resolvePart(part, index, secondsPerBeat) {
  if (!isObject(part)) {
    fail(`Part ${index + 1} must be an object.`);
  }
  if (typeof part.name !== 'string' || part.name === '') {
    fail(`Part ${index + 1} needs a name.`);
  }
  const label = `Part "${part.name}"`;
  if (!PART_KINDS.includes(part.buttons)) {
    fail(`${label}: unsupported buttons "${part.buttons}".`);
  }
  // A drums part has its own kit of sounds.
  if (part.buttons !== 'drums' && typeof part.sound !== 'string') {
    fail(`${label}: the sound must be a string.`);
  }
  if (!Array.isArray(part.events)) {
    fail(`${label}: events must be a list.`);
  }

  const events = part.events.map((event, order) => {
    if (!isObject(event)) {
      fail(`${label}: event ${order + 1} must be an object.`);
    }
    if (typeof event.at !== 'number' || !Number.isFinite(event.at) || event.at < 0) {
      fail(`${label}: event ${order + 1} needs an "at" of zero or more.`);
    }
    // A scale position change is snapped too, so that it lands where the note
    // does.
    const at = GRID_DIVISIONS.map((division) => snap(event.at, division)).find((beat) => beat !== null) ?? event.at;
    return { event, at, order, isDo: 'do' in event };
  });
  // A scale position applies to notes starting on the same beat, whatever the
  // order in the file.
  events.sort((a, b) => a.at - b.at || b.isDo - a.isDo || a.order - b.order);

  const resolve = { scale: resolveScaleNotes, chords: resolveChordNotes, drums: resolveDrumNotes }[part.buttons];
  const resolved = resolve(events, label, secondsPerBeat);
  if (resolved.notes.length === 0) {
    fail(`${label}: the part has no notes.`);
  }
  return { name: part.name, buttons: part.buttons, sound: part.sound ?? 'drums', positions: [], ...resolved };
}

// The start, end and grid of a note with a length. A note starts and ends on
// one grid.
function noteSpan(event, at, where, secondsPerBeat) {
  if (!isPositiveNumber(event.length)) {
    fail(`${where}: the note needs a positive length.`);
  }
  const division = noteDivision(event.at, event.at + event.length);
  if (division === null) {
    fail(`${where}: the note must start and end on the sixteenth-note grid, or both on the triplet grid.`);
  }
  const end = snap(event.at + event.length, division);
  const length = end - at;
  if (length < SIXTEENTH - OVERLAP_TOLERANCE) {
    fail(`${where}: the note is shorter than a sixteenth note.`);
  }
  return {
    startBeat: at,
    lengthBeats: length,
    // The spacing of the note's grid, in beats.
    gridBeats: 1 / division,
    start: at * secondsPerBeat,
    end: end * secondsPerBeat,
  };
}

// Notes in a scale or chord part must not overlap: one sounds at a time.
function checkOverlap(notes, at, where) {
  const previous = notes[notes.length - 1];
  if (previous && at < previous.startBeat + previous.lengthBeats - OVERLAP_TOLERANCE) {
    fail(`${where}: the note overlaps the previous note.`);
  }
}

function resolveScaleNotes(events, label, secondsPerBeat) {
  const positions = [];
  const notes = [];
  let current = null;
  for (const { event, at, isDo } of events) {
    const where = `${label}, beat ${event.at}`;
    if (isDo) {
      if ('button' in event) {
        fail(`${where}: an event cannot set Do and play a note.`);
      }
      if (typeof event.do !== 'string' || !scalePosition(event.do)) {
        fail(`${where}: "${event.do}" is not a note name.`);
      }
      const button1 = event.button1 ?? event.do;
      if (typeof button1 !== 'string' || !scalePosition(button1)) {
        fail(`${where}: "${event.button1}" is not a note name.`);
      }
      const position = scalePosition(event.do, button1);
      if (!position) {
        fail(`${where}: ${button1} is not in the major scale of ${event.do}.`);
      }
      current = { beat: at, time: at * secondsPerBeat, ...position };
      positions.push(current);
      continue;
    }
    if ('button1' in event) {
      fail(`${where}: button1 belongs on an event that sets Do.`);
    }
    const span = noteSpan(event, at, where, secondsPerBeat);
    if (!Number.isInteger(event.button) || event.button < 1 || event.button > 8) {
      fail(`${where}: the button must be 1 to 8.`);
    }
    if (!isOptionalBoolean(event.sharp) || !isOptionalBoolean(event.octave)) {
      fail(`${where}: sharp and octave must be true or false.`);
    }
    if (!current) {
      fail(`${where}: the note comes before any scale position.`);
    }
    checkOverlap(notes, at, where);
    const sharp = event.sharp === true;
    const octave = event.octave === true;
    const midi = buttonMidi(current, event.button, sharp, octave);
    if (midi < 0 || midi > 127) {
      fail(`${where}: the note is out of range.`);
    }
    notes.push({ ...span, button: event.button, sharp, octave, midi, position: current });
  }
  return { notes, positions };
}

// A chord event lists its notes by name, and the game assigns the buttons.
function resolveChordNotes(events, label, secondsPerBeat) {
  const notes = [];
  for (const { event, at, isDo } of events) {
    const where = `${label}, beat ${event.at}`;
    if (isDo || 'button' in event || 'button1' in event || 'sharp' in event || 'octave' in event) {
      fail(`${where}: a chord event has only "at", "length" and "notes".`);
    }
    const span = noteSpan(event, at, where, secondsPerBeat);
    if (!Array.isArray(event.notes) || event.notes.length === 0) {
      fail(`${where}: the chord needs a list of notes.`);
    }
    const pitches = event.notes.map((name) => {
      const pitch = typeof name === 'string' ? parseNoteName(name) : null;
      if (!pitch) {
        fail(`${where}: "${name}" is not a note name.`);
      }
      if (pitch.midi < 0 || pitch.midi > 127) {
        fail(`${where}: ${name} is out of range.`);
      }
      return { name, midi: pitch.midi };
    }).sort((a, b) => a.midi - b.midi);
    if (pitches.some((pitch, i) => i > 0 && pitch.midi === pitches[i - 1].midi)) {
      fail(`${where}: the chord has the same pitch twice.`);
    }
    checkOverlap(notes, at, where);
    notes.push({ ...span, midis: pitches.map((pitch) => pitch.midi), names: pitches.map((pitch) => pitch.name) });
  }
  const chords = assignChords(notes);
  if (chords.length > MAX_CHORDS) {
    fail(`${label}: the part has ${chords.length} chords, more than ${MAX_CHORDS}.`);
  }
  const byKey = new Map(chords.map((chord) => [chord.key, chord]));
  for (const note of notes) {
    const chord = byKey.get(chordKey(note.midis));
    Object.assign(note, { chord, button: chord.button, sharp: chord.sharp, octave: chord.octave });
  }
  // `chords` are the part's own chords, and `buttonChords` what every
  // button plays, with dummy chords on the buttons left free.
  return { notes, chords, buttonChords: withDummyChords(chords, (name) => parseNoteName(name).midi) };
}

// A drum event is one hit, with "at" and "button" (0 for the cymbal) and no
// length. Each group has one note at a time, at least a sixteenth note
// apart. The notes are sorted by time, with group A first in a pair.
function resolveDrumNotes(events, label, secondsPerBeat) {
  const notes = [];
  const last = { A: null, B: null };
  for (const { event, at, isDo } of events) {
    const where = `${label}, beat ${event.at}`;
    if (isDo || 'length' in event || 'sharp' in event || 'octave' in event) {
      fail(`${where}: a drum event has only "at" and "button".`);
    }
    const division = GRID_DIVISIONS.find((steps) => snap(event.at, steps) !== null);
    if (division === undefined) {
      fail(`${where}: the hit must be on the sixteenth-note grid or the triplet grid.`);
    }
    if (!isDrumButton(event.button)) {
      fail(`${where}: the button must be 0 to 9.`);
    }
    const group = drumGroup(event.button);
    const previous = last[group];
    if (previous && at - previous.startBeat < SIXTEENTH - OVERLAP_TOLERANCE) {
      fail(previous.startBeat === at
        ? `${where}: group ${group} has two hits at once.`
        : `${where}: two hits in group ${group} are closer than a sixteenth note.`);
    }
    const note = {
      startBeat: at,
      // A hit has no length. It is drawn a sixteenth note wide.
      lengthBeats: SIXTEENTH,
      gridBeats: 1 / division,
      start: at * secondsPerBeat,
      end: (at + SIXTEENTH) * secondsPerBeat,
      button: event.button,
      group,
      sounds: [event.button],
    };
    last[group] = note;
    notes.push(note);
  }
  notes.sort((a, b) => a.startBeat - b.startBeat || (a.group === 'A' ? -1 : 1));
  return { notes };
}

// The scale position in effect at `time` seconds. Before the first change,
// the first change applies.
export function positionAt(part, time) {
  let found = part.positions[0];
  for (const change of part.positions) {
    if (change.time > time) {
      break;
    }
    found = change;
  }
  return found;
}
