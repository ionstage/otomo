# Composition tool plan

All six steps are done. What waits: trying an exported MIDI file in
another program, and recording a phrase on a phone. Decisions made along
the way are recorded in section 9 of the design, which is current where
it and this plan differ.

This is the handoff for implementing the composition tool, the next item in
section 9 of [design.md](design.md). The design records what was agreed,
under "Composition tool": who it is for, the text notation element by
element, and what the tool does around it. This document suggests how to
build it, and lists what is not yet decided.

Everything already built must keep working as it does now: playing alone and
together, scale, chord and drums parts, tempo changes, dynamics, the mix and
the MIDI converter. The song JSON format stays at version 1, and every
existing song stays valid and sounds the same. Where an earlier plan and the
design differ, the design is current.

## Suggested order

The notation comes first, as pure modules with tests, then the project's
songs in it, then the page, and then what reaches beyond the page. Each step
ends with something that can be checked.

1. **Reading the notation.** A pure reader turns a song's text into song
   JSON, by the rules in the design: the headings, beat cells, chord
   definitions, the drums' `A` and `B` lines, velocity, tempo and volume
   changes, scale positions and comments, with levels from 0 to 100
   becoming 0 to 1. A part with no positions gets them from the
   arrangement rules, so `tools/arrange.js` moves into `js/` for the
   browser to load. Every mistake is reported at its position
   (`bar.beat.sixteenth`, or the line for a heading), in words a player
   understands, and the JSON is then checked by `resolveSong` as any song
   is. Check: tests cover every element, every kind of part, and the
   mistakes: a bar with too few or too many beats, a `-` with no note
   before it, an unknown chord name or sound, a hit on the wrong group's
   line, positions given for only some of a part.
2. **Writing the notation, and the project's songs.** A pure writer turns
   song JSON into text, laid out as the design describes, with tuned
   positions written out. The four songs get a text file each beside their
   JSON, and a test reads each text file and compares the JSON it gives
   with the song's. Check: the test passes for all four songs, and reading
   what the writer wrote gives the same song for every song and for the
   tests' own songs.
3. **The page.** A page for writing a song: the text, a list of mistakes
   by position that updates as the text changes, a preview of one part's
   roll as the game draws it, playback of the song from a chosen bar with
   parts muted or played alone, and opening and saving a text file. JSON
   is the game's own data, so players do not save it: a command turns a
   text file into JSON for the project's songs. The text being written is kept in the browser, so a
   reload loses nothing. Check, by the user: write a short song from
   scratch on a computer and on a phone, and change one of the project's
   songs.
4. **Players' songs in the game.** The game keeps a player's own songs in
   the browser, beside the project's, and brings one in from the page,
   from a text or JSON file, or from pasted text. When
   playing together, the group's list starts with Otomo's songs, and
   any player can add one of their own between songs, which the host
   checks and sends to every player (see the design). A song
   from outside is checked strictly, with limits on its size. Because
   Safari may clear a site's storage after seven days without a visit, the
   game asks for its storage to be kept, and a player can save their songs
   to a file. The page edits one of the player's songs, opened from their
   list in the game, and saves to it (see the design). Check, by the user: a song
   written on the page is played alone, and together on two devices where
   only the host has it.
5. **MIDI in and out.** The converter's pure part moves into `js/`, so the
   game can bring in a MIDI file as one of the player's songs, with its
   parts chosen as the command does and the converter's report shown
   (see the design for where). A pure MIDI writer
   saves a song as a Standard MIDI File: notes with velocity, tempo
   changes, volume changes, the mix as the usual controllers, a program
   for each sound, and drums on channel 10. The command
   `tools/midi-to-song.js` keeps working. Check: tests cover the writer,
   and a song written to MIDI and read back gives the same notes, tempo
   and dynamics. The user opens an exported file in another program.
6. **Recording a phrase.** A pure pitch detector for one sound at a time
   (such as YIN; Basic Pitch was adopted in its place, see the design), note starts from changes of pitch and loudness, and the
   beats from taps on playback, as the design describes, turn a recording
   into a part's text, which the page inserts for the person to correct.
   A click at a fixed tempo is the other way to record. Check: tests run
   the detector on generated tones, glides and repeated notes, and the
   beat rules on made-up taps, including a skipped beat and a drifting
   tempo. The user records whistling, humming and an instrument.

## Suggested file layout

This is a suggestion. Change it if a better split appears.

```
js/notation.js          read a song's text into song JSON (pure)
js/notation-write.js    write song JSON as text (pure)
js/arrange.js           moved from tools/: choosing scale positions (pure)
js/convert.js           moved from tools/: MIDI data into a song (pure)
js/midi-write.js        write a Standard MIDI File (pure)
js/note-model.js        the notes of a recording, by Basic Pitch
js/beats.js             beats from taps (pure)
compose/index.html      the composition page
compose/compose.js
songs/*.otomo           each song's text, beside its JSON
test/notation.test.js
test/notation-write.test.js
test/songs-text.test.js
test/midi-write.test.js
test/beats.test.js
```

Everything marked pure must be free of DOM, audio and network access, so it
can be tested with `node --test`. `tools/arrange-songs.js` and
`tools/midi-to-song.js` import the moved modules from `js/`. The Pages
workflow copies `compose/` as well, so the page is published with the game.

## Technical notes

- **Mistakes, not crashes.** The reader collects every mistake it can,
  rather than stopping at the first, and never throws on any text. Text
  from a player, or written by AI, is often nearly right.
- **Ties across bar lines.** A `-` at the start of a bar continues the note
  before it, also across a line break. A held note's velocity is the one
  written where it starts.
- **Positions inside beat cells.** `17.3.2` is the second sixteenth of beat
  3. A tempo or volume change must fall on a sixteenth, so it is never
  inside a triplet. A scale position must fall where a note starts.
- **Drums.** A part's `A` lines and `B` lines are each read in order and
  must cover the same bars. A part may have only one of the two.
- **Round trip.** Text to JSON to text should give the same text for
  anything the writer writes. Comments and spacing are not kept in JSON,
  so they survive only in the text file, which is why the project keeps
  both.
- **The player's songs.** First kept in IndexedDB, then changed to files
  only: the game plays songs from files, held in memory until reload, and
  the page opens and downloads files. Songs in links were dropped too (see
  the design).
- **Sending a song to the other players.** One message on the existing
  data channel, as text, when it is added to the group's list. A song can
  be larger than the lobby's other messages, so any message over 8,000
  characters is split into pieces (`js/chunks.js`), well under the
  64 KiB every browser sends.
- **Microphone.** `getUserMedia` needs HTTPS, as the camera does, so test
  on GitHub Pages. Sound is analysed on the device and never sent.

## Not yet decided

Each has a suggested default. Use the default and report it, unless it turns
out to need more than that. Ask the user before anything larger.

| Topic | Suggested default |
|---|---|
| The text files' name | Decided: `.otomo`, such as `songs/ode-to-joy.otomo` (see the design). |
| Where the page lives | `compose/`, published with the game, and linked from the game's setup screen. |
| Defaults left unwritten | `sound:` is `lead` for a scale part and `soft` for a chord part, as the converter does, `composer:` is optional, and the mix and velocity have the format's defaults. |
| Words in the text | Setting names and sound names are lowercase, as in the JSON. Note names, chord names and drum names are as the design gives them. |
| Lines of music | A line holds whole bars, starting and ending with `\|`. Any number of bars on a line. |
| How the page shows the text | A plain text area with line numbers and mistakes marked by line. No editor library. |
| How songs are listed in the game | The project's songs first, then the player's own, marked as theirs. |
| The MIDI programs for the sounds | `lead` Lead 1 (square), `soft` Pad 2 (warm), `bass` Electric Bass (finger). |
| Tapping the beat | A tap near where the next beat was expected moves it. A tap about two beats after the last one means a beat was skipped. The song's tempo is the median, and a tempo change is written only where the tempo stays changed over several beats, by the converter's thinning rule. |

## After this plan

Repeats, the player's songs online, and recording chords are left for later
(see the design). Record what is decided along the way in section 9 of the
design.
