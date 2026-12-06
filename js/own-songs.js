// Players' own songs: the strict check of a song from outside the project,
// with limits on its size, and songs in links. See "Players' own songs"
// under "Composition tool" in section 9 of docs/design.md. Pure, so it can
// be tested: compression uses the CompressionStream that browsers and Node
// share.
//
// A song from outside comes as text in the notation, or as song JSON, which
// is written as text first. Every song is kept and sent as text, and read
// with js/notation.js, so that it is checked the same way wherever it
// comes from.

import { describeMistake, readSong } from './notation.js';
import { WriteError, writeSong } from './notation-write.js';
import { fromBase64url, toBase64url } from './signal.js';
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
  nameLength: 40,
};

// The prefix of a song in a link's fragment, as #join= is of a host's.
export const LINK_PREFIX = '#song=';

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
  const { song, mistakes } = readSong(text);
  if (!song) {
    const shown = mistakes.slice(0, SHOWN_MISTAKES).map(describeMistake);
    const more = mistakes.length > SHOWN_MISTAKES ? ` …and ${mistakes.length - SHOWN_MISTAKES} more.` : '';
    return { error: `The song has mistakes. Open it in "Write a song" to fix them. ${shown.join(' ')}${more}` };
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
  if (song.parts.some((part) => part.name.length > LIMITS.nameLength)) {
    return `A part's name is longer than ${LIMITS.nameLength} characters.`;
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

// `bytes` through a compression or decompression stream, or null if the
// result grows past `limit` bytes, which it stops reading at.
async function transform(bytes, stream, limit = Infinity) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    length += value.length;
    if (length > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

// A link to the game at `base`, such as "https://…/otomo/", that brings in
// the song with the text `text`, compressed in the fragment as the
// connection codes are.
export async function songLink(base, text) {
  const bytes = await transform(new TextEncoder().encode(text), new CompressionStream('deflate-raw'));
  return `${base}${LINK_PREFIX}${toBase64url(bytes)}`;
}

// The song text in a link's fragment, such as location.hash, or null if it
// has no song or the song cannot be read from it.
export async function readSongLink(fragment) {
  const match = /#song=([A-Za-z0-9_-]+)/.exec(fragment ?? '');
  if (!match || match[1].length > LIMITS.textLength) {
    return null;
  }
  try {
    // A character takes at most four bytes.
    const bytes = await transform(fromBase64url(match[1]), new DecompressionStream('deflate-raw'), LIMITS.textLength * 4);
    if (!bytes) {
      return null;
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}
