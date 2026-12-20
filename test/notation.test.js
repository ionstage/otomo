import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseDo, describeMistake, positionName, readPosition, readScalePosition, readSong } from '../js/notation.js';
import { resolveSong } from '../js/song.js';

const HEAD = 'title: Test\ntempo: 120\ntime: 4/4\n';

function read(text) {
  const result = readSong(text);
  assert.deepEqual(result.mistakes.map(describeMistake), [], 'no mistakes expected');
  resolveSong(result.song);
  return result.song;
}

// The notes of a part as [at, length, ...], without the `do` events.
function events(song, index = 0, keep = (event) => !('do' in event) && !('volume' in event)) {
  return song.parts[index].events.filter(keep);
}

function mistakes(text) {
  const result = readSong(text);
  assert.equal(result.song, null);
  return result.mistakes;
}

function hasMistake(text, line, at, pattern) {
  const found = mistakes(text);
  assert.ok(
    found.some((m) => m.line === line && m.at === at && pattern.test(m.message)),
    `expected a mistake at line ${line}, ${at}, matching ${pattern}, got:\n${found.map(describeMistake).join('\n')}`,
  );
}

test('positions are written bar.beat.sixteenth or bar.beat.tN, leaving out trailing 1s', () => {
  assert.equal(positionName(0, 4), '1');
  assert.equal(positionName(24, 4), '1.3');
  assert.equal(positionName(16 * 48 + 2 * 12 + 3, 4), '17.3.2');
  assert.equal(positionName(3, 4), '1.1.2');
  assert.equal(positionName(36, 3), '2');
  // On the triplet grid inside a beat, a third of the beat.
  assert.equal(positionName(12 + 4, 4), '1.2.t2');
  assert.equal(positionName(16 * 48 + 2 * 12 + 8, 4), '17.3.t3');
  // Off both grids, the beat is given.
  assert.equal(positionName(12 + 1, 4), '1.2');
  assert.deepEqual(readPosition('17.3.t3', 4), { ticks: 16 * 48 + 2 * 12 + 8 });
  assert.deepEqual(readPosition('1.2.t1', 4), { ticks: 12 });
  assert.match(readPosition('1.1.t4', 4).error, /t1 to t3/);
  assert.match(readPosition('1.1.t0', 4).error, /t1 to t3/);
  assert.match(readPosition('1.t2', 4).error, /not a position/);
  for (const ticks of [0, 3, 4, 6, 8, 9, 12, 100]) {
    assert.equal(readPosition(positionName(ticks, 4), 4).ticks, ticks);
  }
  assert.deepEqual(readPosition('17.3.2', 4), { ticks: 16 * 48 + 2 * 12 + 3 });
  assert.deepEqual(readPosition('2', 3), { ticks: 36 });
  assert.match(readPosition('1.4', 3).error, /beats 1 to 3/);
  assert.match(readPosition('1.1.5', 4).error, /sixteenths 1 to 4/);
  assert.match(readPosition('0', 4).error, /from 1/);
  assert.match(readPosition('x', 4).error, /not a position/);
});

test('the song heading gives the title, tempo, time and tempo changes', () => {
  const song = read(`title: Ode to Joy
tempo: 96.5
time: 3/4
tempo changes:
  2: 100
  3.2.3: 80

part:
| C4 - - | C4 - - | C4 - - |
`);
  assert.equal(song.format, 1);
  assert.equal(song.title, 'Ode to Joy');
  assert.equal(song.tempo, 96.5);
  assert.equal(song.beatsPerBar, 3);
  assert.deepEqual(song.tempoChanges, [{ at: 3, tempo: 100 }, { at: 7.5, tempo: 80 }]);
  assert.deepEqual(Object.keys(song), ['format', 'title', 'tempo', 'tempoChanges', 'beatsPerBar', 'parts']);
});

test('tempo changes are optional', () => {
  const song = read(`${HEAD}part:\n| C4 D4 E4 F4 |\n`);
  assert.deepEqual(Object.keys(song), ['format', 'title', 'tempo', 'beatsPerBar', 'parts']);
});

test('a composer in an older file\'s song heading is ignored', () => {
  const { song, mistakes } = readSong(`title: Test\ncomposer: Ludwig van Beethoven\ntempo: 120\ntime: 4/4\npart:\n| C4 D4 E4 F4 |\n`);
  assert.deepEqual(mistakes, []);
  assert.deepEqual(song, read(`${HEAD}part:\n| C4 D4 E4 F4 |\n`));
  assert.equal('composer' in song, false);
});

test('beat cells: whole beats, splits into 2, 3 and 4, holds and rests', () => {
  const song = read(`${HEAD}part:
| C4 [D4 E4] [F4 G4 A4] [B4 C5 D5 E5] |
| F4 - . G4 | [A4 -] [. B4] [C5 - -] [- . D5 .] |
`);
  assert.deepEqual(events(song).map((e) => [e.at, e.length]), [
    [0, 1], [1, 0.5], [1.5, 0.5], [2, 0.3333], [2.3333, 0.3333], [2.6667, 0.3333],
    [3, 0.25], [3.25, 0.25], [3.5, 0.25], [3.75, 0.25],
    [4, 2], [7, 1],
    [8, 1], [9.5, 0.5], [10, 1.25], [11.5, 0.25],
  ]);
});

test('a hold carries on over a bar line and a line break', () => {
  const song = read(`${HEAD}part:
| C4 D4 E4 F4 | G4 - - - |
| - - - - | [- E4] E4 - . |
`);
  assert.deepEqual(events(song).map((e) => [e.at, e.length]), [
    [0, 1], [1, 1], [2, 1], [3, 1], [4, 8.5], [12.5, 0.5], [13, 2],
  ]);
});

test('a triplet across two beats', () => {
  const song = read(`${HEAD}part:\n| [E5 - D5] [- C5 -] C5 - |\n`);
  assert.deepEqual(events(song).map((e) => [e.at, e.length]), [[0, 0.6667], [0.6667, 0.6667], [1.3333, 0.6667], [2, 2]]);
});

test('a pickup is written as rests, and the first bar written is bar 1', () => {
  const text = `${HEAD}tempo changes:\n  2: 60\npart:\n| . . . C4 | F4 - - - |\n`;
  const song = read(text);
  assert.deepEqual(events(song).map((e) => e.at), [3, 4]);
  assert.deepEqual(song.tempoChanges, [{ at: 4, tempo: 60 }]);
});

test('2/4 and 3/4 bars', () => {
  assert.equal(events(read('title: T\ntempo: 90\ntime: 2/4\npart:\n| C4 D4 | E4 - |\n')).length, 3);
  assert.equal(events(read('title: T\ntempo: 90\ntime: 3/4\npart:\n| C4 D4 E4 | F4 - - |\n')).length, 4);
});

test('velocity is a level after @, from 0 to 100, and a held note keeps its own', () => {
  const song = read(`${HEAD}part:\n| C4@100 - D4@55 E4@0 | F4 - - - |\n`);
  assert.deepEqual(events(song).map((e) => e.velocity), [1, 0.55, 0, undefined]);
  assert.equal(events(song)[0].length, 2);
});

test("a part's instrument and mix, with levels from 0 to 100 and pan from -100 to 100", () => {
  const song = read(`${HEAD}part: acoustic-bass
volume: 80
pan: -40
reverb: 35
| C3 - - - |
part:
| C4 - - - |
`);
  assert.equal(song.parts[0].sound, 'acoustic-bass');
  assert.deepEqual(song.parts[0].mix, { volume: 0.8, pan: -0.4, reverb: 0.35 });
  assert.deepEqual(Object.keys(song.parts[0]), ['buttons', 'sound', 'mix', 'events']);
  // Without them, a scale part is a piano and has no mix.
  assert.equal(song.parts[1].sound, 'piano');
  assert.equal(song.parts[1].mix, undefined);
});

test('volume changes are listed in the part heading, apart from the mix volume', () => {
  const song = read(`${HEAD}part:
volume: 90
volume changes:
  1: 70
  2.2.3: 100
| C4 D4 E4 F4 | G4 A4 B4 C5 |
`);
  assert.deepEqual(song.parts[0].mix, { volume: 0.9 });
  const volumes = events(song, 0, (event) => 'volume' in event);
  assert.deepEqual(volumes, [{ at: 0, volume: 0.7 }, { at: 5.5, volume: 1 }]);
  // At one moment, the position comes first, then the volume, then notes.
  assert.deepEqual(song.parts[0].events.slice(0, 3).map((e) => Object.keys(e)[1]), ['do', 'volume', 'length']);
});

test('tempo and volume changes can be on the triplet grid, written bar.beat.tN', () => {
  const song = read(`${HEAD}tempo changes:
  1.1.t2: 90
part:
volume changes:
  1.3.t3: 50
| C4 D4 [E4 F4 G4] C5 |
`);
  assert.deepEqual(song.tempoChanges, [{ at: 0.3333, tempo: 90 }]);
  assert.deepEqual(events(song, 0, (event) => 'volume' in event), [{ at: 2.6667, volume: 0.5 }]);
  hasMistake(`${HEAD}tempo changes:\n  1.1.t4: 90\npart:\n| C4 D4 E4 F4 |\n`, 5, null, /t1 to t3/);
});

test('comments run to the end of a line, on their own or after anything', () => {
  const song = read(`// A song
title: Test // the title
tempo: 120 // fast
time: 4/4
  // A part
part: strings, melody // the tune
| C4 D4 E4 F4 | // first bar
`);
  assert.equal(song.title, 'Test');
  assert.equal(song.tempo, 120);
  assert.equal(song.parts[0].melody, true);
  assert.equal(song.parts[0].sound, 'strings');
});

test('a chord part: chords defined once, the music using their names', () => {
  const song = read(`${HEAD}part:
volume: 60
D = D3 F#3 A3
A/C# = C#3 E3 A3
Open = D3 A3 E4 // no standard name
| D - A/C# - | Open@90 - - . |
`);
  const part = song.parts[0];
  assert.equal(part.buttons, 'chords');
  assert.equal(part.sound, 'strings');
  assert.deepEqual(part.events, [
    { at: 0, length: 2, notes: ['D3', 'F#3', 'A3'] },
    { at: 2, length: 2, notes: ['C#3', 'E3', 'A3'] },
    { at: 4, length: 3, notes: ['D3', 'A3', 'E4'], velocity: 0.9 },
  ]);
});

test('a drums part: and B lines, each read in order, with pairs and velocity', () => {
  const song = read(`${HEAD}part:
pan: 30
A | [HH HH] [HH@55 HH] OH CY@100 |
B | BD SD . [BD@100 TB] |
A | LT [MT HT] . . |
B | BD . [RS RS RS] . |
`);
  const part = song.parts[0];
  assert.equal(part.buttons, 'drums');
  // A drums part with no kit leaves it unwritten, for the default kit.
  assert.equal('sound' in part, false);
  assert.deepEqual(part.mix, { pan: 0.3 });
  assert.deepEqual(part.events, [
    { at: 0, button: 4 }, { at: 0, button: 5 },
    { at: 0.5, button: 4 },
    { at: 1, button: 4, velocity: 0.55 }, { at: 1, button: 6 },
    { at: 1.5, button: 4 },
    { at: 2, button: 9 },
    { at: 3, button: 0, velocity: 1 }, { at: 3, button: 5, velocity: 1 },
    { at: 3.5, button: 8 },
    { at: 4, button: 1 }, { at: 4, button: 5 },
    { at: 5, button: 2 }, { at: 5.5, button: 3 },
    { at: 6, button: 7 }, { at: 6.3333, button: 7 }, { at: 6.6667, button: 7 },
  ]);
});

test('a drums part may have only one of the two groups', () => {
  assert.deepEqual(read(`${HEAD}part:\nB | BD SD BD SD |\n`).parts[0].events.map((e) => e.button), [5, 6, 5, 6]);
  assert.deepEqual(read(`${HEAD}part:\nA | HH HH HH OH |\n`).parts[0].events.map((e) => e.button), [4, 4, 4, 9]);
});

test('scale positions written as Do from button 1, or Do on button 1', () => {
  assert.deepEqual(readScalePosition('D from A3'), { do: 'D4', button1: 'A3' });
  assert.deepEqual(readScalePosition('G from D4'), { do: 'G4', button1: 'D4' });
  assert.deepEqual(readScalePosition('F from A1'), { do: 'F2', button1: 'A1' });
  assert.deepEqual(readScalePosition('C from A2'), { do: 'C3', button1: 'A2' });
  assert.deepEqual(readScalePosition('Bb from F3'), { do: 'Bb3', button1: 'F3' });
  assert.deepEqual(readScalePosition('D3'), { do: 'D3' });
  assert.deepEqual(readScalePosition('D from D3'), { do: 'D3' });
  assert.match(readScalePosition('D from C3').error, /not in the major scale of D/);
  assert.match(readScalePosition('d3').error, /uppercase/);
});

test('written scale positions give the do events, with a shift where a note starts', () => {
  const song = read(`${HEAD}part:
positions:
  1: D from A3
  2.3: G3
| A3 D4 F#4 A4 | B4 A4 G3 B3 |
`);
  const part = song.parts[0];
  assert.deepEqual(part.events.filter((e) => 'do' in e), [{ at: 0, do: 'D4', button1: 'A3' }, { at: 6, do: 'G3' }]);
  assert.deepEqual(events(song).map((e) => e.button), [1, 4, 6, 8, 2, 1, 1, 3]);
});

test('the first written position may come before a pickup', () => {
  const song = read(`${HEAD}part:\npositions:\n  1: C4\n| . . . G4 | C5 - - - |\n`);
  assert.deepEqual(song.parts[0].events.slice(0, 2), [{ at: 0, do: 'C4' }, { at: 3, length: 1, button: 5 }]);
  // At the first note is the same.
  assert.deepEqual(read(`${HEAD}part:\npositions:\n  1.4: C4\n| . . . G4 | C5 - - - |\n`), song);
});

test('a part with no positions gets them from the arrangement rules', () => {
  // Ode to Joy's opening: D major, with A3 at the bottom.
  const song = read(`${HEAD}part:
| F#4 F#4 G4 A4 | A4 G4 F#4 E4 | D4 D4 E4 F#4 | F#4 [- E4] E4 - |
| F#4 F#4 G4 A4 | A4 G4 F#4 E4 | D4 D4 E4 F#4 | E4 [- D4] D4 - |
| E4 E4 F#4 D4 | E4 [F#4 G4] F#4 D4 | E4 [F#4 G4] F#4 E4 | D4 E4 A3 - |
| F#4 F#4 G4 A4 | A4 G4 F#4 E4 | D4 D4 E4 F#4 | E4 [- D4] D4 - |
`);
  assert.deepEqual(song.parts[0].events[0], { at: 0, do: 'D4', button1: 'A3' });
  const result = readSong(`${HEAD}part:\n| G4 F#4 E4 D4 |\n`);
  assert.equal(result.notices.length, 1);
  assert.match(result.notices[0].message, /Scale positions chosen: 1: D4/);
});

test('a part too wide for one position shifts, at a rest', () => {
  const song = read(`${HEAD}part:
| C3 D3 E3 F3 | G3 - . . | C5 D5 E5 F5 | G5 - - - |
`);
  const positions = song.parts[0].events.filter((e) => 'do' in e);
  assert.equal(positions.length, 2);
  assert.equal(positions[1].at, 8);
});

test('Do is the key that holds most of the notes, and on a tie the last note or the La below it', () => {
  const part = (names) => ({ notes: names.map((midi, i) => ({ midi, ticks: i * 12, end: i * 12 + 12 })) });
  // D E F# G A, ending on D: D major, though G major holds them too.
  assert.equal(chooseDo([part([62, 64, 66, 67, 69, 62])]), 'D');
  // A minor, ending on A: C major.
  assert.equal(chooseDo([part([69, 71, 72, 74, 76, 77, 79, 69])]), 'C');
  // A flat key.
  assert.equal(chooseDo([part([70, 72, 74, 75, 77, 79, 81, 70])]), 'Bb');
  // C E B, ending on B, fit C and G major, and neither has B as Do or La:
  // C major has the fewest sharps and flats.
  assert.equal(chooseDo([part([60, 64, 71])]), 'C');
  // C D E, ending on E: G major, where E is La.
  assert.equal(chooseDo([part([60, 62, 64])]), 'G');
});

test('every kind of part in one song', () => {
  const song = read(`title: Song
tempo: 110
time: 4/4
tempo changes:
  3: 126

part:
reverb: 30
volume changes:
  1: 70
| . C4 E4 F4 | G4 - - - | . C4 E4 F4 | G4 - - - |

part:
F = F3 A3 C4
C = E3 G3 C4
| F - - - | C - - - | F - - - | C - - - |

part:
A | HH HH HH HH | HH HH HH HH | HH HH HH HH | CY . . . |
B | BD SD BD SD | BD SD BD SD | BD SD BD SD | BD . . . |
`);
  assert.deepEqual(song.parts.map((p) => p.buttons), ['scale', 'chords', 'drums']);
});

// Mistakes.

test('a bar with too few or too many beats', () => {
  hasMistake(`${HEAD}part:\n| C4 D4 E4 F4 | G4 A4 B4 |\n`, 5, '2', /Bar 2 has 3 beats, and a bar of 4\/4 has 4/);
  hasMistake(`${HEAD}part:\n| C4 D4 E4 F4 [G4 A4] |\n`, 5, '1', /Bar 1 has 5 beats/);
  hasMistake(`${HEAD}part:\n| C4 D4 E4 F4 || C4 D4 E4 F4 |\n`, 5, '2', /Bar 2 has 0 beats/);
  hasMistake(`${HEAD}part:\nB | BD SD BD |\n`, 5, '1', /Bar 1 has 3 beats/);
});

test('a - with no note before it', () => {
  hasMistake(`${HEAD}part:\n| - C4 D4 E4 |\n`, 5, '1', /no note before it/);
  hasMistake(`${HEAD}part:\n| C4 . - E4 |\n`, 5, '1.3', /no note before it/);
  hasMistake(`${HEAD}part:\n| C4 [D4 .] [- E4] E4 |\n`, 5, '1.3', /no note before it/);
});

test('an unknown chord name', () => {
  hasMistake(`${HEAD}part:\nD = D3 F#3 A3\n| D - Gm7 - |\n`, 6, '1.3', /Gm7 is not one of this part's chords/);
});

test('an unknown instrument is a mistake', () => {
  hasMistake(`${HEAD}part: P\nsound: lead\n| C4 D4 E4 F4 |\n`, 5, null, /"lead" is not an instrument. The instruments are piano, electric-piano, harpsichord, /);
  hasMistake(`${HEAD}part: P\nsound: Piano\n| C4 D4 E4 F4 |\n`, 5, null, /lowercase: "piano"/);
  hasMistake(`${HEAD}part: P\nsound: pop-drums\n| C4 D4 E4 F4 |\n`, 5, null, /"pop-drums" is not an instrument/);
  hasMistake(`${HEAD}part: D\nsound: piano\nB | BD SD BD SD |\n`, 5, null, /"piano" is not a drum kit. The kits are pop-drums, rock-drums, electronic-drums, synth-drums, jazz-drums, 8-bit-drums, orchestral-percussion, bongo-set, conga-set and taiko-set\./);
});

test('a drums part may name its kit', () => {
  const song = read(`${HEAD}part: D\nsound: pop-drums\nB | BD SD BD SD |\n`);
  assert.equal(song.parts[0].sound, 'pop-drums');
});

test('read as the game reads, an unknown instrument is kept as written', () => {
  const result = readSong(`${HEAD}part: P\nsound: lead\n| C4 D4 E4 F4 |\n`, { unknownInstruments: true });
  assert.deepEqual(result.mistakes, []);
  assert.equal(result.song.parts[0].sound, 'lead');
});

test("a hit on the wrong group's line, and unknown drum sounds", () => {
  hasMistake(`${HEAD}part:\nA | HH BD HH HH |\n`, 5, '1.2', /BD is in group B: write it on the B line/);
  hasMistake(`${HEAD}part:\nB | BD SD HH SD |\n`, 5, '1.3', /HH is in group A: write it on the A line/);
  hasMistake(`${HEAD}part:\nB | BD XX BD SD |\n`, 5, '1.2', /XX is not a drum sound/);
  hasMistake(`${HEAD}part:\nB | bd SD BD SD |\n`, 5, '1', /uppercase: BD/);
  hasMistake(`${HEAD}part:\nB | BD - BD SD |\n`, 5, '1.2', /- is not used in drums/);
});

test("a drums part's A and B lines must cover the same bars", () => {
  hasMistake(`${HEAD}part:\nA | HH HH HH HH | HH HH HH HH |\nB | BD SD BD SD |\n`, 6, null, /A lines have 2 bars and the B lines 1/);
});

test('positions given for only some of a part', () => {
  const text = `${HEAD}part:
positions:
  1: C4
| C4 D4 E4 F4 | G4 A4 B4 C5 | D5 E5 F5 G5 | A5 B5 C6 - |
| C7 - - - |
`;
  // C4 to C6 can be reached with the octave modifier, and C7 not.
  hasMistake(text, 8, '5', /C7 cannot be played in the scale position written at 1 \(C4\)/);
  assert.equal(mistakes(text).length, 1);
});

test('a scale position where no note starts', () => {
  hasMistake(`${HEAD}part:\npositions:\n  1: C4\n  1.2.2: G3\n| C4 D4 E4 F4 |\n`, 7, '1.2.2', /no note starts at 1.2.2/);
  hasMistake(`${HEAD}part:\npositions:\n  1: C4\n  1: G3\n| C4 D4 E4 F4 |\n`, 7, '1', /two scale positions/);
  hasMistake(`${HEAD}part:\npositions:\n  1: C4\nC = C3 E3 G3\n| C - - - |\n`, 6, null, /chord part has no scale positions/);
});

test('a note held from a sixteenth into a triplet', () => {
  hasMistake(`${HEAD}part:\n| [C4 D4] [- E4 F4] G4 A4 |\n`, 5, '1.1.3', /D4 starts on a sixteenth and is held to a triplet/);
});

test('mistakes in note names, velocity and splits', () => {
  hasMistake(`${HEAD}part:\n| c4 D4 E4 F4 |\n`, 5, '1', /uppercase.*C4/);
  hasMistake(`${HEAD}part:\n| C D4 E4 F4 |\n`, 5, '1', /needs its octave, such as C4/);
  hasMistake(`${HEAD}part:\n| C4@120 D4 E4 F4 |\n`, 5, '1', /velocity after @ is from 0 to 100/);
  hasMistake(`${HEAD}part:\n| C4 -@90 E4 F4 |\n`, 5, '1.2', /velocity written where it starts/);
  hasMistake(`${HEAD}part:\n| C4 [D4 E4 F4 G4 A4] E4 F4 |\n`, 5, '1.2', /2, 3 or 4, and this one has 5/);
  hasMistake(`${HEAD}part:\n| C4 [D4 E4 F4 G4 |\n`, 5, '1.2', /not closed/);
  hasMistake(`${HEAD}part:\n| C4 D4 E4 F4\n`, 5, null, /ends with \|/);
  hasMistake(`${HEAD}part:\nD = D3 F#3 D3\n| D - - - |\n`, 5, null, /same pitch twice/);
  hasMistake(`${HEAD}part:\nD = D3 F#3 A3\nD = D3 F3 A3\n| D - - - |\n`, 6, null, /defined twice/);
  hasMistake(`${HEAD}part:\nX = C3 D3 E3 F3 G3 A3 B3 C4 D4\n| X - - - |\n`, 5, null, /has 9 notes\. A chord has at most 8/);
  assert.deepEqual(readSong(`${HEAD}part:\nX = C3 D3 E3 F3 G3 A3 B3 C4\n| X - - - |\n`).mistakes, []);
});

test('mistakes in headings are reported at their line', () => {
  hasMistake('tempo: 120\ntime: 4/4\npart:\n| C4 - - - |\n', null, null, /needs a title/);
  hasMistake('title: T\ntime: 4/4\npart:\n| C4 - - - |\n', null, null, /needs a tempo/);
  hasMistake('title: T\ntempo: 120\npart:\n| C4 - - - |\n', null, null, /needs its time/);
  hasMistake('title: T\ntempo: 120\ntime: 6/8\npart:\n| C4 - - - |\n', 3, null, /2\/4, 3\/4 or 4\/4/);
  hasMistake('title: T\ntempo: fast\ntime: 4/4\npart:\n| C4 - - - |\n', 2, null, /number of beats a minute/);
  hasMistake('Title: T\ntempo: 120\ntime: 4/4\npart:\n| C4 - - - |\n', 1, null, /lowercase: "title:"/);
  hasMistake(`${HEAD}key: D\npart:\n| C4 - - - |\n`, 4, null, /"key:" is not a setting/);
  hasMistake(`${HEAD}sound: lead\npart:\n| C4 - - - |\n`, 4, null, /belongs to a part/);
  hasMistake(`${HEAD}part:\ntempo: 100\n| C4 - - - |\n`, 5, null, /belongs to the song/);
  hasMistake(`${HEAD}part:\nvolume: 120\n| C4 - - - |\n`, 5, null, /volume is from 0 to 100/);
  hasMistake(`${HEAD}part:\npan: -101\n| C4 - - - |\n`, 5, null, /pan is from -100/);
  hasMistake(`${HEAD}tempo changes:\n  1: 100\npart:\n| C4 - - - |\n`, 5, null, /comes after the start/);
  hasMistake(`${HEAD}tempo changes:\n  1.5: 100\npart:\n| C4 - - - |\n`, 5, null, /beats 1 to 4/);
  hasMistake(`${HEAD}17: 100\npart:\n| C4 - - - |\n`, 4, null, /goes under "tempo changes:"/);
  hasMistake(`${HEAD}| C4 - - - |\n`, 4, null, /Music goes under a part/);
  hasMistake(`${HEAD}part: Piano\n| C4 - - - |\n`, 4, null, /lowercase: "piano"/);
  hasMistake(`${HEAD}part: kazoo\n| C4 - - - |\n`, 4, null, /"kazoo" is not an instrument/);
  hasMistake(`${HEAD}part: piano, loud\n| C4 - - - |\n`, 4, null, /"loud" is not something a part's heading says/);
  hasMistake(`${HEAD}part: piano, Melody\n| C4 - - - |\n`, 4, null, /"melody" in lowercase/);
  hasMistake(`${HEAD}part: piano, melody\nC = C3 E3 G3\n| C - - - |\n`, 4, null, /chord part cannot be the melody/);
  hasMistake(`${HEAD}part: piano, melody\n| C4 - - - |\npart: flute, melody\n| C4 - - - |\n`, 6, null, /Only one part can be the melody/);
  hasMistake(`${HEAD}part:\n`, 4, null, /has no music/);
  hasMistake(`${HEAD}part:\n| . . . . |\n`, 4, null, /has no notes/);
  hasMistake(HEAD, null, null, /at least one part/);
  hasMistake(`${HEAD}part:\nhello there\n| C4 - - - |\n`, 5, null, /cannot be read/);
});

test('a heading with no instrument plays its kind\'s default, and a drums part names no kit', () => {
  const song = read(`${HEAD}part:\n| C4 - - - |\npart:\nC = C3 E3 G3\n| C - - - |\npart:\nB | BD . . . |\n`);
  assert.deepEqual(song.parts.map((part) => part.sound), ['piano', 'strings', undefined]);
});

test('an older file names its parts, and its instruments with "sound:": the names are ignored', () => {
  const song = read(`${HEAD}part: Tune\nsound: flute\n| C4 - - - |\npart: Drums\nB | BD . . . |\n`);
  assert.deepEqual(song.parts.map((part) => [part.buttons, part.sound]), [['scale', 'flute'], ['drums', undefined]]);
  assert.equal(song.parts[0].name, undefined);
});

test('every mistake is collected, not only the first', () => {
  const found = mistakes(`title: T
tempo: 120
time: 4/4
part: organ
| C4 D4 E4 | - |
part:
A | HH BD HH HH |
`);
  // The sound, two bars with the wrong number of beats, and BD on line A.
  assert.equal(found.length, 4);
});

test('no text makes the reader throw', () => {
  const pieces = ['|', '[', ']', '-', '.', '@', 'C4', 'Bb3', 'A', 'B', 'BD', 'HH', 'D = D3 F#3', 'part:', 'title: T', 'tempo: 120', 'time: 4/4', 'positions:', '1: C4', 'volume changes:', '1: 50', '//', ' ', '\n', ':', '=', '1.2.3', 'x'];
  let seed = 1;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 2000; i++) {
    let text = '';
    const length = Math.floor(random() * 40);
    for (let j = 0; j < length; j++) {
      text += pieces[Math.floor(random() * pieces.length)] + (random() < 0.3 ? '\n' : ' ');
    }
    const result = readSong(text);
    assert.ok(Array.isArray(result.mistakes));
    if (result.song) {
      resolveSong(result.song);
    }
  }
  assert.ok(Array.isArray(readSong(undefined).mistakes));
});
