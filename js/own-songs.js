// Players' own songs: the strict check of a song from outside the project,
// with limits on its size. See "Players' own songs" under "Composition
// tool" in section 9 of docs/design.md. Pure, so it can be tested.
//
// A song from outside comes as text in the notation, or as song JSON, which
// is written as text first. Every song is kept and sent as text, and read
// with js/notation.js, so that it is checked the same way wherever it
// comes from.

import { describeMistake, readSong } from './notation.js';
import { WriteError, writeSong } from './notation-write.js';
import { SongError, resolveSong } from './song.js';

// Far larger than any song a person plays: the project's longest is about
// 4 kB as text, 33 kB as JSON and three minutes long.
export const LIMITS = {
  textLength: 100_000,
  jsonLength: 500_000,
  parts: 8,
  events: 20_000,
  minutes: 20,
  titleLength: 80,
  // The longest part name the MIDI import panel takes, until parts lose
  // their names there too. Songs' part names are not checked: they are
  // ignored.
  nameLength: 40,
};

// Mistakes shown when a song is turned away: the first few are enough to
// know where to look.
const SHOWN_MISTAKES = 3;

// Checks `text` as a song from outside. Returns { song, text, title } with
// the song JSON, or { error } in words for the player.
export function checkSongText(text) {
  if (typeof text !== 'string' || text.trim() === '') {
    return { error: 'There is no song in it.' };
  }
  if (text.length > LIMITS.textLength) {
    return { error: 'It is too long to be a song.' };
  }
  // An unknown instrument name does not stop a song in the game.
  const { song, mistakes } = readSong(text, { unknownInstruments: true });
  if (!song) {
    const shown = mistakes.slice(0, SHOWN_MISTAKES).map(describeMistake);
    const more = mistakes.length > SHOWN_MISTAKES ? ` …and ${mistakes.length - SHOWN_MISTAKES} more.` : '';
    return { error: `The song has mistakes. Open it in "Song writer", with "Open a file…", to fix them. ${shown.join(' ')}${more}` };
  }
  const limit = checkLimits(song);
  if (limit) {
    return { error: limit };
  }
  return { song, text, title: song.title };
}

function checkLimits(song) {
  if (song.title.length > LIMITS.titleLength) {
    return `The title is longer than ${LIMITS.titleLength} characters.`;
  }
  if ((song.composer ?? '').length > LIMITS.titleLength) {
    return `The composer is longer than ${LIMITS.titleLength} characters.`;
  }
  if (song.parts.length > LIMITS.parts) {
    return `The song has ${song.parts.length} parts, and a song has at most ${LIMITS.parts}.`;
  }
  const events = song.parts.reduce((sum, part) => sum + part.events.length, 0);
  if (events > LIMITS.events) {
    return `The song has more than ${LIMITS.events} notes and changes.`;
  }
  if (resolveSong(song).length > LIMITS.minutes * 60) {
    return `The song is longer than ${LIMITS.minutes} minutes.`;
  }
  return null;
}

// A song from a file named `name` with the text `content`: song JSON for a
// .json file, and the notation for any other. Returns as checkSongText.
export function checkSongFile(name, content) {
  if (!/\.json$/i.test(name)) {
    return checkSongText(content);
  }
  if (typeof content !== 'string' || content.length > LIMITS.jsonLength) {
    return { error: 'It is too long to be a song.' };
  }
  let data;
  try {
    data = JSON.parse(content);
    resolveSong(data);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return { error: 'The file is not valid JSON.' };
    }
    if (error instanceof SongError) {
      return { error: `The song is not valid: ${error.message}` };
    }
    throw error;
  }
  try {
    return checkSongText(writeSong(data));
  } catch (error) {
    if (error instanceof WriteError) {
      return { error: error.message };
    }
    throw error;
  }
}

// The song's text as every device reads it alike: written out from the
// JSON, with its scale positions, so that a later change to how they are
// chosen cannot make devices disagree. Comments are not kept.
export function sharedText(song) {
  return writeSong(song);
}
