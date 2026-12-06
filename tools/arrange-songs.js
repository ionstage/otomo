// Re-arranges the songs by the rules in "Scale position" in section 2 of
// docs/design.md, keeping every note's pitch and timing.
//
//   node tools/arrange-songs.js [--write] [ode-to-joy.json ...]
//
// Without --write it only reports, for each part, the current and the new
// counts. File names are in songs/, and without any it takes every song in
// songs/index.json. Each part keeps the key of its first `do` event. A part
// with more than one `do` event is left alone, since shifts are placed by
// hand. Chord and drums parts are left alone too, and each chord part's
// count of chords and of presses that need a modifier is reported.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolveSong } from '../js/song.js';
import { arrangePart, measure } from '../js/arrange.js';

const songsDir = new URL('../songs/', import.meta.url);

// One event per line, as the song files are written.
export function formatSong(data) {
  const event = (e) => `{${Object.entries(e).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(', ')}}`;
  const text = JSON.stringify(data, null, 2).replace(
    /"events": \[[\s\S]*?\n {6}\]/g,
    (block) => `"events": [\n${JSON.parse(`{${block}}`).events.map((e) => `        ${event(e)}`).join(',\n')}\n      ]`,
  );
  // Tempo changes are one to a line too.
  const withTempo = text.replace(
    /"tempoChanges": \[[\s\S]*?\n {2}\]/,
    (block) => `"tempoChanges": [\n${JSON.parse(`{${block}}`).tempoChanges.map((e) => `    ${event(e)}`).join(',\n')}\n  ]`,
  );
  // A part's mix is on one line.
  const withMix = withTempo.replace(
    /"mix": \{[\s\S]*?\n {6}\}/g,
    (block) => `"mix": ${event(JSON.parse(`{${block}}`).mix)}`,
  );
  return `${withMix}\n`;
}

export function arrangeSong(data) {
  const song = resolveSong(data);
  const report = [];
  data.parts.forEach((part, index) => {
    const resolved = song.parts[index];
    if (resolved.buttons === 'chords') {
      report.push({ name: part.name, chords: chordCounts(resolved), skipped: 'it is a chord part' });
      return;
    }
    if (resolved.buttons !== 'scale') {
      report.push({ name: part.name, skipped: `it is a ${resolved.buttons} part` });
      return;
    }
    const before = measure(resolved.notes);
    if (resolved.positions.length > 1) {
      report.push({ name: part.name, before, skipped: 'it has shifts' });
      return;
    }
    const doLetter = resolved.positions[0].doName.replace(/-?\d+$/, '');
    const arranged = arrangePart(resolved.notes.map((note) => note.midi), doLetter);
    // The Do event and each note are rewritten in place. A note keeps its
    // velocity, and volume changes stay as they are.
    let next = 0;
    part.events = part.events.map((source) => {
      if ('volume' in source) {
        return source;
      }
      if ('do' in source) {
        return { at: 0, ...arranged.doEvent };
      }
      const way = arranged.notes[next++];
      const e = { at: source.at, length: source.length, button: way.button };
      if (way.sharp) {
        e.sharp = true;
      }
      if (way.octave) {
        e.octave = true;
      }
      if ('velocity' in source) {
        e.velocity = source.velocity;
      }
      return e;
    });
    report.push({ name: part.name, before, after: arranged.counts, doEvent: arranged.doEvent });
  });
  return report;
}

export function chordCounts(part) {
  return {
    chords: new Set(part.notes.map((note) => note.chord.key)).size,
    sections: part.sections.length,
    modifierPresses: part.notes.filter((note) => note.sharp || note.octave).length,
  };
}

function describe(counts) {
  return `↑ holds ${counts.octaveHolds}, ↑ notes ${counts.octaveNotes}, ♯ ${counts.sharps}, wide jumps ${counts.wideJumps}`;
}

function main(args) {
  const write = args.includes('--write');
  const named = args.filter((arg) => arg !== '--write');
  const files = named.length > 0 ? named : JSON.parse(readFileSync(new URL('index.json', songsDir), 'utf8'));
  for (const file of files) {
    const url = new URL(file, songsDir);
    const data = JSON.parse(readFileSync(url, 'utf8'));
    const before = formatSong(data);
    const report = arrangeSong(data);
    console.log(file);
    for (const part of report) {
      console.log(`  ${part.name}`);
      if (part.chords) {
        const sections = part.chords.sections > 1 ? ` in ${part.chords.sections} sections` : '';
        console.log(`    chords ${part.chords.chords}${sections}, presses with a modifier ${part.chords.modifierPresses}`);
      } else if (part.before) {
        console.log(`    now: ${describe(part.before)}`);
      }
      console.log(part.skipped ? `    left alone: ${part.skipped}` : `    new: ${describe(part.after)}  ${JSON.stringify(part.doEvent)}`);
    }
    const after = formatSong(data);
    if (after === before) {
      console.log('  no change');
    } else if (write) {
      writeFileSync(url, after);
      console.log('  written');
    } else {
      console.log('  would change: run with --write to save');
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
