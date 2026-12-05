import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MidiError, readMidi } from '../js/midi.js';

// Files are built byte by byte here, so that no MIDI files of unknown
// origin are needed.

function vlq(value) {
  const bytes = [value & 0x7f];
  while ((value >>= 7) > 0) {
    bytes.unshift((value & 0x7f) | 0x80);
  }
  return bytes;
}

function uint(value, length) {
  return Array.from({ length }, (_, i) => (value >> (8 * (length - 1 - i))) & 0xff);
}

function text(string) {
  return [...string].map((char) => char.charCodeAt(0));
}

// A track from [delta, ...bytes] events, ending with end of track.
function track(events) {
  const body = events.flatMap(([delta, ...bytes]) => [...vlq(delta), ...bytes]);
  body.push(0, 0xff, 0x2f, 0);
  return [...text('MTrk'), ...uint(body.length, 4), ...body];
}

function file(format, division, tracks) {
  return new Uint8Array([...text('MThd'), ...uint(6, 4), ...uint(format, 2), ...uint(tracks.length, 2), ...uint(division, 2), ...tracks.flat()]);
}

const meta = (type, bytes) => [0xff, type, ...vlq(bytes.length), ...bytes];

test('a format 0 file gives its notes, with velocity, in ticks', () => {
  const midi = readMidi(file(0, 480, [track([
    [0, 0x90, 60, 100],
    [480, 0x80, 60, 64],
    [0, 0x90, 62, 80],
    [240, 0x80, 62, 0],
  ])]));
  assert.equal(midi.format, 0);
  assert.equal(midi.division, 480);
  assert.equal(midi.tracks.length, 1);
  assert.deepEqual(midi.tracks[0].notes, [
    { channel: 0, pitch: 60, velocity: 100, start: 0, end: 480 },
    { channel: 0, pitch: 62, velocity: 80, start: 480, end: 720 },
  ]);
  assert.deepEqual(midi.tracks[0].channels, [0]);
  assert.deepEqual(midi.warnings, []);
});

test('a note-on with velocity 0 ends a note, and running status carries over', () => {
  const midi = readMidi(file(0, 96, [track([
    [0, 0x91, 64, 90],
    // Running status: the next three are note-ons on channel 2 too.
    [96, 64, 0],
    [0, 67, 70],
    [48, 67, 0],
  ])]));
  assert.deepEqual(midi.tracks[0].notes.map((note) => [note.channel, note.pitch, note.velocity, note.start, note.end]), [
    [1, 64, 90, 0, 96],
    [1, 67, 70, 96, 144],
  ]);
});

test('format 1 gives each track, with its name, and the tempo map from the first', () => {
  const conductor = track([
    [0, ...meta(0x03, text('Conductor'))],
    [0, ...meta(0x51, uint(500000, 3))],
    [0, ...meta(0x58, [3, 2, 24, 8])],
    [0, ...meta(0x59, [0xfe, 0])],
    [1920, ...meta(0x51, uint(400000, 3))],
  ]);
  const melody = track([
    [0, ...meta(0x03, text('Melody '))],
    [0, 0xc0, 73],
    [0, 0xb0, 7, 100],
    [0, 0xb0, 64, 127],
    [0, 0xb0, 11, 90],
    [0, 0x90, 72, 100],
    [0, 0xe0, 0, 64],
    [120, 0x80, 72, 0],
  ]);
  const bass = track([[0, 0x92, 36, 110], [0, 0x99, 36, 120], [240, 0x82, 36, 0], [0, 0x89, 36, 0]]);
  const midi = readMidi(file(1, 120, [conductor, melody, bass]));
  assert.deepEqual(midi.tracks.map((t) => [t.name, t.notes.length]), [['Conductor', 0], ['Melody', 1], ['', 2]]);
  assert.deepEqual(midi.tempos, [
    { tick: 0, microsecondsPerQuarter: 500000, tempo: 120 },
    { tick: 1920, microsecondsPerQuarter: 400000, tempo: 150 },
  ]);
  assert.deepEqual(midi.timeSignatures, [{ tick: 0, numerator: 3, denominator: 4 }]);
  // Two flats: B flat major.
  assert.deepEqual(midi.keySignatures, [{ tick: 0, sharps: -2, minor: false }]);
  // Only controllers 7 and 11 are kept, and pitch bend is skipped.
  assert.deepEqual(midi.tracks[1].programs, [{ tick: 0, channel: 0, program: 73 }]);
  assert.deepEqual(midi.tracks[1].controllers, [
    { tick: 0, channel: 0, controller: 7, value: 100 },
    { tick: 0, channel: 0, controller: 11, value: 90 },
  ]);
  // A track can play on several channels, such as drums on channel 10.
  assert.deepEqual(midi.tracks[2].channels, [2, 9]);
  assert.deepEqual(midi.tracks[2].notes.map((note) => note.channel), [2, 9]);
});

test('a minor key signature and a long delta time', () => {
  const midi = readMidi(file(0, 480, [track([
    [0, ...meta(0x59, [3, 1])],
    [0, 0x90, 60, 1],
    // More than one byte of delta time.
    [100000, 0x80, 60, 0],
  ])]));
  assert.deepEqual(midi.keySignatures, [{ tick: 0, sharps: 3, minor: true }]);
  assert.equal(midi.tracks[0].notes[0].end, 100000);
});

test('the same pitch played twice before it ends pairs its ends in order', () => {
  const midi = readMidi(file(0, 480, [track([
    [0, 0x90, 60, 100],
    [120, 0x90, 60, 50],
    [120, 0x80, 60, 0],
    [120, 0x80, 60, 0],
  ])]));
  assert.deepEqual(midi.tracks[0].notes.map((note) => [note.velocity, note.start, note.end]), [[100, 0, 240], [50, 120, 360]]);
});

test('system exclusive events, other meta events and unknown chunks are skipped', () => {
  const unknown = [...text('XFIH'), ...uint(3, 4), 1, 2, 3];
  const midi = readMidi(file(0, 480, [unknown, track([
    [0, 0xf0, ...vlq(3), 0x7e, 0x7f, 0xf7],
    [0, ...meta(0x01, text('a comment'))],
    [0, ...meta(0x05, text('la'))],
    [0, 0x90, 60, 100],
    [480, 0x80, 60, 0],
  ])]));
  assert.equal(midi.tracks.length, 1);
  assert.equal(midi.tracks[0].notes.length, 1);
});

test('a note that never ends stops at the end of its track, with a warning', () => {
  const midi = readMidi(file(0, 480, [track([[0, 0x90, 60, 100], [960, 0x90, 62, 100], [0, 0x80, 62, 0]])]));
  assert.deepEqual(midi.tracks[0].notes.map((note) => [note.pitch, note.start, note.end]), [[60, 0, 960], [62, 960, 960]]);
  assert.equal(midi.warnings.length, 1);
});

test('files that cannot be read are rejected', () => {
  const invalid = [
    new Uint8Array([1, 2, 3]),
    new Uint8Array([...text('RIFF'), ...uint(6, 4), 0, 0, 0, 1, 0, 96]),
    // Format 2.
    file(2, 96, [track([])]),
    // SMPTE timing.
    file(0, 0xe728, [track([])]),
    file(0, 0, [track([])]),
    // A track that ends in the middle of a note.
    new Uint8Array([...text('MThd'), ...uint(6, 4), 0, 0, 0, 1, 0, 96, ...text('MTrk'), ...uint(3, 4), 0, 0x90, 60]),
    // Data with no status before it.
    file(0, 96, [track([[0, 60, 100]])]),
    // A chunk longer than the file.
    new Uint8Array([...text('MThd'), ...uint(6, 4), 0, 0, 0, 1, 0, 96, ...text('MTrk'), ...uint(100, 4), 0]),
  ];
  for (const bytes of invalid) {
    assert.throws(() => readMidi(bytes), MidiError, String([...bytes.slice(0, 16)]));
  }
});

test('an ArrayBuffer is read as well as bytes', () => {
  const bytes = file(0, 480, [track([[0, 0x90, 60, 100], [480, 0x80, 60, 0]])]);
  assert.equal(readMidi(bytes.buffer).tracks[0].notes.length, 1);
});
