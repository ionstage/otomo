import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_INSTRUMENTS, bendRecording, chooseHit, chooseRecording, instrumentFiles, instrumentForProgram, instrumentProgram,
  instrumentsFor, isBass, partInstrument, playbackRate, readInstrument, songInstruments, takeOverOffset,
} from '../js/instruments.js';
import { INSTRUMENTS } from '../js/instrument-list.js';

const PIANO = {
  name: 'piano',
  label: 'Piano',
  description: 'an acoustic grand piano',
  program: 0,
  range: [21, 108],
  slide: 'afresh',
  release: 0.3,
  recordings: [
    { file: 'ds4.m4a', note: 63, tune: 0, loop: null },
    { file: 'c4.m4a', note: 60, tune: -20, loop: null },
    { file: 'fs4.m4a', note: 66, tune: 0, loop: [0.5, 2] },
  ],
  source: { work: 'Samples', licence: 'CC0 1.0' },
};

const KIT = {
  name: 'pop-drums',
  label: 'Pop drums',
  kind: 'drums',
  description: 'a drum kit for pop',
  program: 0,
  sounds: {
    kick: [{ file: 'kick-1.m4a' }, { file: 'kick-2.m4a' }],
    'tom-mid': [{ file: 'tom-high-1.m4a', tune: -300 }],
  },
};

test('a description is read with its recordings in order of note', () => {
  const piano = readInstrument(PIANO);
  assert.equal(piano.kind, 'pitched');
  assert.deepEqual(piano.recordings.map((r) => r.note), [60, 63, 66]);
  assert.deepEqual(piano.recordings[2].loop, [0.5, 2]);
  assert.equal(piano.slide, 'afresh');
  assert.equal(piano.source.licence, 'CC0 1.0');
});

test('a recording may fade on release in its own time, or else in the instrument\'s', () => {
  const recordings = [{ ...PIANO.recordings[0], release: 0.55 }, PIANO.recordings[1]];
  const piano = readInstrument({ ...PIANO, recordings });
  assert.equal(piano.recordings.find((r) => r.note === 63).release, 0.55);
  assert.equal(piano.recordings.find((r) => r.note === 60).release, 0.3);
  assert.throws(() => readInstrument({ ...PIANO, recordings: [{ ...PIANO.recordings[0], release: -1 }] }), /recording 1's release/);
});

test('a recording with keys plays them, even where another is nearer', () => {
  const recordings = [
    { file: 'c2.m4a', note: 36, tune: 0, loop: null, keys: [28, 41] },
    { file: 'a2.m4a', note: 45, tune: 0, loop: null, keys: [42, 50] },
  ];
  const bass = readInstrument({ ...PIANO, recordings });
  assert.equal(chooseRecording(bass, 41).recording.note, 36);
  assert.equal(chooseRecording(bass, 42).recording.note, 45);
  // A key no recording claims plays the nearest.
  assert.equal(chooseRecording(bass, 60).recording.note, 45);
  // A short bend keeps the recording sounding; a long one moves to the
  // recording that plays the new key.
  assert.equal(bendRecording(bass, bass.recordings[0], 39).recording.note, 36);
  assert.equal(bendRecording(bass, bass.recordings[0], 42).recording.note, 45);
  assert.equal(bendRecording(bass, bass.recordings[1], 43).recording.note, 45);
  assert.equal(bendRecording(bass, bass.recordings[1], 38).recording.note, 36);
  assert.throws(() => readInstrument({ ...PIANO, recordings: [{ ...recordings[0], keys: [41, 28] }] }), /recording 1's keys/);
  assert.equal(readInstrument(PIANO).recordings[0].keys, null);
});

test('a drum kit is read with its hits for each sound', () => {
  const kit = readInstrument(KIT);
  assert.equal(kit.kind, 'drums');
  assert.deepEqual(kit.sounds['tom-mid'], [{ file: 'tom-high-1.m4a', tune: -300 }]);
  assert.equal(kit.sounds.kick[1].tune, 0);
});

test('a description with something wrong says what', () => {
  const broken = (changes) => () => readInstrument({ ...PIANO, ...changes });
  assert.throws(broken({ name: '' }), /needs a name/);
  assert.throws(broken({ program: 128 }), /program/);
  assert.throws(broken({ slide: 'glide' }), /slide/);
  assert.throws(broken({ release: -1 }), /release/);
  assert.throws(broken({ range: [60, 50] }), /range/);
  assert.throws(broken({ recordings: [] }), /at least one recording/);
  assert.throws(broken({ recordings: [{ file: 'a.m4a', note: 200 }] }), /recording 1 needs its note/);
  assert.throws(broken({ recordings: [{ file: '../a.m4a', note: 60 }] }), /file in its folder/);
  assert.throws(broken({ recordings: [{ file: 'a.m4a', note: 60, loop: [2, 1] }] }), /loop/);
  assert.throws(() => readInstrument({ ...KIT, sounds: { cowbell: [{ file: 'c.m4a' }] } }), /not one of its buttons' sounds/);
  assert.throws(() => readInstrument({ ...KIT, sounds: { kick: [] } }), /at least one hit/);
  assert.throws(() => readInstrument(null), /object/);
});

test('the files an instrument needs are listed once each', () => {
  assert.deepEqual(instrumentFiles(readInstrument(PIANO)), ['c4.m4a', 'ds4.m4a', 'fs4.m4a']);
  assert.deepEqual(instrumentFiles(readInstrument(KIT)), ['kick-1.m4a', 'kick-2.m4a', 'tom-high-1.m4a']);
});

test('a note plays the nearest recording, at the rate that tunes it', () => {
  const piano = readInstrument(PIANO);
  const { recording, rate } = chooseRecording(piano, 64);
  assert.equal(recording.note, 63);
  assert.ok(Math.abs(rate - 2 ** (1 / 12)) < 1e-12);
  // The recording's own tuning is added.
  assert.ok(Math.abs(chooseRecording(piano, 60).rate - 2 ** (-20 / 1200)) < 1e-12);
  assert.equal(playbackRate({ note: 60, tune: 0 }, 72), 2);
});

test('of two recordings as near, the lower is played', () => {
  const piano = readInstrument(PIANO);
  assert.equal(chooseRecording(piano, 64.5).recording.note, 63);
  assert.equal(chooseRecording(readInstrument({ ...PIANO, recordings: [{ file: 'a', note: 60 }, { file: 'b', note: 62 }] }), 61).recording.note, 60);
});

test('notes outside the recordings play the nearest one, stretched', () => {
  const piano = readInstrument(PIANO);
  assert.equal(chooseRecording(piano, 21).recording.note, 60);
  assert.equal(chooseRecording(piano, 108).recording.note, 66);
});

test('a bend keeps its recording within reach, and changes to the nearest beyond it', () => {
  const piano = readInstrument(PIANO);
  const c4 = piano.recordings[0];
  assert.equal(bendRecording(piano, c4, 63).recording, c4);
  assert.equal(bendRecording(piano, c4, 64).recording.note, 63);
});

test('a recording taken over mid-note starts at the same place, or within its loop', () => {
  assert.equal(takeOverOffset({ loop: null }, 0.4, 3), 0.4);
  assert.equal(takeOverOffset({ loop: null }, 3.5, 3), null);
  assert.equal(takeOverOffset({ loop: [1, 2] }, 0.4, 2), 0.4);
  assert.ok(Math.abs(takeOverOffset({ loop: [1, 2] }, 3.25, 2) - 1.25) < 1e-12);
});

test('a drum sound takes its hits in turn, at its tuning', () => {
  const kit = readInstrument(KIT);
  assert.equal(chooseHit(kit, 'kick', 0).hit.file, 'kick-1.m4a');
  assert.equal(chooseHit(kit, 'kick', 1).hit.file, 'kick-2.m4a');
  assert.equal(chooseHit(kit, 'kick', 2).hit.file, 'kick-1.m4a');
  assert.ok(Math.abs(chooseHit(kit, 'tom-mid').rate - 2 ** (-3 / 12)) < 1e-12);
  assert.equal(chooseHit(kit, 'cymbal'), null);
});

test('every prepared description in this project reads', async () => {
  // The candidates are prepared by tools/prepare-sounds.js and are not in
  // git, so this checks whichever are present.
  const fs = await import('node:fs/promises');
  const folder = new URL('../trial/sounds/candidates/', import.meta.url);
  let names = [];
  try {
    names = await fs.readdir(folder);
  } catch {
    return;
  }
  for (const name of names) {
    try {
      const json = JSON.parse(await fs.readFile(new URL(`${name}/instrument.json`, folder), 'utf8'));
      readInstrument(json);
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') {
        throw new Error(`${name}: ${error.message}`);
      }
    }
  }
});

test('every instrument in sounds/ reads, has its files and is in the attribution list', async () => {
  const fs = await import('node:fs/promises');
  const folder = new URL('../sounds/', import.meta.url);
  const attributions = await fs.readFile(new URL('ATTRIBUTION.md', folder), 'utf8');
  const entries = (await fs.readdir(folder, { withFileTypes: true })).filter((entry) => entry.isDirectory());
  assert.ok(entries.length > 0);
  for (const { name } of entries) {
    const json = JSON.parse(await fs.readFile(new URL(`${name}/instrument.json`, folder), 'utf8'));
    const instrument = readInstrument(json);
    assert.equal(instrument.name, name, `${name}'s description names it ${instrument.name}`);
    for (const file of instrumentFiles(instrument)) {
      await fs.access(new URL(`${name}/${file}`, folder));
    }
    await fs.access(new URL(`${name}/LICENSE.txt`, folder));
    for (const source of [json.source, ...(json.otherSources ?? [])]) {
      assert.ok(attributions.includes(`## ${source.work}`), `${name}'s source ${source.work} is in ATTRIBUTION.md`);
    }
    assert.ok(attributions.includes(`\`${name}\``), `${name} is in ATTRIBUTION.md`);
  }
});

test('the instrument list matches the instruments in sounds/', async () => {
  const fs = await import('node:fs/promises');
  const folder = new URL('../sounds/', import.meta.url);
  const folders = (await fs.readdir(folder, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  const kinds = new Map(await Promise.all(folders.map(async (name) => [name, JSON.parse(await fs.readFile(new URL(`${name}/instrument.json`, folder), 'utf8')).kind])));
  // The count-in's click is in sounds/ but is no part's instrument.
  assert.deepEqual(folders.filter((name) => kinds.get(name) === 'click'), ['count-in']);
  const names = folders.filter((name) => kinds.get(name) !== 'click');
  assert.deepEqual(INSTRUMENTS.map((i) => i.name).sort(), names);
  for (const instrument of INSTRUMENTS) {
    const json = JSON.parse(await fs.readFile(new URL(`${instrument.name}/instrument.json`, folder), 'utf8'));
    assert.equal(instrument.program, json.program, instrument.name);
    assert.equal(instrument.description, json.description, instrument.name);
    assert.equal(instrument.label, json.label, instrument.name);
    assert.equal(instrument.kind, json.kind === 'drums' ? 'drums' : 'pitched', instrument.name);
  }
});

test('each kind of part names its own instruments, and has a default among them', () => {
  assert.deepEqual(instrumentsFor('drums').map((i) => i.name), ['pop-drums', 'rock-drums', 'electronic-drums', 'synth-drums', 'jazz-drums', '8-bit-drums', 'orchestral-percussion', 'bongo-set', 'conga-set', 'taiko-set']);
  assert.ok(instrumentsFor('scale').some((i) => i.name === 'piano'));
  assert.ok(!instrumentsFor('chords').some((i) => i.name === 'pop-drums'));
  for (const [kind, name] of Object.entries(DEFAULT_INSTRUMENTS)) {
    assert.ok(instrumentsFor(kind).some((i) => i.name === name), kind);
  }
});

test('a part plays the instrument it names, or its kind\'s default for an unknown or missing name', () => {
  assert.deepEqual(partInstrument('flute', 'scale'), { name: 'flute', unknown: false });
  assert.deepEqual(partInstrument('lead', 'scale'), { name: 'piano', unknown: true });
  assert.deepEqual(partInstrument('piano', 'drums'), { name: 'pop-drums', unknown: true });
  assert.deepEqual(partInstrument(undefined, 'chords'), { name: 'strings', unknown: false });
});

test('MIDI programs map to the instrument with that program, or the nearest in its group', () => {
  assert.equal(instrumentProgram('acoustic-bass'), 32);
  assert.equal(instrumentProgram('lead'), null);
  assert.equal(instrumentForProgram(56), 'trumpet');
  // A steel guitar, a church organ, a violin, a pad, a picked bass, a horn
  // and an alto saxophone have their own.
  assert.deepEqual([25, 19, 40, 89, 34, 60, 65].map(instrumentForProgram),
    ['acoustic-guitar', 'pipe-organ', 'violin', 'synth-pad', 'picked-bass', 'french-horn', 'alto-sax']);
  // Two instruments with one program: the first in the design's table.
  assert.deepEqual([30, 80, 81].map(instrumentForProgram), ['distortion-guitar', 'square-lead', 'synth-lead']);
  // A bright piano, a viola, a fretless bass and a calliope lead play the
  // nearest in their group.
  assert.deepEqual([1, 41, 35, 82].map(instrumentForProgram), ['piano', 'violin', 'picked-bass', 'synth-lead']);
  // Sound effects are like none of them.
  assert.equal(instrumentForProgram(122), null);
});

test('the basses are the instruments with General MIDI\'s bass programs', () => {
  assert.ok(isBass('electric-bass'));
  assert.ok(isBass('acoustic-bass'));
  assert.ok(!isBass('piano'));
  assert.ok(!isBass('lead'));
});

test('a song plays each instrument its parts name, once', () => {
  const song = { parts: [{ sound: 'flute' }, { sound: 'piano' }, { sound: 'piano' }, { sound: 'pop-drums' }] };
  assert.deepEqual(songInstruments(song), ['flute', 'piano', 'pop-drums']);
});

test('the count-in is a click of its hits, not an instrument a part can play', () => {
  const click = readInstrument({
    name: 'count-in', label: 'Count-in', kind: 'click', description: 'drumsticks clicked together',
    sounds: { click: [{ file: 'click-1.abc.m4a' }, { file: 'click-2.def.m4a' }] },
  });
  assert.equal(click.kind, 'click');
  assert.deepEqual(instrumentFiles(click), ['click-1.abc.m4a', 'click-2.def.m4a']);
  assert.throws(() => readInstrument({ name: 'count-in', kind: 'click', sounds: {} }), /at least one hit/);
  assert.ok(!INSTRUMENTS.some((instrument) => instrument.name === 'count-in'));
  assert.equal(partInstrument('count-in', 'scale').unknown, true);
  assert.equal(partInstrument('count-in', 'drums').unknown, true);
});
