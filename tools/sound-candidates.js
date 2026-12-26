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
// Drum kits give, for each of their sounds, the key that plays it. A kit
// with sounds of its own also gives `buttons`, those it changes from the
// built kit's in js/drums.js, each { sound, code, name, note }, and may
// give `slides` and `cuts` (see readKit there).
//
// Some SoundFont presets are synths, a short looped sample shaped by a
// volume envelope, and others are several layers at once (see "What the
// listening pages found" in docs/instruments-plan.md). A candidate may say:
// Every SoundFont candidate is played as a synth plays it: each zone's
// loop written out and its volume envelope applied, and both sides of a
// stereo pair mixed, held or fading alike.
// - layers: keep every layer of a held preset, not only the first, each
//   pitched to the recording's note and with its own envelope.
// - step: one recording every this many semitones, rather than every
//   STEP, so that 1 makes every key its own recording, never pitched by
//   the game.
// - leadDelay: seconds, for a layered preset. A layer whose sample begins
//   with silence, as a delay, has it cut and starts this long after the
//   note instead, with its envelope running from the note. Pitched, the
//   silence would last longer below the sample's root and less above it.
// - pitchCheck: { mode, reason }: a check that only warns, keeping every
//   recording, or is skipped, for recordings that confuse the measure,
//   with the reason.
// - sourceTuning: { reason }: every recording keeps its source's tuning,
//   rather than the pitch it is measured at, with the reason.
// - holdLayers: the starts of the names of samples whose layers hold
//   their level once risen, rather than falling to their sustain level, as a pad does.
// - roll: { from, speed, level, rise, cut, loop, release }, a held note
//   of a struck instrument rolling from `from` seconds (see rollNote in
//   tools/sound-prep.js), stopping on release over `release` seconds.
// - evenOut: { from, fade }, a held note's fall evened out from `from`
//   seconds, so that a recording that dies away holds its level there,
//   and its loop crossfaded over up to `fade` seconds rather than 0.12.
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
  // The project's own sounds, made in code by the sound tool.
  otomo: {
    work: 'Otomo', author: 'The Otomo contributors', url: 'https://github.com/ionstage/otomo',
    local: true, licenceFile: 'LICENSE', licence: 'MIT', licenceMark: 'The MIT License',
  },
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
  body: {
    work: 'Body percussion',
    author: 'D. Smolken',
    url: 'https://github.com/sfzinstruments/body_percussion',
    repo: 'sfzinstruments/body_percussion', branch: 'main', licenceFile: 'LICENSE', ...CC0,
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
  'electric-bass': { label: 'Electric bass', description: 'an electronic bass with a steady, buzzing tone', program: 33, range: [28, 67], slide: 'bend', release: 0.1, sustained: true },
  'acoustic-bass': { label: 'Acoustic bass', description: 'a plucked double bass, as in jazz', program: 32, range: [28, 67], slide: 'afresh', release: 0.15 },
  'pop-drums': { kind: 'drums', label: 'Pop drums', description: 'a drum kit for pop', program: 0 },
  // Added by docs/instruments-plan.md. Their settings are first tries,
  // to hear the sound tool's fixes, and are settled with the rest in
  // its steps 2 and 5.
  'synth-bass': { label: 'Synth bass', description: 'a synthesizer bass', program: 38, range: [28, 67], slide: 'afresh', release: 0.1 },
  'synth-bell': { label: 'Synth bell', description: 'a synthesizer bell over a soft pad', program: 88, range: [48, 96], slide: 'bend', release: 0.4, sustained: true },
  'distortion-guitar': { label: 'Distortion guitar', description: 'an electric guitar through a distortion pedal', program: 30, range: [40, 86], slide: 'bend', release: 0.15, sustained: true },
  'rock-guitar': { label: 'Rock guitar', description: 'a distorted electric guitar playing power chords', program: 30, range: [36, 85], slide: 'bend', release: 0.15, sustained: true },
  // The MuseScore General instruments of step 2 of the plan. Held or
  // fading by how each is played, held ones bending on a slide and fading
  // ones starting afresh; the release is a stand-in, as each recording
  // takes its own from MuseScore General.
  'electric-piano': { label: 'Electric piano', description: 'the bright FM electric piano of the 1980s', program: 5, range: [28, 100], slide: 'afresh', release: 0.3 },
  'harpsichord': { label: 'Harpsichord', description: 'a harpsichord', program: 6, range: [29, 89], slide: 'afresh', release: 0.3 },
  'rock-organ': { label: 'Rock organ', description: 'an electric organ, as in rock', program: 18, range: [36, 96], slide: 'bend', release: 0.3, sustained: true },
  'pipe-organ': { label: 'Pipe organ', description: 'a church pipe organ', program: 19, range: [24, 96], slide: 'bend', release: 0.3, sustained: true },
  'accordion': { label: 'Accordion', description: 'an accordion', program: 21, range: [53, 93], slide: 'bend', release: 0.3, sustained: true },
  'classical-guitar': { label: 'Classical guitar', description: 'a guitar with nylon strings', program: 24, range: [40, 83], slide: 'afresh', release: 0.3 },
  'acoustic-guitar': { label: 'Acoustic guitar', description: 'a guitar with steel strings', program: 25, range: [40, 86], slide: 'afresh', release: 0.3 },
  'jazz-guitar': { label: 'Jazz guitar', description: 'a warm electric guitar, as in jazz', program: 26, range: [40, 86], slide: 'afresh', release: 0.3 },
  'clean-guitar': { label: 'Clean guitar', description: 'an electric guitar with no effects', program: 27, range: [40, 86], slide: 'afresh', release: 0.3 },
  'overdriven-guitar': { label: 'Overdriven guitar', description: 'an electric guitar through an overdriven amplifier', program: 29, range: [40, 86], slide: 'bend', release: 0.3, sustained: true },
  'picked-bass': { label: 'Picked bass', description: 'a bass guitar played with a pick', program: 34, range: [28, 67], slide: 'afresh', release: 0.3 },
  'slap-bass': { label: 'Slap bass', description: 'a bass guitar played by slapping the strings', program: 36, range: [28, 67], slide: 'afresh', release: 0.3 },
  'violin': { label: 'Violin', description: 'a solo violin', program: 40, range: [55, 100], slide: 'bend', release: 0.3, sustained: true },
  'cello': { label: 'Cello', description: 'a solo cello', program: 42, range: [36, 81], slide: 'bend', release: 0.3, sustained: true },
  'contrabass': { label: 'Contrabass', description: 'a bowed double bass', program: 43, range: [28, 60], slide: 'bend', release: 0.3, sustained: true },
  'harp': { label: 'Harp', description: 'a concert harp', program: 46, range: [24, 103], slide: 'afresh', release: 0.3 },
  'trombone': { label: 'Trombone', description: 'a trombone', program: 57, range: [40, 72], slide: 'bend', release: 0.3, sustained: true },
  'tuba': { label: 'Tuba', description: 'a tuba', program: 58, range: [28, 65], slide: 'bend', release: 0.3, sustained: true },
  'muted-trumpet': { label: 'Muted trumpet', description: 'a trumpet with a mute', program: 59, range: [52, 86], slide: 'bend', release: 0.3, sustained: true },
  'french-horn': { label: 'French horn', description: 'a French horn', program: 60, range: [34, 77], slide: 'bend', release: 0.3, sustained: true },
  'soprano-sax': { label: 'Soprano sax', description: 'a soprano saxophone', program: 64, range: [56, 88], slide: 'bend', release: 0.3, sustained: true },
  'alto-sax': { label: 'Alto sax', description: 'an alto saxophone', program: 65, range: [49, 80], slide: 'bend', release: 0.3, sustained: true },
  'tenor-sax': { label: 'Tenor sax', description: 'a tenor saxophone', program: 66, range: [44, 76], slide: 'bend', release: 0.3, sustained: true },
  'oboe': { label: 'Oboe', description: 'an oboe', program: 68, range: [58, 91], slide: 'bend', release: 0.3, sustained: true },
  'bassoon': { label: 'Bassoon', description: 'a bassoon', program: 70, range: [34, 75], slide: 'bend', release: 0.3, sustained: true },
  'clarinet': { label: 'Clarinet', description: 'a clarinet', program: 71, range: [50, 91], slide: 'bend', release: 0.3, sustained: true },
  'piccolo': { label: 'Piccolo', description: 'a piccolo, a small flute an octave higher', program: 72, range: [74, 108], slide: 'bend', release: 0.3, sustained: true },
  'pizzicato-strings': { label: 'Pizzicato strings', description: 'a string section plucking', program: 45, range: [28, 96], slide: 'afresh', release: 0.3 },
  'brass-section': { label: 'Brass section', description: 'trumpets, horns and trombones together', program: 61, range: [41, 84], slide: 'bend', release: 0.3, sustained: true },
  'choir': { label: 'Choir', description: 'a choir singing "ah"', program: 52, range: [40, 81], slide: 'bend', release: 0.3, sustained: true },
  'orchestra-hit': { label: 'Orchestra hit', description: 'a whole orchestra striking one chord', program: 55, range: [48, 84], slide: 'afresh', release: 0.3 },
  'music-box': { label: 'Music box', description: 'a music box', program: 10, range: [60, 96], slide: 'afresh', release: 0.3 },
  'vibraphone': { label: 'Vibraphone', description: 'a vibraphone', program: 11, range: [53, 89], slide: 'afresh', release: 0.3 },
  // The marimba, timpani and steel drums roll when held: a held note
  // starts with its strike, and then the strike repeats, as a player's
  // roll, which stops on release (see rollNote in tools/sound-prep.js).
  // Each roll's start and speed were set by ear.
  'marimba': { label: 'Marimba', description: 'a marimba', program: 12, range: [36, 96], slide: 'afresh', release: 0.3, sustained: true },
  'timpani': { label: 'Timpani', description: 'orchestral kettle drums', program: 47, range: [38, 60], slide: 'afresh', release: 0.3, sustained: true },
  'steel-drums': { label: 'Steel drums', description: 'Caribbean steel pans', program: 114, range: [60, 88], slide: 'afresh', release: 0.3, sustained: true },
  'harmonica': { label: 'Harmonica', description: 'a harmonica', program: 22, range: [60, 96], slide: 'bend', release: 0.3, sustained: true },
  'pan-flute': { label: 'Pan flute', description: 'pan pipes', program: 75, range: [60, 91], slide: 'bend', release: 0.3, sustained: true },
  'shakuhachi': { label: 'Shakuhachi', description: 'a Japanese bamboo flute', program: 77, range: [62, 86], slide: 'bend', release: 0.3, sustained: true },
  'ocarina': { label: 'Ocarina', description: 'an ocarina', program: 79, range: [69, 89], slide: 'bend', release: 0.3, sustained: true },
  'banjo': { label: 'Banjo', description: 'a banjo', program: 105, range: [48, 84], slide: 'afresh', release: 0.3 },
  'shamisen': { label: 'Shamisen', description: 'a Japanese three-stringed lute', program: 106, range: [47, 84], slide: 'afresh', release: 0.3 },
  'koto': { label: 'Koto', description: 'a Japanese zither', program: 107, range: [50, 84], slide: 'afresh', release: 0.3 },
  'synth-pad': { label: 'Synth pad', description: 'a warm synthesizer pad', program: 89, range: [36, 96], slide: 'bend', release: 0.3, sustained: true },
  // Made in code, step 3 of the plan: held while the key is down, bending
  // on a slide, each oscillator ending its release after the note (see
  // "The code-made recipes" in section 9 of docs/design.md).
  'square-lead': { label: 'Square lead', description: 'a synthesizer lead of square waves', program: 80, range: [48, 96], slide: 'bend', release: 0.04, sustained: true },
  'sine-wave-synth': { label: 'Sine wave synth', description: 'a pure, soft synthesizer tone', program: 80, range: [48, 96], slide: 'bend', release: 0.04, sustained: true },
  'synth-lead': { label: 'Synth lead', description: 'a bright synthesizer lead of sawtooth waves', program: 81, range: [48, 96], slide: 'bend', release: 0.04, sustained: true },
  'supersaw': { label: 'Supersaw', description: 'a wide, rich synthesizer lead, as in dance music', program: 81, range: [48, 96], slide: 'bend', release: 0.04, sustained: true },
  '8-bit-synth': { label: '8-bit synth', description: 'the square-wave lead of 1980s game consoles', program: 80, range: [48, 96], slide: 'bend', release: 0.001, sustained: true },
  '8-bit-synth-bass': { label: '8-bit synth bass', description: 'the triangle-wave bass of 1980s game consoles', program: 38, range: [28, 67], slide: 'bend', release: 0.001, sustained: true },
  'rock-drums': { kind: 'drums', label: 'Rock drums', description: 'a powerful drum kit for rock', program: 16 },
  'electronic-drums': { kind: 'drums', label: 'Electronic drums', description: 'an electronic drum kit, with a ride', program: 24,
    buttons: { 7: { sound: 'ride', code: 'RD', name: 'Ride', note: 51 } } },
  'synth-drums': { kind: 'drums', label: 'Synth drums', description: 'a drum machine of the 1980s, with a scratch', program: 25,
    buttons: { 7: { sound: 'scratch', code: 'SC', name: 'Scratch', note: 29 } } },
  // The brush swirl is on Tom M and the tambourine, one in each group, so
  // only the low and high toms slide.
  'jazz-drums': { kind: 'drums', label: 'Jazz drums', description: 'a drum kit played with brushes, as in jazz', program: 40,
    buttons: {
      2: { sound: 'brush-swirl', code: 'BW', name: 'Brush swirl', note: 40 },
      7: { sound: 'ride', code: 'RD', name: 'Ride', note: 51 },
      8: { sound: 'brush-swirl', code: 'BW', name: 'Brush swirl', note: 40 },
    },
    slides: [1, 3] },
  '8-bit-drums': { kind: 'drums', label: '8-bit drums', description: 'the noise drums of 8-bit game consoles', program: 0,
    buttons: { 7: { sound: 'hiss', code: 'HS', name: 'Hiss', note: 37 } } },
  // The percussion sets give all ten buttons, by the design's layouts.
  // Their notes follow General MIDI where it has the sound, and otherwise
  // the nearest: the gong 52 (Chinese cymbal), the shaken tambourine and
  // tube shaker 82 (Roland GS's shaker), the snare roll 40 (the second
  // snare), the cymbal roll 57 (the second crash), the finger snap 39 (the
  // hand clap), the sleigh bells 83 (Roland GS's jingle bell), and the
  // congas 64, 63 and 62 (low, open high and muted high).
  'orchestral-percussion': { kind: 'drums', label: 'Orchestral percussion', description: 'the percussion of an orchestra', program: 48,
    buttons: {
      1: { sound: 'gong', code: 'GO', name: 'Gong', note: 52 },
      2: { sound: 'tambourine-shaken', code: 'TS', name: 'Shaken tambourine', note: 82 },
      3: { sound: 'tambourine', code: 'TB', name: 'Tambourine', note: 54 },
      4: { sound: 'snare', code: 'SD', name: 'Snare', note: 38 },
      5: { sound: 'bass-drum', code: 'BD', name: 'Bass drum', note: 36 },
      6: { sound: 'snare', code: 'SD', name: 'Snare', note: 38 },
      7: { sound: 'snare-roll', code: 'SR', name: 'Snare roll', note: 40 },
      8: { sound: 'triangle-open', code: 'TO', name: 'Open triangle', note: 81 },
      9: { sound: 'cymbal-roll', code: 'CR', name: 'Cymbal roll', note: 57 },
      0: { sound: 'cymbal', code: 'CY', name: 'Cymbal', note: 49 },
    },
    slides: [], cuts: { cymbal: ['cymbal-roll'], snare: ['snare-roll'] } },
  'bongo-set': { kind: 'drums', label: 'Bongo set', description: 'bongos, timbales and small Latin percussion', program: 0,
    buttons: {
      1: { sound: 'hand-clap', code: 'CP', name: 'Hand clap', note: 39 },
      2: { sound: 'claves', code: 'CV', name: 'Claves', note: 75 },
      3: { sound: 'tambourine', code: 'TB', name: 'Tambourine', note: 54 },
      4: { sound: 'cabasa', code: 'CA', name: 'Cabasa', note: 69 },
      5: { sound: 'bongo-low', code: 'LB', name: 'Low bongo', note: 61 },
      6: { sound: 'bongo-high', code: 'HB', name: 'High bongo', note: 60 },
      7: { sound: 'triangle-muted', code: 'TM', name: 'Muted triangle', note: 80 },
      8: { sound: 'triangle-open', code: 'TO', name: 'Open triangle', note: 81 },
      9: { sound: 'timbale-low', code: 'LI', name: 'Low timbale', note: 66 },
      0: { sound: 'timbale-high', code: 'HI', name: 'High timbale', note: 65 },
    },
    slides: [5, 6], cuts: { 'triangle-muted': ['triangle-open'] } },
  'conga-set': { kind: 'drums', label: 'Conga set', description: 'congas and small Latin percussion', program: 0,
    buttons: {
      1: { sound: 'finger-snap', code: 'FS', name: 'Finger snap', note: 39 },
      2: { sound: 'sleigh-bells', code: 'SB', name: 'Sleigh bells', note: 83 },
      3: { sound: 'cowbell', code: 'CB', name: 'Cowbell', note: 56 },
      4: { sound: 'tube-shaker', code: 'SH', name: 'Tube shaker', note: 82 },
      5: { sound: 'conga-low', code: 'LC', name: 'Low conga', note: 64 },
      6: { sound: 'conga-middle', code: 'MC', name: 'Middle conga', note: 63 },
      7: { sound: 'conga-high', code: 'HC', name: 'High conga', note: 62 },
      8: { sound: 'vibraslap', code: 'VS', name: 'Vibraslap', note: 58 },
      9: { sound: 'wood-block-low', code: 'LW', name: 'Low wood block', note: 77 },
      0: { sound: 'wood-block-high', code: 'HW', name: 'High wood block', note: 76 },
    },
    slides: [5, 6, 7], cuts: {} },
  // The taiko set's notes, as no General MIDI note is a taiko: the
  // hyoshigi 75 (claves), the shime-daiko 65 (high timbale), ka 37 (side
  // stick), don 35 (the second bass drum), the Chinese gong 52 (Chinese
  // cymbal), and the tsuzumi 61 and 60 (low and high bongo).
  // The count-in's sound, sticks clicked together, in place of the beep:
  // in sounds/ but no part's instrument, so not in js/instrument-list.js.
  'count-in': { kind: 'click', label: 'Count-in', description: 'drumsticks clicked together, counting in a song' },
  'taiko-set': { kind: 'drums', label: 'Taiko set', description: 'Japanese taiko drums and percussion', program: 0,
    buttons: {
      1: { sound: 'hyoshigi', code: 'HY', name: 'Hyoshigi', note: 75 },
      2: { sound: 'shime-daiko', code: 'SM', name: 'Shime-daiko', note: 65 },
      3: { sound: 'ka', code: 'KA', name: 'Ka', note: 37 },
      4: { sound: 'don', code: 'DN', name: 'Don', note: 35 },
      5: { sound: 'don', code: 'DN', name: 'Don', note: 35 },
      6: { sound: 'ka', code: 'KA', name: 'Ka', note: 37 },
      7: { sound: 'tambourine', code: 'TB', name: 'Tambourine', note: 54 },
      8: { sound: 'gong-chinese', code: 'GC', name: 'Chinese gong', note: 52 },
      9: { sound: 'tsuzumi-low', code: 'LZ', name: 'Low tsuzumi', note: 61 },
      0: { sound: 'tsuzumi-high', code: 'HZ', name: 'High tsuzumi', note: 60 },
    },
    slides: [], cuts: {} },
};

// The keys of General MIDI's percussion map for the ten sounds.
const GM_KIT = {
  kick: 36, snare: 38, rim: 37, 'tom-low': 41, 'tom-mid': 45, 'tom-high': 48,
  hihat: 42, 'open-hihat': 46, cymbal: 49, tambourine: 54,
};

// The NES noise drums, by the settings chosen by ear: the period index
// (from, to, over how long), the length, and the short mode, metallic,
// used by none of them now.
const NES_DRUMS = {
  kick: { from: 12, to: 15, sweep: 0.05, length: 0.14 },
  snare: { from: 6, to: 8, sweep: 0.12, length: 0.2 },
  // The toms 0.06 s shorter than first set, chosen by ear.
  'tom-low': { from: 11, to: 13, sweep: 0.15, length: 0.2 },
  'tom-mid': { from: 10, to: 12, sweep: 0.15, length: 0.18 },
  'tom-high': { from: 9, to: 11, sweep: 0.15, length: 0.16 },
  hihat: { from: 1, length: 0.05 },
  'open-hihat': { from: 1, length: 0.42 },
  cymbal: { from: 3, to: 5, sweep: 0.9, length: 1.3 },
  // The tambourine a sizzle, chosen by ear over the short mode's ring.
  tambourine: { from: 0, length: 0.25 },
  hiss: { from: 2, length: 0.1 },
};

// A kit's keys: General MIDI's, with sounds added and others taken away.
function kitKeys(added, removed) {
  const keys = { ...GM_KIT, ...added };
  for (const sound of removed) {
    delete keys[sound];
  }
  return keys;
}

// The pitch check of an instrument whose recordings MuseScore General
// maps rightly, but some of whose low or breathy notes have a fundamental
// weaker than the octave above it, which the measure finds instead.
const WEAK_FUNDAMENTAL = { mode: 'warn', reason: 'some notes\' fundamentals are weaker than the octave above, which the measure finds instead' };

// A MuseScore General candidate for an instrument, by its preset, prepared
// as MuseScore plays it.
function musescore(instrument, program, extra = {}) {
  return {
    id: `${instrument}-musescore`, instrument, title: `MuseScore General ${INSTRUMENTS[instrument].label.toLowerCase()}`,
    source: 'musescore', type: 'sf2', balance: 'source', attenuationScale: 0.4, bank: 0, program, ...extra,
  };
}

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
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 0, credit: '"Splendid Grand" for AKAI S5000, a Steinway Model D, by AKAI, edited by S. Christian Collins, public domain',
    sourceTuning: { reason: 'a piano is tuned progressively sharper towards its treble, and its strings\' overtones confuse the measure there' } },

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
  // it sounds, as bass parts are written. The two bass guitars fade, as
  // they did when the electric bass was one.
  { id: 'electric-bass-growlybass', instrument: 'electric-bass', title: 'Karoryfer Growlybass (a Jazz Bass)', source: 'growlybass', type: 'sfz',
    parts: [{ sfz: 'growlybass_clean.sfz', shift: -12 }], sustained: false },
  { id: 'electric-bass-musescore', instrument: 'electric-bass', title: 'MuseScore General fingered bass', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 33, sustained: false },
  // Made in code, after MuseScore General's Bass & Lead: a sawtooth and a
  // pulse of 38% at 70%, in tune and in step, so the sound does not move,
  // softened above 2400 Hz, with a soft rise. Chosen by ear over the
  // fingered bass (see "More instruments" in section 9 of docs/design.md).
  { id: 'electric-bass-code', instrument: 'electric-bass', title: 'Made in code: sawtooth and pulse', source: 'otomo', type: 'synth',
    recipe: { oscillators: [{ wave: 'sawtooth' }, { wave: 'pulse', width: 0.38, level: 0.7 }], filter: { cutoff: 2400, slope: 2 }, attack: 0.03 } },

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
  { id: 'pop-drums-virtuosity', instrument: 'pop-drums', title: 'Virtuosity Drums', source: 'virtuosity', type: 'sfz',
    sfz: 'Programs/01-basic-kit.sfz',
    keys: { ...GM_KIT, 'tom-mid': { key: 48, tune: -300 } } },
  // Unruly Drums' toms are snare drums with their snares off. Its dirty
  // layer is left out, and the tambourine is VCSL's.
  { id: 'pop-drums-unruly', instrument: 'pop-drums', title: 'Unruly Drums with the VCSL tambourine', source: 'unruly', type: 'sfz',
    sfz: 'Programs/01-kit-sticks.sfz', exclude: 'dirty',
    keys: {
      ...GM_KIT, 'tom-mid': 45, 'tom-high': 47,
      tambourine: { source: 'vcsl', sfz: ['Idiophones/Struck Idiophones/Tambourine 1.sfz', 'Idiophones/Struck Idiophones/Tambourine 2.sfz'], key: 60 },
    } },
  // MuseScore General's kit keeps its own balance between its sounds, its
  // attenuation at 0.4 as FluidSynth plays it, which the user preferred by
  // ear to the synthesised kit's balance the other kits keep.
  { id: 'pop-drums-musescore', instrument: 'pop-drums', title: 'MuseScore General standard kit', source: 'musescore', type: 'sf2',
    bank: 128, program: 0, keys: GM_KIT, balance: 'source', attenuationScale: 0.4 },

  // Synth Bass 1 is a short looped wave shaped by its envelope.
  { id: 'synth-bass-musescore', instrument: 'synth-bass', title: 'MuseScore General Synth Bass 1', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 38 },
  // The instruments made in code, by the design's recipes.
  { id: 'square-lead-code', instrument: 'square-lead', title: 'Made in code: three square waves', source: 'otomo', type: 'synth',
    recipe: { oscillators: [{ wave: 'square' }, { wave: 'square', detune: -8, level: 0.7 }, { wave: 'square', detune: 8, level: 0.7 }], attack: 0.004 } },
  { id: 'sine-wave-synth-code', instrument: 'sine-wave-synth', title: 'Made in code: a sine wave', source: 'otomo', type: 'synth',
    recipe: { oscillators: [{ wave: 'sine' }], attack: 0.004 } },
  // Trials: the sine, heard as quieter than its measure, raised.
  { id: 'sine-wave-synth-code-3db', instrument: 'sine-wave-synth', title: 'Made in code: a sine wave, 3 dB louder', source: 'otomo', type: 'synth', louder: 3,
    recipe: { oscillators: [{ wave: 'sine' }], attack: 0.004 } },
  { id: 'sine-wave-synth-code-6db', instrument: 'sine-wave-synth', title: 'Made in code: a sine wave, 6 dB louder', source: 'otomo', type: 'synth', louder: 6,
    recipe: { oscillators: [{ wave: 'sine' }], attack: 0.004 } },
  { id: 'sine-wave-synth-code-9db', instrument: 'sine-wave-synth', title: 'Made in code: a sine wave, 9 dB louder', source: 'otomo', type: 'synth', louder: 9,
    recipe: { oscillators: [{ wave: 'sine' }], attack: 0.004 } },
  { id: 'synth-lead-code', instrument: 'synth-lead', title: 'Made in code: three sawtooths', source: 'otomo', type: 'synth',
    recipe: { oscillators: [{ wave: 'sawtooth', detune: -12 }, { wave: 'sawtooth' }, { wave: 'sawtooth', detune: 12 }], attack: 0.004 } },
  // Seven sawtooths, unevenly spread so their beating does not settle into
  // a regular wobble, the outer six at 30%, starting at 1.6 times the level
  // and settling to it, which gives the attack its punch.
  { id: 'supersaw-code', instrument: 'supersaw', title: 'Made in code: seven sawtooths', source: 'otomo', type: 'synth',
    recipe: {
      oscillators: [-15, -9.6, -3.1, 0, 2.9, 10.1, 14.6].map((detune) => ({ wave: 'sawtooth', detune, level: detune === 0 ? 1 : 0.3 })),
      attack: 0.001, punch: { level: 1.6, settle: 0.08 },
    } },
  // Trials: the detuned copies started part way into their cycle, so a
  // note no longer starts with every copy in step, at the loudest point of
  // their beating, and falls from it. The starting points were chosen by
  // measuring quarter notes from C3 to C6 for the smallest swing in level.
  // The second of each also detunes the copies unevenly.
  { id: 'square-lead-code-offset', instrument: 'square-lead', title: 'Made in code: three square waves, copies out of step', source: 'otomo', type: 'synth',
    recipe: { oscillators: [{ wave: 'square' }, { wave: 'square', detune: -8, level: 0.7, phase: 0.4167 }, { wave: 'square', detune: 8, level: 0.7, phase: 0.0833 }], attack: 0.004 } },
  { id: 'square-lead-code-uneven', instrument: 'square-lead', title: 'Made in code: three square waves, copies out of step at −7 and +5 cents', source: 'otomo', type: 'synth',
    recipe: { oscillators: [{ wave: 'square' }, { wave: 'square', detune: -7, level: 0.7, phase: 0.4167 }, { wave: 'square', detune: 5, level: 0.7, phase: 0.3333 }], attack: 0.004 } },
  { id: 'synth-lead-code-offset', instrument: 'synth-lead', title: 'Made in code: three sawtooths, copies out of step', source: 'otomo', type: 'synth',
    recipe: { oscillators: [{ wave: 'sawtooth', detune: -12, phase: 0.6667 }, { wave: 'sawtooth' }, { wave: 'sawtooth', detune: 12, phase: 0.8333 }], attack: 0.004 } },
  { id: 'synth-lead-code-uneven', instrument: 'synth-lead', title: 'Made in code: three sawtooths, copies out of step at −12 and +8 cents', source: 'otomo', type: 'synth',
    recipe: { oscillators: [{ wave: 'sawtooth', detune: -12, phase: 0.5833 }, { wave: 'sawtooth' }, { wave: 'sawtooth', detune: 8, phase: 0.25 }], attack: 0.004 } },
  { id: 'supersaw-code-offset', instrument: 'supersaw', title: 'Made in code: seven sawtooths, copies out of step', source: 'otomo', type: 'synth',
    recipe: {
      oscillators: [[-15, 0.4167], [-9.6, 0.4167], [-3.1, 0.5833], [0, 0], [2.9, 0], [10.1, 0], [14.6, 0.0833]]
        .map(([detune, phase]) => ({ wave: 'sawtooth', detune, level: detune === 0 ? 1 : 0.3, phase })),
      attack: 0.001, punch: { level: 1.6, settle: 0.08 },
    } },
  // The NES's pulse and triangle channels, starting and ending within
  // about a millisecond, as the NES does.
  { id: '8-bit-synth-code', instrument: '8-bit-synth', title: 'Made in code: the NES pulse at 50%', source: 'otomo', type: 'synth',
    recipe: { oscillators: [{ wave: 'pulse', width: 0.5 }], attack: 0.001 } },
  { id: '8-bit-synth-bass-code', instrument: '8-bit-synth-bass', title: 'Made in code: the NES triangle', source: 'otomo', type: 'synth',
    recipe: { oscillators: [{ wave: 'nes-triangle' }], attack: 0.001 } },
  // Fantasia is three layers: a DX7 bell, a synth bell and a sawtooth pad.
  // Fantasia's pad, its sawstack recordings, is held rather than fading,
  // so that a held note lasts, its bells ringing out over it, as the user
  // chose over Bowed Glass (92), which holds its pad under a bell that
  // swells in.
  { id: 'synth-bell-musescore', instrument: 'synth-bell', title: 'MuseScore General Fantasia, pad held', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 88, layers: true, holdLayers: ['sawstack'],
    pitchCheck: { mode: 'skip', reason: 'its bells are inharmonic, so the measure finds the wrong partial, an octave or more off' } },
  // Trials: the pad's filter, which MuseScore General opens as a note
  // starts and closes over 1.2 s, to a cutoff near 290 Hz, held open, or
  // closing only halfway, so that higher notes do not fall 10 to 17 dB
  // once the bell has faded.
  { id: 'synth-bell-musescore-open', instrument: 'synth-bell', title: 'MuseScore General Fantasia, pad held, its filter held open', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 88, layers: true, holdLayers: ['sawstack'], filterSustain: { sawstack: 1 },
    pitchCheck: { mode: 'skip', reason: 'its bells are inharmonic, so the measure finds the wrong partial, an octave or more off' } },
  { id: 'synth-bell-musescore-half', instrument: 'synth-bell', title: 'MuseScore General Fantasia, pad held, its filter closing halfway', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 88, layers: true, holdLayers: ['sawstack'], filterSustain: { sawstack: 0.5 },
    pitchCheck: { mode: 'skip', reason: 'its bells are inharmonic, so the measure finds the wrong partial, an octave or more off' } },
  // Trials: only a shorter release, its layers as they are, as its bell
  // rings on for 5 s after a note ends, over the next.
  { id: 'synth-bell-musescore-release2', instrument: 'synth-bell', title: 'MuseScore General Fantasia, pad held and open, released over 2.5 s', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 88, layers: true, holdLayers: ['sawstack'], filterSustain: { sawstack: 1 }, releaseTime: 2.5,
    pitchCheck: { mode: 'skip', reason: 'its bells are inharmonic, so the measure finds the wrong partial, an octave or more off' } },
  { id: 'synth-bell-musescore-release1', instrument: 'synth-bell', title: 'MuseScore General Fantasia, pad held and open, released over 1.5 s', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 88, layers: true, holdLayers: ['sawstack'], filterSustain: { sawstack: 1 }, releaseTime: 1.5,
    pitchCheck: { mode: 'skip', reason: 'its bells are inharmonic, so the measure finds the wrong partial, an octave or more off' } },
  // Trials: its two bells, the DX7 Wave and Synth Bell layers, louder
  // against the pad, for a stronger attack, and a shorter release, as its
  // bell rings on for 5 s after a note ends, over the next. A subtle and
  // a stronger version, each set by ear against the chosen one.
  { id: 'synth-bell-musescore-bells3', instrument: 'synth-bell', title: 'MuseScore General Fantasia, pad held and open, its bells 3 dB louder, released over 2.5 s', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 88, layers: true, holdLayers: ['sawstack'], filterSustain: { sawstack: 1 },
    layerLevels: { 'DX7 Wave': 3, 'Synth Bell': 3 }, releaseTime: 2.5,
    pitchCheck: { mode: 'skip', reason: 'its bells are inharmonic, so the measure finds the wrong partial, an octave or more off' } },
  { id: 'synth-bell-musescore-bells6', instrument: 'synth-bell', title: 'MuseScore General Fantasia, pad held and open, its bells 6 dB louder, released over 1.5 s', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 88, layers: true, holdLayers: ['sawstack'], filterSustain: { sawstack: 1 },
    layerLevels: { 'DX7 Wave': 6, 'Synth Bell': 6 }, releaseTime: 1.5,
    pitchCheck: { mode: 'skip', reason: 'its bells are inharmonic, so the measure finds the wrong partial, an octave or more off' } },
  // The distorted guitars are held at full level, rather than falling to
  // MuseScore General's sustain level or dying away, as distortion
  // sustains a note for as long as it is played.
  { id: 'distortion-guitar-musescore', instrument: 'distortion-guitar', title: 'MuseScore General distortion guitar, held at full level', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 30, holdLayers: ['Distortion'] },
  // Trial: its lower recordings dull for about 4 s before the SoundFont's
  // loops begin, so it loops early, from its own sound, kept at its level
  // from 0.3 s.
  { id: 'distortion-guitar-musescore-early', instrument: 'distortion-guitar', title: 'MuseScore General distortion guitar, held at its level and tone from 0.3 s', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 30, holdLayers: ['Distortion'], evenOut: { from: 0.3, fade: 1 }, loopEarly: true },
  // Trials: the early loop still pulses, as the tone dulls across it, by
  // up to 9 dB above 2 kHz at each repeat, so the tone is kept as it is at
  // 0.3 s too (see evenTone), split at 1 kHz, or at 2 kHz, which raises
  // E2's upper part so far that the pitch measure is misled.
  { id: 'distortion-guitar-musescore-tone1k', instrument: 'distortion-guitar', title: 'MuseScore General distortion guitar, its level and tone kept from 0.3 s, above 1 kHz', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 30, holdLayers: ['Distortion'], evenTone: { from: 0.3, split: 1000 }, evenOut: { from: 0.3, fade: 1 }, loopEarly: true },
  { id: 'distortion-guitar-musescore-tone2k', instrument: 'distortion-guitar', title: 'MuseScore General distortion guitar, its level and tone kept from 0.3 s, above 2 kHz', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 30, holdLayers: ['Distortion'], evenTone: { from: 0.3, split: 2000 }, evenOut: { from: 0.3, fade: 1 }, loopEarly: true,
    pitchCheck: { mode: 'warn', reason: 'its lowest note\'s upper part, raised as it dulls, misleads the measure' } },
  // Trials: the tone kept from 0.3 s, by up to 48 dB, until the
  // SoundFont's own loops begin, which repeat exactly, so the note loops
  // there with no crossfade to pulse, rather than early.
  { id: 'distortion-guitar-musescore-own1k', instrument: 'distortion-guitar', title: 'MuseScore General distortion guitar, its tone kept above 1 kHz to its own loop', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 30, holdLayers: ['Distortion'], evenTone: { from: 0.3, split: 1000, most: 48 }, evenOut: { from: 0.3 },
    pitchCheck: { mode: 'warn', reason: 'its lowest note\'s upper part, raised as it dulls, misleads the measure' } },
  { id: 'distortion-guitar-musescore-own2k', instrument: 'distortion-guitar', title: 'MuseScore General distortion guitar, its tone kept above 2 kHz to its own loop', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 30, holdLayers: ['Distortion'], evenTone: { from: 0.3, split: 2000, most: 48 }, evenOut: { from: 0.3 },
    pitchCheck: { mode: 'warn', reason: 'its lowest note\'s upper part, raised as it dulls, misleads the measure' } },
  // Its body, sagging up to about 10 dB for a moment after the attack,
  // kept at its share from the start, as the overdriven guitar's is.
  { id: 'distortion-guitar-musescore-body', instrument: 'distortion-guitar', title: 'MuseScore General distortion guitar, its body and tone kept', source: 'musescore', type: 'sf2',
    balance: 'source', attenuationScale: 0.4, bank: 0, program: 30, holdLayers: ['Distortion'], evenBody: { from: 0, most: 12 }, evenTone: { from: 0.3, split: 2000, most: 48 }, evenOut: { from: 0.3 },
    pitchCheck: { mode: 'warn', reason: 'its lowest note\'s upper part, raised as it dulls, misleads the measure' } },
  // Power chords: each note with its fifth and octave, from the single
  // notes of the normal layer's first take, each at 0.7, its fall evened
  // out so that it holds.
  { id: 'rock-guitar-fsbs', instrument: 'rock-guitar', title: 'FreePats FSBS dist1, as power chords, held at full level', source: 'fsbsDist1', type: 'sfz',
    parts: [{ sfz: 'EGuitarFSBS-dist1 bridge 20220911.sfz' }],
    join: [{ interval: 0, gain: -3.1 }, { interval: 7, gain: -3.1 }, { interval: 12, gain: -3.1 }], evenOut: { from: 0.3, fade: 1 },
    pitchCheck: { mode: 'skip', reason: 'a root and its fifth repeat together an octave below the root, so every chord measures an octave low, and distortion confuses the measure from C2 to A2; each note of the chord was measured alone instead, the fifths 7 and the octaves 12 semitones above their roots' } },
  // Trial: its loop's crossfade blends one chord partly in step with
  // itself, which dips its level by up to 5 dB at each repeat, so the
  // blend is kept at the level of what it blends, and its tone, which
  // dulls a little across the loop, is kept from 0.3 s.
  { id: 'rock-guitar-fsbs-even', instrument: 'rock-guitar', title: 'FreePats FSBS dist1, as power chords, held at full level, its crossfade and tone kept level', source: 'fsbsDist1', type: 'sfz',
    parts: [{ sfz: 'EGuitarFSBS-dist1 bridge 20220911.sfz' }],
    join: [{ interval: 0, gain: -3.1 }, { interval: 7, gain: -3.1 }, { interval: 12, gain: -3.1 }], evenTone: { from: 0.3, split: 2000 }, evenOut: { from: 0.3, fade: 1 }, levelFade: true,
    pitchCheck: { mode: 'skip', reason: 'a root and its fifth repeat together an octave below the root, so every chord measures an octave low, and distortion confuses the measure from C2 to A2; each note of the chord was measured alone instead, the fifths 7 and the octaves 12 semitones above their roots' } },
  // Step 5 of the plan: the kits, from MuseScore General but the 8-bit
  // drums, each keeping its own balance as the standard kit does.
  // The Room kit is the standard kit's samples, balanced for a room, with
  // its own kick. The Power kit, chosen by ear, has its own kick, snare
  // and toms.
  { id: 'rock-drums-musescore', instrument: 'rock-drums', title: 'MuseScore General room kit', source: 'musescore', type: 'sf2',
    bank: 128, program: 8, keys: GM_KIT, balance: 'source', attenuationScale: 0.4 },
  { id: 'rock-drums-musescore-power', instrument: 'rock-drums', title: 'MuseScore General power kit', source: 'musescore', type: 'sf2',
    bank: 128, program: 16, keys: GM_KIT, balance: 'source', attenuationScale: 0.4 },
  // The electronic kit, its rim replaced by the ride.
  { id: 'electronic-drums-musescore', instrument: 'electronic-drums', title: 'MuseScore General electronic kit, with the ride', source: 'musescore', type: 'sf2',
    bank: 128, program: 24, keys: kitKeys({ ride: 51 }, ['rim']), balance: 'source', attenuationScale: 0.4 },
  // The TR-808 kit, its rim replaced by the scratch: the push, and the
  // pull 100 ms later.
  { id: 'synth-drums-musescore', instrument: 'synth-drums', title: 'MuseScore General TR-808 kit, with the scratch', source: 'musescore', type: 'sf2',
    bank: 128, program: 25, keys: kitKeys({ scratch: { join: [{ key: 29 }, { key: 30, at: 0.1 }] } }, ['rim']), balance: 'source', attenuationScale: 0.4 },
  // The brush kit, its snare the brushed hit, its rim replaced by the ride,
  // and its brush swirl on Tom M and the tambourine.
  { id: 'jazz-drums-musescore', instrument: 'jazz-drums', title: 'MuseScore General brush kit, with the ride and the brush swirl', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, keys: kitKeys({ ride: 51, 'brush-swirl': 40 }, ['rim', 'tom-mid', 'tambourine']), balance: 'source', attenuationScale: 0.4 },
  // Trials: the brush swirl as a brush stirred on a snare, with no impact,
  // from Unruly Drums' 13-inch snare (its top microphone): a stretch of
  // each of its four takes, faded in and out, as loud as MuseScore
  // General's swirl in this kit.
  { id: 'jazz-drums-musescore-stir-smooth', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred slow and soft, 1.0 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl2_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl2_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl2_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl2_rr4.wav'], from: 1.0, length: 1.0, fadeIn: 0.08, fadeOut: 0.25, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  { id: 'jazz-drums-musescore-stir-normal', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred steady, 0.8 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl3_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl3_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl3_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl3_rr4.wav'], from: 1.0, length: 0.8, fadeIn: 0.08, fadeOut: 0.25, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  { id: 'jazz-drums-musescore-stir-fast', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred faster and louder, 0.6 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl4_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl4_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl4_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl4_rr4.wav'], from: 1.0, length: 0.6, fadeIn: 0.08, fadeOut: 0.25, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  // Trials: the stirred swirl held steady: the steadiest stretch of each
  // take, its level held at its median, and its tone kept too.
  { id: 'jazz-drums-musescore-stir-even-level', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred steady, held level, 0.8 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl3_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl3_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl3_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl3_rr4.wav'], from: 0.5, length: 0.8, steadiest: true, even: true, fadeIn: 0.08, fadeOut: 0.25, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  { id: 'jazz-drums-musescore-stir-even-tone', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred steady, held level and tone, 0.8 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl3_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl3_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl3_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl3_rr4.wav'], from: 0.5, length: 0.8, steadiest: true, even: true, tone: 2000, fadeIn: 0.08, fadeOut: 0.25, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  { id: 'jazz-drums-musescore-stir-even-smooth-tone', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred slow and soft, held level and tone, 1.0 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl2_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl2_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl2_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl2_rr4.wav'], from: 0.5, length: 1.0, steadiest: true, even: true, tone: 2000, fadeIn: 0.08, fadeOut: 0.25, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  // Trials: the steady swirls shorter, with shorter fades.
  { id: 'jazz-drums-musescore-stir-even-level-05', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred steady, held level, 0.5 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl3_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl3_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl3_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl3_rr4.wav'], from: 0.5, length: 0.5, steadiest: true, even: true, fadeIn: 0.04, fadeOut: 0.15, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  { id: 'jazz-drums-musescore-stir-even-level-03', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred steady, held level, 0.3 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl3_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl3_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl3_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl3_rr4.wav'], from: 0.5, length: 0.3, steadiest: true, even: true, fadeIn: 0.04, fadeOut: 0.1, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  { id: 'jazz-drums-musescore-stir-even-tone-05', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred steady, held level and tone, 0.5 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl3_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl3_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl3_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl3_rr4.wav'], from: 0.5, length: 0.5, steadiest: true, even: true, tone: 2000, fadeIn: 0.04, fadeOut: 0.15, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  { id: 'jazz-drums-musescore-stir-even-tone-03', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred steady, held level and tone, 0.3 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl3_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl3_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl3_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl3_rr4.wav'], from: 0.5, length: 0.3, steadiest: true, even: true, tone: 2000, fadeIn: 0.04, fadeOut: 0.1, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  { id: 'jazz-drums-musescore-stir-even-smooth-tone-05', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred slow and soft, held level and tone, 0.5 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl2_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl2_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl2_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl2_rr4.wav'], from: 0.5, length: 0.5, steadiest: true, even: true, tone: 2000, fadeIn: 0.04, fadeOut: 0.15, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  { id: 'jazz-drums-musescore-stir-even-smooth-tone-03', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred slow and soft, held level and tone, 0.3 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl2_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl2_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl2_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl2_rr4.wav'], from: 0.5, length: 0.3, steadiest: true, even: true, tone: 2000, fadeIn: 0.04, fadeOut: 0.1, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  // Trials: the steady swirls fading out over 0.4 s from their start.
  { id: 'jazz-drums-musescore-stir-even-level-fade04', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred steady, held level, fading over 0.4 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl3_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl3_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl3_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl3_rr4.wav'], from: 0.5, length: 0.44, steadiest: true, even: true, fadeIn: 0.04, fadeOut: 0.4, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  { id: 'jazz-drums-musescore-stir-even-tone-fade04', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred steady, held level and tone, fading over 0.4 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl3_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl3_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl3_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl3_rr4.wav'], from: 0.5, length: 0.44, steadiest: true, even: true, tone: 2000, fadeIn: 0.04, fadeOut: 0.4, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  { id: 'jazz-drums-musescore-stir-even-smooth-tone-fade04', instrument: 'jazz-drums', title: 'MuseScore General brush kit, its swirl Unruly Drums\' brush stirred slow and soft, held level and tone, fading over 0.4 s', source: 'musescore', type: 'sf2',
    bank: 128, program: 40, balance: 'source', attenuationScale: 0.4,
    keys: kitKeys({ ride: 51, 'brush-swirl': { excerpt: { source: 'unruly', files: ['Samples/s13/top/rr1/s13_stir_dl2_rr1.wav', 'Samples/s13/top/rr2/s13_stir_dl2_rr2.wav', 'Samples/s13/top/rr3/s13_stir_dl2_rr3.wav', 'Samples/s13/top/rr4/s13_stir_dl2_rr4.wav'], from: 0.5, length: 0.44, steadiest: true, even: true, tone: 2000, fadeIn: 0.04, fadeOut: 0.4, loudness: -35.8 } } }, ['rim', 'tom-mid', 'tambourine']) },
  // The NES noise channel, by the settings chosen by ear: the period index
  // (from, to, over how long), the length, and the short mode, metallic.
  // Balanced to the built kit's levels, as it has none of its own.
  { id: '8-bit-drums-code', instrument: '8-bit-drums', title: 'Made in code: the NES noise channel', source: 'otomo', type: 'noise', balance: 'match',
    noise: NES_DRUMS },
  // Trials: the tambourine closer to a real one: the short mode's
  // metallic ring at rate 0 or 1, and the bright ring struck again 35 ms
  // in, as jingles rattle. The long mode's sizzle at rate 0 was chosen.
  { id: '8-bit-drums-code-tambourine-bright-ring', instrument: '8-bit-drums', title: 'Made in code: the NES noise channel, its tambourine a bright ring', source: 'otomo', type: 'noise', balance: 'match',
    noise: { ...NES_DRUMS, tambourine: { from: 0, length: 0.25, short: true } } },
  { id: '8-bit-drums-code-tambourine-ring', instrument: '8-bit-drums', title: 'Made in code: the NES noise channel, its tambourine a ring', source: 'otomo', type: 'noise', balance: 'match',
    noise: { ...NES_DRUMS, tambourine: { from: 1, length: 0.25, short: true } } },
  { id: '8-bit-drums-code-tambourine-shake', instrument: '8-bit-drums', title: 'Made in code: the NES noise channel, its tambourine a bright ring struck twice', source: 'otomo', type: 'noise', balance: 'match',
    noise: { ...NES_DRUMS, tambourine: { from: 0, length: 0.3, short: true, strikes: [{ at: 0.035, volume: 12 }] } } },
  // Trial: every sound at the same peak, as the listening page that tuned
  // them played them, the whole kit then brought to the built kit's
  // loudness.
  { id: '8-bit-drums-code-even', instrument: '8-bit-drums', title: 'Made in code: the NES noise channel, every sound at full volume', source: 'otomo', type: 'noise', balance: 'source',
    noise: NES_DRUMS },
  // Step 6: the percussion sets, from MuseScore General's kits, and the
  // sounds it lacks from VCSL and body percussion, each such sound's peak
  // a share of the set's lead, its deep sound on button 5.
  { id: 'orchestral-percussion-musescore', instrument: 'orchestral-percussion', title: 'MuseScore General orchestra kit, with VCSL\'s gong, shaken tambourine, snare roll and cymbal roll swelling', source: 'musescore', type: 'sf2',
    bank: 128, program: 48, balance: 'source', lead: 'bass-drum', attenuationScale: 0.4,
    keys: {
      gong: { source: 'vcsl', files: ['Idiophones/Struck Idiophones/Gong 1/gong_f.wav', 'Idiophones/Struck Idiophones/Gong 1/gong_mf.wav', 'Idiophones/Struck Idiophones/Gong 1/gong_fff.wav'], length: 6, fadeOut: 2, peak: 0.6 },
      'tambourine-shaken': { source: 'vcsl', files: ['Idiophones/Struck Idiophones/Tambourine 1/Tamb1_Shake_rr1_Mid.wav', 'Idiophones/Struck Idiophones/Tambourine 1/Tamb1_Shake_rr2_Mid.wav'], peak: 0.5 },
      tambourine: 54, snare: 38, 'bass-drum': 36,
      'snare-roll': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Snare Drum, Modern 1/Snare2_rollSN_v4_rr1_Mid.wav', 'Membranophones/Struck Membranophones/Snare Drum, Modern 1/Snare2_rollSN_v5_rr2_Mid.wav'], length: 1.5, fadeOut: 0.3, peak: 0.6 },
      'triangle-open': 81,
      'cymbal-roll': { source: 'vcsl', files: ['Idiophones/Struck Idiophones/Suspended Cymbal 1/susCymb1_cresc_2s.wav'], length: 4, fadeOut: 1.5, peak: 0.5 },
      cymbal: 57,
    } },
  // Trials: VCSL's other gong, its cymbal roll held level, or MuseScore
  // General's marching cymbals' roll.
  { id: 'orchestral-percussion-musescore-gong-2', instrument: 'orchestral-percussion', title: 'MuseScore General orchestra kit, with VCSL\'s other gong', source: 'musescore', type: 'sf2',
    bank: 128, program: 48, balance: 'source', lead: 'bass-drum', attenuationScale: 0.4,
    keys: {
      gong: { source: 'vcsl', files: ['Idiophones/Struck Idiophones/Gong 2/hit_full1.mp3', 'Idiophones/Struck Idiophones/Gong 2/hit_light1.mp3', 'Idiophones/Struck Idiophones/Gong 2/hit_full2_loudest_ST.mp3'], length: 6, fadeOut: 2, peak: 0.6 },
      'tambourine-shaken': { source: 'vcsl', files: ['Idiophones/Struck Idiophones/Tambourine 1/Tamb1_Shake_rr1_Mid.wav', 'Idiophones/Struck Idiophones/Tambourine 1/Tamb1_Shake_rr2_Mid.wav'], peak: 0.5 },
      tambourine: 54, snare: 38, 'bass-drum': 36,
      'snare-roll': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Snare Drum, Modern 1/Snare2_rollSN_v4_rr1_Mid.wav', 'Membranophones/Struck Membranophones/Snare Drum, Modern 1/Snare2_rollSN_v5_rr2_Mid.wav'], length: 1.5, fadeOut: 0.3, peak: 0.6 },
      'triangle-open': 81,
      'cymbal-roll': { source: 'vcsl', files: ['Idiophones/Struck Idiophones/Suspended Cymbal 1/susCymb1_cresc_2s.wav'], length: 4, fadeOut: 1.5, peak: 0.5 },
      cymbal: 57,
    } },
  { id: 'orchestral-percussion-musescore-roll-level', instrument: 'orchestral-percussion', title: 'MuseScore General orchestra kit, its cymbal roll VCSL\'s held level', source: 'musescore', type: 'sf2',
    bank: 128, program: 48, balance: 'source', lead: 'bass-drum', attenuationScale: 0.4,
    keys: {
      gong: { source: 'vcsl', files: ['Idiophones/Struck Idiophones/Gong 1/gong_f.wav', 'Idiophones/Struck Idiophones/Gong 1/gong_mf.wav', 'Idiophones/Struck Idiophones/Gong 1/gong_fff.wav'], length: 6, fadeOut: 2, peak: 0.6 },
      'tambourine-shaken': { source: 'vcsl', files: ['Idiophones/Struck Idiophones/Tambourine 1/Tamb1_Shake_rr1_Mid.wav', 'Idiophones/Struck Idiophones/Tambourine 1/Tamb1_Shake_rr2_Mid.wav'], peak: 0.5 },
      tambourine: 54, snare: 38, 'bass-drum': 36,
      'snare-roll': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Snare Drum, Modern 1/Snare2_rollSN_v4_rr1_Mid.wav', 'Membranophones/Struck Membranophones/Snare Drum, Modern 1/Snare2_rollSN_v5_rr2_Mid.wav'], length: 1.5, fadeOut: 0.3, peak: 0.6 },
      'triangle-open': 81,
      'cymbal-roll': { source: 'vcsl', files: ['Idiophones/Struck Idiophones/Suspended Cymbal 1/susCymb1_roll_f1_nloop.wav'], length: 3, fadeOut: 1, peak: 0.5 },
      cymbal: 57,
    } },
  { id: 'orchestral-percussion-musescore-roll-marching', instrument: 'orchestral-percussion', title: 'MuseScore General orchestra kit, its cymbal roll the marching cymbals\'', source: 'musescore', type: 'sf2',
    bank: 128, program: 48, balance: 'source', lead: 'bass-drum', attenuationScale: 0.4,
    keys: {
      gong: { source: 'vcsl', files: ['Idiophones/Struck Idiophones/Gong 1/gong_f.wav', 'Idiophones/Struck Idiophones/Gong 1/gong_mf.wav', 'Idiophones/Struck Idiophones/Gong 1/gong_fff.wav'], length: 6, fadeOut: 2, peak: 0.6 },
      'tambourine-shaken': { source: 'vcsl', files: ['Idiophones/Struck Idiophones/Tambourine 1/Tamb1_Shake_rr1_Mid.wav', 'Idiophones/Struck Idiophones/Tambourine 1/Tamb1_Shake_rr2_Mid.wav'], peak: 0.5 },
      tambourine: 54, snare: 38, 'bass-drum': 36,
      'snare-roll': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Snare Drum, Modern 1/Snare2_rollSN_v4_rr1_Mid.wav', 'Membranophones/Struck Membranophones/Snare Drum, Modern 1/Snare2_rollSN_v5_rr2_Mid.wav'], length: 1.5, fadeOut: 0.3, peak: 0.6 },
      'triangle-open': 81,
      'cymbal-roll': { bank: 128, program: 58, key: 93, length: 3, fadeOut: 1 },
      cymbal: 57,
    } },
  { id: 'bongo-set-musescore', instrument: 'bongo-set', title: 'MuseScore General standard kit\'s bongos, timbales and small percussion', source: 'musescore', type: 'sf2',
    bank: 128, program: 0, balance: 'source', lead: 'bongo-low', attenuationScale: 0.4,
    keys: { 'hand-clap': 39, claves: 75, tambourine: 54, cabasa: 69, 'bongo-low': 61, 'bongo-high': 60, 'triangle-muted': 80, 'triangle-open': 81, 'timbale-low': 66, 'timbale-high': 65 } },
  // Trial: VCSL's bongos.
  { id: 'bongo-set-musescore-vcsl-bongos', instrument: 'bongo-set', title: 'MuseScore General standard kit, with VCSL\'s bongos', source: 'musescore', type: 'sf2',
    bank: 128, program: 0, balance: 'source', lead: 'timbale-low', attenuationScale: 0.4,
    keys: { 'hand-clap': 39, claves: 75, tambourine: 54, cabasa: 69,
      'bongo-low': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Bongos/BongoL_Hit1_v2_rr1_Mid.wav', 'Membranophones/Struck Membranophones/Bongos/BongoL_Hit1_v2_rr2_Mid.wav'], peak: 0.9 }, 'bongo-high': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Bongos/BongoH_Hit1_v2_rr1_Mid.wav', 'Membranophones/Struck Membranophones/Bongos/BongoH_Hit1_v2_rr2_Mid.wav'], peak: 0.85 },
      'triangle-muted': 80, 'triangle-open': 81, 'timbale-low': 66, 'timbale-high': 65 } },
  { id: 'conga-set-musescore', instrument: 'conga-set', title: 'MuseScore General standard kit, with VCSL\'s three congas and a finger snap from body percussion', source: 'musescore', type: 'sf2',
    bank: 128, program: 0, balance: 'source', lead: 'cowbell', attenuationScale: 0.4,
    keys: {
      'finger-snap': { source: 'body', files: ['Samples/body/snap_r_rr1.wav', 'Samples/body/snap_r_rr2.wav', 'Samples/body/snap_r_rr3.wav'], peak: 0.5 },
      // The sleigh bells and vibraslap 6 dB below their place, by ear.
      'sleigh-bells': { key: 83, level: -6 }, cowbell: 56, 'tube-shaker': 82,
      'conga-low': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Conga/Tumba_HitN_v2_rr1_Sum.wav', 'Membranophones/Struck Membranophones/Conga/Tumba_HitN_v2_rr2_Sum.wav'], peak: 0.9 },
      'conga-middle': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Conga/Conga_HitN_v2_rr1_Sum.wav', 'Membranophones/Struck Membranophones/Conga/Conga_HitN_v2_rr2_Sum.wav'], peak: 0.85 },
      'conga-high': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Conga/Quinto_HitN_v2_rr1_Sum.wav', 'Membranophones/Struck Membranophones/Conga/Quinto_HitN_v2_rr2_Sum.wav'], peak: 0.8 },
      vibraslap: { key: 58, level: -6 }, 'wood-block-low': 77, 'wood-block-high': 76,
    } },
  // Trial: MuseScore General's congas, the middle one its high conga
  // three semitones down.
  { id: 'conga-set-musescore-congas', instrument: 'conga-set', title: 'MuseScore General standard kit, its own congas, the middle one retuned', source: 'musescore', type: 'sf2',
    bank: 128, program: 0, balance: 'source', lead: 'conga-low', attenuationScale: 0.4,
    keys: {
      'finger-snap': { source: 'body', files: ['Samples/body/snap_r_rr1.wav', 'Samples/body/snap_r_rr2.wav', 'Samples/body/snap_r_rr3.wav'], peak: 0.5 },
      // The sleigh bells and vibraslap 6 dB below their place, by ear.
      'sleigh-bells': { key: 83, level: -6 }, cowbell: 56, 'tube-shaker': 82,
      'conga-low': 64, 'conga-middle': { key: 63, shift: -3 }, 'conga-high': 63,
      vibraslap: { key: 58, level: -6 }, 'wood-block-low': 77, 'wood-block-high': 76,
    } },
  // The taiko set, with stand-ins, as no source under CC0, MIT or CC BY
  // has a shime-daiko, ka, tsuzumi or hyoshigi: MuseScore General's long
  // taiko hit for don, its rim tap for ka (chosen by ear over its
  // sticks), its claves for the hyoshigi, its short taiko hit for the
  // shime-daiko (chosen by ear over its melodic taiko drum an octave
  // up), its china cymbal 3 dB lower for the Chinese gong, chosen by
  // ear over VCSL's gongs alone and mixed with it, and VCSL's large and
  // small frame drums for the tsuzumi.
  { id: 'taiko-set-musescore', instrument: 'taiko-set', title: 'MuseScore General taiko hits, rim tap, claves and china cymbal, with VCSL\'s frame drums', source: 'musescore', type: 'sf2',
    bank: 128, program: 0, balance: 'source', lead: 'don', attenuationScale: 0.4,
    keys: {
      hyoshigi: 75, 'shime-daiko': 86, ka: 37, don: 87, tambourine: 54,
      'gong-chinese': { key: 52, length: 6, fadeOut: 2, peak: 0.6, level: -3 },
      'tsuzumi-low': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_v2_rr1_Sum.wav', 'Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_v2_rr2_Sum.wav'], peak: 0.6 },
      'tsuzumi-high': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Frame Drum/HDrumS_Hit_v2_rr1_Sum.wav', 'Membranophones/Struck Membranophones/Frame Drum/HDrumS_Hit_v2_rr2_Sum.wav'], peak: 0.6 },
    } },
  // Trials: other stand-ins.
  { id: 'taiko-set-musescore-slapstick', instrument: 'taiko-set', title: 'MuseScore General taiko set, its hyoshigi VCSL\'s slapstick', source: 'musescore', type: 'sf2',
    bank: 128, program: 0, balance: 'source', lead: 'don', attenuationScale: 0.4,
    keys: {
      hyoshigi: { source: 'vcsl', files: ['Idiophones/Struck Idiophones/Slapstick/slapstick_rr1.wav', 'Idiophones/Struck Idiophones/Slapstick/slapstick_rr2.wav', 'Idiophones/Struck Idiophones/Slapstick/slapstick_rr3.wav'], peak: 0.6 }, 'shime-daiko': 86, ka: 37, don: 87, tambourine: 54,
      'gong-chinese': { key: 52, length: 6, fadeOut: 2, peak: 0.6, level: -3 },
      'tsuzumi-low': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_v2_rr1_Sum.wav', 'Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_v2_rr2_Sum.wav'], peak: 0.6 },
      'tsuzumi-high': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Frame Drum/HDrumS_Hit_v2_rr1_Sum.wav', 'Membranophones/Struck Membranophones/Frame Drum/HDrumS_Hit_v2_rr2_Sum.wav'], peak: 0.6 },
    } },
  { id: 'taiko-set-musescore-drum-don', instrument: 'taiko-set', title: 'MuseScore General taiko set, its don the taiko drum an octave down', source: 'musescore', type: 'sf2',
    bank: 128, program: 0, balance: 'source', lead: 'don', attenuationScale: 0.4,
    keys: {
      hyoshigi: 75, 'shime-daiko': 86, ka: 37, don: { bank: 0, program: 116, key: 48 }, tambourine: 54,
      'gong-chinese': { key: 52, length: 6, fadeOut: 2, peak: 0.6, level: -3 },
      'tsuzumi-low': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_v2_rr1_Sum.wav', 'Membranophones/Struck Membranophones/Frame Drum/HDrumL_Hit_v2_rr2_Sum.wav'], peak: 0.6 },
      'tsuzumi-high': { source: 'vcsl', files: ['Membranophones/Struck Membranophones/Frame Drum/HDrumS_Hit_v2_rr1_Sum.wav', 'Membranophones/Struck Membranophones/Frame Drum/HDrumS_Hit_v2_rr2_Sum.wav'], peak: 0.6 },
    } },
  { id: 'taiko-set-musescore-taiko-tsuzumi', instrument: 'taiko-set', title: 'MuseScore General taiko set, its tsuzumi the taiko drum raised', source: 'musescore', type: 'sf2',
    bank: 128, program: 0, balance: 'source', lead: 'don', attenuationScale: 0.4,
    keys: {
      hyoshigi: 75, 'shime-daiko': 86, ka: 37, don: 87, tambourine: 54,
      'gong-chinese': { key: 52, length: 6, fadeOut: 2, peak: 0.6, level: -3 },
      'tsuzumi-low': { bank: 0, program: 116, key: 79 },
      'tsuzumi-high': { bank: 0, program: 116, key: 84 },
    } },
  // The count-in: MuseScore General's sticks, or its marching snare's
  // stick click, each as loud as the beep it replaces (-30.7 LUFS, one
  // hit in a second of silence).
  { id: 'count-in-sticks', instrument: 'count-in', title: 'MuseScore General sticks', source: 'musescore', type: 'sf2',
    bank: 128, program: 0, balance: 'source', lead: 'click', attenuationScale: 0.4, loudness: -30.7, keys: { click: 31 } },
  { id: 'count-in-marching', instrument: 'count-in', title: 'MuseScore General marching snare\'s stick click', source: 'musescore', type: 'sf2',
    bank: 128, program: 56, balance: 'source', lead: 'click', attenuationScale: 0.4, loudness: -30.7, keys: { click: 55 } },
  // Step 2 of the plan: each pitched instrument whose source is MuseScore
  // General, by its preset.
  musescore('electric-piano', 5, { layers: true }),
  musescore('harpsichord', 6),
  musescore('rock-organ', 18, { pitchCheck: { mode: 'warn', reason: 'its lowest drawbar sounds an octave below the note, so the measure often finds that octave' } }),
  musescore('pipe-organ', 19, { pitchCheck: { mode: 'warn', reason: 'its lowest stop sounds an octave below the note, so the measure sometimes finds that octave' } }),
  musescore('accordion', 21),
  musescore('classical-guitar', 24),
  musescore('acoustic-guitar', 25),
  musescore('jazz-guitar', 26),
  musescore('clean-guitar', 27),
  { ...musescore('overdriven-guitar', 29, { holdLayers: ['Distortion'], pitchCheck: { mode: 'warn', reason: 'the overdrive hides its lowest note\'s fundamental' } }),
    title: 'MuseScore General overdriven guitar, held at full level' },
  // Trial: its recordings fade 8 to 10 dB over their first 3 s from about
  // E4 up, so its held notes are kept at their level from 0.3 s.
  { ...musescore('overdriven-guitar', 29, { holdLayers: ['Distortion'], evenOut: { from: 0.3, fade: 1 }, pitchCheck: { mode: 'warn', reason: 'the overdrive hides its lowest note\'s fundamental' } }),
    id: 'overdriven-guitar-musescore-even03', title: 'MuseScore General overdriven guitar, held at its level from 0.3 s' },
  // Trial: its recordings fade 8 to 10 dB over their first 3 s from about
  // E4 up, so its held notes are kept at their level from 0.5 s.
  { ...musescore('overdriven-guitar', 29, { holdLayers: ['Distortion'], evenOut: { from: 0.5, fade: 1 }, pitchCheck: { mode: 'warn', reason: 'the overdrive hides its lowest note\'s fundamental' } }),
    id: 'overdriven-guitar-musescore-even05', title: 'MuseScore General overdriven guitar, held at its level from 0.5 s' },
  // Its tone kept above 2 kHz from 0.3 s, by up to 48 dB, until the
  // SoundFont's own loops, as the distortion guitar's is.
  { ...musescore('overdriven-guitar', 29, { holdLayers: ['Distortion'], evenTone: { from: 0.3, split: 2000, most: 48 }, evenOut: { from: 0.3 },
    pitchCheck: { mode: 'warn', reason: 'the overdrive hides its lowest note\'s fundamental' } }),
    id: 'overdriven-guitar-musescore-own2k', title: 'MuseScore General overdriven guitar, its tone kept above 2 kHz to its own loop' },
  // Trial: its body, sagging up to 12 dB for a moment after the attack in
  // most of its recordings, kept at its share from the start, by at most
  // 12 dB, before its tone is kept as above.
  { ...musescore('overdriven-guitar', 29, { holdLayers: ['Distortion'], evenBody: { from: 0, most: 12 }, evenTone: { from: 0.3, split: 2000, most: 48 }, evenOut: { from: 0.3 },
    pitchCheck: { mode: 'warn', reason: 'the overdrive hides its lowest note\'s fundamental' } }),
    id: 'overdriven-guitar-musescore-body', title: 'MuseScore General overdriven guitar, its body and tone kept' },
  // Trial: as dull late as the distortion guitar, looping early too.
  { ...musescore('overdriven-guitar', 29, { holdLayers: ['Distortion'], evenOut: { from: 0.3, fade: 1 }, loopEarly: true, pitchCheck: { mode: 'warn', reason: 'the overdrive hides its lowest note\'s fundamental' } }),
    id: 'overdriven-guitar-musescore-early', title: 'MuseScore General overdriven guitar, held at its level and tone from 0.3 s' },
  musescore('picked-bass', 34),
  musescore('slap-bass', 36, { pitchCheck: { mode: 'warn', reason: 'a slap\'s click and its low notes\' weak fundamentals mislead the measure' } }),
  musescore('violin', 40),
  musescore('cello', 42, { layers: true }),
  musescore('contrabass', 43, { pitchCheck: WEAK_FUNDAMENTAL }),
  musescore('harp', 46, { pitchCheck: WEAK_FUNDAMENTAL }),
  musescore('trombone', 57),
  musescore('tuba', 58),
  musescore('muted-trumpet', 59),
  musescore('french-horn', 60),
  musescore('soprano-sax', 64, { pitchCheck: WEAK_FUNDAMENTAL }),
  musescore('alto-sax', 65),
  musescore('tenor-sax', 66, { pitchCheck: WEAK_FUNDAMENTAL }),
  musescore('oboe', 68),
  musescore('bassoon', 70, { pitchCheck: WEAK_FUNDAMENTAL }),
  musescore('clarinet', 71),
  musescore('piccolo', 72),
  musescore('pizzicato-strings', 45),
  musescore('brass-section', 61),
  musescore('choir', 52),
  musescore('orchestra-hit', 55, { pitchCheck: { mode: 'skip', reason: 'it is a chord of the whole orchestra, with no one pitch to measure' } }),
  // The music box's octave layer begins with 49 ms of silence, so that
  // it sounds just after the strike. Pitched with the sample, that gap ran
  // from 23 to 74 ms, jumping where the layer's sample changes, so it is
  // played as a fixed delay, and each key is its own recording so that
  // the game does not pitch it either.
  musescore('music-box', 10, { layers: true, step: 1, leadDelay: 0.049 }),
  musescore('vibraphone', 11),
  // The rolls are made key by key (`layers`), the strike pitched to each
  // before it rolls, so that the game pitches a roll by at most 1.5
  // semitones, and its start and speed by at most 9%.
  { ...musescore('marimba', 12, { layers: true, roll: { from: 0.42, speed: 11, level: 4, rise: 0.25, cut: 0.6, loop: 2, release: 0.5 } }),
    title: 'MuseScore General marimba, rolling when held' },
  { ...musescore('timpani', 47, { layers: true, roll: { from: 0.6, speed: 13, level: 4, rise: 0.3, cut: 1, loop: 2, release: 0.8 },
    pitchCheck: { mode: 'skip', reason: 'a kettle drum\'s pitch is too blurred by its strike to measure' } }),
  title: 'MuseScore General timpani, rolling when held' },
  { ...musescore('steel-drums', 114, { layers: true, roll: { from: 0.4, speed: 11, level: 4, rise: 0.25, cut: 0.5, loop: 2, release: 0.4 },
    pitchCheck: { mode: 'warn', reason: 'a steel pan\'s octave partial is stronger than its fundamental' } }),
  title: 'MuseScore General steel drums, rolling when held' },
  musescore('harmonica', 22, { layers: true }),
  musescore('pan-flute', 75),
  musescore('shakuhachi', 77),
  musescore('ocarina', 79),
  musescore('banjo', 105),
  musescore('shamisen', 106, { pitchCheck: WEAK_FUNDAMENTAL }),
  musescore('koto', 107),
  musescore('synth-pad', 89),
];

export const SOURCE_LIST = SOURCES;

// The candidate each instrument in sounds/ is prepared from, chosen by
// listening (see "Sounds" in section 9 of docs/design.md). MuseScore
// General was chosen for every instrument, and is the first choice for
// instruments added later. To replace one instrument with another
// source, change its candidate here and run
// node tools/prepare-sounds.js --chosen.
export const CHOSEN = {
  // In the order of the design's table, which the game's list follows.
  'piano': 'piano-musescore',
  'electric-piano': 'electric-piano-musescore',
  'harpsichord': 'harpsichord-musescore',
  'rock-organ': 'rock-organ-musescore',
  'pipe-organ': 'pipe-organ-musescore',
  'accordion': 'accordion-musescore',
  'classical-guitar': 'classical-guitar-musescore',
  'acoustic-guitar': 'acoustic-guitar-musescore',
  'jazz-guitar': 'jazz-guitar-musescore',
  'clean-guitar': 'clean-guitar-musescore',
  'overdriven-guitar': 'overdriven-guitar-musescore-body',
  'distortion-guitar': 'distortion-guitar-musescore-body',
  'rock-guitar': 'rock-guitar-fsbs',
  'acoustic-bass': 'acoustic-bass-musescore',
  'electric-bass': 'electric-bass-code',
  'picked-bass': 'picked-bass-musescore',
  'slap-bass': 'slap-bass-musescore',
  'synth-bass': 'synth-bass-musescore',
  'violin': 'violin-musescore',
  'cello': 'cello-musescore',
  'contrabass': 'contrabass-musescore',
  'harp': 'harp-musescore',
  'trumpet': 'trumpet-musescore',
  'trombone': 'trombone-musescore',
  'tuba': 'tuba-musescore',
  'muted-trumpet': 'muted-trumpet-musescore',
  'french-horn': 'french-horn-musescore',
  'soprano-sax': 'soprano-sax-musescore',
  'alto-sax': 'alto-sax-musescore',
  'tenor-sax': 'tenor-sax-musescore',
  'oboe': 'oboe-musescore',
  'bassoon': 'bassoon-musescore',
  'clarinet': 'clarinet-musescore',
  'piccolo': 'piccolo-musescore',
  'flute': 'flute-musescore',
  'strings': 'strings-musescore',
  'pizzicato-strings': 'pizzicato-strings-musescore',
  'brass-section': 'brass-section-musescore',
  'choir': 'choir-musescore',
  'orchestra-hit': 'orchestra-hit-musescore',
  'music-box': 'music-box-musescore',
  'vibraphone': 'vibraphone-musescore',
  'marimba': 'marimba-musescore',
  'timpani': 'timpani-musescore',
  'steel-drums': 'steel-drums-musescore',
  'harmonica': 'harmonica-musescore',
  'pan-flute': 'pan-flute-musescore',
  'shakuhachi': 'shakuhachi-musescore',
  'ocarina': 'ocarina-musescore',
  'banjo': 'banjo-musescore',
  'shamisen': 'shamisen-musescore',
  'koto': 'koto-musescore',
  'square-lead': 'square-lead-code',
  'sine-wave-synth': 'sine-wave-synth-code',
  'synth-lead': 'synth-lead-code',
  'supersaw': 'supersaw-code',
  '8-bit-synth': '8-bit-synth-code',
  '8-bit-synth-bass': '8-bit-synth-bass-code',
  'synth-bell': 'synth-bell-musescore-release1',
  'synth-pad': 'synth-pad-musescore',
  'pop-drums': 'pop-drums-musescore',
  'rock-drums': 'rock-drums-musescore-power',
  'electronic-drums': 'electronic-drums-musescore',
  'synth-drums': 'synth-drums-musescore',
  'jazz-drums': 'jazz-drums-musescore-stir-even-tone-fade04',
  '8-bit-drums': '8-bit-drums-code',
  'orchestral-percussion': 'orchestral-percussion-musescore',
  'bongo-set': 'bongo-set-musescore',
  'conga-set': 'conga-set-musescore',
  'taiko-set': 'taiko-set-musescore',
  'count-in': 'count-in-marching',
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
