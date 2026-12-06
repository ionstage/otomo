// The composition page: a song's text, its mistakes as they are typed, a
// preview of one part's roll, and playback from a chosen bar. See
// "Composition tool" in section 9 of docs/design.md. The reading and
// writing are in js/notation.js and js/notation-write.js.
//
// The page edits one song: one of the player's songs, opened with Edit in
// the game's list (compose/?song=<id>), or a new song, which the page is
// without an id. Saving puts it in the player's songs. Changes not yet
// saved belong to this tab: they are kept while it is open, also across a
// reload or the browser unloading it, leaving asks first, and closing it
// discards them.

import { AudioEngine } from '../js/audio.js';
import { playedNotes } from '../js/judge.js';
import { listSongs, saveSong } from '../js/library.js';
import { describeMistake, readSong } from '../js/notation.js';
import { Roll } from '../js/roll.js';
import { setupRecording } from './record.js';
import { resolveSong } from '../js/song.js';

// What this tab is editing, kept in its session storage: { id, text,
// base, asked }, where `id` is the song's, or null before a new song's
// first save, `base` the text as last opened or saved, and `asked`
// whether saving over it has been asked.
const SESSION_KEY = 'otomo-compose';
const READ_DELAY = 200;
const KEEP_DELAY = 500;
// Playback starts this long after Play, so its first notes are not cut.
const START_DELAY = 0.2;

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
const lockNote = document.getElementById('lock-note');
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
// The song being edited: its id, or null for a new song not yet saved,
// and its text as last opened or saved here.
let songId = null;
let base = NEW_SONG;
// Saving over the song asks once in this tab, and not at every save
// while working on it.
let overwriteAsked = false;
let readTimer = 0;
let keepTimer = 0;

// --- The text ----------------------------------------------------------------

// The line below the toolbar: a problem in red, or, with `done`, what
// worked, in the quiet style of a hint.
function say(message, done = false) {
  fileMessage.textContent = message;
  fileMessage.classList.toggle('done', done);
}

function changed() {
  return text.value !== base;
}

// Save is greyed out while there is nothing to save: the song is saved
// as it is, or locked. A new song not yet saved can always be saved.
let locked = false;
function updateSaveButton() {
  saveSongButton.disabled = locked || (songId !== null && !changed());
}

// Keeps the tab's text in its session storage, which lasts until the tab
// is closed.
function keepInTab() {
  clearTimeout(keepTimer);
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ id: songId, text: text.value, base, asked: overwriteAsked }));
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
  updateSaveButton();
  updateGutter();
  clearTimeout(readTimer);
  readTimer = setTimeout(readNow, READ_DELAY);
  clearTimeout(keepTimer);
  keepTimer = setTimeout(keepInTab, KEEP_DELAY);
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
window.addEventListener('pagehide', keepInTab);

// Leaving with unsaved changes asks first. Browsers show their own
// words, and some, such as Safari on iPhone, do not ask at all.
window.addEventListener('beforeunload', (event) => {
  keepInTab();
  if (changed()) {
    event.preventDefault();
  }
});

// The way back to the game asks in the page's own words, which every
// browser shows.
document.getElementById('back-link').addEventListener('click', (event) => {
  if (changed() && !confirm('Leave without saving? Your changes to this song are lost.')) {
    event.preventDefault();
    return;
  }
  // Answered here, so the browser does not ask again.
  base = text.value;
});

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

// --- Saving -----------------------------------------------------------------

function songTitleOf(value) {
  return /^\s*title:\s*(.+?)\s*(\/\/.*)?$/m.exec(value)?.[1] ?? 'Untitled';
}

// Saves the text to the player's songs: a new song on its first save, and
// over it after that. Saving over asks once in this tab, and says so if
// another tab changed the song since. A song locked meanwhile is not
// changed, and one deleted meanwhile is saved as a new song.
saveSongButton.addEventListener('click', async () => {
  say('');
  let saved = null;
  if (songId !== null) {
    try {
      saved = (await listSongs()).find((song) => song.id === songId) ?? null;
    } catch {
      say('Your songs could not be read from this browser\'s storage.');
      return;
    }
    if (saved?.locked) {
      say('This song was locked in the game, so it was not saved. Unlock it there to save your changes.');
      return;
    }
    if (saved && saved.text !== text.value) {
      if (saved.text !== base) {
        if (!confirm('This song was changed in another tab since you opened it. Save over those changes?')) {
          return;
        }
        overwriteAsked = true;
      } else if (!overwriteAsked) {
        if (!confirm(`Save over “${songTitleOf(saved.text)}” in your songs? The version saved before is replaced.`)) {
          return;
        }
        overwriteAsked = true;
      }
    }
  }
  try {
    const gone = songId !== null && !saved;
    songId = await saveSong(text.value, saved ? songId : null);
    base = text.value;
    updateSaveButton();
    history.replaceState(null, '', `?song=${encodeURIComponent(songId)}`);
    keepInTab();
    say(gone
      ? `“${songTitleOf(text.value)}” had been deleted, so it was saved as a new song.`
      : `Saved “${songTitleOf(text.value)}” to your songs.`, true);
  } catch {
    say('The song could not be saved in this browser\'s storage.');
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

document.getElementById('save-text-button').addEventListener('click', () => {
  // A generic type, so that browsers keep the name as it is rather than
  // adding .txt to it.
  download(`${slug(songTitleOf(text.value))}.otomo`, text.value, 'application/octet-stream');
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
  return audio;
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

// --- Recording a phrase -------------------------------------------------------

// What a recording needs of the song being written: its beats to a bar,
// its tempo for a click, and whether its key is written with flats, as
// when the first scale part's Do is a flat, or F.
function songInfo() {
  const json = current?.json;
  const firstDo = json?.parts.find((part) => part.buttons === 'scale')?.events.find((event) => 'do' in event)?.do ?? '';
  const letter = firstDo.replace(/-?\d+$/, '');
  return {
    bpb: json?.beatsPerBar ?? 4,
    tempo: json?.tempo ?? 100,
    flats: letter.includes('b') || letter === 'F',
  };
}

// Puts lines of music at the cursor, or in place of the selection, on
// lines of their own.
function insertLines(lines) {
  const start = text.selectionStart;
  const end = text.selectionEnd;
  let insert = `${lines.join('\n')}\n`;
  if (start > 0 && text.value[start - 1] !== '\n') {
    insert = `\n${insert}`;
  }
  text.focus();
  text.setRangeText(insert, start, end, 'end');
  text.dispatchEvent(new Event('input'));
}

setupRecording({ startAudio, songInfo, insert: insertLines, beforeSound: stop });

// --- Start -------------------------------------------------------------------

// Shows `value` as the song `id`'s text, saved as `saved`.
function openSong(id, value, saved = value) {
  songId = id;
  base = saved;
  text.value = value;
  updateSaveButton();
  keepInTab();
  readNow();
}

// A tab keeps what it was editing across a reload. Otherwise the song
// named in the address opens, or a new song.
async function start() {
  const wanted = new URLSearchParams(location.search).get('song');
  let session = null;
  try {
    session = JSON.parse(sessionStorage.getItem(SESSION_KEY));
  } catch {
    // Nothing kept in this tab.
  }
  if (session && typeof session.text === 'string' && session.id === wanted) {
    openSong(session.id, session.text, session.base);
    overwriteAsked = session.asked === true;
    keepInTab();
    return;
  }
  if (wanted === null) {
    openSong(null, NEW_SONG);
    return;
  }
  let song = null;
  try {
    song = (await listSongs()).find((each) => each.id === wanted) ?? null;
  } catch {
    // Read as a song that is not there.
  }
  if (!song) {
    history.replaceState(null, '', location.pathname);
    openSong(null, NEW_SONG);
    say('That song is not in your songs any more, so this is a new song.');
    return;
  }
  openSong(song.id, song.text);
  if (song.locked) {
    // The game offers no Edit for a locked song, but an old link can.
    text.readOnly = true;
    locked = true;
    updateSaveButton();
    lockNote.hidden = false;
    lockNote.textContent = 'This song is locked. Unlock it in the game to change it.';
  }
}

// The text and keys of the page before it edited one song at a time.
for (const key of ['otomo-compose-text', 'otomo-compose-kept', 'otomo-compose-source']) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to tidy.
  }
}

start();
