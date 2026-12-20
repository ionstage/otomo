// Audio output: sampled instruments, the synthesised fallback, the
// autoplay scheduler and the count-in. The audio clock is the game's
// single time reference.
//
// A part plays the instrument its sound names, if one is loaded by that
// name (see loadInstrument). Any other part plays the synthesised
// fallback, so a slow or failed download never stops a song. See "Sounds"
// in section 9 of docs/design.md.

import { retimeStep } from './clock.js';
import { DEFAULT_KIT, kitNamed } from './drums.js';
import {
  bendRecording, chooseHit, chooseRecording, instrumentFiles, playbackRate, readInstrument, takeOverOffset,
} from './instruments.js';
import { midiToFrequency } from './pitch.js';
import { attackCurve, oscillatorHarmonics } from './synth.js';
import { fetchWithRetry } from './retry.js';

const SCHEDULE_AHEAD = 0.15;
const TICK_INTERVAL = 25;
const START_DELAY = 0.2;
// An autoplay note due longer ago than this, in seconds, is left out
// rather than played late, as when a song with several devices jumps ahead
// to where the group is after this device's audio was suspended.
const LATE_LIMIT = 0.1;

// The player's own part is slightly louder than autoplay. Each note is
// played at these levels times its loudness, which is 1 for a note with no
// velocity at full volume (see song.js).
const PLAYER_LEVEL = 0.3;
const AUTOPLAY_LEVEL = 0.2;
const CLICK_LEVEL = 0.25;

// The count-in's sound, sticks clicked together, loaded as an instrument
// by this name from its folder (see loadCountIn). Until it is loaded, or
// if it cannot be, the count-in is a beep, as it was. See "Count-in" in
// section 9 of docs/design.md.
export const COUNT_IN = 'count-in';

// The shared reverb: one impulse of noise that dies away, made in code so
// that no audio file is needed. It is a short room, the same for every
// song. Each part sends to it as much as its mix's reverb says.
const REVERB_LENGTH = 1.5;
// How fast the impulse dies away: by 60 dB over its length.
const REVERB_DECAY = Math.log(1000) / REVERB_LENGTH;

// The limiter's settings, in dB and seconds.
const LIMITER = { threshold: -1, knee: 0, ratio: 20, attack: 0.001, release: 0.1 };

// Pausing fades all output out over this time before freezing the clock,
// and resuming fades it back in. Stopping the output mid-waveform pops.
const PAUSE_FADE = 0.025;

// Stopping a song fades the voices still sounding over this time, at
// most, before they are cut and the song's mix is taken apart: an
// instrument's notes over its release, and drums quickly.
const STOP_FADE = 0.5;

// The output timestamp's lead is smoothed by this share of each new value,
// and values further than this from zero, in seconds, are ignored.
const STAMP_LEAD_SMOOTHING = 0.05;
const STAMP_LEAD_LIMIT = 1;

// Sampled instruments are played at these levels times a note's level.
// The recordings are prepared at a matched loudness, and a kit's sounds
// peak where the synthesised kit's do relative to each other. Measured so
// that the project's songs are about as loud as with the synthesised
// sounds they were mixed with (step 7 of docs/sounds-plan.md), then
// checked by ear.
const SAMPLE_LEVEL = 3;

// The time constant of a release that falls by 100 dB over its time, as a
// share of that time: 20 log10(e) / 100.
const RELEASE_CONSTANT = (20 * Math.LOG10E) / 100;
const DRUM_SAMPLE_LEVEL = 2.1;

// A sampled note starts with this fade in, in seconds, so that starting
// mid-wave never clicks.
const SAMPLE_ATTACK = 0.003;

// A slide that starts a note afresh fades the old one out over this time,
// and a bend that changes recording crossfades over CROSSFADE.
const SLIDE_FADE = 0.015;
const CROSSFADE = 0.03;

// A choked open hi-hat fades with this time constant, in seconds.
const CHOKE = 0.01;

// The synthesised fallback: one simple voice for any pitched instrument
// that is not loaded, never chosen by name. Drums that are not loaded play
// the synthesised kit below.
const FALLBACK = {
  oscillators: [{ type: 'triangle', gain: 0.8 }, { type: 'sine', gain: 0.3 }],
  attack: 0.01, decay: 0.2, sustain: 0.7, release: 0.1,
};

// The frequencies of the six square waves that make the metallic sound of
// the hi-hats and the cymbal, as on classic drum machines.
const METAL_RATIOS = [2, 3, 4.16, 5.43, 6.79, 8.21];
const METAL_BASE = 40;

// Each drum sound, synthesised from noise and oscillators. `level` is its
// loudness against the other drums, and `ring` how long it sounds, in
// seconds, however long the button is held.
const DRUMS = {
  kick: { level: 1.4, ring: 0.45 },
  snare: { level: 0.9, ring: 0.22 },
  'tom-low': { level: 1, ring: 0.5, pitch: 95 },
  'tom-mid': { level: 1, ring: 0.42, pitch: 130 },
  'tom-high': { level: 1, ring: 0.36, pitch: 175 },
  hihat: { level: 0.45, ring: 0.06 },
  'open-hihat': { level: 0.45, ring: 0.5 },
  cymbal: { level: 0.5, ring: 1.8 },
  rim: { level: 0.7, ring: 0.05 },
  tambourine: { level: 0.5, ring: 0.22 },
};

export class AudioEngine {
  constructor() {
    this.context = new AudioContext({ latencyHint: 'interactive' });
    this.output = this.context.createDynamicsCompressor();
    this.master = this.context.createGain();
    // A limiter after it catches only peaks close to full scale, so that
    // loud mix settings and the reverb do not clip.
    this.limiter = new DynamicsCompressorNode(this.context, LIMITER);
    this.output.connect(this.limiter).connect(this.master).connect(this.context.destination);
    // The reverb is before the master gain, so that pausing fades it too.
    this.reverb = this.context.createConvolver();
    this.reverb.buffer = this.reverbImpulse();
    this.reverb.connect(this.output);
    // Each part's way into the output, with its stereo position and reverb
    // (see busFor), and the player's own, set up for each song.
    this.buses = new Map();
    this.playerBus = null;
    this.pausing = null;
    this.stopping = null;
    this.voices = new Set();
    // Each recipe's oscillator waves, by instrument (see recipeWave).
    this.recipeWaves = new WeakMap();
    this.timer = null;
    this.queue = [];
    this.queueIndex = 0;
    this.songStart = 0;
    this.countInLength = 0;
    this.autoplayLevel = AUTOPLAY_LEVEL;
    this.stampLead = null;
    this.noiseBuffer = null;
    // The ringing open hi-hat of each player or autoplay part, which its
    // closed hi-hat cuts off.
    // By source, each sound another can cut off, as its last voice.
    this.cuttable = new Map();
    // Loaded instruments by name, each its description and its decoded
    // recordings by file, and those being loaded.
    this.instruments = new Map();
    this.loading = new Map();
    // How many times each kit's sound has been struck, so its hits take
    // turns.
    this.drumRounds = new Map();
  }

  // Loads an instrument from its folder, by a name that parts' sounds
  // use: its description, instrument.json, and every recording, decoded.
  // A name already loading from the same folder gives that load. Loading a
  // name again replaces it once the new one is ready. Throws if the
  // description is wrong or a file cannot be fetched or decoded, and the
  // name then plays the fallback.
  loadInstrument(name, folder) {
    const pending = this.loading.get(name);
    if (pending && pending.folder === folder) {
      return pending.promise;
    }
    const base = new URL(folder.endsWith('/') ? folder : `${folder}/`, globalThis.location?.href);
    const loading = (async () => {
      // The description is checked with the server each time, as its
      // recordings' names change when they do: a description from the
      // cache could name recordings that are gone. The recordings
      // themselves are cached as long as the browser keeps them.
      const response = await fetchWithRetry(new URL('instrument.json', base), { cache: 'no-cache' });
      if (!response.ok) {
        throw new Error(`Instrument ${name}: its description could not be fetched (${response.status}).`);
      }
      const instrument = readInstrument(await response.json());
      const buffers = new Map(await Promise.all(instrumentFiles(instrument).map(async (file) => {
        // A recording refused by a busy server, or lost on a poor
        // connection, is fetched again before its instrument gives up.
        const fileResponse = await fetchWithRetry(new URL(file, base));
        if (!fileResponse.ok) {
          throw new Error(`Instrument ${name}: ${file} could not be fetched (${fileResponse.status}).`);
        }
        return [file, await this.context.decodeAudioData(await fileResponse.arrayBuffer())];
      })));
      if (this.loading.get(name) === entry) {
        this.instruments.set(name, { instrument, buffers });
      }
      return instrument;
    })();
    const entry = { folder, promise: null };
    entry.promise = loading.finally(() => {
      if (this.loading.get(name) === entry) {
        this.loading.delete(name);
      }
    });
    this.loading.set(name, entry);
    return entry.promise;
  }

  // Lets an instrument's recordings go, to free their memory. Its notes
  // still sounding finish, and the name plays the fallback after.
  unloadInstrument(name) {
    this.instruments.delete(name);
    this.loading.delete(name);
  }

  isInstrumentLoaded(name) {
    return this.instruments.has(name);
  }

  // Must be called from a user gesture. The fade in is scheduled on the
  // clock as it stands, so it plays as soon as the clock runs again.
  resume() {
    this.pausing = null;
    this.fadeMaster(1);
    return this.context.resume();
  }

  // Suspends the context as its page is hidden, once the page's own sound
  // has stopped. iOS loses the output of a context left running in a
  // hidden page: back on the page it reports running, its clock moves and
  // its notes are scheduled, but nothing is heard. One the page suspended
  // itself plays again on resume, at the next tap.
  suspend() {
    return this.context.state === 'running' ? this.context.suspend() : Promise.resolve();
  }

  // The count-in starts at `countInStart` on the context's clock, or
  // shortly after now. With several devices it is a time the host sent,
  // which may already have passed if the message was slow: anything due
  // before now is left out. Autoplay plays at `autoplayShare` of its solo
  // level (see mix.js). `ownPart` is the player's own part, if any.
  startSong(song, autoplayParts, countInStart = this.context.currentTime + START_DELAY, autoplayShare = 1, ownPart = null) {
    this.stopSong();
    // Every part has its mix, autoplay or another player's. The player's
    // own part is always in the centre, but has its reverb.
    for (const part of song.parts) {
      this.buses.set(part, this.createBus(part.mix));
    }
    this.playerBus = ownPart ? this.createBus({ ...ownPart.mix, pan: 0 }) : null;
    const now = this.context.currentTime;
    // The count-in is at the song's start tempo.
    this.countInLength = -song.tempoMap.timeAt(-song.countIn.beats);
    this.songStart = countInStart + this.countInLength;
    this.autoplayLevel = AUTOPLAY_LEVEL * autoplayShare;
    for (const beat of song.countIn.clicks) {
      const time = this.songStart + song.tempoMap.timeAt(beat);
      if (time >= now) {
        this.click(time);
      }
    }
    this.queue = autoplayParts
      .flatMap((part) => part.notes.map((note) => ({ note, part })))
      .sort((a, b) => a.note.start - b.note.start);
    this.queueIndex = 0;
    while (this.queueIndex < this.queue.length && this.songStart + this.queue[this.queueIndex].note.start < now) {
      this.queueIndex++;
    }
    this.schedule();
    this.timer = setInterval(() => this.schedule(), TICK_INTERVAL);
  }

  // Suspending the context freezes its clock, so the song time, the
  // scheduled notes and the count-in all stop where they are and carry on
  // from there on resume. The song runs on for the length of the fade out
  // first. A resume during the fade cancels the suspend.
  pause() {
    const pausing = {};
    this.pausing = pausing;
    this.fadeMaster(0);
    return new Promise((resolve) => setTimeout(resolve, (PAUSE_FADE + 0.01) * 1000)).then(() => {
      if (this.pausing === pausing) {
        return this.context.suspend();
      }
    });
  }

  fadeMaster(level) {
    const now = this.context.currentTime;
    const gain = this.master.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(level, now + PAUSE_FADE);
  }

  // Stops the song after the output fades out, since cutting sounding
  // voices at once clicks. No more notes are scheduled meanwhile. The
  // output stays silent until fadeInBy or resume. A song started during
  // the fade is not stopped by it.
  fadeOutSong() {
    const stopping = {};
    this.stopping = stopping;
    clearInterval(this.timer);
    this.timer = null;
    this.fadeMaster(0);
    return new Promise((resolve) => setTimeout(resolve, (PAUSE_FADE + 0.01) * 1000)).then(() => {
      if (this.stopping === stopping) {
        this.stopSong();
      }
    });
  }

  // Brings the output back to full by `time` on the context's clock, such
  // as when a song's first notes sound after fadeOutSong. The shared
  // reverb's tail of the song before comes back with it, gently.
  fadeInBy(time) {
    const now = this.context.currentTime;
    const gain = this.master.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(1, Math.max(time, now + PAUSE_FADE));
  }

  // Ends a song that has played to the end, leaving its sound to ring
  // out: no more notes are scheduled, the notes still held fade over their
  // instrument's release, and drums and the reverb die away on their own.
  // The song's mix stays until the next song starts.
  endSong() {
    this.stopping = null;
    clearInterval(this.timer);
    this.timer = null;
    this.queue = [];
    for (const voice of this.voices) {
      voice.release?.();
    }
  }

  // Stops the song's sound. Voices still sounding, such as a cymbal
  // ringing on after endSong, fade out first (see STOP_FADE), since
  // cutting them at once clicks, and the song's mix is taken apart after
  // them. A count-in click has neither, and is cut at once, as it is
  // short and only ever waiting to sound.
  stopSong() {
    this.stopping = null;
    clearInterval(this.timer);
    this.timer = null;
    const now = this.context.currentTime;
    const fading = [];
    for (const voice of this.voices) {
      if (voice.choke) {
        voice.choke(now);
        fading.push(voice);
      } else if (voice.release) {
        voice.release(now);
        fading.push(voice);
      } else {
        voice.kill();
      }
    }
    const buses = [...this.buses.values(), this.playerBus].filter(Boolean);
    this.voices.clear();
    this.cuttable.clear();
    this.queue = [];
    this.buses.clear();
    this.playerBus = null;
    setTimeout(() => {
      for (const voice of fading) {
        voice.kill();
      }
      for (const bus of buses) {
        bus.disconnect();
      }
    }, STOP_FADE * 1000);
  }

  // A part's way into the output: a stereo position, and a send to the
  // reverb. Voices connect to its `input`. A panner in the centre turns a
  // mono voice down by 3 dB on each side, so the input turns it up by as
  // much: a part in the centre is as loud as before there was a mixer.
  createBus({ pan = 0, reverb = 0 } = {}) {
    const context = this.context;
    const input = context.createGain();
    input.gain.value = Math.SQRT2;
    const panner = context.createStereoPanner();
    panner.pan.value = pan;
    input.connect(panner).connect(this.output);
    const send = context.createGain();
    send.gain.value = reverb;
    panner.connect(send).connect(this.reverb);
    return {
      input,
      disconnect: () => {
        input.disconnect();
        panner.disconnect();
        send.disconnect();
      },
    };
  }

  // Where a part's voices go on this device: its bus, or the plain output
  // for a part the song does not have.
  busFor(part) {
    return this.buses.get(part)?.input ?? this.output;
  }

  // Where the player's own voices go.
  playerInput() {
    return this.playerBus?.input ?? this.output;
  }

  // Stereo noise that dies away, for the reverb.
  reverbImpulse() {
    const rate = this.context.sampleRate;
    const length = Math.round(rate * REVERB_LENGTH);
    const impulse = this.context.createBuffer(2, length, rate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-REVERB_DECAY * (i / rate));
      }
    }
    return impulse;
  }

  // Moves the song towards a count-in start of `countInStart`, for drift
  // between devices' clocks, a little at a time (see retimeStep). Notes
  // already scheduled keep their times, and the rest follow, as do the
  // roll and the judging, which use the song start too.
  retime(countInStart) {
    if (this.timer !== null) {
      this.songStart = retimeStep(this.songStart, countInStart + this.countInLength);
    }
  }

  // Schedules autoplay notes a short time ahead, so timer jitter does not
  // affect when they sound. Notes already well past are left out.
  schedule() {
    const now = this.context.currentTime;
    const until = now + SCHEDULE_AHEAD;
    while (this.queueIndex < this.queue.length) {
      const { note, part } = this.queue[this.queueIndex];
      const start = this.songStart + note.start;
      if (start > until) {
        break;
      }
      if (start < now - LATE_LIMIT) {
        this.queueIndex++;
        continue;
      }
      const level = this.autoplayLevel * note.loudness;
      const bus = this.busFor(part);
      if (part.buttons === 'drums') {
        this.drumHit(note.button, start, level, part, bus, part.sound);
      } else if (part.buttons === 'chords') {
        this.startChord(part.sound, note.midis, start, level, bus).release(this.songStart + note.end);
      } else {
        this.startVoice(part.sound, note.midi, start, level, bus).release(this.songStart + note.end);
      }
      this.queueIndex++;
    }
  }

  // Starts a player note now, at `loudness`. Returns a voice to release.
  noteOn(sound, midi, loudness = 1) {
    return this.startVoice(sound, midi, this.context.currentTime, PLAYER_LEVEL * loudness, this.playerInput());
  }

  // Starts another player's note or chord now, as their device sent it, at
  // the autoplay level, so that this device's own player stays the loudest,
  // and with the mix of their `part`.
  // Returns a voice whose notes setNotes() changes: a single note glides to
  // its new pitch, as the player's own does.
  otherNoteOn(sound, midis, loudness = 1, part = null) {
    const now = this.context.currentTime;
    const level = this.autoplayLevel * loudness;
    const bus = this.busFor(part);
    if (midis.length === 1) {
      const voice = this.startVoice(sound, midis[0], now, level, bus);
      return { setNotes: (notes) => (notes.length === 1 ? voice.setPitch(notes[0]) : null), release: (at) => voice.release(at) };
    }
    const chord = this.startChord(sound, midis, now, level, bus);
    return { setNotes: (notes) => chord.setChord(notes), release: (at) => chord.release(at) };
  }

  // Plays another player's drum sound now, at the autoplay level. Their
  // closed hi-hat cuts off only their own open hi-hat.
  otherDrumOn(button, player, loudness = 1, part = null) {
    this.drumHit(button, this.context.currentTime, this.autoplayLevel * loudness, `player ${player}`, this.busFor(part), part?.sound);
  }

  // Starts a player chord now, at `loudness`. Returns a voice to release.
  chordOn(sound, midis, loudness = 1) {
    return this.startChord(sound, midis, this.context.currentTime, PLAYER_LEVEL * loudness, this.playerInput());
  }

  // Plays a player's drum sound now, at `loudness`, on `kit`. It rings
  // out on its own.
  drumOn(button, loudness = 1, kit = 'pop-drums') {
    this.drumHit(button, this.context.currentTime, PLAYER_LEVEL * loudness, 'player', this.playerInput(), kit);
  }

  // Several voices at once, each turned down by the square root of their
  // number, so that a chord is not louder than a single note. Returns a
  // voice that changes or releases them together.
  startChord(soundName, midis, time, level, destination = this.output) {
    const start = (notes, at) => notes.map((midi) => this.startVoice(soundName, midi, at, level / Math.sqrt(notes.length), destination));
    let voices = start(midis, time);
    return {
      // Changes the chord of a sounding voice now.
      setChord: (newMidis) => {
        for (const voice of voices) {
          voice.release();
        }
        voices = start(newMidis, this.context.currentTime);
      },
      release: (at) => {
        for (const voice of voices) {
          voice.release(at);
        }
      },
    };
  }

  now() {
    return this.context.currentTime;
  }

  // Song time of the sound being heard at `performanceTime`, which is on the
  // performance.now() clock that event time stamps use.
  songTime(performanceTime = performance.now()) {
    return this.audibleTime(performanceTime) - this.songStart;
  }

  // The context time of the sound heard at `performanceTime`.
  //
  // Never later than the context's clock. Just after a resume, the output
  // timestamp can still be the one from before the pause, and extrapolating
  // from it would jump ahead by the length of the pause.
  //
  // Chrome's output timestamp allows for the output latency, Bluetooth
  // included. Safari's does not: it runs level with currentTime even with a
  // Bluetooth speaker reporting 190 ms. So the part of the reported latency
  // that the timestamp does not cover is taken off as well.
  audibleTime(performanceTime) {
    const context = this.context;
    const stamp = context.getOutputTimestamp?.();
    if (stamp && stamp.contextTime > 0 && stamp.performanceTime > 0) {
      this.trackStampLead(context.currentTime
        - (stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000));
      return Math.min(stamp.contextTime + (performanceTime - stamp.performanceTime) / 1000,
        context.currentTime) - this.missingLatency();
    }
    return context.currentTime - this.reportedLatency() - (performance.now() - performanceTime) / 1000;
  }

  reportedLatency() {
    return (this.context.outputLatency || 0) + (this.context.baseLatency || 0);
  }

  // How far the context's clock runs ahead of the output timestamp, smoothed
  // over calls, since currentTime moves in steps of a render quantum. A
  // stale timestamp just after a resume gives a value well out of range,
  // which is ignored.
  trackStampLead(value) {
    if (this.context.state !== 'running' || value < -STAMP_LEAD_LIMIT || value > STAMP_LEAD_LIMIT) {
      return;
    }
    this.stampLead = this.stampLead === null ? value : this.stampLead + (value - this.stampLead) * STAMP_LEAD_SMOOTHING;
  }

  // The output latency the output timestamp leaves out.
  missingLatency() {
    return this.stampLead === null ? 0 : Math.max(0, this.reportedLatency() - this.stampLead);
  }

  // A voice into `destination`, a part's bus or the plain output: the
  // instrument loaded as `soundName`, or the fallback.
  startVoice(soundName, midi, time, level, destination = this.output) {
    const loaded = this.instruments.get(soundName);
    if (loaded?.instrument.synth) {
      return this.startRecipeVoice(loaded.instrument, midi, time, level * SAMPLE_LEVEL, destination);
    }
    if (loaded?.instrument.kind === 'pitched') {
      return this.startSampledVoice(loaded, midi, time, level * SAMPLE_LEVEL, destination);
    }
    return this.startSynthVoice(midi, time, level, destination);
  }

  // A note of a sampled instrument: the nearest recording, tuned by its
  // playback rate and looped while held if it has a loop. A slide bends
  // it, changing to a nearer recording for a long bend, or starts it
  // afresh, as the instrument says. Releasing fades it over the
  // instrument's release.
  startSampledVoice({ instrument, buffers }, midi, time, level, destination) {
    const context = this.context;
    const envelope = context.createGain();
    const gain = envelope.gain;
    gain.setValueAtTime(0, time);
    gain.linearRampToValueAtTime(level, time + SAMPLE_ATTACK);
    envelope.connect(destination);
    const release = instrument.release;

    // Each recording sounding in the note, as a slide may overlap two.
    // `offset` is how far into the recording it was at `at`, playing at
    // `rate`, so that a recording taking over can start at the same place.
    const layers = new Set();
    let released = false;
    let finished = false;
    const finish = () => {
      if (!finished) {
        finished = true;
        envelope.disconnect();
        this.voices.delete(voice);
      }
    };
    const play = ({ recording, rate }, at, offset = 0, fade = 0) => {
      const source = context.createBufferSource();
      source.buffer = buffers.get(recording.file);
      source.playbackRate.value = rate;
      if (recording.loop) {
        source.loop = true;
        source.loopStart = recording.loop[0];
        source.loopEnd = recording.loop[1];
      }
      const layerGain = context.createGain();
      if (fade > 0) {
        layerGain.gain.setValueAtTime(0, at);
        layerGain.gain.linearRampToValueAtTime(1, at + fade);
      }
      source.connect(layerGain).connect(envelope);
      source.start(at, offset);
      const layer = { source, gain: layerGain, recording, at, offset, rate };
      source.onended = () => {
        layerGain.disconnect();
        layers.delete(layer);
        if (layers.size === 0) {
          finish();
        }
      };
      layers.add(layer);
      return layer;
    };
    const fadeOut = (layer, at, fade) => {
      layer.gain.gain.cancelScheduledValues(at);
      layer.gain.gain.setValueAtTime(layer.gain.gain.value, at);
      layer.gain.gain.linearRampToValueAtTime(0, at + fade);
      try {
        layer.source.stop(at + fade + 0.01);
      } catch {
        // Already stopped.
      }
    };
    const stopAll = (at) => {
      for (const layer of layers) {
        try {
          layer.source.stop(at);
        } catch {
          // Already stopped.
        }
      }
    };
    let current = play(chooseRecording(instrument, midi), time);

    const voice = {
      // Changes the pitch of a sounding voice now.
      setPitch: (newMidi) => {
        const now = Math.max(context.currentTime, current.at);
        if (instrument.slide === 'afresh') {
          fadeOut(current, now, SLIDE_FADE);
          current = play(chooseRecording(instrument, newMidi), now, 0, SAMPLE_ATTACK);
          return;
        }
        const elapsed = current.offset + (now - current.at) * current.rate;
        const choice = bendRecording(instrument, current.recording, newMidi);
        const offset = choice.recording === current.recording
          ? null
          : takeOverOffset(choice.recording, elapsed, buffers.get(choice.recording.file).duration);
        if (offset === null) {
          // The same recording retuned, or, where the nearer one is played
          // once and has already ended at this point of the note, the same
          // one stretched further.
          const rate = playbackRate(current.recording, newMidi);
          current.source.playbackRate.setValueAtTime(rate, now);
          current.offset = elapsed;
          current.at = now;
          current.rate = rate;
          return;
        }
        fadeOut(current, now, CROSSFADE);
        current = play(choice, now, offset, CROSSFADE);
      },
      release: (at = context.currentTime) => {
        if (released) {
          return;
        }
        released = true;
        if (gain.cancelAndHoldAtTime) {
          gain.cancelAndHoldAtTime(at);
        } else {
          gain.cancelScheduledValues(at);
          gain.setValueAtTime(at <= context.currentTime ? gain.value : level, at);
        }
        // A SoundFont's release: the level falls steadily in dB, by
        // 100 dB over the release time, as an exponential with this time
        // constant does.
        const fall = Math.max(current.recording.release ?? release, 0.01);
        gain.setTargetAtTime(0, at, fall * RELEASE_CONSTANT);
        stopAll(at + fall);
      },
      kill: () => {
        released = true;
        stopAll(0);
        finish();
      },
    };
    this.voices.add(voice);
    return voice;
  }

  // The wave an oscillator of a recipe plays for a note: its harmonics,
  // with the recipe's filter for that note, kept for the next note alike.
  recipeWave(instrument, index, midi) {
    const recipe = instrument.synth;
    const key = `${instrument.name} ${index} ${recipe.filter ? midi : ''}`;
    let waves = this.recipeWaves.get(instrument);
    if (!waves) {
      waves = new Map();
      this.recipeWaves.set(instrument, waves);
    }
    let wave = waves.get(key);
    if (!wave) {
      const { real, imag } = oscillatorHarmonics(recipe, recipe.oscillators[index], midiToFrequency(midi));
      wave = this.context.createPeriodicWave(Float32Array.from(real), Float32Array.from(imag), { disableNormalization: true });
      waves.set(key, wave);
    }
    return wave;
  }

  // A note of an instrument made in code: its oscillators, all starting
  // together, at the recipe's gain, rising over its attack and settling
  // from any punch. A slide bends them. Releasing ends the note over the
  // recipe's release. See js/synth.js, which renders the same notes.
  startRecipeVoice(instrument, midi, time, level, destination) {
    const context = this.context;
    const recipe = instrument.synth;
    const peak = level * recipe.gain;
    const envelope = context.createGain();
    const gain = envelope.gain;
    gain.setValueAtTime(0, time);
    if (recipe.attack > 0) {
      gain.setValueCurveAtTime(attackCurve(recipe).map((value) => value * peak), time, recipe.attack);
    } else {
      gain.setValueAtTime(peak * (recipe.punch?.level ?? 1), time);
    }
    if (recipe.punch) {
      gain.setTargetAtTime(peak, time + recipe.attack, recipe.punch.settle / 3);
    }
    envelope.connect(destination);
    const frequency = midiToFrequency(midi);
    const oscillators = recipe.oscillators.map((oscillator, i) => {
      const node = context.createOscillator();
      node.setPeriodicWave(this.recipeWave(instrument, i, midi));
      node.frequency.value = frequency;
      node.detune.value = oscillator.detune;
      node.connect(envelope);
      node.start(time);
      return node;
    });

    let released = false;
    let finished = false;
    const finish = () => {
      if (!finished) {
        finished = true;
        envelope.disconnect();
        this.voices.delete(voice);
      }
    };
    const stopAll = (at) => {
      for (const node of oscillators) {
        try {
          node.stop(at);
        } catch {
          // Already stopped.
        }
      }
    };
    const voice = {
      // Changes the pitch of a sounding voice now: the oscillators bend.
      setPitch: (newMidi) => {
        const now = Math.max(context.currentTime, time);
        for (const node of oscillators) {
          node.frequency.setValueAtTime(midiToFrequency(newMidi), now);
        }
      },
      release: (at = context.currentTime) => {
        if (released) {
          return;
        }
        released = true;
        // The fall starts from whatever level the note has then, as a
        // release is often set when the note starts, long before it. (A
        // straight ramp would start from the last change scheduled, the
        // end of the attack, and fade over the whole note.) It is all but
        // silent after the recipe's release.
        const end = Math.max(at, time + recipe.attack);
        if (gain.cancelAndHoldAtTime) {
          gain.cancelAndHoldAtTime(end);
        } else {
          gain.cancelScheduledValues(end);
        }
        gain.setTargetAtTime(0, end, Math.max(recipe.release, 0.001) / 5);
        stopAll(end + recipe.release + 0.01);
      },
      kill: () => {
        released = true;
        stopAll(0);
        finish();
      },
    };
    oscillators[0].onended = finish;
    this.voices.add(voice);
    return voice;
  }

  // A voice of the synthesised fallback.
  startSynthVoice(midi, time, level, destination) {
    const context = this.context;
    const sound = FALLBACK;
    const frequency = midiToFrequency(midi);
    const envelope = context.createGain();
    const gain = envelope.gain;
    gain.setValueAtTime(0, time);
    gain.linearRampToValueAtTime(level, time + sound.attack);
    gain.setTargetAtTime(level * sound.sustain, time + sound.attack, sound.decay / 3);
    envelope.connect(destination);

    const input = envelope;
    const oscillators = sound.oscillators.map(({ type, gain: oscillatorGain, detune = 0 }) => {
      const oscillator = context.createOscillator();
      oscillator.type = type;
      oscillator.frequency.value = frequency;
      oscillator.detune.value = detune;
      const mix = context.createGain();
      mix.gain.value = oscillatorGain;
      oscillator.connect(mix).connect(input);
      oscillator.start(time);
      return oscillator;
    });

    let released = false;
    const stopAll = (at) => {
      for (const oscillator of oscillators) {
        try {
          oscillator.stop(at);
        } catch {
          // Already stopped.
        }
      }
    };
    const voice = {
      // Changes the pitch of a sounding voice now.
      setPitch: (newMidi) => {
        const now = context.currentTime;
        for (const oscillator of oscillators) {
          oscillator.frequency.setValueAtTime(midiToFrequency(newMidi), now);
        }
      },
      release: (at = context.currentTime) => {
        if (released) {
          return;
        }
        released = true;
        if (gain.cancelAndHoldAtTime) {
          gain.cancelAndHoldAtTime(at);
        } else {
          gain.cancelScheduledValues(at);
          gain.setValueAtTime(at <= context.currentTime ? gain.value : level * sound.sustain, at);
        }
        gain.setTargetAtTime(0, at, sound.release / 4);
        stopAll(at + sound.release * 1.5);
      },
      kill: () => {
        released = true;
        stopAll(0);
        envelope.disconnect();
        this.voices.delete(voice);
      },
    };
    oscillators[0].onended = () => {
      envelope.disconnect();
      this.voices.delete(voice);
    };
    this.voices.add(voice);
    return voice;
  }

  // A drum sound at `time`: the sound of `button` in the kit `kitName`,
  // from its recordings when loaded, or else synthesised as the built
  // kit's sound for that button. `source` is who plays it, the player or
  // an autoplay part, so that a sound cuts off only that source's sounds,
  // as a closed hi-hat ends an open one.
  drumHit(button, time, level, source, destination = this.output, kitName = 'pop-drums') {
    const loaded = this.instruments.get(kitName);
    const kit = loaded?.instrument.kind === 'drums' ? loaded.instrument.kit : kitNamed(kitName);
    const id = kit.buttons[button]?.sound;
    if (!id) {
      return;
    }
    const voice = loaded?.instrument.kind === 'drums' && loaded.instrument.sounds[id]
      ? this.sampledDrum(loaded, kitName, id, time, level * DRUM_SAMPLE_LEVEL, destination)
      : this.synthDrum(DEFAULT_KIT.buttons[button].sound, time, level, destination);
    const sounding = this.cuttable.get(source) ?? new Map();
    this.cuttable.set(source, sounding);
    for (const ended of kit.cuts[id] ?? []) {
      const last = sounding.get(ended);
      if (last && last.time < time) {
        last.voice.choke(time);
      }
    }
    if (Object.values(kit.cuts).some((ended) => ended.includes(id))) {
      sounding.set(id, { voice, time });
    }
  }

  // A recorded drum sound, ringing out on its own. Its hits take turns.
  sampledDrum({ instrument, buffers }, kitName, id, time, level, destination) {
    const context = this.context;
    const key = `${kitName} ${id}`;
    const round = this.drumRounds.get(key) ?? 0;
    this.drumRounds.set(key, round + 1);
    const { hit, rate } = chooseHit(instrument, id, round);
    const node = context.createBufferSource();
    node.buffer = buffers.get(hit.file);
    node.playbackRate.value = rate;
    const out = context.createGain();
    out.gain.value = level;
    node.connect(out).connect(destination);
    node.start(time);
    const voice = {
      kill: () => {
        try {
          node.stop(0);
        } catch {
          // Already stopped.
        }
        out.disconnect();
        this.voices.delete(voice);
      },
      // Fades the sound out quickly from `at`.
      choke: (at) => {
        out.gain.cancelScheduledValues(at);
        out.gain.setValueAtTime(level, at);
        out.gain.setTargetAtTime(0, at, CHOKE);
        try {
          node.stop(at + CHOKE * 10);
        } catch {
          // Already stopped.
        }
      },
    };
    node.onended = () => {
      out.disconnect();
      this.voices.delete(voice);
    };
    this.voices.add(voice);
    return voice;
  }

  // A synthesised drum sound, the fallback for a kit that is not loaded.
  synthDrum(id, time, level, destination) {
    const drum = DRUMS[id];
    const context = this.context;
    const nodes = [];
    const out = context.createGain();
    out.gain.value = level * drum.level;
    out.connect(destination);
    const end = time + drum.ring;

    // An envelope that peaks at `time` and decays to silence by `end`.
    const envelope = (peak, decay = drum.ring, to = out) => {
      const gain = context.createGain();
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(peak, time + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.001, time + decay);
      gain.connect(to);
      return gain;
    };
    const filter = (type, frequency, q = 1, to) => {
      const node = context.createBiquadFilter();
      node.type = type;
      node.frequency.value = frequency;
      node.Q.value = q;
      node.connect(to);
      return node;
    };
    const oscillator = (type, frequency, to) => {
      const node = context.createOscillator();
      node.type = type;
      node.frequency.value = frequency;
      node.connect(to);
      node.start(time);
      node.stop(end);
      nodes.push(node);
      return node;
    };
    const noise = (to) => {
      const node = context.createBufferSource();
      node.buffer = this.noise();
      node.connect(to);
      node.start(time);
      node.stop(end);
      nodes.push(node);
      return node;
    };
    const metal = (to, base = METAL_BASE) => {
      for (const ratio of METAL_RATIOS) {
        oscillator('square', base * ratio, to);
      }
    };

    switch (id) {
      case 'kick': {
        const body = oscillator('sine', 150, envelope(1));
        body.frequency.setValueAtTime(150, time);
        body.frequency.exponentialRampToValueAtTime(45, time + 0.12);
        noise(filter('lowpass', 1500, 1, envelope(0.3, 0.01)));
        break;
      }
      case 'snare': {
        noise(filter('highpass', 1200, 0.7, envelope(0.8)));
        const body = oscillator('triangle', 220, envelope(0.6, 0.1));
        body.frequency.setValueAtTime(220, time);
        body.frequency.exponentialRampToValueAtTime(170, time + 0.08);
        break;
      }
      case 'tom-low':
      case 'tom-mid':
      case 'tom-high': {
        const body = oscillator('sine', drum.pitch * 1.6, envelope(1));
        body.frequency.setValueAtTime(drum.pitch * 1.6, time);
        body.frequency.exponentialRampToValueAtTime(drum.pitch, time + 0.1);
        noise(filter('bandpass', drum.pitch * 8, 1, envelope(0.15, 0.03)));
        break;
      }
      case 'hihat':
      case 'open-hihat': {
        const tone = envelope(0.6);
        metal(filter('bandpass', 10000, 1, filter('highpass', 7000, 0.7, tone)));
        noise(filter('highpass', 8000, 0.7, envelope(0.3)));
        break;
      }
      case 'cymbal': {
        metal(filter('bandpass', 8000, 0.6, filter('highpass', 5000, 0.7, envelope(0.5))), METAL_BASE * 1.3);
        noise(filter('highpass', 6000, 0.7, envelope(0.6)));
        break;
      }
      case 'rim': {
        const click = filter('bandpass', 1800, 2, envelope(1));
        oscillator('triangle', 1700, click);
        oscillator('square', 480, click);
        break;
      }
      case 'tambourine': {
        // A few jingles in quick succession.
        const gain = context.createGain();
        gain.gain.setValueAtTime(0, time);
        gain.connect(out);
        const jingles = filter('bandpass', 9000, 1.5, gain);
        noise(jingles);
        metal(jingles, METAL_BASE * 2.1);
        for (const [offset, peak] of [[0, 1], [0.018, 0.7], [0.04, 0.5]]) {
          gain.gain.setValueAtTime(peak, time + offset);
          gain.gain.exponentialRampToValueAtTime(0.05, time + offset + 0.015);
        }
        gain.gain.exponentialRampToValueAtTime(0.001, end);
        break;
      }
    }

    const voice = {
      kill: () => {
        for (const node of nodes) {
          try {
            node.stop(0);
          } catch {
            // Already stopped.
          }
        }
        out.disconnect();
        this.voices.delete(voice);
      },
      // Fades the sound out quickly from `at`.
      choke: (at) => {
        out.gain.cancelScheduledValues(at);
        out.gain.setValueAtTime(level * drum.level, at);
        out.gain.setTargetAtTime(0, at, CHOKE);
      },
    };
    nodes[0].onended = () => {
      out.disconnect();
      this.voices.delete(voice);
    };
    this.voices.add(voice);
    return voice;
  }

  // Two seconds of white noise, made once and shared by the drums.
  noise() {
    if (!this.noiseBuffer) {
      const length = this.context.sampleRate * 2;
      this.noiseBuffer = this.context.createBuffer(1, length, this.context.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    return this.noiseBuffer;
  }

  // Loads the count-in's sound from `folder`, once; failing, the count-in
  // stays a beep.
  loadCountIn(folder) {
    if (!this.isInstrumentLoaded(COUNT_IN) && !this.loading.has(COUNT_IN)) {
      this.loadInstrument(COUNT_IN, folder).catch(() => {});
    }
  }

  // A count at `time`: the count-in's sound if `name` is loaded, its hits
  // in turn, or a beep. The listening page names a candidate instead.
  click(time, name = COUNT_IN) {
    const loaded = this.instruments.get(name);
    if (loaded?.instrument.kind === 'click') {
      const hits = loaded.instrument.sounds.click;
      const round = this.drumRounds.get(name) ?? 0;
      this.drumRounds.set(name, round + 1);
      const source = this.context.createBufferSource();
      source.buffer = loaded.buffers.get(hits[round % hits.length].file);
      source.connect(this.output);
      source.start(time);
      const voice = {
        kill: () => {
          try {
            source.stop(0);
          } catch {
            // Already stopped.
          }
          source.disconnect();
          this.voices.delete(voice);
        },
      };
      source.onended = () => {
        source.disconnect();
        this.voices.delete(voice);
      };
      this.voices.add(voice);
      return;
    }
    const context = this.context;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = 'square';
    oscillator.frequency.value = 1000;
    envelope.gain.setValueAtTime(CLICK_LEVEL, time);
    envelope.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
    oscillator.connect(envelope).connect(this.output);
    oscillator.start(time);
    oscillator.stop(time + 0.06);
    const voice = {
      kill: () => {
        try {
          oscillator.stop(0);
        } catch {
          // Already stopped.
        }
        envelope.disconnect();
        this.voices.delete(voice);
      },
    };
    oscillator.onended = () => {
      envelope.disconnect();
      this.voices.delete(voice);
    };
    this.voices.add(voice);
  }
}
