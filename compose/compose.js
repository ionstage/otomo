// The composition page: a song's text, its mistakes as they are typed, a
// preview of one part's roll, and playback from a chosen bar. See
// "Composition tool" in section 9 of docs/design.md. The reading and
// writing are in js/notation.js and js/notation-write.js.
//
// The page edits one song: a new song, from "Open" under "Song writer"
// in the game (compose/?new), or a song opened from a file. It keeps the song only by
// downloading it to a file. Changes not yet saved belong to this tab: they
// are kept while it is open, also across a reload or the browser unloading
// it, leaving asks first, and closing it discards them.

import { AudioEngine, COUNT_IN } from '../js/audio.js';
import { songInstruments } from '../js/instruments.js';
import { playedNotes } from '../js/judge.js';
import { openMidiImport } from '../js/midi-import.js';
import { writeMidi } from '../js/midi-write.js';
import { changeSelection, transpose } from '../js/notation-edit.js';
import { itemAt, itemsIn, mapText, positionAt } from '../js/notation-map.js';
import { describeMistake, positionName, readPosition, readSong } from '../js/notation.js';
import { checkSongFile } from '../js/own-songs.js';
import { Roll } from '../js/roll.js';
import { setupRecording } from './record.js';
import { resolveSong } from '../js/song.js';
import { showVersion } from '../js/version.js';

// What this tab is editing, kept in its session storage: { text, base,
// name }, where `base` is the text as last opened or saved and `name` the
// file it came from or was saved to, or null.
const SESSION_KEY = 'otomo-compose';
const READ_DELAY = 200;
// Positions in ticks, twelve to a beat, as in js/notation.js.
const TICKS = 12;
const KEEP_DELAY = 500;
// Playback starts this long after Play, so its first notes are not cut.
const START_DELAY = 0.2;
// Each instrument's folder.
const SOUNDS = '../sounds/';

const NEW_SONG = `title: My Song
tempo: 100
time: 4/4

part: piano, melody
| C4 D4 E4 F4 | G4 - - - | A4 G4 F4 E4 | D4 - C4 - |
`;

const text = document.getElementById('text');
const gutter = document.getElementById('gutter');
const mistakesList = document.getElementById('mistakes');
const mistakesTitle = document.getElementById('mistakes-title');
const noticesList = document.getElementById('notices');
const fileMessage = document.getElementById('file-message');
const saveMidiButton = document.getElementById('save-midi-button');
const partSelect = document.getElementById('part-select');
const difficultySelect = document.getElementById('difficulty-select');
const previewMessage = document.getElementById('preview-message');
const fromPosition = document.getElementById('from-position');
const playButton = document.getElementById('play-button');
const stopButton = document.getElementById('stop-button');
const mixer = document.getElementById('mixer');
const rollSong = document.getElementById('roll-song');
const rollPart = document.getElementById('roll-part');
const soundStatus = document.getElementById('sound-status');

const roll = new Roll(document.getElementById('roll'), document.getElementById('roll-title'));

// The last song read without mistakes, as JSON and resolved, which the
// preview and playback use while the text has mistakes.
let current = null;
// Each part's mute and solo, by its place in the song, kept as the text
// changes.
const partModes = new Map();
let audio = null;
let playing = null;
// The song's text as last opened or saved here, and the name of the file
// it came from or was saved to, which saving uses again.
let base = NEW_SONG;
let fileName = null;
// The song as JSON while its text reads without mistakes, for saving as
// MIDI, or null.
let readable = null;
// Set once the person chose to leave, dropping the tab's changes, so that
// leaving the page does not keep them again.
let leaving = false;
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

// Keeps the tab's text in its session storage, which lasts until the tab
// is closed.
function keepInTab() {
  clearTimeout(keepTimer);
  if (leaving) {
    return;
  }
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ text: text.value, base, name: fileName }));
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
  readable = result.song;
  saveMidiButton.disabled = !readable;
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
  // Answered here, so the browser does not ask again, and the tab's
  // changes are dropped.
  base = text.value;
  leaving = true;
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing kept.
  }
});

// --- The guide ---------------------------------------------------------------

// The guide opens in a dialog, which Escape or Close closes.
const guideDialog = document.getElementById('guide-dialog');
document.getElementById('guide-open').addEventListener('click', () => guideDialog.showModal());
document.getElementById('guide-close').addEventListener('click', () => guideDialog.close());
// A click on the backdrop, outside the dialog's box, closes it too.
guideDialog.addEventListener('click', (event) => {
  if (event.target === guideDialog) {
    guideDialog.close();
  }
});

document.getElementById('copy-guide-button').addEventListener('click', async () => {
  const status = document.getElementById('copy-guide-status');
  try {
    await navigator.clipboard.writeText(document.getElementById('guide').textContent);
    status.textContent = 'Copied.';
  } catch {
    status.textContent = 'Could not copy. Select the guide and copy it instead.';
  }
});

// --- Files -------------------------------------------------------------------

function songTitleOf(value) {
  return /^\s*title:\s*(.+?)\s*(\/\/.*)?$/m.exec(value)?.[1] ?? 'Untitled';
}

function slug(title) {
  return (title || 'song').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'song';
}

// The name to save under, with `extension`: the file's the song came from
// or was saved to, or else the song's title.
function saveName(extension) {
  const stem = fileName ? fileName.replace(/\.[^.]*$/, '') : slug(songTitleOf(text.value));
  return `${stem}${extension}`;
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

// Downloads the text, a new copy each time, which keeps the song.
document.getElementById('save-text-button').addEventListener('click', () => {
  const name = saveName('.otomo');
  // A generic type, so that browsers keep the name as it is rather than
  // adding .txt to it.
  download(name, text.value, 'application/octet-stream');
  fileName = name;
  base = text.value;
  keepInTab();
  say(`Saved as ${name}.`, true);
});

// A Standard MIDI File, for other programs, of the song without mistakes.
saveMidiButton.addEventListener('click', () => {
  if (readable) {
    download(saveName('.mid'), writeMidi(readable), 'audio/midi');
  }
});

// Asks before replacing text with changes not saved.
function confirmReplace() {
  return !changed() || confirm('Replace the song you are writing? Its changes are not saved.');
}

// Opens a song file: the notation, song JSON, or a MIDI file, whose parts
// are chosen first.
document.getElementById('open-input').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) {
    return;
  }
  if (file.size > 1024 * 1024) {
    say(`${file.name} is too large to be a song.`);
    return;
  }
  if (/\.midi?$/i.test(file.name)) {
    say('');
    const problem = await openMidiImport(file, (value, title, report) => {
      if (confirmReplace()) {
        openSong(value, `${file.name.replace(/\.midi?$/i, '')}.otomo`, null);
        say([`Opened “${title}” from ${file.name}. Save it to keep it.`, ...report].join('\n'), true);
      }
    });
    if (problem) {
      say(problem);
    }
    return;
  }
  const content = await file.text();
  let value = content;
  if (/\.json$/i.test(file.name)) {
    const checked = checkSongFile(file.name, content);
    if (checked.error) {
      say(`${file.name}: ${checked.error}`);
      return;
    }
    value = checked.text;
  }
  if (value !== text.value && !confirmReplace()) {
    return;
  }
  const asText = /\.json$/i.test(file.name) ? `${file.name.replace(/\.json$/i, '')}.otomo` : file.name;
  openSong(value, asText);
  say('');
});

// --- Preview -----------------------------------------------------------------

function setSong(json) {
  const song = resolveSong(json);
  // The part shown stays the same, by its place in the song, as the text
  // changes. Parts are shown as players see them, such as "Piano 2".
  const shown = Number(partSelect.value);
  current = { json, song };
  partSelect.replaceChildren(...song.parts.map((part, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = part.label;
    return option;
  }));
  partSelect.value = String(shown < song.parts.length ? shown : 0);
  buildMixer();
  showPart();
  loadSounds();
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
  rollPart.textContent = part.label;
  roll.setPart(current.song, part, difficultySelect.value);
  drawRoll();
}

// The beat playback starts from, from the position written as in the
// notation, such as 17.3.2, or the start if it cannot be read.
function startBeat() {
  const position = readPosition(fromPosition.value.trim(), current.song.beatsPerBar);
  const beat = position.error ? 0 : position.ticks / TICKS;
  return Math.min(beat, current.song.lengthBeats);
}

// Sets the playback position to `ticks`, and shows it there: on the
// triplet grid if it is exactly there, as a triplet note in the text is,
// and otherwise to the nearest sixteenth.
function setPosition(ticks) {
  if (!current || playing) {
    return;
  }
  const bpb = current.song.beatsPerBar;
  const clamped = Math.max(0, Math.min(ticks, current.song.lengthBeats * TICKS - 3));
  const whole = Math.round(clamped);
  const onTriplet = Math.abs(clamped - whole) < 1e-6 && whole % 4 === 0;
  fromPosition.value = positionName(onTriplet ? whole : Math.round(clamped / 3) * 3, bpb);
  drawRoll();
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
fromPosition.addEventListener('input', () => {
  if (!playing) {
    drawRoll();
  }
});
// A written position that cannot be read goes back to the one shown.
fromPosition.addEventListener('change', () => {
  if (current) {
    setPosition(startBeat() * TICKS);
  }
});
document.getElementById('position-back').addEventListener('click', () => {
  if (current) {
    setPosition(startBeat() * TICKS - 3);
  }
});
document.getElementById('position-forward').addEventListener('click', () => {
  if (current) {
    setPosition(startBeat() * TICKS + 3);
  }
});

// --- The position and the text -------------------------------------------------

// The map of the text's parts and positions, made again when the text
// changes.
let textMap = null;
function currentMap() {
  if (textMap?.text !== text.value) {
    textMap = { text: text.value, map: mapText(text.value) };
  }
  return textMap.map;
}

// The preview's part at `index` in the song, chosen and shown, if the
// song has it.
function showPartAt(index) {
  if (current && index >= 0 && index < current.song.parts.length && partSelect.value !== String(index)) {
    partSelect.value = String(index);
    showPart();
  }
}

// The preview follows the text's cursor: its part, and the position of the
// note there. A selection made from the roll is not followed back.
let selectingFromRoll = false;
function followText() {
  if (!current || playing || selectingFromRoll || document.activeElement !== text) {
    return;
  }
  const map = currentMap();
  const { part, ticks } = positionAt(map, text.selectionStart);
  if (part === null) {
    return;
  }
  showPartAt(part);
  if (ticks !== null) {
    setPosition(ticks);
  }
}
document.addEventListener('selectionchange', followText);
text.addEventListener('select', followText);

// A click on the roll sets the position there, to the sixteenth, and
// selects the note sounding there in the text.
document.getElementById('roll').addEventListener('click', (event) => {
  if (!current || playing) {
    return;
  }
  const beat = roll.beatAt(event.offsetX, event.offsetY);
  if (beat === null) {
    return;
  }
  setPosition(beat * TICKS);
  const map = currentMap();
  const part = Number(partSelect.value);
  const item = part < map.parts.length ? itemAt(map, part, beat * TICKS) : null;
  if (item) {
    selectingFromRoll = true;
    text.focus({ preventScroll: true });
    text.setSelectionRange(item.from, item.to);
    const lineHeight = parseFloat(getComputedStyle(text).lineHeight);
    const line = text.value.slice(0, item.from).split('\n').length;
    if ((line - 1) * lineHeight < text.scrollTop || line * lineHeight > text.scrollTop + text.clientHeight) {
      text.scrollTop = Math.max(0, (line - 3) * lineHeight);
    }
    setTimeout(() => {
      selectingFromRoll = false;
    }, 0);
  }
});
new ResizeObserver(() => requestAnimationFrame(drawRoll)).observe(document.querySelector('.preview-roll'));

// --- Mute and solo -----------------------------------------------------------

// Each part's mute and solo, by its place in the song.
function modeOf(index) {
  if (!partModes.has(index)) {
    partModes.set(index, { mute: false, solo: false });
  }
  return partModes.get(index);
}

function buildMixer() {
  mixer.replaceChildren(...current.song.parts.map((part, index) => {
    const mode = modeOf(index);
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = part.label;
    const toggle = (label, key) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.setAttribute('aria-pressed', String(mode[key]));
      button.setAttribute('aria-label', `${label} ${part.label}`);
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
  showSounds();
}

// The parts heard: the soloed ones if any are, or else every part not
// muted.
function audibleParts() {
  const parts = current.song.parts;
  const soloed = parts.filter((part, index) => modeOf(index).solo);
  return soloed.length > 0 ? soloed : parts.filter((part, index) => !modeOf(index).mute);
}

// --- Playback ----------------------------------------------------------------

// The audio engine. It is made before a tap, to load and decode the
// song's instruments, but is resumed only during one.
function engine() {
  if (!audio) {
    audio = new AudioEngine();
    // The count-in's sound, for playing from the start and the click when
    // recording a phrase.
    audio.loadCountIn(`${SOUNDS}${COUNT_IN}/`);
  }
  return audio;
}

function startAudio() {
  if (navigator.audioSession) {
    navigator.audioSession.type = 'playback';
  }
  engine().resume();
  return audio;
}

// --- The song's instruments ----------------------------------------------------

// Each instrument asked for, by name: 'loading', 'loaded' or 'failed'.
// Playback does not wait: a part whose instrument is not ready plays the
// engine's simple sound until it is (see "Sounds" in section 9 of
// docs/design.md). Instruments stay loaded while the page is open, so
// that changing a part's sound back and forth loads each once.
const sounds = new Map();

// Starts loading the song's instruments not yet loaded, and, with
// `retry`, those that failed.
function loadSounds({ retry = false } = {}) {
  if (!current) {
    return;
  }
  for (const name of songInstruments(current.song)) {
    const state = sounds.get(name);
    if (state === 'loading' || state === 'loaded' || (state === 'failed' && !retry)) {
      continue;
    }
    sounds.set(name, 'loading');
    engine().loadInstrument(name, `${SOUNDS}${name}/`).then(
      () => sounds.set(name, 'loaded'),
      () => sounds.set(name, 'failed'),
    ).then(showSounds);
  }
  showSounds();
}

function listNames(names) {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

// The line under Play, about the song's instruments not ready, and beside
// each part in Parts, its instrument and whether it is ready.
function showSounds() {
  const names = current ? songInstruments(current.song) : [];
  const loading = names.filter((name) => sounds.get(name) === 'loading');
  const failed = names.filter((name) => sounds.get(name) === 'failed');
  const lines = [];
  if (loading.length > 0) {
    lines.push(`Loading ${listNames(loading)}… Until ${loading.length === 1 ? 'it is' : 'they are'} ready, ${loading.length === 1 ? 'it plays' : 'they play'} a simple sound.`);
  }
  if (failed.length > 0) {
    lines.push(`Could not load ${listNames(failed)}, so ${failed.length === 1 ? 'it plays' : 'they play'} a simple sound. Play tries again.`);
  }
  soundStatus.textContent = lines.join('\n');
}

// Plays the song from `beat`, with no count-in: the count-in is placed so
// that the song reaches `beat` shortly after now, and everything before
// it is left out.
// Plays the song from `beat`, with the parts `parts`, the parts heard
// unless given, and up to the beat `until`, or the end, unless given.
function play(beat, { parts = null, until = null } = {}) {
  const song = current.song;
  const countInLength = -song.tempoMap.timeAt(-song.countIn.beats);
  const songStart = audio.now() + START_DELAY - song.tempoMap.timeAt(beat);
  audio.startSong(song, parts ?? audibleParts(), songStart - countInLength);
  audio.fadeInBy(audio.now() + START_DELAY);
  // The sound reaches `beat` a moment after now, and later still by the
  // output latency, so the roll waits there rather than showing the beat
  // before it.
  playing = {
    frame: requestAnimationFrame(frame),
    from: song.tempoMap.timeAt(beat),
    end: until === null ? song.length + 0.5 : song.tempoMap.timeAt(until),
    parts,
    until,
  };
  // The text stays as it is while it plays.
  text.readOnly = true;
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
    // A selection keeps playing only its own part.
    play(Math.min(beat, current.song.lengthBeats), { parts: playing.parts, until: playing.until });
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
  text.readOnly = false;
  stopButton.disabled = true;
  drawRoll();
  await audio.fadeOutSong();
  playButton.disabled = false;
}

function frame() {
  drawRoll();
  if (audio.songTime() > playing.end) {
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
  loadSounds({ retry: true });
  play(startBeat());
});
stopButton.addEventListener('click', stop);

// --- Tools for the selection ---------------------------------------------------

// Puts an edit's text in place, as typing does, so that undo takes it
// back, and selects what it changed.
function applyEdit(result) {
  if (result.error) {
    say(result.error);
    return;
  }
  if (text.readOnly) {
    say('The text cannot be changed while the song plays. Stop it first.');
    return;
  }
  say('');
  text.focus();
  text.setSelectionRange(result.from, result.to);
  if (!document.execCommand('insertText', false, result.insert)) {
    text.setRangeText(result.insert, result.from, result.to, 'end');
    text.dispatchEvent(new Event('input'));
  }
  text.setSelectionRange(...result.select);
}

// Whether the part at the selection is written with flats: its Do, from
// its first scale position, is a flat, or F, or else the song's is.
function selectionFlats() {
  const map = currentMap();
  const at = positionAt(map, text.selectionStart);
  const part = at.part === null ? null : current?.json.parts[at.part];
  const letter = (part?.events.find((event) => 'do' in event)?.do ?? '').replace(/-?\d+$/, '');
  return letter ? letter.includes('b') || letter === 'F' : songInfo().flats;
}

for (const [id, change] of [['sixteenth-shorter', 'shorter'], ['sixteenth-longer', 'longer'], ['sixteenth-earlier', 'earlier'], ['sixteenth-later', 'later']]) {
  document.getElementById(id).addEventListener('click', () => {
    applyEdit(changeSelection(text.value, text.selectionStart, text.selectionEnd, change));
  });
}

for (const [id, semitones] of [['semitone-down', -1], ['semitone-up', 1]]) {
  document.getElementById(id).addEventListener('click', () => {
    applyEdit(transpose(text.value, text.selectionStart, text.selectionEnd, semitones, { flats: selectionFlats() }));
  });
}

// Plays only the selected music, with only the sound of its part: from the
// first selected item to the end of the last.
document.getElementById('play-selection-button').addEventListener('click', () => {
  if (!current || playing) {
    return;
  }
  const map = currentMap();
  const selection = itemsIn(map, text.selectionStart, text.selectionEnd);
  if (!selection || selection.items.length === 0 || text.selectionStart === text.selectionEnd) {
    say('Select some music in the text to play it.');
    return;
  }
  const part = current.song.parts[selection.part];
  if (!part || map.parts.length !== current.song.parts.length) {
    say('That part is not in the song yet. Fix its mistakes first.');
    return;
  }
  say('');
  const from = Math.min(...selection.items.map((item) => item.ticks));
  const to = Math.max(...selection.items.map((item) => item.ticks + item.size));
  showPartAt(selection.part);
  startAudio();
  loadSounds({ retry: true });
  play(from / TICKS, { parts: [part], until: to / TICKS });
});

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
  if (text.readOnly) {
    say('The text cannot be changed while the song plays. Stop it first.');
    return;
  }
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

const recorder = setupRecording({ startAudio, songInfo, insert: insertLines, beforeSound: stop });

// Leaving the page, as for another tab, stops what is playing or being
// recorded, and then suspends the audio, which iOS needs for it to sound
// again (see suspend in js/audio.js). The next Play resumes it.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'hidden' || !audio) {
    return;
  }
  recorder.stop();
  await stop();
  if (document.visibilityState === 'hidden') {
    audio.suspend();
  }
});

// --- Start -------------------------------------------------------------------

// A song opened starts the preview afresh, as when the page opens: nothing
// of the song before is kept, neither its playback, part shown,
// difficulty, position, mute and solo, nor its roll while the new song has
// mistakes. A recorded phrase not yet put in is kept, for the song opened.
function startAfresh() {
  stop();
  current = null;
  partModes.clear();
  partSelect.replaceChildren();
  difficultySelect.value = 'advanced';
  fromPosition.value = '1';
  mixer.replaceChildren();
  rollSong.textContent = '';
  rollPart.textContent = '';
  const canvas = document.getElementById('roll');
  const context = canvas.getContext('2d');
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.restore();
  showSounds();
}

// Shows `value` as the song's text, from the file `name`, or null, as saved
// as `saved`, or not saved at all when null.
function openSong(value, name, saved = value) {
  startAfresh();
  fileName = name;
  base = saved ?? '';
  text.value = value;
  text.scrollTop = 0;
  text.setSelectionRange(0, 0);
  keepInTab();
  readNow();
}

// A tab keeps what it was editing across a reload. "Open" under "Song writer" in the
// game (compose/?new) starts a new song, as does a tab with nothing kept.
function start() {
  const fresh = new URLSearchParams(location.search).has('new');
  if (fresh) {
    // A reload from here keeps the new song's changes.
    history.replaceState(null, '', location.pathname);
  }
  let session = null;
  try {
    session = fresh ? null : JSON.parse(sessionStorage.getItem(SESSION_KEY));
  } catch {
    // Nothing kept in this tab.
  }
  if (session && typeof session.text === 'string') {
    openSong(session.text, session.name ?? null, session.base ?? '');
    return;
  }
  openSong(NEW_SONG, null);
}

showVersion(document);
start();
