// Wires the screens together: setup, and play with its score at the end,
// and a guest's screen when playing together.

import { AudioEngine, COUNT_IN } from './audio.js';
import { Group } from './group.js';
import { Input } from './input.js';
import { INTRO_FADE, INTRO_PAUSE, LONGEST_REVEAL, REVEAL, introStrength, revealLength } from './intro.js';
import { drumPressSounds, kitNamed } from './drums.js';
import { SINK, sinkLength } from './ending.js';
import { LATE_MODIFIER_WINDOW, createPartJudge, playedNotes, pressChord, pressLoudness, pressPitch } from './judge.js';
import { autoplayShare } from './mix.js';
import { checkSongFile } from './own-songs.js';
import { showPartKind, showPartText } from './part-text.js';
import { partLabels } from './part-labels.js';
import { instrumentLabel, songInstruments } from './instruments.js';
import { readNote } from './remote.js';
import { Roll } from './roll.js';
import { resolveSong, soundMessages } from './song.js';
import { showVersion } from './version.js';

// Once the roll has come to rest at the score, the score counts up over
// this many seconds.
const COUNT_UP = 0.8;

const screens = {
  setup: document.getElementById('setup'),
  guest: document.getElementById('guest'),
  play: document.getElementById('play'),
};
const setupForm = document.getElementById('setup-form');
const songSelect = document.getElementById('song-select');
const partChoices = document.getElementById('part-choices');
const difficultyChoices = document.getElementById('difficulty-choices');
const setupMessage = document.getElementById('setup-message');
const soundStatus = document.getElementById('sound-status');
const setupChoices = document.getElementById('setup-choices');
const startButton = document.getElementById('start-button');
const playSong = document.getElementById('play-song');
const playPart = document.getElementById('play-part');
const noteButtons = [...document.querySelectorAll('[data-button]')];
const modifierArea = document.querySelector('.modifiers');
const modifierButtons = [...modifierArea.querySelectorAll('[data-modifier]')];
const bothLabel = modifierArea.querySelector('.both');
const scoreArea = document.getElementById('score-area');
const scoreText = document.getElementById('score');
const scoreTitle = document.getElementById('score-title');
const quitDialog = document.getElementById('quit-dialog');

// The order in which the keys rise in at the start of a song.
noteButtons.forEach((element, index) => element.style.setProperty('--i', index));

// The animation at the start of a song (see js/intro.js). Its times go to
// the CSS, so the two always agree.
for (const [name, seconds] of Object.entries(REVEAL)) {
  const property = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  screens.play.style.setProperty(`--reveal-${property}`, `${seconds}s`);
}
// The keys sinking at the end of a song (see js/ending.js).
for (const [name, seconds] of Object.entries(SINK)) {
  screens.play.style.setProperty(`--sink-${name}`, `${seconds}s`);
}
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
scoreArea.style.setProperty('--count-up', `${COUNT_UP}s`);

const roll = new Roll(document.getElementById('roll'), document.getElementById('play-title'), scoreArea);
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
// Songs the player played from files, held in memory until the page is
// reloaded, each { text, title, song }.
let fileEntries = [];
// Every song that can be chosen alone: Otomo's, then those from files.
// Each option's value is its index here.
let songs = [];
let audio = null;
let game = null;
let lastSettings = null;
const group = new Group({
  show,
  songs: () => songEntries,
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
  loadSounds: loadSongSounds,
});
// With several devices, the other players' sounding notes, by player.
const otherVoices = new Map();

function show(name) {
  for (const [key, element] of Object.entries(screens)) {
    element.hidden = key !== name;
  }
  shown = name;
  syncHistory();
}

// The browser's back button does what the screen's own way back does: on
// the play screen Quit, or once the song is over Change song or Continue,
// in the host's lobby End the group, and on a guest's screen Leave. While
// one of them asks, back is the safe choice. Each screen away from the top
// screen has a history entry for back to take, numbered by its depth:
// the lobby or the guest's screen is 1, and a song and its score one
// more. Entries are added and removed to match the screen shown.
let shown = 'setup';
// The depth of the history entry the page is on, and whether the page is
// itself moving back through the history.
let depth = 0;
let movingBack = false;

function wantedDepth() {
  return (group.active ? 1 : 0) + (shown === 'play' ? 1 : 0);
}

function syncHistory() {
  // The rest is done when the move arrives.
  if (movingBack) {
    return;
  }
  const wanted = wantedDepth();
  while (depth < wanted) {
    depth += 1;
    history.pushState({ otomo: depth }, '');
  }
  if (depth > wanted) {
    movingBack = true;
    history.go(wanted - depth);
  }
}

function goBack() {
  if (quitDialog.open) {
    resumeGame();
  } else if (group.asking) {
    group.stay();
  } else if (shown === 'play' && game) {
    pauseGame();
  } else if (shown === 'play') {
    leaveScore();
  } else {
    group.back();
  }
}

// Browsers do not let a page catch a second back without a tap between,
// so that a page cannot trap its visitor. Leaving the page then, as by
// closing or reloading it, asks first with the browser's own warning
// whenever something would be lost: a song being played, or a group with
// others in it. Some browsers, such as Safari on iPhone, do not show it.
window.addEventListener('beforeunload', (event) => {
  if (game || group.hasOthers) {
    event.preventDefault();
  }
});

// A host's link opened in a page already showing the game changes only
// the fragment, which adds a history entry without reloading. It is
// followed, unless a song is being played, and its entry takes the depth
// the page is at, so that it is not taken for back.
function followJoinLink() {
  if (!location.hash.startsWith('#join=')) {
    return false;
  }
  if (game) {
    history.replaceState({ otomo: depth }, '', location.pathname + location.search);
  } else {
    group.openJoinLink({ otomo: depth });
  }
  return true;
}

window.addEventListener('hashchange', followJoinLink);

window.addEventListener('popstate', (event) => {
  if (followJoinLink()) {
    return;
  }
  const reached = Number(event.state?.otomo) || 0;
  const back = reached < depth && !movingBack;
  depth = reached;
  movingBack = false;
  // Forward is not followed: syncHistory steps back off the entry.
  if (back) {
    goBack();
  }
  syncHistory();
});

// Fetches JSON, with any error naming the URL.
async function fetchJson(url) {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`);
    }
    return await response.json();
  } catch (error) {
    throw new Error(`${url}: ${error.message}`);
  }
}

async function loadSongs() {
  let files;
  try {
    files = await fetchJson('songs/index.json');
  } catch (error) {
    setupMessage.textContent = `The songs could not be loaded (${error.message}).`;
    return;
  }
  // Each error names the song's file once: fetching names its URL, and a
  // mistake in the song is given it.
  const loaded = await Promise.all(files.map(async (file) => {
    const url = `songs/${file}`;
    let data;
    try {
      data = await fetchJson(url);
    } catch (error) {
      return { file, error: error.message };
    }
    try {
      return { file, song: resolveSong(data) };
    } catch (error) {
      return { file, error: `${url}: ${error.message}` };
    }
  }));
  songEntries = loaded.filter((entry) => entry.song);
  // Under the song choice, the songs that could not be loaded. What the
  // chosen song says about its instruments is in the line below it.
  setupMessage.textContent = loaded
    .filter((entry) => entry.error)
    .map((entry) => entry.error)
    .join('\n');
  listSongChoices();
}

// The song list: Otomo's songs, then those from files, marked so. The
// song chosen stays chosen when the list changes.
function listSongChoices(select = null) {
  const chosen = select ?? songs[songSelect.value];
  songs = [...songEntries.map((entry) => entry.song), ...fileEntries.map((entry) => entry.song)];
  songSelect.replaceChildren(
    ...songEntries.map((entry, index) => new Option(entry.song.title, index)),
    ...fileEntries.map((entry, index) => new Option(`${entry.title} (from a file)`, songEntries.length + index)),
  );
  const index = songs.indexOf(chosen);
  if (index >= 0) {
    songSelect.value = String(index);
  }
  showParts();
}

// ---- Songs from files

const ownMessage = document.getElementById('own-message');

// The line under the song choice, about the chosen song or a song file:
// a problem in red, or, with `done`, what worked, in the quiet style of a
// hint.
function sayOwn(message, done = false) {
  ownMessage.textContent = message;
  ownMessage.classList.toggle('done', done);
}

// A song file, an `.otomo` file or song JSON, is checked, added to the
// song list until the page is reloaded, and chosen. The same song again
// is chosen rather than added twice.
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
  if (/\.midi?$/i.test(file.name)) {
    sayOwn(`${file.name}: A MIDI file is opened in "Song writer", where its parts are chosen and it becomes a song to save.`);
    return;
  }
  const checked = checkSongFile(file.name, await file.text());
  if (checked.error) {
    sayOwn(`${file.name}: ${checked.error}`);
    return;
  }
  let entry = fileEntries.find((each) => each.text === checked.text);
  if (!entry) {
    entry = { text: checked.text, title: checked.title, song: resolveSong(checked.song) };
    fileEntries.push(entry);
  }
  listSongChoices(entry.song);
  const messages = soundMessages(entry.song);
  if (messages.length > 0) {
    sayOwn(`“${entry.title}” is ready to play, but: ${messages.join(' ')}`);
  } else {
    sayOwn(`“${entry.title}” is ready to play.`, true);
  }
});

// The choices on the setup screen. Everything is chosen from the start,
// the first part and Intermediate, so that Start alone starts a song. The
// part goes back to the first when another song is chosen.
let shownSong = null;
let chosenPart = 0;
let chosenDifficulty = 'intermediate';

// The parts of the chosen song, as buttons, whose instruments start
// loading at once.
function showParts() {
  const song = songs[songSelect.value];
  if (song !== shownSong) {
    shownSong = song;
    chosenPart = 0;
    // A part naming an instrument the game does not have plays its
    // kind's default, and the chosen song says so.
    sayOwn(song ? soundMessages(song).join(' ') : '');
  }
  partChoices.replaceChildren(...(song ? song.parts.map((part, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.part = index;
    button.textContent = part.label;
    return button;
  }) : []));
  if (song && !group.role) {
    loadSongSounds(song);
  }
  showSoundStatus();
  showChoices();
}

// Marks the chosen part and difficulty, and shows the wording for the
// chosen part's kind and level.
function showChoices() {
  for (const button of partChoices.querySelectorAll('[data-part]')) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.part) === chosenPart));
  }
  for (const button of difficultyChoices.querySelectorAll('[data-difficulty]')) {
    button.setAttribute('aria-pressed', String(button.dataset.difficulty === chosenDifficulty));
  }
  for (const element of setupForm.querySelectorAll('[data-level]')) {
    element.hidden = element.dataset.level !== chosenDifficulty;
  }
  const song = songs[songSelect.value];
  const kind = song?.parts[chosenPart]?.buttons ?? 'scale';
  showPartKind(setupForm, song ? partLabels(song.parts)[chosenPart]?.kind ?? null : null);
  showPartText(setupForm, kind);
}

// The audio engine. It can be made before a tap, to load and decode
// instruments, but is resumed only during one.
function engine() {
  if (navigator.audioSession) {
    navigator.audioSession.type = 'playback';
  }
  audio ??= new AudioEngine();
  return audio;
}

// The audio context must be resumed during a user gesture.
function startAudio() {
  engine().resume();
  return audio;
}

// ---- Loading a song's instruments

// Each instrument's folder.
const SOUNDS = 'sounds/';

// How long Start waits for a song's instruments, in seconds. Any not
// loaded by then plays the fallback until it is.
const LOAD_WAIT = 10;

// The song whose instruments are loaded or loading: { song, promise,
// loaded, total, failed }. Loading another song's lets go of instruments
// it does not use, to free their memory.
let songSounds = null;

function loadSongSounds(song) {
  if (songSounds?.song === song) {
    return songSounds.promise;
  }
  const audioEngine = engine();
  const names = songInstruments(song);
  // The count-in's sound is loaded with the first song, and kept.
  audioEngine.loadCountIn(`${SOUNDS}${COUNT_IN}/`);
  for (const name of audioEngine.instruments.keys()) {
    if (!names.includes(name) && name !== COUNT_IN) {
      audioEngine.unloadInstrument(name);
    }
  }
  const entry = { song, loaded: 0, total: names.length, failed: [], done: false };
  songSounds = entry;
  showSoundStatus();
  entry.promise = Promise.all(names.map(async (name) => {
    try {
      if (!audioEngine.isInstrumentLoaded(name)) {
        await audioEngine.loadInstrument(name, `${SOUNDS}${name}/`);
      }
    } catch {
      entry.failed.push(name);
    }
    entry.loaded += 1;
    showSoundStatus();
  })).then(() => {
    entry.done = true;
    showSoundStatus();
  });
  return entry.promise;
}

// Whether the song's instruments are loaded, or have failed.
function soundsReady(song) {
  return songSounds?.song === song && songSounds.done;
}

// The line under Start: the chosen song's instruments loading, or any
// that could not be loaded, which play a simple sound instead.
function showSoundStatus() {
  const entry = songSounds;
  if (!entry || entry.song !== songs[songSelect.value]) {
    soundStatus.textContent = '';
  } else if (!entry.done) {
    soundStatus.textContent = `Loading the song's sounds: ${entry.loaded} of ${entry.total}…`;
  } else if (entry.failed.length > 0) {
    soundStatus.textContent = soundFailure(entry.failed);
  } else {
    soundStatus.textContent = '';
  }
}

// The instruments that could not be loaded, by name: "The piano, the
// strings and the drum kit could not be loaded, so they play a simple
// sound instead."
function soundFailure(names) {
  const named = names.map((name) => `the ${instrumentLabel(name).toLowerCase()}`);
  const list = named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : named[0];
  return `${list[0].toUpperCase()}${list.slice(1)} could not be loaded, so ${named.length > 1 ? 'they play' : 'it plays'} a simple sound instead.`;
}

// Waits for the song's instruments, at most LOAD_WAIT seconds.
function waitForSounds(song) {
  return Promise.race([
    loadSongSounds(song),
    new Promise((resolve) => setTimeout(resolve, LOAD_WAIT * 1000)),
  ]);
}

// Alone, every other part is autoplayed and the count-in starts now. In a
// group (`together`), the parts nobody has taken are autoplayed, turned
// down for the number of devices, and the count-in starts when the host
// said.
// `along` when the player plays along with a part another player owns.
function startGame({ song, partIndex, difficulty, autoplay, countInStart, devices = 1, together = false, along = false }) {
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
    along,
    confirming: false,
    // The song score, once the last bar has ended, and whether the keys
    // have started to sink since, and have sunk away.
    score: null,
    sinking: false,
    keysGone: false,
  };
  otherVoices.clear();
  playSong.textContent = song.title;
  playPart.textContent = part.label;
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
  // The score of the song before goes, with the end of its play screen.
  cancelAnimationFrame(countUp);
  scoreArea.hidden = true;
  delete screens.play.dataset.ending;
  delete screens.play.dataset.sinking;
  delete screens.play.dataset.ended;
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
  if (game.score === null) {
    game.judge.update(time);
    if (time >= game.song.length) {
      endSong(time);
    }
  }
  roll.draw(time, game.judge.states);
  if (game.score !== null) {
    const sinceEnd = time - game.song.length;
    if (!game.sinking && sinceEnd >= SINK.delay) {
      sinkKeys();
    }
    if (game.sinking && !game.keysGone && sinceEnd >= SINK.delay + game.sinkLength) {
      // Taps go through to the score area.
      game.keysGone = true;
      screens.play.dataset.ended = '';
    }
    if (game.keysGone && roll.endScrollDone(time)) {
      showScore();
      return;
    }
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
  if (!game || game.paused || game.confirming || game.score !== null) {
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

// Leaving the page during a song with several devices: the song carries
// on for the others, but this device's sound must stop, as iOS loses the
// sound of audio left running in a hidden page. It fades out and is
// suspended, and other players' notes are not played meanwhile, as they
// would all sound at once when it runs again. Coming back finds Quit's
// question, whose Keep playing rejoins the song where the group is.
function leaveTogether() {
  if (!game.confirming) {
    pauseGame();
  }
  if (game.away) {
    return;
  }
  game.away = true;
  for (const voice of otherVoices.values()) {
    voice.release();
  }
  otherVoices.clear();
  audio.pause();
}

// Carries on from exactly where the song paused, with no count-in. With
// several devices, after leaving the page, it rejoins the song where the
// group is, and the buttons wait until it has. Called from the user
// gesture, which resuming audio needs.
async function resumeGame() {
  quitDialog.close();
  if (game?.confirming) {
    const resumed = game;
    if (game.away) {
      const rejoined = group.rejoin();
      game.away = false;
      await audio.resume();
      await rejoined;
    }
    if (game !== resumed || !game.confirming || game.score !== null) {
      return;
    }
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

function startGroupSong({ file, partIndex, difficulty, takenParts, devices, countInStart, along }) {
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
    along,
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
  if (!game?.together || game.away || !note) {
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

// The last bar has ended: the song is scored, and the score goes to the
// group at once. Quit goes, and the roll scrolls on to the score area,
// while shortly after the keys sink away (see js/ending.js). They still
// sound until then, but are not scored.
function endSong(time) {
  const { song, part, together, along, difficulty } = game;
  // A group's Quit question has nothing left to end.
  if (game.confirming) {
    quitDialog.close();
    game.confirming = false;
    enableInput();
  }
  // The keys are as the intro left them, and sink from there.
  endIntro();
  delete screens.play.dataset.intro;
  const { score } = game.judge.finish(time);
  game.score = score;
  game.sinkLength = sinkLength({ difficulty, reducedMotion: reducedMotion.matches });
  scoreTitle.textContent = `${song.title} · ${part.label}`;
  // An extra player's score is theirs alone, left out of the group score.
  const alongLine = document.getElementById('along-note');
  alongLine.hidden = !along;
  alongLine.textContent = along ? `You played along with ${part.label}` : '';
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
  screens.play.dataset.ending = '';
}

// The keys start to sink, and no longer sound, so that none lights up as
// it goes.
function sinkKeys() {
  game.sinking = true;
  input.disable();
  screens.play.dataset.sinking = '';
}

// The roll has come to rest at the score area, which shows the score. The
// song's sound is left to ring out.
function showScore() {
  const score = Math.round(game.score);
  game.voice?.release();
  for (const voice of otherVoices.values()) {
    voice.release();
  }
  otherVoices.clear();
  audio.endSong();
  game = null;
  scoreArea.hidden = false;
  countUpScore(score);
}

// Change song, Continue or back, once the song is over.
function leaveScore() {
  show(group.active ? group.homeScreen : 'setup');
}

// The score counts up from 0, fast at first and slowing as it lands, with
// a small bounce (see css/style.css). Setting data-reveal runs the bounce,
// and removing it first, reading the layout between, runs it again after
// Play again. A tap or key press shows the score at once.
let countUp = 0;
let finalScore = 0;

function countUpScore(score) {
  cancelAnimationFrame(countUp);
  finalScore = score;
  delete scoreArea.dataset.reveal;
  scoreText.textContent = String(score);
  if (reducedMotion.matches || score === 0) {
    return;
  }
  void scoreArea.offsetWidth;
  scoreArea.dataset.reveal = '';
  scoreText.textContent = '0';
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / (COUNT_UP * 1000));
    scoreText.textContent = String(Math.round(score * (1 - (1 - t) ** 3)));
    countUp = t < 1 ? requestAnimationFrame(step) : 0;
  };
  countUp = requestAnimationFrame(step);
}

function showFinalScore() {
  if (!('reveal' in scoreArea.dataset)) {
    return;
  }
  cancelAnimationFrame(countUp);
  countUp = 0;
  scoreText.textContent = String(finalScore);
  delete scoreArea.dataset.reveal;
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
      audio.drumOn(sound, loudness, part.sound);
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
  const beginner = game.difficulty === 'beginner';
  // A finger slides between the kit's buttons that slide, as its toms.
  const slides = drums && !beginner ? kitNamed(game.part.sound).slides : [];
  input.enable({ modifiers: game.difficulty === 'advanced', drums, pads: drums && !beginner, slides });
}

// The modifiers show "♯" and "↑" for a scale part. For a chord part they
// only pick a group, so they show their keys on the number row, "9" and
// "0". For a drums part they are the sound buttons 9 and 0.
function labelModifiers(part) {
  for (const element of modifierButtons) {
    const modifier = element.dataset.modifier;
    if (part.buttons === 'drums') {
      element.textContent = String(PAD_BUTTONS[modifier]);
      element.setAttribute('aria-label', kitNamed(part.sound).buttons[PAD_BUTTONS[modifier]].name);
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
partChoices.addEventListener('click', (event) => {
  const button = event.target.closest('[data-part]');
  if (button) {
    chosenPart = Number(button.dataset.part);
    showChoices();
  }
});
difficultyChoices.addEventListener('click', (event) => {
  const button = event.target.closest('[data-difficulty]');
  if (button) {
    chosenDifficulty = button.dataset.difficulty;
    showChoices();
  }
});

// Start resumes the audio during the tap, then waits for the song's
// instruments before the count-in. While it waits it reads Loading…, and
// it and the choices above it are disabled, so what was chosen is what
// plays. With the instruments loaded it starts at once.
setupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const song = songs[songSelect.value];
  if (!song || startButton.disabled) {
    return;
  }
  startAudio();
  const difficulty = chosenDifficulty;
  const partIndex = chosenPart;
  if (!soundsReady(song)) {
    setupChoices.disabled = true;
    startButton.disabled = true;
    startButton.textContent = 'Loading…';
    await waitForSounds(song);
    setupChoices.disabled = false;
    startButton.disabled = false;
    startButton.textContent = 'Start';
  }
  startGame({ song, partIndex, difficulty });
});

// iOS Safari shows its magnifier on a double tap and hold, which the CSS on
// the play screen does not stop. Cancelling touchstart does. Quit is left
// out, since cancelling also stops the click it listens for, and so is the
// score area, for its buttons.
screens.play.addEventListener('touchstart', (event) => {
  if (!event.target.closest('#quit-button, #score-area')) {
    event.preventDefault();
  }
}, { passive: false });

document.getElementById('quit-button').addEventListener('click', pauseGame);
// Leaving the page, as for another tab, pauses a song played alone as Quit
// does, and coming back finds the question. Otherwise the song would play on
// unseen, or in bursts where the browser slows the page. Keep playing is
// also the tap iOS needs before the audio runs again. With several devices
// the song carries on for the others, and this device rejoins it (see
// leaveTogether). Otherwise the audio is suspended, which iOS needs for it
// to sound again (see suspend in audio.js), and the next Start or tap in
// the lobby resumes it.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden' || !audio) {
    return;
  }
  if (game && game.score === null) {
    if (game.together) {
      leaveTogether();
    } else {
      pauseGame();
    }
    return;
  }
  audio.suspend();
});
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

document.getElementById('change-button').addEventListener('click', leaveScore);
scoreArea.addEventListener('pointerdown', showFinalScore);
document.addEventListener('keydown', () => {
  if (!scoreArea.hidden) {
    showFinalScore();
  }
});
document.getElementById('continue-button').addEventListener('click', leaveScore);

// A reload away from the top screen comes back to it, on an entry that
// back would then only step off.
showVersion(document);
depth = Number(history.state?.otomo) || 0;
syncHistory();
loadSongs();
group.openJoinLink();
