# Parts named by their instruments: plan

Complete. Steps 4 and 6 were done together: the project's songs had to
change with the text notation, since their text must give their JSON. The
rule for recognising an older text file changed from a part's `sound:`
line to any part's, since an older drums part on the default kit had
none. Section 9 of `docs/design.md` is current where the two differ.

Parts lose their names and are shown by their instruments, as agreed in
"Parts named by their instruments" in section 9 of `docs/design.md`:
Piano, Strings, Flute, Trumpet, Electric bass, Double bass and Drum kit,
numbered from 1 where several parts play the same instrument, with a
melody marked by the song's writer. The decisions made for this plan are
at the end.

## What changes

Part names appear in the song format, the text notation, MIDI import and
export, the composition page and the game. Each place, and what replaces
the name:

| Place | Now | After |
|---|---|---|
| Song JSON | `"name": "Melody"` on each part | no name; `"melody": true` on at most one scale part |
| Text notation | `part: Melody` heading, `sound: flute` | `part: flute`, and `part: flute, melody` for the melody |
| Instruments | `name`, `description`, `program` | also `label`, the display name |
| Game | part buttons, play title, result, lobby, along note | the part's label |
| Composition page | part list, roll title, mixer rows, solo and mute by name | the label; solo and mute kept by index |
| MIDI import | a name typed for each part | a choice of which scale part is the melody |
| `tools/midi-to-song.js` | `--part "Melody=2:scale"` | `--part "2:scale:flute"`, and `--melody 2` |
| MIDI export | track name from the part's name | the label |
| Mistakes and reports | `Part "Melody" …` | the label, as `Piano 2 …`, beside the line number |

A part's label is worked out from the song, never stored: its instrument's
display name, numbered when the instrument repeats, from the instrument it
actually plays, so a part naming an instrument the game does not have shows
the default it plays instead. One pure function, `partLabels(song)`, gives
each part's label and kind (melody, scale, chords or drums), and everything
else uses it. It is tested with `node --test`.

Files that still have names keep working: a name in the JSON is accepted
and ignored, and so is a name in the text (see "Decisions"). The format
stays at version 1.

## Steps

Each step keeps the game, the composition page and the tests working, and
is checked before the next.

1. **Display names.** Add `label` to each instrument's description in
   `tools/sound-candidates.js`, write it into the instrument folders and
   `js/instrument-list.js` with `node tools/prepare-sounds.js --chosen`,
   and read it in `js/instruments.js`.
2. **Labels and the melody.** `partLabels(song)` and its tests. The song
   JSON accepts `melody` (one scale part at most) and no longer needs
   `name`; `js/song.js` and `js/own-songs.js` check it, and the name length
   limit goes.
3. **The game.** Part buttons, the play and result screens, the lobby and
   the along note show labels. The line under the parts gains "The melody,
   on the notes of a scale." for the melody.
4. **Text notation and the composition page.** Reading and writing the new
   part heading and the melody mark (`js/notation.js`,
   `js/notation-write.js`, `js/notation-map.js`, `js/notation-edit.js`),
   and the page's part list, roll title and mixer, with solo and mute kept
   by index. The guide and the page's examples change too.
5. **MIDI.** The import panel chooses the melody instead of names,
   `js/convert.js` and `tools/midi-to-song.js` follow, and export names
   tracks by label.
6. **The project's songs.** Rewrite the four `.otomo` files, marking their
   current Melody parts as the melody, and regenerate their JSON with
   `node tools/song-to-json.js`. Every song must resolve as before apart
   from the names.
7. **Records.** Update `docs/design.md` (the format in section 6, the
   notation, MIDI and composition sections) and mark this plan complete.

## Decisions

1. **The text notation puts the instrument in the part's heading:**
   `part: flute`, with no `sound:` line, and `part: flute, melody` for the
   melody. The heading then says what the part is, as the game shows it.
   `part:` with nothing after it plays the kind's default instrument. An
   older file is recognised by its `sound:` line, and its heading's name is
   ignored. Keeping `sound:`, with a bare `part:` heading and a line
   `melody: yes`, was not chosen.
2. **The MIDI tool** takes `--part "2:scale"` or `--part "2:scale:flute"`,
   and a separate `--melody 2` marks the melody by its source track, rather
   than a fourth field.
3. **Mistakes that name a part** use its label, which can change while the
   song is being written: adding a second piano turns "Piano" into "Piano
   1". The line number stays beside it.
