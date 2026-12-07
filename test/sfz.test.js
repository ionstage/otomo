import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  defaultControllers, expandSfz, keyRange, parseSfz, regionGain, regionPitch, regionsFor, sequenceLength, sfzIncludes, sfzKey,
} from '../tools/sfz.js';

test('keys are numbers or names, c4 being 60', () => {
  assert.equal(sfzKey('60'), 60);
  assert.equal(sfzKey('c4'), 60);
  assert.equal(sfzKey('C#4'), 61);
  assert.equal(sfzKey('db4'), 61);
  assert.equal(sfzKey('a-1'), 9);
  assert.equal(sfzKey(undefined), undefined);
  assert.throws(() => sfzKey('h4'));
});

test('includes are listed, and comments are not read', () => {
  const text = '#include "a.txt"\n// #include "b.txt"\n<group> #include "c.txt" lovel=1';
  assert.deepEqual(sfzIncludes(text), ['a.txt', 'c.txt']);
});

test('defines apply to what follows them, and may be redefined', () => {
  const files = { 'one.txt': 'sample=$NAME.wav', 'two.txt': '#define $NAME second' };
  const text = '#define $NAME first\n#include "one.txt"\n#include "two.txt"\n#include "one.txt"';
  const expanded = expandSfz(text, (file) => files[file]);
  assert.match(expanded, /sample=first\.wav[\s\S]*sample=second\.wav/);
});

test('a region inherits its global, master and group, and a new header resets those below it', () => {
  const text = `
    <control> default_path=Samples/
    <global> volume=-3 ampeg_release=1
    <group> lovel=1 hivel=64
    <region> sample=soft c4.wav key=60
    <group> lovel=65
    <region> sample=loud c4.wav key=60 volume=-1
    <global>
    <region> sample=other.wav key=61`;
  const { regions } = parseSfz(text);
  assert.equal(regions.length, 3);
  assert.deepEqual(regions[0], { volume: '-3', ampeg_release: '1', lovel: '1', hivel: '64', sample: 'Samples/soft c4.wav', key: '60' });
  assert.equal(regions[1].sample, 'Samples/loud c4.wav');
  assert.equal(regions[1].volume, '-1');
  assert.equal(regions[1].hivel, undefined);
  assert.equal(regions[2].volume, undefined);
});

test('paths keep their spaces and use forward slashes', () => {
  const { regions } = parseSfz('<region> sample=Grand Piano\\Sus\\A0 v1.wav lokey=21 hikey=23');
  assert.equal(regions[0].sample, 'Grand Piano/Sus/A0 v1.wav');
  assert.equal(regions[0].hikey, '23');
});

test('samples the sampler makes, such as *silence, are left out', () => {
  const { regions } = parseSfz('<region> sample=*silence key=42 <region> sample=hat.wav key=42');
  assert.deepEqual(regions.map((r) => r.sample), ['hat.wav']);
});

test('curves and other headers do not leak into regions', () => {
  const { regions } = parseSfz('<curve> curve_index=7 v000=0 <region> sample=a.wav');
  assert.deepEqual(regions[0], { sample: 'a.wav' });
});

const piano = parseSfz(`
  <control> set_cc64=0 set_hdcc20=0.5
  <global> sw_lokey=c0 sw_hikey=c#0 sw_default=c0
  <master> sw_last=c0
  <group> hicc64=63
  <region> sample=soft.wav lokey=58 hikey=62 pitch_keycenter=60 hivel=80
  <region> sample=loud.wav lokey=58 hikey=62 pitch_keycenter=60 lovel=81 tune=-5
  <region> sample=release.wav lokey=58 hikey=62 trigger=release
  <group> locc64=64
  <region> sample=pedal.wav lokey=58 hikey=62
  <master> sw_last=c#0
  <region> sample=retuned.wav lokey=58 hikey=62
`);

test('the regions for a key are those of its velocity, the default keyswitch and controllers, on attack', () => {
  assert.deepEqual(regionsFor(piano, 61, 102).map((r) => r.sample), ['loud.wav']);
  assert.deepEqual(regionsFor(piano, 61, 40).map((r) => r.sample), ['soft.wav']);
  assert.deepEqual(regionsFor(piano, 70, 102), []);
});

test('with no default keyswitch, the lowest is taken', () => {
  const parsed = parseSfz('<global> sw_lokey=24 <master> sw_last=24 <region> sample=a.wav <master> sw_last=25 <region> sample=b.wav');
  assert.deepEqual(regionsFor(parsed, 60, 100).map((r) => r.sample), ['a.wav']);
});

test('round robins are chosen by position or by random value', () => {
  const parsed = parseSfz(`
    <group> key=38 seq_length=3
    <region> sample=s1.wav seq_position=1
    <region> sample=s2.wav seq_position=2
    <group> key=42
    <region> sample=h1.wav hirand=0.5
    <region> sample=h2.wav lorand=0.5`);
  assert.deepEqual(regionsFor(parsed, 38, 100).map((r) => r.sample), ['s1.wav']);
  assert.deepEqual(regionsFor(parsed, 38, 100, { sequence: 2 }).map((r) => r.sample), ['s2.wav']);
  assert.equal(sequenceLength(regionsFor(parsed, 38, 100)), 3);
  assert.deepEqual(regionsFor(parsed, 42, 100).map((r) => r.sample), ['h1.wav']);
  assert.deepEqual(regionsFor(parsed, 42, 100, { random: 0.7 }).map((r) => r.sample), ['h2.wav']);
});

test('controllers take their default values from set_cc and set_hdcc', () => {
  const values = defaultControllers({ set_cc7: '100', set_hdcc20: '0.5', label_cc7: 'Vol' });
  assert.equal(values.get(7), 100);
  assert.equal(values.get(20), 63.5);
  assert.equal(values.size, 2);
});

test('a region\'s pitch is its key centre, or its key, or 60, with tune and transpose in cents', () => {
  assert.deepEqual(regionPitch({ pitch_keycenter: 'a4', tune: '-5' }), { note: 69, tune: -5 });
  assert.deepEqual(regionPitch({ key: '38' }), { note: 38, tune: 0 });
  assert.deepEqual(regionPitch({ lokey: '59', hikey: '61', transpose: '1' }), { note: 60, tune: 100 });
  assert.deepEqual(keyRange({}), [0, 127]);
});

test('a region\'s gain adds its volume to its amplitude, scaled by controllers', () => {
  assert.equal(regionGain({ volume: '-6' }), -6);
  assert.ok(Math.abs(regionGain({ amplitude: '50' }) + 6.0206) < 1e-3);
  const controllers = new Map([[30, 127], [31, 0]]);
  assert.equal(regionGain({ amplitude_cc30: '100' }, controllers), 0);
  assert.equal(regionGain({ amplitude_oncc31: '100' }, controllers), -Infinity);
});
