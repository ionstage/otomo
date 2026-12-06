// Turns a song's text into the JSON the game plays, for the project's
// songs: each .otomo file gets a .json file beside it, written as the song
// files are. See "Composition tool" in section 9 of docs/design.md.
//
//   node tools/song-to-json.js songs/my-song.otomo [more.otomo ...]
//
// A file with mistakes is reported, with each mistake's line and
// position, and gets no JSON. Scale positions the text leaves out are
// chosen and reported, since the project's songs keep theirs written out.
// To add a new song to the game, list its JSON file in songs/index.json.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { describeMistake, readSong } from '../js/notation.js';
import { formatSong } from '../js/song-json.js';

// The JSON for a song's text, as the song files are written, or null if
// it has mistakes, with the messages to report.
export function convertText(text) {
  const { song, mistakes, notices } = readSong(text);
  return {
    json: song ? formatSong(song) : null,
    messages: [
      ...mistakes.map(describeMistake),
      ...notices.map((notice) => `${notice.part}: ${notice.message} Write them under "positions:" to keep them.`),
    ],
  };
}

function main(files) {
  if (files.length === 0) {
    console.log('Give a song text file: node tools/song-to-json.js songs/my-song.otomo');
    return 1;
  }
  let failed = 0;
  for (const file of files) {
    if (!file.endsWith('.otomo')) {
      console.log(`${file}: not an .otomo file`);
      failed++;
      continue;
    }
    const { json, messages } = convertText(readFileSync(file, 'utf8'));
    const out = file.replace(/\.otomo$/, '.json');
    console.log(json ? `${file} -> ${out}` : `${file}: not written, it has mistakes`);
    for (const message of messages) {
      console.log(`  ${message}`);
    }
    if (json) {
      writeFileSync(out, json);
    } else {
      failed++;
    }
  }
  return failed > 0 ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
