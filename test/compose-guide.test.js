// The composition page's guide is meant to be complete enough to give to
// a generative AI, so its examples must keep reading without mistakes.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { INSTRUMENTS } from '../js/instrument-list.js';
import { describeMistake, readSong } from '../js/notation.js';

const page = readFileSync(new URL('../compose/index.html', import.meta.url), 'utf8');
const guide = /<pre id="guide">([\s\S]*?)<\/pre>/.exec(page)[1];
const exampleStart = guide.indexOf('title: Example');

test("the guide's complete example reads without mistakes", () => {
  const result = readSong(guide.slice(exampleStart));
  assert.deepEqual(result.mistakes.map(describeMistake), []);
  assert.deepEqual(result.song.parts.map((part) => part.buttons), ['scale', 'chords', 'scale', 'drums']);
});

test("each line of music in the guide's sections reads without mistakes", () => {
  const head = 'title: T\ntempo: 100\ntime: 4/4\n';
  const lines = guide.slice(0, exampleStart).split('\n')
    .map((line) => line.trim().split('  ')[0])
    .filter((line) => /^([AB] )?\|.*\|$/.test(line));
  assert.ok(lines.length >= 5);
  for (const line of lines) {
    let part = 'part: P\n';
    if (/^[AB] /.test(line)) {
      part = 'part: Drums\n';
    } else if (!/[A-G][#b]?\d/.test(line)) {
      part = 'part: Chords\nD = D3 F#3 A3\nA/C# = C#3 E3 A3\n';
    }
    const result = readSong(`${head}${part}${line}\n`);
    assert.deepEqual(result.mistakes.map(describeMistake), [], line);
  }
});

test('the guide lists every instrument with its description', () => {
  for (const instrument of INSTRUMENTS) {
    assert.match(guide, new RegExp(`^  ${instrument.name} +${instrument.description}$`, 'm'), instrument.name);
  }
});
