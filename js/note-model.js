// The notes of a recording, found by Basic Pitch, a model trained on
// recordings of voices and instruments (js/vendor/basic-pitch, with
// TensorFlow.js). See "Recording a phrase" under "Composition tool" in
// section 9 of docs/design.md. It runs in the browser, on the graphics chip
// where it can, so the sound never leaves the device. Not pure: it needs
// the browser's audio and TensorFlow.js, so it is loaded only when a
// phrase is recorded, and js/pitch-detect.js is used where it cannot run.

import { BasicPitch } from './vendor/basic-pitch/inference.js';
import { noteFramesToTime, outputToNotesPoly } from './vendor/basic-pitch/toMidi.js';
import { singleLine } from './phrase.js';

const MODEL_URL = new URL('./vendor/basic-pitch/model/model.json', import.meta.url).href;
// The model's sample rate.
const RATE = 22050;
// Basic Pitch's own defaults for turning its output into notes: how sure
// it must be of a note's start and of a note sounding, and the shortest
// note, in frames of about 12 ms.
const ONSET_THRESHOLD = 0.5;
const FRAME_THRESHOLD = 0.3;
const MIN_NOTE_FRAMES = 5;

let model = null;

function basicPitch() {
  model ??= new BasicPitch(MODEL_URL);
  return model;
}

// `samples` at the model's rate.
async function resample(samples, rate) {
  if (rate === RATE) {
    return samples;
  }
  const context = new OfflineAudioContext(1, Math.ceil((samples.length * RATE) / rate), RATE);
  const buffer = context.createBuffer(1, samples.length, rate);
  buffer.copyToChannel(samples, 0);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  return (await context.startRendering()).getChannelData(0);
}

// The notes of `samples`, a recording at `rate`, one at a time: each
// { start, end } in seconds, its `midi` number and its `level`, as
// js/pitch-detect.js gives them.
export async function findNotes(samples, rate) {
  const audio = await resample(samples, rate);
  const frames = [];
  const onsets = [];
  await basicPitch().evaluateModel(audio, (frame, onset) => {
    frames.push(...frame);
    onsets.push(...onset);
  }, () => {});
  const notes = noteFramesToTime(outputToNotesPoly(frames, onsets, ONSET_THRESHOLD, FRAME_THRESHOLD, MIN_NOTE_FRAMES));
  return singleLine(notes.map((note) => ({
    start: note.startTimeSeconds,
    end: note.startTimeSeconds + note.durationSeconds,
    midi: note.pitchMidi,
    level: note.amplitude,
  })));
}

// Loads the model and prepares the graphics chip, which takes some seconds
// the first time on a page, by running it on a moment of silence.
export async function warmUp() {
  await basicPitch().evaluateModel(new Float32Array(RATE / 2), () => {}, () => {});
}
