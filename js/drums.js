// Drums parts: the kit, its two groups, and the rules for judging and for
// what a press sounds. See "Percussion parts" in section 9 of
// docs/design.md.

import { INSTRUMENTS } from './instrument-list.js';

// The ten sounds of a kit by button, 0 being the cymbal, as the built kit
// has them and any kit that gives none of its own. `sound` names the
// sound, `code` is its name in a song's text (see js/notation.js), `name`
// is said for its button, and `note` is its General MIDI drum note.
export const DRUM_KIT = {
  1: { sound: 'tom-low', code: 'LT', name: 'Low tom', note: 41 },
  2: { sound: 'tom-mid', code: 'MT', name: 'Mid tom', note: 45 },
  3: { sound: 'tom-high', code: 'HT', name: 'High tom', note: 48 },
  4: { sound: 'hihat', code: 'HH', name: 'Closed hi-hat', note: 42 },
  5: { sound: 'kick', code: 'BD', name: 'Bass drum', note: 36 },
  6: { sound: 'snare', code: 'SD', name: 'Snare', note: 38 },
  7: { sound: 'rim', code: 'RS', name: 'Rim', note: 37 },
  8: { sound: 'tambourine', code: 'TB', name: 'Tambourine', note: 54 },
  9: { sound: 'open-hihat', code: 'OH', name: 'Open hi-hat', note: 46 },
  0: { sound: 'cymbal', code: 'CY', name: 'Cymbal', note: 49 },
};

// The built kit: its buttons, the buttons a finger slides between (its
// toms), and for each sound the sounds it cuts off (a closed hi-hat ends
// an open one).
export const DEFAULT_KIT = Object.freeze({
  buttons: DRUM_KIT,
  slides: [1, 2, 3],
  cuts: { hihat: ['open-hihat'] },
});

const BUTTONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];

// A kit's buttons, slides and cut-offs from its description, checked, or
// the built kit's if it gives none. Throws with a message naming what is
// wrong. See step 4 of docs/instruments-plan.md.
export function readKit(name, json) {
  const fail = (message) => {
    throw new Error(`${name}: ${message}`);
  };
  if (json?.buttons === undefined) {
    if (json?.slides !== undefined || json?.cuts !== undefined) {
      fail('a kit that slides or cuts off gives its buttons.');
    }
    return DEFAULT_KIT;
  }
  if (!json.buttons || typeof json.buttons !== 'object') {
    fail('its buttons must be an object, by button.');
  }
  const extra = Object.keys(json.buttons).filter((key) => !BUTTONS.map(String).includes(key));
  if (extra.length > 0) {
    fail(`${extra[0]} is not a button. The buttons are 0 to 9.`);
  }
  const buttons = {};
  const codes = new Map();
  const soundCodes = new Map();
  for (const button of BUTTONS) {
    const given = json.buttons[button];
    if (!given || typeof given !== 'object') {
      fail(`it needs button ${button}.`);
    }
    const where = `button ${button}`;
    if (typeof given.sound !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(given.sound)) {
      fail(`${where} needs its sound, named in lowercase words joined by -.`);
    }
    if (typeof given.code !== 'string' || !/^[A-Z]{2}$/.test(given.code)) {
      fail(`${where} needs its two-letter name, in capitals.`);
    }
    if (typeof given.name !== 'string' || given.name === '') {
      fail(`${where} needs its name.`);
    }
    if (!Number.isInteger(given.note) || given.note < 0 || given.note > 127) {
      fail(`${where} needs its General MIDI note, from 0 to 127.`);
    }
    // The same sound on two buttons, one in each group, has one name.
    const same = codes.get(given.code);
    if (same !== undefined) {
      if (buttons[same].sound !== given.sound) {
        fail(`${given.code} names two sounds, on buttons ${same} and ${button}.`);
      }
      if (drumGroup(same) === drumGroup(button)) {
        fail(`${given.code} is twice in group ${drumGroup(button)}, on buttons ${same} and ${button}.`);
      }
    }
    if (soundCodes.has(given.sound) && soundCodes.get(given.sound) !== given.code) {
      fail(`${given.sound} has two names, ${soundCodes.get(given.sound)} and ${given.code}.`);
    }
    codes.set(given.code, same ?? button);
    soundCodes.set(given.sound, given.code);
    buttons[button] = { sound: given.sound, code: given.code, name: given.name, note: given.note };
  }
  const slides = json.slides ?? [];
  if (!Array.isArray(slides) || !slides.every(isDrumButton) || new Set(slides).size !== slides.length) {
    fail('its slides must be a list of buttons, each once.');
  }
  const cuts = {};
  if (json.cuts !== undefined && (!json.cuts || typeof json.cuts !== 'object' || Array.isArray(json.cuts))) {
    fail('its cut-offs must be an object, by sound.');
  }
  for (const [sound, ended] of Object.entries(json.cuts ?? {})) {
    if (!soundCodes.has(sound)) {
      fail(`${sound} cuts off, but no button plays it.`);
    }
    if (!Array.isArray(ended) || ended.length === 0 || !ended.every((other) => soundCodes.has(other))) {
      fail(`the sounds ${sound} cuts off must be a list of the kit's sounds.`);
    }
    cuts[sound] = [...ended];
  }
  return { buttons, slides: [...slides], cuts };
}

// The kit an instrument names, from js/instrument-list.js: the built kit
// for one that gives none of its own, or that the game does not have.
export function kitNamed(name) {
  const entry = INSTRUMENTS.find((instrument) => instrument.name === name && instrument.kind === 'drums');
  return entry?.kit ? readKit(name, entry.kit) : DEFAULT_KIT;
}

// The kits the game has, by name, each with its buttons, for the text's
// mistakes that name another kit.
export function drumKits() {
  return INSTRUMENTS.filter((instrument) => instrument.kind === 'drums').map((instrument) => [instrument.name, kitNamed(instrument.name)]);
}

// The buttons that play `sound` in `kit`, in order 1 to 9, then 0.
export function soundButtons(kit, sound) {
  return BUTTONS.filter((button) => kit.buttons[button].sound === sound);
}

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
