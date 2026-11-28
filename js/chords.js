// Chord parts: which button and modifiers play each chord, and what a press
// sounds. See "Chord parts" in section 9 of docs/design.md.

// The four groups of eight buttons, in the order chords fill them: no
// modifier, then the octave modifier, then the semitone modifier, then both.
export const CHORD_GROUPS = [
  { sharp: false, octave: false },
  { sharp: false, octave: true },
  { sharp: true, octave: false },
  { sharp: true, octave: true },
];

export const MAX_CHORDS = CHORD_GROUPS.length * 8;

// Chords are the same only when their pitches match exactly, octaves
// included, whatever order the notes were written in.
export function chordKey(midis) {
  return [...midis].sort((a, b) => a - b).join(' ');
}

// Assigns buttons to the chords of a part, given its chord events in time
// order, each { midis, names } with the notes sorted from the lowest. Each
// event is one press. The chords are sorted from the most pressed, with
// ties in order of first appearance, and take buttons 1 to 8 of each group
// in turn. Returns the chords, each { key, midis, names, count, button,
// sharp, octave }. A part may have more chords than the groups hold, which
// the caller rejects.
export function assignChords(events) {
  const byKey = new Map();
  for (const { midis, names } of events) {
    const key = chordKey(midis);
    const chord = byKey.get(key);
    if (chord) {
      chord.count++;
    } else {
      byKey.set(key, { key, midis, names, count: 1 });
    }
  }
  // Map keeps the order of first appearance, and the sort is stable.
  const chords = [...byKey.values()].sort((a, b) => b.count - a.count);
  return chords.map((chord, index) => ({
    ...chord,
    button: (index % 8) + 1,
    ...(CHORD_GROUPS[Math.floor(index / 8)] ?? { sharp: true, octave: true }),
  }));
}

// Dummy chords for the buttons a part's own chords leave free, so every
// button sounds a chord. They are three notes from the root on C3 to B3:
// major triads with no modifier, minor triads with the octave modifier,
// root, third and minor seventh with the semitone modifier, and the same
// with a minor third with both. Button 8 repeats button 1's chord. They are
// never correct, since no written note is on their button.
const DUMMY_ROOTS = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'C'];
const DUMMY_NOTES = [
  // No modifier: C, D, E, F, G, A, B, C.
  [['C3', 'E3', 'G3'], ['D3', 'F#3', 'A3'], ['E3', 'G#3', 'B3'], ['F3', 'A3', 'C4'],
    ['G3', 'B3', 'D4'], ['A3', 'C#4', 'E4'], ['B3', 'D#4', 'F#4']],
  // Octave modifier: Cm, Dm, Em, Fm, Gm, Am, Bm, Cm.
  [['C3', 'Eb3', 'G3'], ['D3', 'F3', 'A3'], ['E3', 'G3', 'B3'], ['F3', 'Ab3', 'C4'],
    ['G3', 'Bb3', 'D4'], ['A3', 'C4', 'E4'], ['B3', 'D4', 'F#4']],
  // Semitone modifier: C7, D7, E7, F7, G7, A7, B7, C7.
  [['C3', 'E3', 'Bb3'], ['D3', 'F#3', 'C4'], ['E3', 'G#3', 'D4'], ['F3', 'A3', 'Eb4'],
    ['G3', 'B3', 'F4'], ['A3', 'C#4', 'G4'], ['B3', 'D#4', 'A4']],
  // Both: Cm7, Dm7, Em7, Fm7, Gm7, Am7, Bm7, Cm7.
  [['C3', 'Eb3', 'Bb3'], ['D3', 'F3', 'C4'], ['E3', 'G3', 'D4'], ['F3', 'Ab3', 'Eb4'],
    ['G3', 'Bb3', 'F4'], ['A3', 'C4', 'G4'], ['B3', 'D4', 'A4']],
];
const DUMMY_SUFFIXES = ['', 'm', '7', 'm7'];

// Every button and group's chord: the part's own chords where they are
// assigned, and dummy chords elsewhere. `noteMidi` turns a note name into
// its MIDI number. Returns the 32 chords, each with `dummy` set or not.
export function withDummyChords(chords, noteMidi) {
  const all = [...chords];
  CHORD_GROUPS.forEach((group, groupIndex) => {
    for (let button = 1; button <= 8; button++) {
      if (chordAt(chords, button, group.sharp, group.octave)) {
        continue;
      }
      const names = DUMMY_NOTES[groupIndex][(button - 1) % 7];
      all.push({
        key: null,
        midis: names.map(noteMidi),
        names,
        name: DUMMY_ROOTS[button - 1] + DUMMY_SUFFIXES[groupIndex],
        count: 0,
        button,
        ...group,
        dummy: true,
      });
    }
  });
  return all;
}

// The chord on a button with the given modifiers, or null if there is none.
export function chordAt(chords, button, sharp, octave) {
  return chords.find((chord) => chord.button === button && chord.sharp === sharp && chord.octave === octave) ?? null;
}

export function isChordCorrect(note, input, difficulty) {
  switch (difficulty) {
    case 'beginner':
      return true;
    case 'intermediate':
      return input.button === note.button;
    default:
      return input.button === note.button && input.sharp === note.sharp && input.octave === note.octave;
  }
}
