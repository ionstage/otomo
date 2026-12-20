// The listening page: the same passages on every candidate of an
// instrument, through the game's own playback, switched while playing.
// See step 3 of docs/sounds-plan.md. It is not part of the game.

import { AudioEngine } from '../../js/audio.js';
import { DEFAULT_KIT, drumGroup } from '../../js/drums.js';
import { isBass } from '../../js/instruments.js';
import { resolveSong } from '../../js/song.js';

const CANDIDATES = 'candidates/';
const SONGS = '../../songs/';

// Passages and synthetic notes play at autoplay's level, as in a song.
const LEVEL = 0.2;
const START_DELAY = 0.2;
const SCHEDULE_AHEAD = 0.15;
const TICK = 25;

// Each instrument's label, by family, as in the design's table under
// "More instruments" in section 9 of docs/design.md, then the kits.
const FAMILIES = [
  ['keyboard', 'Keyboard', { piano: 'Piano', 'electric-piano': 'Electric piano', harpsichord: 'Harpsichord', 'rock-organ': 'Rock organ', 'pipe-organ': 'Pipe organ', accordion: 'Accordion' }],
  ['guitar', 'Guitar', { 'classical-guitar': 'Classical guitar', 'acoustic-guitar': 'Acoustic guitar', 'jazz-guitar': 'Jazz guitar', 'clean-guitar': 'Clean guitar', 'overdriven-guitar': 'Overdriven guitar', 'distortion-guitar': 'Distortion guitar', 'rock-guitar': 'Rock guitar' }],
  ['bass', 'Bass', { 'acoustic-bass': 'Acoustic bass', 'electric-bass': 'Electric bass', 'picked-bass': 'Picked bass', 'slap-bass': 'Slap bass', 'synth-bass': 'Synth bass' }],
  ['strings', 'Strings', { violin: 'Violin', cello: 'Cello', contrabass: 'Contrabass', harp: 'Harp' }],
  ['brass', 'Brass', { trumpet: 'Trumpet', trombone: 'Trombone', tuba: 'Tuba', 'muted-trumpet': 'Muted trumpet', 'french-horn': 'French horn' }],
  ['woodwind', 'Woodwind', { 'soprano-sax': 'Soprano sax', 'alto-sax': 'Alto sax', 'tenor-sax': 'Tenor sax', oboe: 'Oboe', bassoon: 'Bassoon', clarinet: 'Clarinet', piccolo: 'Piccolo', flute: 'Flute' }],
  ['ensemble', 'Ensemble', { strings: 'Strings', 'pizzicato-strings': 'Pizzicato strings', 'brass-section': 'Brass section', choir: 'Choir', 'orchestra-hit': 'Orchestra hit' }],
  ['mallets', 'Mallet percussion', { 'music-box': 'Music box', vibraphone: 'Vibraphone', marimba: 'Marimba', timpani: 'Timpani', 'steel-drums': 'Steel drums' }],
  ['ethnic', 'Ethnic', { harmonica: 'Harmonica', 'pan-flute': 'Pan flute', shakuhachi: 'Shakuhachi', ocarina: 'Ocarina', banjo: 'Banjo', shamisen: 'Shamisen', koto: 'Koto' }],
  ['synth', 'Synthesizer', {
    'square-lead': 'Square lead', 'sine-wave-synth': 'Sine wave synth', 'synth-lead': 'Synth lead', supersaw: 'Supersaw',
    '8-bit-synth': '8-bit synth', '8-bit-synth-bass': '8-bit synth bass', 'synth-bell': 'Synth bell', 'synth-pad': 'Synth pad',
  }],
  ['kit', 'Drum kits', {
    'pop-drums': 'Pop drums', 'rock-drums': 'Rock drums', 'electronic-drums': 'Electronic drums', 'synth-drums': 'Synth drums',
    'jazz-drums': 'Jazz drums', '8-bit-drums': '8-bit drums',
  }],
  ['count', 'Count-in', { 'count-in': 'Count-in' }],
  ['sets', 'Percussion sets', { 'orchestral-percussion': 'Orchestral percussion', 'bongo-set': 'Bongo set', 'conga-set': 'Conga set', 'taiko-set': 'Taiko set' }],
];
const INSTRUMENTS = Object.assign({}, ...FAMILIES.map(([, , labels]) => labels));

// The note held for eight seconds and the slide's first note, where the
// middle of the instrument's range would not do.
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
// The game's count-in before a 4/4 song: a silent bar, two counts, then
// four. The beep is the count-in as it was.
const countIn = (tempo) => ({ kind: 'count', title: `The count-in at ${tempo} a minute`, tempo });
const beep = { kind: 'count', title: 'The beep, as before, at 100 a minute', tempo: 100, beep: true };

// A group per family, with passages suited to what its instruments
// play: melodies, chords or a bass line. A song's passage is moved by
// octaves into the instrument's range (see octaveShift).
const PASSAGES = {
  keyboard: [ode('Melody'), ode('Chords'), rondo, range, held, slide],
  guitar: [ode('Chords'), ode('Melody'), range, held, slide],
  bass: [saints('Bass'), range, held, slide],
  strings: [ode('Melody'), saints('Bass'), ode('Chords'), range, held, slide],
  brass: [ode('Melody'), saints('Bass'), range, held, slide],
  woodwind: [ode('Melody'), rondo, saints('Bass'), range, held, slide],
  ensemble: [ode('Chords'), ode('Melody'), range, held, slide],
  mallets: [ode('Melody'), rondo, saints('Bass'), range, held, slide],
  ethnic: [ode('Melody'), rondo, range, held, slide],
  synth: [ode('Melody'), ode('Chords'), range, held, slide],
  kit: [saints('Drums'), kit],
  count: [countIn(100), countIn(140), beep],
  // The drums part on a set plays the set's sounds on the kit's buttons.
  sets: [saints('Drums'), kit],
};
const GROUPS = FAMILIES.map(([id, title, labels]) => ({ id, title, instruments: Object.keys(labels), passages: PASSAGES[id] }));

const PICKS_KEY = 'otomo-sounds-trial-picks';

const groupsBox = document.getElementById('groups');
const statusLine = document.getElementById('status');
const blindBox = document.getElementById('blind');
const gameOnlyBox = document.getElementById('game-only');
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

// A group's candidates, without those the game did not choose if the
// page is showing only the game's.
function groupCandidates(g = group) {
  // In the order of the group's instruments, each instrument's candidates
  // in the order they are listed.
  return index
    .filter((c) => g.instruments.includes(c.name) && !(gameOnlyBox.checked && c.chosen === false))
    .sort((a, b) => g.instruments.indexOf(a.name) - g.instruments.indexOf(b.name));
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
  if (c.held !== null && c.held !== undefined) {
    parts.push(c.held ? 'held' : 'fading');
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
// the instrument's usual one, or the middle of its range.
function heldNote(c) {
  return heldNotes.get(group.id) ?? usualNote(c);
}

function usualNote(c) {
  return HELD_NOTES[c.name] ?? (c.range ? Math.round((c.range[0] + c.range[1]) / 2) : 60);
}

// How many semitones a held note or slide moves, by octaves, to fit a
// candidate's range, so that switching to an instrument whose range it
// is outside plays it within that range rather than far from its
// recordings.
function fitShift(c, midi) {
  if (!c?.range) {
    return 0;
  }
  let fitted = midi;
  while (fitted < c.range[0]) {
    fitted += 12;
  }
  while (fitted > c.range[1]) {
    fitted -= 12;
  }
  return fitted - midi;
}

// How many octaves a part moves to fit an instrument's range: the shift
// that leaves fewest notes outside it, the smallest of those.
function octaveShift(part, range) {
  const midis = part.notes.flatMap((note) => note.midis ?? (note.midi !== undefined ? [note.midi] : []));
  if (!range || midis.length === 0) {
    return 0;
  }
  let best = 0;
  let fewest = Infinity;
  for (const shift of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
    const outside = midis.filter((m) => m + shift * 12 < range[0] || m + shift * 12 > range[1]).length;
    if (outside < fewest) {
      best = shift;
      fewest = outside;
    }
  }
  return best;
}

// A part moved by octaves.
function shifted(part, octaves) {
  if (octaves === 0) {
    return part;
  }
  const by = octaves * 12;
  return {
    ...part,
    notes: part.notes.map((note) => ({
      ...note,
      ...(note.midi !== undefined ? { midi: note.midi + by } : {}),
      ...(note.midis ? { midis: note.midis.map((m) => m + by) } : {}),
    })),
  };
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
  // The usual note is the selected candidate's, as the held note starts
  // on it unless another is chosen.
  const current = candidate(selected);
  const usual = current ? usualNote(current) : null;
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
  showPads();
}

// A kit's ten buttons, as in the game, each playing its sound once on
// the selected candidate, by the names its kit gives them.
async function showPads() {
  const box = document.getElementById('pads');
  const kits = group.passages.some((passage) => passage.kind === 'kit');
  box.hidden = !kits || !selected;
  if (box.hidden) {
    box.replaceChildren();
    return;
  }
  const id = selected;
  try {
    await load(id);
  } catch {
    // The engine plays its synthesised kit.
  }
  if (selected !== id) {
    return;
  }
  const kit = engine.instruments.get(id)?.instrument.kit ?? DEFAULT_KIT;
  const pads = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((button) => {
    const sound = kit.buttons[button];
    const pad = document.createElement('button');
    pad.type = 'button';
    pad.className = `pad group-${drumGroup(button).toLowerCase()}`;
    pad.innerHTML = '<span class="pad-number"></span><span class="pad-name"></span><span class="pad-code"></span>';
    pad.querySelector('.pad-number').textContent = String(button);
    pad.querySelector('.pad-name').textContent = sound.name;
    pad.querySelector('.pad-code').textContent = sound.code;
    pad.setAttribute('aria-label', `Button ${button}: ${sound.name}`);
    pad.addEventListener('click', () => {
      startAudio();
      engine.drumHit(button, engine.now() + 0.01, LEVEL, 'pads', engine.output, selected);
      playingLine.textContent = `Button ${button}: ${sound.name} (${sound.code})`;
    });
    return pad;
  });
  const heading = document.createElement('p');
  heading.className = 'small';
  heading.textContent = 'Each button alone, as in the game: group A in grey, group B in blue.';
  box.replaceChildren(heading, ...pads);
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
  showPassages();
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
    drums: choose('pop-drums'),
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
  // Moved into the selected instrument's range, and kept there if another
  // is chosen while it plays.
  const octaves = octaveShift(song.parts[passage.part], candidate(selected)?.range);
  const part = shifted(song.parts[passage.part], octaves);
  part.sound = selected;
  if (octaves !== 0) {
    playingLine.textContent = `Playing: ${passage.title}, ${Math.abs(octaves)} octave${Math.abs(octaves) > 1 ? 's' : ''} ${octaves > 0 ? 'up' : 'down'}`;
  }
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
  if (passage.kind === 'count') {
    const beat = 60 / passage.tempo;
    const beats = [4, 6, 8, 9, 10, 11];
    for (let round = 0; round < 2; round += 1) {
      for (const at of beats) {
        events.push({ at: (round * 14 + at) * beat, click: passage.beep ? null : selected });
      }
    }
    return { events, length: 28 * beat };
  }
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
    events.push({ at: 0, midi: base, length: 8, fit: true });
    return { events, length: 9.5 };
  }
  // A slide: within reach of the recording, then beyond it, then back.
  events.push({ at: 0, midi: base, length: 4.5, slides: [[1, base + 2], [2, base + 7], [3, base]], fit: true });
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
    if (event.click !== undefined) {
      engine.click(time, event.click);
      return;
    }
    if (event.drum !== undefined) {
      engine.drumHit(event.drum, time, LEVEL, 'trial', engine.output, selected);
      return;
    }
    const by = shiftFor(event);
    const voice = engine.startVoice(selected, event.midi + by, time, LEVEL);
    const entry = { voice, event };
    sounding.add(entry);
    voice.release(start + event.at + event.length);
    later(() => sounding.delete(entry), start + event.at + event.length);
    for (const [offset, midi] of event.slides ?? []) {
      later(() => {
        if (sounding.has(entry)) {
          voice.setPitch(midi + by);
        }
      }, start + event.at + offset);
    }
  };
  // A held note or slide is moved by octaves into the selected
  // candidate's range, and the line says which note it plays.
  const shiftFor = (event) => (event.fit ? fitShift(candidate(selected), event.midi) : 0);
  const say = () => {
    const held = events.find((event) => event.fit);
    if (held) {
      const by = shiftFor(held);
      const name = INSTRUMENTS[candidate(selected).name].toLowerCase();
      const whose = revealed ? `the ${name}${name.endsWith('s') ? '\'' : '\'s'}` : 'this candidate\'s';
      playingLine.textContent = `Playing: ${passage.title}, on ${noteName(held.midi + by)}${by ? `, moved ${Math.abs(by / 12)} octave${Math.abs(by) > 12 ? 's' : ''} ${by > 0 ? 'up' : 'down'} into ${whose} range` : ''}`;
    }
  };
  say();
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
    say();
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
          const voice = engine.startVoice(selected, event.midi + shiftFor(event), now + 0.02, LEVEL);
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

// Leaving the page, as for another tab, stops what is playing and then
// suspends the audio, which iOS needs for it to sound again (see suspend in
// js/audio.js). The next play resumes it.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'hidden') {
    return;
  }
  await stop();
  if (document.visibilityState === 'hidden') {
    engine.suspend();
  }
});

// --- Blind mode ---

gameOnlyBox.addEventListener('change', () => chooseGroup(group));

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
