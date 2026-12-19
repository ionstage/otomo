# Instruments plan

This is the handoff for adding the instruments agreed under "More
instruments" in section 9 of [design.md](design.md). The design records
what was agreed: what counts as an instrument, the full list with labels,
names, General MIDI programs and sources, the code-made recipes, the drum
kits and the percussion sets with their layouts and two-letter names. This
document suggests how to build it and lists what is not yet decided.

Everything already built must keep working: playing alone and together,
scale, chord and drums parts, dynamics and the mix, the composition page,
the converter and MIDI export. The seven built instruments must sound as
they do now, apart from the sound tool's fixes (see below); only
`acoustic-bass`'s label changes, to "Acoustic bass",
and the drum kit's name and label, from `pop-kit` "Drum kit" to
`pop-drums` "Pop drums". The song format stays at version 1, and
every existing song stays valid. Sound settings and presets come after this
plan. Where an earlier plan and the design differ, the design is current.

## What the listening pages found

The choices were made by ear on listening pages built outside the
repository, with a scratch copy of `tools/prepare-sounds.js`. They are
private artifacts the user can open, and can be read with the Artifact
tool for their code:

- https://claude.ai/artifact/S4VQd3aDSXHoQ5ZKnAEBBT (three rounds of synths,
  kits and the rock guitar; its last version holds round 3 only, earlier
  versions the rest)
- https://claude.ai/artifact/HM3dtuh2JDgjY6Dknry1Nz (the scratch timing and
  the short hiss)

Preparing MuseScore General's synth presets showed four gaps in the sound
tool. The scratch copy worked around each, and the tool needs them properly:

1. **Short looped samples on fading instruments.** For an instrument with
   `seconds` (one that fades rather than holds), the tool keeps only the
   sample's raw length. Many synth presets, such as Crystal (98) and Synth
   Bass 1 (38), are a short sample with a loop, faded by the preset's
   volume envelope, so they came out 0.05 to 0.5 s long and cut off. The
   fix: when a fading instrument's zone loops, write the loop out to the
   instrument's length and apply the zone's volume envelope (attack, hold,
   decay, sustain), read from generators 34 to 37 as `sf2.js` already
   reads the release (38), with the preset's values added to the
   instrument's.
2. **Layered presets.** For a held instrument the tool keeps only the
   first zone, assuming the others are the other side of a stereo pair.
   Fantasia (88), the chosen Synth Bell, is three layers with different
   root notes and envelopes: a DX7 bell, a synth bell and a sawtooth pad.
   The fix: an option to keep every layer, each pitched to the recording's
   note on its own (its root and tuning differ), with its own envelope,
   mixed, and then looped where the mix is steady.
3. **The pitch check.** It dropped the low notes of the distorted guitar
   (C2 to A2) and every recording of the bells and bell pads, measuring
   them an octave or more off, as distortion and inharmonic bells confuse
   it. A candidate needs a way to skip the check, or a check that only
   warns, recorded beside the candidate with the reason.
4. **Recordings joined at preparation time.** The scratch is the TR-808
   kit's scratch push with its scratch pull starting 100 ms later, and the
   rock guitar's power chord is three notes (root, fifth and octave). Both
   are made into one recording when the instrument is prepared, so the
   engine plays them as it plays any recording.

The plan first said the seven built instruments must come out exactly as
now when prepared again, assuming none of them loops on a fading
instrument. They do: MuseScore General's piano, basses and kit loop
their zones. The user then agreed that they change, so that every
instrument is prepared alike, and after comparing each as built with it
prepared by the fixed tool on the listening page, they were prepared
again.

## Suggested order

Each step ends with something that can be checked. The user checks sound
by ear.

1. **The sound tool.** Fix the four gaps above, with the pure parts
   (envelope, layer pitching, joining) in `tools/sound-prep.js` and
   `tools/sf2.js`, and tests. Check: tests pass, and the user compares
   the seven built instruments as built and as now prepared, by ear,
   before `node tools/prepare-sounds.js --chosen` prepares them again
   (done).
2. **The MuseScore General instruments.** Add a candidate for each pitched
   instrument in the design's table whose source is MuseScore General,
   with its settings (range, slide, release, held or fading), and extend
   the listening page in `trial/sounds/` with a group per family of the
   design's table, playing a passage suited to each. MuseScore General is
   the first choice, so the page is a check, not a comparison: an
   instrument that sounds wrong is reported to the user, who may ask for
   another source. Then add them to `CHOSEN`. Check, by the user: every
   instrument on the listening page, then a few in the game (done).
3. **Instruments made in code.** A third kind of instrument beside
   recordings and drums: its `instrument.json` has a recipe instead of
   recordings, and `audio.js` plays it live with oscillators. The recipes
   are in the design. `js/instruments.js` reads and checks a recipe, as it
   reads a description today. Slides bend the oscillators. The engine's
   hidden fallback voice stays as it is. Check: tests read the recipes,
   and the user compares each instrument in the game with the listening
   pages (done).
4. **Drum kits with their own sounds.** Today `DRUM_KIT` in `js/drums.js`
   fixes each button's sound, two-letter name and label for every kit.
   Each kit's description instead gives, for each button, its sound, its
   two-letter name and its name, and which buttons slide and which sound
   cuts off which. A kit that gives none keeps today's, so the built kit and
   existing songs do not change. The notation reads and writes a drums
   part's names by its instrument, as its heading comes first; a name
   another kit has but this one does not is a mistake, saying which kit
   has it. MIDI import maps General MIDI drum notes to the kit's sounds,
   and export writes each sound's note (see the technical notes). Colours
   stay with the buttons. Check: tests for each kit's names in the
   notation, the converter and the MIDI writer, and a song on each kit
   (done; the tests now use the built kits, and one made-up set).
5. **The kits.** `rock-drums`, `electronic-drums`, `synth-drums`, `jazz-drums`
   from MuseScore General, with the replaced sounds and the joined
   scratch, and `8-bit-drums` rendered by the tool from the NES noise
   settings below. Check, by the user: each kit in the game (done; the
   jazz drums' swirl is a brush stirred on a snare from Unruly Drums, and
   the 8-bit drums' tambourine and toms were changed by ear).
6. **The percussion sets.** For each set, first find its sources: which
   sounds MuseScore General has (General MIDI notes, its Orchestra kit
   (bank 128, program 48), and any Roland GS extras), and for the rest,
   candidates under CC0, MIT or CC BY (VSCO 2 CE has orchestral
   percussion), reported to the user before building. Then build the set
   as a kit with its layout, names, sliding and cut-offs from the design.
   The orchestral set is likely the easiest and the taiko set the
   hardest, as General MIDI has only one taiko sound. Check, by the user:
   each set on the listening page and in the game (done; the taiko set
   uses stand-ins, as no allowed source has most of its sounds, and
   real recordings may replace them later).
7. **Names, labels and lists.** `acoustic-bass` becomes "Acoustic bass",
   and `pop-kit` is renamed `pop-drums`, labelled "Pop drums": its folder
   in `sounds/`, its candidate, `js/instrument-list.js`, the default kit
   for a drums part, "When the Saints" (JSON and text) and the tests.
   `pop-kit` is not kept as an old name, as the game's users are still
   only developers. The composition page's list of instruments and
   its guide, the instrument choosers and the converter's defaults show
   every instrument, ungrouped, in the design's order. Check: the
   project's songs still play with the same instruments, and the
   composition page lists them all (done; the lists were
   already built from `js/instrument-list.js` in the design's order, so
   only the rename and the two labels changed).

Steps 2, 3 and 4 do not depend on each other and can be done in any order
after step 1. Step 5 needs 4, and step 6 needs 4.

## Suggested file layout

This is a suggestion. Change it if a better split appears.

```
tools/sound-candidates.js  the new candidates, their settings and CHOSEN
tools/sound-prep.js        envelope, layer pitching, joining (pure)
tools/sf2.js               volume envelope generators (pure)
tools/nes-noise.js         the NES noise channel, for 8-bit-drums (pure)
js/instruments.js          read recipes and per-kit drum maps (pure)
js/drums.js                a kit's map in place of the fixed DRUM_KIT
js/audio.js                play recipes with oscillators
sounds/<instrument>/       recordings or a recipe, and instrument.json
trial/sounds/              the listening page, a group per family
test/nes-noise.test.js
test/instruments.test.js   recipes and drum maps
```

## Technical notes

- **Recipe format.** A suggestion: `"synth": { "oscillators": [{ "wave":
  "square", "detune": -8, "level": 0.7 }, ...], "attack": 0.004,
  "release": 0.04 }`, with `wave` one of `sine`, `square`, `sawtooth`,
  `triangle`, `pulse` (with `width`) and `nes-triangle`, and an optional
  `punch` (a starting level and how long it takes to settle) for
  `supersaw`. Levels in the listening pages were set by ear against the
  samples (a plain square at 0.09 of full scale, a sawtooth at 0.12),
  then matched by the same loudness rule as the recordings: measure each
  recipe's note over its first second and scale it to −20 LUFS, so that
  it sits with the sampled instruments.
- **NES waves.** The pulse is a `PeriodicWave` with cosine terms
  `2 / (nπ) · sin(nπ · width)` for harmonic `n`. The triangle is 32 steps
  of 4 bits, from 15 down to 0 and back up, its harmonics found by
  integrating each step exactly. Both start and end within about 1 ms, as
  the NES does.
- **NES noise.** A 15-bit shift register, starting at 1. Each clock, the
  new bit is bit 0 XOR bit 1 (long mode) or bit 0 XOR bit 6 (short mode),
  shifted in at bit 14. It is clocked at 1,789,773 Hz divided by one of
  16 periods: 4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762,
  1016, 2034 and 4068. The output is the inverse of bit 0, at a volume
  stepped down in 16 steps over the sound's length. The settings chosen
  by ear, as period index (from, to, over how long) and length:

  | Sound | Period | Length | Mode |
  |---|---|---|---|
  | Kick | 12 to 15 over 0.05 s | 0.14 s | long |
  | Snare | 6 to 8 over 0.12 s | 0.20 s | long |
  | Tom L | 11 to 13 over 0.15 s | 0.2 s (first 0.26 s) | long |
  | Tom M | 10 to 12 over 0.15 s | 0.18 s (first 0.24 s) | long |
  | Tom H | 9 to 11 over 0.15 s | 0.16 s (first 0.22 s; the toms shortened by ear in step 5) | long |
  | Hi-hat | 1 | 0.05 s | long |
  | Open hi-hat | 1 | 0.42 s | long |
  | Cymbal | 3 to 5 over 0.9 s | 1.3 s | long |
  | Tambourine | 0 | 0.25 s | long (first 2, 0.13 s, short; changed by ear in step 5) |
  | Hiss (rim's place) | 2 | 0.10 s | long |

  The kit played at about a third of the other kits' level on the
  listening pages; balance it by the tool's drum rule like any kit.
- **Rock guitar.** FreePats' FSBS dist1 SFZ (`EGuitarFSBS-dist1 bridge
  20220911.sfz`, CC0, branch `main`) has single distorted notes from C2
  to C#6, a soft and a normal layer, and four round-robin takes. Take the
  normal layer's first take. A power chord at note `n` mixes `n`, `n + 7`
  and `n + 12`, each at about 0.7, so the root's range is C2 to about C#5.
  It is held, as the distorted guitars are (see below).
- **Fading or held.** Each new instrument is held (looped, bends on a
  slide) or fading (starts afresh), by how it is played. Held: organs,
  accordion, strings, brass, woodwinds, choir, harmonica, the synth leads,
  synth bell (its pad held, see section 9 of the design) and pad, and the
  overdriven, distortion and rock guitars, whose distortion sustains a
  note while it is held (see section 9 of the design). The marimba,
  timpani and steel drums roll when held: a strike, then the strike
  repeated, starting afresh on a slide (see section 9 of the design).
  Fading: pianos, harpsichord, the other guitars, basses but
  `contrabass`, harp, pizzicato strings, orchestra hit, the music box
  and vibraphone, banjo, shamisen, koto. `contrabass` is bowed, so
  held.
- **MIDI.** Import maps a program to the first instrument in the design's
  table with that program, so 30 becomes `distortion-guitar`, not
  `rock-guitar`, and 80 `square-lead`. Export writes each instrument's
  program, and for a kit or set its program on channel 10 and each
  sound's General MIDI note: ride 51, brush swirl 40 (as in General MIDI's
  brush kit), the scratch 29 (Roland GS's scratch push), the hiss 37 (the
  rim it replaces). The percussion sets' notes follow General MIDI where
  it has the sound, and otherwise the nearest, recorded in the
  description.
- **Size.** About sixty instruments at 0.2 to 0.8 MB each, so 20 to 40 MB
  in the repository, was the first estimate. Since step 1 aligned every
  setting with MuseScore General, notes ring until they fade and each
  zone keeps its recording, so instruments are larger: the seven built
  ones grew from 4.4 to 10.2 MB, the piano to 6.1 MB, the electric
  bass to 1.9 MB. Expect 40 to 80 MB for all. After step 2 the 55
  built instruments are 58.3 MB; after step 3 the 61 are 56.6 MB, the
  electric bass now made in code. The game already loads only a chosen
  song's instruments.

## Not yet decided

Each has a suggested default. Use the default and report it, unless it
turns out to need more than that. Ask the user before anything larger.

| Topic | Suggested default |
|---|---|
| Ranges | Each instrument's usual range in orchestration references, within what its samples cover. |
| Descriptions in everyday words | One line each, as the built ones, such as "a bowed double bass" for `contrabass` and "a bass guitar played with a pick" for `picked-bass`. |
| Two-letter names of the replaced kit sounds | As the design gives them: `RD`, `SC`, `BW`, `HS`. |
| Where the jazz kit's brush swirl sounds when a song written for another kit plays on it | Its buttons, as for any kit: the JSON stores buttons, so Tom M and the tambourine play the swirl. |
| A General MIDI drum note a kit does not have | Mapped to the nearest sound it has, as the converter does today, or dropped. |
| The order of instruments in lists | The design's table order, kits after pitched instruments, sets after kits. |
| Joining recordings | The second starts at a fixed offset and is added to the first, with no fade. |

## After this plan

Sound settings and presets (see the design), including settings of each
instrument's own, such as the 8-bit synth's pulse width. Record what is
decided along the way in section 9 of the design.
