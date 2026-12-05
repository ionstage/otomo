// Reads a Standard MIDI File, format 0 or 1, into plain data for the
// converter (see "MIDI conversion" in section 9 of docs/design.md). Only
// what the conversion uses is kept: notes with their velocity, tempo, time
// signature, key signature, program changes and controllers 7 (volume) and
// 11 (expression). Everything else, such as pitch bend, the sustain pedal
// and stereo position, is skipped. Times are in ticks, `division` to a
// quarter note. No DOM here, so that the composition tool can reuse it.

export class MidiError extends Error {}

// The controllers kept: channel volume and expression.
const KEPT_CONTROLLERS = [7, 11];

function fail(message) {
  throw new MidiError(message);
}

// Reads bytes from `data`, a Uint8Array, keeping its place.
class Reader {
  constructor(data, start = 0, end = data.length) {
    this.data = data;
    this.position = start;
    this.end = end;
  }

  get done() {
    return this.position >= this.end;
  }

  byte() {
    if (this.position >= this.end) {
      fail('The file ends in the middle of an event.');
    }
    return this.data[this.position++];
  }

  bytes(length) {
    if (this.position + length > this.end) {
      fail('The file ends in the middle of an event.');
    }
    const bytes = this.data.subarray(this.position, this.position + length);
    this.position += length;
    return bytes;
  }

  uint(length) {
    let value = 0;
    for (let i = 0; i < length; i++) {
      value = value * 256 + this.byte();
    }
    return value;
  }

  text(length) {
    return String.fromCharCode(...this.bytes(length));
  }

  // A variable-length quantity: seven bits a byte, with the top bit set on
  // every byte but the last. At most four bytes.
  vlq() {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const byte = this.byte();
      value = value * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) {
        return value;
      }
    }
    fail('A length or time is longer than four bytes.');
  }
}

// Reads the file in `bytes`, an ArrayBuffer or Uint8Array. Returns
// { format, division, tracks, tempos, timeSignatures, keySignatures,
// warnings }. Each track is { index, name, notes, programs, controllers,
// channels }, where a note is { channel, pitch, velocity, start, end }, with
// channels from 0 to 15 and velocity from 1 to 127. Tempos, time and key
// signatures are taken from every track, as format 1 keeps them in the
// first, and sorted by tick.
export function readMidi(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const reader = new Reader(data);
  if (data.length < 14 || reader.text(4) !== 'MThd') {
    fail('This is not a Standard MIDI File.');
  }
  const headerLength = reader.uint(4);
  if (headerLength < 6) {
    fail('The file header is too short.');
  }
  const header = new Reader(data, reader.position, reader.position + headerLength);
  const format = header.uint(2);
  const trackCount = header.uint(2);
  const division = header.uint(2);
  reader.position += headerLength;
  if (format === 2) {
    fail('Format 2 files, with separate songs in each track, are not supported.');
  }
  if (format !== 0 && format !== 1) {
    fail(`Unknown MIDI file format ${format}.`);
  }
  if (division & 0x8000) {
    fail('Files timed in SMPTE frames are not supported, only in beats.');
  }
  if (division === 0) {
    fail('The file has no ticks per quarter note.');
  }

  const result = { format, division, tracks: [], tempos: [], timeSignatures: [], keySignatures: [], warnings: [] };
  while (!reader.done && result.tracks.length < trackCount) {
    if (reader.end - reader.position < 8) {
      fail('The file ends in the middle of a chunk.');
    }
    const type = reader.text(4);
    const length = reader.uint(4);
    if (reader.position + length > reader.end) {
      fail('The file ends in the middle of a chunk.');
    }
    // Chunks of other types may be skipped, as the standard says.
    if (type === 'MTrk') {
      result.tracks.push(readTrack(new Reader(data, reader.position, reader.position + length), result.tracks.length, result));
    }
    reader.position += length;
  }
  if (result.tracks.length < trackCount) {
    result.warnings.push(`The file says it has ${trackCount} tracks but has ${result.tracks.length}.`);
  }
  for (const list of [result.tempos, result.timeSignatures, result.keySignatures]) {
    list.sort((a, b) => a.tick - b.tick);
  }
  return result;
}

function readTrack(reader, index, result) {
  const track = { index, name: '', notes: [], programs: [], controllers: [], channels: [] };
  // Notes waiting for their end, by channel and pitch, oldest first.
  const open = new Map();
  const channels = new Set();
  let tick = 0;
  let status = 0;
  let ended = false;
  while (!reader.done && !ended) {
    tick += reader.vlq();
    let first = reader.byte();
    if (first >= 0x80) {
      // Running status carries over channel messages only.
      if (first < 0xf0) {
        status = first;
      }
      if (first >= 0xf0) {
        ended = readSystem(reader, first, tick, track, result);
        continue;
      }
      first = reader.byte();
    } else if (status === 0) {
      fail(`Track ${index + 1} has data with no status before it.`);
    }
    const kind = status & 0xf0;
    const channel = status & 0x0f;
    const second = kind === 0xc0 || kind === 0xd0 ? null : reader.byte();
    switch (kind) {
      case 0x90:
        if (second > 0) {
          const key = channel * 128 + first;
          if (!open.has(key)) {
            open.set(key, []);
          }
          open.get(key).push({ channel, pitch: first, velocity: second, start: tick, end: null });
          channels.add(channel);
          break;
        }
      // A note-on with velocity 0 ends the note.
      // falls through
      case 0x80: {
        const waiting = open.get(channel * 128 + first);
        const note = waiting?.shift();
        if (note) {
          note.end = tick;
          track.notes.push(note);
        }
        break;
      }
      case 0xb0:
        if (KEPT_CONTROLLERS.includes(first)) {
          track.controllers.push({ tick, channel, controller: first, value: second });
        }
        break;
      case 0xc0:
        track.programs.push({ tick, channel, program: first });
        break;
      default:
        // Aftertouch, channel pressure and pitch bend are skipped.
        break;
    }
  }
  // A note never ended stops at the end of the track.
  let unended = 0;
  for (const waiting of open.values()) {
    for (const note of waiting) {
      note.end = tick;
      track.notes.push(note);
      unended++;
    }
  }
  if (unended > 0) {
    result.warnings.push(`Track ${index + 1}: ${unended} notes never ended, and stop at the end of the track.`);
  }
  track.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  track.channels = [...channels].sort((a, b) => a - b);
  return track;
}

// A system exclusive or meta event, after its first byte. Returns whether
// it ends the track.
function readSystem(reader, first, tick, track, result) {
  if (first === 0xf0 || first === 0xf7) {
    reader.bytes(reader.vlq());
    return false;
  }
  if (first !== 0xff) {
    fail(`Unexpected status byte ${first.toString(16)} in track ${track.index + 1}.`);
  }
  const type = reader.byte();
  const length = reader.vlq();
  const body = new Reader(reader.bytes(length));
  switch (type) {
    case 0x03:
      if (track.name === '') {
        track.name = body.text(length).trim();
      }
      break;
    case 0x2f:
      return true;
    case 0x51: {
      const microseconds = body.uint(3);
      if (microseconds > 0) {
        result.tempos.push({ tick, microsecondsPerQuarter: microseconds, tempo: 60_000_000 / microseconds });
      }
      break;
    }
    case 0x58: {
      const numerator = body.byte();
      const denominator = 2 ** body.byte();
      result.timeSignatures.push({ tick, numerator, denominator });
      break;
    }
    case 0x59: {
      const sharps = body.byte();
      // Signed: negative for flats.
      result.keySignatures.push({ tick, sharps: sharps > 127 ? sharps - 256 : sharps, minor: body.byte() === 1 });
      break;
    }
    default:
      break;
  }
  return false;
}
