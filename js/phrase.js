// A recorded phrase as lines of music for a part: the notes found in the
// recording (pitch-detect.js), placed on the beats (beats.js), snapped to
// the grid and written in the notation. See "Recording a phrase" under
// "Composition tool" in section 9 of docs/design.md. Pure, so it can be
// tested.

import { beatAt, tempoOf } from './beats.js';
import { cutOverlaps, noteName, snapNote } from './convert.js';
import { WriteError, writeMusic } from './notation-write.js';

const TICKS = 12;
// A gap shorter than this, in beats, between a note and the next is no
// rest.
const JOIN_GAP = 0.15;

// The notes `notes`, each { start, end, midi } in seconds, on `beats`, the
// beat times, as lines of music in `bpb` beats to a bar. The beat at index
// `origin` is the first beat of a bar, as the first tap is. The phrase
// starts at the bar holding its first note, which is bar 1. Notes are
// spelled with sharps, or flats when `flats`. `offset` moves every note by
// that many sixteenth notes, later or, below 0, earlier, to set where the
// phrase falls in the bar.
//
// Returns { lines, tempo, changes, snapped }: the tempo the beats give,
// with its changes, as tempoOf, and whether every note had to be put on
// sixteenth notes, as when one beat mixed sixteenths and triplets, which
// the notation cannot write.
export function phraseText(notes, beats, { bpb = 4, origin = 0, flats = false, offset = 0 } = {}) {
  const moved = offset / 4;
  const placed = notes
    .map((note) => ({
      start: beatAt(beats, note.start, origin) + moved,
      end: beatAt(beats, note.end, origin) + moved,
      midi: note.midi,
    }))
    .sort((a, b) => a.start - b.start);
  const { tempo, changes } = tempoOf(beats, origin);
  if (placed.length === 0) {
    return { lines: [], tempo, changes, snapped: false };
  }
  // Whole bars before the phrase's first note are left out, and a note
  // before the first tap moves the phrase a bar on. A note just before a
  // bar's start, within half a sixteenth, as a person often plays the
  // first note a little early, is in that bar.
  const shift = Math.floor((placed[0].start + 0.125) / bpb) * bpb;
  for (const note of placed) {
    note.start -= shift;
    note.end -= shift;
  }
  // A note found ending just before the next begins lasts until it, as
  // notes played one after another do. Its early end would otherwise pull
  // short notes onto the wrong grid. A longer gap is a rest.
  placed.forEach((note, i) => {
    const next = placed[i + 1];
    if (next && next.start > note.end && next.start - note.end < JOIN_GAP) {
      note.end = next.start;
    }
  });
  const write = (sixteenthsOnly) => {
    const snapped = placed.map((note) => {
      const span = sixteenthsOnly
        ? onSixteenths(note.start, note.end)
        : snapNote(note.start, note.end);
      return { ...span, midi: note.midi };
    });
    const kept = cutOverlaps(snapped, { cut: 0, merged: 0 });
    const items = kept.map((note) => ({
      start: Math.round(note.start * TICKS),
      end: Math.round(note.end * TICKS),
      text: noteName(note.midi, flats),
    }));
    return writeMusic('The recording', items, bpb);
  };
  try {
    return { lines: write(false), tempo, changes, snapped: false };
  } catch (error) {
    if (!(error instanceof WriteError)) {
      throw error;
    }
    return { lines: write(true), tempo, changes, snapped: true };
  }
}

// A note's start and end on the sixteenth-note grid, at least a sixteenth
// long.
function onSixteenths(start, end) {
  const snappedStart = Math.round(start * 4) / 4;
  const snappedEnd = Math.max(snappedStart + 0.25, Math.round(end * 4) / 4);
  return { start: snappedStart, end: snappedEnd, steps: 4, lengthened: false };
}

// The notes `notes`, each { start, end, midi, level } in seconds, as one
// line, a note at a time, for a model that hears several notes at once,
// such as an instrument's octave or a note ringing on. A note is dropped
// where more than half of it lies under stronger notes, which are taken
// first. The notes kept are in order of start.
export function singleLine(notes) {
  const kept = [];
  for (const note of [...notes].sort((a, b) => b.level - a.level)) {
    const length = note.end - note.start;
    const covered = kept.reduce((sum, other) => sum + Math.max(0, Math.min(note.end, other.end) - Math.max(note.start, other.start)), 0);
    if (length > 0 && covered <= length / 2) {
      kept.push(note);
    }
  }
  return kept.sort((a, b) => a.start - b.start);
}
