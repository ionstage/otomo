// Matches presses to notes and scores them. See section 5 of docs/design.md.
// All times are in seconds from the start of the song.

import { chordAt, isChordCorrect } from './chords.js';
import { drumGroup, drumNotes, isDrumCorrect } from './drums.js';
import { buttonMidi } from './pitch.js';

export const DIFFICULTIES = ['beginner', 'intermediate', 'advanced'];

export const MATCH_WINDOW = 0.2;
export const PERFECT_WINDOW = 0.05;
// A modifier changed this soon after a note press still counts for it, so the
// note and its modifiers can be pressed together in any order.
export const LATE_MODIFIER_WINDOW = 0.06;

// Extra time before an unpressed note counts as missed, so that a press
// handled slightly after a frame has passed the window is still matched.
const MISS_GRACE = 0.1;

export function timingScore(offset) {
  const distance = Math.abs(offset);
  if (distance <= PERFECT_WINDOW) {
    return 100;
  }
  if (distance >= MATCH_WINDOW) {
    return 0;
  }
  return (100 * (MATCH_WINDOW - distance)) / (MATCH_WINDOW - PERFECT_WINDOW);
}

// Whether a release counts as holding to the end. The player needs a moment to
// release before pressing again, a slightly shorter note can sound natural, and
// some sounds ring on after the button is released. Notes shorter than a beat
// have no duration check. Longer notes may be released early by up to half
// their length or one beat, whichever is less. The beat is a beat at the
// tempo of the note's start.
export function heldToEnd(note, releaseTime) {
  if (note.lengthBeats < 1) {
    return true;
  }
  const length = note.end - note.start;
  return note.end - releaseTime <= Math.min(length / 2, note.beatLength);
}

export function durationScore(note, pressTime, releaseTime) {
  if (heldToEnd(note, releaseTime)) {
    return 100;
  }
  const held = (releaseTime - pressTime) / (note.end - note.start);
  return Math.min(100, Math.max(0, held * 100));
}

// Buttons 1 and 8 are the same note of the scale an octave apart.
function sameScaleNote(a, b) {
  return (a - b) % 7 === 0;
}

export function isCorrect(note, input, difficulty) {
  switch (difficulty) {
    case 'beginner':
      return true;
    case 'intermediate':
      return sameScaleNote(input.button, note.button);
    default:
      // Any way of playing the written pitch, such as 1↑ for 8, or 3♯ for 4.
      return buttonMidi(note.position, input.button, input.sharp, input.octave) === note.midi;
  }
}

// How each kind of part is judged. `isCorrect` says whether a press plays
// the note. With `lane`, a press is matched only to notes in its own lane,
// as each group of a drums part is judged on its own. An `instant` note is a
// hit with no length: it is scored at the press, with duration counted as
// 100, and is not held.
const SCALE_RULES = { isCorrect };
const CHORD_RULES = { isCorrect: isChordCorrect };
const DRUM_RULES = { isCorrect: isDrumCorrect, instant: true };
const DRUM_GROUP_RULES = { ...DRUM_RULES, lane: (input) => drumGroup(input.button), noteLane: (note) => note.group };

// The notes the player plays and the roll shows. A drums part merges each
// pair into one note below advanced mode.
export function playedNotes(part, difficulty) {
  return part.buttons === 'drums' ? drumNotes(part, difficulty) : part.notes;
}

// A judge for the notes `playedNotes` gives.
export function createPartJudge(part, difficulty) {
  const notes = playedNotes(part, difficulty);
  switch (part.buttons) {
    case 'chords':
      return createJudge(notes, difficulty, CHORD_RULES);
    case 'drums':
      return createJudge(notes, difficulty, difficulty === 'advanced' ? DRUM_GROUP_RULES : DRUM_RULES);
    default:
      return createJudge(notes, difficulty);
  }
}

// Each state is { result, pressTime, releaseTime, score }, where result is
// null until judged, then 'correct', 'wrong' or 'missed'.
export function createJudge(notes, difficulty, rules = SCALE_RULES) {
  const states = notes.map(() => ({ result: null, pressTime: null, releaseTime: null, timing: 0, score: null }));
  let held = null;
  let heldInput = null;
  let missCursor = 0;

  function release(time) {
    if (held === null) {
      return;
    }
    const state = states[held];
    state.releaseTime = time;
    if (state.result === 'correct') {
      state.score = (state.timing + durationScore(notes[held], state.pressTime, time)) / 2;
    }
    held = null;
    heldInput = null;
  }

  // The index of the note a press at `time` is matched to, or -1: the
  // nearest unjudged note in range that the press plays correctly, or with
  // none, the nearest unjudged note in range. So an unplayed note next to
  // the written one does not take a press meant for it.
  function match(time, input) {
    const lane = rules.lane?.(input);
    let nearest = -1;
    let nearestCorrect = -1;
    notes.forEach((note, index) => {
      if (states[index].result !== null || Math.abs(note.start - time) > MATCH_WINDOW) {
        return;
      }
      if (lane !== undefined && rules.noteLane(note) !== lane) {
        return;
      }
      const closer = (found) => found < 0 || Math.abs(note.start - time) < Math.abs(notes[found].start - time);
      if (closer(nearest)) {
        nearest = index;
      }
      if (closer(nearestCorrect) && rules.isCorrect(note, input, difficulty)) {
        nearestCorrect = index;
      }
    });
    return nearestCorrect >= 0 ? nearestCorrect : nearest;
  }

  // Judges note `index` as pressed at `time` with `input`.
  function judge(index, time, input) {
    const note = notes[index];
    const state = states[index];
    const correct = rules.isCorrect(note, input, difficulty);
    state.pressTime = time;
    if (correct) {
      state.result = 'correct';
      state.timing = timingScore(time - note.start);
      state.score = null;
    } else {
      state.result = 'wrong';
      state.timing = 0;
      state.score = 0;
    }
    return correct;
  }

  function press(time, input) {
    release(time);
    const best = match(time, input);
    if (best < 0) {
      return { note: null, correct: false };
    }
    const note = notes[best];
    const state = states[best];
    const correct = judge(best, time, input);
    if (rules.instant) {
      state.releaseTime = time;
      if (correct) {
        state.score = (state.timing + 100) / 2;
      }
      return { note, correct };
    }
    held = best;
    heldInput = input;
    return { note, correct };
  }

  // Matches the held press again with the modifiers changed at `time`, if
  // that is within LATE_MODIFIER_WINDOW of the press, as if they had been
  // held at the press. It can move to another note that the new modifiers
  // play correctly. `changed` says whether the note or the result changed,
  // and `previous` is the note matched before.
  function amend(time, modifiers) {
    if (held === null || time - states[held].pressTime > LATE_MODIFIER_WINDOW) {
      return { note: null, correct: false, changed: false, previous: null };
    }
    const previous = held;
    const wasCorrect = states[previous].result === 'correct';
    const pressTime = states[previous].pressTime;
    heldInput = { ...heldInput, sharp: modifiers.sharp, octave: modifiers.octave };
    Object.assign(states[previous], { result: null, pressTime: null, timing: 0, score: null });
    missCursor = Math.min(missCursor, previous);
    // The previous note is in range and unjudged again, so a note is found.
    held = match(pressTime, heldInput);
    const correct = judge(held, pressTime, heldInput);
    return {
      note: notes[held],
      correct,
      changed: held !== previous || correct !== wasCorrect,
      previous: notes[previous],
    };
  }

  function update(time) {
    while (missCursor < notes.length && notes[missCursor].start + MATCH_WINDOW + MISS_GRACE < time) {
      const state = states[missCursor];
      if (state.result === null) {
        state.result = 'missed';
        state.score = 0;
      }
      missCursor++;
    }
  }

  function finish(time) {
    release(time);
    for (const state of states) {
      if (state.result === null) {
        state.result = 'missed';
        state.score = 0;
      }
    }
    const total = states.reduce((sum, state) => sum + state.score, 0);
    return { score: total / states.length };
  }

  return { states, press, amend, release, update, finish };
}

// The pitch a press sounds, following section 3 of docs/design.md. The
// reference is the matched note, or the note starting nearest in time. Its
// scale position is used, so a slightly early press across a change still
// sounds in the right octave.
export function pressPitch(part, difficulty, input, matchedNote, time) {
  const reference = matchedNote ?? nearestNote(part.notes, time);
  switch (difficulty) {
    case 'beginner':
      return reference.midi;
    case 'intermediate':
      // The written button sounds the written pitch, and so does 1 for 8 or 8
      // for 1 when matched to the note. Otherwise, as with no note to match,
      // the button gets the written octave modifier, so 8 stays an octave
      // above 1.
      if (
        input.button === reference.button ||
        (matchedNote && sameScaleNote(input.button, reference.button))
      ) {
        return reference.midi;
      }
      return buttonMidi(reference.position, input.button, false, reference.octave);
    default:
      return buttonMidi(reference.position, input.button, input.sharp, input.octave);
  }
}

// The notes of the chord a press sounds, following "Chord parts" in section
// 9 of docs/design.md. A button the part's chords leave free sounds its
// dummy chord. Beginner
// sounds the written chord. Intermediate sounds the button's chord in the
// written chord's group. Advanced sounds the button and modifiers pressed.
// In a part split into sections, the buttons play the chords of the
// section of the matched note, or of the nearest one.
export function pressChord(part, difficulty, input, matchedNote, time) {
  const reference = matchedNote ?? nearestNote(part.notes, time);
  const { buttonChords } = reference.section ?? part;
  switch (difficulty) {
    case 'beginner':
      return reference.midis;
    case 'intermediate':
      return chordAt(buttonChords, input.button, reference.sharp, reference.octave).midis;
    default:
      return chordAt(buttonChords, input.button, input.sharp, input.octave).midis;
  }
}

// How loud a press sounds: at the loudness of the note it plays correctly,
// and otherwise at that of the nearest note, since the player cannot
// control loudness.
export function pressLoudness(notes, matchedNote, correct, time) {
  return (correct ? matchedNote : nearestNote(notes, time)).loudness;
}

export function nearestNote(notes, time) {
  let nearest = notes[0];
  for (const note of notes) {
    if (Math.abs(note.start - time) < Math.abs(nearest.start - time)) {
      nearest = note;
    }
  }
  return nearest;
}
