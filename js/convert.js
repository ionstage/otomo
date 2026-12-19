// Turns MIDI data read by js/midi.js into a song, following "MIDI
// conversion" in section 9 of docs/design.md. The person running it names
// each part's source track or channel, its kind and its name. Everything
// the conversion changes or drops is reported, for the person reviewing the
// song. Pure, so it can be tested.

import { arrangeWithShifts } from './arrange.js';
import { drumGroup, kitNamed } from './drums.js';
import { DEFAULT_INSTRUMENTS, instrumentForProgram, instrumentsFor, isBass } from './instruments.js';
import { chooseDo } from './notation.js';
import { partLabels } from './part-labels.js';

export class ConvertError extends Error {}

function fail(message) {
  throw new ConvertError(message);
}

const SIXTEENTH = 0.25;
// Steps per beat of the two grids: sixteenth notes and triplets.
const GRIDS = [4, 3];
const EPSILON = 1e-9;
// Tempo changes smaller than this share of the tempo are dropped.
const TEMPO_THRESHOLD = 0.03;
// Volume changes smaller than this, in dB, are too small to hear.
const VOLUME_THRESHOLD_DB = 1;
// Velocity is written in steps of this, and left out when it is the
// default.
const VELOCITY_STEP = 0.05;
const DEFAULT_VELOCITY = 0.8;
// More notes than a chord sends to other devices (see js/remote.js).
const MAX_CHORD_NOTES = 8;
// General MIDI's default channel volume and expression.
const DEFAULT_CC = { 7: 100, 11: 127 };
const DRUM_CHANNEL = 9;

// General MIDI drum notes, each to the sounds it may play, nearest first:
// toms to the nearest of the three, rides to a ride or else the cymbal,
// crashes to the cymbal, clap to the snare and side stick to the rim. A
// note a kit gives one of its sounds plays that sound before these. A
// note the kit has none of these for is dropped.
const TOMS = ['tom-low', 'tom-mid', 'tom-high'];
const GM_DRUMS = {
  35: ['kick'], 36: ['kick'],
  37: ['rim'],
  38: ['snare'], 39: ['snare'], 40: ['snare'],
  41: TOMS, 43: TOMS, 45: ['tom-mid', 'tom-low', 'tom-high'], 47: ['tom-mid', 'tom-high', 'tom-low'], 48: ['tom-high', 'tom-mid', 'tom-low'], 50: ['tom-high', 'tom-mid', 'tom-low'],
  42: ['hihat'], 44: ['hihat'],
  46: ['open-hihat'],
  49: ['cymbal'], 52: ['cymbal'], 55: ['cymbal'], 57: ['cymbal'],
  51: ['ride', 'cymbal'], 53: ['ride', 'cymbal'], 59: ['ride', 'cymbal'],
  54: ['tambourine'],
};

// The button a General MIDI drum note plays on `kit`, or undefined: the
// first button whose sound has that note, else the first of the nearest
// sound it has.
export function drumButtonFor(kit, pitch) {
  const order = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];
  const exact = order.find((button) => kit.buttons[button].note === pitch);
  if (exact !== undefined) {
    return exact;
  }
  for (const sound of GM_DRUMS[pitch] ?? []) {
    const button = order.find((b) => kit.buttons[b].sound === sound);
    if (button !== undefined) {
      return button;
    }
  }
  return undefined;
}
// When two sounds of one group fall at the same moment, the one first in
// this order is kept (see "Percussion parts" in section 9 of the design).
const DRUM_PRIORITY = [6, 5, 7, 8, 0, 3, 2, 1, 9, 4];

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
// The major key with each number of sharps (negative for flats). A minor
// key has the same signature as its relative major, which is Do.
const MAJOR_KEYS = { '-7': 'Cb', '-6': 'Gb', '-5': 'Db', '-4': 'Ab', '-3': 'Eb', '-2': 'Bb', '-1': 'F', 0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', 7: 'C#' };

export function noteName(midi, flats = false) {
  return `${(flats ? FLAT_NAMES : SHARP_NAMES)[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

// Positions are written precisely enough that a third is read as a third.
function round(value, places = 4) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function onGrid(beat, steps) {
  return Math.abs(Math.round(beat * steps) - beat * steps) < EPSILON * steps;
}

// A note's start and end on the grid that fits it better, sixteenth notes
// on a tie. A note that would be shorter than one step of its grid is
// lengthened to one step.
export function snapNote(start, end) {
  let best = null;
  for (const steps of GRIDS) {
    const snappedStart = Math.round(start * steps) / steps;
    const snappedEnd = Math.round(end * steps) / steps;
    const error = Math.abs(snappedStart - start) + Math.abs(snappedEnd - end);
    if (!best || error < best.error - EPSILON) {
      best = { start: snappedStart, end: snappedEnd, steps, error };
    }
  }
  const lengthened = best.end - best.start < 1 / best.steps - EPSILON;
  if (lengthened) {
    best.end = best.start + 1 / best.steps;
  }
  return { start: best.start, end: best.end, steps: best.steps, lengthened };
}

// A moment, such as a drum hit, on the nearer grid.
function snapMoment(beat) {
  const options = GRIDS.map((steps) => Math.round(beat * steps) / steps);
  return Math.abs(options[1] - beat) < Math.abs(options[0] - beat) - EPSILON ? options[1] : options[0];
}

// A velocity from 1 to 127 as the format's, from 0 to 1, in steps.
export function velocityOf(midiVelocity) {
  const value = Math.round(midiVelocity / 127 / VELOCITY_STEP) * VELOCITY_STEP;
  return round(Math.min(1, Math.max(VELOCITY_STEP, value)), 2);
}

// Cuts each note where the next begins, so that one sounds at a time. A
// cut end that is off the note's grid moves back onto it, or the note
// takes the other grid if its start is on that too. A note left with no
// length is merged into the next: it is dropped. Counts go into `counts`.
export function cutOverlaps(notes, counts) {
  const kept = [];
  notes.forEach((note, i) => {
    const next = notes[i + 1];
    if (next && note.end > next.start + EPSILON) {
      counts.cut++;
      note.end = next.start;
      if (!onGrid(note.end, note.steps)) {
        const other = GRIDS.find((steps) => steps !== note.steps);
        if (onGrid(note.start, other) && onGrid(note.end, other)) {
          note.steps = other;
        } else {
          note.end = Math.floor(note.end * note.steps + EPSILON) / note.steps;
        }
      }
      if (note.end <= note.start + EPSILON) {
        counts.merged++;
        return;
      }
    }
    kept.push(note);
  });
  return kept;
}

// The time signature, the beats to add before the first bar for a pickup,
// and what was changed. 2/2 is written as 4/4. A short first bar followed
// by a full one is a pickup. 6/8, 12/8 and other signatures are not
// supported.
function timeSignature(midi, report) {
  const signatures = midi.timeSignatures;
  if (signatures.length === 0) {
    report.push('The file has no time signature, so the song is in 4/4.');
    return { beatsPerBar: 4, offset: 0 };
  }
  const barBeats = (signature) => (signature.numerator * 4) / signature.denominator;
  let main = signatures[0];
  let offset = 0;
  let used = 1;
  const [first, second] = signatures;
  if (second && first.tick === 0 && second.tick === barBeats(first) * midi.division && barBeats(second) > barBeats(first)) {
    main = second;
    offset = barBeats(second) - barBeats(first);
    used = 2;
    report.push(`The first bar, of ${barBeats(first)} beats, is a pickup, with ${offset} empty beats before it.`);
  }
  const name = `${main.numerator}/${main.denominator}`;
  let beatsPerBar;
  if (main.denominator === 4 && [2, 3, 4].includes(main.numerator)) {
    beatsPerBar = main.numerator;
  } else if (name === '2/2') {
    beatsPerBar = 4;
    report.push('2/2 is written as 4/4.');
  } else {
    fail(`The time signature is ${name}. Only 2/4, 3/4, 4/4 and 2/2 are supported.`);
  }
  const later = signatures.slice(used).filter((signature) => `${signature.numerator}/${signature.denominator}` !== name);
  if (later.length > 0) {
    report.push(`${later.length} later time signature changes are ignored: the song stays in ${beatsPerBar}/4.`);
  }
  return { beatsPerBar, offset };
}

// A tempo or volume change's beat on the sixteenth-note or triplet grid,
// whichever point is nearer, with a tie going to sixteenths.
function snapChange(beat) {
  const [sixteenth, third] = GRIDS.map((steps) => Math.round(beat * steps) / steps);
  return round(Math.abs(third - beat) < Math.abs(sixteenth - beat) - EPSILON ? third : sixteenth);
}

// Whether a change at `at` is closer than a sixteenth note to `last`, so
// that it takes the place of `last`'s value rather than being a change of
// its own. The later value holds from the earlier position, so that a run
// of close changes does not wipe out the changes before it.
function tooClose(last, at) {
  return last !== undefined && at - last.at < SIXTEENTH - EPSILON;
}

// The start tempo and the tempo changes, snapped to sixteenth notes or
// triplets, at least a sixteenth apart, with changes under about 3%
// dropped.
function tempos(midi, beatOf, report) {
  const events = midi.tempos;
  if (events.length === 0) {
    report.push('The file has no tempo, so the song is at 120.');
    return { tempo: 120, changes: [] };
  }
  let start = 120;
  const changes = [];
  let dropped = 0;
  for (const event of events) {
    const beat = snapChange(beatOf(event.tick));
    const tempo = round(event.tempo, 1);
    if (event.tick === 0 || beat <= 0) {
      start = tempo;
      continue;
    }
    const last = changes[changes.length - 1];
    if (tooClose(last, beat)) {
      last.tempo = tempo;
      dropped++;
      continue;
    }
    changes.push({ at: beat, tempo });
  }
  const kept = [];
  let current = start;
  for (const change of changes) {
    if (Math.abs(change.tempo / current - 1) < TEMPO_THRESHOLD) {
      dropped++;
      continue;
    }
    kept.push(change);
    current = change.tempo;
  }
  if (dropped > 0) {
    report.push(`${dropped} tempo changes were dropped: under 3%, or closer than a sixteenth note to the one before.`);
  }
  return { tempo: start, changes: kept };
}

// The notes and controllers of a part's source: a track, or one channel of
// it. Track and channel numbers count from 0.
function sourceEvents(midi, source) {
  const track = midi.tracks[source.track];
  if (!track) {
    fail(`There is no track ${source.track + 1}.`);
  }
  const fromSource = (event) => source.channel === undefined || source.channel === null || event.channel === source.channel;
  return {
    notes: track.notes.filter(fromSource),
    controllers: track.controllers.filter(fromSource),
    programs: track.programs.filter(fromSource),
  };
}

// The volume of a part over time, from controllers 7 and 11: each event's
// tick and the product of the two, from 0 to 1.
function volumeCurve(controllers) {
  const values = { ...DEFAULT_CC };
  const curve = [{ tick: 0, value: (values[7] / 127) * (values[11] / 127) }];
  for (const event of [...controllers].sort((a, b) => a.tick - b.tick)) {
    values[event.controller] = event.value;
    const value = (values[7] / 127) * (values[11] / 127);
    if (curve[curve.length - 1].tick === event.tick) {
      curve[curve.length - 1].value = value;
    } else if (value === curve[curve.length - 1].value) {
      // An event that changes nothing is no change.
      continue;
    } else {
      curve.push({ tick: event.tick, value });
    }
  }
  return curve;
}

// A part's volume changes against its loudest moment, snapped to sixteenth
// notes or triplets, at least a sixteenth apart, with changes under about
// 1 dB dropped.
function volumeChanges(curve, beatOf, peak) {
  const steps = [];
  let dropped = 0;
  for (const point of curve) {
    // The volume at the start applies from beat 0, before any pickup.
    const at = point.tick === 0 ? 0 : snapChange(beatOf(point.tick));
    const volume = peak > 0 ? point.value / peak : 1;
    const last = steps[steps.length - 1];
    if (tooClose(last, at)) {
      last.volume = volume;
      dropped++;
      continue;
    }
    steps.push({ at, volume });
  }
  const kept = [];
  let current = 1;
  steps.forEach((step, i) => {
    // The loudness is the square of the volume.
    const db = current > 0 && step.volume > 0 ? Math.abs(40 * Math.log10(step.volume / current)) : (current === step.volume ? 0 : Infinity);
    if (db < VOLUME_THRESHOLD_DB) {
      // A part starting at its loudest needs no change, and is not counted.
      dropped += i > 0 ? 1 : 0;
      return;
    }
    kept.push({ at: step.at, volume: round(step.volume, 2) });
    current = step.volume;
  });
  return { changes: kept, dropped };
}

function convertScalePart(notes, spec, doLetter, report) {
  const counts = { lengthened: 0, together: 0, cut: 0, merged: 0 };
  const bottom = isBass(spec.sound);
  const snapped = notes.map((note) => {
    const span = snapNote(note.start, note.end);
    counts.lengthened += span.lengthened ? 1 : 0;
    return { ...span, pitch: note.pitch, velocity: note.velocity };
  });
  // From notes starting together, the top one is kept, or the bottom one
  // for a bass part.
  const byStart = new Map();
  for (const note of snapped) {
    const key = round(note.start);
    const other = byStart.get(key);
    if (other) {
      counts.together++;
      if (bottom ? note.pitch < other.pitch : note.pitch > other.pitch) {
        byStart.set(key, note);
      }
    } else {
      byStart.set(key, note);
    }
  }
  const line = cutOverlaps([...byStart.values()].sort((a, b) => a.start - b.start), counts);
  reportCounts(counts, bottom, report);
  let segments;
  try {
    segments = arrangeWithShifts(line, doLetter);
  } catch (error) {
    fail(error.message);
  }
  const events = [];
  segments.forEach(({ from, arrangement }, index) => {
    const at = index === 0 ? 0 : line[from].start;
    events.push({ at: round(at), ...arrangement.doEvent });
    if (index > 0) {
      const midPhrase = line[from].start - line[from - 1].end <= EPSILON;
      report.push(`Shifts scale position at beat ${round(at)}${midPhrase ? ', in the middle of a phrase, as no rest allowed fewer shifts' : ''}.`);
    }
    arrangement.notes.forEach((way, i) => {
      const note = line[from + i];
      const event = { at: round(note.start), length: round(note.end - note.start), button: way.button };
      if (way.sharp) {
        event.sharp = true;
      }
      if (way.octave) {
        event.octave = true;
      }
      events.push(withVelocity(event, note.velocity));
    });
  });
  return events;
}

function convertChordPart(notes, flats, report) {
  const counts = { lengthened: 0, together: 0, cut: 0, merged: 0, trimmed: 0 };
  const groups = new Map();
  for (const note of notes) {
    const start = snapNote(note.start, note.end).start;
    const key = round(start);
    if (!groups.has(key)) {
      groups.set(key, { start, ends: [], pitches: new Set(), velocity: 0 });
    }
    const group = groups.get(key);
    group.ends.push(note.end);
    group.pitches.add(note.pitch);
    group.velocity = Math.max(group.velocity, note.velocity);
  }
  // Each chord ends with its longest note, on a grid its start is on.
  const chords = [...groups.values()].sort((a, b) => a.start - b.start).map((group) => {
    const end = Math.max(...group.ends);
    let best = null;
    for (const steps of GRIDS.filter((candidate) => onGrid(group.start, candidate))) {
      let snappedEnd = Math.round(end * steps) / steps;
      const lengthened = snappedEnd - group.start < 1 / steps - EPSILON;
      if (lengthened) {
        snappedEnd = group.start + 1 / steps;
      }
      const error = Math.abs(snappedEnd - end);
      if (!best || error < best.error - EPSILON) {
        best = { end: snappedEnd, steps, error, lengthened };
      }
    }
    counts.lengthened += best.lengthened ? 1 : 0;
    let pitches = [...group.pitches].sort((a, b) => a - b);
    if (pitches.length > MAX_CHORD_NOTES) {
      counts.trimmed++;
      pitches = pitches.slice(0, MAX_CHORD_NOTES);
    }
    return { start: group.start, end: best.end, steps: best.steps, pitches, velocity: group.velocity };
  });
  const kept = cutOverlaps(chords, counts);
  reportCounts(counts, false, report);
  if (counts.trimmed > 0) {
    report.push(`${counts.trimmed} chords had more than ${MAX_CHORD_NOTES} notes, and keep the lowest ${MAX_CHORD_NOTES}.`);
  }
  const distinct = new Set(kept.map((chord) => chord.pitches.join(' '))).size;
  if (distinct > 32) {
    report.push(`${distinct} different chords: the game splits the part into sections of 32.`);
  }
  return kept.map((chord) => withVelocity({
    at: round(chord.start),
    length: round(chord.end - chord.start),
    notes: chord.pitches.map((pitch) => noteName(pitch, flats)),
  }, chord.velocity));
}

function convertDrumPart(notes, report, kit) {
  const dropped = new Map();
  let collided = 0;
  let close = 0;
  const hits = [];
  for (const note of notes) {
    const button = drumButtonFor(kit, note.pitch);
    if (button === undefined) {
      dropped.set(note.pitch, (dropped.get(note.pitch) ?? 0) + 1);
      continue;
    }
    // A sound on a button in each group, as a brush swirl may be, can
    // play on the other where the first is taken.
    const other = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].find((b) => b !== button && kit.buttons[b].sound === kit.buttons[button].sound);
    hits.push({ at: snapMoment(note.start), button, other, velocity: note.velocity, group: drumGroup(button) });
  }
  // At each moment, sounds with one button take theirs first.
  hits.sort((a, b) => a.at - b.at || (a.other !== undefined) - (b.other !== undefined)
    || DRUM_PRIORITY.indexOf(a.button) - DRUM_PRIORITY.indexOf(b.button));
  const kept = [];
  const last = { A: null, B: null };
  for (const hit of hits) {
    const taken = (group) => last[group] && Math.abs(last[group].at - hit.at) < EPSILON;
    if (hit.other !== undefined && taken(hit.group) && !taken(drumGroup(hit.other))) {
      hit.button = hit.other;
      hit.group = drumGroup(hit.other);
    }
    const previous = last[hit.group];
    if (previous && Math.abs(previous.at - hit.at) < EPSILON) {
      // The same moment: the first in priority order stays, and the louder
      // velocity carries over.
      if (hit.button !== previous.button) {
        collided++;
      }
      previous.velocity = Math.max(previous.velocity, hit.velocity);
      continue;
    }
    if (previous && hit.at - previous.at < SIXTEENTH - EPSILON) {
      close++;
      continue;
    }
    kept.push(hit);
    last[hit.group] = hit;
  }
  if (dropped.size > 0) {
    const list = [...dropped].map(([pitch, count]) => `${count} of note ${pitch}`).join(', ');
    report.push(`Drum sounds with no button were dropped: ${list}.`);
  }
  if (collided > 0) {
    report.push(`${collided} hits were dropped where two sounds of one group fell together.`);
  }
  if (close > 0) {
    report.push(`${close} hits closer than a sixteenth note to the one before in their group were dropped.`);
  }
  return kept.map((hit) => withVelocity({ at: round(hit.at), button: hit.button }, hit.velocity));
}

function withVelocity(event, midiVelocity) {
  const velocity = velocityOf(midiVelocity);
  return Math.abs(velocity - DEFAULT_VELOCITY) < EPSILON ? event : { ...event, velocity };
}

function reportCounts(counts, bottom, report) {
  if (counts.lengthened > 0) {
    report.push(`${counts.lengthened} notes shorter than their grid allows were lengthened.`);
  }
  if (counts.together > 0) {
    report.push(`${counts.together} notes starting with another were dropped, keeping the ${bottom ? 'bottom' : 'top'} one.`);
  }
  if (counts.cut > 0) {
    report.push(`${counts.cut} notes were cut where the next begins.`);
  }
  if (counts.merged > 0) {
    report.push(`${counts.merged} notes left with no length were merged into the next.`);
  }
}

// Converts `midi`, as readMidi gives it. `options` are { title, composer,
// do, parts }, where `do` is Do's letter, such as "Bb", when the file has
// no key signature, and each part is { kind, source: { track, channel },
// sound, melody }, with track and channel from 0, channel and sound
// optional, and `melody` true for the one scale part that is the song's
// melody, if any. Returns { song, report }, where report has the song's
// messages under `song` and each part's under its label, such as "Piano
// 2".
export function convertMidi(midi, options) {
  const songReport = [];
  const { beatsPerBar, offset } = timeSignature(midi, songReport);
  const beatOf = (tick) => tick / midi.division + offset;
  const { tempo, changes } = tempos(midi, beatOf, songReport);

  const key = midi.keySignatures[0];
  let doLetter = options.do;
  if (!doLetter && key) {
    doLetter = MAJOR_KEYS[key.sharps];
    songReport.push(`Do is ${doLetter}, from the key signature${key.minor ? ', the relative major of the minor key' : ''}.`);
  }
  if (midi.keySignatures.length > 1 && !options.do) {
    songReport.push(`The key signature changes ${midi.keySignatures.length - 1} times. Do stays ${doLetter}: shifts may need placing by hand.`);
  }
  // With no key signature and none given, Do is chosen from the notes of
  // the scale parts, as for a song written with no scale positions.
  const scaleSpecs = options.parts.filter((spec) => spec.kind === 'scale');
  if (!doLetter && scaleSpecs.length > 0) {
    const parts = scaleSpecs.map((spec) => ({
      notes: sourceEvents(midi, spec.source).notes.map((note) => ({
        midi: note.pitch,
        ticks: beatOf(note.start) * 12,
        end: beatOf(note.end) * 12,
      })),
    }));
    doLetter = chooseDo(parts);
    songReport.push(`The file has no key signature, so Do is ${doLetter}, chosen from the notes.`);
  }
  const flats = doLetter ? doLetter.includes('b') || doLetter === 'F' : (key?.sharps ?? 0) < 0;

  if (options.parts.filter((spec) => spec.melody).length > 1) {
    fail('Only one part can be the melody.');
  }
  const sources = options.parts.map((spec, index) => {
    const source = sourceEvents(midi, spec.source);
    if (source.notes.length === 0) {
      fail(`Part ${index + 1} has no notes in its source.`);
    }
    return { spec, source, curve: volumeCurve(source.controllers) };
  });
  // The mix sets the balance between parts by their loudest moments, with
  // the loudest part at 1.
  const peaks = sources.map(({ curve }) => Math.max(...curve.map((point) => point.value)));
  const loudest = Math.max(...peaks);

  const partReports = [];
  const parts = sources.map(({ spec, source, curve }, index) => {
    const partReport = [];
    partReports.push(partReport);
    const label = `Part ${index + 1}`;
    if (!['scale', 'chords', 'drums'].includes(spec.kind)) {
      fail(`${label}: the kind must be scale, chords or drums.`);
    }
    if (spec.melody && spec.kind !== 'scale') {
      fail(`${label}: only a part of single notes can be the melody.`);
    }
    const notes = source.notes.map((note) => ({
      start: beatOf(note.start),
      end: beatOf(note.end),
      pitch: note.pitch,
      velocity: note.velocity,
    }));
    const part = { buttons: spec.kind };
    if (spec.melody) {
      part.melody = true;
    }
    // An instrument given must be one for the part's kind: a drum kit for
    // a drums part.
    if (spec.sound) {
      const names = instrumentsFor(spec.kind).map((instrument) => instrument.name);
      if (!names.includes(spec.sound)) {
        fail(`${label}: "${spec.sound}" is not ${spec.kind === 'drums' ? 'a drum kit' : 'an instrument'}. ${spec.kind === 'drums' ? 'The kits are' : 'The instruments are'} ${names.join(', ')}.`);
      }
      part.sound = spec.sound;
    }
    if (spec.kind !== 'drums') {
      const program = source.programs.find((change) => change.tick <= source.notes[0].start) ?? source.programs[0];
      if (spec.sound) {
        // Given above.
      } else if (program) {
        const instrument = instrumentForProgram(program.program);
        part.sound = instrument ?? DEFAULT_INSTRUMENTS[spec.kind];
        partReport.push(instrument
          ? `Program ${program.program} plays as "${part.sound}".`
          : `Program ${program.program} is like none of the instruments, so the part plays "${part.sound}".`);
      } else {
        part.sound = DEFAULT_INSTRUMENTS[spec.kind];
      }
      if (source.programs.length > 1) {
        partReport.push('Instrument changes during the song are ignored.');
      }
    }
    if (spec.kind === 'drums' && !spec.sound) {
      // A kit whose program is the part's plays it, as the game writes
      // each kit's program; otherwise the default kit, left unwritten.
      const program = source.programs.find((change) => change.tick <= source.notes[0].start) ?? source.programs[0];
      const kit = program ? instrumentsFor('drums').find((instrument) => instrument.program === program.program) : null;
      if (kit && kit.name !== DEFAULT_INSTRUMENTS.drums) {
        part.sound = kit.name;
        partReport.push(`Program ${program.program} plays as "${part.sound}".`);
      }
    }
    if (spec.kind === 'drums' && source.notes.some((note) => note.channel !== DRUM_CHANNEL)) {
      partReport.push('Some notes are not on channel 10, and are read as General MIDI drums anyway.');
    }
    const mixVolume = loudest > 0 ? round(peaks[index] / loudest, 2) : 1;
    if (mixVolume < 1) {
      part.mix = { volume: mixVolume };
    }
    let events;
    if (spec.kind === 'scale') {
      events = convertScalePart(notes, { ...spec, sound: part.sound }, doLetter, partReport);
    } else if (spec.kind === 'chords') {
      events = convertChordPart(notes, flats, partReport);
    } else {
      events = convertDrumPart(notes, partReport, kitNamed(part.sound ?? DEFAULT_INSTRUMENTS.drums));
    }
    const volumes = volumeChanges(curve, beatOf, peaks[index]);
    if (volumes.dropped > 0) {
      partReport.push(`${volumes.dropped} volume changes were dropped: too small to hear, or closer than a sixteenth note to the one before.`);
    }
    // Do events come first at a moment, then volume changes, then notes.
    const order = (event) => ('do' in event ? 0 : 'volume' in event ? 1 : 2);
    part.events = [...events, ...volumes.changes].sort((a, b) => a.at - b.at || order(a) - order(b));
    return part;
  });

  const song = { format: 1, title: options.title };
  if (options.composer) {
    song.composer = options.composer;
  }
  song.tempo = tempo;
  if (changes.length > 0) {
    song.tempoChanges = changes;
  }
  song.beatsPerBar = beatsPerBar;
  song.parts = parts;
  // Each part's messages under its label, as players will see it.
  const report = { song: songReport };
  partLabels(parts).forEach(({ label }, index) => {
    report[label] = partReports[index];
  });
  return { song, report };
}

// What a person needs to choose the parts, for each channel of each track
// with notes: { track, channel } counted from 0, the track's name, the
// number of notes, the lowest and highest, the most sounding at once, the
// first program, the instrument it plays as (null for a program like none
// of them, which plays its kind's default), and whether it is the drums
// channel. Used by the command and the game's import alike.
export function midiSources(midi) {
  const sources = [];
  for (const track of midi.tracks) {
    for (const channel of track.channels) {
      const notes = track.notes.filter((note) => note.channel === channel);
      if (notes.length === 0) {
        continue;
      }
      const pitches = notes.map((note) => note.pitch);
      const program = track.programs.find((change) => change.channel === channel)?.program ?? null;
      sources.push({
        track: track.index,
        channel,
        trackName: track.name ?? '',
        notes: notes.length,
        lowest: Math.min(...pitches),
        highest: Math.max(...pitches),
        atOnce: mostAtOnce(notes),
        program,
        sound: program === null ? null : instrumentForProgram(program),
        drums: channel === DRUM_CHANNEL,
      });
    }
  }
  return sources;
}

// The kind a source most likely is: drums on the drums channel, chords
// where three or more notes often sound together, and single notes
// otherwise. A suggestion for the person choosing.
export function likelyKind(source) {
  if (source.drums) {
    return 'drums';
  }
  return source.atOnce >= 3 ? 'chords' : 'scale';
}

function mostAtOnce(notes) {
  const edges = notes.flatMap((note) => [[note.start, 1], [note.end, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let count = 0;
  let most = 0;
  for (const [, step] of edges) {
    count += step;
    most = Math.max(most, count);
  }
  return most;
}
