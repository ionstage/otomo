import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeMistake, readSong } from '../js/notation.js';
import { WriteError, writeSong } from '../js/notation-write.js';

function read(text) {
  const result = readSong(text);
  assert.deepEqual(result.mistakes.map(describeMistake), []);
  return result.song;
}

// Reading what the writer wrote gives the same song, and writing that
// gives the same text.
function roundTrip(song) {
  const text = writeSong(song);
  assert.deepEqual(read(text), song);
  assert.equal(writeSong(read(text)), text);
  return text;
}

const SONG = `title: Test
composer: Someone
tempo: 110
time: 4/4
tempo changes:
  3.2: 126
  5: 96.5

part: flute, melody
volume: 90
reverb: 30
volume changes:
  1: 70
  3: 100
positions:
  1: F from C4
  4: F4
| . C4 [A4 Bb4] [C5 - D5] | [- C5 -] B4 - - | - [. F4@100] [A4 B4] [C5 . D5@55 .] | F4 - - - |
| - - . . |

part: strings
pan: -40
F = F3 A3 C4
C7/E = E3 G3 Bb3 C4
X1 = C3 D3 F#3 G3
F_2 = F4 A4 C5
| F - C7/E - | F@100 F X1 X1 | F_2 - - - | F - - - |

part:
A | [HH HH] [HH HH] [HH HH] [HH OH] | CY [LT MT HT] [. HH] HH |
B | BD SD [BD BD] SD | BD [. RS . TB] . . |
`;

test('the writer lays out a song as the design describes', () => {
  const song = read(SONG);
  assert.equal(writeSong(song), SONG);
});

test('reading what the writer wrote gives the same song', () => {
  roundTrip(read(SONG));
  roundTrip(read('title: T\ntempo: 90\ntime: 3/4\npart:\n| . . G4 | C5 - - | - - - | - . . |\n'));
  roundTrip(read('title: T\ntempo: 90\ntime: 2/4\npart:\nB | BD [SD SD] | [BD . . BD] SD |\n'));
});

test('tempo changes, volume changes and scale positions on the triplet grid are written as bar.beat.tN', () => {
  const text = `title: Triplets
tempo: 100
time: 4/4
tempo changes:
  1.2.t2: 90
  1.2.t3: 80
  1.3.2: 70

part: piano
volume changes:
  1.2.t3: 50
positions:
  1: C4
  1.2.t3: G3
| C4 [D4 E4 A4] G4 - |
`;
  const song = read(text);
  assert.deepEqual(song.tempoChanges, [{ at: 1.3333, tempo: 90 }, { at: 1.6667, tempo: 80 }, { at: 2.25, tempo: 70 }]);
  assert.equal(writeSong(song), text);
  roundTrip(song);
});

test('a song from JSON with its parts in any form gives the same song back', () => {
  const song = {
    format: 1,
    title: 'From JSON',
    tempo: 100,
    beatsPerBar: 4,
    parts: [
      {
        buttons: 'scale',
        melody: true,
        sound: 'strings',
        mix: { volume: 0.55, pan: 0.25, reverb: 0.1 },
        events: [
          { at: 0, do: 'D4', button1: 'A3' },
          { at: 0, volume: 0.4 },
          { at: 0, length: 0.25, button: 1 },
          { at: 0.25, length: 0.75, button: 8, sharp: true, octave: true, velocity: 0.35 },
          { at: 2, length: 0.6667, button: 3 },
          { at: 2.6667, length: 1.3333, button: 4, sharp: true },
          { at: 4.75, volume: 0.9 },
          { at: 4.75, length: 4.25, button: 5, octave: true },
        ],
      },
      {
        buttons: 'scale',
        sound: 'acoustic-bass',
        events: [
          { at: 0, do: 'Bb2' },
          { at: 0, length: 4, button: 1 },
          { at: 8, do: 'Eb2', button1: 'Bb1' },
          { at: 8, length: 1, button: 1 },
        ],
      },
    ],
  };
  const text = roundTrip(song);
  assert.match(text, /part: strings, melody\n/);
  assert.match(text, /positions:\n {2}1: Bb2\n {2}3: Eb from Bb1\n/);
  assert.match(text, /\| \[A3 A#5@35 - -\] \. \[C#4 - D#4\] - \| \[\. \. \. E5\] - - - \|/);
});

test('a sharp note is spelled from its button in the key', () => {
  const song = {
    format: 1,
    title: 'Sharps',
    tempo: 100,
    beatsPerBar: 4,
    parts: [{
      buttons: 'scale',
      sound: 'piano',
      events: [
        { at: 0, do: 'F4' },
        // Bb raised is B, and E raised is E#, not F.
        { at: 0, length: 1, button: 4, sharp: true },
        { at: 1, length: 1, button: 7, sharp: true },
        { at: 2, length: 1, button: 7, sharp: true, octave: true },
        { at: 3, length: 1, button: 1 },
      ],
    }],
  };
  assert.match(writeSong(song), /\| B4 E#5 E#6 F4 \|/);
  // The text says nothing of buttons, so reading it plays each note the
  // cheapest way: E#5 is F5, on button 8.
  assert.deepEqual(read(writeSong(song)).parts[0].events[2], { at: 1, length: 1, button: 8 });
});

test('a beat mixing sixteenth notes and triplets cannot be written', () => {
  const song = {
    format: 1,
    title: 'Mixed',
    tempo: 100,
    beatsPerBar: 4,
    parts: [{
      buttons: 'scale',
      sound: 'piano',
      events: [
        { at: 0, do: 'C4' },
        { at: 0, length: 0.3333, button: 1 },
        { at: 0.5, length: 0.5, button: 2 },
      ],
    }],
  };
  assert.throws(() => writeSong(song), (error) => error instanceof WriteError && /Part 1, at 1, mixes/.test(error.message));
});

test('a part\'s heading names its instrument, a drums part\'s kit only when it names one, and an unknown name as it is', () => {
  const song = {
    format: 1, title: 'T', tempo: 100, beatsPerBar: 4,
    parts: [
      { buttons: 'scale', sound: 'lead', events: [{ at: 0, do: 'C4' }, { at: 0, length: 4, button: 1 }] },
      { buttons: 'drums', sound: 'pop-drums', events: [{ at: 0, button: 5 }] },
    ],
  };
  const text = writeSong(song);
  assert.match(text, /part: lead\n/);
  assert.match(text, /part: pop-drums\n/);
  assert.match(writeSong({ ...song, parts: [song.parts[1], { buttons: 'drums', events: [{ at: 0, button: 5 }] }] }), /part: pop-drums\nB \| BD \. \. \. \|\n\npart:\nB/);
});
