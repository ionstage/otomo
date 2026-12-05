# MIDI conversion plan

This is the handoff for implementing MIDI conversion and the format additions
it brings, the next item in section 9 of [design.md](design.md). The design
records what was agreed, under "MIDI conversion", and the sectioning of
chord parts with more than 32 chords under "Chord parts". This document
suggests how to build it, and lists what is not yet decided.

All seven steps are done. The user checked steps 2 to 4: the tempo marker,
the dynamics alone and on two devices, and the mix, including on a phone.
The last check of step 7, converting a real MIDI file of a piece the
project has, waits until such a file is available. Converting "When the
Saints" to a MIDI file made from the song itself and back gave the same
notes, scale positions, tempo and length. So this document now records how
it was built. The decisions made along the way, such as the tempo marker
and the converter's details, are in section 9 of the design.

Everything already built must keep working as it does now: playing alone and
together, and scale, chord and drums parts. Every existing song stays valid
and sounds the same, since everything new is optional and the format stays at
version 1. Where an earlier plan and the design differ, the design is
current.

## Suggested order

The game's features come first, each usable in a hand-written song, and the
converter last, writing all of them. Each step ends with something that can
be checked.

1. **Tempo changes in the game.** A pure tempo map turns beats into seconds
   and back, with steps at sixteenth-note positions. `song.js` builds it from
   the song's start tempo and its changes, and resolves every note through
   it. Everything that now uses `secondsPerBeat` uses the map instead:
   `roll.js` (the line, the triangles, the beat band, the scrolling and the
   early-release display), `audio.js` (scheduling), `main.js` and
   `intro.js`. The count-in keeps the start tempo. The song check also
   rejects time signatures other than 2/4, 3/4 and 4/4. Check: tests cover
   the map, including a beat with a change inside it, and every existing
   song resolves exactly as before.
2. **Tempo markers.** Draw a few designs for the marker side by side, each
   at least as large as a note head, so the user can choose, as was done
   for the triangles and the drum heads. Add tempo changes to a song to try
   them (see "Not yet decided"). Check, by the user: the marker is chosen and
   recorded in the design, and a tempo change can be followed in play.
3. **Velocity and volume changes.** `song.js` reads each note's velocity and
   the part's volume steps, and gives every note a loudness. Autoplay plays
   notes at it, and a player's press sounds at its matched note's loudness,
   or the nearest note's. The `note` message to other devices carries the
   loudness. Check: tests cover the loudness of notes and presses, and the
   user hears the dynamics in a song, alone and on two devices.
4. **The mixer.** Each part's volume, stereo position and reverb, with one
   shared reverb whose echo is generated in code, and the player's own part
   centred. A limiter on the output keeps loud settings from clipping.
   Check, by the user: the mix sounds right, and a phone plays it without
   glitches.
5. **Chord sections.** `chords.js` splits a chord part with more than 32
   chords into sections, assigns each afresh, and gives each its dummy
   chords. Check: tests cover a section starting at the 33rd distinct chord,
   a chord that moves between sections, and parts of 32 chords or fewer
   staying as they are.
6. **Reading MIDI files.** A pure reader for Standard MIDI Files (formats 0
   and 1): tracks, channels, notes with velocity, tempo, time signature,
   key signature, program changes and controllers 7 and 11. Check: tests
   read files built byte by byte in the tests, so no MIDI files of unknown
   origin are needed.
7. **The converter.** A Node command that lists a file's tracks and
   channels, then converts the parts it is told to, by the rules in the
   design, and writes the song with a report of everything it changed or
   dropped. Then `tools/arrange-songs.js` chooses the scale positions.
   Check: tests cover snapping, short notes, overlaps, picking one line,
   chords, drums, pickups, 2/2, thinning, and the report. The user then
   converts a MIDI file whose licence allows it, of a piece the project
   already has, and compares the result with the hand-made song.

## Suggested file layout

This is a suggestion. Change it if a better split appears.

```
js/tempo.js             the tempo map: beats to seconds and back (pure)
js/midi.js              read a Standard MIDI File (pure)
tools/convert.js        turn read MIDI data into a song (pure)
tools/midi-to-song.js   the command: list a file, convert it, report
test/tempo.test.js
test/midi.test.js
test/convert.test.js
```

The MIDI reader is in `js/` so that the composition tool, a browser page,
can import it later. It is not loaded by the game. `tempo.js`, `midi.js` and
`convert.js` must be pure, so they can be tested with `node --test`.

## Technical notes

- **The tempo map** is a list of steps, each with its beat, its time in
  seconds and its tempo. Beat to time and time to beat each find the step
  and work within it. Before beat 0, the count-in uses the start tempo.
- **A note across a tempo change.** Its start and end are each placed by the
  map, so its length in seconds is right. The duration rule's "one beat"
  is the beat's length at the note's start.
- **Loudness.** MIDI's usual curve makes loudness the square of the value,
  for velocity and for volume alike. A note's loudness is the product of its
  velocity, the part's volume at the note's start and the mixer volume. A
  volume step during a held note does not change it.
- **Default loudness.** A note with no velocity must sound as it does now,
  so the default velocity should give today's level, with some headroom for
  louder notes.
- **Reverb.** One `ConvolverNode` with an impulse made from noise that dies
  away, which needs no audio file, and a send from each part. Put it before
  the master gain, so that pausing fades it too.
- **Stereo.** A `StereoPannerNode` for each part. The player's own part is
  always centred, but another player's part on this device uses its pan.
- **Thinning.** "Too small to hear" for a volume change can be a change of
  under about 1 dB.

## Not yet decided

Each has a suggested default. Use the default and report it, unless it turns
out to need more than that. Ask the user before anything larger.

Every default below was used as suggested.

| Topic | Suggested default |
|---|---|
| Song-level tempo changes in the format | `"tempoChanges": [{ "at": 64, "tempo": 96 }]` beside `"tempo"`, which stays the start tempo. A gradual change can later add a field to an entry. |
| Velocity in the format | `"velocity"` on a note, chord or drum event, from 0 to 1. With none, 0.8 (MIDI's 100 or so), which gives today's level, so 1 is a little louder. |
| Volume changes in the format | `{ "at": 32, "volume": 0.6 }` in the part's events, as `do` events are, from 0 to 1, with 1 at the start. |
| The mixer in the format | `"mix": { "volume": 1, "pan": 0, "reverb": 0 }` on a part, each optional: volume from 0 to 1, pan from -1 (left) to 1 (right), reverb from 0 to 1. |
| The reverb's sound | A short room, about 1.5 seconds, the same for every song. |
| Songs to try tempo, dynamics and the mixer | "When the Saints": the second time through faster, as brass bands often play it, the first chorus softer with accents on the drums, and some reverb and stereo spread. Ask the user before changing the other songs. |
| How the command is used | `node tools/midi-to-song.js file.mid` lists the tracks and channels. Adding `--part "Melody=2:scale"` for each part converts, with `--title`, `--composer` and `--do` where the file does not say. It writes to a file named with `--out`. |
| MIDI instruments to built-in sounds | Bass instruments to `bass`, pads, strings, organs and choirs to `soft`, and the rest to `lead`. |

## After this plan

Gradual tempo and volume changes are left for a later try (see the design).
Record what is decided along the way, such as the tempo marker, in section 9
of the design.
