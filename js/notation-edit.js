// Tools for the selected text on the composition page, which would be
// awkward to do by typing: moving pitches by a semitone, and lengthening,
// shortening or moving notes by a sixteenth. See "The page's tools" under
// "Composition tool" in section 9 of docs/design.md. Each takes the text and
// the selection, and returns the text to put in place of a span of it,
// { from, to, insert }, and the selection after, { select }, or { error }
// in words for the person. Pure, so it can be tested.

import { noteName } from './convert.js';
import { itemsIn, mapText } from './notation-map.js';
import { WriteError, writeBars } from './notation-write.js';
import { parseNoteName } from './pitch.js';

const NOTE = /^([A-G](?:#|b)?-?\d+)(@[\d.]+)?$/;

// The note names in `text` from `from` to `to`, each { from, to, name,
// velocity } with offsets in `text`, where a note name stands as a word:
// in a line of music of a part of single notes, or among a chord
// definition's notes. Chord names, drums and headings are left out.
function noteWords(text, map, from, to) {
  const words = [];
  for (const [index, line] of map.lines.entries()) {
    if (line.part === null || line.to < from || line.from > to) {
      continue;
    }
    const part = map.parts[line.part];
    let candidates = [];
    if (part.kind === 'scale') {
      candidates = part.items.filter((item) => item.line === index);
    } else if (part.kind === 'chords' && part.definitions.includes(index)) {
      const content = text.slice(line.from, line.to);
      const comment = content.indexOf('//');
      const body = comment < 0 ? content : content.slice(0, comment);
      const equals = body.indexOf('=');
      const pattern = /\S+/g;
      pattern.lastIndex = equals + 1;
      for (let match = pattern.exec(body); match; match = pattern.exec(body)) {
        candidates.push({ from: line.from + match.index, to: line.from + match.index + match[0].length, text: match[0] });
      }
    }
    for (const candidate of candidates) {
      const note = NOTE.exec(candidate.text);
      if (note && candidate.from >= from && candidate.to <= to) {
        words.push({ from: candidate.from, to: candidate.to, name: note[1], velocity: note[2] ?? '' });
      }
    }
  }
  return words;
}

// The selection from `from` to `to` with its notes moved `semitones` up,
// or down below 0, spelled with sharps, or flats when `flats`. Velocities
// stay as written.
export function transpose(text, from, to, semitones, { flats = false } = {}) {
  const map = mapText(text);
  const words = noteWords(text, map, from, to);
  if (words.length === 0) {
    return { error: 'There are no notes in the selection to move. Chord names and drums are left as they are.' };
  }
  let insert = '';
  let at = from;
  for (const word of words) {
    const midi = parseNoteName(word.name).midi + semitones;
    if (midi < 0 || midi > 127) {
      return { error: `${word.name} cannot go ${semitones > 0 ? 'higher' : 'lower'}.` };
    }
    insert += text.slice(at, word.from) + noteName(midi, flats) + word.velocity;
    at = word.to;
  }
  insert += text.slice(at, to);
  return { from, to, insert, select: [from, from + insert.length] };
}

// --- Lengthening and moving by sixteenths ---------------------------------------

const TICKS = 12;
const SIXTEENTH = 3;

// The notes of a lane of a part, in order: each { start, end, text,
// selected } in ticks, with `text` the note, chord or hit as written. A
// lane is a part's music, or one group of a drums part. A note is
// selected if its own item lies in the selection.
function laneNotes(items, from, to) {
  const notes = [];
  let note = null;
  for (const item of items) {
    if (item.text === '-') {
      if (note) {
        note.end = item.ticks + item.size;
      }
    } else if (item.text === '.') {
      note = null;
    } else {
      note = {
        start: item.ticks,
        end: item.ticks + item.size,
        text: item.text,
        selected: item.from >= from && item.to <= to,
      };
      notes.push(note);
    }
  }
  return notes;
}

function name(note) {
  return note.text.replace(/@.*$/, '');
}

function onSixteenths(note) {
  return note.start % SIXTEENTH === 0 && note.end % SIXTEENTH === 0;
}

// Changes the selected notes of `notes`, in place, by `change`: "longer",
// "shorter", "later" or "earlier". Returns why it cannot, or null. A note
// lengthened grows only into a rest after it, so that no note moves, and
// one with no rest after it stays as it is. A note moved into a neighbour
// shortens the neighbour. A space left behind becomes a rest. Hits have no
// length, and move only into room.
function changeNotes(notes, change, hits) {
  const selected = notes.filter((note) => note.selected);
  for (const note of selected) {
    if (!onSixteenths(note)) {
      return `${name(note)} is a triplet note, which does not move by sixteenths. Change it by hand.`;
    }
  }
  if (hits && (change === 'longer' || change === 'shorter')) {
    return 'Drum hits have no length to change.';
  }
  const shorten = (neighbour, start, end) => {
    if (!onSixteenths({ start, end })) {
      return `${name(neighbour)} is a triplet note, which does not shorten by a sixteenth. Change it by hand.`;
    }
    if (end - start < SIXTEENTH) {
      return `${name(neighbour)} would be shorter than a sixteenth.`;
    }
    neighbour.start = start;
    neighbour.end = end;
    return null;
  };
  if (change === 'longer') {
    let grown = 0;
    for (const note of selected) {
      const next = notes[notes.indexOf(note) + 1];
      if (next && next.start < note.end + SIXTEENTH) {
        continue;
      }
      note.end += SIXTEENTH;
      grown++;
    }
    if (grown === 0) {
      return 'There is no rest after the selected notes for them to grow into.';
    }
  } else if (change === 'shorter') {
    for (const note of selected) {
      if (note.end - note.start <= SIXTEENTH) {
        return `${name(note)} is already a sixteenth.`;
      }
      note.end -= SIXTEENTH;
    }
  } else if (change === 'later') {
    for (const note of [...selected].reverse()) {
      note.start += SIXTEENTH;
      note.end += SIXTEENTH;
      const next = notes[notes.indexOf(note) + 1];
      if (next && hits && next.start - note.start < SIXTEENTH) {
        return `${name(note)} would land on ${name(next)}.`;
      }
      if (next && !hits && next.start < note.end) {
        const problem = shorten(next, note.end, next.end);
        if (problem) {
          return problem;
        }
      }
    }
  } else if (change === 'earlier') {
    for (const note of selected) {
      if (note.start < SIXTEENTH) {
        return `${name(note)} is at the start, and cannot move earlier.`;
      }
      note.start -= SIXTEENTH;
      note.end -= SIXTEENTH;
      const previous = notes[notes.indexOf(note) - 1];
      if (previous && hits && note.start - previous.start < SIXTEENTH) {
        return `${name(note)} would land on ${name(previous)}.`;
      }
      if (previous && !hits && previous.end > note.start) {
        const problem = shorten(previous, previous.start, note.start);
        if (problem) {
          return problem;
        }
      }
    }
  }
  return null;
}

// The selection from `from` to `to` with its notes changed by `change`:
// "longer" or "shorter" by a sixteenth, or moved "later" or "earlier" by
// one. The lines of music changed are rewritten as the writer lays them
// out, keeping their bars and what follows their last |, and the changed
// notes are selected after.
export function changeSelection(text, from, to, change) {
  const map = mapText(text);
  const selection = itemsIn(map, from, to);
  if (!selection) {
    return { error: 'Select some music in a part.' };
  }
  const part = map.parts[selection.part];
  const hits = part.kind === 'drums';
  const lanes = hits ? ['A', 'B'] : [null];
  const bpb = map.bpb;
  const barTicks = bpb * TICKS;
  let any = false;
  const rewritten = new Map();
  for (const group of lanes) {
    const items = part.items.filter((item) => item.group === group);
    const notes = laneNotes(items, from, to);
    if (!notes.some((note) => note.selected)) {
      continue;
    }
    any = true;
    const before = notes.map((note) => ({ ...note }));
    const problem = changeNotes(notes, change, hits);
    if (problem) {
      return { error: problem };
    }
    // The bars whose notes changed.
    let low = Infinity;
    let high = -Infinity;
    notes.forEach((note, i) => {
      const old = before[i];
      if (note.start !== old.start || note.end !== old.end) {
        low = Math.min(low, note.start, old.start);
        high = Math.max(high, note.end, old.end);
      }
    });
    const lines = part.music.filter((line) => line.group === group);
    const lastLine = lines[lines.length - 1];
    const written = lastLine.firstBar + lastLine.bars;
    const end = Math.max(...notes.map((note) => (hits ? note.start + 1 : note.end)));
    const bars = Math.max(written, Math.ceil(end / barTicks));
    let barTexts;
    try {
      barTexts = writeBars(`Part ${selection.part + 1}`, notes.map((note) => ({
        start: note.start,
        end: hits ? note.start : note.end,
        text: note.text,
      })), bpb, bars);
    } catch (error) {
      if (error instanceof WriteError) {
        return { error: error.message };
      }
      throw error;
    }
    const firstBar = Math.floor(low / barTicks);
    const lastBar = Math.ceil(high / barTicks) - 1;
    for (const line of lines) {
      const extra = line === lastLine ? bars - written : 0;
      const from = line.firstBar;
      const to = line.firstBar + line.bars + extra - 1;
      if (to < firstBar || from > lastBar) {
        continue;
      }
      const body = `| ${barTexts.slice(from, to + 1).join(' | ')} |`;
      rewritten.set(line.line, { open: line.open, close: line.close, body });
    }
  }
  if (!any) {
    return { error: 'There are no notes in the selection.' };
  }
  if (rewritten.size === 0) {
    return { error: 'Nothing changed.' };
  }
  // One span from the first line rewritten to the last, with any lines
  // between kept as they are.
  const changes = [...rewritten.values()].sort((a, b) => a.open - b.open);
  const spanFrom = changes[0].open;
  const spanTo = changes[changes.length - 1].close;
  let insert = '';
  let at = spanFrom;
  for (const change of changes) {
    insert += text.slice(at, change.open) + change.body;
    at = change.close;
  }
  insert += text.slice(at, spanTo);
  // The changed notes selected again, found in the new text by their
  // starts.
  const after = text.slice(0, spanFrom) + insert + text.slice(spanTo);
  const newMap = mapText(after);
  const starts = new Set();
  for (const group of lanes) {
    const notes = laneNotes(part.items.filter((item) => item.group === group), from, to);
    const changed = notes.map((note) => ({ ...note }));
    changeNotes(changed, change, hits);
    changed.forEach((note) => {
      if (note.selected) {
        starts.add(`${group}:${note.start}`);
      }
    });
  }
  const chosen = newMap.parts[selection.part].items.filter((item) => item.text !== '-' && item.text !== '.' && starts.has(`${item.group}:${item.ticks}`));
  const select = chosen.length > 0
    ? [Math.min(...chosen.map((item) => item.from)), Math.max(...chosen.map((item) => item.to))]
    : [spanFrom, spanFrom + insert.length];
  return { from: spanFrom, to: spanTo, insert, select };
}
