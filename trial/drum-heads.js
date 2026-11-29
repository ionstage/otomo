// Draws a drums part in each of the head styles being compared, side by
// side, with simulated hits. Not part of the game.

import { playedNotes } from '../js/judge.js';
import { Roll } from '../js/roll.js';
import { resolveSong } from '../js/song.js';

const VARIANTS = [
  { caption: 'Squares with numbers (now)', style: 'squares', numbers: true },
  { caption: 'Shapes with numbers', style: 'shapes', numbers: true },
  { caption: 'Shapes without numbers', style: 'shapes', numbers: false },
  { caption: 'Solid shapes, no badges', style: 'shapes', numbers: false, badges: false },
  { caption: 'Solid shapes with white numbers', style: 'shapes', numbers: true, badges: false },
  { caption: 'Solid shapes with outlined white numbers', style: 'shapes', numbers: true, badges: false, outline: true },
  { caption: 'Outlined numbers, heads outlined like the note buttons', style: 'shapes', numbers: true, badges: false, outline: true, edge: 'border' },
  { caption: 'Outlined numbers, heads outlined like the modifier buttons', style: 'shapes', numbers: true, badges: false, outline: true, edge: 'muted' },
  { caption: 'Shapes, group B solid with white numbers', style: 'shapes', numbers: true, solidB: true },
];

const song = resolveSong(await (await fetch('../songs/when-the-saints.json')).json());
const part = song.parts.find((candidate) => candidate.buttons === 'drums');
const compare = document.getElementById('compare');

const views = VARIANTS.map(({ caption, style, numbers, badges = true, solidB = false, outline = false, edge = null }) => {
  const figure = document.createElement('figure');
  figure.innerHTML = `<figcaption>${caption}</figcaption>
    <div class="roll"><canvas></canvas>
    <div class="roll-title"><span class="song">${song.title}</span><span class="part">${part.name}</span></div></div>`;
  compare.append(figure);
  const roll = new Roll(figure.querySelector('canvas'), figure.querySelector('.roll-title'));
  roll.drumStyle = style;
  roll.drumNumbers = numbers;
  roll.drumBadges = badges;
  roll.drumSolidB = solidB;
  roll.drumOutline = outline;
  roll.drumEdge = edge;
  return { roll, states: [] };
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
