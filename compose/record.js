// "Record a phrase" on the composition page: a recording of whistling,
// humming or a single-note instrument, from the microphone or a file,
// turned into lines of music for the person to correct. The beats come
// from taps on playback, or from a click recorded against. See "Recording
// a phrase" under "Composition tool" in section 9 of docs/design.md. The
// sound is analysed on the device and never sent anywhere.

import { beatsAtTempo, beatsFromTaps, estimateTempo } from '../js/beats.js';
import { phraseText } from '../js/phrase.js';

// The longest recording, in seconds.
const MAX_SECONDS = 120;
// How far ahead clicks are scheduled while recording, in seconds.
const CLICK_AHEAD = 0.5;
// Playback for tapping starts this long after the button, in seconds.
const PLAY_DELAY = 0.15;

const $ = (id) => document.getElementById(id);

// `startAudio()` starts the page's audio engine during a tap and returns
// it. `songInfo()` gives { bpb, tempo, flats } for the song being written.
// `insert(lines)` puts lines of music at the cursor. `beforeSound()` stops
// the preview's playback. Returns { stop() }, which stops a recording and
// the phrase playing.
export function setupRecording({ startAudio, songInfo, insert, beforeSound }) {
  let recording = null;
  // Basic Pitch (js/note-model.js), loaded and warmed up when the panel is
  // first opened, as it is large and takes a moment to prepare.
  let model = null;
  // The phrase: its samples and rate, its notes, and how its beats are
  // found, from taps or a click.
  let phrase = null;
  let playback = null;

  const status = (message) => {
    $('record-status').textContent = message;
  };

  // Loads the note finder, or again after it failed, as when offline.
  function loadModel() {
    model ??= import('../js/note-model.js')
      .then((module) => module.warmUp().then(() => module))
      .catch(() => {
        model = null;
        return null;
      });
    return model;
  }

  function show() {
    loadModel();
    $('record-panel').hidden = !$('record-panel').hidden;
    $('record-toggle').setAttribute('aria-expanded', String(!$('record-panel').hidden));
    if (!$('record-panel').hidden) {
      $('click-tempo').value = String(songInfo().tempo);
    }
  }

  // ---- Recording

  // Safari's audio session type, where the browser has one.
  function setAudioSession(type) {
    if (navigator.audioSession) {
      navigator.audioSession.type = type;
    }
  }

  // The microphone's sound, raw if the browser allows: processing meant
  // for calls changes its pitch and loudness. A browser that refuses
  // those settings is asked again for its ordinary sound.
  async function openMicrophone() {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch (error) {
      if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
        throw error;
      }
      return navigator.mediaDevices.getUserMedia({ audio: true });
    }
  }

  // What went wrong with the microphone, and what to do about it.
  function microphoneProblem(error) {
    switch (error?.name) {
      case 'NotAllowedError':
        return 'The microphone was not allowed. Allow it for this page in the browser, from the icon in the '
          + 'address bar or the site settings, and try again. On a Mac, the browser also needs the microphone '
          + 'in System Settings › Privacy & Security › Microphone.';
      case 'NotFoundError':
        return 'No microphone was found. Connect one, or open a recording instead.';
      case 'NotReadableError':
        return 'The microphone could not be started. Another app may be using it, or the system may not allow '
          + 'the browser to use it.';
      case 'SecurityError':
        return 'This page is not allowed to use the microphone here. Recording needs a secure address, such as '
          + 'the game on GitHub Pages.';
      default:
        return `The microphone could not be used (${error?.name || 'unknown error'}${error?.message ? `: ${error.message}` : ''}).`;
    }
  }

  async function startRecording() {
    beforeSound();
    stopPlayback();
    if (!navigator.mediaDevices?.getUserMedia) {
      status('This browser cannot record here. Recording needs a secure address, such as the game on GitHub Pages.');
      return;
    }
    const audio = startAudio();
    // Safari's audio session is set to playback, so that sound plays with
    // the ring switch silent, which does not allow the microphone. While
    // recording it plays and records, and afterwards it plays again.
    setAudioSession('play-and-record');
    let stream;
    try {
      stream = await openMicrophone();
    } catch (error) {
      setAudioSession('playback');
      status(microphoneProblem(error));
      return;
    }
    const context = audio.context;
    audio.fadeInBy(context.currentTime);
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(4096, 1, 1);
    // The processor runs only when connected on to the output, silently.
    const silent = context.createGain();
    silent.gain.value = 0;
    source.connect(processor).connect(silent).connect(context.destination);
    recording = { stream, source, processor, silent, chunks: [], start: null, rate: context.sampleRate, click: null, timer: 0 };
    processor.onaudioprocess = (event) => {
      if (recording?.processor !== processor) {
        return;
      }
      if (recording.start === null) {
        recording.start = event.playbackTime - event.inputBuffer.duration;
      }
      recording.chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
      if (recording.chunks.length * 4096 / recording.rate >= MAX_SECONDS) {
        stopRecording();
      }
    };
    if ($('record-click').checked) {
      startClick(audio);
    }
    $('record-button').hidden = true;
    $('record-stop').hidden = false;
    status($('record-click').checked
      ? 'One bar of clicks, then play along with them. Press Stop when done.'
      : 'Recording. Press Stop when done.');
  }

  // A click at the chosen tempo: one bar before the phrase starts, then
  // on every beat until the recording stops.
  function startClick(audio) {
    const tempo = Number($('click-tempo').value);
    if (!(tempo >= 30 && tempo <= 300)) {
      $('click-tempo').value = String(songInfo().tempo);
    }
    const period = 60 / Number($('click-tempo').value);
    const first = audio.context.currentTime + 0.3;
    recording.click = { tempo: Number($('click-tempo').value), first, period, next: first, audio };
    const schedule = () => {
      const click = recording?.click;
      if (!click) {
        return;
      }
      while (click.next < audio.context.currentTime + CLICK_AHEAD) {
        audio.click(click.next);
        click.next += click.period;
      }
    };
    schedule();
    recording.timer = setInterval(schedule, 100);
  }

  function stopRecording() {
    if (!recording) {
      return;
    }
    const { stream, source, processor, silent, chunks, start, rate, click, timer } = recording;
    recording = null;
    clearInterval(timer);
    processor.onaudioprocess = null;
    source.disconnect();
    processor.disconnect();
    silent.disconnect();
    for (const track of stream.getTracks()) {
      track.stop();
    }
    setAudioSession('playback');
    $('record-button').hidden = false;
    $('record-stop').hidden = true;
    const samples = join(chunks);
    // A click's beats: the bar before is left out, and the sound is heard
    // late by the output's latency, which the player follows.
    let clickBeats = null;
    if (click && start !== null) {
      const bpb = songInfo().bpb;
      const firstBeat = click.first + bpb * click.period - start + click.audio.reportedLatency();
      clickBeats = { tempo: click.tempo, firstBeat };
    }
    setPhrase(samples, rate, clickBeats);
  }

  function join(chunks) {
    const samples = new Float32Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      samples.set(chunk, offset);
      offset += chunk.length;
    }
    return samples;
  }

  async function openRecording(file) {
    beforeSound();
    stopPlayback();
    const audio = startAudio();
    let buffer;
    try {
      buffer = await audio.context.decodeAudioData(await file.arrayBuffer());
    } catch {
      status(`${file.name} could not be read as a recording.`);
      return;
    }
    if (buffer.duration > MAX_SECONDS) {
      status(`${file.name} is longer than ${MAX_SECONDS / 60} minutes. Record a shorter phrase.`);
      return;
    }
    // The channels mixed into one.
    const samples = new Float32Array(buffer.length);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < data.length; i++) {
        samples[i] += data[i] / buffer.numberOfChannels;
      }
    }
    setPhrase(samples, buffer.sampleRate, null);
  }

  // ---- The phrase

  async function setPhrase(samples, rate, click) {
    status('Finding the notes…');
    // The message is on screen before the work starts.
    await new Promise((resolve) => setTimeout(resolve, 30));
    let notes = null;
    const module = await loadModel();
    try {
      notes = module ? await module.findNotes(samples, rate) : null;
    } catch {
      notes = null;
    }
    if (!notes) {
      status('The note finder could not be loaded. Check the connection, and open the recording again.');
      return;
    }
    // Without a click, the beats are estimated from the notes until taps
    // set them, at the speed the person chooses: 1, or twice or half.
    const estimate = click ? null : estimateTempo(notes.map((note) => note.start), { around: songInfo().tempo });
    phrase = { samples, rate, notes, click, taps: [], offset: 0, estimate, speed: 1 };
    $('record-beats').hidden = false;
    $('tap-area').hidden = Boolean(click);
    update();
  }

  function update() {
    const seconds = Math.round((phrase.samples.length / phrase.rate) * 10) / 10;
    const found = `${seconds} s recorded, ${phrase.notes.length} ${phrase.notes.length === 1 ? 'note' : 'notes'} found.`;
    const { bpb, flats } = songInfo();
    let beats = null;
    let origin = 0;
    if (phrase.click) {
      beats = beatsAtTempo(phrase.click.tempo, phrase.click.firstBeat, phrase.samples.length / phrase.rate);
      origin = Math.round((phrase.click.firstBeat - beats[0]) * phrase.click.tempo / 60);
    } else if (phrase.taps.length >= 2) {
      beats = beatsFromTaps(phrase.taps, phrase.samples.length / phrase.rate);
      const first = Math.min(...phrase.taps);
      origin = beats ? beats.findIndex((time) => Math.abs(time - first) < 1e-9) : 0;
    } else if (phrase.estimate) {
      // The bar starts on the beat at the first note, within half a
      // sixteenth, which the sixteenth buttons can move.
      const tempo = phrase.estimate.tempo * phrase.speed;
      beats = beatsAtTempo(tempo, phrase.estimate.phase, phrase.samples.length / phrase.rate);
      const first = phrase.notes[0].start - 60 / tempo / 8;
      origin = Math.max(0, beats.findIndex((time) => time >= first));
    }
    const estimated = !phrase.click && phrase.taps.length < 2 && Boolean(phrase.estimate);
    $('record-speed').hidden = !estimated;
    $('tap-count').textContent = phrase.click ? '' : `${phrase.taps.length} ${phrase.taps.length === 1 ? 'tap' : 'taps'}`;
    if (!beats) {
      status(`${found} Play it back and tap each beat, starting on the first beat of a bar.`);
      $('record-result').textContent = '';
      $('record-insert').disabled = true;
      $('record-move').hidden = true;
      return;
    }
    const result = phraseText(phrase.notes, beats, { bpb, origin, flats, offset: phrase.offset });
    $('record-move').hidden = false;
    const steps = Math.abs(phrase.offset);
    $('move-amount').textContent = phrase.offset === 0
      ? 'Not moved'
      : `Moved ${steps} ${steps === 1 ? 'sixteenth' : 'sixteenths'} ${phrase.offset > 0 ? 'later' : 'earlier'}`;
    const tempo = phrase.click ? ''
      : estimated
        ? ` Estimated at about ${Math.round(result.tempo)} beats a minute. Tap the beats to set them exactly, or try twice or half as fast.`
        : ` The taps give about ${Math.round(result.tempo)} beats a minute.`;
    const snapped = result.snapped ? ' Some beats mixed sixteenths and triplets, so every note is on sixteenths.' : '';
    status(`${found}${tempo}${snapped}`);
    $('record-result').textContent = result.lines.join('\n');
    $('record-insert').disabled = result.lines.length === 0 || $('text').readOnly;
    phrase.lines = result.lines;
  }

  // ---- Playback and taps

  function play() {
    if (!phrase) {
      return;
    }
    beforeSound();
    stopPlayback();
    const audio = startAudio();
    const context = audio.context;
    const buffer = context.createBuffer(1, phrase.samples.length, phrase.rate);
    buffer.copyToChannel(phrase.samples, 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(audio.output);
    const start = context.currentTime + PLAY_DELAY;
    audio.fadeInBy(start);
    source.start(start);
    playback = { source, start, audio };
    source.onended = () => {
      if (playback?.source === source) {
        stopPlayback();
      }
    };
    $('tap-button').disabled = false;
    $('play-phrase').hidden = true;
    $('stop-phrase').hidden = false;
  }

  function stopPlayback() {
    if (!playback) {
      return;
    }
    const { source } = playback;
    playback = null;
    source.onended = null;
    try {
      source.stop();
    } catch {
      // Already stopped.
    }
    $('tap-button').disabled = true;
    $('play-phrase').hidden = false;
    $('stop-phrase').hidden = true;
  }

  // A tap, at the time its sound was heard: a time stamp on the
  // performance clock, taken back by the output's latency.
  function tap(event) {
    if (!playback || !phrase || phrase.click) {
      return;
    }
    const time = playback.audio.audibleTime(event.timeStamp) - playback.start;
    if (time >= 0) {
      phrase.taps.push(time);
      update();
    }
  }

  $('record-toggle').addEventListener('click', show);
  $('record-button').addEventListener('click', startRecording);
  $('record-stop').addEventListener('click', stopRecording);
  $('record-file').addEventListener('change', (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) {
      openRecording(file);
    }
  });
  $('play-phrase').addEventListener('click', play);
  $('stop-phrase').addEventListener('click', stopPlayback);
  $('tap-button').addEventListener('pointerdown', (event) => {
    event.preventDefault();
    tap(event);
  });
  // Trying the estimate twice or half as fast.
  for (const [id, factor] of [['speed-double', 2], ['speed-half', 0.5]]) {
    $(id).addEventListener('click', () => {
      if (phrase) {
        phrase.speed *= factor;
        update();
      }
    });
  }

  // Moving the phrase by sixteenths, to set where it falls in the bar.
  for (const [id, step] of [['move-earlier', -1], ['move-later', 1]]) {
    $(id).addEventListener('click', () => {
      if (phrase) {
        phrase.offset += step;
        update();
      }
    });
  }
  $('clear-taps').addEventListener('click', () => {
    if (phrase) {
      phrase.taps = [];
      update();
    }
  });
  // The space bar taps while the panel is open, except in the text.
  document.addEventListener('keydown', (event) => {
    if (event.code === 'Space' && !event.repeat && playback && !$('record-panel').hidden && event.target !== $('text')) {
      event.preventDefault();
      tap(event);
    }
  });
  $('record-insert').addEventListener('click', () => {
    if (phrase?.lines?.length) {
      insert(phrase.lines);
    }
  });

  // Stops a recording, keeping what it has, and the phrase playing, as
  // when the page is hidden.
  return {
    stop() {
      stopRecording();
      stopPlayback();
    },
  };
}
