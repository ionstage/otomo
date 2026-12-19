// Writes song JSON as text, in the project's notation, which js/notation.js
// reads back. The notation is defined under "Composition tool" in section 9
// of docs/design.md. Scale positions are always written out, so the text
// keeps giving the same JSON if the arrangement weights change. Pure, so
// it can be tested.

import { chordName } from './chords.js';
import { drumGroup, kitNamed } from './drums.js';
import { DEFAULT_INSTRUMENTS } from './instruments.js';
import { positionName, positionText } from './notation.js';
import { buttonMidi, buttonPitchName, scalePosition } from './pitch.js';

const TICKS = 12;
const BARS_PER_LINE = 4;
// The ways a beat can be split, simplest first: the size of each item in
// ticks, for 1, 2, 4 and 3 items.
const SPLITS = [12, 6, 3, 4];

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const LETTER_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export class WriteError extends Error {}

function ticksOf(beats) {
  return Math.round(beats * TICKS);
}

// A level from 0 to 1 as the text's, from 0 to 100.
function level(value) {
  return String(Math.round(value * 100 * 1000) / 1000);
}

// Writes `song`, song JSON that resolveSong accepts. Throws a WriteError
// for a beat the notation cannot split, which only a hand-written song
// mixing sixteenth notes and triplets inside one beat can have.
export function writeSong(song) {
  const bpb = song.beatsPerBar;
  const lines = [`title: ${song.title}`];
  if (song.composer) {
    lines.push(`composer: ${song.composer}`);
  }
  lines.push(`tempo: ${song.tempo}`, `time: ${bpb}/4`);
  if (song.tempoChanges?.length) {
    lines.push('tempo changes:');
    for (const change of song.tempoChanges) {
      lines.push(`  ${positionName(ticksOf(change.at), bpb)}: ${change.tempo}`);
    }
  }
  song.parts.forEach((part, index) => {
    lines.push('', ...writePart(part, bpb, `Part ${index + 1}`));
  });
  return `${lines.join('\n')}\n`;
}

// A part's heading names its instrument, and says when it is the melody:
// "part: flute, melody". A drums part's kit is written only when it names
// one. `label` names the part in a WriteError.
function writePart(part, bpb, label) {
  const sound = part.buttons === 'drums' ? part.sound : part.sound ?? DEFAULT_INSTRUMENTS[part.buttons];
  const heading = [sound ?? '', ...(part.melody ? ['melody'] : [])].join(', ');
  const lines = [`part: ${heading}`.trimEnd()];
  for (const name of ['volume', 'pan', 'reverb']) {
    if (part.mix?.[name] !== undefined) {
      lines.push(`${name}: ${level(part.mix[name])}`);
    }
  }
  const volumes = part.events.filter((event) => 'volume' in event);
  if (volumes.length > 0) {
    lines.push('volume changes:');
    for (const event of volumes) {
      lines.push(`  ${positionName(ticksOf(event.at), bpb)}: ${level(event.volume)}`);
    }
  }
  const positions = part.events.filter((event) => 'do' in event);
  if (positions.length > 0) {
    lines.push('positions:');
    for (const event of positions) {
      lines.push(`  ${positionName(ticksOf(event.at), bpb)}: ${positionText(event)}`);
    }
  }
  const notes = part.events.filter((event) => !('do' in event) && !('volume' in event));
  if (part.buttons === 'drums') {
    lines.push(...writeDrums(label, notes, bpb, sound));
  } else if (part.buttons === 'chords') {
    lines.push(...writeChords(label, notes, bpb));
  } else {
    lines.push(...writeScale(label, part.events, notes, bpb));
  }
  return lines;
}

// A note's velocity after @, or nothing for the default.
function withVelocity(text, event) {
  return event.velocity === undefined ? text : `${text}@${level(event.velocity)}`;
}

// The name of the note a scale part plays, spelled as the button is in the
// key of the position, with a sharp raising it, such as Bb to B.
function noteName(position, event) {
  const midi = buttonMidi(position, event.button, event.sharp, event.octave);
  const base = buttonPitchName(position, event.button).replace(/♯/g, '#').replace(/♭/g, 'b');
  const letterIndex = LETTERS.indexOf(base[0]);
  const alter = [...base.slice(1)].reduce((sum, sign) => sum + (sign === '#' ? 1 : -1), 0) + (event.sharp ? 1 : 0);
  if (Math.abs(alter) > 1) {
    return `${SHARP_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
  }
  const octave = (midi - LETTER_SEMITONES[letterIndex] - alter) / 12 - 1;
  return `${LETTERS[letterIndex]}${alter > 0 ? '#' : alter < 0 ? 'b' : ''}${octave}`;
}

function writeScale(name, events, notes, bpb) {
  let position = null;
  const items = [];
  for (const event of events) {
    if ('do' in event) {
      position = scalePosition(event.do, event.button1 ?? event.do);
    } else if (!('volume' in event)) {
      items.push({ start: ticksOf(event.at), end: ticksOf(event.at + event.length), text: withVelocity(noteName(position, event), event) });
    }
  }
  return musicLines(name, items, bpb, '');
}

// A chord part's chords, each defined once under a name worked out from
// its notes, such as "D" or "A/C#". Two chords with one name are told
// apart as "D", "D_2" and so on, and a chord with no standard name is
// called "X1", "X2" and so on.
function writeChords(name, notes, bpb) {
  const names = new Map();
  const used = new Set();
  let unnamed = 0;
  const definitions = [];
  for (const event of notes) {
    const key = event.notes.join(' ');
    if (names.has(key)) {
      continue;
    }
    const base = chordName(event.notes)?.replace(/♯/g, '#').replace(/♭/g, 'b') ?? null;
    let chord = base ?? `X${++unnamed}`;
    for (let n = 2; used.has(chord); n++) {
      chord = `${base}_${n}`;
    }
    used.add(chord);
    names.set(key, chord);
    definitions.push(`${chord} = ${key}`);
  }
  const items = notes.map((event) => ({
    start: ticksOf(event.at),
    end: ticksOf(event.at + event.length),
    text: withVelocity(names.get(event.notes.join(' ')), event),
  }));
  return [...definitions, ...musicLines(name, items, bpb, '')];
}

// A drums part's hits, by the names of its kit's sounds.
function writeDrums(name, notes, bpb, kitName) {
  const kit = kitNamed(kitName);
  const groups = { A: [], B: [] };
  for (const event of notes) {
    const start = ticksOf(event.at);
    groups[drumGroup(event.button)].push({ start, end: start, text: withVelocity(kit.buttons[event.button].code, event) });
  }
  const bars = barCount(notes.map((event) => ticksOf(event.at) + 1), bpb);
  const written = Object.fromEntries(
    Object.entries(groups)
      .filter(([, items]) => items.length > 0)
      .map(([group, items]) => [group, musicLines(name, items, bpb, `${group} `, bars)]),
  );
  // A and B lines take turns, a line of each for the same bars.
  const lines = [];
  const count = Math.max(...Object.values(written).map((groupLines) => groupLines.length));
  for (let i = 0; i < count; i++) {
    for (const group of ['A', 'B']) {
      if (written[group]) {
        lines.push(written[group][i]);
      }
    }
  }
  return lines;
}

function barCount(ends, bpb) {
  return Math.max(1, Math.ceil(Math.max(...ends) / (bpb * TICKS)));
}

// Lines of music for single notes, each { start, end, text } with start
// and end in ticks, twelve to a beat. `name` says whose music it is in a
// WriteError, thrown for a beat mixing sixteenth notes and triplets.
export function writeMusic(name, items, bpb) {
  return musicLines(name, items, bpb, '');
}

// Lines of music for `items`, each { start, end, text } in ticks, in
// order, with `end` equal to `start` for a drum hit. Each beat is split as
// simply as its notes allow.
function musicLines(name, items, bpb, prefix, bars = barCount(items.map((item) => item.end || item.start + 1), bpb)) {
  const barTexts = writeBars(name, items, bpb, bars);
  const lines = [];
  for (let i = 0; i < barTexts.length; i += BARS_PER_LINE) {
    lines.push(`${prefix}| ${barTexts.slice(i, i + BARS_PER_LINE).join(' | ')} |`);
  }
  return lines;
}

// The text of each of `bars` bars of `items`, as musicLines takes them,
// each the bar's cells without its | signs. Throws a WriteError for a beat
// mixing sixteenth notes and triplets.
export function writeBars(name, items, bpb, bars) {
  const barTexts = [];
  let next = 0;
  let held = null;
  for (let bar = 0; bar < bars; bar++) {
    const cells = [];
    for (let beat = 0; beat < bpb; beat++) {
      const beatStart = (bar * bpb + beat) * TICKS;
      const beatEnd = beatStart + TICKS;
      // The moments in the beat where something starts or a note ends.
      const moments = new Set();
      for (let i = next; i < items.length && items[i].start < beatEnd; i++) {
        moments.add(items[i].start - beatStart);
        if (items[i].end < beatEnd) {
          moments.add(items[i].end - beatStart);
        }
      }
      if (held && held.end > beatStart && held.end < beatEnd) {
        moments.add(held.end - beatStart);
      }
      const size = SPLITS.find((step) => [...moments].every((moment) => moment % step === 0));
      if (size === undefined) {
        throw new WriteError(`${name}, at ${positionName(beatStart, bpb)}, mixes sixteenth notes and triplets in one beat, which the text cannot write.`);
      }
      const parts = [];
      for (let at = beatStart; at < beatEnd; at += size) {
        if (next < items.length && items[next].start === at) {
          held = items[next++];
          parts.push(held.text);
        } else if (held && held.end > at) {
          parts.push('-');
        } else {
          held = null;
          parts.push('.');
        }
      }
      cells.push(parts.length === 1 ? parts[0] : `[${parts.join(' ')}]`);
    }
    barTexts.push(cells.join(' '));
  }
  return barTexts;
}
