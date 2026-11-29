// Draws a drums part in the current colours and in the drum palettes being
// compared, side by side, with simulated hits. Not part of the game.

import { playedNotes } from '../js/judge.js';
import { Roll } from '../js/roll.js';
import { resolveSong } from '../js/song.js';

// Palettes by button, for light and dark mode: the heads' colours and the
// deeper ones of their hit effects. Group B is vivid and group A soft. A
// button left out keeps its colour from the game (9 and 0 keep the
// modifiers' held colours).
const VIVID_B = {
  light: { 5: '#2457d6', 6: '#e4572e', 7: '#8a3fd1', 8: '#0f9f7a' },
  dark: { 5: '#4f7ff0', 6: '#ff6a3d', 7: '#a873f0', 8: '#2cc49a' },
};
const TOMS_FAMILY = {
  light: { heads: { 1: '#e6a17e', 2: '#efbf8f', 3: '#f4d79a', 4: '#a9cfb0' }, effects: { 1: '#d9774a', 2: '#e09a55', 3: '#d9b450', 4: '#5fae6f' } },
  dark: { heads: { 1: '#8a5d4a', 2: '#8f7150', 3: '#8c7f55', 4: '#4d6b55' }, effects: { 1: '#d9774a', 2: '#e09a55', 3: '#d9b450', 4: '#6fc27f' } },
};

// Group B in the primaries, kick and snare related as yellow and red, and
// group A in the hues between them, with Tom H violet rather than magenta
// so that it stands apart from the open hi-hat's pink. 9 and 0 keep the modifiers' pink and
// blue-grey, but as strong as the other heads, since they are accents.
const GROUP_B = {
  light: { 5: '#f0b400', 6: '#e03a3a', 7: '#2fa84f', 8: '#2f6fde' },
  dark: { 5: '#ffcc33', 6: '#f05757', 7: '#4cc96a', 8: '#5b8ff0' },
};
const BRIGHT_PADS = {
  light: { 9: '#ec6f9f', 0: '#7f95b5' },
  dark: { 9: '#f27fae', 0: '#8ea6c8' },
};
// Group A as strong as group B.
const BETWEEN = {
  light: { ...GROUP_B.light, ...BRIGHT_PADS.light, 1: '#8cc63f', 2: '#f08a1c', 3: '#8f4fd6', 4: '#22b5d6' },
  dark: { ...GROUP_B.dark, ...BRIGHT_PADS.dark, 1: '#a6dc55', 2: '#ff9a3d', 3: '#b07ff0', 4: '#3cd0ea' },
};
// Group A a step back: the same hues, lighter in light mode and a little
// less saturated in dark mode, so the hi-hat does not lead.
const BETWEEN_LIGHTER = {
  light: { ...GROUP_B.light, ...BRIGHT_PADS.light, 1: '#b4da82', 2: '#f5b36c', 3: '#b48be6', 4: '#6fcfe4' },
  dark: { ...GROUP_B.dark, ...BRIGHT_PADS.dark, 1: '#9fc862', 2: '#e29650', 3: '#a37fd6', 4: '#50bed2' },
};

function palette(scheme, mode) {
  if (scheme === BETWEEN || scheme === BETWEEN_LIGHTER) {
    return { heads: scheme[mode], effects: scheme[mode] };
  }
  return {
    heads: { ...scheme[mode].heads, ...VIVID_B[mode] },
    effects: { ...scheme[mode].effects, ...VIVID_B[mode] },
  };
}

// The proposals fade a wrong hit less and keep its outline, so a pale head
// does not vanish.
const PROPOSED_FADE = { alpha: 0.45, keepEdge: true };

const VARIANTS = [
  { caption: 'Now: the buttons’ colours', soft: null, fade: { alpha: 0.3, keepEdge: false } },
  { caption: 'Group B vivid, group A soft, toms as one family', soft: TOMS_FAMILY, fade: PROPOSED_FADE },
  { caption: 'Yellow, red, green and blue for B; the hues between for A; brighter 9 and 0', soft: BETWEEN, fade: PROPOSED_FADE },
  { caption: 'As before, with group A a step back (lighter, or less saturated in dark mode)', soft: BETWEEN_LIGHTER, fade: PROPOSED_FADE },
];

// The game's dark colours, whatever the device's setting.
const darkColors = [];
for (const sheet of document.styleSheets) {
  for (const rule of sheet.cssRules) {
    if (rule.media?.mediaText.includes('prefers-color-scheme: dark')) {
      for (const inner of rule.cssRules) {
        if (inner.selectorText === ':root') {
          for (const name of inner.style) {
            darkColors.push([name, inner.style.getPropertyValue(name)]);
          }
        }
      }
    }
  }
}

const song = resolveSong(await (await fetch('../songs/when-the-saints.json')).json());
const part = song.parts.find((candidate) => candidate.buttons === 'drums');
const compare = document.getElementById('compare');

let dark = false;

function applyPalette(view) {
  view.roll.drumPalette = view.soft && palette(view.soft, dark ? 'dark' : 'light');
}

const views = VARIANTS.map(({ caption, soft, fade }) => {
  const figure = document.createElement('figure');
  figure.innerHTML = `<figcaption>${caption}</figcaption>
    <div class="roll"><canvas></canvas>
    <div class="roll-title"><span class="song">${song.title}</span><span class="part">${part.name}</span></div></div>`;
  compare.append(figure);
  const roll = new Roll(figure.querySelector('canvas'), figure.querySelector('.roll-title'));
  roll.drumFade = fade;
  const view = { roll, soft, states: [] };
  applyPalette(view);
  return view;
});

let difficulty = 'advanced';
let notes = [];
let start = performance.now();
let paused = null;

// Every 9th hit is wrong and every 13th missed. The rest are hit.
function outcome(index) {
  if (index % 9 === 4) {
    return 'wrong';
  }
  return index % 13 === 7 ? 'missed' : 'correct';
}

function setDifficulty(value) {
  difficulty = value;
  notes = playedNotes(part, difficulty);
  for (const view of views) {
    view.roll.setPart(song, { ...part, notes }, difficulty);
    view.states = notes.map(() => ({ result: null }));
  }
  start = performance.now();
  for (const button of document.querySelectorAll('[data-difficulty]')) {
    button.setAttribute('aria-pressed', String(button.dataset.difficulty === value));
  }
}

function setHeight(value) {
  document.documentElement.style.setProperty('--compare-height', `${value}px`);
  for (const button of document.querySelectorAll('[data-height]')) {
    button.setAttribute('aria-pressed', String(button.dataset.height === value));
  }
}

function toggleDark() {
  dark = !dark;
  for (const [name, value] of darkColors) {
    if (dark) {
      document.documentElement.style.setProperty(name, value);
    } else {
      document.documentElement.style.removeProperty(name);
    }
  }
  document.documentElement.style.colorScheme = dark ? 'dark' : '';
  document.getElementById('dark-button').setAttribute('aria-pressed', String(dark));
  for (const view of views) {
    view.roll.readColors();
    applyPalette(view);
  }
}

function frame() {
  const now = paused ?? performance.now();
  const countIn = song.countIn.beats * song.secondsPerBeat;
  let time = (now - start) / 1000 - countIn;
  if (time > song.length + 1) {
    setDifficulty(difficulty);
    time = -countIn;
  }
  for (const view of views) {
    notes.forEach((note, index) => {
      const state = view.states[index];
      if (state.result === null && note.start <= time) {
        state.result = outcome(index);
        if (state.result === 'correct') {
          view.roll.addHit(note);
        }
      }
    });
    view.roll.draw(time, view.states);
  }
  requestAnimationFrame(frame);
}

document.getElementById('difficulty-buttons').addEventListener('click', (event) => {
  const value = event.target.closest('[data-difficulty]')?.dataset.difficulty;
  if (value) {
    setDifficulty(value);
  }
});
document.getElementById('height-buttons').addEventListener('click', (event) => {
  const value = event.target.closest('[data-height]')?.dataset.height;
  if (value) {
    setHeight(value);
  }
});
document.getElementById('dark-button').addEventListener('click', toggleDark);
document.getElementById('pause-button').addEventListener('click', (event) => {
  if (paused === null) {
    paused = performance.now();
    event.target.textContent = 'Play';
  } else {
    start += performance.now() - paused;
    paused = null;
    event.target.textContent = 'Pause';
  }
});

setHeight('560');
setDifficulty('advanced');
requestAnimationFrame(frame);
