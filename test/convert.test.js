import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveSong } from '../js/song.js';
import { ConvertError, convertMidi, snapNote, velocityOf } from '../js/convert.js';
import { parseArgs, parsePart } from '../tools/midi-to-song.js';

const DIVISION = 480;

// MIDI data as readMidi gives it, with times in beats here for clarity.
// Each note is [pitch, start, end, velocity = 100, channel = 0].
function midiWith({ tracks, tempos = [[0, 120]], signatures = [[0, 4, 4]], keys = [[0, 0, false]] }) {
  const tick = (beat) => Math.round(beat * DIVISION);
  return {
    format: 1,
    division: DIVISION,
    tempos: tempos.map(([beat, tempo]) => ({ tick: tick(beat), microsecondsPerQuarter: 60e6 / tempo, tempo })),
    timeSignatures: signatures.map(([beat, numerator, denominator]) => ({ tick: tick(beat), numerator, denominator })),
    keySignatures: keys.map(([beat, sharps, minor]) => ({ tick: tick(beat), sharps, minor })),
    warnings: [],
    tracks: tracks.map((track, index) => ({
      index,
      name: '',
      notes: track.notes.map(([pitch, start, end, velocity = 100, channel = 0]) => ({ channel, pitch, velocity, start: tick(start), end: tick(end) })),
      programs: (track.programs ?? []).map(([beat, program, channel = 0]) => ({ tick: tick(beat), channel, program })),
      controllers: (track.controllers ?? []).map(([beat, controller, value, channel = 0]) => ({ tick: tick(beat), channel, controller, value })),
      channels: [],
    })),
  };
}

function convert(midi, parts, options = {}) {
  const result = convertMidi(midi, { title: 'Test', parts, ...options });
  // Every converted song loads as the game loads it.
  resolveSong(result.song);
  return result;
}

const melody = (options = {}) => ({ kind: 'scale', source: { track: 0 }, ...options });
const notesOf = (song, index = 0) => song.parts[index].events.filter((event) => 'length' in event || 'button' in event);
const spans = (song, index = 0) => notesOf(song, index).map((event) => [event.at, event.length]);

test('a note snaps to the sixteenth or triplet grid, whichever fits it better', () => {
  assert.deepEqual(snapNote(1.02, 1.49), { start: 1, end: 1.5, steps: 4, lengthened: false });
  assert.deepEqual(snapNote(0.34, 0.66), { start: 1 / 3, end: 2 / 3, steps: 3, lengthened: false });
  // A whole beat is on both grids, and a tie goes to sixteenths.
  assert.equal(snapNote(2, 3).steps, 4);
  // Shorter than a sixteenth: lengthened to one.
  assert.deepEqual(snapNote(1, 1.05), { start: 1, end: 1.25, steps: 4, lengthened: true });
});

test('a scale part is converted with Do from the key signature and its positions arranged', () => {
  // D major: D E F# G A.
  const midi = midiWith({ keys: [[0, 2, false]], tracks: [{ notes: [[62, 0, 1], [64, 1, 2], [66, 2, 3], [67, 3, 3.5], [69, 3.5, 4]] }] });
  const { song, report } = convert(midi, [melody()]);
  assert.equal(song.parts[0].events[0].do.replace(/\d/, ''), 'D');
  assert.deepEqual(spans(song), [[0, 1], [1, 1], [2, 1], [3, 0.5], [3.5, 0.5]]);
  const resolved = resolveSong(song);
  assert.deepEqual(resolved.parts[0].notes.map((note) => note.midi), [62, 64, 66, 67, 69]);
  assert.ok(report.song.some((message) => message.includes('Do is D')));
  assert.equal(song.tempo, 120);
  assert.equal(song.beatsPerBar, 4);
});

test('a minor key takes its relative major as Do, and Do can be given', () => {
  const notes = [[57, 0, 1], [60, 1, 2]];
  const minor = convert(midiWith({ keys: [[0, 0, true]], tracks: [{ notes }] }), [melody()]);
  assert.match(minor.song.parts[0].events[0].do, /^C/);
  const given = convert(midiWith({ keys: [], tracks: [{ notes }] }), [melody()], { do: 'F' });
  assert.match(given.song.parts[0].events[0].do, /^F/);
  // With neither, Do is chosen from the notes: A and C, ending on C.
  const chosen = convert(midiWith({ keys: [], tracks: [{ notes }] }), [melody()]);
  assert.match(chosen.song.parts[0].events[0].do, /^C/);
  assert.match(chosen.report.song.join(' '), /no key signature, so Do is C, chosen from the notes/);
});

test('short notes are lengthened, or merged where they collide', () => {
  const midi = midiWith({ tracks: [{ notes: [
    [60, 0, 0.05],
    // A grace note just before the beat merges into the note on it.
    [62, 0.9, 0.95],
    [64, 1, 2],
  ] }] });
  const { song, report } = convert(midi, [melody()]);
  assert.deepEqual(spans(song), [[0, 0.25], [1, 1]]);
  const messages = report.Piano.join(' ');
  assert.match(messages, /2 notes shorter than their grid allows were lengthened/);
  assert.match(messages, /1 notes starting with another were dropped/);
});

test('an earlier note is cut where the next begins', () => {
  const midi = midiWith({ tracks: [{ notes: [[60, 0, 1.5], [62, 1, 2]] }] });
  const { song, report } = convert(midi, [melody()]);
  assert.deepEqual(spans(song), [[0, 1], [1, 1]]);
  assert.match(report.Piano.join(' '), /1 notes were cut/);
});

test('a cut on the other grid moves onto the note’s own grid', () => {
  // A triplet note cut by a note on the sixteenth after it.
  const midi = midiWith({ tracks: [{ notes: [[60, 1 / 3, 1], [62, 0.75, 1.5]] }] });
  const { song } = convert(midi, [melody()]);
  assert.deepEqual(spans(song), [[0.3333, 0.3333], [0.75, 0.75]]);
});

test('from notes played together, the top one is kept, or the bottom one for a bass part', () => {
  const notes = [[48, 0, 1], [60, 0, 1], [64, 0, 1], [50, 1, 2], [65, 1, 2]];
  const top = convert(midiWith({ tracks: [{ notes }] }), [melody()]);
  assert.deepEqual(resolveSong(top.song).parts[0].notes.map((note) => note.midi), [64, 65]);
  const bass = convert(midiWith({ tracks: [{ notes, programs: [[0, 33]] }] }), [melody()]);
  assert.equal(bass.song.parts[0].sound, 'electric-bass');
  assert.deepEqual(resolveSong(bass.song).parts[0].notes.map((note) => note.midi), [48, 50]);
});

test('a part too wide for one position shifts at the longest rest', () => {
  // Two phrases three octaves apart, with a long rest between them, and a
  // short rest within the first.
  const notes = [[48, 0, 1], [50, 1.5, 2], [52, 2, 3], [84, 5, 6], [86, 6, 7]];
  const { song, report } = convert(midiWith({ tracks: [{ notes }] }), [melody()]);
  const dos = song.parts[0].events.filter((event) => 'do' in event);
  assert.deepEqual(dos.map((event) => event.at), [0, 5]);
  assert.deepEqual(resolveSong(song).parts[0].notes.map((note) => note.midi), [48, 50, 52, 84, 86]);
  assert.match(report.Piano.join(' '), /Shifts scale position at beat 5\./);
});

test('notes starting together become a chord, and chords cut each other', () => {
  const midi = midiWith({ tracks: [{ notes: [
    [48, 0, 2], [52, 0.01, 2], [55, 0, 1.9],
    [53, 1.5, 3], [57, 1.5, 3], [60, 1.5, 3],
  ] }] });
  const { song, report } = convert(midi, [{ kind: 'chords', source: { track: 0 } }]);
  assert.deepEqual(song.parts[0].events, [
    { at: 0, length: 1.5, notes: ['C3', 'E3', 'G3'] },
    { at: 1.5, length: 1.5, notes: ['F3', 'A3', 'C4'] },
  ]);
  assert.equal(song.parts[0].sound, 'strings');
  assert.match(report.Strings.join(' '), /1 notes were cut/);
});

test('chords are spelled with flats in a flat key', () => {
  const midi = midiWith({ keys: [[0, -2, false]], tracks: [{ notes: [[58, 0, 1], [62, 0, 1], [65, 0, 1]] }] });
  const { song } = convert(midi, [{ kind: 'chords', source: { track: 0 } }]);
  assert.deepEqual(song.parts[0].events[0].notes, ['Bb3', 'D4', 'F4']);
});

test('General MIDI drums map to the ten sounds, and others are dropped', () => {
  const drums = [
    [36, 0, 0.1], [42, 0, 0.1],
    [38, 1, 1.1], [44, 1, 1.1],
    [41, 2, 2.1], [47, 2.25, 2.35], [50, 2.5, 2.6],
    [49, 3, 3.1], [51, 3.5, 3.6], [37, 3.5, 3.6],
    [39, 4, 4.1], [46, 4, 4.1], [54, 4.5, 4.6],
    // Cowbell has no button.
    [56, 5, 5.1],
  ].map((note) => [...note, 100, 9]);
  const { song, report } = convert(midiWith({ tracks: [{ notes: drums }] }), [{ kind: 'drums', source: { track: 0, channel: 9 } }]);
  assert.equal(song.parts[0].sound, undefined);
  assert.deepEqual(song.parts[0].events.map((event) => [event.at, event.button]), [
    [0, 5], [0, 4],
    [1, 6], [1, 4],
    [2, 1], [2.25, 2], [2.5, 3],
    [3, 0], [3.5, 7], [3.5, 0],
    [4, 6], [4, 9], [4.5, 8],
  ]);
  assert.match(report['Pop drums'].join(' '), /1 of note 56/);
});

test('two drum sounds of one group together keep one, and hits too close are dropped', () => {
  const drums = [
    // Kick and snare are both group B: the snare stays.
    [36, 0, 0.1], [38, 0, 0.1],
    // A hit on a sixteenth, then one that snaps to the triplet just after.
    [38, 1.25, 1.3], [38, 1.31, 1.4],
  ].map((note) => [...note, 100, 9]);
  const { song, report } = convert(midiWith({ tracks: [{ notes: drums }] }), [{ kind: 'drums', source: { track: 0 } }]);
  assert.deepEqual(song.parts[0].events.map((event) => [event.at, event.button]), [[0, 6], [1.25, 6]]);
  const messages = report['Pop drums'].join(' ');
  assert.match(messages, /1 hits were dropped where two sounds of one group fell together/);
  assert.match(messages, /1 hits closer than a sixteenth note/);
});

test('velocity is written in steps, and left out at the default', () => {
  assert.equal(velocityOf(127), 1);
  assert.equal(velocityOf(102), 0.8);
  assert.equal(velocityOf(64), 0.5);
  assert.equal(velocityOf(1), 0.05);
  const midi = midiWith({ tracks: [{ notes: [[60, 0, 1, 102], [62, 1, 2, 127], [64, 2, 3, 40]] }] });
  const { song } = convert(midi, [melody()]);
  assert.deepEqual(notesOf(song).map((event) => event.velocity), [undefined, 1, 0.3]);
});

test('a pickup bar becomes empty beats before it', () => {
  // A bar of 1/4, then 4/4.
  const midi = midiWith({ signatures: [[0, 1, 4], [1, 4, 4]], tracks: [{ notes: [[60, 0, 1], [62, 1, 2]] }] });
  const { song, report } = convert(midi, [melody()]);
  assert.equal(song.beatsPerBar, 4);
  assert.deepEqual(spans(song), [[3, 1], [4, 1]]);
  assert.match(report.song.join(' '), /pickup, with 3 empty beats/);
});

test('2/2 is written as 4/4, and 6/8 is not supported', () => {
  const notes = [[60, 0, 1]];
  const cut = convert(midiWith({ signatures: [[0, 2, 2]], tracks: [{ notes }] }), [melody()]);
  assert.equal(cut.song.beatsPerBar, 4);
  assert.match(cut.report.song.join(' '), /2\/2 is written as 4\/4/);
  assert.equal(convert(midiWith({ signatures: [[0, 3, 4]], tracks: [{ notes }] }), [melody()]).song.beatsPerBar, 3);
  for (const signature of [[0, 6, 8], [0, 12, 8], [0, 5, 4]]) {
    assert.throws(() => convertMidi(midiWith({ signatures: [signature], tracks: [{ notes }] }), { title: 'T', parts: [melody()] }), ConvertError);
  }
});

test('tempo changes are snapped and thinned', () => {
  const tempos = [
    [0, 100],
    // A slowdown in small steps: only changes of 3% or more stay.
    [8, 99], [8.5, 98], [9, 96], [9.5, 95], [10, 92.9],
    // Two in one sixteenth: the later stays.
    [12.01, 120], [12.05, 130],
  ];
  const { song, report } = convert(midiWith({ tempos, tracks: [{ notes: [[60, 0, 16]] }] }), [melody()]);
  assert.equal(song.tempo, 100);
  assert.deepEqual(song.tempoChanges, [{ at: 9, tempo: 96 }, { at: 10, tempo: 92.9 }, { at: 12, tempo: 130 }]);
  assert.match(report.song.join(' '), /4 tempo changes were dropped/);
});

test('tempo and volume changes snap to the nearer of the sixteenth and triplet grids, a sixteenth apart', () => {
  const tempos = [
    [0, 100],
    // Near thirds of a beat: on the triplet grid.
    [4.34, 80], [4.66, 70],
    // A slowdown on every twelfth of a beat lands on both grids: a change
    // closer than a sixteenth to the one before gives its tempo to that one.
    [8, 90], [8 + 1 / 12, 89], [8 + 1 / 6, 88], [8.25, 80], [8 + 1 / 3, 75], [8 + 5 / 12, 74], [8.5, 70],
  ];
  const { song, report } = convert(midiWith({ tempos, tracks: [{ notes: [[60, 0, 16]] }] }), [melody()]);
  assert.deepEqual(song.tempoChanges, [
    { at: 4.3333, tempo: 80 }, { at: 4.6667, tempo: 70 },
    { at: 8, tempo: 89 }, { at: 8.25, tempo: 75 }, { at: 8.5, tempo: 70 },
  ]);
  assert.match(report.song.join(' '), /closer than a sixteenth note to the one before/);

  const tracks = [{ notes: [[60, 0, 8]], controllers: [[0, 7, 127], [2.33, 7, 64], [2.67, 7, 32], [2.7, 7, 16]] }];
  const volumes = convert(midiWith({ tracks }), [melody()]).song.parts[0].events.filter((event) => 'volume' in event);
  assert.deepEqual(volumes, [{ at: 2.3333, volume: 0.5 }, { at: 2.6667, volume: 0.13 }]);
});

test('volume sets the mix between parts and the changes within each', () => {
  const tracks = [
    { notes: [[60, 0, 8]], controllers: [[0, 7, 127], [4, 7, 64], [4.1, 11, 127], [5, 7, 63]] },
    { notes: [[48, 0, 8]], controllers: [[0, 7, 64]] },
  ];
  const { song, report } = convert(midiWith({ tracks }), [melody(), melody({ source: { track: 1 } })]);
  // The loudest part is at 1, and the other at its share.
  assert.equal(song.parts[0].mix, undefined);
  assert.deepEqual(song.parts[1].mix, { volume: 0.5 });
  // One change at the sixteenth it falls on, with the next, under 1 dB,
  // dropped.
  assert.deepEqual(song.parts[0].events.filter((event) => 'volume' in event), [{ at: 4, volume: 0.5 }]);
  assert.match(report['Piano 1'].join(' '), /1 volume changes were dropped/);
});

test('a part plays the instrument of its program, or the nearest in its group', () => {
  const programmed = (program) => convert(midiWith({ tracks: [{ notes: [[60, 0, 1]], programs: [[0, program]] }] }), [melody()]);
  assert.equal(programmed(73).song.parts[0].sound, 'flute');
  assert.match(programmed(73).report.Flute.join(' '), /Program 73 plays as "flute"\./);
  assert.equal(programmed(40).song.parts[0].sound, 'violin');
  // A viola has no instrument of its own: the nearest in its group.
  assert.equal(programmed(41).song.parts[0].sound, 'violin');
  // A program like none of the instruments plays the default for its kind.
  assert.equal(programmed(118).song.parts[0].sound, 'piano');
  assert.match(programmed(118).report.Piano.join(' '), /Program 118 is like none of the instruments, so the part plays "piano"\./);
});

test('an instrument given is kept, and must be one for the part\'s kind', () => {
  const midi = midiWith({ tracks: [{ notes: [[60, 0, 1]], programs: [[0, 0]] }] });
  assert.equal(convert(midi, [melody({ sound: 'trumpet' })]).song.parts[0].sound, 'trumpet');
  assert.throws(() => convert(midi, [melody({ sound: 'lead' })]), /"lead" is not an instrument\. The instruments are piano, /);
  assert.throws(() => convert(midi, [melody({ sound: 'pop-drums' })]), /not an instrument/);
});

test('a part is given by its track and channel, with no name', () => {
  assert.deepEqual(parsePart('2:scale'), { kind: 'scale', source: { track: 1, channel: null } });
  assert.deepEqual(parsePart('1/10:drums'), { kind: 'drums', source: { track: 0, channel: 9 } });
  assert.deepEqual(parsePart('3:chords:strings'), { kind: 'chords', source: { track: 2, channel: null }, sound: 'strings' });
  assert.deepEqual(parsePart('2:scale:acoustic-bass').sound, 'acoustic-bass');
  for (const text of ['2', 'x:scale', '2:tune', '1/17:drums']) {
    assert.throws(() => parsePart(text), ConvertError, text);
  }
  assert.throws(() => parsePart('Melody=2:scale'), /parts have no names now/);
});

test('--melody marks the part from that source as the melody', () => {
  const options = parseArgs(['file.mid', '--part', '2:scale', '--part', '1/10:drums', '--melody', '2']);
  assert.deepEqual(options.parts.map((part) => part.melody), [true, undefined]);
  assert.throws(() => parseArgs(['file.mid', '--part', '2:scale', '--melody', '3']), /--melody 3/);
});

test('one part of single notes can be the melody, and each part\'s report is under its label', () => {
  const tracks = [{ notes: [[72, 0, 1]], programs: [[0, 73]] }, { notes: [[48, 0, 1]] }, { notes: [[50, 0, 1]] }];
  const { song, report } = convert(midiWith({ tracks }), [
    melody({ melody: true }), melody({ source: { track: 1 } }), melody({ source: { track: 2 } }),
  ]);
  assert.deepEqual(song.parts.map((part) => part.melody), [true, undefined, undefined]);
  assert.deepEqual(Object.keys(report), ['song', 'Flute', 'Piano 1', 'Piano 2']);
  const midi = midiWith({ tracks });
  assert.throws(() => convert(midi, [melody({ melody: true }), melody({ melody: true, source: { track: 1 } })]), /Only one part can be the melody/);
  assert.throws(() => convert(midi, [{ kind: 'chords', source: { track: 0 }, melody: true }]), /only a part of single notes can be the melody/);
});

test('a part with no notes in its source is an error', () => {
  const midi = midiWith({ tracks: [{ notes: [[60, 0, 1]] }] });
  assert.throws(() => convertMidi(midi, { title: 'T', parts: [melody({ source: { track: 0, channel: 3 } })] }), /no notes/);
  assert.throws(() => convertMidi(midi, { title: 'T', parts: [melody({ source: { track: 4 } })] }), /no track 5/);
});
