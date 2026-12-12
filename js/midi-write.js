// Writes a song as a Standard MIDI File, format 1, for other programs. See
// "MIDI files" under "Composition tool" in section 9 of docs/design.md.
// Pure, so it can be tested.
//
// The first track holds the title, the time signature, the key signature
// from the first scale part's Do, and the tempo and its changes. Each part
// follows on a track of its own, named after it:
// - notes and chords with their velocity, and drum hits on channel 10 as
//   General MIDI drum notes;
// - the mix as the usual controllers: volume (7), pan (10) and the reverb
//   send (91);
// - the part's volume changes as expression (11), so that they multiply
//   with the mix volume as in the game;
// - the General MIDI program of its instrument.
// js/convert.js reads such a file back into the same notes, tempo and
// dynamics.

import { DEFAULT_INSTRUMENTS, instrumentProgram } from './instruments.js';
import { resolveSong } from './song.js';

// Ticks to a beat. Divisible by 3 and by 4, so sixteenth notes and
// triplets fall on whole ticks.
export const DIVISION = 480;

// General MIDI drum notes for the drum buttons, which the converter maps
// back to the same buttons.
export const DRUM_NOTES = { 1: 41, 2: 45, 3: 48, 4: 42, 5: 36, 6: 38, 7: 37, 8: 54, 9: 46, 0: 49 };

const DRUM_CHANNEL = 9;
// A drum hit has no length. Its note lasts a sixteenth note.
const DRUM_LENGTH = DIVISION / 4;

// Sharps (or flats, negative) in the key signature of each Do.
const KEY_SHARPS = {
  'Cb': -7, 'Gb': -6, 'Db': -5, 'Ab': -4, 'Eb': -3, 'Bb': -2, 'F': -1, 'C': 0,
  'G': 1, 'D': 2, 'A': 3, 'E': 4, 'B': 5, 'F#': 6, 'C#': 7,
};

function ticks(beats) {
  return Math.round(beats * DIVISION);
}

// A level from 0 to 1 as a controller's value.
function controller(level) {
  return Math.max(0, Math.min(127, Math.round(level * 127)));
}

function velocity(level) {
  return Math.max(1, Math.min(127, Math.round(level * 127)));
}

function variableLength(value) {
  const bytes = [value & 0x7f];
  for (let rest = value >> 7; rest > 0; rest >>= 7) {
    bytes.unshift((rest & 0x7f) | 0x80);
  }
  return bytes;
}

function text(type, value) {
  const bytes = [...new TextEncoder().encode(value)];
  return [0xff, type, ...variableLength(bytes.length), ...bytes];
}

// A track's bytes from its events, each { tick, order, data }: sorted by
// tick, with note offs before note ons at the same tick, so that a note
// ending as the next begins does not cut it.
function track(events) {
  const sorted = events
    .map((event, index) => ({ ...event, index }))
    .sort((a, b) => a.tick - b.tick || a.order - b.order || a.index - b.index);
  const bytes = [];
  let last = 0;
  for (const event of sorted) {
    bytes.push(...variableLength(event.tick - last), ...event.data);
    last = event.tick;
  }
  bytes.push(0, 0xff, 0x2f, 0);
  return [0x4d, 0x54, 0x72, 0x6b, ...u32(bytes.length), ...bytes];
}

function u32(value) {
  return [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

// Event orders at one tick: settings, then note offs, then note ons.
const SETTING = 0;
const OFF = 1;
const ON = 2;

function tempoEvent(tick, tempo) {
  const microseconds = Math.round(60_000_000 / tempo);
  return { tick, order: SETTING, data: [0xff, 0x51, 3, (microseconds >> 16) & 0xff, (microseconds >> 8) & 0xff, microseconds & 0xff] };
}

function conductor(json, song) {
  const events = [
    { tick: 0, order: SETTING, data: text(0x03, json.title) },
    // Time signature: numerator, denominator as a power of 2, 24 clocks to
    // a click, and 8 thirty-seconds to a quarter note.
    { tick: 0, order: SETTING, data: [0xff, 0x58, 4, json.beatsPerBar, 2, 24, 8] },
    tempoEvent(0, json.tempo),
  ];
  const firstDo = json.parts.find((part) => part.buttons === 'scale')?.events.find((event) => 'do' in event);
  const sharps = firstDo ? KEY_SHARPS[firstDo.do.replace(/-?\d+$/, '')] : undefined;
  if (sharps !== undefined) {
    events.push({ tick: 0, order: SETTING, data: [0xff, 0x59, 2, sharps & 0xff, 0] });
  }
  for (const change of song.tempoChanges) {
    events.push(tempoEvent(ticks(change.beat), change.tempo));
  }
  return track(events);
}

function partTrack(part, channel) {
  const status = (high) => high | channel;
  // Each track is named as players see the part, such as "Piano 2".
  const events = [{ tick: 0, order: SETTING, data: text(0x03, part.label) }];
  if (part.buttons !== 'drums') {
    // The instrument's General MIDI program, from its description.
    const program = instrumentProgram(part.sound) ?? instrumentProgram(DEFAULT_INSTRUMENTS[part.buttons]);
    events.push({ tick: 0, order: SETTING, data: [status(0xc0), program] });
  }
  events.push(
    { tick: 0, order: SETTING, data: [status(0xb0), 7, controller(part.mix.volume)] },
    { tick: 0, order: SETTING, data: [status(0xb0), 10, Math.max(0, Math.min(127, Math.round(64 + part.mix.pan * 63)))] },
    { tick: 0, order: SETTING, data: [status(0xb0), 91, controller(part.mix.reverb)] },
  );
  for (const step of part.volumes) {
    events.push({ tick: ticks(step.beat), order: SETTING, data: [status(0xb0), 11, controller(step.volume)] });
  }
  for (const note of part.notes) {
    const start = ticks(note.startBeat);
    const end = part.buttons === 'drums' ? start + DRUM_LENGTH : ticks(note.startBeat + note.lengthBeats);
    const pitches = part.buttons === 'drums' ? note.sounds.map((button) => DRUM_NOTES[button])
      : part.buttons === 'chords' ? note.midis
        : [note.midi];
    for (const pitch of pitches) {
      events.push(
        { tick: start, order: ON, data: [status(0x90), pitch, velocity(note.velocity)] },
        { tick: end, order: OFF, data: [status(0x80), pitch, 0] },
      );
    }
  }
  return track(events);
}

// The song JSON `json` as the bytes of a Standard MIDI File. Throws a
// SongError if the song does not resolve.
export function writeMidi(json) {
  const song = resolveSong(json);
  const tracks = [conductor(json, song)];
  // Channels in order, leaving out channel 10 for parts other than drums.
  let next = 0;
  for (const part of song.parts) {
    let channel = DRUM_CHANNEL;
    if (part.buttons !== 'drums') {
      if (next === DRUM_CHANNEL) {
        next++;
      }
      channel = next++ % 16;
    }
    tracks.push(partTrack(part, channel));
  }
  const header = [0x4d, 0x54, 0x68, 0x64, ...u32(6), 0, 1, 0, tracks.length, (DIVISION >> 8) & 0xff, DIVISION & 0xff];
  return Uint8Array.from([...header, ...tracks.flat()]);
}
