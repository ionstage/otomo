// The listening page: the same passages on every candidate of an
// instrument, through the game's own playback, switched while playing.
// See step 3 of docs/sounds-plan.md. It is not part of the game.

import { AudioEngine } from '../../js/audio.js';
import { isBass } from '../../js/instruments.js';
import { resolveSong } from '../../js/song.js';

const CANDIDATES = 'candidates/';
const SONGS = '../../songs/';

// Passages and synthetic notes play at autoplay's level, as in a song.
const LEVEL = 0.2;
const START_DELAY = 0.2;
const SCHEDULE_AHEAD = 0.15;
const TICK = 25;

const INSTRUMENTS = {
  piano: 'Piano',
  strings: 'Strings',
  flute: 'Flute',
  trumpet: 'Trumpet',
  'electric-bass': 'Electric bass',
  'acoustic-bass': 'Acoustic bass',
  'pop-kit': 'Drum kit',
  'synth-bass': 'Synth bass',
  'synth-bell': 'Synth bell',
  'distortion-guitar': 'Distortion guitar',
  'rock-guitar': 'Rock guitar',
  'synth-drums': 'Synth drums',
};

// The note held for eight seconds and the slide's first note.
const HELD_NOTES = {
  piano: 60, strings: 67, flute: 79, trumpet: 67, 'electric-bass': 40, 'acoustic-bass': 40,
  'synth-bass': 40, 'synth-bell': 72, 'distortion-guitar': 52, 'rock-guitar': 45,
};

// A song's part is found by its place in the song, as parts have no
// names: Ode to Joy's melody, piano, chords and bass, When the Saints'
// melody, chords, bass and drums.
const ODE_PARTS = { Melody: 0, Chords: 2, Bass: 3 };
const SAINTS_PARTS = { Melody: 0, Chords: 1, Bass: 2, Drums: 3 };
const ode = (name) => ({ kind: 'song', title: `Ode to Joy: ${name.toLowerCase()}`, song: 'ode-to-joy.json', name, part: ODE_PARTS[name], until: 32 });
const rondo = { kind: 'song', title: 'Rondo alla Turca: melody', song: 'rondo-alla-turca.json', name: 'Melody', part: 0, until: 32 };
const saints = (name) => ({ kind: 'song', title: `When the Saints: ${name.toLowerCase()}`, song: 'when-the-saints.json', name, part: SAINTS_PARTS[name], until: 36 });
const range = { kind: 'range', title: 'Notes across the range' };
const held = { kind: 'held', title: 'A note held for 8 s' };
const slide = { kind: 'slide', title: 'A slide' };
const kit = { kind: 'kit', title: 'Each sound in turn' };

// The instruments compared together, so that flute and trumpet, and the
// two basses, can be chosen between as well.
const GROUPS = [
  { id: 'piano', title: 'Piano', instruments: ['piano'], passages: [ode('Melody'), rondo, range, held, slide] },
  { id: 'strings', title: 'Strings', instruments: ['strings'], passages: [ode('Chords'), range, held, slide] },
  { id: 'lead', title: 'Lead', instruments: ['flute', 'trumpet'], passages: [ode('Melody'), rondo, range, held, slide] },
  { id: 'bass', title: 'Bass', instruments: ['electric-bass', 'acoustic-bass'], passages: [saints('Bass'), range, held, slide] },
  { id: 'kit', title: 'Drum kit', instruments: ['pop-kit'], passages: [saints('Drums'), kit] },
  // The sound tool's fixes in step 1 of docs/instruments-plan.md, until
  // step 2 groups every instrument by family.
  { id: 'synth-bass', title: 'Synth bass (envelope)', instruments: ['synth-bass'], passages: [saints('Bass'), range, held, slide] },
  { id: 'synth-bell', title: 'Synth bell (layers)', instruments: ['synth-bell'], passages: [ode('Melody'), range, held, slide] },
  { id: 'guitar', title: 'Distorted guitars (pitch check, joined chords)', instruments: ['distortion-guitar', 'rock-guitar'], passages: [ode('Melody'), range, held, slide] },
  { id: 'synth-kit', title: 'Synth drums (joined scratch)', instruments: ['synth-drums'], passages: [saints('Drums'), kit] },
];

const PICKS_KEY = 'otomo-sounds-trial-picks';

const groupsBox = document.getElementById('groups');
const statusLine = document.getElementById('status');
const blindBox = document.getElementById('blind');
const candidatesBox = document.getElementById('candidates');
const revealButton = document.getElementById('reveal');
const reshuffleButton = document.getElementById('reshuffle');
const passagesBox = document.getElementById('passages');
const stopButton = document.getElementById('stop');
const playingLine = document.getElementById('playing');
const summary = document.getElementById('summary');

// The audio context can be made before a gesture, to decode recordings,
// and is resumed by the first play.
const engine = new AudioEngine();

let index = [];
let group = null;
let order = [];
let revealed = true;
let selected = null;
let playing = null;
let lastSong = new Map();
// The note held, and the slide's first, chosen for each group.
const heldNotes = new Map();
const loadState = new Map();
const songCache = new Map();
let picks = {};
try {
  picks = JSON.parse(localStorage.getItem(PICKS_KEY)) ?? {};
} catch {
  picks = {};
}

function savePicks() {
  localStorage.setItem(PICKS_KEY, JSON.stringify(picks));
  showSummary();
}

function noteName(midi) {
  const names = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
  return `${names[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

function candidate(id) {
  return index.find((c) => c.id === id);
}

function groupCandidates(g = group) {
  return index.filter((c) => g.instruments.includes(c.name));
}

function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// --- Loading ---

// Loads a candidate under its own name, once.
function load(id) {
  if (!loadState.has(id)) {
    const promise = engine.loadInstrument(id, `${CANDIDATES}${id}/`)
      .then(() => loadState.set(id, { ready: true }))
      .catch((error) => {
        loadState.set(id, { error: error.message });
        throw error;
      });
    loadState.set(id, { promise });
  }
  const state = loadState.get(id);
  return state.promise ?? (state.error ? Promise.reject(new Error(state.error)) : Promise.resolve());
}

// The group's candidates are loaded one at a time, which a phone and the
// development server both handle better, and other groups' are let go,
// apart from those the whole song uses.
async function loadGroup(g) {
  const keep = new Set([...groupCandidates(g).map((c) => c.id), ...Object.values(wholeSongPicks())]);
  for (const id of [...loadState.keys()]) {
    if (!keep.has(id) && loadState.get(id).ready) {
      engine.unloadInstrument(id);
      loadState.delete(id);
    }
  }
  const list = groupCandidates(g);
  let done = 0;
  for (const c of list) {
    if (group !== g) {
      return;
    }
    statusLine.textContent = `Loading ${done + 1} of ${list.length}…`;
    try {
      await load(c.id);
    } catch {
      // Shown beside the candidate.
    }
    done += 1;
    showCandidates();
  }
  if (group === g) {
    const failed = list.filter((c) => loadState.get(c.id)?.error).length;
    statusLine.textContent = failed ? `Loaded, but ${failed} could not be.` : `${list.length} candidates loaded.`;
  }
}

async function loadSong(file) {
  if (!songCache.has(file)) {
    // Each part keeps the instrument its song names, as `named`, since
    // the page changes `sound` to the candidates it plays.
    songCache.set(file, fetch(SONGS + file).then((r) => r.json()).then(resolveSong).then((song) => {
      for (const part of song.parts) {
        part.named = part.sound;
      }
      return song;
    }));
  }
  return songCache.get(file);
}

// --- Showing ---

function showGroups() {
  groupsBox.replaceChildren(...GROUPS.map((g) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = g.title;
    button.setAttribute('aria-pressed', String(g === group));
    button.addEventListener('click', () => chooseGroup(g));
    return button;
  }));
}

function label(id) {
  const c = candidate(id);
  return revealed ? c.title : `Candidate ${String.fromCharCode(65 + order.indexOf(id))}`;
}

function facts(c) {
  const state = loadState.get(c.id);
  if (state?.error) {
    return { text: `Could not be loaded: ${state.error}`, failed: true };
  }
  if (!revealed) {
    return { text: state?.ready ? '' : 'Loading…' };
  }
  const parts = [INSTRUMENTS[c.name], `${(c.bytes / 1024 / 1024).toFixed(1)} MB`, c.licence];
  if (c.range) {
    parts.push(`${noteName(c.range[0])} to ${noteName(c.range[1])}`);
  }
  if (!state?.ready) {
    parts.push('loading…');
  }
  return { text: parts.join(' · ') };
}

function showCandidates() {
  if (!group) {
    return;
  }
  candidatesBox.replaceChildren(...order.map((id) => {
    const c = candidate(id);
    const row = document.createElement('div');
    row.className = `candidate${id === selected ? ' selected' : ''}`;

    const listen = document.createElement('button');
    listen.type = 'button';
    listen.className = 'listen';
    listen.setAttribute('aria-pressed', String(id === selected));
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = label(id);
    listen.append(name);
    listen.addEventListener('click', () => select(id));

    const actions = document.createElement('div');
    actions.className = 'row-actions';
    const pickLabel = document.createElement('label');
    const pick = document.createElement('input');
    pick.type = 'radio';
    pick.name = `pick-${c.name}`;
    pick.checked = picks[c.name] === id;
    pick.addEventListener('change', () => {
      picks[c.name] = id;
      savePicks();
    });
    pickLabel.append(pick, revealed || group.instruments.length === 1 ? `Chosen ${revealed ? INSTRUMENTS[c.name].toLowerCase() : ''}`.trim() : 'Chosen');
    const whole = document.createElement('button');
    whole.type = 'button';
    whole.textContent = 'Whole song';
    whole.addEventListener('click', () => {
      select(id);
      playWholeSong(id);
    });
    actions.append(pickLabel, whole);

    const factsLine = document.createElement('div');
    const { text, failed } = facts(c);
    factsLine.className = `facts${failed ? ' failed' : ''}`;
    factsLine.textContent = text;

    row.append(listen, actions, factsLine);
    return row;
  }));
  revealButton.hidden = revealed;
  reshuffleButton.hidden = !blindBox.checked;
}

// The notes every candidate of a group's instruments covers between them,
// lowest and highest.
function groupRange(g = group) {
  const ranges = groupCandidates(g).filter((c) => c.range).map((c) => c.range);
  return ranges.length > 0 ? [Math.min(...ranges.map((r) => r[0])), Math.max(...ranges.map((r) => r[1]))] : null;
}

// The note held and the slide's first: the one chosen for the group, or
// the instrument's usual one.
function heldNote(c) {
  return heldNotes.get(group.id) ?? HELD_NOTES[c.name] ?? 60;
}

function showPassages() {
  const buttons = group.passages.map((passage) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = passage.title;
    button.setAttribute('aria-pressed', String(playing?.passage === passage));
    button.addEventListener('click', () => play(passage));
    return button;
  });
  const range = groupRange();
  const usual = HELD_NOTES[group.instruments[0]];
  if (range && group.passages.some((p) => p.kind === 'held' || p.kind === 'slide')) {
    // Any note of the range can be held, to hear one recording's loop.
    const label = document.createElement('label');
    label.className = 'check';
    label.append('Note held and slid from: ');
    const choice = document.createElement('select');
    choice.id = 'held-note';
    for (let midi = range[0]; midi <= range[1]; midi += 1) {
      const option = document.createElement('option');
      option.value = String(midi);
      option.textContent = midi === usual ? `${noteName(midi)} (usual)` : noteName(midi);
      choice.append(option);
    }
    choice.value = String(heldNotes.get(group.id) ?? usual ?? range[0]);
    choice.addEventListener('change', () => heldNotes.set(group.id, Number(choice.value)));
    label.append(choice);
    buttons.push(label);
  }
  passagesBox.replaceChildren(...buttons);
}

function showSummary() {
  const lines = Object.keys(INSTRUMENTS).map((name) => {
    const id = picks[name];
    return `${INSTRUMENTS[name]}: ${id && candidate(id) ? `${candidate(id).title} (${id})` : 'not chosen'}`;
  });
  summary.textContent = lines.join('\n');
}

function chooseGroup(g) {
  stop();
  group = g;
  revealed = !blindBox.checked;
  const list = groupCandidates(g).map((c) => c.id);
  order = blindBox.checked ? shuffle(list) : list;
  selected = order[0] ?? null;
  showGroups();
  showCandidates();
  showPassages();
  loadGroup(g);
}

// Changes the candidate heard, also in the middle of a passage.
function select(id) {
  selected = id;
  showCandidates();
  if (playing?.onSwitch) {
    playing.onSwitch(id);
  }
}

// --- Playing ---

// The candidate a part of the whole song plays: the one being listened to
// for its own part, and for the others what is chosen for the
// instrument a part of that kind would use, or else its first candidate.
function wholeSongPicks() {
  const choose = (name) => picks[name] ?? index.find((c) => c.name === name)?.id;
  return {
    melody: choose('piano'),
    chords: choose('strings'),
    bass: picks['acoustic-bass'] ?? picks['electric-bass'] ?? choose('acoustic-bass'),
    drums: choose('pop-kit'),
  };
}

function soundForPart(part) {
  const defaults = wholeSongPicks();
  if (part.buttons === 'drums') {
    return defaults.drums;
  }
  if (part.buttons === 'chords') {
    return defaults.chords;
  }
  return isBass(part.named) ? defaults.bass : defaults.melody;
}

function startAudio() {
  if (navigator.audioSession) {
    navigator.audioSession.type = 'playback';
  }
  engine.resume();
}

async function play(passage) {
  if (!selected) {
    return;
  }
  startAudio();
  await stop();
  playing = { passage };
  showPassages();
  stopButton.disabled = false;
  playingLine.textContent = `Playing: ${passage.title}`;
  if (passage.kind === 'song') {
    lastSong.set(group, passage);
    await playSongPassage(passage);
  } else {
    playSynthetic(passage);
  }
}

// A passage from a song: its part alone, from the start, with no count-in,
// up to the beat `until`. Switching changes the part's sound, so its next
// notes play on the new candidate.
async function playSongPassage(passage) {
  const mine = playing;
  const song = await loadSong(passage.song);
  if (playing !== mine) {
    return;
  }
  const part = song.parts[passage.part];
  part.sound = selected;
  const quiet = { ...song, countIn: { ...song.countIn, clicks: [] } };
  const countInLength = -song.tempoMap.timeAt(-song.countIn.beats);
  engine.startSong(quiet, [part], engine.now() + START_DELAY - countInLength);
  engine.fadeInBy(engine.now() + START_DELAY);
  const end = song.tempoMap.timeAt(passage.until) + 1.5;
  mine.onSwitch = (id) => {
    part.sound = id;
  };
  watchEnd(mine, end);
}

// The whole song, with its count-in, the candidate in its part and the
// chosen instruments in the others.
async function playWholeSong(id) {
  const passage = lastSong.get(group) ?? group.passages.find((p) => p.kind === 'song');
  startAudio();
  await stop();
  const mine = { passage: null };
  playing = mine;
  stopButton.disabled = false;
  showPassages();
  const song = await loadSong(passage.song);
  const others = song.parts.filter((p, i) => i !== passage.part).map((p) => soundForPart(p));
  playingLine.textContent = `Loading the other parts' instruments…`;
  await Promise.allSettled(others.filter(Boolean).map(load));
  if (playing !== mine) {
    return;
  }
  for (const [i, part] of song.parts.entries()) {
    part.sound = i === passage.part ? id : soundForPart(part);
  }
  const own = song.parts[passage.part];
  playingLine.textContent = `Playing the whole of ${passage.song.replace('.json', '')}, ${passage.name.toLowerCase()} on ${label(id)}`;
  engine.startSong(song, song.parts);
  engine.fadeInBy(engine.now() + START_DELAY);
  mine.onSwitch = (newId) => {
    own.sound = newId;
  };
  watchEnd(mine, song.length + 2);
}

function watchEnd(mine, end) {
  mine.timer = setInterval(() => {
    if (engine.songTime() > end) {
      stop();
    }
  }, 100);
}

// The notes of a passage made here rather than taken from a song. Each
// event plays on the candidate selected when it is scheduled.
function syntheticEvents(passage) {
  const c = candidate(selected);
  const events = [];
  if (passage.kind === 'kit') {
    let at = 0;
    for (const button of [5, 6, 7, 1, 2, 3, 4, 9, 0, 8]) {
      const ring = button === 0 || button === 9 ? 1.2 : 0.35;
      for (let i = 0; i < 4; i += 1) {
        events.push({ at, drum: button });
        at += ring;
      }
      if (button === 9) {
        // A closed hi-hat cutting off an open one.
        events.push({ at: at - ring + 0.4, drum: 4 });
      }
      at += 0.5;
    }
    return { events, length: at + 2 };
  }
  // The notes across the range are those of every candidate of the
  // instrument, so switching does not change them.
  const ranges = index.filter((x) => x.name === c.name && x.range).map((x) => x.range);
  const lowest = Math.min(...ranges.map((r) => r[0]));
  const highest = Math.max(...ranges.map((r) => r[1]));
  const base = heldNote(c);
  if (passage.kind === 'range') {
    let at = 0;
    for (let midi = lowest; midi <= highest; midi += 2) {
      events.push({ at, midi, length: 0.45 });
      at += 0.5;
    }
    return { events, length: at + 1.5 };
  }
  if (passage.kind === 'held') {
    events.push({ at: 0, midi: base, length: 8 });
    return { events, length: 9.5 };
  }
  // A slide: within reach of the recording, then beyond it, then back.
  events.push({ at: 0, midi: base, length: 4.5, slides: [[1, base + 2], [2, base + 7], [3, base]] });
  return { events, length: 6 };
}

function playSynthetic(passage) {
  const mine = playing;
  const { events, length } = syntheticEvents(passage);
  engine.stopSong();
  engine.fadeInBy(engine.now() + 0.05);
  let start = engine.now() + START_DELAY;
  let next = 0;
  const sounding = new Set();
  const timers = new Set();
  const later = (fn, at) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      fn();
    }, Math.max(0, (at - engine.now()) * 1000));
    timers.add(timer);
  };
  const startEvent = (event, time) => {
    if (event.drum !== undefined) {
      engine.drumHit(event.drum, time, LEVEL, 'trial', engine.output, selected);
      return;
    }
    const voice = engine.startVoice(selected, event.midi, time, LEVEL);
    const entry = { voice, event };
    sounding.add(entry);
    voice.release(start + event.at + event.length);
    later(() => sounding.delete(entry), start + event.at + event.length);
    for (const [offset, midi] of event.slides ?? []) {
      later(() => {
        if (sounding.has(entry)) {
          voice.setPitch(midi);
        }
      }, start + event.at + offset);
    }
  };
  mine.timer = setInterval(() => {
    const until = engine.now() + SCHEDULE_AHEAD;
    while (next < events.length && start + events[next].at <= until) {
      startEvent(events[next], start + events[next].at);
      next += 1;
    }
    if (engine.now() > start + length) {
      stop();
    }
  }, TICK);
  // A held note or a slide sounding when the candidate changes starts
  // again on the new one: a held note for what is left of it, a slide from
  // its beginning.
  mine.onSwitch = () => {
    const now = engine.now();
    for (const entry of [...sounding]) {
      entry.voice.release(now);
      sounding.delete(entry);
      const { event } = entry;
      if (event.slides) {
        start = now + 0.05;
        next = events.indexOf(event);
      } else if (event.length > 1) {
        const left = start + event.at + event.length - now;
        if (left > 0.3) {
          const voice = engine.startVoice(selected, event.midi, now + 0.02, LEVEL);
          voice.release(now + left);
          const replaced = { voice, event };
          sounding.add(replaced);
          later(() => sounding.delete(replaced), now + left);
        }
      }
    }
  };
  mine.stopTimers = () => {
    for (const timer of timers) {
      clearTimeout(timer);
    }
  };
}

async function stop() {
  const was = playing;
  if (!was) {
    return;
  }
  playing = null;
  clearInterval(was.timer);
  was.stopTimers?.();
  stopButton.disabled = true;
  playingLine.textContent = '';
  if (group) {
    showPassages();
  }
  await engine.fadeOutSong();
}

// --- Blind mode ---

blindBox.addEventListener('change', () => {
  if (group) {
    chooseGroup(group);
  }
});

revealButton.addEventListener('click', () => {
  revealed = true;
  showCandidates();
});

reshuffleButton.addEventListener('click', () => {
  stop();
  revealed = false;
  order = shuffle(order);
  showCandidates();
});

stopButton.addEventListener('click', () => stop());

// The candidates' list, written by tools/prepare-sounds.js.
async function start() {
  try {
    const response = await fetch(`${CANDIDATES}index.json`);
    if (!response.ok) {
      throw new Error(String(response.status));
    }
    index = await response.json();
  } catch {
    statusLine.textContent = 'No candidates found. Run node tools/prepare-sounds.js first.';
    return;
  }
  showSummary();
  chooseGroup(GROUPS[0]);
}

start();
