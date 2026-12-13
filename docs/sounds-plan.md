# Sounds plan

All seven steps are done, with MuseScore General chosen for every
instrument by ear, so this document now records how it was built. The
decisions made along the way are in "Sounds" in section 9 of the design,
which is current where the two differ.

This is the handoff for implementing sampled sounds, the next item in
section 9 of [design.md](design.md). The design records what was agreed,
under "Sounds": samples replace the synthesised sounds, with a hidden
fallback, instruments as folders, the licences allowed, and the end of the
names `lead`, `soft` and `bass`. This document suggests how to build it,
lists the candidates to compare by ear, and lists what is not yet decided.

Everything already built must keep working: playing alone and together,
scale, chord and drums parts, dynamics and the mix, the composition page and
the converter. The project's songs will sound different, as agreed, and the
user checks them by ear. Sound settings and presets come after this plan.
Where an earlier plan and the design differ, the design is current.

## Candidates

The instruments are chosen by listening (step 3). Each candidate's licence
is CC0, MIT or CC BY, as the design allows. Check each licence again when
fetching, and record it in the candidate's description.

| Instrument | Candidates |
|---|---|
| Piano | VCSL Steinway B grand and Yamaha upright (CC0), Salamander Grand Piano (CC BY 3.0), MuseScore General (MIT) |
| Strings | VSCO 2 CE violin, viola and cello sections, each over its own range (CC0), MuseScore General (MIT), FluidR3_GM string ensemble (MIT) |
| Flute | VSCO 2 CE flute (CC0), Ixox flute (CC BY 4.0), MuseScore General (MIT) |
| Trumpet | VSCO 2 CE trumpet (CC0), MuseScore General (MIT) |
| Electric bass | Karoryfer Growlybass, a Jazz Bass (CC0), MuseScore General (MIT) |
| Acoustic bass (a plucked double bass) | VSCO 2 CE solo double bass, plucked (CC0), dsmolken double bass, plucked (CC0), Karoryfer Meatbass and Sneakybass, plucked (CC0), MuseScore General's Acoustic Bass (MIT) |
| Drum kit | Virtuosity Drums (CC0), Karoryfer Unruly Drums with VCSL's tambourine (CC0), MuseScore General's standard kit (MIT) |

Where they are:

- VSCO 2 CE: https://github.com/sgossner/VSCO-2-CE
- VCSL: https://github.com/sgossner/VCSL
- Salamander, Ixox, Karoryfer, dsmolken and Virtuosity: under
  https://github.com/sfzinstruments
- FluidR3_GM: https://github.com/gleitz/midi-js-soundfonts
- MuseScore General: the `.sf2` file published by MuseScore (version 0.2),
  with its licence file

Meatbass and Sneakybass were first listed as electric basses, but both are
double basses (Meatbass is the same 1958 Otto Rubner bass as dsmolken's), so
they moved to the acoustic bass, and Growlybass took their place.
VSCO 2 CE and VCSL keep their SFZ mappings on branches of their own (`SFZ`
and `sfz`), with the recordings beside them, and VCSL's licence is on its
`master` branch.

FluidR3_GM is kept only where it sounds different from MuseScore General,
which is built from FluidR3Mono, a mono conversion of FluidR3_GM. GeneralUser GS and TimGM6mb were ruled out on their
licences, and FreePats can be looked at one instrument at a time if a gap
remains.

## Suggested order

Each step ends with something that can be checked.

1. **Preparing candidates.** A Node script fetches only the recordings each
   candidate needs, not whole libraries: one loudness, a recording every few
   semitones across the range, and for drums a few hits of each of the ten
   sounds. It reads SFZ mappings for the SFZ libraries and `.sf2` files
   directly for MuseScore General, whose recordings come with their root
   notes and loops. With `ffmpeg`, it trims silence, matches loudness, makes
   a crossfaded loop where a recording has none, and encodes each
   recording. It writes each candidate as an instrument folder with its
   description, into a folder git ignores. Check: tests cover the pure
   parts (reading SFZ and `.sf2` mappings, choosing recordings, writing
   descriptions), and every candidate in the table is prepared.
2. **Playing samples.** `audio.js` plays an instrument from its folder: the
   nearest recording for each note, tuned by playback rate, looped while
   held, faded on release, and bent or started afresh on a slide, as its
   description says. Velocity changes the volume. Drum hits ring out, and a
   closed hi-hat cuts off an open one, as now. Chords sound through the same
   voices. The fallback voice plays any instrument that is not loaded.
   Check: tests cover choosing a recording for a note and reading a
   description. The game still plays every song, with the fallback where
   no instrument is loaded yet.
3. **The listening page.** A page in `trial/`, not published, as the
   multiple devices trial was. For each instrument, the same passages from
   the project's songs on every candidate: the melodies of "Ode to Joy" and
   "Rondo alla Turca" for piano and the leads, the chords of "Ode to Joy"
   for strings, the bass and drums of "When the Saints", and for every
   instrument single notes across its range, a note held for eight seconds
   and a slide. Candidates switch while a passage plays. A blind mode
   shuffles them as A, B, C and reveals them afterwards. A button plays the
   whole song with a candidate in its part. Beside each are its size,
   licence and range. Check, by the user: on a computer and a phone, one
   candidate is chosen for each instrument, and between flute and trumpet
   and between the basses. Record the choices in the design.
   Done: MuseScore General was chosen for every instrument, and both
   leads and both basses are kept (see "Sounds" in the design). The
   other candidates stay in `tools/sound-candidates.js`, so any one
   instrument can be prepared from another source later.
4. **The chosen instruments.** The chosen candidates are prepared into
   `sounds/`, one folder each, with their licences and one attribution list
   gathered from the descriptions. The Pages workflow publishes `sounds/`.
   Check: the attribution list names every source, and the folders'
   total size is reported.
   Done: `node tools/prepare-sounds.js --chosen` prepares the instruments
   named in `CHOSEN` in `tools/sound-candidates.js` into `sounds/`, with
   `sounds/ATTRIBUTION.md`. The seven come to 4.41 MB. Each recording's
   name carries a hash of its content, and encoding is repeatable, so
   running it again changes no names unless a recording changes. A test
   checks that every instrument in `sounds/` reads, has its files and
   licence, and is in the attribution list.
5. **Songs name their instruments.** The song check accepts the instrument
   names, and an unknown name plays with the default for its part's kind,
   with a message, as the design says. A drums part may name its kit. The
   notation, the composition page, the converter's instrument mapping and
   MIDI export follow. The user chooses the instrument for each part of the
   project's songs. Check: tests cover the names, the defaults and the
   message, and every song names its instruments.
   Done: the instruments are listed in `js/instrument-list.js`, written by
   `node tools/prepare-sounds.js --chosen`. The game reads a song with an
   unknown name and says so, and the composition page reports it as a
   mistake. The converter maps a program to the instrument with it, or the
   nearest played alike, and MIDI export writes the instrument's program.
   The fallback is now one simple voice, and drums not loaded play the
   synthesised kit. Until step 6 loads them, every part plays the
   fallback.
6. **Loading.** The game loads the chosen song's instruments when the song
   is chosen, before the count-in, and shows its progress. When playing
   together, each device says when its instruments are ready, and the host
   starts when all are. An instrument that is not ready in time plays with
   the fallback. Check, by the user: the first song on a phone with an
   empty cache, and two devices where one loads slowly.
   Done: the lobby keeps `loaded`, the players whose devices have the
   chosen song's instruments, and alone Start waits for them too, ten
   seconds at most, as the host does. Checked by the user: the
   instruments play correctly on a phone, and two devices played
   together as before, with the instruments on both. A device loading
   slowly could not be made to happen; in Chrome, sounds held back on
   purpose started the song after ten seconds.
   The composition page was missed at first, and played every part with
   the fallback whatever its sound. It now loads the song's instruments
   too, without waiting for them (see "Composition tool" in section 9 of
   the design).
7. **Levels.** The player's level, autoplay's, the default velocity, the
   chord scaling and the reverb are set again for the samples. Check, by
   the user: every song alone and together, on a computer and a phone,
   including the phone's memory over several songs.
   Done: measured with a page that renders every song through the
   engine with the samples and through the engine as it was with the
   synthesised sounds. The samples play at 3 times a note's level and
   the drums at 2.1, which brings each song within about 2 dB of its
   loudness before, and each recording's loudness is matched over its
   first second. The other levels stay as they were. Each
   `instrument.json` is fetched with `cache: 'no-cache'`, as its
   recordings' names change when they do. Checked by the user by ear:
   nothing sounded wrong.

The plan is complete.

## Suggested file layout

This is a suggestion. Change it if a better split appears.

```
js/instruments.js          read an instrument's description, choose a
                           recording for a note (pure)
tools/prepare-sounds.js    fetch and prepare candidates and chosen
tools/sound-candidates.js  the candidates, their sources and licences
tools/sound-prep.js        choose recordings, trim, loop, describe (pure)
                           instruments
tools/sfz.js               read SFZ mappings (pure)
tools/sf2.js               read .sf2 files: samples, root notes, loops (pure)
trial/sounds/              the listening page
sounds/<instrument>/       recordings and instrument.json
sounds/ATTRIBUTION.md      every source and licence
test/instruments.test.js
test/sfz.test.js
test/sf2.test.js
test/sound-prep.test.js
```

## Technical notes

- **Loops after decoding.** MP3 and AAC add silence at the start when
  encoded, which can move a loop. Measured in step 1 with a click at a
  known sample: MP3 decoded by FFmpeg, as Chrome decodes it, starts on
  time, but decoded by Core Audio, as Safari does, starts 584 samples
  late, so its loops would differ between the browsers. AAC in MP4 and
  FLAC start on time in both, and AAC is the smaller, so the candidates
  are AAC. Each candidate's loops also decode to the same length and join
  smoothly in both. Still to check in the browsers themselves: the
  eight-second note on the listening page in Chrome and Safari.
- **Memory.** Decoded audio takes about ten times the space of MP3. Keep
  recordings mono and short, and drop an instrument's decoded recordings
  when no loaded song uses it.
- **Bending.** A slide on a sampled note changes the playback rate of the
  recording already playing. Far from its root note a recording sounds
  unnatural, so a long bend may switch to the nearer recording with a
  short crossfade.
- **The fallback.** Keep one simple synthesised voice from today's code,
  never chosen by name. It is also what the tests and Node can rely on.
  Until songs name their instruments (step 5), a part's sound name is
  looked up among the loaded instruments, and the fallback still plays
  today's three synthesised sounds by their names, and today's drums.
  Step 5 reduces it to the one voice.
- **Caching.** The browser's HTTP cache keeps the files. Each file's name
  carries its content's hash, so a changed recording is fetched again.
- **Attribution.** CC BY needs credit where the work is used. The
  attribution list is published with the samples, and the game links to
  it, for example from the setup screen.

## Not yet decided

Each has a suggested default. Use the default and report it, unless it turns
out to need more than that. Ask the user before anything larger.

| Topic | Suggested default |
|---|---|
| Instrument names | `piano`, `strings`, `flute`, `trumpet`, `electric-bass` and `acoustic-bass`, for whichever stay after listening, following the design's rule of General MIDI names, and `pop-kit` for the drum kit, or `rock-kit` if the chosen kit sounds clearly heavier. |
| Instrument descriptions in everyday words | One line each: `piano` "an acoustic grand piano", `strings` "a string section: violins, violas and cellos", `flute` "a concert flute", `trumpet` "a trumpet", `electric-bass` "a bass guitar, played with the fingers", `acoustic-bass` "a plucked double bass, as in jazz", `pop-kit` "a drum kit for pop". |
| Defaults for an unknown name | `piano` for a scale part, `strings` for a chord part, and the drum kit for a drums part, also when a drums part names none. |
| Recordings per instrument | One every three semitones, one loudness, mono, 44.1 kHz. |
| File format | MP3 at 128 kbit/s mono, if loops survive decoding in Chrome and Safari. If not, AAC or FLAC, whichever does. Used in step 1: AAC at 128 kbit/s mono in `.m4a`, since MP3 did not keep its loops (see the technical notes). |
| Bend or start afresh | Strings, flute, trumpet and electric bass bend. Piano and acoustic bass (plucked) start afresh. |
| How long the host waits for slow devices | Ten seconds after the last player is ready, then the song starts and slow devices use the fallback. Used in step 6, and alone Start waits ten seconds at most too. |
| Where the attribution list is linked | From the setup screen, beside the song list. |
| MIDI programs for export and import | Each instrument's description gives its General MIDI program, which MIDI export writes and the converter maps to. |

## After this plan

Sound settings and presets (see the design), recordings at several
loudnesses, and more instruments. Record what is decided along the way in
section 9 of the design.
