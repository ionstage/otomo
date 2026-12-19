// The candidates for each instrument, compared by ear on the listening page
// (see docs/sounds-plan.md). tools/prepare-sounds.js prepares them.
//
// Each source names where its recordings and licence are, and the licence
// check looks for `licenceMark` in the licence file when it is fetched.
// Each candidate says how its recordings are found:
// - sfz: SFZ mappings, the recordings a key plays at the default velocity.
//   `parts` lets sections cover their own ranges, as strings do.
// - sf2: a SoundFont preset, read by range requests.
// - files: one file per note, named by note, as midi-js-soundfonts has.
// Drum kits give, for each of the ten sounds in js/drums.js, the key that
// plays it.
//
// Some SoundFont presets are synths, a short looped sample shaped by a
// volume envelope, and others are several layers at once (see "What the
// listening pages found" in docs/instruments-plan.md). A candidate may say:
// Every SoundFont candidate is played as a synth plays it: each zone's
// loop written out and its volume envelope applied, and both sides of a
// stereo pair mixed, held or fading alike.
// - layers: keep every layer of a held preset, not only the first, each
//   pitched to the recording's note and with its own envelope.
// - pitchCheck: { mode, reason }: a check that only warns, keeping every
//   recording, or is skipped, for recordings that confuse the measure,
//   with the reason.
// - holdLayers: the starts of the names of samples whose layers hold
//   their level once risen, rather than falling to their sustain level, as a pad does.
// - join: each note made of several, as [{ interval, gain }], such as a
//   power chord: each other note is taken from the key `interval`
//   semitones above the root's recording and pitched to fit. A drum kit's
//   sound may instead be { join: [{ key, at }] }, keys joined into one
//   recording, each starting `at` seconds in.

// The velocity the recordings are chosen at: the game's default, 0.8.
export const VELOCITY = 102;

// The velocity a SoundFont is played at: MuseScore's for a note with no
// dynamic, mf, as the SoundFonts are prepared as MuseScore plays them
// (see "The sound tool's four gaps" in section 9 of docs/design.md).
export const SOUNDFONT_VELOCITY = 80;

// One recording every this many semitones.
export const STEP = 3;

const CC0 = { licence: 'CC0 1.0', licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/', licenceMark: 'CC0 1.0 Universal' };

const SOURCES = {
  vsco: {
    work: 'VS Chamber Orchestra: Community Edition (VSCO 2 CE)',
    author: 'Versilian Studios: Sam Gossner, Simon Dalzell and Elan Hickler',
    url: 'https://github.com/sgossner/VSCO-2-CE',
    repo: 'sgossner/VSCO-2-CE', branch: 'SFZ', licenceFile: 'LICENSE', ...CC0,
  },
  vcsl: {
    work: 'Versilian Community Sample Library (VCSL)',
    author: 'Versilian Studios',
    url: 'https://github.com/sgossner/VCSL',
    // The sfz branch has no licence file of its own: master's applies.
    repo: 'sgossner/VCSL', branch: 'sfz', licenceFile: 'https://raw.githubusercontent.com/sgossner/VCSL/master/LICENSE', ...CC0,
  },
  salamander: {
    work: 'Salamander Grand Piano V3',
    author: 'Alexander Holm, mapped in SFZ by kinwie',
    url: 'https://github.com/sfzinstruments/SalamanderGrandPiano',
    repo: 'sfzinstruments/SalamanderGrandPiano', branch: 'master', licenceFile: 'LICENSE',
    licence: 'CC BY 3.0', licenceUrl: 'https://creativecommons.org/licenses/by/3.0/', licenceMark: 'Attribution 3.0 Unported',
  },
  ixox: {
    work: 'Ixox Flute',
    author: 'Xavier Hosxe, mapped in SFZ by kinwie',
    url: 'https://github.com/sfzinstruments/Ixox.Flute',
    repo: 'sfzinstruments/Ixox.Flute', branch: 'master', licenceFile: 'LICENSE',
    licence: 'CC BY 4.0', licenceUrl: 'https://creativecommons.org/licenses/by/4.0/', licenceMark: 'Attribution 4.0 International',
  },
  growlybass: {
    work: 'Growlybass',
    author: 'Karoryfer Lecolds',
    url: 'https://github.com/sfzinstruments/karoryfer.growlybass',
    repo: 'sfzinstruments/karoryfer.growlybass', branch: 'master', licenceFile: 'LICENSE', ...CC0,
  },
  dsmolken: {
    work: 'Double bass (1958 Otto Rubner)',
    author: 'D. Smolken',
    url: 'https://github.com/sfzinstruments/dsmolken.double-bass',
    repo: 'sfzinstruments/dsmolken.double-bass', branch: 'master', licenceFile: 'LICENSE', ...CC0,
  },
  meatbass: {
    work: 'Meatbass',
    author: 'Karoryfer Lecolds: D. Smolken, recorded by Ludwik Zamenhof',
    url: 'https://github.com/sfzinstruments/karoryfer.meatbass',
    repo: 'sfzinstruments/karoryfer.meatbass', branch: 'master', licenceFile: 'LICENSE', ...CC0,
  },
  sneakybass: {
    work: 'Sneakybass',
    author: 'Karoryfer Lecolds',
    url: 'https://github.com/sfzinstruments/karoryfer.sneakybass',
    repo: 'sfzinstruments/karoryfer.sneakybass', branch: 'main', licenceFile: 'LICENSE', ...CC0,
  },
  virtuosity: {
    work: 'Virtuosity Drums',
    author: 'Karoryfer Lecolds, played by Austin McMahon at Virtuosity Musical Instruments',
    url: 'https://github.com/sfzinstruments/virtuosity_drums',
    repo: 'sfzinstruments/virtuosity_drums', branch: 'master', licenceFile: 'LICENSE', ...CC0,
  },
  unruly: {
    work: 'Unruly Drums',
    author: 'Karoryfer Lecolds',
    url: 'https://github.com/sfzinstruments/karoryfer.unruly-drums',
    repo: 'sfzinstruments/karoryfer.unruly-drums', branch: 'main', licenceFile: 'LICENSE', ...CC0,
  },
  fsbsDist1: {
    work: 'Electric Guitar FSBS bridge pickups (dist1), 2022-09-11',
    author: 'FreePats',
    url: 'https://github.com/freepats/electric-guitar-FSBS-dist1',
    repo: 'freepats/electric-guitar-FSBS-dist1', branch: 'main', licenceFile: 'LICENSE.txt', ...CC0,
  },
  musescore: {
    work: 'MuseScore_General.sf2 0.2',
    author: 'S. Christian Collins, from FluidR3Mono by Michael Cowgill and Fluid (R3) by Frank Wen',
    url: 'https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/',
    file: 'https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf2',
    licenceFile: 'https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General_License.md',
    licence: 'MIT', licenceUrl: 'https://opensource.org/license/mit', licenceMark: 'Permission is hereby granted, free of charge',
  },
  fluidr3: {
    work: 'FluidR3_GM, rendered by midi-js-soundfonts',
    author: 'Frank Wen (Fluid R3), rendered by Benjamin Gleitzman',
    url: 'https://github.com/gleitz/midi-js-soundfonts',
    repo: 'gleitz/midi-js-soundfonts', branch: 'gh-pages', licenceFile: 'LICENSE.txt',
    // The repository is under MIT and Fluid R3 is under MIT, but the
    // repository's README says its Fluid renders are under CC BY 3.0, so
    // both are credited.
    licence: 'MIT (Fluid R3); CC BY 3.0 according to the renders\' README',
    licenceUrl: 'https://opensource.org/license/mit', licenceMark: 'Permission is hereby granted, free of charge',
  },
};

// What is the same for every candidate of an instrument. The label is the
// instrument's common name, which players see for a part that plays it
// (see "Parts named by their instruments" in section 9 of
// docs/design.md). The range is the
// widest the instrument is used over, cut to what each candidate covers.
// A sustained instrument is looped while held, and the others play their
// recording once, until it has faded. The release is how long a released
// note takes to fall by 100 dB, as a SoundFont's; a SoundFont's
// candidate takes each recording's from its zones instead.
const INSTRUMENTS = {
  piano: { label: 'Piano', description: 'an acoustic grand piano', program: 0, range: [21, 108], slide: 'afresh', release: 0.3 },
  strings: { label: 'Strings', description: 'a string section: violins, violas and cellos', program: 48, range: [36, 100], slide: 'bend', release: 0.3, sustained: true },
  flute: { label: 'Flute', description: 'a concert flute', program: 73, range: [59, 98], slide: 'bend', release: 0.15, sustained: true },
  trumpet: { label: 'Trumpet', description: 'a trumpet', program: 56, range: [52, 86], slide: 'bend', release: 0.12, sustained: true },
  'electric-bass': { label: 'Electric bass', description: 'a bass guitar, played with the fingers', program: 33, range: [28, 67], slide: 'bend', release: 0.1 },
  'acoustic-bass': { label: 'Double bass', description: 'a plucked double bass, as in jazz', program: 32, range: [28, 67], slide: 'afresh', release: 0.15 },
  'pop-kit': { kind: 'drums', label: 'Drum kit', description: 'a drum kit for pop', program: 0 },
  // Added by docs/instruments-plan.md. Their settings are first tries,
  // to hear the sound tool's fixes, and are settled with the rest in
  // its steps 2 and 5.
  'synth-bass': { label: 'Synth bass', description: 'a synthesizer bass', program: 38, range: [28, 67], slide: 'afresh', release: 0.1 },
  'synth-bell': { label: 'Synth bell', description: 'a synthesizer bell over a soft pad', program: 88, range: [48, 96], slide: 'bend', release: 0.4, sustained: true },
  'distortion-guitar': { label: 'Distortion guitar', description: 'an electric guitar through a distortion pedal', program: 30, range: [40, 86], slide: 'afresh', release: 0.15 },
  'rock-guitar': { label: 'Rock guitar', description: 'a distorted electric guitar playing power chords', program: 30, range: [36, 85], slide: 'afresh', release: 0.15 },
  'synth-drums': { kind: 'drums', label: 'Synth drums', description: 'a drum machine of the 1980s', program: 25 },
};

// The keys of General MIDI's percussion map for the ten sounds.
const GM_KIT = {
  kick: 36, snare: 38, rim: 37, 'tom-low': 41, 'tom-mid': 45, 'tom-high': 48,
  hihat: 42, 'open-hihat': 46, cymbal: 49, tambourine: 54,
};

const LIST = [
  { id: 'piano-vcsl-steinway', instrument: 'piano', title: 'VCSL Steinway B grand', source: 'vcsl', type: 'sfz',
    parts: [{ sfz: 'Chordophones/Zithers/Grand Piano, Steinway B.sfz' }] },
  { id: 'piano-vcsl-yamaha', instrument: 'piano', title: 'VCSL Yamaha upright', source: 'vcsl', type: 'sfz',
    parts: [{ sfz: 'Chordophones/Zithers/Upright Piano, Yamaha.sfz' }] },
  { id: 'piano-salamander', instrument: 'piano', title: 'Salamander Grand Piano', source: 'salamander', type: 'sfz',
    parts: [{ sfz: 'Salamander Grand Piano V3.sfz' }] },
  // MuseScore General's list of sample sources credits some presets'
  // recordings separately, and their credit is kept. Its instruments keep
  // its own balance between their notes, as its author set it by ear: its
  // piano's G#5, which has a hard strike, is well below G5, and matching
  // each recording's loudness undid that (see recordingGains). Its
  // attenuation counts at 0.4, as FluidSynth, and so MuseScore, plays it.
  { id: 'piano-musescore', instrument: 'piano', title: 'MuseScore General grand piano', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 0, credit: '"Splendid Grand" for AKAI S5000, a Steinway Model D, by AKAI, edited by S. Christian Collins, public domain' },

  { id: 'strings-vsco', instrument: 'strings', title: 'VSCO 2 CE violins, violas and cellos', source: 'vsco', type: 'sfz',
    parts: [
      { sfz: 'CelloEnsSusVib.sfz', low: 36, high: 47 },
      { sfz: 'ViolaEnsSusVib.sfz', low: 48, high: 59 },
      { sfz: 'ViolinEnsSusVib.sfz', low: 60, high: 100 },
    ] },
  { id: 'strings-musescore', instrument: 'strings', title: 'MuseScore General strings', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 48 },
  { id: 'strings-fluidr3', instrument: 'strings', title: 'FluidR3_GM string ensemble', source: 'fluidr3', type: 'files',
    folder: 'FluidR3_GM/string_ensemble_1-mp3' },

  { id: 'flute-vsco', instrument: 'flute', title: 'VSCO 2 CE flute', source: 'vsco', type: 'sfz',
    parts: [{ sfz: 'FluteSusVib.sfz' }] },
  { id: 'flute-ixox', instrument: 'flute', title: 'Ixox Flute', source: 'ixox', type: 'sfz',
    parts: [{ sfz: 'Ixox Flute.sfz' }] },
  { id: 'flute-musescore', instrument: 'flute', title: 'MuseScore General flute', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 73 },

  { id: 'trumpet-vsco', instrument: 'trumpet', title: 'VSCO 2 CE trumpet', source: 'vsco', type: 'sfz',
    parts: [{ sfz: 'TrumpetSus.sfz' }] },
  { id: 'trumpet-musescore', instrument: 'trumpet', title: 'MuseScore General trumpet', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 56, credit: 'uncredited, public domain' },

  // Growlybass and Sneakybass map each recording an octave above the note
  // it sounds, as bass parts are written.
  { id: 'electric-bass-growlybass', instrument: 'electric-bass', title: 'Karoryfer Growlybass (a Jazz Bass)', source: 'growlybass', type: 'sfz',
    parts: [{ sfz: 'growlybass_clean.sfz', shift: -12 }] },
  { id: 'electric-bass-musescore', instrument: 'electric-bass', title: 'MuseScore General fingered bass', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 33 },

  { id: 'acoustic-bass-vsco', instrument: 'acoustic-bass', title: 'VSCO 2 CE double bass, plucked', source: 'vsco', type: 'sfz',
    parts: [{ sfz: 'ContrabassPizz.sfz' }] },
  { id: 'acoustic-bass-dsmolken', instrument: 'acoustic-bass', title: 'dsmolken double bass, plucked', source: 'dsmolken', type: 'sfz',
    parts: [{ sfz: 'd_smolken_rubner_bass_pizz.sfz' }] },
  { id: 'acoustic-bass-meatbass', instrument: 'acoustic-bass', title: 'Karoryfer Meatbass, plucked', source: 'meatbass', type: 'sfz',
    parts: [{ sfz: 'Programs/04_pizz.sfz' }] },
  { id: 'acoustic-bass-sneakybass', instrument: 'acoustic-bass', title: 'Karoryfer Sneakybass, plucked', source: 'sneakybass', type: 'sfz',
    parts: [{ sfz: 'Programs/02-sneakybass_pluck.sfz', shift: -12 }] },
  { id: 'acoustic-bass-musescore', instrument: 'acoustic-bass', title: 'MuseScore General acoustic bass', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 32 },

  // Virtuosity Drums has two toms, so its mid tom is the high tom played
  // three semitones lower.
  { id: 'pop-kit-virtuosity', instrument: 'pop-kit', title: 'Virtuosity Drums', source: 'virtuosity', type: 'sfz',
    sfz: 'Programs/01-basic-kit.sfz',
    keys: { ...GM_KIT, 'tom-mid': { key: 48, tune: -300 } } },
  // Unruly Drums' toms are snare drums with their snares off. Its dirty
  // layer is left out, and the tambourine is VCSL's.
  { id: 'pop-kit-unruly', instrument: 'pop-kit', title: 'Unruly Drums with the VCSL tambourine', source: 'unruly', type: 'sfz',
    sfz: 'Programs/01-kit-sticks.sfz', exclude: 'dirty',
    keys: {
      ...GM_KIT, 'tom-mid': 45, 'tom-high': 47,
      tambourine: { source: 'vcsl', sfz: ['Idiophones/Struck Idiophones/Tambourine 1.sfz', 'Idiophones/Struck Idiophones/Tambourine 2.sfz'], key: 60 },
    } },
  // MuseScore General's kit keeps its own balance between its sounds, its
  // attenuation at 0.4 as FluidSynth plays it, which the user preferred by
  // ear to the synthesised kit's balance the other kits keep.
  { id: 'pop-kit-musescore', instrument: 'pop-kit', title: 'MuseScore General standard kit', source: 'musescore', type: 'sf2',
    bank: 128, program: 0, keys: GM_KIT, balance: 'source', attenuationScale: 0.4 },

  // Synth Bass 1 is a short looped wave shaped by its envelope.
  { id: 'synth-bass-musescore', instrument: 'synth-bass', title: 'MuseScore General Synth Bass 1', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 38 },
  // Fantasia is three layers: a DX7 bell, a synth bell and a sawtooth pad.
  // Fantasia's pad, its sawstack recordings, is held rather than fading,
  // so that a held note lasts, its bells ringing out over it, as the user
  // chose over Bowed Glass (92), which holds its pad under a bell that
  // swells in.
  { id: 'synth-bell-musescore', instrument: 'synth-bell', title: 'MuseScore General Fantasia, pad held', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 88, layers: true, holdLayers: ['sawstack'],
    pitchCheck: { mode: 'skip', reason: 'its bells are inharmonic, so the measure finds the wrong partial, an octave or more off' } },
  { id: 'distortion-guitar-musescore', instrument: 'distortion-guitar', title: 'MuseScore General distortion guitar', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 30 },
  // Power chords: each note with its fifth and octave, from the single
  // notes of the normal layer's first take, each at 0.7.
  { id: 'rock-guitar-fsbs', instrument: 'rock-guitar', title: 'FreePats FSBS dist1, as power chords', source: 'fsbsDist1', type: 'sfz',
    parts: [{ sfz: 'EGuitarFSBS-dist1 bridge 20220911.sfz' }],
    join: [{ interval: 0, gain: -3.1 }, { interval: 7, gain: -3.1 }, { interval: 12, gain: -3.1 }],
    pitchCheck: { mode: 'skip', reason: 'a root and its fifth repeat together an octave below the root, so every chord measures an octave low, and distortion confuses the measure from C2 to A2; each note of the chord was measured alone instead, the fifths 7 and the octaves 12 semitones above their roots' } },
  // The TR-808 kit, its rim replaced by the scratch: the push, and the
  // pull 100 ms later.
  { id: 'synth-drums-musescore', instrument: 'synth-drums', title: 'MuseScore General TR-808 kit, with the scratch', source: 'musescore', type: 'sf2',
    bank: 128, program: 25, keys: { ...GM_KIT, rim: { join: [{ key: 29 }, { key: 30, at: 0.1 }] } }, balance: 'source', attenuationScale: 0.4 },
];

export const SOURCE_LIST = SOURCES;

// The candidate each instrument in sounds/ is prepared from, chosen by
// listening (see "Sounds" in section 9 of docs/design.md). MuseScore
// General was chosen for every instrument, and is the first choice for
// instruments added later. To replace one instrument with another
// source, change its candidate here and run
// node tools/prepare-sounds.js --chosen.
export const CHOSEN = {
  piano: 'piano-musescore',
  strings: 'strings-musescore',
  flute: 'flute-musescore',
  trumpet: 'trumpet-musescore',
  'electric-bass': 'electric-bass-musescore',
  'acoustic-bass': 'acoustic-bass-musescore',
  'pop-kit': 'pop-kit-musescore',
};

// Every candidate with its instrument's settings and its source.
export const CANDIDATES = LIST.map((candidate) => {
  const instrument = INSTRUMENTS[candidate.instrument];
  const { repo, branch, file, licenceFile, licenceMark, ...credit } = SOURCES[candidate.source];
  return {
    ...instrument,
    ...candidate,
    name: candidate.instrument,
    sourceName: candidate.source,
    source: { ...credit, ...(candidate.credit ? { recordings: candidate.credit } : {}) },
  };
});
