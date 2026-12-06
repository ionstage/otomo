// Each of the project's songs has a text file beside its JSON, kept for
// writing and editing. The text must keep giving the JSON the game plays.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { describeMistake, readSong } from '../js/notation.js';
import { writeSong } from '../js/notation-write.js';
import { convertText } from '../tools/song-to-json.js';

function songFile(file) {
  return readFileSync(new URL(`../songs/${file}`, import.meta.url), 'utf8');
}

for (const file of JSON.parse(songFile('index.json'))) {
  const textFile = file.replace(/\.json$/, '.otomo');

  test(`${textFile} gives the song in ${file}`, () => {
    const result = readSong(songFile(textFile));
    assert.deepEqual(result.mistakes.map(describeMistake), []);
    assert.deepEqual(result.song, JSON.parse(songFile(file)));
  });

  test(`tools/song-to-json.js turns ${textFile} into ${file} as written`, () => {
    const { json, messages } = convertText(songFile(textFile));
    assert.deepEqual(messages, []);
    assert.equal(json, songFile(file));
  });

  test(`writing ${file} and reading it back gives the same song`, () => {
    const song = JSON.parse(songFile(file));
    assert.deepEqual(readSong(writeSong(song)).song, song);
  });
}
