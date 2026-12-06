// Wires the screens together: setup, play and result, and a guest's screen
// when playing together.

import { AudioEngine } from './audio.js';
import { Group } from './group.js';
import { Input } from './input.js';
import { INTRO_FADE, INTRO_PAUSE, LONGEST_REVEAL, REVEAL, introStrength, revealLength } from './intro.js';
import { DRUM_KIT, drumPressSounds } from './drums.js';
import { LATE_MODIFIER_WINDOW, createPartJudge, playedNotes, pressChord, pressLoudness, pressPitch } from './judge.js';
import { copyText, deleteSong, listSongs, saveSong, setLocked } from './library.js';
import { autoplayShare } from './mix.js';
import { openMidiImport } from './midi-import.js';
import { writeMidi } from './midi-write.js';
import { checkSongFile, checkSongText } from './own-songs.js';
import { readNote } from './remote.js';
import { Roll } from './roll.js';
import { resolveSong } from './song.js';

// Time after the last bar before the result screen, so the last notes can
// finish sounding.
const END_DELAY = 0.5;

const screens = {
  setup: document.getElementById('setup'),
  guest: document.getElementById('guest'),
  play: document.getElementById('play'),
  result: document.getElementById('result'),
};
const setupForm = document.getElementById('setup-form');
const songSelect = document.getElementById('song-select');
const partSelect = document.getElementById('part-select');
const setupMessage = document.getElementById('setup-message');
const playSong = document.getElementById('play-song');
const playPart = document.getElementById('play-part');
const noteButtons = [...document.querySelectorAll('[data-button]')];
const modifierArea = document.querySelector('.modifiers');
const modifierButtons = [...modifierArea.querySelectorAll('[data-modifier]')];
const bothLabel = modifierArea.querySelector('.both');
const scoreText = document.getElementById('score');
const resultTitle = document.getElementById('result-title');
const quitDialog = document.getElementById('quit-dialog');

// The order in which the keys rise in at the start of a song.
noteButtons.forEach((element, index) => element.style.setProperty('--i', index));

// The animation at the start of a song (see js/intro.js). Its times go to
// the CSS, so the two always agree.
for (const [name, seconds] of Object.entries(REVEAL)) {
  const property = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  screens.play.style.setProperty(`--reveal-${property}`, `${seconds}s`);
}
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const roll = new Roll(document.getElementById('roll'), document.getElementById('play-title'));
// The buttons are no wider than the roll's rows, so their edges line up.
const controls = document.querySelector('.controls');
roll.onLayout = (width) => controls.style.setProperty('--row-width', `${width}px`);

// The rows are sized for the part of the roll above the keys, which the
// columns and modifiers cover.
// Measured from the column, which never moves, since the keys can be
// moving as they are revealed.
const firstKey = noteButtons[0].querySelector('.key');
const rollCanvas = document.getElementById('roll');
roll.clearHeight = () => noteButtons[0].getBoundingClientRect().bottom - firstKey.offsetHeight
  - rollCanvas.getBoundingClientRect().top;
const input = new Input({
  noteButtons,
  modifierArea,
  onPress: handlePress,
  onRelease: handleRelease,
  onModifiers: handleModifiers,
  onChange: showLit,
});

// Otomo's songs with their file names, by which devices in a group name
// a song.
let songEntries = [];
// The player's own songs, kept in the browser, each { id, text, title,
// song, locked }, or { id, text, title, locked, error } for one that does
// not read.
let ownEntries = [];
// Every song that can be chosen alone: Otomo's, then the player's own.
// Each option's value is its index here.
let songs = [];
let audio = null;
let game = null;
let lastSettings = null;
const group = new Group({
  show,
  songs: () => songEntries,
  ownSongs: () => ownEntries.filter((entry) => entry.song),
  startAudio,
  audio: () => audio,
  onStart: startGroupSong,
  onRetime: (countInStart) => audio?.retime(countInStart),
  onStop: stopGroupSong,
  onNote: playOtherNote,
  onGroupScore: showGroupScore,
  // Players in a group can be in different modes, so the host waits for
  // the longest animation.
  startPause: () => LONGEST_REVEAL + INTRO_PAUSE,
});
// With several devices, the other players' sounding notes, by player.
const otherVoices = new Map();

function show(name) {
  for (const [key, element] of Object.entries(screens)) {
    element.hidden = key !== name;
  }
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url}: ${response.status} ${response.statusText}`);
  }
  return response.json();
}

async function loadSongs() {
  let files;
  try {
    files = await fetchJson('songs/index.json');
  } catch (error) {
    setupMessage.textContent = `Could not load the song list. ${error.message}`;
    return;
  }
  const loaded = await Promise.all(files.map(async (file) => {
    try {
      return { file, song: resolveSong(await fetchJson(`songs/${file}`)) };
    } catch (error) {
      return { file, error };
    }
  }));
  songEntries = loaded.filter((entry) => entry.song);
  const errors = loaded.filter((entry) => entry.error);
  setupMessage.textContent = errors.map((entry) => `${entry.file}: ${entry.error.message}`).join('\n');
  listSongChoices();
}

// The song list: Otomo's songs, then the player's own, marked as theirs.
// The song chosen stays chosen when the list changes.
function listSongChoices(select = null) {
  const chosen = select ?? songs[songSelect.value];
  const own = ownEntries.filter((entry) => entry.song);
  songs = [...songEntries.map((entry) => entry.song), ...own.map((entry) => entry.song)];
  const ownLabel = (entry) => `${entry.title} (yours)`;
  songSelect.replaceChildren(
    ...songEntries.map((entry, index) => new Option(entry.song.title, index)),
    ...own.map((entry, index) => new Option(ownLabel(entry), songEntries.length + index)),
  );
  const index = songs.indexOf(chosen);
  if (index >= 0) {
    songSelect.value = String(index);
  }
  showParts();
}

// ---- The player's own songs

const ownList = document.getElementById('own-list');
const ownMessage = document.getElementById('own-message');

// The line below the player's songs: a problem in red, or, with `done`,
// what worked, in the quiet style of a hint.
function sayOwn(message, done = false) {
  ownMessage.textContent = message;
  ownMessage.classList.toggle('done', done);
}

// Reads the kept songs again, as the composition page may have changed
// them. Returns the entries.
async function loadOwnSongs() {
  let kept = [];
  try {
    kept = await listSongs();
  } catch {
    sayOwn('Your songs could not be read from this browser\'s storage.');
  }
  const previous = new Map(ownEntries.map((entry) => [entry.id, entry]));
  ownEntries = kept.map(({ id, text, locked }) => {
    const same = previous.get(id);
    if (same?.text === text) {
      return { ...same, locked };
    }
    const checked = checkSongText(text);
    return checked.error
      ? { id, text, locked, title: songTitle(text), error: checked.error }
      : { id, text, locked, title: checked.title, json: checked.song, song: resolveSong(checked.song) };
  });
  renderOwnSongs();
  listSongChoices();
  group.render();
  return ownEntries;
}

// A title for a song that does not read, from its text.
function songTitle(text) {
  return /^\s*title:\s*(.+?)\s*(\/\/.*)?$/m.exec(text)?.[1] ?? 'Untitled';
}

function renderOwnSongs() {
  ownList.replaceChildren(...ownEntries.map((entry) => {
    const item = document.createElement('li');
    const title = Object.assign(document.createElement('span'), { className: 'title', textContent: entry.title });
    item.append(title);
    if (entry.locked) {
      item.append(' ', Object.assign(document.createElement('span'), { className: 'mark', textContent: 'locked' }));
    }
    if (entry.error) {
      item.append(Object.assign(document.createElement('div'), { className: 'problem', textContent: entry.error }));
    }
    const buttons = Object.assign(document.createElement('div'), { className: 'buttons' });
    const button = (label, action, className = '', into = buttons) => {
      const element = Object.assign(document.createElement('button'), { type: 'button', textContent: label, className });
      element.addEventListener('click', () => {
        closeMoreMenus();
        action(entry);
      });
      into.append(element);
    };
    // A locked song cannot be edited, but can be duplicated, and the copy
    // edited. The editor opens in this tab.
    if (!entry.locked) {
      const link = Object.assign(document.createElement('a'), {
        href: `compose/?song=${encodeURIComponent(entry.id)}`,
        className: 'button',
        textContent: 'Edit',
      });
      buttons.append(link);
    }
    button('Duplicate', duplicateSong);
    // A locked song cannot be changed or deleted until it is unlocked.
    button(entry.locked ? 'Unlock' : 'Lock', toggleLock);
    // Sharing is used less often, so it waits behind More, which keeps
    // the row on one line on a phone.
    const more = Object.assign(document.createElement('details'), { className: 'more' });
    more.append(Object.assign(document.createElement('summary'), { textContent: 'More…' }));
    const menu = Object.assign(document.createElement('div'), { className: 'more-menu' });
    button('Save to a file', saveSongFile, '', menu);
    if (entry.song) {
      button('Save as MIDI', saveMidiFile, '', menu);
    }
    more.append(menu);
    more.addEventListener('toggle', () => {
      if (more.open) {
        closeMoreMenus(more);
        // The menu opens leftwards from the button's right edge, or
        // rightwards where that would leave the screen, as when a narrow
        // screen wraps the button to the start of a line.
        menu.classList.remove('from-left');
        if (menu.getBoundingClientRect().left < 0) {
          menu.classList.add('from-left');
        }
      }
    });
    buttons.append(more);
    if (!entry.locked) {
      // Red, as other actions that throw something away, and last, at
      // the row's right edge, since it is used least.
      button('Delete', removeSong, 'danger delete');
    }
    item.append(buttons);
    return item;
  }));
}

// Closes every song's More menu, except `keep`.
function closeMoreMenus(keep = null) {
  for (const more of ownList.querySelectorAll('details.more[open]')) {
    if (more !== keep) {
      more.open = false;
    }
  }
}

// A tap outside a More menu closes it, as Escape does.
document.addEventListener('click', (event) => {
  if (!event.target.closest('details.more')) {
    closeMoreMenus();
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closeMoreMenus();
  }
});

// Keeps a checked song as a new one of the player's songs and chooses it.
async function addOwnSong(text, title) {
  const same = ownEntries.find((entry) => entry.text === text && entry.song);
  if (same) {
    listSongChoices(same.song);
    sayOwn(`“${title}” is already one of your songs.`, true);
    return;
  }
  try {
    const id = await saveSong(text);
    const entries = await loadOwnSongs();
    listSongChoices(entries.find((entry) => entry.id === id)?.song);
    sayOwn(`Added “${title}” to your songs.`, true);
  } catch {
    sayOwn('The song could not be kept in this browser\'s storage.');
  }
}

// Adds a copy, with " (copy)" after its title, to the player's songs.
async function duplicateSong(entry) {
  try {
    await saveSong(copyText(entry.text));
    await loadOwnSongs();
    sayOwn(`Added a copy of “${entry.title}” to your songs.`, true);
  } catch {
    sayOwn('The copy could not be kept in this browser\'s storage.');
  }
}

async function toggleLock(entry) {
  await setLocked(entry.id, !entry.locked);
  await loadOwnSongs();
  sayOwn(entry.locked
    ? `Unlocked “${entry.title}”. It can be changed and deleted.`
    : `Locked “${entry.title}”. It can no longer be changed or deleted.`, true);
}

function fileName(title, extension) {
  return (title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'song') + extension;
}

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function saveSongFile(entry) {
  // A generic type, so that browsers keep the name as it is rather than
  // adding .txt to it.
  download(fileName(entry.title, '.otomo'), entry.text, 'application/octet-stream');
}

// A Standard MIDI File, for other programs.
function saveMidiFile(entry) {
  download(fileName(entry.title, '.mid'), writeMidi(entry.json), 'audio/midi');
}

async function removeSong(entry) {
  if (!confirm(`Delete “${entry.title}” from your songs? Save it to a file first to keep a copy.`)) {
    return;
  }
  await deleteSong(entry.id);
  await loadOwnSongs();
  sayOwn(`Deleted “${entry.title}”.`, true);
}

async function addChecked(checked, from) {
  if (checked.error) {
    sayOwn(`${from}: ${checked.error}`);
    return;
  }
  await addOwnSong(checked.text, checked.title);
}

document.getElementById('own-file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) {
    return;
  }
  if (file.size > 1024 * 1024) {
    sayOwn(`${file.name}: It is too large to be a song.`);
    return;
  }
  // A MIDI file asks which of its tracks to bring in, and how.
  if (/\.midi?$/i.test(file.name)) {
    sayOwn('');
    const problem = await openMidiImport(file, async (text, title, report) => {
      await addOwnSong(text, title);
      if (report.length > 0) {
        sayOwn(`${ownMessage.textContent}\n${report.join('\n')}`, true);
      }
    });
    if (problem) {
      sayOwn(problem);
    }
    return;
  }
  await addChecked(checkSongFile(file.name, await file.text()), file.name);
});
document.getElementById('own-paste-button').addEventListener('click', () => {
  document.getElementById('own-paste').hidden = false;
  document.getElementById('own-paste-input').focus();
});
document.getElementById('own-paste-add').addEventListener('click', async () => {
  const input = document.getElementById('own-paste-input');
  const checked = checkSongText(input.value);
  await addChecked(checked, 'The pasted song');
  if (!checked.error) {
    input.value = '';
    document.getElementById('own-paste').hidden = true;
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !game) {
    loadOwnSongs();
  }
});

function showParts() {
  const song = songs[songSelect.value];
  partSelect.replaceChildren(...(song ? song.parts.map((part, index) => new Option(part.name, index)) : []));
}

// The audio context must be created and resumed during a user gesture.
function startAudio() {
  if (navigator.audioSession) {
    navigator.audioSession.type = 'playback';
  }
  audio ??= new AudioEngine();
  audio.resume();
  return audio;
}

// Alone, every other part is autoplayed and the count-in starts now. In a
// group (`together`), the parts nobody has taken are autoplayed, turned
// down for the number of devices, and the count-in starts when the host
// said.
function startGame({ song, partIndex, difficulty, autoplay, countInStart, devices = 1, together = false }) {
  const part = song.parts[partIndex];
  lastSettings = { song, partIndex, difficulty };
  group.songStarting();
  // The notes played: a drums part merges each pair below advanced mode.
  const notes = playedNotes(part, difficulty);
  game = {
    song,
    part,
    notes,
    difficulty,
    judge: createPartJudge(part, difficulty),
    voice: null,
    held: null,
    frame: 0,
    paused: false,
    together,
    confirming: false,
  };
  otherVoices.clear();
  playSong.textContent = song.title;
  playPart.textContent = part.name;
  screens.play.dataset.difficulty = difficulty;
  screens.play.dataset.buttons = part.buttons;
  // The modifier row is shown in advanced mode. In a drums part it holds the
  // sound buttons 9 and 0, shown in intermediate mode too.
  const rowShown = part.buttons === 'drums' ? difficulty !== 'beginner' : difficulty === 'advanced';
  screens.play.toggleAttribute('data-modifiers', rowShown);
  for (const button of modifierButtons) {
    button.disabled = !rowShown;
  }
  labelModifiers(part);
  show('play');
  roll.setPart(song, { ...part, notes }, difficulty);
  enableInput();
  // Alone, the count-in starts a fixed pause after the animation ends.
  const reveal = revealLength({ difficulty, modifierRow: rowShown, reducedMotion: reducedMotion.matches });
  const start = countInStart ?? audio.context.currentTime + reveal + INTRO_PAUSE;
  audio.startSong(song, autoplay ?? song.parts.filter((other) => other !== part), start, autoplayShare(devices), part);
  // The output is back by the count-in, also after a song that faded out
  // just before, as when a group's next song starts at once.
  audio.fadeInBy(start);
  startIntro();
  game.frame = requestAnimationFrame(frame);
}

// Starts the explanations: setting data-intro reveals the keys and
// modifiers (see css/style.css). Removing it and reading the layout first
// lets the animation run again on Play again.
function startIntro() {
  const play = screens.play;
  delete play.dataset.intro;
  void play.offsetWidth;
  play.dataset.intro = '';
  game.intro = true;
  showIntro(audio.songTime());
}

// Shows the explanations at full strength, then fades them from when the
// roll begins to scroll.
function showIntro(time) {
  const strength = introStrength(time, {
    fadeStart: roll.scrollStartTime(),
    tempoMap: game.song.tempoMap,
    fade: INTRO_FADE,
  });
  if (strength === 0) {
    endIntro();
    return;
  }
  screens.play.style.setProperty('--intro', strength);
}

function endIntro() {
  if (!game?.intro) {
    return;
  }
  game.intro = false;
  screens.play.style.removeProperty('--intro');
}

function frame() {
  const time = audio.songTime();
  if (game.intro) {
    showIntro(time);
  }
  game.judge.update(time);
  roll.draw(time, game.judge.states);
  if (time >= game.song.length + END_DELAY) {
    finishGame(time);
    return;
  }
  game.frame = requestAnimationFrame(frame);
}

function stopGame() {
  cancelAnimationFrame(game.frame);
  endIntro();
  input.disable();
  game.voice?.release();
  // A short fade, since cutting the sounding notes at once clicks. A song
  // paused alone is already silent.
  audio.fadeOutSong();
  game = null;
}

const QUIT_TEXT = {
  alone: { question: 'Quit this song?', confirm: 'Quit' },
  guest: { question: 'Leave this song? The others play on.', confirm: 'Leave the song' },
  host: { question: 'End this song for everyone?', confirm: 'End the song' },
};

function askToQuit(kind) {
  document.getElementById('quit-dialog-title').textContent = QUIT_TEXT[kind].question;
  document.getElementById('confirm-quit-button').textContent = QUIT_TEXT[kind].confirm;
  quitDialog.showModal();
}

// Quit pauses the song and asks for confirmation. Disabling input first
// releases any held note while the song time is still running, so its
// duration stops counting at the pause.
//
// With several devices nothing pauses: the question is asked with the
// music playing, and the song carries on behind it.
function pauseGame() {
  if (!game || game.paused || game.confirming) {
    return;
  }
  if (game.together) {
    game.confirming = true;
    input.disable();
    askToQuit(group.role === 'host' ? 'host' : 'guest');
    return;
  }
  game.paused = true;
  input.disable();
  cancelAnimationFrame(game.frame);
  audio.pause();
  askToQuit('alone');
}

// Carries on from exactly where the song paused, with no count-in.
// Called from the user gesture, which resuming audio needs.
async function resumeGame() {
  quitDialog.close();
  if (game?.confirming) {
    game.confirming = false;
    enableInput();
    return;
  }
  if (!game?.paused) {
    return;
  }
  game.paused = false;
  const resumed = game;
  await audio.resume();
  if (game !== resumed || game.paused) {
    return;
  }
  enableInput();
  game.frame = requestAnimationFrame(frame);
}

function startGroupSong({ file, partIndex, difficulty, takenParts, devices, countInStart }) {
  const song = group.songFor(file)?.song;
  if (!song) {
    return;
  }
  if (game) {
    stopGame();
  }
  startGame({
    song,
    partIndex,
    difficulty,
    autoplay: song.parts.filter((_, index) => !takenParts.includes(index)),
    countInStart,
    devices,
    together: true,
  });
}

// A guest's Quit takes only that player out of the song. The host's ends
// it for everyone.
function quitGame() {
  quitDialog.close();
  if (game) {
    const together = game.together;
    stopGame();
    if (together) {
      group.quitSong();
    } else {
      group.songEnded();
    }
  }
  show(group.active ? group.homeScreen : 'setup');
}

// Another player's note, sent from their device, while this device plays
// the song with them. Each player is monophonic, so a new note replaces
// their sounding one.
// A chord sounds all its notes, and a drum hit rings out on its own.
function playOtherNote(number, message) {
  const note = readNote(message);
  if (!game?.together || !note) {
    return;
  }
  // Their part's mix: its stereo position and reverb.
  const part = game.song.parts[group.partOf(number)] ?? null;
  if (note.action === 'on') {
    otherVoices.get(number)?.release();
    otherVoices.set(number, audio.otherNoteOn(note.sound, note.midis, note.loudness, part));
  } else if (note.action === 'pitch') {
    otherVoices.get(number)?.setNotes(note.midis);
  } else if (note.action === 'off') {
    otherVoices.get(number)?.release();
    otherVoices.delete(number);
  } else if (note.action === 'hit') {
    audio.otherDrumOn(note.drum, number, note.loudness, part);
  }
}

// The host ended the song for everyone.
function stopGroupSong() {
  if (!game?.together) {
    return;
  }
  quitDialog.close();
  stopGame();
  group.songEnded();
  show(group.homeScreen);
}

function finishGame(time) {
  const { song, part, together } = game;
  quitDialog.close();
  input.disable();
  const { score } = game.judge.finish(time);
  stopGame();
  resultTitle.textContent = `${song.title} · ${part.name}`;
  scoreText.textContent = String(Math.round(score));
  // With several devices, Continue goes back to the lobby for the next
  // player's turn.
  const inGroup = group.active;
  document.getElementById('again-button').hidden = inGroup;
  document.getElementById('change-button').hidden = inGroup;
  document.getElementById('continue-button').hidden = !inGroup;
  // The group score follows once every score has reached the host. A
  // device that has lost its connection shows only its own.
  const groupLine = document.getElementById('group-score');
  groupLine.hidden = !(together && group.connected);
  groupLine.textContent = 'Waiting for the other players’ scores…';
  if (together) {
    group.songFinished(score);
  } else {
    group.songEnded();
  }
  show('result');
}

function showGroupScore({ average, count }) {
  const groupLine = document.getElementById('group-score');
  groupLine.replaceChildren(
    'Group ',
    Object.assign(document.createElement('strong'), { textContent: String(Math.round(average)) }),
    ` / 100 · ${count} ${count === 1 ? 'player' : 'players'}`,
  );
}

function handlePress({ button, sharp, octave, time }) {
  if (!game) {
    return;
  }
  const songTime = audio.songTime(time);
  const pressed = { button, sharp, octave };
  const { note, correct } = game.judge.press(songTime, pressed);
  const { part, difficulty } = game;
  if (part.buttons === 'drums') {
    // A drum sound rings out on its own, and is not held.
    for (const { button: sound, loudness } of drumPressSounds(game.notes, difficulty, pressed, note, songTime)) {
      audio.drumOn(sound, loudness);
      if (game.together) {
        group.sendNote({ action: 'hit', drum: sound, loudness });
      }
    }
  } else {
    game.voice?.release();
    game.held = { button, note, time: songTime };
    // The loudness is set at the press: modifiers changed just after it
    // change the pitch, not the loudness.
    const loudness = pressLoudness(game.notes, note, correct, songTime);
    let midis;
    if (part.buttons === 'chords') {
      midis = pressChord(part, difficulty, pressed, note, songTime);
      game.voice = audio.chordOn(part.sound, midis, loudness);
    } else {
      midis = [pressPitch(part, difficulty, pressed, note, songTime)];
      game.voice = audio.noteOn(part.sound, midis[0], loudness);
    }
    if (game.together) {
      group.sendNote({ action: 'on', midis, sound: part.sound, loudness });
    }
  }
  if (correct) {
    roll.addHit(note);
  }
}

// Modifiers changed just after a note press still count for it, in its
// sound and its score. Later changes do not affect the sounding note.
function handleModifiers({ sharp, octave, time }) {
  const songTime = audio.songTime(time);
  if (!game?.held || songTime - game.held.time > LATE_MODIFIER_WINDOW) {
    return;
  }
  const pressed = { button: game.held.button, sharp, octave };
  const { note, correct, changed, previous } = game.judge.amend(songTime, pressed);
  if (changed) {
    roll.removeHit(previous);
    if (correct) {
      roll.addHit(note);
    }
  }
  if (note) {
    game.held.note = note;
  }
  let midis;
  if (game.part.buttons === 'chords') {
    midis = pressChord(game.part, game.difficulty, pressed, game.held.note, game.held.time);
    game.voice.setChord(midis);
  } else {
    midis = [pressPitch(game.part, game.difficulty, pressed, game.held.note, game.held.time)];
    game.voice.setPitch(midis[0]);
  }
  if (game.together) {
    group.sendNote({ action: 'pitch', midis });
  }
}

function handleRelease({ time }) {
  if (!game) {
    return;
  }
  game.judge.release(audio.songTime(time));
  game.voice?.release();
  game.voice = null;
  game.held = null;
  if (game.together) {
    group.sendNote({ action: 'off' });
  }
}

// In a drums part the modifier buttons are the sound buttons 9 and 0.
const PAD_BUTTONS = { sharp: 9, octave: 0 };

function enableInput() {
  const drums = game.part.buttons === 'drums';
  input.enable({ modifiers: game.difficulty === 'advanced', drums, pads: drums && game.difficulty !== 'beginner' });
}

// The modifiers show "♯" and "↑" for a scale part. For a chord part they
// only pick a group, so they show their keys on the number row, "9" and
// "0". For a drums part they are the sound buttons 9 and 0.
function labelModifiers(part) {
  for (const element of modifierButtons) {
    const modifier = element.dataset.modifier;
    if (part.buttons === 'drums') {
      element.textContent = String(PAD_BUTTONS[modifier]);
      element.setAttribute('aria-label', DRUM_KIT[PAD_BUTTONS[modifier]].name);
    } else if (part.buttons === 'chords') {
      element.textContent = modifier === 'sharp' ? '9' : '0';
      element.setAttribute('aria-label', modifier === 'sharp' ? '9' : '0');
    } else {
      element.textContent = modifier === 'sharp' ? '♯' : '↑';
      element.setAttribute('aria-label', modifier === 'sharp' ? 'Semitone up' : 'Octave up');
    }
  }
}

function showLit({ buttons, sharp, octave }) {
  for (const element of noteButtons) {
    element.classList.toggle('down', buttons.has(Number(element.dataset.button)));
  }
  const drums = game?.part.buttons === 'drums';
  for (const element of modifierButtons) {
    const modifier = element.dataset.modifier;
    element.classList.toggle('down', drums ? buttons.has(PAD_BUTTONS[modifier]) : modifier === 'sharp' ? sharp : octave);
  }
  roll.setModifiers({ sharp, octave });
  bothLabel.classList.toggle('sharp-down', sharp);
  bothLabel.classList.toggle('octave-down', octave);
}

songSelect.addEventListener('change', showParts);

setupForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const song = songs[songSelect.value];
  if (!song) {
    return;
  }
  startAudio();
  const difficulty = new FormData(setupForm).get('difficulty');
  startGame({ song, partIndex: Number(partSelect.value), difficulty });
});

// iOS Safari shows its magnifier on a double tap and hold, which the CSS on
// the play screen does not stop. Cancelling touchstart does. Quit is left
// out, since cancelling also stops the click it listens for.
screens.play.addEventListener('touchstart', (event) => {
  if (!event.target.closest('#quit-button')) {
    event.preventDefault();
  }
}, { passive: false });

document.getElementById('quit-button').addEventListener('click', pauseGame);
document.getElementById('keep-playing-button').addEventListener('click', resumeGame);
document.getElementById('confirm-quit-button').addEventListener('click', quitGame);
// Escape keeps playing, like the button that has focus.
quitDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  resumeGame();
});

document.getElementById('again-button').addEventListener('click', () => {
  audio.resume();
  startGame(lastSettings);
});

document.getElementById('change-button').addEventListener('click', () => show('setup'));
document.getElementById('continue-button').addEventListener('click', () => show(group.homeScreen));

loadSongs().then(loadOwnSongs);
group.openJoinLink();
