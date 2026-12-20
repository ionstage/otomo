// Playing together: hosting a group, joining one, and the lobby between
// songs. The host's side is on the setup screen, and a guest has a screen
// of its own. See section 9 of docs/design.md and steps 3 and 4 of
// docs/multi-device-plan.md.
//
// The host keeps the lobby (lobby.js) and sends it to every guest whenever
// it changes. Guests send their taps to the host.
//
// From the host: welcome (the guest's number), lobby, pong, start, stop
// (the host quit the song), note (another player's note, with whose it is),
// group-score, file-song (the song the chooser chose from a file),
// file-failed (why a guest's file was not chosen) and end. From a guest:
// song, choose (a part, null to let it go, or a difficulty), ready, ping, synced, unsynced (its clock must be set again), note,
// score (its song score), quit-song (it left the song), choose-file (the
// song of a file it chose, as text) and leave. The host passes each
// guest's notes on to the other guests.
//
// The player whose turn it is chooses one of Otomo's songs, or a song from
// a file at that moment: the host checks it, sends it to every player,
// also to those who join before the song, and chooses it. It is forgotten
// when the turn passes on, so no player can choose another's song.

import { clockSample, estimateOffset, GroupClock, recentSamples, toLocalTime } from './clock.js';
import { checkSongFile, checkSongText, sharedText } from './own-songs.js';
import {
  addLobbyPlayer,
  allReady,
  alongPart,
  assignExtras,
  choose,
  chooseSong,
  createLobby,
  difficultyOf,
  finishSong,
  hasChosen,
  isExtra,
  isReady,
  owners,
  partHolder,
  playing,
  removeLobbyPlayer,
  setReady,
  soundsLoaded,
  startSong,
  takenParts,
  waitingForSounds,
} from './lobby.js';
import { Peer } from './peer.js';
import { drawCode, scanCode } from './qr.js';
import { showPartKind, showPartText } from './part-text.js';
import { partLabels } from './part-labels.js';
import { readNote } from './remote.js';
import { addPlayer, createRoster, playerName, removePlayer } from './roster.js';
import { addScore, createTally, groupScore, leaveTally, tallyComplete } from './scores.js';
import { findPackedText } from './signal.js';
import { resolveSong, soundMessages } from './song.js';

// How long the host waits, after reading a player's code, for the
// connection to open.
const OPEN_TIMEOUT = 20000;

// Guests ping the host this often, in milliseconds, once their audio runs,
// and keep pinging during the song.
const PING_INTERVAL = 100;
// The offset is estimated from the pings of this many seconds.
const CLOCK_WINDOW = 20;
// A guest is ready to start once it has this many pings.
const CLOCK_SAMPLES = 8;
// A ping whose offset differs from the estimate by more than this, in
// seconds, beyond half its round trip, means a clock has jumped.
const CLOCK_JUMP = 0.05;
// The host sends the count-in's start this far ahead, in seconds, so that
// it reaches every guest in time.
const START_LEAD = 1;
// During a song, a guest retimes it to the latest offset this often, in
// milliseconds.
const RETIME_INTERVAL = 1000;
// The host's audio clock settles for this long after it runs again, in
// milliseconds, before the group's clock follows it again: the output
// timestamp can still be the one from before.
const CLOCK_SETTLE = 300;
// A device rejoining a song waits at most this long, in milliseconds, for
// its clock to follow the group's again.
const REJOIN_LIMIT = 3000;
// A rejoining guest takes this many fresh pings before it follows the
// group's clock again: a reply to a ping sent before its audio stopped
// gives a wrong offset, which the next ones correct.
const REJOIN_SAMPLES = 3;
// A playing guest pings ten times a second, and the host replies. One the
// host has not heard from for this long, in milliseconds, is left out of
// the group score, and a guest that has not heard from the host for this
// long stops waiting for it: a lost connection can take half a minute to
// be reported.
const SILENT_LIMIT = 5000;
// Once every player is ready, the host waits at most this long, in
// seconds, for devices still loading the song's instruments. Those not
// ready by then play them with a simple sound until they are.
const SOUND_WAIT = 10;

const CONNECT_HELP = 'Both devices need to be on the same Wi-Fi. Some guest and public Wi-Fi keeps '
  + 'devices apart, and a phone’s hotspot usually works instead. On a Mac, the browser also needs '
  + 'permission in System Settings › Privacy & Security › Local Network.';

const HOST = 1;


const $ = (id) => document.getElementById(id);

export class Group {
  // show(name) switches to a screen: "setup" or "guest".
  // songs() lists { file, song } for Otomo's songs, which every device
  // has.
  // startAudio() creates or resumes the audio engine, during a tap, and
  // returns it. audio() returns it, or null before the first tap.
  // onStart({ file, partIndex, difficulty, takenParts, devices,
  // countInStart, along }) starts this device's song, `along` when its
  // player plays along with a part another player owns, with the count-in at
  // countInStart on its audio clock. onRetime(countInStart) moves it there
  // for drift. onStop() ends it when the host quits. onNote(number, note)
  // plays another player's note, a chord or a drum hit (see remote.js). onGroupScore({ average, count }) shows the group score after a
  // song. startPause() is any pause the host adds before the count-in, in
  // seconds. loadSounds(song) loads a song's instruments on this device,
  // and resolves when they are ready or have failed.
  constructor({
    show, songs, startAudio, audio, onStart, onRetime, onStop, onNote, onGroupScore, startPause = () => 0,
    loadSounds = () => Promise.resolve(),
  }) {
    this.show = show;
    this.songs = songs;
    this.startAudio = startAudio;
    this.audio = audio;
    this.onStart = onStart;
    this.onRetime = onRetime;
    this.onStop = onStop;
    this.onNote = onNote;
    this.onGroupScore = onGroupScore;
    this.startPause = startPause;
    this.loadSounds = loadSounds;
    this.role = null;
    this.wakeLock = null;
    // The group's clock, on the host (see GroupClock in clock.js).
    this.clock = new GroupClock();
    this.clockSettle = null;
    // While a song is played, the count-in's time on the group's clock and
    // how to find it on this device's.
    this.following = null;
    // Resolves a rejoin, once this device's song follows the group again.
    this.rejoined = null;
    // What the group dialog's red button does while it is asking.
    this.confirmed = null;
    this.reset();

    $('host-button').addEventListener('click', () => this.host());
    $('join-button').addEventListener('click', () => this.startJoining());
    $('join-input-button').addEventListener('click', () => {
      const data = findPackedText($('join-input').value);
      if (data) {
        this.join(data);
      } else {
        this.message('That is not a link from a host.');
      }
    });
    $('add-player-button').addEventListener('click', () => this.invite());
    $('end-group-button').addEventListener('click', () => this.askToEnd());
    $('invite-copy').addEventListener('click', () => copyText($('invite-text')));
    $('invite-cancel').addEventListener('click', () => this.cancelInvite());
    $('scan-button').addEventListener('click', () => this.scan());
    $('scan-stop').addEventListener('click', () => this.stopScan());
    $('reply-button').addEventListener('click', () => this.acceptReply($('reply-input').value));
    $('reply-copy').addEventListener('click', () => copyText($('reply-text')));
    $('leave-button').addEventListener('click', () => this.askToLeave());
    $('group-stay-button').addEventListener('click', () => this.stay());
    $('group-confirm-button').addEventListener('click', () => {
      const confirmed = this.confirmed;
      this.stay();
      confirmed?.();
    });
    $('group-dialog').addEventListener('close', () => {
      this.confirmed = null;
    });

    // Every tap in the lobby starts the audio, which also lets a guest's
    // clock sync begin. Choose this song and Ready are taps every player
    // makes, which iOS needs before it starts the audio.
    $('choose-song-button').addEventListener('click', () => {
      this.tap();
      const value = $('lobby-song-select').value;
      const local = this.localFiles.get(value);
      if (local) {
        this.chooseFile(local.text);
      } else if (value) {
        this.act({ type: 'song', song: value });
      }
    });
    $('part-buttons').addEventListener('click', (event) => {
      const button = event.target.closest('[data-part]');
      if (button) {
        this.tap();
        // Tapping the player's own part again lets it go.
        const part = Number(button.dataset.part);
        this.act({ type: 'choose', part: this.partOf(this.me) === part ? null : part });
      }
    });
    $('difficulty-buttons').addEventListener('click', (event) => {
      const button = event.target.closest('[data-difficulty]');
      if (button) {
        this.tap();
        this.act({ type: 'choose', difficulty: button.dataset.difficulty });
      }
    });
    $('ready-button').addEventListener('click', () => {
      this.tap();
      this.act({ type: 'ready' });
    });

    // A song from a file is checked and added to the chooser's song list,
    // as on the setup screen, and Choose this song chooses it.
    $('group-add-file').addEventListener('click', () => this.tap());
    $('group-add-file').addEventListener('change', async () => {
      const file = $('group-add-file').files[0];
      $('group-add-file').value = '';
      if (!file) {
        return;
      }
      // A MIDI file needs its parts chosen, which is done among the
      // player's own songs, playing alone.
      const checked = /\.midi?$/i.test(file.name)
        ? { error: 'A MIDI file is opened in "Song writer", where it becomes a song to save. Add the saved file here.' }
        : file.size > 1024 * 1024 ? { error: 'It is too large to be a song.' } : checkSongFile(file.name, await file.text());
      if (checked.error) {
        this.addMessage(`${file.name}: ${checked.error}`);
        return;
      }
      let id = [...this.localFiles].find(([, entry]) => entry.text === checked.text)?.[0];
      if (!id) {
        id = `local-${++this.localCount}`;
        this.localFiles.set(id, { text: checked.text, title: checked.title });
      }
      this.render();
      $('lobby-song-select').value = id;
      // A part naming an instrument the game does not have plays its
      // kind's default, and says so.
      this.addMessage(soundMessages(resolveSong(checked.song)).join(' '));
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.role) {
        this.keepAwake();
      }
    });
    if (!cameraUsable()) {
      $('scan-button').hidden = true;
    }
    this.lobbyHome = { parent: $('lobby').parentElement, before: $('lobby').nextElementSibling };
  }

  reset() {
    clearInterval(this.pinger);
    this.pinger = null;
    // The song whose instruments this device has started loading, and,
    // for the host, the wait for devices still loading them.
    this.soundsFile = null;
    this.cancelSoundWait();
    this.stopRetiming();
    this.roster = null;
    this.lobby = null;
    // The song chosen from a file for the coming song, by id, as { file,
    // song, title, text, by }, where `by` is who chose it. Empty between
    // turns.
    this.added = new Map();
    this.addedCount = 0;
    // Songs from files this player brought on their turn to choose, by id,
    // as { text, title }, listed in their song list until the turn passes.
    this.localFiles = new Map();
    this.localCount = 0;
    // Host: the scores of the song being played, and when each guest was
    // last heard from.
    this.tally = null;
    clearInterval(this.silenceCheck);
    this.silenceCheck = null;
    this.lastHeard = new Map();
    // Host: the joined players' connections by number, those still
    // connecting, and the players whose clocks are synced.
    this.guests = new Map();
    this.connecting = new Set();
    this.synced = new Set();
    this.pending = null;
    this.scanner = null;
    this.stopJoinScan();
    // Guest: the connection to the host, this player's number and the
    // clock samples.
    this.peer = null;
    this.number = null;
    this.samples = [];
    this.syncSent = false;
    this.lastFromHost = 0;
    clearInterval(this.scoreWait);
    this.scoreWait = null;
  }

  // In a group, or was until the connection was lost and the player has
  // not yet gone back.
  get active() {
    return this.role !== null;
  }

  // The screen to go back to after a song. A player joining is never in
  // a song.
  get homeScreen() {
    return this.role === 'guest' ? 'guest' : 'setup';
  }

  // Still connected to the group: the host, or a guest whose connection is
  // open.
  get connected() {
    return this.role === 'host' || (this.role === 'guest' && this.peer?.state === 'open');
  }

  get me() {
    return this.role === 'host' ? HOST : this.number;
  }

  // Joins from a host's link (#join=…), if the page was opened from one,
  // or the link was opened in a page already showing the game, which
  // changes only the fragment. The fragment is cleared, so that reloading
  // does not join again, and the history entry is given `state`. A player
  // already in a group leaves it first. Returns whether it is joining.
  openJoinLink(state = null) {
    if (!location.hash.startsWith('#join=')) {
      return false;
    }
    const data = findPackedText(location.hash);
    history.replaceState(state, '', location.pathname + location.search);
    if (this.role === 'host' || (this.role === 'guest' && this.connected)) {
      this.message('You are already in a group. Leave it first to join another.');
      return false;
    }
    if (!data) {
      this.message('That link has no code in it. Ask the host for a fresh one.');
      return false;
    }
    // A guest whose connection was lost starts afresh.
    if (this.role === 'guest') {
      this.leave();
    }
    this.join(data);
    return true;
  }

  // Called as any song starts. The host's code is shown only between songs.
  songStarting() {
    this.cancelInvite();
    this.stay();
  }

  // Ending the group or leaving it asks first once there is someone to
  // lose: for the host, a player who has joined, and for a guest, the
  // connection to the host. Without, it happens at once.
  get hasOthers() {
    return this.role === 'host' ? this.guests.size > 0 : this.connected;
  }

  askToEnd() {
    if (this.hasOthers) {
      this.ask('End the group? Everyone leaves.', 'Keep the group', 'End the group', () => this.end());
    } else {
      this.end();
    }
  }

  askToLeave() {
    if (this.hasOthers) {
      this.ask('Leave the group?', 'Stay', 'Leave', () => this.leave());
    } else {
      this.leave();
    }
  }

  // Back on the lobby or the guest's screen: as End the group or Leave,
  // or, before joining, Back to the setup screen.
  back() {
    if (this.role === 'host') {
      this.askToEnd();
    } else if (this.role === 'guest' || this.role === 'joining') {
      this.askToLeave();
    }
  }

  ask(question, stay, confirm, confirmed) {
    $('group-dialog-title').textContent = question;
    $('group-stay-button').textContent = stay;
    $('group-confirm-button').textContent = confirm;
    this.confirmed = confirmed;
    $('group-dialog').showModal();
  }

  get asking() {
    return $('group-dialog').open;
  }

  // The safe choice: nothing is ended or left. Also Escape, and a song or
  // the end of the connection arriving while it asks.
  stay() {
    if (this.asking) {
      $('group-dialog').close();
    }
  }

  // Called when this device's song ends or its player quits. After the
  // host's song, the turn passes on.
  songEnded() {
    this.stopRetiming();
    if (this.role === 'host' && this.lobby?.phase === 'playing') {
      this.setLobby(finishSong(this.lobby));
    }
  }

  // The index of the part player `number` plays in the song, or undefined.
  partOf(number) {
    return this.lobby?.choices[number]?.part;
  }

  // The part this player plays along with, or null.
  alongPart() {
    return this.lobby ? alongPart(this.lobby, this.me) : null;
  }

  // Plays another player's note, except on the device of an extra player
  // playing along with that player's part, so that their own playing is
  // easy to hear.
  hear(number, note) {
    const along = this.alongPart();
    if (along !== null && alongPart(this.lobby, number) === null && this.partOf(number) === along) {
      return;
    }
    this.onNote(number, note);
  }

  // Sends this player's note to the other devices. An extra player's notes
  // are not sent: the part is heard only from its owner.
  sendNote(note) {
    if (this.alongPart() !== null) {
      return;
    }
    if (this.role === 'host') {
      this.sendAll({ type: 'note', from: HOST, ...note });
    } else {
      this.peer?.send({ type: 'note', ...note });
    }
  }

  // Called when this device's player has played the song to the end, with
  // their score, which goes into the group score.
  songFinished(score) {
    if (this.role === 'host') {
      this.scoreFrom(HOST, score);
    } else {
      this.peer?.send({ type: 'score', score });
      this.awaitGroupScore();
    }
    this.songEnded();
  }

  // A guest whose host has gone silent shows only its own score.
  awaitGroupScore() {
    clearInterval(this.scoreWait);
    this.scoreWait = setInterval(() => {
      if (performance.now() - this.lastFromHost > SILENT_LIMIT) {
        clearInterval(this.scoreWait);
        this.scoreWait = null;
        $('group-score').hidden = true;
      }
    }, 1000);
  }

  // The host's Quit ends the song for everyone. A guest's takes only that
  // player out, and out of the group score.
  quitSong() {
    if (this.role === 'host') {
      this.tally = null;
      clearInterval(this.silenceCheck);
      this.silenceCheck = null;
      this.sendAll({ type: 'stop' });
    } else {
      this.peer?.send({ type: 'quit-song' });
    }
    this.songEnded();
  }

  // ---- The group score, on the host

  scoreFrom(number, score) {
    if (this.tally) {
      this.tally = addScore(this.tally, number, score);
      this.checkTally();
    }
  }

  // A player who will not send a score: they quit or were disconnected.
  noScoreFrom(number) {
    if (this.tally) {
      this.tally = leaveTally(this.tally, number);
      this.checkTally();
    }
  }

  // While waiting for scores, a guest gone silent is left out.
  startTally(players) {
    this.tally = createTally(players);
    clearInterval(this.silenceCheck);
    this.silenceCheck = setInterval(() => {
      const now = performance.now();
      for (const number of this.tally?.expected ?? []) {
        if (number !== HOST && !(number in this.tally.scores) && now - (this.lastHeard.get(number) ?? 0) > SILENT_LIMIT) {
          this.noScoreFrom(number);
        }
      }
    }, 1000);
  }

  // Once every player still counted has sent a score, the group score goes
  // to everyone.
  checkTally() {
    if (!this.tally || !tallyComplete(this.tally)) {
      return;
    }
    const result = groupScore(this.tally);
    this.tally = null;
    clearInterval(this.silenceCheck);
    this.silenceCheck = null;
    if (result) {
      this.sendAll({ type: 'group-score', ...result });
      this.onGroupScore(result);
    }
  }

  message(text) {
    $(this.role === 'guest' || this.role === 'joining' ? 'guest-message' : 'together-message').textContent = text;
  }

  async keepAwake() {
    try {
      this.wakeLock = await navigator.wakeLock?.request('screen');
    } catch {
      // Not allowed now. Tried again when the page is shown.
    }
  }

  releaseWake() {
    this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
  }

  // Every tap in the lobby starts the audio. Some browsers report it
  // running only a moment later, so the host checks again then whether the
  // song can start.
  //
  // A suspended audio clock stops, and carries on from there when it
  // resumes. The page suspends it while hidden, and iOS can too. So a guest
  // whose audio stops running sets its clock again from fresh pings, and
  // the host's group clock runs on without it (see GroupClock).
  tap() {
    this.listen(this.startAudio());
  }

  listen(audio) {
    if (!this.listening) {
      this.listening = true;
      audio.context.addEventListener('statechange', () => {
        this.followAudioClock(audio);
        if (this.role === 'host') {
          this.maybeStart();
        } else if (this.role === 'guest' && audio.context.state !== 'running') {
          this.resetClock();
        }
      });
    }
  }

  // The group's clock stops following the host's audio clock when it
  // stops, and follows it again once it has run for a moment.
  followAudioClock(audio) {
    clearTimeout(this.clockSettle);
    this.clockSettle = null;
    if (audio.context.state !== 'running') {
      this.clock.stop(audio.audibleTime(performance.now()), performance.now() / 1000);
      return;
    }
    this.clockSettle = setTimeout(() => {
      this.clockSettle = null;
      if (audio.context.state === 'running') {
        this.clock.start(audio.audibleTime(performance.now()), performance.now() / 1000);
        if (this.role === 'host') {
          this.retimeNow();
          this.finishRejoin();
          this.maybeStart();
        }
      }
    }, CLOCK_SETTLE);
  }

  // The time on the group's clock, on the host.
  groupTime() {
    const audio = this.audio();
    return this.clock.time(audio ? audio.audibleTime(performance.now()) : 0, performance.now() / 1000);
  }

  // A tap in the lobby. The host applies it, and a guest sends it.
  act(action) {
    if (this.role === 'host') {
      this.apply(HOST, action);
    } else {
      this.peer?.send(action);
    }
  }

  // ---- Host

  host() {
    this.role = 'host';
    this.roster = createRoster();
    this.lobby = createLobby([HOST]);
    this.message('');
    $('together-start').hidden = true;
    $('group').hidden = false;
    $('setup-form').hidden = true;
    // Players add their songs in the lobby, but write them only alone.
    $('own-songs').hidden = true;
    this.placeLobby(this.lobbyHome.parent, this.lobbyHome.before);
    this.keepAwake();
    this.render();
    // Already showing, but it lets the page add the lobby to the history.
    this.show('setup');
    // Inviting is the only thing to do until someone has joined.
    this.invite();
  }

  // The host waits alone until the first guest has joined, with no song
  // to choose: playing alone is the setup screen's job.
  get waiting() {
    return this.role === 'host' && this.guests.size === 0;
  }

  // The host applies a player's tap to the lobby.
  apply(number, action) {
    if (action.type === 'song') {
      // Only Otomo's songs are chosen by name: a file is chosen with its
      // song (see hostChooseFile).
      const entry = this.songs().find(({ file }) => file === action.song);
      if (entry) {
        this.setLobby(chooseSong(this.lobby, number, entry.file, entry.song.parts.length));
      }
    } else if (action.type === 'sounds') {
      this.setLobby(soundsLoaded(this.lobby, number, action.song));
    } else if (action.type === 'ready') {
      this.setLobby(setReady(this.lobby, number));
    } else if (action.type === 'choose') {
      const choice = {};
      if (Number.isInteger(action.part) || action.part === null) {
        choice.part = action.part;
      }
      if (typeof action.difficulty === 'string') {
        choice.difficulty = action.difficulty;
      }
      this.setLobby(choose(this.lobby, number, choice));
    }
  }

  // The host's changes to the lobby. The extra players' parts are kept in
  // step after each.
  setLobby(changed) {
    const lobby = assignExtras(changed);
    if (lobby === this.lobby) {
      return;
    }
    this.lobby = lobby;
    // A song chosen from a file is forgotten when the turn passes on.
    if (lobby.phase === 'song') {
      this.added.clear();
    }
    this.sendAll({ type: 'lobby', lobby });
    this.render();
    this.maybeStart();
  }

  // The song starts as soon as every player is ready, the
  // clock of every guest who plays is synced, and every device that plays
  // has loaded the song's instruments, or SOUND_WAIT seconds after the
  // last player was ready.
  maybeStart() {
    const audio = this.audio();
    if (!this.lobby || this.waiting || !allReady(this.lobby)) {
      this.cancelSoundWait();
      return;
    }
    if (waitingForSounds(this.lobby).length > 0 && !this.soundWaitOver && !this.soundWait) {
      this.soundWait = setTimeout(() => {
        this.soundWait = null;
        this.soundWaitOver = true;
        this.maybeStart();
      }, SOUND_WAIT * 1000);
    }
    // The group's clock must follow the host's audio clock again first.
    if (audio?.context.state !== 'running' || this.clock.stopped || this.clockSettle) {
      return;
    }
    if (!playing(this.lobby).every((number) => number === HOST || this.synced.has(number))) {
      return;
    }
    if (waitingForSounds(this.lobby).length > 0 && !this.soundWaitOver) {
      return;
    }
    this.cancelSoundWait();
    const lobby = startSong(this.lobby);
    const at = this.groupTime() + START_LEAD + this.startPause();
    this.lobby = lobby;
    // Extra players' scores are left out of the group score.
    this.startTally(owners(lobby));
    this.sendAll({ type: 'lobby', lobby });
    this.sendAll({ type: 'start', at });
    this.render();
    this.startHere(this.clock.toLocal(at));
    this.follow(at, (time) => this.clock.toLocal(time));
  }

  cancelSoundWait() {
    clearTimeout(this.soundWait);
    this.soundWait = null;
    this.soundWaitOver = false;
  }

  // Every device loads the chosen song's instruments once it is chosen, and
  // says when they are ready. A song chosen again in a later turn is said
  // again, as the lobby forgets between songs.
  prepareSounds() {
    const lobby = this.lobby;
    if (lobby?.phase !== 'parts' || !lobby.song) {
      if (lobby?.phase !== 'playing') {
        this.soundsFile = null;
      }
      return;
    }
    if (this.soundsFile === lobby.song) {
      return;
    }
    // A guest may not have a song from a file yet, and tries again when it
    // comes.
    const entry = this.songFor(lobby.song);
    if (!entry) {
      return;
    }
    const file = lobby.song;
    this.soundsFile = file;
    this.loadSounds(entry.song).then(() => {
      if (this.soundsFile !== file) {
        return;
      }
      if (this.role === 'host') {
        this.setLobby(soundsLoaded(this.lobby, HOST, file));
      } else {
        this.peer?.send({ type: 'sounds', song: file });
      }
    });
  }

  // Starts this device's part of the song, with the count-in at `at` on
  // this device's clock. An extra player's device does not autoplay the
  // part they play along with, even when nobody owns it.
  startHere(at) {
    if (!hasChosen(this.lobby, this.me)) {
      return;
    }
    const audio = this.audio();
    if (audio) {
      this.listen(audio);
    }
    const choice = this.lobby.choices[this.me];
    this.onStart({
      file: this.lobby.song,
      partIndex: choice.part,
      difficulty: difficultyOf(this.lobby, this.me),
      takenParts: [...new Set([...takenParts(this.lobby), choice.part])],
      along: alongPart(this.lobby, this.me) !== null,
      devices: playing(this.lobby).length,
      countInStart: at,
    });
  }

  sendAll(message) {
    for (const peer of this.guests.values()) {
      peer.send(message);
    }
  }

  async invite() {
    this.message('');
    // End the group stays below the panel, so that one tap goes back.
    $('add-player-button').hidden = true;
    this.showInviteCancel();
    let peer;
    try {
      peer = await Peer.host();
    } catch (error) {
      $('add-player-button').hidden = false;
      this.message(`Could not make a code. ${error.message}`);
      return;
    }
    if (this.role !== 'host') {
      peer.close();
      return;
    }
    this.pending = peer;
    const link = `${location.origin}${location.pathname}#join=${peer.packed}`;
    $('invite').hidden = false;
    $('invite-text').value = link;
    $('invite-text').hidden = true;
    $('reply-input').value = '';
    drawCode($('invite-code'), link);
    offerShare($('invite-share'), { url: link });
  }

  cancelInvite() {
    this.stopScan();
    this.pending?.close();
    this.pending = null;
    $('invite').hidden = true;
    $('add-player-button').hidden = false;
  }

  // Cancel closes the invite back to the lobby. While the host waits for
  // the first player, inviting is the only thing to do, so it is not shown.
  showInviteCancel() {
    $('invite-cancel').hidden = this.waiting;
  }

  async scan() {
    $('scan-video').hidden = false;
    $('scan-stop').hidden = false;
    $('scan-button').disabled = true;
    this.scanner = scanCode($('scan-video'));
    try {
      const text = await this.scanner.result;
      if (text) {
        this.stopScan();
        await this.acceptReply(text);
      }
    } catch (error) {
      this.message(`Could not use the camera. ${error.message}`);
    } finally {
      this.stopScan();
    }
  }

  stopScan() {
    this.scanner?.stop();
    this.scanner = null;
    $('scan-video').hidden = true;
    $('scan-stop').hidden = true;
    $('scan-button').disabled = false;
  }

  async acceptReply(text) {
    const data = findPackedText(text);
    const peer = this.pending;
    if (!peer) {
      return;
    }
    if (!data) {
      this.message('That is not a code from a player’s device.');
      return;
    }
    try {
      await peer.acceptAnswer(data);
    } catch {
      this.message('That code did not work. Check it is the one the new player’s device shows.');
      return;
    }
    this.pending = null;
    $('invite').hidden = true;
    $('add-player-button').hidden = false;
    this.message('');
    this.connecting.add(peer);
    this.render();

    let number = null;
    const failed = () => {
      this.connecting.delete(peer);
      peer.close();
      this.message(`Could not connect to the new player. ${CONNECT_HELP}`);
      this.render();
    };
    const timer = setTimeout(() => {
      if (number === null) {
        failed();
      }
    }, OPEN_TIMEOUT);
    peer.onstatechange = (state) => {
      if (this.role !== 'host') {
        return;
      }
      if (state === 'open' && number === null) {
        clearTimeout(timer);
        this.connecting.delete(peer);
        ({ roster: this.roster, number } = addPlayer(this.roster));
        this.guests.set(number, peer);
        peer.send({ type: 'welcome', number });
        for (const [id, added] of this.added) {
          peer.send({ type: 'file-song', id, text: added.text, by: added.by });
        }
        this.setLobby(addLobbyPlayer(this.lobby, number));
        peer.send({ type: 'lobby', lobby: this.lobby });
      } else if (state !== 'open' && number !== null) {
        this.removeGuest(number);
      } else if (state === 'failed' && number === null) {
        clearTimeout(timer);
        failed();
      }
    };
    peer.onmessage = (message) => {
      if (number === null) {
        return;
      }
      this.lastHeard.set(number, performance.now());
      if (message.type === 'ping') {
        const audio = this.audio();
        peer.send({
          type: 'pong',
          t0: message.t0,
          th: this.groupTime(),
          running: audio?.context.state === 'running',
        });
      } else if (message.type === 'synced') {
        this.synced.add(number);
        this.maybeStart();
      } else if (message.type === 'unsynced') {
        this.synced.delete(number);
      } else if (message.type === 'note') {
        const checked = readNote(message);
        if (!checked) {
          return;
        }
        // An extra player's notes are not passed on.
        if (alongPart(this.lobby, number) !== null) {
          return;
        }
        const note = { type: 'note', from: number, ...checked };
        this.hear(number, note);
        for (const [other, otherPeer] of this.guests) {
          if (other !== number) {
            otherPeer.send(note);
          }
        }
      } else if (message.type === 'score') {
        this.scoreFrom(number, message.score);
      } else if (message.type === 'quit-song') {
        this.noScoreFrom(number);
      } else if (message.type === 'leave') {
        this.removeGuest(number);
      } else if (message.type === 'choose-file') {
        const failed = this.hostChooseFile(number, message.text);
        if (failed) {
          peer.send({ type: 'file-failed', message: failed });
        }
      } else {
        this.apply(number, message);
      }
    };
  }

  removeGuest(number) {
    const peer = this.guests.get(number);
    if (!peer) {
      return;
    }
    this.guests.delete(number);
    this.synced.delete(number);
    peer.onstatechange = null;
    peer.close();
    this.roster = removePlayer(this.roster, number);
    let lobby = removeLobbyPlayer(this.lobby, number);
    // When the last guest leaves, the lobby goes back to waiting: a song
    // chosen is dropped and the turn returns to the host. A song already
    // playing plays on to its end.
    if (this.waiting && lobby.phase !== 'playing') {
      lobby = createLobby([HOST]);
    }
    this.setLobby(lobby);
    this.noScoreFrom(number);
  }

  end() {
    this.cancelInvite();
    for (const peer of [...this.guests.values(), ...this.connecting]) {
      peer.onstatechange = null;
      peer.send({ type: 'end' });
      // Closing at once can drop the message before it is sent.
      setTimeout(() => peer.close(), 200);
    }
    this.role = null;
    this.reset();
    this.releaseWake();
    this.message('');
    $('group').hidden = true;
    $('together-start').hidden = false;
    $('lobby').hidden = true;
    $('setup-form').hidden = false;
    $('own-songs').hidden = false;
    this.show('setup');
  }

  // ---- Guest

  // Join a group: the guest's screen, with the camera started at once to
  // scan the host's code, and a box for the host's link. Where the camera
  // cannot be used, only the box.
  startJoining() {
    this.role = 'joining';
    this.message('');
    this.status('');
    $('join-input').value = '';
    $('guest-reply').hidden = true;
    $('guest-join').hidden = false;
    $('leave-button').textContent = 'Back';
    // Nothing is left by going back, so it is not red.
    $('leave-button').className = '';
    this.show('guest');
    if (cameraUsable()) {
      this.joinScan();
    } else {
      this.noCamera();
    }
  }

  // Scans until a host's code is read. A code that is not a host's, such
  // as another player's reply, is said and scanning goes on.
  async joinScan() {
    $('join-camera').hidden = false;
    $('join-no-camera').hidden = true;
    $('join-paste-label').textContent = 'Or paste the host’s link';
    const scanner = scanCode($('join-video'));
    this.joinScanner = scanner;
    let text;
    try {
      text = await scanner.result;
    } catch {
      if (this.joinScanner === scanner) {
        this.noCamera();
      }
      return;
    }
    if (this.joinScanner !== scanner || this.role !== 'joining' || text === null) {
      return;
    }
    this.joinScanner = null;
    const data = text.includes('#join=') ? findPackedText(text) : null;
    if (data) {
      this.join(data);
    } else {
      this.message('That is not a host’s code. Scan the code on the host’s screen.');
      this.joinScan();
    }
  }

  noCamera() {
    this.stopJoinScan();
    $('join-camera').hidden = true;
    $('join-no-camera').hidden = false;
    $('join-paste-label').textContent = 'The host’s link';
  }

  stopJoinScan() {
    this.joinScanner?.stop();
    this.joinScanner = null;
  }

  async join(data) {
    this.stopJoinScan();
    $('guest-join').hidden = true;
    this.role = 'guest';
    this.show('guest');
    $('guest-reply').hidden = true;
    $('guest-message').textContent = '';
    $('leave-button').textContent = 'Leave';
    // Red, as other actions that leave or end something.
    $('leave-button').className = 'danger';
    this.placeLobby($('guest-lobby'), null);
    $('lobby').hidden = true;
    this.status('Getting ready…');
    this.keepAwake();
    let peer;
    try {
      peer = await Peer.join(data);
    } catch {
      this.lost('That link did not work. Ask the host to invite you again, for a fresh code.');
      return;
    }
    if (this.role !== 'guest') {
      peer.close();
      return;
    }
    this.peer = peer;
    $('guest-reply').hidden = false;
    $('reply-text').value = peer.packed;
    $('reply-text').hidden = true;
    drawCode($('reply-code'), peer.packed);
    offerShare($('reply-share'), { text: peer.packed });
    this.status('Waiting for the host to scan this code.');

    let opened = false;
    let timer = null;
    peer.onstatechange = (state) => {
      if (this.peer !== peer) {
        return;
      }
      if (state === 'open') {
        opened = true;
        clearTimeout(timer);
        $('guest-reply').hidden = true;
        $('guest-message').textContent = '';
        this.status('Joined.');
        this.pinger = setInterval(() => this.ping(), PING_INTERVAL);
      } else if (opened) {
        this.lost('Lost the connection to the host. To join again, scan the host’s code again.');
      } else if (state === 'connecting' && timer === null) {
        timer = setTimeout(() => this.message(`Could not connect to the host yet. ${CONNECT_HELP}`), OPEN_TIMEOUT);
      } else if (state === 'failed') {
        clearTimeout(timer);
        this.lost(`Could not connect to the host. ${CONNECT_HELP}`);
      }
    };
    peer.onmessage = (message) => this.hostMessage(message);
  }

  hostMessage(message) {
    this.lastFromHost = performance.now();
    if (message.type === 'welcome') {
      this.number = message.number;
      this.status(`You are ${playerName(this.number)}.`);
      this.render();
    } else if (message.type === 'lobby') {
      this.lobby = message.lobby;
      // A song chosen from a file is forgotten when the turn passes on.
      if (this.lobby?.phase === 'song') {
        this.added.clear();
      }
      this.render();
    } else if (message.type === 'pong') {
      this.pong(message);
    } else if (message.type === 'start') {
      this.startFromHost(message.at);
    } else if (message.type === 'note') {
      if (message.from !== this.number) {
        this.hear(message.from, message);
      }
    } else if (message.type === 'group-score') {
      clearInterval(this.scoreWait);
      this.scoreWait = null;
      if (Number.isFinite(message.average) && Number.isInteger(message.count)) {
        this.onGroupScore({ average: message.average, count: message.count });
      }
    } else if (message.type === 'stop') {
      this.stopRetiming();
      this.onStop();
    } else if (message.type === 'file-song') {
      this.receiveAdded(message);
    } else if (message.type === 'file-failed') {
      this.addMessage(typeof message.message === 'string' ? message.message : 'The song could not be chosen.');
    } else if (message.type === 'end') {
      this.lost('The host ended the group.');
    }
  }

  ping() {
    const audio = this.audio();
    if (this.peer?.state === 'open' && audio?.context.state === 'running') {
      this.peer.send({ type: 'ping', t0: audio.audibleTime(performance.now()) });
    }
  }

  pong({ t0, th, running }) {
    const audio = this.audio();
    if (!running || audio?.context.state !== 'running') {
      return;
    }
    const t1 = audio.audibleTime(performance.now());
    const sample = clockSample(t0, th, t1);
    const estimate = estimateOffset(recentSamples(this.samples, t1, CLOCK_WINDOW));
    if (estimate && Math.abs(sample.offset - estimate.offset) > CLOCK_JUMP + sample.rtt / 2) {
      this.resetClock();
    }
    this.samples.push(sample);
    this.samples = recentSamples(this.samples, t1, CLOCK_WINDOW);
    if (!this.syncSent && this.samples.length >= CLOCK_SAMPLES) {
      this.syncSent = true;
      this.peer.send({ type: 'synced' });
    }
    if (this.rejoined && this.samples.length >= REJOIN_SAMPLES) {
      this.retimeNow();
      this.finishRejoin();
    }
  }

  // Drops the clock samples, after a clock has jumped, and tells the host
  // to wait for fresh ones before starting a song.
  resetClock() {
    this.samples = [];
    if (this.syncSent) {
      this.syncSent = false;
      this.peer?.send({ type: 'unsynced' });
    }
  }

  // The host's time minus this device's, or null without pings.
  offset() {
    const audio = this.audio();
    if (!audio) {
      return null;
    }
    const now = audio.audibleTime(performance.now());
    return estimateOffset(recentSamples(this.samples, now, CLOCK_WINDOW))?.offset ?? null;
  }

  startFromHost(at) {
    const offset = this.offset();
    if (offset === null || !this.lobby || this.lobby.phase !== 'playing' || !hasChosen(this.lobby, this.me)) {
      return;
    }
    this.startHere(toLocalTime(at, offset));
    this.follow(at, (time) => {
      const latest = this.offset();
      return latest === null ? null : toLocalTime(time, latest);
    });
  }

  // During a song, this device follows the group's clock, on which the
  // count-in starts at `at`: the clocks drift apart, and this device's
  // stops while its audio is suspended. `toLocal(time)` gives a time on
  // the group's clock on this device's, or null while it is not known.
  follow(at, toLocal) {
    this.stopRetiming();
    this.following = { at, toLocal };
    this.retimer = setInterval(() => this.retimeNow(), RETIME_INTERVAL);
  }

  retimeNow() {
    const local = this.following?.toLocal(this.following.at) ?? null;
    if (local !== null) {
      this.onRetime(local);
    }
  }

  stopRetiming() {
    clearInterval(this.retimer);
    this.retimer = null;
    this.following = null;
    this.finishRejoin();
  }

  // This device's audio runs again after being suspended during a song.
  // Resolves once the song follows the group's clock again: on the host
  // once its audio clock has settled, and on a guest once it has fresh
  // pings. Gives up waiting after a while, as without a connection.
  rejoin() {
    this.finishRejoin();
    // A host whose audio did not stop has nothing to wait for.
    if (this.role === 'host' && !this.clock.stopped && !this.clockSettle) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.finishRejoin(), REJOIN_LIMIT);
      this.rejoined = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  finishRejoin() {
    const rejoined = this.rejoined;
    this.rejoined = null;
    rejoined?.();
  }

  status(text) {
    $('guest-status').textContent = text;
  }

  // The connection has ended. The guest's screen says why, and Back goes
  // back. A song being played plays on to the end, and the guest's screen
  // is shown after it.
  lost(text) {
    this.stay();
    const peer = this.peer;
    this.peer = null;
    if (peer) {
      peer.onstatechange = null;
      peer.close();
    }
    clearInterval(this.pinger);
    this.pinger = null;
    // A song being played plays on, on this device's own clock.
    this.stopRetiming();
    this.lobby = null;
    $('lobby').hidden = true;
    $('guest-reply').hidden = true;
    this.status('');
    this.message(text);
    $('leave-button').textContent = 'Back';
    // Nothing is left by going back, so it is not red.
    $('leave-button').className = '';
    // A group score will not come, so the result shows only this player's.
    $('group-score').hidden = true;
    this.releaseWake();
  }

  leave() {
    if (this.peer) {
      this.peer.send({ type: 'leave' });
      const peer = this.peer;
      this.peer = null;
      peer.onstatechange = null;
      // Closing at once can drop the message before it is sent.
      setTimeout(() => peer.close(), 200);
    }
    this.role = null;
    this.reset();
    this.releaseWake();
    $('guest-message').textContent = '';
    $('guest-join').hidden = true;
    $('lobby').hidden = true;
    this.placeLobby(this.lobbyHome.parent, this.lobbyHome.before);
    this.show('setup');
  }

  // ---- A song chosen from a file

  // Otomo's songs, then the song chosen from a file, if any.
  allSongs() {
    return [...this.songs(), ...this.added.values()];
  }

  // The song a lobby names, as { file, song }, or undefined.
  songFor(file) {
    return this.allSongs().find((entry) => entry.file === file);
  }

  // Chooses the song of a file, as text, when it is this player's turn. A
  // guest sends it to the host, which checks it and sends it on.
  chooseFile(text) {
    if (this.role === 'host') {
      this.addMessage(this.hostChooseFile(HOST, text) ?? '');
    } else if (this.peer) {
      this.peer.send({ type: 'choose-file', text });
      this.addMessage('Sending the song…');
    }
  }

  // The host checks the song of a file the chooser chose, sends it to
  // everyone as the text every device reads alike, and chooses it.
  // Returns why it was not chosen, or null.
  hostChooseFile(number, text) {
    if (!this.lobby || this.lobby.phase !== 'song' || this.lobby.chooser !== number) {
      return 'A song from a file is chosen on your turn to choose.';
    }
    const checked = checkSongText(text);
    if (checked.error) {
      return checked.error;
    }
    const shared = sharedText(checked.song);
    const id = `added-${++this.addedCount}`;
    this.added.clear();
    this.storeAdded({ id, text: shared, by: number }, checked.song);
    this.sendAll({ type: 'file-song', id, text: shared, by: number });
    this.setLobby(chooseSong(this.lobby, number, id, checked.song.parts.length));
    return null;
  }

  // A guest checks a song the host sent before listing it.
  receiveAdded({ id, text, by }) {
    if (typeof id !== 'string' || !id.startsWith('added-') || !Number.isInteger(by)) {
      return;
    }
    const checked = checkSongText(text);
    if (checked.error) {
      return;
    }
    this.added.clear();
    this.storeAdded({ id, text, by }, checked.song);
    if (by === this.number) {
      // A part naming an instrument the game does not have plays its
      // kind's default, and says so.
      this.addMessage(soundMessages(this.added.get(id).song).join(' '));
    }
    this.render();
  }

  storeAdded({ id, text, by }, json) {
    const song = resolveSong(json);
    this.added.set(id, { file: id, song, title: song.title, text, by });
  }

  addMessage(text) {
    $('group-add-message').textContent = text;
  }

  // ---- The lobby, on either side

  placeLobby(parent, before) {
    parent.insertBefore($('lobby'), before);
  }

  render() {
    const lobby = this.lobby;
    const me = this.me;
    if (!lobby || me === null || me === undefined) {
      $('lobby').hidden = true;
      return;
    }
    $('lobby').hidden = false;
    this.showInviteCancel();
    this.prepareSounds();
    const entry = this.songFor(lobby.song);
    const chooserName = lobby.chooser === me ? 'you' : playerName(lobby.chooser);
    // Alone, the host only invites, and the lobby only lists the players.
    const waiting = this.waiting && lobby.phase !== 'playing';
    const choosingSong = !waiting && lobby.phase === 'song' && lobby.chooser === me;
    const choosingPart = !waiting && lobby.phase === 'parts' && lobby.players.includes(me);
    // Songs from files are forgotten when the turn passes on.
    if (!choosingSong) {
      this.localFiles.clear();
      this.addMessage('');
    }

    let title = '';
    let status = '';
    if (waiting) {
      title = 'Waiting for players to join…';
    } else if (lobby.phase === 'song' && !choosingSong) {
      title = `${playerName(lobby.chooser)} is choosing the song…`;
      status = 'You choose your part once the song is chosen.';
    } else if (lobby.phase === 'playing') {
      title = `${entry?.song.title ?? lobby.song} · chosen by ${chooserName}`;
      status = 'A song is playing. You join in from the next one.';
    }
    $('lobby-title').textContent = title;
    $('lobby-title').hidden = !title;
    $('lobby-steps').hidden = !(choosingSong || choosingPart);
    $('choose-song-button').hidden = !choosingSong;
    $('ready-button').hidden = !choosingPart;

    // The first stage: the chooser chooses the song. The second: everyone
    // chooses a part and a difficulty, and presses Ready.
    $('lobby-song-choice').hidden = !choosingSong;
    $('lobby-song-chosen').hidden = !choosingPart;
    $('lobby-song-step').classList.toggle('done', choosingPart);
    $('lobby-song-step').classList.toggle('end', choosingSong);
    $('lobby-part-step').hidden = !choosingPart;
    $('lobby-difficulty-step').hidden = !choosingPart;
    if (choosingSong) {
      this.renderSongChoice();
    }
    if (choosingPart) {
      status = this.renderPartChoice(lobby, entry, chooserName);
    }
    $('lobby-status').textContent = status;

    const items = lobby.players.map((number) => {
      const item = document.createElement('li');
      const labels = [number === me ? 'you' : null, number === HOST ? 'host' : null].filter(Boolean);
      item.textContent = playerName(number) + (labels.length ? ` (${labels.join(', ')})` : '');
      // Each player's state only, since the parts show who holds them.
      // During a song, the part each player plays.
      let state = '';
      if (waiting) {
        state = '';
      } else if (lobby.phase === 'song') {
        state = number === lobby.chooser ? 'choosing the song' : 'waiting';
      } else if (lobby.phase === 'parts') {
        const along = isExtra(lobby, number) ? 'playing along' : '';
        if (isReady(lobby, number)) {
          const loading = waitingForSounds(lobby).includes(number) ? 'loading sounds' : '';
          state = ['ready', along, loading].filter(Boolean).join(' · ');
        } else {
          state = along || 'choosing';
        }
      } else if (lobby.phase === 'playing') {
        // A player who joined during the song waits for the next.
        const name = entry?.song.parts[lobby.choices[number]?.part]?.label ?? '';
        if (!hasChosen(lobby, number)) {
          state = 'waiting';
        } else {
          state = alongPart(lobby, number) === null ? name : `${name}, playing along`;
        }
      }
      if (state) {
        item.append(' ', Object.assign(document.createElement('span'), { className: 'ready', textContent: `— ${state}` }));
      }
      return item;
    });
    for (let i = 0; i < this.connecting.size; i++) {
      items.push(Object.assign(document.createElement('li'), { className: 'note', textContent: 'Connecting…' }));
    }
    $('lobby-players').replaceChildren(...items);
  }

  // The chooser's song list: Otomo's songs, then the songs from files they
  // brought, marked so. The song shown stays shown as the list changes.
  renderSongChoice() {
    const select = $('lobby-song-select');
    const shown = select.value;
    select.replaceChildren(
      ...this.songs().map(({ file, song }) => new Option(song.title, file)),
      ...[...this.localFiles].map(([id, { title }]) => new Option(`${title} (from a file)`, id)),
    );
    if ([...select.options].some((option) => option.value === shown)) {
      select.value = shown;
    }
  }

  // The parts, with the player holding each, the difficulty and Ready.
  // An extra player sees the part they were given with its owner, and
  // what they play along with in place of the part's description.
  // Returns the status line.
  renderPartChoice(lobby, entry, chooserName) {
    const me = this.me;
    const choice = lobby.choices[me] ?? {};
    const ready = isReady(lobby, me);
    const part = Number.isInteger(choice.part) ? choice.part : null;
    const extra = isExtra(lobby, me);
    const difficulty = difficultyOf(lobby, me);
    $('lobby-song').textContent = entry?.song.title ?? lobby.song;
    $('lobby-chooser').textContent = `Chosen by ${chooserName}`;

    $('part-buttons').replaceChildren(...(entry?.song.parts ?? []).map((each, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.part = index;
      button.setAttribute('aria-pressed', String(part === index));
      const holder = partHolder(lobby, index);
      const other = holder !== null && holder !== me;
      // An extra player's part is given, not chosen, so it is not tapped.
      button.disabled = other || ready || (extra && part !== null);
      button.append(
        Object.assign(document.createElement('span'), { className: 'name', textContent: each.label }),
        Object.assign(document.createElement('span'), { className: 'holder', textContent: other ? playerName(holder) : '' }),
      );
      return button;
    }));
    const kind = entry?.song.parts[part]?.buttons ?? 'scale';
    // The line under the parts: what the chosen part is, or, for an extra
    // player, whom they play along with.
    let alongLine = null;
    if (extra) {
      const owner = part === null ? null : partHolder(lobby, part);
      if (part === null) {
        alongLine = 'You play along with a part once everyone who has one is ready.';
      } else if (owner !== null) {
        alongLine = `You play along with ${playerName(owner)}.`;
      } else {
        alongLine = 'You play along with this part, which nobody else plays now.';
      }
    }
    // Without a part, or for an extra player, the line says something else.
    const partKind = part === null || alongLine ? null : partLabels(entry?.song.parts ?? [])[part]?.kind ?? null;
    showPartKind($('lobby-part-step'), partKind);
    $('lobby-part-none').hidden = part !== null || alongLine !== null;
    $('lobby-part-along').hidden = alongLine === null;
    $('lobby-part-along').textContent = alongLine ?? '';

    for (const button of $('difficulty-buttons').querySelectorAll('[data-difficulty]')) {
      button.setAttribute('aria-pressed', String(button.dataset.difficulty === difficulty));
      button.disabled = ready;
    }
    for (const element of $('lobby-difficulty-step').querySelectorAll('[data-level]')) {
      element.hidden = element.dataset.level !== difficulty;
    }
    showPartText($('lobby-difficulty-step'), kind);

    const readyButton = $('ready-button');
    readyButton.textContent = ready ? 'Ready ✓' : 'Ready';
    readyButton.disabled = ready || part === null;

    if (allReady(lobby)) {
      if (waitingForSounds(lobby).length > 0) {
        return `Starting once the song's sounds are loaded, in ${SOUND_WAIT} seconds at most…`;
      }
      return 'Starting…';
    }
    if (ready) {
      return 'Ready. The song starts when everyone is ready.';
    }
    if (extra && part === null) {
      return 'Every part is taken. You can choose your difficulty meanwhile.';
    }
    if (part === null) {
      return 'Choose your part.';
    }
    if (extra) {
      return 'Once you are ready, your difficulty is fixed. Your playing stays on your device.';
    }
    return 'Once you are ready, your part and difficulty are fixed.';
  }
}

// The camera needs a secure context, which a phone reaching a development
// server on the local network does not have.
function cameraUsable() {
  return window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia);
}

async function copyText(textarea) {
  try {
    await navigator.clipboard.writeText(textarea.value);
  } catch {
    // Without the clipboard, as on plain HTTP, the text is shown to copy by
    // hand.
    textarea.hidden = false;
    textarea.select();
  }
}

function offerShare(button, data) {
  if (!navigator.share) {
    return;
  }
  button.hidden = false;
  button.onclick = () => navigator.share(data).catch(() => {});
}
