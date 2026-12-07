// Tools for the selected text on the composition page, which would be
// awkward to do by typing: moving pitches by a semitone, and lengthening,
// shortening or moving notes by a sixteenth. See "The page's tools" under
// "Composition tool" in section 9 of docs/design.md. Each takes the text and
// the selection, and returns the text to put in place of a span of it,
// { from, to, insert }, and the selection after, { select }, or { error }
// in words for the person. Pure, so it can be tested.

import { noteName } from './convert.js';
import { mapText } from './notation-map.js';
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
