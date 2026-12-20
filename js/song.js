// Loads and validates song data, and resolves each part's events into notes
// with absolute pitch and time. See section 6 of docs/design.md.

import { MAX_CHORD_NOTES, assignChords, chordKey, chordSections, withDummyChords } from './chords.js';
import { drumGroup, isDrumButton } from './drums.js';
import { partInstrument } from './instruments.js';
import { partLabels } from './part-labels.js';
import { buttonMidi, parseNoteName, scalePosition } from './pitch.js';
import { createTempoMap } from './tempo.js';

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

// How loud each note is. A note, chord or drum event can have a velocity,
// a part's volume can change in steps, and the mixer sets each part's
// volume for the whole song, each from 0 to 1. A note's loudness is the
// square of each, as MIDI's usual curve, multiplied together. With no velocity a note has DEFAULT_VELOCITY, and a part starts
// at full volume, which is the level every note had before velocity was
// added. So that level is a loudness of 1, and a velocity of 1 is a little
// louder. See "MIDI conversion" in section 9 of docs/design.md.
export const DEFAULT_VELOCITY = 0.8;

export function loudness(velocity, volume = 1, mixVolume = 1) {
  return (velocity / DEFAULT_VELOCITY) ** 2 * volume ** 2 * mixVolume ** 2;
}

// The mixer's settings for a part, fixed for the whole song: its volume
// from 0 to 1, its stereo position from -1 (left) to 1 (right), and how
// much of it goes to the shared reverb, from 0 to 1. Each is optional.
export const DEFAULT_MIX = { volume: 1, pan: 0, reverb: 0 };

function resolveMix(mix, label) {
  if (mix === undefined) {
    return { ...DEFAULT_MIX };
  }
  if (!isObject(mix) || Object.keys(mix).some((key) => !(key in DEFAULT_MIX))) {
    fail(`${label}: the mix has only "volume", "pan" and "reverb".`);
  }
  const resolved = { ...DEFAULT_MIX, ...mix };
  if (!isShare(resolved.volume) || !isShare(resolved.reverb)) {
    fail(`${label}: the mix's volume and reverb must be from 0 to 1.`);
  }
  if (!(typeof resolved.pan === 'number' && resolved.pan >= -1 && resolved.pan <= 1)) {
    fail(`${label}: the mix's pan must be from -1 to 1.`);
  }
  return resolved;
}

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

function isShare(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

// A note, chord or drum event's velocity, from 0 to 1.
function readVelocity(event, where) {
  if (event.velocity === undefined) {
    return DEFAULT_VELOCITY;
  }
  if (!isShare(event.velocity)) {
    fail(`${where}: the velocity must be from 0 to 1.`);
  }
  return event.velocity;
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

// `beat` on the sixteenth-note grid or the triplet grid, or null if it is
// on neither.
function gridBeat(beat) {
  return GRID_DIVISIONS.map((division) => snap(beat, division)).find((snapped) => snapped !== null) ?? null;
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
  if (!TIME_SIGNATURES.includes(data.beatsPerBar)) {
    fail('beatsPerBar must be 2, 3 or 4.');
  }
  if (!Array.isArray(data.parts) || data.parts.length === 0) {
    fail('The song needs at least one part.');
  }
  const tempoChanges = resolveTempoChanges(data.tempoChanges, data.tempo);
  const tempoMap = createTempoMap(data.tempo, tempoChanges);
  const parts = data.parts.map((part, index) => resolvePart(part, index, tempoMap));
  if (parts.filter((part) => part.melody).length > 1) {
    fail('Only one part can be the melody.');
  }
  // Each part's label, as players see it, from the instrument it plays.
  partLabels(parts).forEach(({ label }, index) => {
    parts[index].label = label;
  });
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
    tempo: data.tempo,
    beatsPerBar: data.beatsPerBar,
    beatsPerGroup,
    countIn: countIn(data.beatsPerBar),
    tempoChanges: tempoChanges.map((change) => ({ ...change, time: tempoMap.timeAt(change.beat) })),
    tempoMap,
    lengthBeats,
    length: tempoMap.timeAt(lengthBeats),
    parts,
  };
}

// A beat is always a quarter note, so these are 2/4, 3/4 and 4/4.
const TIME_SIGNATURES = [2, 3, 4];

// Tempo changes are steps at positions on the sixteenth-note or triplet
// grid after the start, in order. `tempo` is the tempo at the start.
function resolveTempoChanges(changes, startTempo) {
  if (changes === undefined) {
    return [];
  }
  if (!Array.isArray(changes)) {
    fail('tempoChanges must be a list.');
  }
  let previous = { beat: 0, tempo: startTempo };
  return changes.map((change, order) => {
    const where = `Tempo change ${order + 1}`;
    if (!isObject(change)) {
      fail(`${where} must be an object.`);
    }
    if (typeof change.at !== 'number' || !Number.isFinite(change.at)) {
      fail(`${where} needs an "at".`);
    }
    const beat = gridBeat(change.at);
    if (beat === null) {
      fail(`${where}: "at" must be on the sixteenth-note grid or the triplet grid.`);
    }
    if (beat <= previous.beat) {
      fail(`${where}: changes must come after the start and in order, one at a time.`);
    }
    if (!isPositiveNumber(change.tempo)) {
      fail(`${where}: the tempo must be a positive number.`);
    }
    previous = { beat, tempo: change.tempo };
    return previous;
  });
}

const PART_KINDS = ['scale', 'chords', 'drums'];


function resolvePart(part, index, tempoMap) {
  if (!isObject(part)) {
    fail(`Part ${index + 1} must be an object.`);
  }
  // A part has no name: players see it by its instrument (see
  // part-labels.js). A name in an older file is accepted and ignored.
  const label = `Part ${index + 1}`;
  if (!PART_KINDS.includes(part.buttons)) {
    fail(`${label}: unsupported buttons "${part.buttons}".`);
  }
  // One scale part may be marked as the song's melody.
  if (part.melody !== undefined && part.melody !== true) {
    fail(`${label}: "melody" is true or left out.`);
  }
  if (part.melody && part.buttons !== 'scale') {
    fail(`${label}: only a scale part can be the melody.`);
  }
  // A part names its instrument as its sound, or plays its kind's
  // default. An unknown name plays the default too, and is reported (see
  // soundMessages) rather than stopping the song.
  if (part.sound !== undefined && typeof part.sound !== 'string') {
    fail(`${label}: the sound must be a string.`);
  }
  const instrument = partInstrument(part.sound, part.buttons);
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
    const at = gridBeat(event.at) ?? event.at;
    return { event, at, order, isDo: 'do' in event };
  });
  const mix = resolveMix(part.mix, label);
  const volumes = resolveVolumes(events.filter(({ event }) => 'volume' in event), label);
  const noteEvents = events.filter(({ event }) => !('volume' in event));
  // A scale position applies to notes starting on the same beat, whatever the
  // order in the file.
  noteEvents.sort((a, b) => a.at - b.at || b.isDo - a.isDo || a.order - b.order);

  const resolve = { scale: resolveScaleNotes, chords: resolveChordNotes, drums: resolveDrumNotes }[part.buttons];
  const resolved = resolve(noteEvents, label, tempoMap);
  if (resolved.notes.length === 0) {
    fail(`${label}: the part has no notes.`);
  }
  // A volume change during a held note does not change it.
  for (const note of resolved.notes) {
    note.loudness = loudness(note.velocity, volumeAt(volumes, note.startBeat), mix.volume);
    if (part.buttons === 'drums') {
      // One loudness for each sound, as a merged pair has two (see drums.js).
      note.loudnesses = [note.loudness];
    }
  }
  return {
    melody: part.melody === true,
    buttons: part.buttons,
    sound: instrument.name,
    unknownSound: instrument.unknown ? part.sound : null,
    positions: [],
    volumes,
    mix,
    ...resolved,
  };
}

// A part's volume steps, in order of beat: { at, volume } events, each on
// the sixteenth-note or triplet grid with only those two fields. The part
// starts at full volume, which a step at beat 0 can change.
function resolveVolumes(events, label) {
  const steps = [{ beat: 0, volume: 1 }];
  const sorted = [...events].sort((a, b) => a.event.at - b.event.at);
  const seen = new Set();
  for (const { event } of sorted) {
    const where = `${label}, beat ${event.at}`;
    if (Object.keys(event).some((key) => key !== 'at' && key !== 'volume')) {
      fail(`${where}: a volume change has only "at" and "volume".`);
    }
    if (!isShare(event.volume)) {
      fail(`${where}: the volume must be from 0 to 1.`);
    }
    const beat = gridBeat(event.at);
    if (beat === null) {
      fail(`${where}: a volume change must be on the sixteenth-note grid or the triplet grid.`);
    }
    if (seen.has(beat)) {
      fail(`${where}: the part has two volume changes at once.`);
    }
    seen.add(beat);
    if (beat === 0) {
      steps[0] = { beat, volume: event.volume };
    } else {
      steps.push({ beat, volume: event.volume });
    }
  }
  return steps;
}

// The part's volume at `beat`.
function volumeAt(steps, beat) {
  let found = steps[0];
  for (const step of steps) {
    if (step.beat > beat) {
      break;
    }
    found = step;
  }
  return found.volume;
}

// The start, end and grid of a note with a length. A note starts and ends on
// one grid. Its start and end are each placed by the tempo map, so a note
// across a tempo change has the right length in seconds.
function noteSpan(event, at, where, tempoMap) {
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
    start: tempoMap.timeAt(at),
    end: tempoMap.timeAt(end),
    // The length of a beat at the note's start, for the duration rule.
    beatLength: tempoMap.beatLength(at),
  };
}

// Notes in a scale or chord part must not overlap: one sounds at a time.
function checkOverlap(notes, at, where) {
  const previous = notes[notes.length - 1];
  if (previous && at < previous.startBeat + previous.lengthBeats - OVERLAP_TOLERANCE) {
    fail(`${where}: the note overlaps the previous note.`);
  }
}

function resolveScaleNotes(events, label, tempoMap) {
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
      current = { beat: at, time: tempoMap.timeAt(at), ...position };
      positions.push(current);
      continue;
    }
    if ('button1' in event) {
      fail(`${where}: button1 belongs on an event that sets Do.`);
    }
    const span = noteSpan(event, at, where, tempoMap);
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
    notes.push({ ...span, button: event.button, sharp, octave, midi, position: current, velocity: readVelocity(event, where) });
  }
  return { notes, positions };
}

// A chord event lists its notes by name, and the game assigns the buttons.
function resolveChordNotes(events, label, tempoMap) {
  const notes = [];
  for (const { event, at, isDo } of events) {
    const where = `${label}, beat ${event.at}`;
    if (isDo || 'button' in event || 'button1' in event || 'sharp' in event || 'octave' in event) {
      fail(`${where}: a chord event has only "at", "length", "notes" and "velocity".`);
    }
    const span = noteSpan(event, at, where, tempoMap);
    if (!Array.isArray(event.notes) || event.notes.length === 0) {
      fail(`${where}: the chord needs a list of notes.`);
    }
    if (event.notes.length > MAX_CHORD_NOTES) {
      fail(`${where}: the chord has ${event.notes.length} notes, and a chord has at most ${MAX_CHORD_NOTES}.`);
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
    notes.push({
      ...span,
      midis: pitches.map((pitch) => pitch.midi),
      names: pitches.map((pitch) => pitch.name),
      velocity: readVelocity(event, where),
    });
  }
  // A part with more than MAX_CHORDS chords is split into sections, each
  // assigned afresh by counting presses within it, with its own dummy
  // chords. In each section, `chords` are the part's own chords, and
  // `buttonChords` what every button plays, with dummy chords on the
  // buttons left free. Each note keeps its section.
  const sections = chordSections(notes).map((sectionNotes) => {
    const chords = assignChords(sectionNotes);
    const section = {
      startBeat: sectionNotes[0].startBeat,
      chords,
      buttonChords: withDummyChords(chords, (name) => parseNoteName(name).midi),
    };
    const byKey = new Map(chords.map((chord) => [chord.key, chord]));
    for (const note of sectionNotes) {
      const chord = byKey.get(chordKey(note.midis));
      Object.assign(note, { chord, button: chord.button, sharp: chord.sharp, octave: chord.octave, section });
    }
    return section;
  });
  // The part's own chords across its sections, and the first section's
  // buttons, which are the whole part's when it has one section.
  return {
    notes,
    sections,
    chords: sections.flatMap((section) => section.chords),
    buttonChords: sections[0]?.buttonChords ?? [],
  };
}

// A drum event is one hit, with "at" and "button" (0 for the cymbal) and no
// length. Each group has one note at a time, at least a sixteenth note
// apart. The notes are sorted by time, with group A first in a pair.
function resolveDrumNotes(events, label, tempoMap) {
  const notes = [];
  const last = { A: null, B: null };
  for (const { event, at, isDo } of events) {
    const where = `${label}, beat ${event.at}`;
    if (isDo || 'length' in event || 'sharp' in event || 'octave' in event) {
      fail(`${where}: a drum event has only "at", "button" and "velocity".`);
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
      start: tempoMap.timeAt(at),
      end: tempoMap.timeAt(at + SIXTEENTH),
      beatLength: tempoMap.beatLength(at),
      button: event.button,
      group,
      sounds: [event.button],
      velocity: readVelocity(event, where),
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

// What the game says about a song's parts that name an instrument it
// does not have: each plays its kind's default instead, and is named by
// its label, as the part choices show it.
export function soundMessages(song) {
  return song.parts.flatMap((part) => (part.unknownSound === null ? [] : [
    `There's no ${part.buttons === 'drums' ? 'drum kit' : 'instrument'} "${part.unknownSound}" in the game, so that part plays as ${part.label}.`,
  ]));
}
