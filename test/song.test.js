import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DEFAULT_VELOCITY, SongError, countIn, loudness, positionAt, resolveSong, soundMessages } from '../js/song.js';

function songWith(events, overrides = {}) {
  return {
    format: 1,
    title: 'Test',
    tempo: 120,
    beatsPerBar: 4,
    parts: [{ name: 'Melody', buttons: 'scale', sound: 'piano', events }],
    ...overrides,
  };
}

function readSong(file) {
  return JSON.parse(readFileSync(new URL(`../songs/${file}`, import.meta.url), 'utf8'));
}

test('resolveSong converts beats to seconds and pitches to MIDI', () => {
  const song = resolveSong(songWith([
    { at: 0, do: 'D4' },
    { at: 0, length: 1, button: 3 },
    { at: 2, length: 0.5, button: 4, sharp: true, octave: true },
  ]));
  const [first, second] = song.parts[0].notes;
  assert.equal(song.tempoMap.beatLength(0), 0.5);
  assert.deepEqual([first.start, first.end, first.midi], [0, 0.5, 66]);
  assert.deepEqual([second.start, second.end, second.midi], [1, 1.25, 80]);
  assert.equal(second.position.doName, 'D4');
});

test('button1 puts another note of the scale on button 1', () => {
  const song = resolveSong(songWith([
    { at: 0, do: 'D4', button1: 'A3' },
    { at: 0, length: 1, button: 1 },
    { at: 1, length: 1, button: 4 },
    { at: 2, length: 1, button: 8, octave: true },
  ]));
  assert.deepEqual(song.parts[0].notes.map((note) => note.midi), [57, 62, 81]);
  assert.equal(song.parts[0].positions[0].step, 4);
});

test('button1 must be a note of the scale, on an event that sets Do', () => {
  const invalid = [
    [{ at: 0, do: 'C4', button1: 'F#3' }, { at: 0, length: 1, button: 1 }],
    [{ at: 0, do: 'C4', button1: 'X3' }, { at: 0, length: 1, button: 1 }],
    [{ at: 0, do: 'C4', button1: 3 }, { at: 0, length: 1, button: 1 }],
    [{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1, button1: 'A3' }],
  ];
  for (const events of invalid) {
    assert.throws(() => resolveSong(songWith(events)), SongError, JSON.stringify(events));
  }
});

test('resolveSong rounds the length up to a whole bar', () => {
  const song = resolveSong(songWith([{ at: 0, do: 'C4' }, { at: 4, length: 1, button: 1 }]));
  assert.equal(song.lengthBeats, 8);
  assert.equal(song.length, 4);
});

test('resolveSong lays out 2/4 rows in groups of four beats', () => {
  const events = [{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }];
  assert.equal(resolveSong(songWith(events, { beatsPerBar: 2 })).beatsPerGroup, 4);
  assert.equal(resolveSong(songWith(events, { beatsPerBar: 3 })).beatsPerGroup, 3);
  assert.equal(resolveSong(songWith(events)).beatsPerGroup, 4);
});

test('a scale position change applies to a note on the same beat, whatever the order', () => {
  const song = resolveSong(songWith([
    { at: 0, do: 'C4' },
    { at: 4, length: 1, button: 1 },
    { at: 4, do: 'C3' },
  ]));
  assert.equal(song.parts[0].notes[0].midi, 48);
});

test('positionAt returns the scale position in effect', () => {
  const song = resolveSong(songWith([
    { at: 0, do: 'C4' },
    { at: 0, length: 1, button: 1 },
    { at: 4, do: 'G3' },
    { at: 4, length: 1, button: 1 },
  ]));
  const part = song.parts[0];
  assert.equal(positionAt(part, -1).doName, 'C4');
  assert.equal(positionAt(part, 1.9).doName, 'C4');
  assert.equal(positionAt(part, 2).doName, 'G3');
});

test('a sixteenth note is the shortest note allowed', () => {
  const song = resolveSong(songWith([{ at: 0, do: 'C4' }, { at: 0, length: 0.25, button: 1 }]));
  assert.equal(song.parts[0].notes[0].lengthBeats, 0.25);
});

test('notes may sit on the triplet grid, snapped to exact thirds', () => {
  const song = resolveSong(songWith([
    { at: 0, do: 'C4' },
    { at: 0, length: 0.333, button: 1 },
    { at: 0.333, length: 0.334, button: 2 },
    { at: 0.6667, length: 0.3333, button: 3 },
    { at: 1, length: 0.6667, button: 4 },
    { at: 1.6667, length: 0.3333, button: 5 },
    { at: 2, length: 0.75, button: 6 },
  ]));
  const notes = song.parts[0].notes;
  assert.deepEqual(notes.map((note) => note.startBeat), [0, 1 / 3, 2 / 3, 1, 5 / 3, 2]);
  assert.deepEqual(notes.map((note) => note.startBeat + note.lengthBeats), [1 / 3, 2 / 3, 1, 5 / 3, 2, 2.75]);
  assert.equal(notes[1].end, (2 / 3) * 0.5);
  assert.deepEqual(notes.map((note) => note.gridBeats), [1 / 3, 1 / 3, 1 / 3, 1 / 3, 1 / 3, 0.25]);
});

test('a note between whole beats is on the sixteenth-note grid', () => {
  const song = resolveSong(songWith([{ at: 0, do: 'C4' }, { at: 1, length: 2, button: 1 }]));
  assert.equal(song.parts[0].notes[0].gridBeats, 0.25);
});

test('a Do change snaps to the triplet grid with its note', () => {
  const song = resolveSong(songWith([
    { at: 0, do: 'C4' },
    { at: 0, length: 1, button: 1 },
    { at: 1.3334, do: 'C3' },
    { at: 1.3333, length: 1, button: 1 },
  ]));
  assert.equal(song.parts[0].notes[1].midi, 48);
});

test('notes must start and end on one grid, sixteenth-note or triplet', () => {
  const offGrid = [
    // A start between grid positions.
    { at: 0.1, length: 1, button: 1 },
    // An end between grid positions.
    { at: 0, length: 0.3, button: 1 },
    // Sixteenth-note triplets.
    { at: 1 / 6, length: 1 / 6, button: 1 },
    // A third written with too few decimals.
    { at: 0.33, length: 0.67, button: 1 },
    // From the sixteenth-note grid to the triplet grid, and back.
    { at: 0.25, length: 5 / 12, button: 1 },
    { at: 1 / 3, length: 5 / 12, button: 1 },
    { at: 0.5, length: 1 / 6, button: 1 },
  ];
  for (const note of offGrid) {
    assert.throws(() => resolveSong(songWith([{ at: 0, do: 'C4' }, note])), SongError, JSON.stringify(note));
  }
});

test('resolveSong rejects invalid songs', () => {
  const invalid = [
    songWith([{ at: 0, length: 1, button: 1 }]),
    songWith([{ at: 0, do: 'C4' }, { at: 0, length: 2, button: 1 }, { at: 1, length: 1, button: 2 }]),
    songWith([{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 9 }]),
    songWith([{ at: 0, do: 'C4' }, { at: 0, length: 0, button: 1 }]),
    songWith([{ at: 0, do: 'C4' }, { at: 0, length: 0.2, button: 1 }]),
    songWith([{ at: 0, do: 'H4' }, { at: 0, length: 1, button: 1 }]),
    songWith([{ at: 0, do: 'C4' }]),
    songWith([{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }], { format: 2 }),
    songWith([{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }], { tempo: 0 }),
    songWith([{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }], { beatsPerBar: 6 }),
    songWith([{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }], { beatsPerBar: 1 }),
    songWith([{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }], { beatsPerBar: 5 }),
    { ...songWith([]), parts: [{ name: 'Drums', buttons: 'percussion', sound: 'piano', events: [] }] },
  ];
  for (const data of invalid) {
    assert.throws(() => resolveSong(data), SongError);
  }
});

test('every song in the index is valid', () => {
  const files = readSong('index.json');
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.doesNotThrow(() => resolveSong(readSong(file)), file);
  }
});

test('Ode to Joy has the expected melody', () => {
  const song = resolveSong(readSong('ode-to-joy.json'));
  assert.deepEqual(song.parts.map((part) => [part.label, part.melody]), [
    ['Flute', true], ['Bassoon', false], ['Choir', false], ['Strings', false], ['Contrabass', false], ['Timpani', false],
  ]);
  const melody = song.parts[0].notes.map((note) => note.midi);
  // F♯ F♯ G A | A G F♯ E | D D E F♯ | F♯ E E, in the flute's octave
  assert.deepEqual(melody.slice(0, 15), [78, 78, 79, 81, 81, 79, 78, 76, 74, 74, 76, 78, 78, 76, 76]);
  // The lowest note is the A below Do, within the flute's range.
  assert.equal(Math.min(...melody), 69);
  assert.equal(song.lengthBeats, 64);
  for (const part of song.parts) {
    const last = part.notes[part.notes.length - 1];
    assert.equal(last.startBeat + last.lengthBeats, 64, part.label);
  }
});

test('the chord part of Ode to Joy fits on buttons 1 to 8 with no modifier', () => {
  const chords = resolveSong(readSong('ode-to-joy.json')).parts.find((part) => part.buttons === 'chords');
  assert.ok(chords.chords.length <= 8);
  assert.ok(chords.notes.every((note) => !note.sharp && !note.octave));
});

test('When the Saints has melody, chords, bass and drums, using every drum sound', () => {
  const song = resolveSong(readSong('when-the-saints.json'));
  assert.deepEqual(song.parts.map((part) => [part.label, part.buttons, part.melody]), [
    ['Trumpet', 'scale', true], ['Clarinet', 'scale', false], ['Trombone', 'scale', false],
    ['Banjo', 'chords', false], ['Tuba', 'scale', false], ['Pop drums', 'drums', false],
  ]);
  // "Oh when the saints": F A B♭ C, after an empty first beat.
  assert.deepEqual(song.parts[0].notes.slice(0, 4).map((note) => [note.startBeat, note.midi]), [[1, 65], [2, 69], [3, 70], [4, 72]]);
  const drums = song.parts[5];
  assert.deepEqual([...new Set(drums.notes.map((note) => note.button))].sort(), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  // The tambourine plays only the second time through, from bar 17.
  const secondTime = 16 * 4;
  assert.ok(drums.notes.filter((note) => note.button === 8).every((note) => note.startBeat >= secondTime));
  for (const part of song.parts) {
    const last = part.notes[part.notes.length - 1];
    assert.ok(last.startBeat + last.lengthBeats <= song.lengthBeats, part.label);
  }
});

test('Minuet in G has the expected melody', () => {
  const song = resolveSong(readSong('minuet-in-g.json'));
  assert.deepEqual(song.parts.map((part) => [part.label, part.melody]), [['Violin', true], ['Oboe', false], ['Harpsichord', false], ['Cello', false]]);
  const melody = song.parts[0].notes.map((note) => note.midi);
  // D G A B C | D G G
  assert.deepEqual(melody.slice(0, 8), [74, 67, 69, 71, 72, 74, 67, 67]);
  // The second half opens on B and passes through C♯.
  const secondHalf = song.parts[0].notes.find((note) => note.startBeat === 48);
  assert.equal(secondHalf.midi, 83);
  assert.ok(melody.includes(73));
  // Each half is played once, without repeats: 32 bars of 3/4.
  assert.equal(song.lengthBeats, 96);
  assert.equal(song.countIn.beats, 9);
  for (const part of song.parts) {
    const last = part.notes[part.notes.length - 1];
    assert.equal(last.startBeat + last.lengthBeats, 96, part.label);
  }
});

test('the count-in is three 4/4 bars: silent, two half notes, four quarter notes', () => {
  for (const beatsPerBar of [2, 4]) {
    assert.deepEqual(countIn(beatsPerBar), { beats: 12, clicks: [-8, -6, -4, -3, -2, -1] });
  }
});

test('a 3/4 song counts in with three 3/4 bars: silent, beats 1 and 3, every beat', () => {
  assert.deepEqual(countIn(3), { beats: 9, clicks: [-6, -4, -3, -2, -1] });
});

test('resolveSong attaches the count-in for its time signature', () => {
  const events = [{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }];
  assert.equal(resolveSong(songWith(events, { beatsPerBar: 3 })).countIn.beats, 9);
  assert.equal(resolveSong(songWith(events)).countIn.beats, 12);
});

const twoBars = [{ at: 0, do: 'C4' }, { at: 0, length: 4, button: 1 }, { at: 4, length: 4, button: 2 }];

test('a song with no tempo changes keeps one tempo', () => {
  const song = resolveSong(songWith(twoBars));
  assert.deepEqual(song.tempoChanges, []);
  assert.equal(song.length, 4);
});

test('tempo changes place notes, scale positions and the end by the tempo map', () => {
  const song = resolveSong(songWith([
    { at: 0, do: 'C4' },
    { at: 0, length: 2, button: 1 },
    { at: 2, do: 'D4' },
    { at: 2, length: 2, button: 1 },
    { at: 4, length: 4, button: 2 },
  ], { tempo: 120, tempoChanges: [{ at: 3, tempo: 60 }, { at: 4.5, tempo: 240 }] }));
  const notes = song.parts[0].notes;
  // Beat 3 is at 1.5 s, so the note across the change ends at 1.5 + 1 = 2.5 s.
  // Beat 4.5 is at 3 s, and the last note ends 3.5 beats at 240 later.
  assert.deepEqual(notes.map((note) => [note.start, note.end]), [[0, 1], [1, 2.5], [2.5, 3.875]]);
  assert.deepEqual(notes.map((note) => note.beatLength), [0.5, 0.5, 1]);
  assert.equal(song.parts[0].positions[1].time, 1);
  assert.deepEqual(song.tempoChanges, [{ beat: 3, tempo: 60, time: 1.5 }, { beat: 4.5, tempo: 240, time: 3 }]);
  assert.equal(song.length, 3.875);
  assert.equal(song.tempo, 120);
});

test('a drum hit is a sixteenth note long at the tempo where it is', () => {
  const song = resolveSong({
    format: 1, title: 'Test', tempo: 120, beatsPerBar: 4, tempoChanges: [{ at: 1.25, tempo: 60 }],
    parts: [{ name: 'Drums', buttons: 'drums', events: [{ at: 1, button: 1 }, { at: 1.25, button: 2 }] }],
  });
  const [first, second] = song.parts[0].notes;
  assert.deepEqual([first.start, first.end], [0.5, 0.625]);
  assert.deepEqual([second.start, second.end], [0.625, 0.875]);
});

test('tempo changes must be steps on the sixteenth-note or triplet grid, after the start and in order', () => {
  const invalid = [
    { at: 0, tempo: 100 },
    { at: 1.1, tempo: 100 },
    { at: 1 / 6, tempo: 100 },
    { at: 2, tempo: 0 },
    { at: 2 },
    { tempo: 100 },
    5,
  ].map((change) => [change]);
  invalid.push([{ at: 2, tempo: 100 }, { at: 2, tempo: 90 }]);
  invalid.push([{ at: 2, tempo: 100 }, { at: 1, tempo: 90 }]);
  for (const tempoChanges of invalid) {
    assert.throws(() => resolveSong(songWith(twoBars, { tempoChanges })), SongError, JSON.stringify(tempoChanges));
  }
  assert.throws(() => resolveSong(songWith(twoBars, { tempoChanges: {} })), SongError);
  assert.doesNotThrow(() => resolveSong(songWith(twoBars, { tempoChanges: [{ at: 0.25, tempo: 100 }, { at: 0.5, tempo: 100.5 }] })));
});

test('tempo and volume changes may be on the triplet grid, rounded as in JSON', () => {
  const song = resolveSong({
    format: 1, title: 'Test', tempo: 60, beatsPerBar: 4,
    tempoChanges: [{ at: 1.3333, tempo: 120 }, { at: 1.6667, tempo: 60 }, { at: 1.75, tempo: 120 }],
    parts: [{ name: 'Melody', buttons: 'scale', events: [
      { at: 0, do: 'C4' },
      { at: 1, length: 0.3333, button: 1 },
      { at: 1.3333, volume: 0.5 },
      { at: 1.3333, length: 0.3334, button: 2 },
      { at: 1.6667, volume: 1 },
      { at: 1.6667, length: 0.3333, button: 3 },
    ] }],
  });
  assert.deepEqual(song.tempoChanges.map((change) => change.beat), [4 / 3, 5 / 3, 1.75]);
  // A third of a beat at 60, then at 120, then a twelfth at 60.
  assert.ok(near(song.tempoChanges[1].time, 1 + 1 / 3 + 1 / 6));
  assert.ok(near(song.tempoChanges[2].time, 1 + 1 / 3 + 1 / 6 + 1 / 12));
  const melody = song.parts[0];
  assert.deepEqual(melody.volumes, [{ beat: 0, volume: 1 }, { beat: 4 / 3, volume: 0.5 }, { beat: 5 / 3, volume: 1 }]);
  assert.deepEqual(melody.notes.map((note) => note.loudness), [1, loudness(0.8, 0.5), 1]);
});

test('every song without its tempo changes resolves exactly as it would at one fixed tempo', () => {
  for (const file of readSong('index.json')) {
    const { tempoChanges, ...data } = readSong(file);
    const song = resolveSong(data);
    const seconds = 60 / data.tempo;
    assert.equal(song.length, song.lengthBeats * seconds, file);
    for (const part of song.parts) {
      for (const note of part.notes) {
        const lengthBeats = part.buttons === 'drums' ? 0.25 : note.lengthBeats;
        assert.equal(note.start, note.startBeat * seconds, file);
        assert.equal(note.end, (note.startBeat + lengthBeats) * seconds, file);
        assert.equal(note.beatLength, seconds, file);
      }
      for (const position of part.positions) {
        assert.equal(position.time, position.beat * seconds, file);
      }
    }
  }
});

const near = (a, b) => Math.abs(a - b) < 1e-12;

test('a note with no velocity at full volume has a loudness of 1', () => {
  assert.equal(loudness(DEFAULT_VELOCITY), 1);
  assert.equal(loudness(DEFAULT_VELOCITY, 1), 1);
  // MIDI's usual curve: the square of each.
  assert.ok(near(loudness(0.4), 0.25));
  assert.ok(near(loudness(1), 1.5625));
  assert.ok(near(loudness(0.8, 0.5), 0.25));
  assert.ok(near(loudness(0.4, 0.5), 0.0625));
  assert.equal(loudness(0), 0);
});

test('every note, chord and drum hit carries its velocity and the volume at its start', () => {
  const song = resolveSong({
    format: 1, title: 'Test', tempo: 60, beatsPerBar: 4,
    parts: [
      { name: 'Melody', buttons: 'scale', sound: 'piano', events: [
        { at: 0, do: 'C4' },
        { at: 0, length: 2, button: 1 },
        // A change during a held note does not change it.
        { at: 1, volume: 0.5 },
        { at: 2, length: 1, button: 2, velocity: 0.4 },
        { at: 3, length: 1, button: 3 },
        { at: 3, volume: 1 },
      ] },
      { name: 'Chords', buttons: 'chords', sound: 'strings', events: [
        { at: 0, volume: 0.5 },
        { at: 0, length: 1, notes: ['C3', 'E3', 'G3'], velocity: 1 },
      ] },
      { name: 'Drums', buttons: 'drums', events: [{ at: 0, button: 5, velocity: 1 }, { at: 1, button: 4 }] },
    ],
  });
  const [melody, chords, drums] = song.parts;
  assert.deepEqual(melody.notes.map((note) => note.loudness), [1, loudness(0.4, 0.5), 1]);
  assert.deepEqual(melody.volumes, [{ beat: 0, volume: 1 }, { beat: 1, volume: 0.5 }, { beat: 3, volume: 1 }]);
  assert.ok(near(chords.notes[0].loudness, loudness(1, 0.5)));
  assert.deepEqual(drums.notes.map((note) => note.loudness), [loudness(1), 1]);
  assert.deepEqual(drums.notes.map((note) => note.loudnesses), [[loudness(1)], [1]]);
});

test('a chord has at most eight notes', () => {
  const chordSong = (notes) => songWith([], {
    parts: [{ name: 'Chords', buttons: 'chords', sound: 'strings', events: [{ at: 0, length: 1, notes }] }],
  });
  const eight = ['C3', 'D3', 'E3', 'F3', 'G3', 'A3', 'B3', 'C4'];
  assert.deepEqual(resolveSong(chordSong(eight)).parts[0].notes[0].midis, [48, 50, 52, 53, 55, 57, 59, 60]);
  assert.throws(() => resolveSong(chordSong([...eight, 'D4'])), (error) => error instanceof SongError &&
    error.message === 'Part 1, beat 0: the chord has 9 notes, and a chord has at most 8.');
});

test('velocity and volume changes must be from 0 to 1, and volume changes on the sixteenth-note or triplet grid', () => {
  const melody = (events) => songWith([{ at: 0, do: 'C4' }, { at: 0, length: 4, button: 1 }, ...events]);
  const invalid = [
    songWith([{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1, velocity: 1.1 }]),
    songWith([{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1, velocity: -0.1 }]),
    songWith([{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1, velocity: '0.5' }]),
    melody([{ at: 1, volume: 1.5 }]),
    melody([{ at: 1, volume: -1 }]),
    melody([{ at: 1, volume: null }]),
    melody([{ at: 1 / 6, volume: 0.5 }]),
    melody([{ at: 1, volume: 0.5 }, { at: 1, volume: 0.6 }]),
    // One position written once as a third and once rounded, as in JSON.
    melody([{ at: 1 / 3, volume: 0.5 }, { at: 0.3333, volume: 0.6 }]),
    melody([{ at: 0, volume: 0.5 }, { at: 0, volume: 0.6 }]),
    melody([{ at: 1, volume: 0.5, button: 2 }]),
    melody([{ at: 1, volume: 0.5, length: 1 }]),
  ];
  for (const data of invalid) {
    assert.throws(() => resolveSong(data), SongError, JSON.stringify(data.parts[0].events));
  }
  assert.doesNotThrow(() => resolveSong(melody([{ at: 0, volume: 0 }, { at: 2.25, volume: 1 }])));
});

test('songs with no velocity or volume changes sound as before', () => {
  for (const file of readSong('index.json')) {
    const data = readSong(file);
    const marked = data.parts.some((part) => part.events.some((event) => 'velocity' in event || 'volume' in event));
    if (marked) {
      continue;
    }
    // A part's mix volume still applies, as a level the song chose.
    for (const part of resolveSong(data).parts) {
      assert.ok(part.notes.every((note) => note.loudness === part.mix.volume ** 2), `${file} ${part.label}`);
    }
  }
});

test('a part’s mix has its volume, pan and reverb, each optional', () => {
  const events = [{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }];
  const plain = resolveSong(songWith(events)).parts[0];
  assert.deepEqual(plain.mix, { volume: 1, pan: 0, reverb: 0 });
  const mixed = resolveSong({ ...songWith(events), parts: [{ name: 'M', buttons: 'scale', sound: 'piano', mix: { pan: -0.5, volume: 0.5 }, events }] }).parts[0];
  assert.deepEqual(mixed.mix, { volume: 0.5, pan: -0.5, reverb: 0 });
  // The mix's volume multiplies the loudness, squared like the others.
  assert.equal(mixed.notes[0].loudness, 0.25);
  assert.ok(near(loudness(1, 0.5, 0.5), 1.5625 / 16));
});

test('the mix must be in range, with only its own settings', () => {
  const events = [{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }];
  const invalid = [
    { volume: 1.1 }, { volume: -0.1 }, { reverb: 2 }, { pan: 1.5 }, { pan: -2 }, { pan: '0' }, { pan: NaN },
    { echo: 0.5 }, [], 'loud', null,
  ];
  for (const mix of invalid) {
    const data = { ...songWith(events), parts: [{ name: 'M', buttons: 'scale', sound: 'piano', mix, events }] };
    assert.throws(() => resolveSong(data), SongError, JSON.stringify(mix));
  }
});

test('a part plays the instrument it names', () => {
  const part = resolveSong(songWith([{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }])).parts[0];
  assert.equal(part.sound, 'piano');
  assert.equal(part.unknownSound, null);
});

test('a part that names no instrument plays its kind\'s default, silently', () => {
  const song = resolveSong({
    ...songWith([]),
    parts: [
      { name: 'Tune', buttons: 'scale', events: [{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }] },
      { name: 'Chords', buttons: 'chords', events: [{ at: 0, length: 1, notes: ['C3', 'E3', 'G3'] }] },
      { name: 'Drums', buttons: 'drums', events: [{ at: 0, button: 5 }] },
    ],
  });
  assert.deepEqual(song.parts.map((part) => part.sound), ['piano', 'strings', 'pop-drums']);
  assert.deepEqual(soundMessages(song), []);
});

test('an unknown instrument plays the default for its kind, and says which name it did not know', () => {
  const song = resolveSong({
    ...songWith([]),
    parts: [
      { name: 'Tune', buttons: 'scale', sound: 'lead', events: [{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }] },
      { name: 'Chords', buttons: 'chords', sound: 'pop-drums', events: [{ at: 0, length: 1, notes: ['C3', 'E3', 'G3'] }] },
      { name: 'Drums', buttons: 'drums', sound: 'piano', events: [{ at: 0, button: 5 }] },
    ],
  });
  assert.deepEqual(song.parts.map((part) => part.sound), ['piano', 'strings', 'pop-drums']);
  assert.deepEqual(soundMessages(song), [
    'There\'s no instrument "lead" in the game, so that part plays as Piano.',
    'There\'s no instrument "pop-drums" in the game, so that part plays as Strings.',
    'There\'s no drum kit "piano" in the game, so that part plays as Pop drums.',
  ]);
});

test('a part needs no name, and a name in an older file is ignored', () => {
  const events = [{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }];
  const song = resolveSong({ ...songWith(events), parts: [{ buttons: 'scale', sound: 'flute', events }] });
  assert.equal(song.parts[0].label, 'Flute');
  assert.equal(resolveSong(songWith(events)).parts[0].label, 'Piano');
});

test('a composer in an older file is ignored', () => {
  const events = [{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }];
  const song = resolveSong({ ...songWith(events), composer: 'Ludwig van Beethoven' });
  assert.deepEqual(Object.keys(song), Object.keys(resolveSong(songWith(events))));
  assert.equal('composer' in song, false);
});

test('one scale part can be marked as the melody', () => {
  const events = [{ at: 0, do: 'C4' }, { at: 0, length: 1, button: 1 }];
  const chords = { buttons: 'chords', events: [{ at: 0, length: 1, notes: ['C3', 'E3', 'G3'] }] };
  const song = resolveSong({ ...songWith(events), parts: [{ buttons: 'scale', melody: true, events }, { buttons: 'scale', events }] });
  assert.deepEqual(song.parts.map((part) => part.melody), [true, false]);
  assert.throws(() => resolveSong({ ...songWith(events), parts: [{ buttons: 'scale', melody: true, events }, { buttons: 'scale', melody: true, events }] }), /Only one part can be the melody/);
  assert.throws(() => resolveSong({ ...songWith(events), parts: [{ ...chords, melody: true }] }), /only a scale part can be the melody/);
  assert.throws(() => resolveSong({ ...songWith(events), parts: [{ buttons: 'scale', melody: 'yes', events }] }), /"melody" is true or left out/);
});

test('a sound that is not a string is a mistake', () => {
  assert.throws(() => resolveSong({ ...songWith([]), parts: [{ name: 'M', buttons: 'scale', sound: 3, events: [] }] }), /the sound must be a string/);
});

test('every project song names an instrument the game has for each part', () => {
  for (const file of JSON.parse(readFileSync(new URL('../songs/index.json', import.meta.url), 'utf8'))) {
    const data = readSong(file);
    for (const part of data.parts) {
      assert.equal(typeof part.sound, 'string', `${file}, ${part.name}`);
    }
    assert.deepEqual(soundMessages(resolveSong(data)), [], file);
  }
});
