import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHORD_GROUPS, assignChords, chordAt, chordKey, chordName, chordSections } from '../js/chords.js';
import { createPartJudge, pressChord } from '../js/judge.js';
import { SongError, resolveSong } from '../js/song.js';
import { arrangeSong } from '../tools/arrange-songs.js';

function chordSong(events) {
  return {
    format: 1,
    title: 'Test',
    tempo: 60,
    beatsPerBar: 4,
    parts: [{ name: 'Chords', buttons: 'chords', sound: 'soft', events }],
  };
}

const C = ['C3', 'E3', 'G3'];
const F = ['F3', 'A3', 'C4'];
const G = ['G3', 'B3', 'D4'];

// One chord event a beat, in the order given.
function eventsOf(...chords) {
  return chords.map((notes, at) => ({ at, length: 1, notes }));
}

function label({ button, sharp, octave }) {
  return `${button}${sharp ? '9' : ''}${octave ? '0' : ''}`;
}

test('chordKey compares sorted pitches, so the order written does not matter', () => {
  assert.equal(chordKey([67, 60, 64]), chordKey([60, 64, 67]));
  assert.notEqual(chordKey([60, 64, 67]), chordKey([64, 67, 72]));
});

test('chords take buttons from the most pressed, ties in order of first appearance', () => {
  const part = resolveSong(chordSong(eventsOf(G, C, F, C, F, C))).parts[0];
  // C three times, then F and G twice and once. F appears after G but is
  // pressed more.
  assert.deepEqual(part.chords.map((chord) => [chord.names.join(' '), label(chord)]), [
    ['C3 E3 G3', '1'],
    ['F3 A3 C4', '2'],
    ['G3 B3 D4', '3'],
  ]);
  assert.deepEqual(part.notes.map((note) => note.button), [3, 1, 2, 1, 2, 1]);
  assert.deepEqual(part.chords.map((chord) => chord.count), [3, 2, 1]);
});

test('a tie goes to the chord that appears first', () => {
  const part = resolveSong(chordSong(eventsOf(F, G, G, F))).parts[0];
  assert.deepEqual(part.chords.map((chord) => chord.names[0]), ['F3', 'G3']);
});

test('the notes of a chord may be written in any order', () => {
  const part = resolveSong(chordSong(eventsOf(['G3', 'C3', 'E3'], C))).parts[0];
  assert.equal(part.chords.length, 1);
  assert.deepEqual(part.notes[0].midis, [48, 52, 55]);
  assert.deepEqual(part.notes[0].names, ['C3', 'E3', 'G3']);
});

test('the octave makes two chords different', () => {
  const part = resolveSong(chordSong(eventsOf(C, ['E3', 'G3', 'C4'], ['C4', 'E4', 'G4']))).parts[0];
  assert.equal(part.chords.length, 3);
  assert.deepEqual(part.notes.map((note) => note.button), [1, 2, 3]);
});

test('chords beyond eight take the octave group, then semitone, then both', () => {
  // 32 different chords, each one note higher than the last, pressed fewer
  // times the later they come.
  const events = [];
  let at = 0;
  for (let i = 0; i < 32; i++) {
    for (let n = 0; n < 32 - i; n++) {
      events.push({ at: at++, length: 1, notes: [`C${2 + Math.floor(i / 12)}`, `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][i % 12]}5`] });
    }
  }
  const { chords } = resolveSong(chordSong(events)).parts[0];
  assert.equal(chords.length, 32);
  const labels = chords.map(label);
  assert.deepEqual(labels.slice(0, 8), ['1', '2', '3', '4', '5', '6', '7', '8']);
  assert.deepEqual(labels.slice(8, 16), ['10', '20', '30', '40', '50', '60', '70', '80']);
  assert.deepEqual(labels.slice(16, 24), ['19', '29', '39', '49', '59', '69', '79', '89']);
  assert.deepEqual(labels.slice(24), ['190', '290', '390', '490', '590', '690', '790', '890']);
  assert.equal(chordAt(chords, 3, false, true), chords[10]);
  assert.equal(chordAt(chords, 3, true, false), chords[18]);
});

// A chord of C2 and a note `i` steps up the white keys from C3, so that
// each `i` is a different chord.
function nthChord(i) {
  return ['C2', `${['C', 'D', 'E', 'F', 'G', 'A', 'B'][i % 7]}${3 + Math.floor(i / 7)}`];
}

test('a part of 32 chords or fewer stays one section, as before', () => {
  const events = Array.from({ length: 32 }, (_, i) => ({ at: i, length: 1, notes: nthChord(i) }));
  const part = resolveSong(chordSong(events)).parts[0];
  assert.equal(part.sections.length, 1);
  assert.equal(part.sections[0].chords, part.notes[0].section.chords);
  assert.deepEqual(part.chords, part.sections[0].chords);
  assert.equal(part.buttonChords, part.sections[0].buttonChords);
  // The 32nd chord takes the last place: 8 with both modifiers.
  assert.equal(label(part.notes[31]), '890');
});

test('chordSections starts a section where a 33rd distinct chord would appear', () => {
  const event = (i) => ({ midis: [i] });
  const thirtyTwo = Array.from({ length: 32 }, (_, i) => event(i));
  // Chords already in the section stay in it.
  const sections = chordSections([...thirtyTwo, event(5), event(32), event(0)]);
  assert.deepEqual(sections.map((section) => section.length), [33, 2]);
  assert.deepEqual(chordSections(thirtyTwo).map((section) => section.length), [32]);
  assert.deepEqual(chordSections([]), []);
});

test('each section is assigned afresh, counting its own presses', () => {
  // 32 chords, then the first again; then a 33rd chord twice and the first
  // chord twice, which starts a second section.
  const order = [...Array.from({ length: 32 }, (_, i) => i), 0, 32, 32, 0, 0];
  const events = order.map((i, at) => ({ at, length: 1, notes: nthChord(i) }));
  const part = resolveSong(chordSong(events)).parts[0];
  assert.equal(part.sections.length, 2);
  assert.deepEqual(part.notes.map((note) => part.sections.indexOf(note.section)), [...Array(33).fill(0), 1, 1, 1, 1]);
  const [first, second] = part.sections;
  assert.deepEqual([first.startBeat, second.startBeat], [0, 33]);
  assert.equal(first.chords.length, 32);
  // In the second section both are pressed twice, so the 33rd chord, which
  // comes first, takes button 1.
  assert.deepEqual(second.chords.map((chord) => [chord.names.join(' '), chord.count, label(chord)]), [
    ['C2 G7', 2, '1'],
    ['C2 C3', 2, '2'],
  ]);
  // The first chord moves between sections: button 1 in the first, where
  // it is pressed most, and button 2 in the second.
  assert.equal(label(part.notes[0]), '1');
  assert.equal(label(part.notes[35]), '2');
  assert.equal(part.notes[35].chord, second.chords[1]);
  // Each section fills its free buttons with dummy chords.
  assert.equal(second.buttonChords.length, 32);
  assert.equal(second.buttonChords.filter((chord) => chord.dummy).length, 30);
});

test('a press sounds the chords of the section of the note it is matched to, or the nearest', () => {
  const order = [...Array.from({ length: 32 }, (_, i) => i), 32];
  const events = order.map((i, at) => ({ at, length: 1, notes: nthChord(i) }));
  const part = resolveSong(chordSong(events)).parts[0];
  const [first, second] = part.sections;
  // Button 2 plays the second chord in the first section, and a dummy in the
  // second, which has one chord.
  assert.deepEqual(pressChord(part, 'advanced', press(2), null, 1), first.chords[1].midis);
  assert.deepEqual(pressChord(part, 'advanced', press(2), null, 32), chordAt(second.buttonChords, 2, false, false).midis);
  assert.ok(chordAt(second.buttonChords, 2, false, false).dummy);
  assert.deepEqual(pressChord(part, 'advanced', press(1), part.notes[32], 31.9), second.chords[0].midis);
});

test('assignChords counts each event as one press', () => {
  const chord = { midis: [60, 64, 67], names: ['C4', 'E4', 'G4'] };
  assert.equal(assignChords([chord, chord, chord, chord])[0].count, 4);
});

test('invalid chord parts are rejected', () => {
  const invalid = [
    [{ at: 0, length: 1, notes: [] }],
    [{ at: 0, length: 1 }],
    [{ at: 0, length: 1, notes: ['C3', 'H3'] }],
    [{ at: 0, length: 1, notes: ['C3', 'C3'] }],
    [{ at: 0, length: 1, notes: ['C3', 'B#2'] }],
    [{ at: 0, length: 1, notes: C, button: 1 }],
    [{ at: 0, length: 1, notes: C, octave: true }],
    [{ at: 0, do: 'C4' }, { at: 0, length: 1, notes: C }],
    [{ at: 0, notes: C }],
    [{ at: 0.1, length: 1, notes: C }],
    [{ at: 0, length: 2, notes: C }, { at: 1, length: 1, notes: F }],
    [],
  ];
  for (const events of invalid) {
    assert.throws(() => resolveSong(chordSong(events)), SongError, JSON.stringify(events));
  }
});

test('the arrangement tool leaves chord parts alone and counts their chords', () => {
  const data = chordSong(eventsOf(C, F, C));
  const before = JSON.stringify(data);
  const [report] = arrangeSong(data);
  assert.equal(JSON.stringify(data), before);
  assert.deepEqual(report.chords, { chords: 2, sections: 1, modifierPresses: 0 });
});

// Nine chords, so the ninth takes button 1 with the octave modifier. C is
// pressed most, then the eight others once each in order. The last, at beat
// 9, is the ninth: C3–E3–A3, on 1 with "0".
function nineChordPart() {
  const others = [F, G, ['A2', 'C3', 'E3'], ['D3', 'F3', 'A3'], ['E3', 'G3', 'B3'], ['B2', 'D3', 'F3'], ['C3', 'F3', 'A3'], ['C3', 'E3', 'A3']];
  return resolveSong(chordSong(eventsOf(C, C, ...others))).parts[0];
}

const press = (button, sharp = false, octave = false) => ({ button, sharp, octave });

test('chord notes take the button and group of their chord', () => {
  const part = nineChordPart();
  const ninth = part.notes[9];
  assert.deepEqual([ninth.button, ninth.sharp, ninth.octave], [1, false, true]);
  assert.equal(ninth.chord, part.chords[8]);
});

test('beginner: any button plays the written chord', () => {
  const part = nineChordPart();
  const judge = createPartJudge(part, 'beginner');
  const result = judge.press(9, press(5, true, false));
  assert.equal(result.correct, true);
  assert.deepEqual(pressChord(part, 'beginner', press(5, true, false), result.note, 9), [48, 52, 57]);
});

test('intermediate: the button decides, and the game supplies the group', () => {
  const part = nineChordPart();
  // The written chord is 1 with "0". Button 1 alone is right.
  const judge = createPartJudge(part, 'intermediate');
  const right = judge.press(9, press(1));
  assert.equal(right.correct, true);
  assert.deepEqual(pressChord(part, 'intermediate', press(1), right.note, 9), [48, 52, 57]);
  // A wrong button is wrong, and sounds its own chord in the written group:
  // on 2 with "0" that is the dummy Dm.
  const other = createPartJudge(part, 'intermediate');
  const wrong = other.press(9, press(2));
  assert.equal(wrong.correct, false);
  assert.deepEqual(pressChord(part, 'intermediate', press(2), wrong.note, 9), [50, 53, 57]);
  // In the group with no modifier, a wrong button sounds its own chord.
  const first = createPartJudge(part, 'intermediate');
  const early = first.press(2, press(3, true, true));
  assert.equal(early.correct, false);
  assert.deepEqual(pressChord(part, 'intermediate', press(3, true, true), early.note, 2), part.chords[2].midis);
  // Modifiers pressed in intermediate do not matter.
  assert.equal(createPartJudge(part, 'intermediate').press(0, press(1, true, true)).correct, true);
});

test('advanced: the button and modifiers must match, with one way to play each chord', () => {
  const part = nineChordPart();
  const cases = [
    [press(1, false, true), true],
    [press(1), false],
    [press(1, true, true), false],
    [press(1, true, false), false],
  ];
  for (const [input, expected] of cases) {
    assert.equal(createPartJudge(part, 'advanced').press(9, input).correct, expected, JSON.stringify(input));
  }
  // It sounds exactly the chord pressed, or the dummy chord on a free button:
  // F7 as F3, A3 and E♭4 on 4 with "9".
  assert.deepEqual(pressChord(part, 'advanced', press(2), null, 9), part.chords[1].midis);
  assert.deepEqual(pressChord(part, 'advanced', press(1, false, true), null, 0), part.chords[8].midis);
  assert.deepEqual(pressChord(part, 'advanced', press(4, true, false), null, 0), [53, 57, 63]);
});

test('advanced: a modifier pressed just after the button still picks the group', () => {
  const part = nineChordPart();
  const judge = createPartJudge(part, 'advanced');
  assert.equal(judge.press(9, press(1)).correct, false);
  const { correct, changed } = judge.amend(9.04, { sharp: false, octave: true });
  assert.equal(correct, true);
  assert.equal(changed, true);
  judge.release(10);
  assert.equal(judge.states[9].score, 100);
});

test('a chord is scored on timing and duration, like a note', () => {
  const part = resolveSong(chordSong([{ at: 1, length: 2, notes: C }])).parts[0];
  const judge = createPartJudge(part, 'advanced');
  judge.press(1.125, press(1));
  judge.release(1.625);
  // Timing 50, duration 25.
  assert.equal(judge.states[0].score, 37.5);
});

test('a new press replaces the held chord', () => {
  const part = resolveSong(chordSong(eventsOf(C, F))).parts[0];
  const judge = createPartJudge(part, 'advanced');
  judge.press(0, press(1));
  judge.press(0.6, press(2));
  assert.equal(judge.states[0].releaseTime, 0.6);
  assert.equal(judge.states[1].result, null);
});

test('the buttons the chords leave free play dummy chords', () => {
  // C, F and G take buttons 1 to 3 with no modifier.
  const part = resolveSong(chordSong(eventsOf(C, F, G))).parts[0];
  const { buttonChords } = part;
  assert.equal(buttonChords.length, 32);
  for (const group of CHORD_GROUPS) {
    for (let button = 1; button <= 8; button++) {
      assert.ok(chordAt(buttonChords, button, group.sharp, group.octave), `${button} ${JSON.stringify(group)}`);
    }
  }
  const names = (sharp, octave) => [1, 2, 3, 4, 5, 6, 7, 8].map((button) => {
    const chord = chordAt(buttonChords, button, sharp, octave);
    return chord.dummy ? chord.name : 'own';
  });
  assert.deepEqual(names(false, false), ['own', 'own', 'own', 'F', 'G', 'A', 'B', 'C']);
  assert.deepEqual(names(false, true), ['Cm', 'Dm', 'Em', 'Fm', 'Gm', 'Am', 'Bm', 'Cm']);
  assert.deepEqual(names(true, false), ['C7', 'D7', 'E7', 'F7', 'G7', 'A7', 'B7', 'C7']);
  assert.deepEqual(names(true, true), ['Cm7', 'Dm7', 'Em7', 'Fm7', 'Gm7', 'Am7', 'Bm7', 'Cm7']);
  // Three notes each, from a root between C3 and B3. Button 8 repeats 1.
  const midis = (button, sharp, octave) => chordAt(buttonChords, button, sharp, octave).midis;
  assert.deepEqual(midis(4, false, false), [53, 57, 60]);
  assert.deepEqual(midis(1, false, true), [48, 51, 55]);
  assert.deepEqual(midis(8, false, true), midis(1, false, true));
  assert.deepEqual(midis(7, false, false), [59, 63, 66]);
  assert.deepEqual(midis(5, true, false), [55, 59, 65]);
  assert.deepEqual(midis(1, true, true), [48, 51, 58]);
  // Only the part's own chords are counted.
  assert.equal(part.chords.length, 3);
});

test('a dummy chord that matches a written chord is still wrong on its own button', () => {
  // The part's only chord is F3–A3–C4, on button 1. The dummy F on button 4
  // is the same three notes.
  const part = resolveSong(chordSong(eventsOf(F))).parts[0];
  assert.deepEqual(chordAt(part.buttonChords, 4, false, false).midis, part.chords[0].midis);
  for (const difficulty of ['intermediate', 'advanced']) {
    assert.equal(createPartJudge(part, difficulty).press(0, press(4)).correct, false, difficulty);
    assert.equal(createPartJudge(part, difficulty).press(0, press(1)).correct, true, difficulty);
  }
});

test('chords are named from their notes, with inversions as slash chords', () => {
  const cases = [
    [['C3', 'E3', 'G3'], 'C'],
    [['A2', 'C3', 'E3'], 'Am'],
    [['B2', 'D3', 'F3'], 'Bdim'],
    [['C3', 'E3', 'G#3'], 'Caug'],
    [['C3', 'D3', 'G3'], 'Csus2'],
    [['C3', 'F3', 'G3'], 'Csus4'],
    [['G2', 'B2', 'D3', 'F3'], 'G7'],
    [['C3', 'E3', 'G3', 'B3'], 'Cmaj7'],
    [['D3', 'F3', 'A3', 'C4'], 'Dm7'],
    // Inversions, and doubled notes.
    [['E3', 'G3', 'C4'], 'C/E'],
    [['C#3', 'E3', 'G3', 'A3'], 'A7/C♯'],
    [['F3', 'Bb3', 'Db4'], 'B♭m/F'],
    [['C3', 'G3', 'C4', 'E4'], 'C'],
    // Spelled as written.
    [['D3', 'F#3', 'A3'], 'D'],
    [['Gb3', 'Bb3', 'Db4'], 'G♭'],
    [['F#3', 'A#3', 'C#4'], 'F♯'],
    // No standard name.
    [['C3', 'Db3', 'D3'], null],
    [['C3', 'E3'], null],
    [['C3', 'E3', 'Bb3'], null],
  ];
  for (const [names, expected] of cases) {
    assert.equal(chordName(names), expected, names.join(' '));
  }
});

test("a part's chords carry their names", () => {
  const part = resolveSong(chordSong(eventsOf(C, ['E3', 'G3', 'C4'], ['C3', 'Db3', 'D3']))).parts[0];
  assert.deepEqual(part.chords.map((chord) => chord.name), ['C', 'C/E', null]);
});
