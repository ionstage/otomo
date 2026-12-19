// Kits with sounds of their own: their buttons, slides and cut-offs, and
// their names in the text and notes in MIDI. See steps 4 to 6 of
// docs/instruments-plan.md.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { convertMidi, drumButtonFor } from '../js/convert.js';
import { DEFAULT_KIT, DRUM_KIT, kitNamed, readKit } from '../js/drums.js';
import { readInstrument } from '../js/instruments.js';
import { readMidi } from '../js/midi.js';
import { writeMidi } from '../js/midi-write.js';
import { readSong } from '../js/notation.js';
import { writeSong } from '../js/notation-write.js';
import { resolveSong } from '../js/song.js';

// The jazz drums' buttons, for kits with something wrong: a ride in
// place of the rim, and a brush swirl on Tom M and the tambourine, one in
// each group.
const SWIRL = { sound: 'brush-swirl', code: 'BW', name: 'Brush swirl', note: 40 };
const JAZZ = {
  buttons: {
    ...DRUM_KIT,
    2: SWIRL,
    7: { sound: 'ride', code: 'RD', name: 'Ride', note: 51 },
    8: SWIRL,
  },
  slides: [1, 3],
  cuts: { hihat: ['open-hihat'] },
};
test('a kit that gives no buttons has the built kit\'s', () => {
  assert.equal(readKit('k', {}), DEFAULT_KIT);
  assert.equal(kitNamed('pop-drums'), DEFAULT_KIT);
  assert.equal(kitNamed('no-such-kit'), DEFAULT_KIT);
  assert.deepEqual(DEFAULT_KIT.slides, [1, 2, 3]);
  assert.deepEqual(DEFAULT_KIT.cuts, { hihat: ['open-hihat'] });
});

test('a kit gives each button its sound, name in the text, name and note', () => {
  const kit = kitNamed('jazz-drums');
  assert.deepEqual(kit, readKit('jazz-drums', JAZZ));
  assert.deepEqual(kit.buttons[7], { sound: 'ride', code: 'RD', name: 'Ride', note: 51 });
  assert.equal(kit.buttons[2].code, 'BW');
  assert.equal(kit.buttons[8].code, 'BW');
  assert.deepEqual(kitNamed('conga-set').slides, [5, 6, 7]);
});

test('each percussion set has the design\'s layout, slides and cut-offs', () => {
  const codes = (name) => [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((button) => kitNamed(name).buttons[button].code).join(' ');
  assert.equal(codes('orchestral-percussion'), 'GO TS TB SD BD SD SR TO CR CY');
  assert.equal(codes('bongo-set'), 'CP CV TB CA LB HB TM TO LI HI');
  assert.equal(codes('conga-set'), 'FS SB CB SH LC MC HC VS LW HW');
  assert.equal(codes('taiko-set'), 'HY SM KA DN DN KA TB GC LZ HZ');
  assert.deepEqual(kitNamed('taiko-set').slides, []);
  assert.deepEqual(kitNamed('taiko-set').cuts, {});
  assert.deepEqual(kitNamed('orchestral-percussion').slides, []);
  assert.deepEqual(kitNamed('bongo-set').slides, [5, 6]);
  assert.deepEqual(kitNamed('conga-set').slides, [5, 6, 7]);
  assert.deepEqual(kitNamed('orchestral-percussion').cuts, { cymbal: ['cymbal-roll'], snare: ['snare-roll'] });
  assert.deepEqual(kitNamed('bongo-set').cuts, { 'triangle-muted': ['triangle-open'] });
  assert.deepEqual(kitNamed('conga-set').cuts, {});
  // The snare on buttons 4 and 6 is one sound, one in each group.
  assert.equal(kitNamed('orchestral-percussion').buttons[4].sound, kitNamed('orchestral-percussion').buttons[6].sound);
  // General MIDI's notes, or the nearest.
  assert.deepEqual([1, 2, 7, 9].map((button) => kitNamed('orchestral-percussion').buttons[button].note), [52, 82, 40, 57]);
  assert.deepEqual([5, 6, 7].map((button) => kitNamed('conga-set').buttons[button].note), [64, 63, 62]);
});

test('each kit has the built kit\'s sounds but those the design replaces', () => {
  const codes = (name) => [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((button) => kitNamed(name).buttons[button].code).join(' ');
  assert.equal(codes('pop-drums'), 'LT MT HT HH BD SD RS TB OH CY');
  assert.equal(codes('rock-drums'), 'LT MT HT HH BD SD RS TB OH CY');
  assert.equal(codes('electronic-drums'), 'LT MT HT HH BD SD RD TB OH CY');
  assert.equal(codes('synth-drums'), 'LT MT HT HH BD SD SC TB OH CY');
  assert.equal(codes('jazz-drums'), 'LT BW HT HH BD SD RD BW OH CY');
  assert.equal(codes('8-bit-drums'), 'LT MT HT HH BD SD HS TB OH CY');
  // Their General MIDI notes: the ride 51, the scratch 29 (the scratch
  // push), the brush swirl 40 and the hiss 37, the rim it replaces.
  assert.deepEqual(['electronic-drums', 'synth-drums', 'jazz-drums', '8-bit-drums'].map((name) => kitNamed(name).buttons[7].note), [51, 29, 51, 37]);
  assert.equal(kitNamed('jazz-drums').buttons[2].note, 40);
  // Every kit's toms slide, the jazz kit's but its swirl, and a closed
  // hi-hat ends an open one.
  for (const name of ['rock-drums', 'electronic-drums', 'synth-drums', '8-bit-drums']) {
    assert.deepEqual(kitNamed(name).slides, [1, 2, 3], name);
  }
  assert.deepEqual(kitNamed('jazz-drums').slides, [1, 3]);
  for (const name of ['electronic-drums', 'synth-drums', 'jazz-drums', '8-bit-drums']) {
    assert.deepEqual(kitNamed(name).cuts, { hihat: ['open-hihat'] }, name);
  }
});

test('a kit with something wrong says what', () => {
  const kit = (change) => ({ ...JAZZ, ...change });
  const buttons = (change) => kit({ buttons: { ...JAZZ.buttons, ...change } });
  assert.throws(() => readKit('k', { slides: [1] }), /gives its buttons/);
  assert.throws(() => readKit('k', kit({ buttons: { ...JAZZ.buttons, 0: undefined } })), /needs button 0/);
  assert.throws(() => readKit('k', kit({ buttons: { ...JAZZ.buttons, 10: SWIRL } })), /10 is not a button/);
  assert.throws(() => readKit('k', buttons({ 7: { ...JAZZ.buttons[7], code: 'Rd' } })), /two-letter name/);
  assert.throws(() => readKit('k', buttons({ 7: { ...JAZZ.buttons[7], note: 128 } })), /General MIDI note/);
  assert.throws(() => readKit('k', buttons({ 7: { ...JAZZ.buttons[7], sound: 'Ride' } })), /needs its sound/);
  assert.throws(() => readKit('k', buttons({ 7: { ...JAZZ.buttons[7], name: '' } })), /needs its name/);
  // One name, one sound; a sound twice is once in each group.
  assert.throws(() => readKit('k', buttons({ 7: { ...JAZZ.buttons[7], code: 'SD' } })), /SD names two sounds/);
  assert.throws(() => readKit('k', buttons({ 7: { ...JAZZ.buttons[7], code: 'XX', sound: 'snare' } })), /snare has two names/);
  assert.throws(() => readKit('k', buttons({ 3: SWIRL })), /BW is twice in group A/);
  assert.throws(() => readKit('k', kit({ slides: [1, 1] })), /slides/);
  assert.throws(() => readKit('k', kit({ slides: [10] })), /slides/);
  assert.throws(() => readKit('k', kit({ cuts: { cowbell: ['ride'] } })), /cowbell cuts off, but no button/);
  assert.throws(() => readKit('k', kit({ cuts: { hihat: ['cowbell'] } })), /list of the kit's sounds/);
});

test('a kit\'s description has recordings only for its buttons\' sounds', () => {
  const description = { name: 'jazz-drums', label: 'J', program: 40, kind: 'drums', ...JAZZ };
  const kit = readInstrument({ ...description, sounds: { ride: [{ file: 'r.m4a' }], 'brush-swirl': [{ file: 'b.m4a' }] } });
  assert.equal(kit.kit.buttons[7].sound, 'ride');
  assert.throws(() => readInstrument({ ...description, sounds: { rim: [{ file: 'r.m4a' }] } }), /rim is not one of its buttons' sounds/);
  assert.throws(() => readInstrument({ ...description, slides: 'all', sounds: { ride: [{ file: 'r.m4a' }] } }), /slides/);
  // The built kit's description gives no buttons.
  assert.equal(readInstrument({ name: 'k', label: 'K', program: 0, kind: 'drums', sounds: { rim: [{ file: 'r.m4a' }] } }).kit, DEFAULT_KIT);
});

const JAZZ_TEXT = `title: Brushes
tempo: 120
time: 4/4

part: jazz-drums
A | HH BW HH BW |
B | BD RD BW SD |
`;

test('the text names a drums part\'s sounds by its kit, the same name in each group', () => {
  const { song, mistakes } = readSong(JAZZ_TEXT);
  assert.deepEqual(mistakes, []);
  const part = song.parts[0];
  assert.equal(part.sound, 'jazz-drums');
  assert.deepEqual(part.events.map((event) => [event.at, event.button]), [
    [0, 4], [0, 5], [1, 2], [1, 7], [2, 4], [2, 8], [3, 2], [3, 6],
  ]);
  // Written back the same, by the kit's names.
  assert.equal(writeSong(song), JAZZ_TEXT);
});

test('a name the part\'s kit does not have is a mistake that says which kit has it', () => {
  const mistakes = (text) => readSong(`title: T\ntempo: 120\ntime: 4/4\n\n${text}`).mistakes.map((mistake) => mistake.message);
  assert.deepEqual(mistakes('part: jazz-drums\nA | HH HH HH HH |\nB | BD RS BD RS |\n'), [
    'RS is not in jazz-drums: pop-drums and rock-drums have it.',
    'RS is not in jazz-drums: pop-drums and rock-drums have it.',
  ]);
  assert.deepEqual(mistakes('part: pop-drums\nA | HH HH HH HH |\nB | BD RD BD SD |\n'), ['RD is not in pop-drums: electronic-drums and jazz-drums have it.']);
  assert.deepEqual(mistakes('part: synth-drums\nA | HH HH HH HH |\nB | BD HS BD SD |\n'), ['HS is not in synth-drums: 8-bit-drums has it.']);
  // With no kit written, the part's kit is the default.
  assert.deepEqual(mistakes('part:\nA | HH HH HH HH |\nB | BD SC BD SD |\n'), ['SC is not in pop-drums: synth-drums has it.']);
  assert.match(mistakes('part: conga-set\nA | FS . . . |\nB | LC RD . . |\n')[0], /RD is not in conga-set: electronic-drums and jazz-drums have it/);
  // In the other group, in lowercase, or in no kit.
  assert.deepEqual(mistakes('part: jazz-drums\nA | RD . . . |\nB | rd . . . |\n'), [
    'RD is in group B: write it on the B line.',
    'Drum names are uppercase: RD.',
  ]);
  assert.match(mistakes('part: jazz-drums\nA | QQ . . . |\nB | . . . . |\n')[0], /QQ is not a drum sound\. In jazz-drums line A has LT, BW, HT, HH, OH and CY, and line B BD, SD, RD and BW\./);
});

// MIDI as readMidi gives it, from the song's own MIDI file.
const roundTrip = (song) => readMidi(writeMidi(song));
const drumsTrack = (midi) => midi.tracks.find((track) => track.notes.some((note) => note.channel === 9));

test('MIDI writes each sound\'s note and the kit\'s program, and reads them back to the kit', () => {
  const { song } = readSong(JAZZ_TEXT);
  const midi = roundTrip(song);
  const track = drumsTrack(midi);
  assert.deepEqual(track.programs.map((p) => [p.channel, p.program]), [[9, 40]]);
  // By beat, each beat's notes in order.
  const beats = [0, 1, 2, 3].map((beat) => track.notes.filter((note) => note.start === beat * midi.division).map((note) => note.pitch).sort());
  assert.deepEqual(beats, [[36, 42], [40, 51], [40, 42], [38, 40]]);
  const { song: read, report } = convertMidi(midi, { title: 'Brushes', parts: [{ kind: 'drums', source: { track: track.index, channel: 9 } }] });
  // The kit is found by its program. The brush swirl's note plays its
  // first button, Tom M, or its other, the tambourine's, where a sound of
  // group A is already playing.
  assert.equal(read.parts[0].sound, 'jazz-drums');
  assert.match(Object.values(report).flat().join(' '), /Program 40 plays as "jazz-drums"/);
  const hits = (events) => events.map((event) => [event.at, event.button]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  assert.deepEqual(hits(read.parts[0].events), hits(song.parts[0].events));
});

test('a General MIDI note plays the kit\'s sound with that note, or the nearest it has, or none', () => {
  const jazz = kitNamed('jazz-drums');
  assert.equal(drumButtonFor(jazz, 51), 7);
  assert.equal(drumButtonFor(jazz, 59), 7);
  assert.equal(drumButtonFor(jazz, 40), 2);
  // A mid tom on a kit with none plays its nearest tom.
  assert.equal(drumButtonFor(jazz, 45), 1);
  assert.equal(drumButtonFor(jazz, 47), 3);
  // A side stick on a kit with no rim is dropped.
  assert.equal(drumButtonFor(jazz, 37), undefined);
  // The built kit, as before: rides and crashes on the cymbal.
  assert.equal(drumButtonFor(DEFAULT_KIT, 51), 0);
  assert.equal(drumButtonFor(DEFAULT_KIT, 37), 7);
  assert.equal(drumButtonFor(DEFAULT_KIT, 40), 6);
  assert.equal(drumButtonFor(DEFAULT_KIT, 56), undefined);
  const congas = kitNamed('conga-set');
  assert.equal(drumButtonFor(congas, 63), 6);
  assert.equal(drumButtonFor(congas, 36), undefined);
});

test('a song plays on each kit, its buttons and groups the same', () => {
  for (const name of ['pop-drums', 'rock-drums', 'electronic-drums', 'synth-drums', 'jazz-drums', '8-bit-drums', 'orchestral-percussion', 'bongo-set', 'conga-set', 'taiko-set']) {
    const song = resolveSong({
      format: 1,
      title: 'Test',
      tempo: 60,
      beatsPerBar: 4,
      parts: [{ buttons: 'drums', sound: name, events: [{ at: 0, button: 5 }, { at: 0, button: 4 }, { at: 1, button: 7 }, { at: 2, button: 0 }] }],
    });
    const part = song.parts[0];
    assert.equal(part.sound, name);
    assert.deepEqual(part.notes.map((note) => [note.button, note.group]), [[4, 'A'], [5, 'B'], [7, 'B'], [0, 'A']]);
    // Its text names the kit's sounds.
    const text = writeSong({ format: 1, title: 'Test', tempo: 60, beatsPerBar: 4, parts: [{ buttons: 'drums', sound: name, events: [{ at: 0, button: 7 }] }] });
    assert.match(text, new RegExp(`B \\| ${kitNamed(name).buttons[7].code} `));
  }
});
