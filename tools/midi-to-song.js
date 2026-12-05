// Converts a Standard MIDI File into a song, for a person to review, edit
// and play before it goes into songs/. See "MIDI conversion" in section 9
// of docs/design.md. Only convert files whose licence allows it, or that
// were made for the project.
//
//   node tools/midi-to-song.js file.mid
//     lists the file's tracks and channels.
//
//   node tools/midi-to-song.js file.mid --out song.json --title "Title"
//       --part "Melody=2:scale" --part "Drums=1/10:drums" ...
//     converts the parts named, and reports everything it changed or
//     dropped.
//
// A part is "Name=source:kind" or "Name=source:kind:sound". The source is a
// track number as listed, such as 2, or one channel of a track, such as
// 1/10. The kind is scale, chords or drums, and the sound one of the
// built-in sounds. --composer gives the composer, and --do gives Do, such
// as Bb, where the file has no key signature or should not use it.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { MidiError, readMidi } from '../js/midi.js';
import { SongError, resolveSong } from '../js/song.js';
import { formatSong } from './arrange-songs.js';
import { ConvertError, convertMidi, noteName, soundForProgram } from './convert.js';

// Parses "Name=source:kind[:sound]", with track and channel counted from 1,
// into a part for convertMidi, counted from 0.
export function parsePart(text) {
  const match = /^(.+?)=(\d+)(?:\/(\d+))?:(scale|chords|drums)(?::(\w+))?$/.exec(text);
  if (!match) {
    throw new ConvertError(`"${text}" is not a part: use "Name=track:kind" or "Name=track/channel:kind".`);
  }
  const [, name, track, channel, kind, sound] = match;
  if (channel !== undefined && (Number(channel) < 1 || Number(channel) > 16)) {
    throw new ConvertError(`"${text}": channels are 1 to 16.`);
  }
  return {
    name,
    kind,
    source: { track: Number(track) - 1, channel: channel === undefined ? null : Number(channel) - 1 },
    ...(sound ? { sound } : {}),
  };
}

export function parseArgs(args) {
  const options = { file: null, out: null, title: null, composer: null, do: null, parts: [] };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = () => {
      if (i + 1 >= args.length) {
        throw new ConvertError(`${arg} needs a value.`);
      }
      return args[++i];
    };
    switch (arg) {
      case '--out':
        options.out = value();
        break;
      case '--title':
        options.title = value();
        break;
      case '--composer':
        options.composer = value();
        break;
      case '--do':
        options.do = value();
        break;
      case '--part':
        options.parts.push(parsePart(value()));
        break;
      default:
        if (arg.startsWith('--') || options.file) {
          throw new ConvertError(`Unknown argument ${arg}.`);
        }
        options.file = arg;
    }
  }
  return options;
}

// What a person needs to choose the parts: each track's name, and each
// channel's notes, range, most notes at once and instrument.
export function listMidi(midi) {
  const lines = [`Format ${midi.format}, ${midi.division} ticks to a quarter note.`];
  const signatures = midi.timeSignatures.map((s) => `${s.numerator}/${s.denominator} at beat ${s.tick / midi.division}`);
  lines.push(`Time signature: ${signatures.join(', ') || 'none'}.`);
  const tempos = midi.tempos.map((t) => `${Math.round(t.tempo * 10) / 10} at beat ${t.tick / midi.division}`);
  lines.push(`Tempo: ${tempos.slice(0, 5).join(', ') || 'none'}${tempos.length > 5 ? `, and ${tempos.length - 5} more` : ''}.`);
  const keys = midi.keySignatures.map((k) => `${k.sharps >= 0 ? `${k.sharps} sharps` : `${-k.sharps} flats`}${k.minor ? ' minor' : ''}`);
  lines.push(`Key signature: ${keys.join(', ') || 'none'}.`);
  const flats = (midi.keySignatures[0]?.sharps ?? 0) < 0;
  for (const track of midi.tracks) {
    lines.push('', `Track ${track.index + 1}${track.name ? `: ${track.name}` : ''}`);
    if (track.notes.length === 0) {
      lines.push('  no notes');
    }
    for (const channel of track.channels) {
      const notes = track.notes.filter((note) => note.channel === channel);
      const pitches = notes.map((note) => note.pitch);
      const program = track.programs.find((change) => change.channel === channel);
      const instrument = channel === 9
        ? 'drums (channel 10)'
        : program ? `program ${program.program}, plays as "${soundForProgram(program.program)}"` : 'no program';
      lines.push(`  ${track.index + 1}/${channel + 1}: ${notes.length} notes, ${noteName(Math.min(...pitches), flats)} to ${noteName(Math.max(...pitches), flats)}, up to ${mostAtOnce(notes)} at once, ${instrument}`);
    }
  }
  return lines.join('\n');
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

function main(args) {
  const options = parseArgs(args);
  if (!options.file) {
    throw new ConvertError('Give a MIDI file: node tools/midi-to-song.js file.mid');
  }
  const midi = readMidi(readFileSync(options.file));
  for (const warning of midi.warnings) {
    console.log(`Warning: ${warning}`);
  }
  if (options.parts.length === 0) {
    console.log(listMidi(midi));
    return;
  }
  if (!options.out) {
    throw new ConvertError('Give the song file to write with --out.');
  }
  const title = options.title ?? midi.tracks[0]?.name ?? '';
  if (!title) {
    throw new ConvertError('The file has no title: give one with --title.');
  }
  const { song, report } = convertMidi(midi, { ...options, title });
  // The song must load as the game loads it.
  resolveSong(song);
  writeFileSync(options.out, formatSong(song));
  console.log(`Wrote ${options.out}.`);
  for (const [name, messages] of Object.entries(report)) {
    if (messages.length > 0) {
      console.log(`\n${name === 'song' ? 'Song' : `Part "${name}"`}:`);
      for (const message of messages) {
        console.log(`  ${message}`);
      }
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    if (error instanceof ConvertError || error instanceof MidiError || error instanceof SongError) {
      console.error(error.message);
      process.exitCode = 1;
    } else {
      throw error;
    }
  }
}
