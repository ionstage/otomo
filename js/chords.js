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
