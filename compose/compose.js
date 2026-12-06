// The composition page: a song's text, its mistakes as they are typed, a
// preview of one part's roll, and playback from a chosen bar. See
// "Composition tool" in section 9 of docs/design.md. The reading and
// writing are in js/notation.js and js/notation-write.js.

import { AudioEngine } from '../js/audio.js';
import { playedNotes } from '../js/judge.js';
import { copyText, listSongs, saveSong, setLocked } from '../js/library.js';
import { describeMistake, readSong } from '../js/notation.js';
import { writeSong } from '../js/notation-write.js';
import { Roll } from '../js/roll.js';
import { SongError, resolveSong } from '../js/song.js';

// The text is kept in the browser as it is written, so a reload loses
// nothing.
const STORAGE_KEY = 'otomo-compose-text';
// The text as it was last opened, started or saved as .otomo, so that
// replacing it asks first only when it has changed since.
const KEPT_KEY = 'otomo-compose-kept';
// The song the text came from, kept with it (see `source`).
const SOURCE_KEY = 'otomo-compose-source';
const READ_DELAY = 200;
const SAVE_DELAY = 500;
// Playback starts this long after Play, so its first notes are not cut.
const START_DELAY = 0.2;
// The largest file opened, in bytes. The project's longest song is about
// 4 kB as text.
const MAX_FILE_SIZE = 1024 * 1024;

const NEW_SONG = `title: My Song
tempo: 100
time: 4/4

part: Melody
| C4 D4 E4 F4 | G4 - - - | A4 G4 F4 E4 | D4 - C4 - |
`;

const text = document.getElementById('text');
const gutter = document.getElementById('gutter');
const mistakesList = document.getElementById('mistakes');
const mistakesTitle = document.getElementById('mistakes-title');
const noticesList = document.getElementById('notices');
const fileMessage = document.getElementById('file-message');
const saveSongButton = document.getElementById('save-song-button');
const duplicateButton = document.getElementById('duplicate-button');
const lockButton = document.getElementById('lock-button');
const playGameButton = document.getElementById('play-game-button');
const lockNote = document.getElementById('lock-note');
const openInput = document.getElementById('open-input');
const songMenu = document.getElementById('song-menu');
const ownGroup = document.getElementById('own-group');
const otomoGroup = document.getElementById('otomo-group');
// The player's songs kept in the game, by id, for the menu.
let ownSongs = new Map();
const partSelect = document.getElementById('part-select');
const difficultySelect = document.getElementById('difficulty-select');
const previewMessage = document.getElementById('preview-message');
const fromBar = document.getElementById('from-bar');
const playButton = document.getElementById('play-button');
const stopButton = document.getElementById('stop-button');
const mixer = document.getElementById('mixer');
const rollSong = document.getElementById('roll-song');
const rollPart = document.getElementById('roll-part');

const roll = new Roll(document.getElementById('roll'), document.getElementById('roll-title'));

// The last song read without mistakes, as JSON and resolved, which the
// preview and playback use while the text has mistakes.
let current = null;
// Each part's mute and solo, by name, kept as the text changes.
const partModes = new Map();
let audio = null;
let playing = null;
let kept = null;
// The song the text came from: { kind: 'own', id } for one of the
// player's songs, { kind: 'otomo', file } for one of Otomo's, which are
// locked, or null for a new song or a file.
let source = null;
// Saving over the player's song asks once after it is opened, and not at
// every save while working on it.
let overwriteAsked = false;
// Whether the text reads without mistakes, so it can be played.
let playable = false;
let readTimer = 0;
let saveTimer = 0;

// --- The text ----------------------------------------------------------------

// The line below the toolbar: a problem in red, or, with `done`, what
// worked, in the quiet style of a hint.
function say(message, done = false) {
  fileMessage.textContent = message;
  fileMessage.classList.toggle('done', done);
}

// Replaces the text with `value`, which came from `from` (see `source`).
function setText(value, from = null) {
  text.value = value;
  text.scrollTop = 0;
  text.setSelectionRange(0, 0);
  setSource(from);
  markKept();
  saveNow();
  readNow();
}

function setSource(from) {
  source = from;
  overwriteAsked = false;
  try {
    localStorage.setItem(SOURCE_KEY, JSON.stringify(source));
  } catch {
    // Without storage, the page forgets it on reload.
  }
  updateSongControls();
}

// Records the text as kept: opened, started or saved.
function markKept() {
  kept = text.value;
  try {
    localStorage.setItem(KEPT_KEY, kept);
  } catch {
    // Without storage, the record lasts until the page is closed.
  }
}

function saveNow() {
  clearTimeout(saveTimer);
  try {
    localStorage.setItem(STORAGE_KEY, text.value);
  } catch {
    // Storage can be full or turned off. The text is still on the page.
  }
}

function updateGutter(mistakeLines = new Set()) {
  const count = text.value.split('\n').length;
  const lines = [];
  for (let line = 1; line <= count; line++) {
    lines.push(`<div${mistakeLines.has(line) ? ' class="bad"' : ''}>${line}</div>`);
  }
  // Room for the text area's scroll bar, so the last numbers can scroll
  // level with their lines.
  lines.push('<div></div>');
  gutter.innerHTML = lines.join('');
  gutter.scrollTop = text.scrollTop;
}

function readNow() {
  clearTimeout(readTimer);
  const result = readSong(text.value);
  const mistakeLines = new Set(result.mistakes.map((mistake) => mistake.line).filter(Boolean));
  updateGutter(mistakeLines);
  showMistakes(result.mistakes);
  playable = Boolean(result.song);
  updateSongControls();
  noticesList.replaceChildren(...result.notices.map((notice) => {
    const item = document.createElement('li');
    item.textContent = `${notice.part}: ${notice.message}`;
    return item;
  }));
  if (result.song) {
    setSong(result.song);
    previewMessage.textContent = '';
  } else if (current) {
    previewMessage.textContent = 'The preview shows the song as it was before the mistakes.';
  } else {
    previewMessage.textContent = 'The preview appears once the song has no mistakes.';
  }
}

function showMistakes(mistakes) {
  mistakesTitle.textContent = mistakes.length === 0 ? 'Mistakes' : `Mistakes (${mistakes.length})`;
  if (mistakes.length === 0) {
    const item = document.createElement('li');
    item.className = 'none';
    item.textContent = 'None. The song is ready to play.';
    mistakesList.replaceChildren(item);
    return;
  }
  mistakesList.replaceChildren(...mistakes.map((mistake) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    const where = document.createElement('span');
    where.className = 'where';
    where.textContent = [mistake.line ? `Line ${mistake.line}` : '', mistake.at ?? ''].filter(Boolean).join(' · ') || 'Song';
    button.append(where, mistake.message);
    button.title = describeMistake(mistake);
    if (mistake.line) {
      button.addEventListener('click', () => goToLine(mistake.line));
    }
    item.append(button);
    return item;
  }));
}

// Selects line `line` of the text and scrolls it into view.
function goToLine(line) {
  const lines = text.value.split('\n');
  const start = lines.slice(0, line - 1).reduce((sum, each) => sum + each.length + 1, 0);
  text.focus();
  text.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
  const lineHeight = parseFloat(getComputedStyle(text).lineHeight);
  text.scrollTop = Math.max(0, (line - 3) * lineHeight);
}

text.addEventListener('input', () => {
  updateGutter();
  clearTimeout(readTimer);
  readTimer = setTimeout(readNow, READ_DELAY);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, SAVE_DELAY);
});
text.addEventListener('scroll', () => {
  gutter.scrollTop = text.scrollTop;
});
// Tab indents, as in a code editor, rather than leaving the text.
text.addEventListener('keydown', (event) => {
  if (event.key === 'Tab' && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey) {
    event.preventDefault();
    document.execCommand('insertText', false, '  ');
  }
});
window.addEventListener('pagehide', saveNow);

// --- The guide ---------------------------------------------------------------

document.getElementById('copy-guide-button').addEventListener('click', async () => {
  const status = document.getElementById('copy-guide-status');
  try {
    await navigator.clipboard.writeText(document.getElementById('guide').textContent);
    status.textContent = 'Copied.';
  } catch {
    status.textContent = 'Could not copy. Select the guide and copy it instead.';
  }
});

// --- Your songs ---------------------------------------------------------------


// The player's song the text came from, as kept, or null.
function openOwnSong() {
  return source?.kind === 'own' ? ownSongs.get(source.id) ?? null : null;
}

function songTitleOf(value) {
  return /^\s*title:\s*(.+?)\s*(\/\/.*)?$/m.exec(value)?.[1] ?? 'Untitled';
}

// Shows what can be done with the song the text came from. A locked song,
// and every one of Otomo's, cannot be edited or saved over: it can be
// duplicated, and the copy changed. A song is locked and unlocked only as
// saved, and played in the game once saved without mistakes.
function updateSongControls() {
  const own = openOwnSong();
  const locked = source?.kind === 'otomo' || own?.locked === true;
  const saved = own !== null && own.text === text.value;
  text.readOnly = locked;
  saveSongButton.hidden = locked;
  duplicateButton.hidden = !locked;
  lockButton.hidden = own === null;
  lockButton.textContent = own?.locked ? 'Unlock' : 'Lock';
  lockButton.disabled = !own?.locked && !saved;
  lockButton.title = lockButton.disabled ? 'Save the song to lock it.' : '';
  playGameButton.hidden = !(saved && playable);
  lockNote.hidden = !locked;
  lockNote.textContent = source?.kind === 'otomo'
    ? 'This is one of Otomo\'s songs, so it is locked. Duplicate it to change a copy of your own.'
    : 'This song is locked. Unlock it to change it, or duplicate it to change a copy.';
}

// Saves the text to the player's songs: over the song it came from, after
// asking once, or as a new song.
saveSongButton.addEventListener('click', async () => {
  say('');
  const own = openOwnSong();
  if (own && own.text !== text.value && !overwriteAsked) {
    if (!confirm(`Save over “${songTitleOf(own.text)}” in your songs? The version saved before is replaced.`)) {
      return;
    }
    overwriteAsked = true;
  }
  try {
    const id = await saveSong(text.value, own?.id ?? null);
    if (!own) {
      setSource({ kind: 'own', id });
    }
    markKept();
    await loadOwnSongs();
    say(`Saved “${songTitleOf(text.value)}” to your songs.`, true);
  } catch {
    say('The song could not be saved in this browser\'s storage.');
  }
});

// Adds a copy of a locked song to the player's songs, and opens it.
duplicateButton.addEventListener('click', async () => {
  const copy = copyText(text.value);
  try {
    const id = await saveSong(copy);
    await loadOwnSongs();
    setText(copy, { kind: 'own', id });
    say(`Added “${songTitleOf(copy)}” to your songs. You can change it now.`, true);
  } catch {
    say('The copy could not be saved in this browser\'s storage.');
  }
});

lockButton.addEventListener('click', async () => {
  const own = openOwnSong();
  if (!own) {
    return;
  }
  await setLocked(own.id, !own.locked);
  await loadOwnSongs();
  say(own.locked ? 'Unlocked. The song can be changed and deleted.' : 'Locked. The song can no longer be changed or deleted.', true);
});

// Opens the game with the song chosen, in a tab of its own, which later
// presses use again.
playGameButton.addEventListener('click', () => {
  const own = openOwnSong();
  if (!own) {
    return;
  }
  const url = new URL(`../#play=${encodeURIComponent(own.id)}`, location.href).href;
  const game = window.open(url, 'otomo-game');
  if (game) {
    game.focus();
  } else {
    location.href = url;
  }
});

// --- Files -------------------------------------------------------------------

function slug(title) {
  return (title || 'song').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'song';
}

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// A song's JSON as text, or throws with what is wrong.
function textFromJson(source) {
  let data;
  try {
    data = JSON.parse(source);
  } catch {
    throw new Error('The file is not valid JSON.');
  }
  try {
    resolveSong(data);
  } catch (error) {
    throw new Error(error instanceof SongError ? `The song is not valid: ${error.message}` : 'The song could not be read.');
  }
  return writeSong(data);
}

function openSource(name, content, from) {
  say('');
  try {
    setText(/\.json$/i.test(name) ? textFromJson(content) : content, from);
  } catch (error) {
    say(`${name}: ${error.message}`);
  }
}

// Asks before replacing text that has changed since it was opened,
// started, saved or sent to the game. Opening the very text already on
// the page replaces nothing, so it does not ask.
function confirmReplace(replacement = null) {
  return text.value.trim() === '' || text.value === kept || text.value === replacement
    || confirm('Replace the text you are writing? Its changes are not saved.');
}

document.getElementById('new-button').addEventListener('click', () => {
  if (confirmReplace()) {
    say('');
    setText(NEW_SONG, null);
  }
});

openInput.addEventListener('change', async () => {
  const file = openInput.files[0];
  openInput.value = '';
  if (!file) {
    return;
  }
  // Any file can be chosen, since phones may not offer an .otomo file
  // otherwise, so one far larger than a song is turned away.
  if (file.size > MAX_FILE_SIZE) {
    say(`${file.name} is too large to be a song.`);
    return;
  }
  const fileText = await file.text();
  if (confirmReplace(fileText)) {
    openSource(file.name, fileText, null);
  }
});

// The menu's values are "own:" and an id for the player's songs, and
// "otomo:" and a file name for Otomo's.
songMenu.addEventListener('change', async () => {
  const value = songMenu.value;
  songMenu.value = '';
  if (!value) {
    return;
  }
  if (value.startsWith('own:')) {
    const own = ownSongs.get(value.slice('own:'.length));
    if (own && confirmReplace(own.text)) {
      say('');
      setText(own.text, { kind: 'own', id: own.id });
    }
    return;
  }
  const textFile = value.slice('otomo:'.length).replace(/\.json$/, '.otomo');
  let songText;
  try {
    const response = await fetch(`../songs/${textFile}`);
    if (!response.ok) {
      throw new Error();
    }
    songText = await response.text();
  } catch {
    say('The song could not be loaded. Check the connection and try again.');
    return;
  }
  if (confirmReplace(songText)) {
    openSource(textFile, songText, { kind: 'otomo', file: textFile });
  }
});

document.getElementById('save-text-button').addEventListener('click', () => {
  const title = /^\s*title:\s*(.*)$/m.exec(text.value)?.[1].replace(/\/\/.*$/, '').trim();
  // A generic type, so that browsers keep the name as it is rather than
  // adding .txt to it.
  download(`${slug(title)}.otomo`, text.value, 'application/octet-stream');
  markKept();
});

async function loadProjectSongs() {
  try {
    const files = await (await fetch('../songs/index.json')).json();
    for (const file of files) {
      const response = await fetch(`../songs/${file}`);
      const option = new Option(response.ok ? (await response.json()).title : file, `otomo:${file}`);
      otomoGroup.append(option);
    }
  } catch {
    otomoGroup.remove();
  }
}

// The player's songs, read again whenever the page is shown, since the
// game may have added, locked or deleted some. A song with mistakes is
// listed too, so that it can be opened and fixed.
async function loadOwnSongs() {
  let songs = [];
  try {
    songs = await listSongs();
  } catch {
    // Without storage there are no songs of the player's to list.
  }
  ownSongs = new Map(songs.map((song) => [song.id, song]));
  ownGroup.replaceChildren(...songs.map((song) => {
    const title = songTitleOf(song.text);
    return new Option(song.locked ? `${title} (locked)` : title, `own:${song.id}`);
  }));
  // An empty group is taken out, since not every browser hides it.
  if (songs.length === 0) {
    ownGroup.remove();
  } else if (!ownGroup.isConnected) {
    songMenu.insertBefore(ownGroup, otomoGroup);
  }
  // A song deleted in the game leaves the text as a new song.
  if (source?.kind === 'own' && !ownSongs.has(source.id)) {
    setSource(null);
  }
  updateSongControls();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    loadOwnSongs();
  }
});

// --- Preview -----------------------------------------------------------------

function setSong(json) {
  const song = resolveSong(json);
  // The part shown stays the same, by its name, as the text changes.
  const shown = current?.song.parts[Number(partSelect.value)]?.name;
  current = { json, song };
  partSelect.replaceChildren(...song.parts.map((part, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = part.name;
    return option;
  }));
  partSelect.value = String(Math.max(0, song.parts.findIndex((part) => part.name === shown)));
  fromBar.max = String(Math.max(1, Math.ceil(song.lengthBeats / song.beatsPerBar)));
  buildMixer();
  showPart();
  if (playing) {
    // Carry on with the new song from where playback is.
    restartPlayback();
  }
}

function previewPart() {
  const part = current.song.parts[Number(partSelect.value)] ?? current.song.parts[0];
  return { ...part, notes: playedNotes(part, difficultySelect.value) };
}

function showPart() {
  if (!current) {
    return;
  }
  const part = previewPart();
  rollSong.textContent = current.song.title;
  rollPart.textContent = part.name;
  roll.setPart(current.song, part, difficultySelect.value);
  drawRoll();
}

function startBeat() {
  const bar = Math.max(1, Math.floor(Number(fromBar.value) || 1));
  return Math.min((bar - 1) * current.song.beatsPerBar, current.song.lengthBeats);
}

function drawRoll() {
  if (!current) {
    return;
  }
  const time = playing ? playbackTime() : current.song.tempoMap.timeAt(startBeat());
  const states = roll.part.notes.map(() => ({ result: null, pressTime: null, releaseTime: null, timing: 0, score: null }));
  roll.draw(time, states);
}

partSelect.addEventListener('change', showPart);
difficultySelect.addEventListener('change', showPart);
fromBar.addEventListener('input', () => {
  if (!playing) {
    drawRoll();
  }
});
new ResizeObserver(() => requestAnimationFrame(drawRoll)).observe(document.querySelector('.preview-roll'));

// --- Mute and solo -----------------------------------------------------------

function modeOf(name) {
  if (!partModes.has(name)) {
    partModes.set(name, { mute: false, solo: false });
  }
  return partModes.get(name);
}

function buildMixer() {
  mixer.replaceChildren(...current.song.parts.map((part) => {
    const mode = modeOf(part.name);
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = part.name;
    const toggle = (label, key) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.setAttribute('aria-pressed', String(mode[key]));
      button.setAttribute('aria-label', `${label} ${part.name}`);
      button.addEventListener('click', () => {
        mode[key] = !mode[key];
        button.setAttribute('aria-pressed', String(mode[key]));
        if (playing) {
          restartPlayback();
        }
      });
      return button;
    };
    item.append(name, toggle('Mute', 'mute'), toggle('Solo', 'solo'));
    return item;
  }));
}

// The parts heard: the soloed ones if any are, or else every part not
// muted.
function audibleParts() {
  const parts = current.song.parts;
  const soloed = parts.filter((part) => modeOf(part.name).solo);
  return soloed.length > 0 ? soloed : parts.filter((part) => !modeOf(part.name).mute);
}

// --- Playback ----------------------------------------------------------------

function startAudio() {
  if (navigator.audioSession) {
    navigator.audioSession.type = 'playback';
  }
  audio ??= new AudioEngine();
  audio.resume();
}

// Plays the song from `beat`, with no count-in: the count-in is placed so
// that the song reaches `beat` shortly after now, and everything before
// it is left out.
function play(beat) {
  const song = current.song;
  const countInLength = -song.tempoMap.timeAt(-song.countIn.beats);
  const songStart = audio.now() + START_DELAY - song.tempoMap.timeAt(beat);
  audio.startSong(song, audibleParts(), songStart - countInLength);
  audio.fadeInBy(audio.now() + START_DELAY);
  // The sound reaches `beat` a moment after now, and later still by the
  // output latency, so the roll waits there rather than showing the beat
  // before it.
  playing = { frame: requestAnimationFrame(frame), from: song.tempoMap.timeAt(beat) };
  playButton.disabled = true;
  stopButton.disabled = false;
}

// The song time being heard, from where playback started.
function playbackTime() {
  return Math.max(audio.songTime(), playing.from);
}

// Carries on from where playback is, after a short fade, with the parts
// as they now are. Only the latest of quick changes restarts it.
let restarts = 0;
async function restartPlayback() {
  const beat = Math.max(0, current.song.tempoMap.beatAt(playbackTime()));
  const restart = ++restarts;
  await audio.fadeOutSong();
  if (restart === restarts && playing) {
    cancelAnimationFrame(playing.frame);
    play(Math.min(beat, current.song.lengthBeats));
  }
}

// Stops after a short fade, so that the sound does not click. Play waits
// for the fade.
async function stop() {
  if (!playing) {
    return;
  }
  cancelAnimationFrame(playing.frame);
  playing = null;
  restarts++;
  stopButton.disabled = true;
  drawRoll();
  await audio.fadeOutSong();
  playButton.disabled = false;
}

function frame() {
  drawRoll();
  if (audio.songTime() > current.song.length + 0.5) {
    stop();
    return;
  }
  playing.frame = requestAnimationFrame(frame);
}

playButton.addEventListener('click', () => {
  if (!current) {
    return;
  }
  startAudio();
  play(startBeat());
});
stopButton.addEventListener('click', stop);

// --- Start -------------------------------------------------------------------

let saved = null;
try {
  saved = localStorage.getItem(STORAGE_KEY);
} catch {
  // No storage: start with a new song.
}
text.value = saved ?? NEW_SONG;
try {
  kept = localStorage.getItem(KEPT_KEY) ?? (saved === null ? NEW_SONG : null);
} catch {
  kept = NEW_SONG;
}
try {
  source = JSON.parse(localStorage.getItem(SOURCE_KEY)) ?? null;
} catch {
  source = null;
}
readNow();
loadProjectSongs();
loadOwnSongs();
