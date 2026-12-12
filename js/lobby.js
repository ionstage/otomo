// The lobby between songs, as the host keeps it: whose turn it is to choose
// the song, the song chosen, and each player's part and difficulty. See
// section 9 of docs/design.md.
//
// Players are numbers, given in the order they joined (see roster.js), so
// the turn passes to the next higher number still in the group, and from
// the highest back to the lowest.
//
// Phases: "song" while the chooser picks a song, "parts" while the players
// pick their parts and difficulties, and "playing" during the song.
//
// `choices` holds each player's part for the coming song, and whether they
// have pressed Ready, which fixes it. With more players than parts, the
// players who claimed the parts own them, and the others are extra
// players, given a part at random to play along with once every owner is
// ready: their choice has `along`. See "Multiple devices" in section 9 of
// docs/design.md. `difficulties` holds each player's
// difficulty, kept from song to song, so that it starts at their last
// choice in the group: Intermediate before their first song.
//
// `loaded` lists the players whose devices have loaded the chosen song's
// instruments, which they do once it is chosen.
//
// Every function returns a new lobby and leaves the one it was given as it
// was. An action that is not allowed returns the lobby unchanged.

export const DIFFICULTIES = ['beginner', 'intermediate', 'advanced'];

export function createLobby(players = [1]) {
  return { players: [...players], chooser: players[0], phase: 'song', song: null, partCount: 0, choices: {}, difficulties: {}, loaded: [] };
}

// The player after `number` in the order of joining, or the first.
export function nextPlayer(players, number) {
  const sorted = [...players].sort((a, b) => a - b);
  return sorted.find((player) => player > number) ?? sorted[0] ?? null;
}

// A player who joins goes to the end of the order. During the parts phase
// they choose too, and are waited for.
export function addLobbyPlayer(lobby, number) {
  if (lobby.players.includes(number)) {
    return lobby;
  }
  const players = [...lobby.players, number];
  return { ...lobby, players, chooser: lobby.chooser ?? number };
}

// A chooser who leaves before choosing passes the turn on.
export function removeLobbyPlayer(lobby, number) {
  if (!lobby.players.includes(number)) {
    return lobby;
  }
  const players = lobby.players.filter((player) => player !== number);
  const choices = { ...lobby.choices };
  delete choices[number];
  const difficulties = { ...lobby.difficulties };
  delete difficulties[number];
  const loaded = (lobby.loaded ?? []).filter((player) => player !== number);
  let chooser = lobby.chooser;
  if (chooser === number) {
    chooser = nextPlayer(players, number);
  }
  return { ...lobby, players, chooser, choices, difficulties, loaded };
}

export function chooseSong(lobby, number, song, partCount) {
  if (lobby.phase !== 'song' || number !== lobby.chooser || !Number.isInteger(partCount) || partCount < 1) {
    return lobby;
  }
  return { ...lobby, phase: 'parts', song, partCount, choices: {}, loaded: [] };
}

// The player holding `part`, or null. Choosing a part claims it, even
// before Ready.
export function partHolder(lobby, part) {
  return lobby.players.find((number) => lobby.choices[number]?.part === part && !lobby.choices[number].along) ?? null;
}

// The part an extra player was given to play along with, or null.
export function alongPart(lobby, number) {
  const choice = lobby.choices[number];
  return choice?.along ? choice.part : null;
}

function everyPartHeld(lobby) {
  for (let part = 0; part < lobby.partCount; part++) {
    if (partHolder(lobby, part) === null) {
      return false;
    }
  }
  return true;
}

export function difficultyOf(lobby, number) {
  return lobby.difficulties?.[number] ?? 'intermediate';
}

// Sets a player's part, difficulty or both, until they press Ready. Each
// part can be held by one player only. A part of null lets the player's
// part go. An extra player can claim a part that comes free, but not let
// go of the one they were given.
export function choose(lobby, number, { part, difficulty } = {}) {
  if (lobby.phase !== 'parts' || !lobby.players.includes(number) || lobby.choices[number]?.ready) {
    return lobby;
  }
  let choices = lobby.choices;
  let difficulties = lobby.difficulties ?? {};
  if (part !== undefined) {
    if (part !== null && (!Number.isInteger(part) || part < 0 || part >= lobby.partCount)) {
      return lobby;
    }
    const holder = part === null ? null : partHolder(lobby, part);
    if ((holder !== null && holder !== number) || (part === null && lobby.choices[number]?.along)) {
      return lobby;
    }
    choices = { ...choices, [number]: { part, ready: false } };
  }
  if (difficulty !== undefined) {
    if (!DIFFICULTIES.includes(difficulty)) {
      return lobby;
    }
    difficulties = { ...difficulties, [number]: difficulty };
  }
  return { ...lobby, choices, difficulties };
}

// Ready, once the player has a part. It cannot be undone: it fixes their
// part and difficulty until the song.
export function setReady(lobby, number) {
  const choice = lobby.choices[number];
  if (lobby.phase !== 'parts' || !lobby.players.includes(number) || !Number.isInteger(choice?.part) || choice.ready) {
    return lobby;
  }
  return { ...lobby, choices: { ...lobby.choices, [number]: { ...choice, ready: true } } };
}

// A player has pressed Ready with a part.
export function hasChosen(lobby, number) {
  const choice = lobby.choices[number];
  return Number.isInteger(choice?.part) && choice.ready === true;
}

export function isReady(lobby, number) {
  return lobby.phase === 'parts' && hasChosen(lobby, number);
}

// A player without a part once every part is held: an extra player, who
// plays along with a part once every owner is ready. While any part is
// free, a player without one claims it instead.
export function isExtra(lobby, number) {
  if (lobby.phase !== 'parts' || !lobby.players.includes(number)) {
    return false;
  }
  const choice = lobby.choices[number];
  return Boolean(choice?.along) || (!Number.isInteger(choice?.part) && everyPartHeld(lobby));
}

// Every owner has pressed Ready, with every part held.
export function ownersReady(lobby) {
  return lobby.phase === 'parts' && everyPartHeld(lobby)
    && lobby.players.every((number) => alongPart(lobby, number) !== null || !Number.isInteger(lobby.choices[number]?.part) || hasChosen(lobby, number));
}

// Keeps the extra players' parts in step with the owners, and is applied
// after every change by the host. Once every owner is ready, each extra
// player without a part is given one at random, among the parts with the
// fewest players playing along, so that they spread out. While a part is
// free, as when its owner has left, the extra players not yet ready lose
// theirs and can claim it, and are given parts again once every owner is
// ready. Those already ready keep theirs. `random` returns a number from 0
// up to 1.
export function assignExtras(lobby, random = Math.random) {
  if (lobby.phase !== 'parts') {
    return lobby;
  }
  if (!everyPartHeld(lobby)) {
    const kept = Object.entries(lobby.choices).filter(([, choice]) => !choice.along || choice.ready);
    if (kept.length === Object.keys(lobby.choices).length) {
      return lobby;
    }
    return { ...lobby, choices: Object.fromEntries(kept) };
  }
  const waiting = lobby.players.filter((number) => !Number.isInteger(lobby.choices[number]?.part));
  if (waiting.length === 0 || !ownersReady(lobby)) {
    return lobby;
  }
  const choices = { ...lobby.choices };
  const along = Array.from({ length: lobby.partCount }, () => 0);
  for (const choice of Object.values(choices)) {
    if (choice.along) {
      along[choice.part] += 1;
    }
  }
  for (const number of waiting) {
    const fewest = Math.min(...along);
    const parts = along.flatMap((count, part) => (count === fewest ? [part] : []));
    const part = parts[Math.min(parts.length - 1, Math.floor(random() * parts.length))];
    along[part] += 1;
    choices[number] = { part, ready: false, along: true };
  }
  return { ...lobby, choices };
}

// Every player in the group has pressed Ready.
export function allReady(lobby) {
  return lobby.phase === 'parts'
    && lobby.players.length > 0
    && lobby.players.every((number) => isReady(lobby, number));
}

// The players who play the song: those who pressed Ready.
export function playing(lobby) {
  return lobby.players.filter((number) => hasChosen(lobby, number));
}

// The parts the players own, once ready and once the song has started.
// None of them is autoplayed. Extra players' parts are not counted: their
// notes are not sent, so the part is heard only from its owner.
export function takenParts(lobby) {
  return playing(lobby).filter((number) => alongPart(lobby, number) === null)
    .map((number) => lobby.choices[number].part).sort((a, b) => a - b);
}

// The players who play the song with a part of their own, whose scores
// make the group score.
export function owners(lobby) {
  return playing(lobby).filter((number) => alongPart(lobby, number) === null);
}

export function startSong(lobby) {
  return allReady(lobby) ? { ...lobby, phase: 'playing' } : lobby;
}

// After the song, the turn passes to the next player.
export function finishSong(lobby) {
  if (lobby.phase === 'song') {
    return lobby;
  }
  return { ...lobby, phase: 'song', song: null, partCount: 0, choices: {}, loaded: [], chooser: nextPlayer(lobby.players, lobby.chooser) };
}

// A player's device has loaded the instruments of `song`. A message about
// a song no longer chosen is ignored.
export function soundsLoaded(lobby, number, song) {
  const loaded = lobby.loaded ?? [];
  if (lobby.phase !== 'parts' || song !== lobby.song || !lobby.players.includes(number) || loaded.includes(number)) {
    return lobby;
  }
  return { ...lobby, loaded: [...loaded, number] };
}

// The players about to play whose devices are still loading the song's
// instruments.
export function waitingForSounds(lobby) {
  const loaded = lobby.loaded ?? [];
  return playing(lobby).filter((number) => !loaded.includes(number));
}
