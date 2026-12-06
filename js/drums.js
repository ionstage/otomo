// Drums parts: the kit, its two groups, and the rules for judging and for
// what a press sounds. See "Percussion parts" in section 9 of
// docs/design.md.

// The ten sounds by button, 0 being the cymbal. `code` is the sound's name
// in a song's text (see js/notation.js), `id` names the synthesised sound
// and `label` is shown on the button.
export const DRUM_KIT = {
  1: { code: 'LT', id: 'tom-low', name: 'Low tom', label: 'Tom L' },
  2: { code: 'MT', id: 'tom-mid', name: 'Mid tom', label: 'Tom M' },
  3: { code: 'HT', id: 'tom-high', name: 'High tom', label: 'Tom H' },
  4: { code: 'HH', id: 'hihat', name: 'Closed hi-hat', label: 'HH' },
  5: { code: 'BD', id: 'kick', name: 'Bass drum', label: 'Kick' },
  6: { code: 'SD', id: 'snare', name: 'Snare', label: 'Snare' },
  7: { code: 'RS', id: 'rim', name: 'Rim', label: 'Rim' },
  8: { code: 'TB', id: 'tambourine', name: 'Tambourine', label: 'Tamb' },
  9: { code: 'OH', id: 'open-hihat', name: 'Open hi-hat', label: 'Open HH' },
  0: { code: 'CY', id: 'cymbal', name: 'Cymbal', label: 'Cym' },
};

export function isDrumButton(button) {
  return Number.isInteger(button) && button >= 0 && button <= 9;
}

// Group A is buttons 1 to 4, 9 and 0, and group B buttons 5 to 8. Only one
// sound from each group plays at a time.
export function drumGroup(button) {
  return button >= 5 && button <= 8 ? 'B' : 'A';
}

// The notes a player plays in each difficulty. In advanced mode they are the
// written notes, each group judged on its own. In beginner and intermediate
// modes a pair is merged into one note on its group B button that sounds
// both, and there are no groups to judge.
export function drumNotes(part, difficulty) {
  if (difficulty === 'advanced') {
    return part.notes;
  }
  const merged = [];
  for (const note of part.notes) {
    const previous = merged[merged.length - 1];
    if (previous && previous.startBeat === note.startBeat) {
      // The part is sorted with group A first at each moment.
      // Each sound keeps its own loudness, and the pair counts as the
      // louder of the two.
      merged[merged.length - 1] = {
        ...note,
        sounds: [...previous.sounds, ...note.sounds],
        loudnesses: [...previous.loudnesses, ...note.loudnesses],
        loudness: Math.max(previous.loudness, note.loudness),
        merged: [previous, note],
      };
    } else {
      merged.push(note);
    }
  }
  return merged;
}

export function isDrumCorrect(note, input, difficulty) {
  return difficulty === 'beginner' || input.button === note.button;
}

// The drum sounds a press plays, each { button, loudness }. Beginner plays
// the written sounds of the matched note, or of the nearest one.
// Intermediate plays both sounds of a pair only for its group B button, and
// otherwise, like advanced, the button pressed. A press that plays its
// matched note sounds at that note's loudness, each sound at its own, and
// any other press at the loudness of the nearest note.
export function drumPressSounds(notes, difficulty, input, matchedNote, time) {
  const written = (note) => note.sounds.map((button, i) => ({ button, loudness: note.loudnesses[i] }));
  if (difficulty === 'beginner') {
    return written(matchedNote ?? nearest(notes, time));
  }
  if (matchedNote && input.button === matchedNote.button) {
    if (difficulty === 'intermediate') {
      return written(matchedNote);
    }
    return [{ button: input.button, loudness: matchedNote.loudness }];
  }
  return [{ button: input.button, loudness: nearest(notes, time).loudness }];
}

function nearest(notes, time) {
  let found = notes[0];
  for (const note of notes) {
    if (Math.abs(note.start - time) < Math.abs(found.start - time)) {
      found = note;
    }
  }
  return found;
}
