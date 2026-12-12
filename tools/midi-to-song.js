// Converts a Standard MIDI File into a song, for a person to review, edit
// and play before it goes into songs/. See "MIDI conversion" in section 9
// of docs/design.md. Only convert files whose licence allows it, or that
// were made for the project.
//
//   node tools/midi-to-song.js file.mid
//     lists the file's tracks and channels.
//
//   node tools/midi-to-song.js file.mid --out song.json --title "Title"
//       --part "2:scale:flute" --part "1/10:drums" --melody 2 ...
//     converts the parts given, and reports everything it changed or
//     dropped.
//
// A part is "source:kind" or "source:kind:sound". The source is a track
// number as listed, such as 2, or one channel of a track, such as 1/10.
// The kind is scale, chords or drums, and the sound one of the
// instruments in js/instrument-list.js, or a drum kit for a drums part.
// Parts have no names: players see each by its instrument. --melody gives
// the source of the part that is the song's melody, a part of single
// notes. --composer gives the composer, and --do gives Do, such as Bb,
// where the file has no key signature or should not use it.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { MidiError, readMidi } from '../js/midi.js';
import { SongError, resolveSong } from '../js/song.js';
import { formatSong } from './arrange-songs.js';
import { ConvertError, convertMidi, midiSources, noteName } from '../js/convert.js';

// Parses a source, "track" or "track/channel", counted from 1, into one
// counted from 0, or returns null.
function parseSource(text) {
  const match = /^(\d+)(?:\/(\d+))?$/.exec(text);
  if (!match) {
    return null;
  }
  const [, track, channel] = match;
  if (channel !== undefined && (Number(channel) < 1 || Number(channel) > 16)) {
    throw new ConvertError(`"${text}": channels are 1 to 16.`);
  }
  return { track: Number(track) - 1, channel: channel === undefined ? null : Number(channel) - 1 };
}

// Parses "source:kind[:sound]" into a part for convertMidi.
export function parsePart(text) {
  if (text.includes('=')) {
    throw new ConvertError(`"${text}": parts have no names now. Give the source and kind, such as "2:scale".`);
  }
  const match = /^([\d/]+):(scale|chords|drums)(?::([\w-]+))?$/.exec(text);
  const source = match ? parseSource(match[1]) : null;
  if (!source) {
    throw new ConvertError(`"${text}" is not a part: use "track:kind" or "track/channel:kind".`);
  }
  const [, , kind, sound] = match;
  return { kind, source, ...(sound ? { sound } : {}) };
}

// Marks the part from `text`, a source as a part gives it, as the melody.
function markMelody(parts, text) {
  const source = parseSource(text);
  const part = source && parts.find((each) => each.source.track === source.track && each.source.channel === source.channel);
  if (!part) {
    throw new ConvertError(`--melody ${text}: give the source of one of the parts, such as 2 or 1/10.`);
  }
  part.melody = true;
}

export function parseArgs(args) {
  const options = { file: null, out: null, title: null, composer: null, do: null, parts: [] };
  let melody = null;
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
      case '--melody':
        melody = value();
        break;
      default:
        if (arg.startsWith('--') || options.file) {
          throw new ConvertError(`Unknown argument ${arg}.`);
        }
        options.file = arg;
    }
  }
  if (melody !== null) {
    markMelody(options.parts, melody);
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
  const sources = midiSources(midi);
  for (const track of midi.tracks) {
    lines.push('', `Track ${track.index + 1}${track.name ? `: ${track.name}` : ''}`);
    const own = sources.filter((source) => source.track === track.index);
    if (own.length === 0) {
      lines.push('  no notes');
    }
    for (const source of own) {
      const instrument = source.drums
        ? 'drums (channel 10)'
        : source.program !== null ? `program ${source.program}, plays as "${source.sound}"` : 'no program';
      lines.push(`  ${source.track + 1}/${source.channel + 1}: ${source.notes} notes, ${noteName(source.lowest, flats)} to ${noteName(source.highest, flats)}, up to ${source.atOnce} at once, ${instrument}`);
    }
  }
  return lines.join('\n');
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
      console.log(`\n${name === 'song' ? 'Song' : name}:`);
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
