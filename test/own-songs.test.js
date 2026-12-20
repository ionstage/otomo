import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHUNK_SIZE, createAssembler, splitMessage } from '../js/chunks.js';
import { readSong } from '../js/notation.js';
import { LIMITS, checkSongFile, checkSongText, sharedText } from '../js/own-songs.js';
import { resolveSong } from '../js/song.js';

const songFile = (file) => readFileSync(new URL(`../songs/${file}`, import.meta.url), 'utf8');
const SHORT = 'title: Short\ntempo: 100\ntime: 4/4\npart:\n| C4 D4 E4 F4 | G4 - - - |\n';

test('a song in the notation is checked, and kept as it was written', () => {
  const result = checkSongText(`// my song\n${SHORT}`);
  assert.equal(result.title, 'Short');
  assert.equal(result.text, `// my song\n${SHORT}`);
  resolveSong(result.song);
});

test('a song with mistakes is turned away, with the first few of them', () => {
  const text = 'title: T\ntempo: 100\ntime: 4/4\npart:\n| C4 | D4 | E4 | F4 | G4 |\n';
  const { error, song } = checkSongText(text);
  assert.equal(song, undefined);
  assert.match(error, /has mistakes/);
  assert.match(error, /Line 5, at 1: Bar 1 has 1 beat/);
  assert.match(error, /…and 2 more\./);
  assert.match(checkSongText('').error, /no song/);
  assert.match(checkSongText(42).error, /no song/);
});

test('a song beyond the limits is turned away', () => {
  assert.match(checkSongText('x'.repeat(LIMITS.textLength + 1)).error, /too long/);
  const title = 'x'.repeat(LIMITS.titleLength + 1);
  assert.match(checkSongText(SHORT.replace('title: Short', `title: ${title}`)).error, /title is longer/);
  const parts = Array.from({ length: LIMITS.parts + 1 }, (_, i) => `part:\n| C4 - - - |\n`).join('');
  assert.match(checkSongText(`title: T\ntempo: 100\ntime: 4/4\n${parts}`).error, /9 parts, and a song has at most 8/);
  // Twenty-one minutes of whole notes at 60 a minute.
  const bars = '| C4 - - - |\n'.repeat(21 * 15 + 1);
  assert.match(checkSongText(`title: T\ntempo: 60\ntime: 4/4\npart:\n${bars}`).error, /longer than 20 minutes/);
});

test('a song from a file: the notation, or JSON written as the notation', () => {
  assert.equal(checkSongFile('mine.otomo', SHORT).title, 'Short');
  assert.equal(checkSongFile('mine.txt', SHORT).title, 'Short');
  const fromJson = checkSongFile('when-the-saints.json', songFile('when-the-saints.json'));
  assert.deepEqual(fromJson.song, JSON.parse(songFile('when-the-saints.json')));
  assert.match(fromJson.text, /^title: When the Saints/);
  assert.match(checkSongFile('a.json', '{').error, /not valid JSON/);
  assert.match(checkSongFile('a.json', '{"format": 1}').error, /not valid: The song needs a title/);
  assert.match(checkSongFile('a.json', ' '.repeat(LIMITS.jsonLength + 1)).error, /too long/);
  const nine = ['C3', 'D3', 'E3', 'F3', 'G3', 'A3', 'B3', 'C4', 'D4'];
  const chords = { format: 1, title: 'T', tempo: 100, beatsPerBar: 4, parts: [{ buttons: 'chords', events: [{ at: 0, length: 1, notes: nine }] }] };
  assert.match(checkSongFile('a.json', JSON.stringify(chords)).error, /not valid: .*the chord has 9 notes, and a chord has at most 8\./);
});

test('a composer in an older JSON file is ignored', () => {
  const song = JSON.parse(songFile('when-the-saints.json'));
  const result = checkSongFile('old.json', JSON.stringify({ ...song, composer: 'x'.repeat(LIMITS.titleLength + 1) }));
  assert.equal(result.error, undefined);
  assert.deepEqual(result.song, song);
  assert.doesNotMatch(result.text, /composer/);
});

test('the text sent to other players gives the same song', () => {
  for (const file of ['ode-to-joy.json', 'when-the-saints.json']) {
    const song = JSON.parse(songFile(file));
    assert.deepEqual(readSong(sharedText(song)).song, song);
  }
});

test('a large message is split into pieces and put back together', () => {
  const message = { type: 'group-song', text: 'é"\\'.repeat(CHUNK_SIZE) };
  const pieces = splitMessage(message, 7);
  assert.ok(pieces.length > 1);
  for (const piece of pieces) {
    // Under 64 KiB as sent.
    assert.ok(new TextEncoder().encode(JSON.stringify(piece)).length < 64 * 1024);
  }
  const assembler = createAssembler();
  const received = pieces.map((piece) => assembler.receive(piece));
  assert.deepEqual(received.slice(0, -1), pieces.slice(0, -1).map(() => null));
  assert.deepEqual(received.at(-1), message);
});

test('a small message is sent whole, and broken pieces are dropped', () => {
  const small = { type: 'lobby', lobby: {} };
  assert.deepEqual(splitMessage(small, 1), [small]);
  const assembler = createAssembler();
  assert.deepEqual(assembler.receive(small), small);
  const pieces = splitMessage({ text: 'x'.repeat(CHUNK_SIZE * 2) }, 2);
  // A missing piece drops the message.
  assert.equal(assembler.receive(pieces[0]), null);
  assert.equal(assembler.receive(pieces[2]), null);
  // A message claiming to be larger than allowed is dropped at once.
  assert.equal(createAssembler(CHUNK_SIZE * 2).receive({ ...pieces[0], count: 3 }), null);
  assert.equal(assembler.receive({ type: 'chunk', id: 3, index: 0, count: 2, text: 5 }), null);
});

test('a song naming an instrument the game does not have still opens, in text or JSON', () => {
  const text = 'title: Old\ntempo: 100\ntime: 4/4\npart: Melody\nsound: lead\n| C4 D4 E4 F4 |\n';
  const fromText = checkSongFile('old.otomo', text);
  assert.equal(fromText.error, undefined);
  assert.equal(fromText.song.parts[0].sound, 'lead');
  const json = JSON.stringify(fromText.song);
  assert.equal(checkSongFile('old.json', json).error, undefined);
});
