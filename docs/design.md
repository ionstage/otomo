# Otomo design

Otomo is an open-source cooperative music game. Players perform an existing
song together, each taking one part. Anyone should be able to enjoy it without
musical knowledge, and the goal is to enjoy playing together, not to compete.

This document records the direction agreed in discussion. Everything in it is
agreed, but the numbers and layouts are expected to need minor adjustment once
the first build can be played. Remaining open questions are collected at the
end.

## 1. Overview

- Players perform a song. Each player is responsible for one part.
- Parts nobody has taken are played automatically.
- Each player uses their own device, sees only their own part, and hears their
  own part loudest from their own device. Players are in the same room. Each
  player's notes, as they play them, also sound more quietly from the other
  devices, so the whole band comes from every device.
- It runs in a web browser on desktop and mobile.
- Players are scored on accuracy, but never ranked against each other. The
  group sees a shared score such as the group average.

## 2. Controls

### Note buttons

Eight buttons, numbered 1 to 8, play eight consecutive notes of a major scale,
rising from button 1. Button 8 is an octave above button 1.

- Keyboard: number keys `1` to `8`.
- Touch and mouse: eight on-screen buttons.

The scale is **movable**: the part sets which major scale the buttons play and
which note of it is on button 1. Button 1 does not have to be Do. See
[Scale position](#scale-position).

A part is monophonic, so only one note sounds at a time. Pressing a note
button while another is held replaces the held note: the old note stops
sounding and its held time stops counting at that press. Releasing the
replaced button afterwards does nothing.

### Modifier buttons

Two modifiers can be held together with a note button, separately or both at
once.

| Modifier | Effect | Symbol | Keys |
|---|---|---|---|
| Semitone | Raises the note by a semitone | ♯ | `C`, `9` |
| Octave | Raises the note by an octave | ↑ | `V`, `0` |

The keys are for playing with both hands on the number keys: the left hand's
little to index fingers on 1 to 4, the right hand's index to little fingers on
5 to 8. That leaves the thumbs free for C and V, below the middle of that row.
9 and 0, next to 8 on the number row, do the same as C and V. They are
physical keys, so the keyboard layout does not change them. Ctrl, Alt
and Cmd are not used because browsers combine them with number keys to switch
tabs.

The modifiers do not have to go down before the note. Frequent semitone and
octave changes were hard to play on a touchscreen. A modifier pressed or
released up to 60 ms after a note button still counts for that note, for
scoring as well as sound. The note and its modifiers can therefore be pressed
together in any order. Timing is still measured from the note button. After
those 60 ms, changing a modifier does not affect the sounding note, so a
modifier can be held down early for the next note.

### Scale position

A part's scale position is two things: the pitch of Do, which picks the major
scale, and the note of that scale on button 1. For example, with Do on D4 and
button 1 on the Sol below it, the buttons play A3, B3, C♯4, D4, E4, F♯4, G4
and A4.

A minor song uses the major scale of its relative major with button 1 on La.
A minor is Do on C with button 1 on A, which gives the natural minor scale.
Other scale patterns, such as harmonic minor, are not used for now.

A part can change its scale position at any point in the song. This one
mechanism covers both key changes and moving the playable range up or down.
Each part has its own scale position, since parts sit in different ranges.

The arranger chooses the scale position, and how each note is played. The
tool `tools/arrange-songs.js` applies the rules below to parts without shifts,
and reports the counts for each part. Do is the song's key, or the relative
major for a minor song. Two rules about shifts come first, strictly:

1. Never shift in the middle of a phrase. Shifts go where they feel natural
   for the phrase.
2. Use as few shifts as possible. A shift is used only when a note cannot be
   reached otherwise, with the octave modifier if needed. Saving other costs
   is not a reason to shift.

Within those, the note on button 1 and the way each note is played are chosen
for the lowest total of these costs:

| Cost | Weight |
|---|---|
| Pressing the octave modifier (once for a run of notes it is held through) | 2 |
| Each note with the semitone modifier | 2 |
| Each wide jump: consecutive notes five or more buttons apart, such as between buttons 1 or 2 and 7 or 8 | 1 |
| Each note with the octave modifier | 0.4 |

- A modifier needed by several notes in a row can be held through them, so a
  run of octave notes costs one press. Rests do not break a run.
- The same pitch can often be played two ways, such as button 8 or button 1
  with "↑", and "8♯" or "1♯↑". The cheaper one is used. Inside a run held with
  "↑", "1♯↑" saves a press, and next to button 2 it also allows a slide, where
  button 8 would be a wide jump.
- Sliding only works between neighbouring buttons, and buttons 1 to 4 and 5 to
  8 are played by different hands on the keyboard, so wide jumps are hard,
  especially repeated ones.
- The cost of each note with "↑" stops a part from holding it through almost
  the whole song, which would be a shift in disguise.
- The weights are a starting point, to be adjusted after the songs have been
  played. If the costs tie, Do goes on button 1, otherwise the highest tied
  note.

Shifts are not announced on screen. The player follows the button numbers,
which a shift does not change, and the on-screen buttons show numbers only.
Showing names, such as each button's current pitch, may be offered as a
setting later (see open question 7).

### Difficulty

Each player chooses their own difficulty. Every song is playable at every
level.

| Level | The player controls | The game supplies |
|---|---|---|
| Beginner | Timing and duration. Any note button counts. | The whole pitch |
| Intermediate | Timing, duration and the note button (1 to 8) | Semitone and octave |
| Advanced | Timing, duration, note button and modifiers | Nothing |

The modifier buttons are hidden in beginner and intermediate modes.

Buttons 1 and 8 are the same note of the scale an octave apart, and some
pitches can be played more than one way. What counts as the right note:

- **Intermediate:** the written button, or button 1 for a written 8 and button
  8 for a written 1, since the game supplies the octave.
- **Advanced:** any button and modifiers that play the written pitch. For
  example 1↑ for 8, 8 for 1↑, 1♯↑ for 8♯, or 3♯ for 4 where 3 and 4 are a
  semitone apart. The roll shows the way the arranger chose.

## 3. Sound

- The player hears the pitch they actually pressed, even when it is wrong.
- A note that is not pressed is silent. Autoplay never covers for a player.
- A note sounds for as long as its button is held.
- Each part plays a sampled instrument, which its song names (see "Sounds"
  in section 9). A simple synthesised voice plays any instrument that is not
  ready.
- The player's own part is slightly louder than the autoplay parts.

What "the pitch they pressed" means in each mode:

- **Beginner:** any button sounds the pitch of the written note nearest in
  time, so the player is always in tune.
- **Intermediate:** a press of the right note (see
  [Difficulty](#difficulty)) sounds exactly the written pitch, including its
  semitone and octave, even for button 1 against a written 8 or the reverse.
  Any other button sounds with the written note's octave modifier and no
  semitone. With no note in range, only the written button of the nearest
  note sounds its pitch, so button 8 is always an octave above button 1
  except when matched to a written 1 or 8.
- **Advanced:** exactly the button and modifiers pressed.

## 4. Screen

The look is plain and minimal, in the system font with no font files, with
light and dark versions that follow the device's setting.

Every screen is at least as tall as the browser's visible area. On a phone
the browser shows its address bar again whenever the page no longer fills
the screen, so a short screen, such as the setup screen, would bring back
a bar the player had scrolled away. It comes back only when the player
scrolls up, or by the browser's own touch behaviour, which is left as it is.

### Setup screen

The game opens on one setup screen with three choices and a Start button.
The choices are numbered steps, joined by a line down their left, so that
the part is plainly a part of the chosen song:

1. **Choose a song**, from a dropdown list of the songs, with "Play a song
   from a file…" just under it.
2. **Choose a part of it**: the chosen song's parts as buttons in one
   column, each the full width and compact, in the song's order, so that
   each part keeps its place whatever its label. Each part is shown by its
   instrument (see "Parts named by their instruments" in section 9). Under
   them, a line says what the chosen part is, as the difficulty's line
   does: "The melody, on the notes of a scale.", "A part on the notes of a
   scale.", "Chords, one on each button." or "Drum sounds, one on each
   button."
3. **Choose a difficulty**: Beginner, Intermediate or Advanced, as three
   buttons side by side, always, in the same size of text as the parts
   where they fit, and in smaller text, just small enough, where they
   would not, as on screens narrower than about 440 px: about 13 px on a
   375 px screen. Stacking them one to a row was tried instead and not
   chosen. Under them is the chosen level's one-line description.

Everything is chosen at first, the first song, its first part and
Intermediate, so that a first-time player can start with Start alone.
Intermediate is the baseline: a player who finds it too easy or too
difficult chooses another level themselves. Advanced's description, here
and in the lobby, follows the chosen part's kind: "♯ and ↑" for a scale
part, "9 and 0" for a chord part, and both sounds of a pair for a drums
part. The lobby shows a scale part's wording until a part is chosen.

The lobby for playing on several devices uses the same steps and buttons,
in two stages (see "Multiple devices" in section 9).

Only the button that finishes a step is filled blue: Start here, and
Choose this song and Ready in the lobby, so that the player's next action
stands out. A chosen part or difficulty has a blue outline, blue bold text
and a faint blue tint, not a fill. The other sections' main buttons, such
as Start a group and Song writer's Open, stay filled blue, as they belong
to other sections. Shown in light and dark, a grey tint for the chosen
button was too hard to see, and inverted, a check mark and a radio dot
were not chosen. Song cards, the song as a title with its parts as tracks,
and a sentence ("Play [song] as [part] at [level]") were not chosen as
layouts.

Start begins the song with its count-in (see
[Start of a song](#start-of-a-song)). Under the difficulty's description, a
line gives the keyboard's keys for the chosen difficulty and kind
of part, such as "On a keyboard: 1–8, with C or 9 for ♯ and V or 0 for ↑."
for Advanced in a scale part, and "any of 1–8" for Beginner. It is shown to
everyone, in the lobby too, where it follows the player's own choices.
This replaced a section of its own under Start, "Keys", which followed
only the kind of part and was easy to miss or misread. The lines under the
parts and the difficulties, the keys among them, are muted and a little
smaller than the choices, all at one size.

### Layout

The screen shows the player's own part as a piano roll laid out like sheet
music.

- The part is split into rows of one bar each, so that following the music
  across a row break needs little eye movement. Several bars to a row made
  the eye scan a wider area at each break. If the bar does not fit the
  screen width, the whole roll is drawn smaller, down to three quarters of
  full size. Below that, short notes are squeezed.
- The bar takes the spare width, but grows to at most 1.25 times its
  narrowest width, so that wide screens do not ask for too much eye
  movement. The rows are then centred, and the margins on either side are
  plain background with no frame. This was chosen by comparing caps of 1,
  1.1, 1.25 and 1.5 times and no cap. Wider bars mean larger heads and
  taller rows, so the bar also grows only while the roll still shows two
  and a half rows below the space above the first row. Only the part of
  the roll above the keys counts, since the buttons cover the rest (see
  [Buttons](#buttons)). The next row is
  then fully in view by halfway through the current one. The bar is not
  made narrower than its narrowest to reach that.
- Short screens are those 500 px tall or less, which includes every phone
  in landscape. They keep less space around the rows and have lower
  buttons. The line was first at 420 px, but a 956×440 screen then got the
  larger space and buttons and showed fewer rows than an 852×393 one.
- Bar lines follow the song's own time signature, so a song in 2/4 has a
  bar line every two beats. Rows of a 2/4 song are laid out the same way as
  those of a 4/4 song: each holds a pair of bars, counted from the start of
  the song, so a pair takes the width of one bar of 4/4. A row of a 3/4 song
  holds one bar of 3/4, three quarters as wide as a bar of 4/4.
- Notes are horizontal bars. Their length shows duration. They do not move.
- Each bar is a square head at its left end that curves into a slightly
  thinner tail, drawn as one shape. The head always takes up the same share of
  a sixteenth note, however wide the bars are drawn, so it grows taller with
  the row on wider screens, up to the cap on bar width. A sixteenth note is
  the head and a short tail, a quarter of the head's width, so every note
  shows a tail. When a note carries
  on to the next row, that part is tail only. Both sides of the break are
  square edges, to show the bar continues, and the bar runs right to the end
  of the row with no gap.
- On a correct press, even an early one, the number goes and the whole bar,
  head included, drops to the height of the tail, at the same moment as the
  hit effect appears.
- All bars are the same height in every difficulty. Height does not show pitch.
- Each bar has its button number (1 to 8) at its left end. In advanced mode, the
  modifier symbols "♯" and "↑" appear above the left end when needed, on a
  mark as wide as the head and 20 px tall, with a 6 px gap between them (at
  full scale). The mark has the modifier's colour and its shape: its top corner is rounded on the left for
  "♯", on the right for "↑", and on both sides for both, with square bottom
  corners, with the "♯" half on the left (see
  [Button colours](#button-colours)). Like the number, it goes on a correct
  press and fades on a wrong one. While a modifier is held, every mark for it
  on the roll moves down to close the gap and sit on its head. In a "♯↑"
  mark each half moves with its own modifier. While both modifiers are
  held, only "♯↑" marks move, and marks for only one modifier stay up. This is being tried and may
  change after play.
- Numbers and symbols are drawn large so they read at a glance, in the system
  font (no font file). On a bar, the number is semibold (600) and 24/34 of the
  head's size, and the symbols are bold (700) at 18 px at full scale. Only
  the sizes were raised, not the weights. This was chosen by comparing
  sizes, weights and fonts side by side. Each is centred by its own shape
  in its badge, mark or drum head, from fixed positions in Apple's system
  font, since Safari places text by its middle up to 2 px too low. With
  another system font they may be slightly off centre. The on-screen buttons' numbers and
  symbols are described under [Buttons](#buttons).
- In beginner mode, where any button plays, the bars show no numbers but
  keep their badge, empty. The keys show no numbers either.
- In intermediate and advanced modes each bar has the colour of its button
  (see [Button colours](#button-colours)). In beginner mode, where any button
  plays, all bars share the colour a button fills with while held.
- Faint lines in each row make the rhythm readable at three levels: bar
  lines, beat marks, and sixteenth-note lines between them. Each level is
  lighter than the one above, and the end of the song is marked like a bar
  line. The lines are drawn behind the notes and run the full height of the
  row's display area (see below).
- The current position moves from left to right along the row. At the end of
  the row it wraps to the start of the next. It is shown by two triangles,
  with no line between them: one above the row's display area pointing down,
  and one below it pointing up. They bounce once per beat, like a ball:
  closest to the display area exactly on each beat, and furthest halfway
  between beats. Like a ball, they squash as they land, flatter and wider
  around the moment of the beat. They bounce through the count-in as well.
  Below, "the line" means this current position.
- The triangles are 22 px wide and 16 px tall, bounce 12 px, and have
  slightly rounded corners and a 2 px outline in the roll's background
  colour. They are brown (a light tan in dark mode), a colour no note uses.
  This was chosen by comparing near-black, brown and deep orange, and
  several sizes and styles, side by side.
- The beat the line is in has a subtle highlight, a faint band as tall as the
  row's display area, behind the notes. It moves on at each beat, through
  the count-in as well. It is kept faint so that it does not distract.
- Each row has a display area that reaches 40 px above and below its notes
  (30 px on short screens), with the notes in the middle. The current-beat
  band and the grid lines span it, and the triangles sit just outside it.
  It reaches past the modifier marks, so the triangles never overlap the
  marks of their own row. Rows are not spaced further apart: there is a
  16 px gap between two rows' display areas. The triangles are the same size
  on every screen and may reach past the gap into the neighbouring row,
  where the outline keeps them clear. That is accepted, since they only mark
  the beat being played and so do not distract.
- Above the first row there is 40 px of space (24 px on short screens), so
  that the top triangle has clear space above it. The view keeps this space
  as it scrolls.
- The play screen has no header, so the roll has the most height on short
  screens. Above that space, before the first row, the song title is shown
  on one line and the part's label directly below it, smaller and muted.
  Titles can be long, so each has its own line, cut short with "…" if it
  does not fit. The title starts at the rows' left edge, but is indented to
  clear the back button (see [Quitting a song](#quitting-a-song)). It
  scrolls with the rows and leaves the screen during the count-in, since it
  is only needed at the start.
- Row height is fixed, and does not grow to fill a tall screen. It is the same
  in every mode, even where there are no marks, so that the roll does not
  change with the difficulty. On short screens the rows are smaller, but on
  the shortest phones the roll still shows a little under two and a half
  rows, so the next row comes fully into view later in the current row.
  Removing the gap between rows would fix that, but was not chosen.
- The current row stays near the top of the screen with the upcoming rows
  visible below. The view scrolls continuously at a slow, steady pace of one
  row per row of music, a row behind the line: the current row slides from
  the second slot up to the top slot as it is played, so the row just
  finished stays visible above it until the next row reaches the top. The
  view starts with the title at the top and begins to move at the same
  pace just early enough that the title has left the screen when the line
  reaches the second row, so the title and the rows scroll at one constant
  pace. The line itself still jumps from the end of one row to the start
  of the next.

### Feedback while playing

| What the player does | What the bar does |
|---|---|
| Presses the correct note in time | An effect appears, and the part of the bar behind the line disappears as the line moves |
| Presses a wrong note | The part behind the line stays, faded |
| Presses nothing, or releases early | The unplayed part stays fully visible |

After a passage, the three outcomes look different: gone, faded, or untouched.

When a note is released too early (see
[Score for one note](#score-for-one-note-0-to-100)), the part left visible is the time remaining, rounded to the
note's own grid: the nearest sixteenth note, or the nearest third of a beat for
a triplet note. A press always takes some time, so even a very quick press and
release removes at least one step of that grid from the start of the bar. This
affects only the display. The score uses the exact release time.

### Buttons

The play screen has no separate control area. The roll fills the screen,
and the buttons are laid over it, on desktop as well. Until then the roll
and the buttons shared the screen's height, so a taller roll, showing the
next row sooner, meant lower buttons that were harder to press. This
removes that trade-off.

- The eight note buttons are columns side by side with no gap, each
  reaching from the top of the screen to the bottom, so a press anywhere
  in a column plays its button. They are no wider than a row of 4/4 would
  be on that screen, and centred, so they are the same width in every song.
  On wide screens their outer edges line up with the rows' edges in 4/4
  and 2/4 songs, and reach beyond the narrower rows of a 3/4 song. Presses
  in the margins beside them do nothing.
- Nothing about the buttons is drawn on the roll itself. Lines between the
  columns would fall on the eighth-note positions and be taken for rhythm
  lines, and a full-height tint would look like the current-beat band.
- Each column ends in a key at the bottom, 76 px tall (64 px on short
  screens), drawn like a keyboard's key: square top corners, rounded bottom
  corners, and one line shared with its neighbours. The key lies over a
  light fade of the roll's background, so the roll shows faintly through
  it. It shows the column's number as large as the key allows, up to the
  key's height less 16 px, bold and faint (the text colour at 14%), with no
  badge, so that it is not taken for a note's number.
- In advanced mode the two modifier buttons sit below the keys, side by
  side, each as wide as four keys: semitone below buttons 1 to 4, octave
  below buttons 5 to 8. They are 100 px tall (84 px on short screens),
  more than the 62 px they had when they sat above the note buttons, so
  that they are easy to press, but less than the whole control area they
  replace. They reach the bottom of the screen. Their fill is partly
  see-through at rest. Their symbols, "♯" and "↑" (or "9" and "0" in a
  chord part), have the keys' size, weight and faintness.
- The modifiers have the keys' borders: one line shared between them, the
  keys' coloured edges above them, and their own colour as a thick bottom
  edge. A third button, one key wide, is laid over the centre where they
  meet. It holds both modifiers at once, so "♯↑" needs one finger. It has
  no text or symbol: its left half is pink and its right half blue-grey,
  and lines along its sides show that the central area is one place to
  press. It stops above the bottom edges, which run on under it.
- In beginner and intermediate modes, where the modifiers are hidden, the
  keys reach the bottom of the screen.
- In beginner mode, where any button plays, the keys show no numbers,
  and every key has the same colour. A single button across the whole
  width was tried, but lit up as a strong flash, and lighting only the
  part under the finger made it look like eight buttons anyway, so the
  eight buttons were kept, with sliding between them.
- For touch, each button's whole rectangle is its own, so the small
  notches left by rounded corners belong to the button whose corner they
  are.
- The back button stays in the top left corner, over column 1, and takes
  presses there.
- The cursor stays the usual arrow over the buttons, since they cover the
  whole roll.

The buttons light up when pressed, including when the press comes from the
keyboard. A held key fills with its colour, as a drums part's 9 and 0 do,
so that the keys light up like buttons although the whole column plays.
A tint in a pale version of that colour (30%) rises from the key's top
edge, fading out over about a
third of the screen's height, so that it stays near the fingers and does
not cover the current row. Both go quickly on release. Its number turns a
little stronger (30%). A held modifier fills with a deeper version of its
colour, and its symbol turns a little stronger in the same way.

A finger or mouse held on a note button can slide onto another without lifting:
- Entering another note button presses it, exactly as a new press would. The
  held note ends there and the modifiers are read at that moment. Scoring
  treats it as any other press, so a button crossed on the way is pressed too
  and can score a note as wrong.
- The next button takes over as soon as the finger crosses the boundary.
- Leaving the note buttons, for example onto the modifiers or the margins
  beside the columns, keeps the note held until the finger lifts. Coming back onto the same button does nothing.
- A finger whose note was replaced by another finger's press takes over again
  when it slides onto a different button.
- A finger on the modifiers also slides: between semitone, the "♯↑" zone and
  octave, changing the held modifiers as it crosses. Leaving the modifiers
  keeps what it held until the finger lifts.

Turning the screen releases every held button at that moment, as Quit
does, even under a finger still on the screen, since the buttons all move.
A note held through it scores as released there. A finger's lift and
cancel are heard wherever they land: on iPhone Safari a finger held still
through a rotation is cancelled on whatever lies under its old position on
the turned screen, and a button listening only to itself stayed lit.

### Button colours

Each note button has its own colour, a rainbow by button position, so a bar
and the button that plays it can be matched at a glance:

| Button | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|---|
| Colour | Red | Orange | Yellow | Green | Teal | Blue | Purple | Magenta |

- The colour belongs to the button number, not to a pitch, so it stays the same
  when the scale position moves. Button 8 has its own colour rather than
  repeating button 1's. A drums part is the exception: its buttons are
  sounds in two groups, and have colours of their own (see "Percussion
  parts" in section 9).
- Modifiers do not change a note's colour. The "♯" and "↑" marks show them.
- The modifiers have colours of their own, paler and greyer than any note
  colour so that they cannot be taken for a note button: light pink for
  semitone and light blue-grey for octave (muted dark versions in dark
  mode). The modifier buttons are filled with their colour, partly
  see-through, at rest, and with a deeper version while held, which is
  also their bottom edge. The "♯↑" button is pink on its left half
  and blue-grey on its right, and each half deepens while its modifier is
  held.
- Each modifier also has a shape, so it can be told apart without colour.
  Only top corners are rounded: the modifier row as a whole is rounded at
  its outer top corners (the semitone button's top left and the octave
  button's top right), and the "♯↑" button over the centre at both of its
  top corners, with a much larger radius than the keys (60 px, 50 px on
  short screens). The cutouts at the "♯↑" button's corners show the
  buttons underneath. Bottom corners are
  square. The marks on the roll match: top corner rounded on the left,
  the right, or both, so the rounded side points to the button that plays
  it.
- A bar's number sits on a small square badge in the centre of the bar's head,
  white with a dark number (dark with a light number in dark mode), so every
  number has the same colour and reads clearly on any bar. The badge and its
  number grow and shrink with the head, so their proportions to it never
  change. A row is always wide enough for a sixteenth note to hold a head of
  full size and its tail, whatever the part's shortest note is. On a wrong
  press, the badge fades with the bar.
- At rest, a key shows its colour as a thick bottom edge. While held, it
  fills with its colour, and a pale version of it rises above the key as a
  tint (see [Buttons](#buttons)).
- A correct hit's effect is drawn in the bar's colour and spreads from the
  centre of the bar's head, showing which note was hit. The triangles that
  show the current position are brown, which no note uses, so that they do
  not clash with any bar.
- In beginner mode every key shares one colour: the thick bottom edge at
  rest and the fill while held. Every bar has that same colour, and so does
  a correct hit's effect. It is a salmon pink of its own (`#ec6f86`, and
  `#ff8fa3` in dark mode), chosen over coral and a coral pink by comparing
  them in play. It was the general accent blue, which was close to button
  6's and also used by the setup screen's buttons. It leans towards pink
  rather than red, so that it does not read as wrong.
- Colour always accompanies the number and never replaces it.

### Start of a song

A count-in of three bars comes before the song, to show when it begins and
set its timing. It is not part of the song data.

- Before a 3/4 song the count-in is three bars of 3/4. The first bar is
  silent, the second counts on beats 1 and 3, and the third counts every
  beat, so the last four counts are on consecutive beats.
- Before any other song, 2/4 included, the count-in is three bars of 4/4. The
  first bar is silent, the second counts twice at half-note intervals, and
  the third counts four times at quarter-note intervals.
- The counts are heard as clicks only, all with the same sound and no accent
  on the first beat: drumsticks clicked together, as a band counts in (see
  "Count-in" in section 9). No count is shown, but the line's triangles bounce and
  the current beat is highlighted, as during the song.
- On the roll the count-in is empty bars before bar 1, in the same rows as
  the song, with bar lines in the song's own time signature and beat marks:
  three bars before a 3/4 or 4/4 song, six before a 2/4 song. The
  current position moves through them in time, and the view scrolls as
  it does during the song.
- The count-in ends at beat 0 of the song data, so a song whose data starts
  with empty beats before a pickup keeps them after the count-in.

Short explanations of the buttons are shown on the play screen before the
song, for first-time players. Once players know the controls they are not
needed, so they are never prominent for long:

- A short pause comes before the count-in's silent first bar, so there is
  time to take them in. It starts as the animation below ends, and has
  the same length in every mode, so the count-in comes sooner where the
  animation is shorter. The roll stays at the start during the animation
  and the pause.
- They are fully shown from the moment the play screen appears, through
  the pause, until the roll begins to scroll during the count-in (see
  [Layout](#layout)), and then fade out. The fade takes the same time
  whatever the tempo. It ends one beat before the song starts at the
  latest, cut short if needed, so the eye is free for the first note.
- They are shown before every song, including Play again, with no
  first-run tracking. Keep playing resumes with no count-in, and they do
  not come back.

What they show:

- As the play screen appears, the keys and modifier buttons rise in from
  the bottom edge, fading in as they come. Keys 1 to 8 rise in turn, 50 ms
  apart. In beginner mode, where any key plays and they share one colour,
  they stay hidden for 0.15 s and then rise together, as one. Where the
  modifier row is shown (advanced mode, and a drums part's 9 and 0), the
  keys first rise into the place they have without it, at the bottom of
  the screen. Then the row slides up from the bottom edge, and the keys
  move up with it, as if making room for it. The animation takes 0.5 s in
  beginner mode, 0.7 s in intermediate mode and 1.15 s where the modifier
  row is shown. Players whose device asks for reduced motion get a plain
  fade in, over 0.3 s.
- Keys 1 to 8 and the modifier buttons are opaque at first, hiding the
  roll behind them, with their numbers and symbols in the text colour.
  They fade to how they usually look: the keys over a light fade of the
  roll, the modifiers partly see-through, and the numbers and symbols
  faint (14%). The keys still show no numbers in beginner mode.
- The pause after the animation is 0.55 s, so that in advanced mode the
  count-in starts 1.7 s after the play screen appears, as it did with an
  earlier pause of fixed length from the screen appearing. The fade is
  0.5 s.
- In a group, players can be in different modes, and the host's message
  that the song starts takes a moment to arrive. So the host starts the
  count-in the longest animation and the pause after the time it allows
  for the message, and every player's animation ends at least the pause
  before the count-in.

This was chosen by comparing explanations in the game. The keys lighting
up in turn from 1 to 8, the first note's key glowing, "low" and "high"
above keys 1 and 8 with a line on what to press, and captions on what each
modifier does were not chosen. The keys and modifiers rising in was chosen
over a rising staircase that settles into line, each growing in with a
slight overshoot, and a soft edge sweeping from left to right, and over
revealing only their numbers and symbols.

### Quitting a song

A back icon button, named "Quit" for screen readers, is in the top-left
corner of the roll. It does not scroll. It is faint and semi-transparent,
growing clearer on hover or focus, so that it does not draw attention from
the music, but its touch area is a full 44 px. The top-left is a familiar
place for a back button, and the player's eye moves from the lower left
towards the upper right as the roll scrolls up, so it is the corner least
likely to cover what they are reading: the top row there has already been
played. Pressing it pauses the song
(the music, the count-in and the roll all stop where they are) and asks
"Quit this song?" with two choices:

- **Keep playing** (the default, also chosen by Escape) carries on from
  exactly where the song paused, with no count-in.
- **Quit** ends the song with no score and returns to the setup screen.

"Keep playing" is a plain button and "Quit" is filled red, to mark it as the
choice that throws the run away. Inside the dialog, red is not mistaken for
a note button's colour.

A note held when Quit is pressed is released at that moment, and its
duration stops counting there. There is no separate pause button.

Leaving the page while playing alone, as by switching to another tab or
app, pauses the song the same way, so the player comes back to the
question. Otherwise the song would play on unseen, and in bursts where the
browser slows a hidden page. Keep playing is also the tap iOS needs before
the audio runs again.

With several devices the song carries on for the others, but the player who
leaves the page drops out of the sound: their device fades out, and plays
nothing, not even the others' notes, until they come back. They find Quit's
question for several devices, and Keep playing rejoins the song where the
group has reached, with their buttons back once it has. Their notes missed
meanwhile count as missed. The others hear their part fall silent. This
holds for the host too: the group's clock, which the guests follow, runs on
while the host's audio is stopped.

Every page suspends its audio while hidden, and the next tap that plays
resumes it: Start, a tap in the lobby, Keep playing, or Play. iOS otherwise loses the sound of audio left running
in a hidden page. Back on the page it reports running, and its notes are
scheduled, but nothing is heard. The composition tool first stops its
playback, and a recording, keeping what was recorded. The listening page
first stops its playback.

The browser's own back button, or back gesture, does the same as the back
icon while a song plays, also with several devices. While the question is
showing, it keeps playing, as Escape does. See
[The browser's back button](#the-browsers-back-button) for the other
screens.

### The browser's back button

The browser's back button, or back gesture, does what each screen's own way
back does, so that back leads step by step to the setup screen and then
out of the game:

- **The play screen:** Quit, as in [Quitting a song](#quitting-a-song).
- **The play screen once the song is over:** Change song, or Continue with
  several devices.
- **The host's lobby**, also while waiting for the first player: End the
  group.
- **The guest's screen before joining**, with the camera and the box for
  the host's link: Back, to the setup screen.
- **A guest's screen:** Leave, or Back once the connection is lost. A guest
  who opened the host's link has the setup screen behind it too.

While a question is showing, back is its safe choice: Keep playing, Keep
the group or Stay. Panels that open in place, such as Invite a player and
its camera, are closed with their own buttons, not back.

Browsers do not let a page catch a second back unless the player taps the
page in between, so that a page cannot trap its visitor. So back twice in
a row, or back on a guest's screen before touching it, can leave the game.
Whenever leaving would lose something, a song being played or a group with
others in it, the browser asks first with its own warning, as when closing
or reloading the tab. Some browsers, such as Safari on iPhone, do not show
it.

The sound fades out over about 25 ms as the song pauses, and fades back in
on Keep playing, so stopping and starting the sound does not pop. The song
runs on for that short fade before it stops.

### End of a song

The song ends on the play screen, which lingers a moment and then shows
the score at the end of the roll. There is no separate result screen.

- As the last bar ends, the song is scored, and the line's triangles and
  the current-beat band go. Quit goes too: the song can no longer be
  quit.
- A second later, the keys sink out of the bottom edge, as they rose
  in at the start: in turn from 1 to 8, or together in beginner mode,
  with the modifier row going from the start. With reduced motion they
  fade out. Until they start to sink they still sound, but are not
  scored. As they start, touch and the keyboard stop playing, and a held
  key is released, so that no key lights up as it goes.
- Meanwhile the roll scrolls on, a little more than a row, until the last
  row has just gone off the top. It starts at the speed it had as the
  song ended, a row per bar group at the last tempo, so there is no
  jolt, and changes smoothly over 0.8 seconds to a row every 2 seconds,
  as a bar of 4/4 at 120 BPM, whatever the song's tempo and time
  signature. It keeps that pace, then slows smoothly to a stop over the
  last 0.8 seconds. So the scroll takes about the same time after every
  song, about 2.5 to 3 seconds: after a fast song it slows like a
  ritardando, and after a slow one it speeds up. A scroll too short for
  the whole change, after a very fast song, changes over less time.
- The score area sits after the last row and comes to rest at the top of
  the view, where the song's title sat before the first row, so the song
  starts and ends the same way. It shows once the roll is at rest: the
  song and part, and the player's song score out of 100 (see
  [Song and group scores](#song-and-group-scores)). The score counts up
  from 0 over 0.8 seconds, fast at first and slowing as it lands, with a
  small bounce. A tap or key press shows it at once, and the buttons work
  throughout. With reduced motion it shows at once. On a screen too short
  for it, the score area scrolls.
- The song's sound is never cut. Notes still held fade over their
  instrument's release, and drums and the reverb die away on their own.
  If the next song starts while something still sounds, such as a
  cymbal, it fades out quickly first, within half a second.
- With several devices, the score is sent as the last bar ends. Every
  device shares the song's clock, so they all scroll and stop together.

The score area has two buttons:

- **Play again** starts the same song, part and difficulty again, with the
  count-in.
- **Change song** returns to the setup screen.

This was arrived at by trying others. A result screen that came at once
felt abrupt. A short animation with "Finished!" over the roll was not
wanted. A still pause of 2 seconds before the result screen, with the
line at rest, looked as if the game had frozen.

## 5. Scoring

Scoring rewards matching the written notes in pitch, timing and duration. The
numbers below will need tuning by playing.

### Matching presses to notes

- A press is matched to the nearest unjudged note whose start is within
  200 ms of the press and which the press plays correctly. With no such note,
  it is matched to the nearest unjudged note in range, and is wrong. So a
  note left unplayed does not take a press meant for the note next to it,
  even when the press is nearer to it.
- The first press matched to a note judges it. A wrong button cannot be
  corrected for that note. Its modifiers can be, within 60 ms of the press
  (see [Modifier buttons](#modifier-buttons)). The press is then matched
  again as if the new modifiers had been held at the press, so it can move
  to a neighbouring note that they play correctly.
- A press with no note in range sounds but does not affect the score.

### Score for one note (0 to 100)

A note scores 0 if it was missed or the wrong note was pressed. "Wrong" depends
on difficulty: any button is right in beginner, the button must be the same
note of the scale (1 and 8 count as the same) in intermediate, and the button
and modifiers must play the written pitch in advanced (see
[Difficulty](#difficulty)).

Otherwise the score is the average of two parts:

- **Timing (0 to 100):** 100 if the press is within 50 ms of the note's start,
  falling in a straight line to 0 at 200 ms.
- **Duration (0 to 100):** the time the button was held as a percentage of the
  note's length, capped at 100. Holding too long is not penalised. A release
  shortly before the end counts as holding to the end, because the player
  needs a moment to release before pressing again, releasing slightly early can
  sound natural depending on the song, and some sounds ring on after the
  button is released. A beat is a quarter note.
  - Notes shorter than a beat: any press scores 100. There is no duration
    check.
  - Notes of a beat or longer: the release counts as holding to the end unless
    the time remaining is more than half the note's length or more than one
    beat. A quarter note therefore needs to be held for half its length.

### Song and group scores

- A player's song score is the average of their note scores.
- The group score is the average of the players' song scores. Individual scores
  are shown only on the player's own device.

## 6. Song data format

Songs are JSON files in our own format. JSON needs no
parser of our own and no build step. It is verbose to write by hand, which the
later composition tool and MIDI converter will address.

```json
{
  "format": 1,
  "title": "Ode to Joy",
  "tempo": 120,
  "beatsPerBar": 4,
  "parts": [
    {
      "buttons": "scale",
      "melody": true,
      "sound": "flute",
      "events": [
        { "at": 0, "do": "D4" },
        { "at": 0, "length": 1, "button": 3 },
        { "at": 1, "length": 1, "button": 3 },
        { "at": 2, "length": 1, "button": 4 },
        { "at": 3, "length": 1, "button": 5, "octave": true },
        { "at": 4, "length": 0.5, "button": 4, "sharp": true }
      ]
    }
  ]
}
```

- `at` and `length` are in beats from the start of the song. A beat is always
  a quarter note.
- The shortest note is a sixteenth note (a `length` of 0.25). Faster phrases
  would be hard to play, and shorter bars leave no room for the button number.
- Each note starts and ends on the sixteenth-note grid (multiples of 0.25), or
  starts and ends on the triplet grid (multiples of ⅓). A note cannot start on
  one grid and end on the other. Whole beats are on both grids. A triplet
  therefore spans at least one beat, so eighth-note triplets are the shortest.
- JSON cannot hold ⅓ exactly, so a position within 0.001 of a grid position
  (written to at least three decimals, such as `0.333` or `1.6667`) is read as
  that grid position. Composition and conversion tools are expected to write
  positions this precisely.
- A `do` event sets the pitch of Do from that point on. The note name (such
  as `"D4"` or `"Bb3"`) also tells the game how to spell pitch names, for
  when they are shown (see open question 7).
- A `do` event may also have `button1`, the note on button 1, such as
  `{ "at": 0, "do": "D4", "button1": "A3" }`. It must be a note of Do's major
  scale, and then only Do's note matters, not its octave. Without it, Do is on
  button 1.
- A note event has a `button` (1 to 8) and optional `sharp` and `octave` flags.
- Notes in a part must not overlap. Each part is monophonic.
- `buttons` says what the eight buttons mean: `"scale"`, `"chords"` or
  `"drums"` (see "Chord parts" and "Percussion parts" in section 9).
- A part has no name: players see it by its instrument (see "Parts named
  by their instruments" in section 9). A `name` in an older file is
  accepted and ignored. `"melody": true` marks the part that plays the
  song's tune, at most one part and a scale part.
- The format has no `composer` for now. It may come back once metadata
  is considered (see "Metadata" in section 10). Until then, a `composer`
  in an older file is accepted and ignored.
- A chord event has `at`, `length` and `notes`, a list of note names such as
  `["D3", "F#3", "A3"]` in any order, at most eight and no pitch twice,
  and no button or modifiers. Eight is as many as a chord sends to other
  devices. A chord part has no `do` events. Its notes must not overlap.
- A drum event has `at` and `button` (0 to 9) and no `length`. A drums part
  has no `do` events.
- `sound` names the part's instrument, such as `piano` or `acoustic-bass`,
  or for a drums part its drum kit, such as `pop-drums` (see "Sounds" in
  section 9). It is optional: a scale part plays `piano`, a chord part
  `strings` and a drums part `pop-drums`.
- `tempo` is the tempo at the start, in beats per minute. `tempoChanges`,
  which is optional, changes it in steps, such as
  `"tempoChanges": [{ "at": 64, "tempo": 96 }]`. Each change is at a
  position on the sixteenth-note or triplet grid after beat 0, in order,
  one at a time (see "MIDI conversion" in section 9).
- `beatsPerBar` is 2, 3 or 4, for 2/4, 3/4 or 4/4. The time signature is
  fixed for the whole song.
- A note, chord or drum event may have a `velocity`, from 0 to 1, for how
  hard it is played. Without one it is 0.8, which sounds as every note did
  before velocity was added, so 1 is a little louder.
- A part's volume changes in steps with events such as
  `{ "at": 32, "volume": 0.6 }`, from 0 to 1, each at a position on the
  sixteenth-note or triplet grid, one at a time. A part starts at 1. A change during a held note
  does not change it.
- A part may have a `mix`, such as
  `"mix": { "volume": 0.8, "pan": -0.4, "reverb": 0.3 }`, each setting
  optional: its volume from 0 to 1 (1 without one), its stereo position
  from -1 (left) to 1 (right) (0, the centre, without one), and how much
  of it goes to the reverb, from 0 to 1 (0 without one). The reverb is
  one short room, about 1.5 seconds, shared by every part and the same in
  every song. A limiter on the output keeps loud settings from clipping.
  The player's own part is always in the centre, but has its reverb.
- A note's loudness is the square of its velocity times the squares of
  its part's volume at its start and its mix volume, MIDI's usual curve.

## 7. Technical approach

- Plain JavaScript using ES modules, with no framework and no build step.
- The game is a set of static files. Playing alone, with every other part on
  autoplay, runs entirely on one device. Several devices connect directly to
  each other (see section 9), so no server is needed then either.
- Because ES modules and `fetch` do not work from `file://`, the files must be
  served over HTTP, by any static file server or a static host.
- The game is published with GitHub Pages at https://www.ionstage.org/otomo/.
  A workflow deploys each push to `main`, copying only the files the game
  needs to run (`index.html`, the icons `icon.svg` and
  `apple-touch-icon.png`, the link preview `share.png`, `css/`, `js/`, `songs/`, the composition page
  in `compose/` and the instruments in `sounds/`). Documentation and
  tests are left out. The listening page for sound candidates
  (`trial/sounds/`) is kept in the repository but not published. The
  connection trial page for multiple devices, once in `trial/`, has been
  removed; it is in the git history before its removal, for example at
  commit 8b3323a.
- The game is also on itch.io, as a ZIP of the same files uploaded by hand.
  itch.io does not open a folder's `index.html` for a link to the folder,
  so links between the pages name the file, such as
  `compose/index.html?new`.
- Versions follow semantic versioning, measured against what players and
  song writers rely on: song files and their text notation, playing
  together, and the game itself. A major version means a song file or
  text that used to work no longer does; a new `format` that the game
  reads alongside the old one is not. A minor version brings something
  new, such as an item under "Next" in section 10, new instruments or
  songs, or a format addition that older files do not need. A patch is
  fixes, wording and small adjustments. A change to the connection data
  between devices also raises `VERSION` in `js/signal.js`, apart from
  the release number.
- Each change is made on a branch named for it and merged into `main`
  through a pull request with a merge commit, which keeps the branch's
  own commits. Every merge deploys, so `main` is always the published
  game. A release is a milestone, usually after an item under "Next" or
  a group of fixes, with no fixed schedule. It is an annotated tag such
  as `v1.0.0` on `main`, with a GitHub Release saying for players what
  is new. Section 9 keeps the detailed record, so there is no changelog
  file.
- The Web Audio clock is the single time reference. Autoplay
  notes are scheduled slightly ahead on that clock, and key and touch events
  are converted to the same clock for judging.
- Every button, on every page, can be tapped quickly again and again (such
  as "Semitone down" on the composition page) without the page zooming or
  its label being selected: buttons turn off double-tap zoom and text
  selection. Pinch zoom still works everywhere, and the viewport does not
  limit zooming.
- On an iPhone or iPad with a 120 Hz screen, the roll stutters briefly when
  a finger taps the screen. It is clearest for the first finger, and
  slighter for a finger added while another is held. A finger sliding onto
  another button, or a key, does not do it. It is a known limitation of iOS
  Safari, left as it is. It is very slight, seen only when looked for, and
  in play it feels almost like a hit-stop on the tap. Safari draws pages at
  60 frames a second by default, and as a touch begins iOS changes the
  screen's rate, so one frame of everything on screen reaches it late: a gap
  of about 34 ms followed at once by one of about 3 ms. Turning off Safari's
  "Prefer Page Rendering Updates near 60fps" feature flag removes it, but
  players cannot be expected to change it. Measured on the devices in
  December 2026 with a temporary on-screen diagnostic. The stutter stayed
  with the play screen's touchstart cancelling removed, with the buttons
  doing nothing and no sound, and with the roll drawn at the frame's time
  stamp, so neither the audio nor the game's input or display code causes
  it. Neither moving the roll by a steady step each frame nor a CSS
  animation helped: a CSS animation stutters at the same moment, so moving
  the roll to CSS animations would not help either. A CSS animation stutters
  even on the setup screen, with no script drawing anything.
- Scoring and pitch calculation are kept as pure functions, separate from
  audio and display, so they can be unit tested with Node's built-in test
  runner without adding dependencies.
- Third-party code needs agreement first, partly because its licence could
  affect the project's licence. Four libraries are agreed. For multiple
  devices, jsQR (Apache-2.0) reads QR codes from the camera, and Nayuki's
  QR Code generator (MIT) draws them. For recording a phrase on the
  composition page, Spotify's Basic Pitch (Apache-2.0) finds the notes,
  running on TensorFlow.js (Apache-2.0). They are loaded only when a phrase
  is recorded, so the game itself never downloads them. Each is kept in
  the repository as plain files in `js/vendor/` with its licence beside
  it, with no package manager and no build step.

## 8. First build

One device, one player, one song. Its purpose is to find out whether the
control scheme feels good and whether browser audio timing is tight enough,
especially on mobile.

Included:

- The piano-roll screen described above.
- Keyboard and touch input, with both modifiers.
- All three difficulty levels.
- Scoring and an end-of-song score.
- Autoplay for the other parts.
- "Ode to Joy" in a three-part arrangement written for this project: melody,
  harmony and bass. The song has no accidentals, so the semitone button is
  exercised by the other songs: "Rondo alla Turca" and "Minuet in G".

Not included:

- More than one device.
- Percussion and chord parts.
- Any song editing.

## 9. Built since the first build

Features added after the first build, in the order they were built, each
with what was agreed for it and the plan it was built from. Where a plan
and this section differ, this section is current. What is still to come
is in section 10.

### Multiple devices

Done, and checked on an iPad, an iPhone and a Mac. Further players connect
to the first player's device, the host. The network carries clock sync,
the start signal, the players' notes and scores. How it was built is
recorded in `docs/multi-device-plan.md`. Agreed:
- The devices connect directly over WebRTC data channels on the local
  network, with no server of any kind. Each guest connects to the host
  only, so the host is the hub.
- The connection details are passed by QR code. The host shows a code
  holding a link to the game, such as `…/otomo/#join=<data>`, and the guest
  scans it with the phone's own camera app, which also opens the game. The
  guest's screen then shows a reply code, which the host scans in the
  game. The host shows a fresh code for each guest.
- Only the fields that differ between connections are sent (the ICE user
  fragment and password, the DTLS fingerprint and the candidates), and the
  rest of the session description is rebuilt on the other side, so the
  codes stay small and easy to scan.
- The same data can also be shown as a link to copy, for testing with two
  windows on one computer and for sharing through AirDrop or a messaging
  app.
- All devices must be on a network that lets them reach each other. Guest
  and public Wi-Fi often does not, and a phone's hotspot is the usual way
  round that. The page itself is loaded from the web the first time. The
  "Play together" section says "on the same network, such as one Wi-Fi
  or a phone's hotspot", rather than naming Wi-Fi alone.
- Every device plays the parts nobody has taken. Their volume is lowered
  as devices join, for example divided by the square root of the number
  of devices, so that each player's own part stays slightly louder than
  autoplay. Identical sound from several speakers shows timing differences
  as phasing, but in the trial two devices playing the same parts did not
  phase, so every device plays them. If a larger group does not sound
  right, each untaken part is played by one device only.
- Players join only between songs. The host's code is not shown during a
  song.
- Hosting and joining are in a "Play together" section of the setup
  screen, with two buttons, Start a group and Join a group, whose wording
  matches End the group and Leave the group. Its hint says "One player
  starts a group, and the others scan its code with their camera app."
  The player who starts the group is still called the host. Playing
  alone is unchanged.
- Start a group shows the first code at once, with Scan their code to
  read the reply, since inviting is the only thing to do. Until someone
  has joined, the section lists only the host, with "Waiting for players
  to join…", and offers no song: playing alone is the setup screen's
  job, and with only the host ready a song would start at their first
  tap. The lobby opens once the first guest has joined, not while they
  are connecting. Invite a player then shows a fresh code for each new
  player. When the last guest leaves, the lobby goes back to waiting:
  a song chosen is dropped and the turn returns to the host, while a
  song already playing plays on to its end.
- While the code is shown, End the group stays under it, and Invite a
  player is hidden, so that going back takes one tap, as Leave does on
  the guest's screen. The code's Cancel, which closes it back to the
  lobby, is shown only once someone has joined: while the host waits,
  inviting is the only thing to do. Before, the code replaced both
  buttons, and the host needed Cancel and then End the group.
- Join a group opens the guest's screen, which starts the camera at once
  to scan the host's code in the game, the tap being the gesture that
  allows it, with a box to paste the host's link under it and Back.
  Where the camera cannot be used, because permission is denied or the
  page is not on HTTPS or localhost, only the box is shown. After a scan
  or a paste, the screen shows its reply code, then that it has joined,
  with Leave, as when the host's link is opened from the camera app,
  which skips the first step. A link opened in a page already showing
  the game, which changes only the address's fragment and does not
  reload it, is followed too. A guest whose group has ended starts
  afresh, a player in a group is told to leave it first, and a link
  opened during a song is ignored.
- End the group and Leave ask first once there is someone to lose: for
  the host, a player who has joined ("End the group? Everyone leaves.",
  with Keep the group and a red End the group), and for a guest, the
  connection to the host ("Leave the group?", with Stay and a red
  Leave). Without, they act at once. The safe choice has focus, and
  Escape chooses it.
- Players are numbered in the order they joined: the host is Player 1,
  and the next to join Player 2. A number is not given out again within a
  group, so the numbers keep showing the order of joining. Players do not
  type names.
- Players take turns choosing the song: the host chooses the first, and
  after each song the turn passes to the next player in the order they
  joined. Anyone who has left is skipped, and anyone who joins goes to the
  end of the order.
- Every player chooses their own part and difficulty for every song. Each
  part can be held by one player only: choosing a part claims it, even
  before Ready, until that player switches to another or taps it again
  to let it go, which only the lobby allows and only before Ready. If
  two players tap the same part at once, the host's order decides. In the lobby, a
  part another player holds is greyed out, with their name at the right
  end of its button. The player's own part shows no name, as its blue
  outline marks it. A part that anyone has taken is not autoplayed on
  any device.
- With more players than parts, the players who claimed the parts own
  them, and the others play along. Nobody sits a song out. Agreed:
  - A player without a part once every part is held is an extra player.
    While any part is free, a player without one claims it instead.
  - Once every owner has pressed Ready, each extra player is given a
    part at random, among the parts with the fewest players playing
    along, so that they spread out. Until then they see "You play along
    with a part once everyone who has one is ready.", and can choose a
    difficulty. Their Ready is off until they have a part, so that they
    see it, and Advanced's description for it, before confirming, and
    the song waits for them as for anyone.
  - An extra player is shown their part with the blue outline, and the
    line under the parts says "You play along with Player 3." Every
    device shows each part with its owner only, so the owner is never
    in doubt, and the players list shows an extra player as playing
    along.
  - An extra player's notes are not sent to anyone, so the part keeps
    one player that counts: the one the other devices hear, and whose
    notes keep the part from being autoplayed. Their own device plays
    their notes at the player's own level, and does not play the part
    they were given, neither its owner's notes nor autoplay, so that
    their own playing is easy to hear. It plays everything else as any
    device does.
  - An extra player never becomes a part's owner, even if the owner
    leaves. If an owner leaves before the start, the extra players not
    yet ready lose their parts and can claim the free one, first come,
    first served, and are given parts again once every owner is ready.
    Those already ready keep theirs. A part nobody takes is autoplayed,
    except on the devices of the extra players given it.
  - The score area says "You played along with Flute" with the extra
    player's score, which is left out of the group score and not waited
    for.
  - An extra player's device counts towards lowering the autoplay level,
    since it plays the shared sounds aloud in the room like any other.
- Each player's notes are sent, as they are played, to every other device,
  which plays them at once at the lowered autoplay level, so a player's
  own device plays them loudest. Wrong notes and timing are heard
  everywhere, as in a band. The host passes each guest's notes on to the
  other guests. A note arrives a few milliseconds after it is played. A
  chord is sent as all its pitches, and changes with modifiers pressed
  just after it, as a note does. A drum hit is sent as its sound, and
  rings out on the other devices as it does on the player's own, where a
  player's closed hi-hat cuts off only that player's open hi-hat. Each
  device checks a note before playing it or passing it on.
- The lobby has two stages, with the setup screen's steps and buttons
  (see [Setup screen](#setup-screen)). In the first, the chooser has the
  song dropdown and "Play a song from a file…", then Choose this song,
  filled blue. Changing the dropdown chooses nothing: Choose this song
  does, and the song cannot be changed for the rest of the turn. The
  others see "Player 2 is choosing the song…". In the second, every
  player sees the song as a done step, with who chose it, then the
  parts, the difficulty and Ready, filled blue. A chooser who leaves
  before choosing passes the turn to the next player.
- No part is chosen when the second stage opens. The difficulty starts at
  the player's last choice in this group, or Intermediate before their
  first song. Ready can be pressed once a part is chosen. It marks the
  player ready, and cannot be undone: it fixes their part and difficulty
  until the song, and shows "Ready ✓", no longer pressable, as other
  multiplayer games do once a player has confirmed. Choose this song and
  Ready are taps, which iOS needs before it starts the audio, so they
  start the device's audio.
- Every device lists the players with each one's state only: choosing
  the song, waiting, choosing, ready, playing along or loading sounds,
  since the parts show who holds them. During a song, the list shows
  each player's part instead, such as "Flute, playing along" for an
  extra player.
- The song starts as soon as every player is ready, with
  no warning beyond the count-in. There is no time limit: the players are
  in one room, so they can ask anyone who has not chosen yet. A player
  whose device disconnects, for example because it went to sleep, is no
  longer waited for. A device that has only just started its audio needs
  about a second of pings to set its clock, so the last player's tap can
  start the song up to a second later than an earlier one would.
- After a song with several devices, the score area has one button,
  Continue, back to the lobby, where the turn has passed on. Leaving the
  group is in the lobby. Play again and Change song stay for one device.
- Nothing pauses with several devices (but see leaving the page under
  [Quitting a song](#quitting-a-song)). A guest's Quit asks to confirm with
  the music still playing ("Leave this song? The others play on."), and
  takes only that player out of the song, back to the lobby. The host's
  Quit asks the same way ("End this song for everyone?") and ends the song
  for everyone.
- A device that loses its connection plays on to the end on its own clock.
  It then sees only its own score and is left out of the group score, and
  the player rejoins by scanning the host's code again. If the host's
  connection is lost, every guest is in that position.
- The score area shows the player's own score and, below it, the group
  score with the number of players, once every score has arrived. Until
  then it says "Waiting for the other players' scores…". The group score
  is the average of the players who played the song to the end: a player
  who quit it, played along or lost their connection is not counted. A lost
  connection can take half a minute to be reported, so a player the host
  has not heard from for 5 seconds is left out, and a guest that has not
  heard from the host for 5 seconds shows only its own score.
- The work started with a trial page, before the game screens depended
  on it. It has since been removed (see the publishing note above). An iPad with an iPhone, and a Mac running Chrome with an
  iPhone, connected on home Wi-Fi by QR code and by copied text. Clicks
  and songs on every device sounded as one. Android phones and phone
  hotspots were not tested, and are looked at if problems arise.
- Each device times its sound by when it is heard, allowing for the
  output latency the browser reports (see open question 2). On a
  Bluetooth speaker the trial measured 190 to 200 ms, and without this
  that device's sound came that late.
- Two devices' audio clocks drift apart by up to about 170 parts per
  million (a Mac with an iPhone; an iPad with an iPhone drifted 13), which
  is about 30 ms over a three-minute song. So the guests keep pinging the
  host during the song, and once a second each guest moves its song
  towards the latest offset, by at most 2 ms at a time. A change of more
  than 30 ms, as when a device switches its speaker, is made at once.
- A browser on a Mac needs the Local Network permission (System Settings,
  Privacy & Security) before it can connect. When a connection does not
  open, the game says so and mentions this.

### Percussion parts

Percussion parts, where each button is a different percussive sound. The
first kind is drums. Done, alone and on two devices together, and recorded
in `docs/parts-plan.md`. Agreed:
- A drums part (`"buttons": "drums"`) has ten sounds, on buttons 1 to 8,
  9 and 0. 9 and 0 are sound buttons like 1 to 8, not modifiers, and keep
  their keys (`C` and `9`, `V` and `0`) and the modifier row, which holds
  9 on its left half and 0 on its right. The "♯↑" button over the centre
  of that row is not shown. Other kinds of percussion can later add their
  own value with their own sounds.
- On touch, the row of 9 and 0 sits below the keys of buttons 1 to 8, in
  the modifiers' place. A drums part plays sounds with both hands, often
  together: the fingers on 1 to 4 and 5 to 8, and the thumbs on 9 and 0
  below. The keys of 1 to 8 are plain squares, rather than a keyboard's
  with rounded bottom corners. 9 and 0 have the modifiers' size and
  borders, with their own colours as the thick bottom edge, and are
  round only at the row's outer top corners: 9 at its top left and 0 at
  its top right.

  | Button | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 0 |
  |---|---|---|---|---|---|---|---|---|---|---|
  | Sound | Low tom | Mid tom | High tom | Closed hi-hat | Bass drum | Snare | Rim | Tambourine | Open hi-hat | Cymbal |

  Within each group the pitch rises from left to right, as on the scale
  buttons, so a fill from the high tom down runs across neighbouring
  fingers. The most frequent sounds are under the strongest fingers: the
  closed hi-hat under the left index finger, and the bass drum and snare
  under the right index and middle fingers. On touch, the closed hi-hat
  and bass drum, the most common pair, sit side by side in the centre.

- The sounds form two groups: A is buttons 1 to 4, 9 and 0, and B is
  buttons 5 to 8. Two sounds can play at once only if one is from each
  group, so at any moment a part has one note or a pair.
- Each sound is synthesised, rings out on its own however long the button
  is held, and is not stopped by release. A closed hi-hat cuts off a
  ringing open hi-hat.
- Each sound has a short name: "Tom L", "Tom M", "Tom H", "HH", "Kick",
  "Snare", "Rim", "Tamb", "Open HH" and "Cym". The buttons show numbers
  only, as for other parts, and the names are kept for a later setting
  (see open question 7).
- Only timing is judged. A hit has no length, so it is scored as a note
  shorter than a beat is, with duration counted as 100. The same timing
  then gives the same score in every kind of part.
- In advanced mode the player presses exactly the written buttons, both of
  them for a pair. Each group is judged on its own, so a press is matched
  only to a note in its own group, by the rule in section 5.
- In intermediate mode 9 and 0 are shown and are pressed like any other
  button, and the player presses one button at each moment. A pair shows
  only its group B button, and pressing that button plays both sounds.
  Pressing the pair's group A button instead is wrong and plays only its
  own sound. Any other wrong button plays its own sound.
- In beginner mode 9 and 0 are hidden, as the modifiers are for other
  parts, and any button at the right moment plays the written sound, or
  both sounds of a pair.
- In a drums part a finger slides only between the toms, buttons 1 to 3,
  so a fill such as 3, 2, 1 can be played with one finger: sliding onto
  another tom hits it, as on scale parts. Sliding onto any other button
  does not press it. Coming back onto the toms from there hits only a
  tom other than the one the finger started on.
  In beginner mode a finger does not slide at all. Its keys look alike
  and any of them plays the written sound, so a slide on the toms alone
  could not be seen, would not sound like a fill, and would turn a
  wandering finger into stray hits. The slide comes with intermediate
  mode, where the toms show their colours and numbers.
  Otherwise each touch is one hit. One button of each group can be held at once: a
  press replaces the held button of its own group, which stops being lit,
  and leaves the other group's alone. On touch, the left half of the
  modifier row is 9 and the right half 0.
- On the roll, notes are heads only, with no tails: squares one sixteenth
  note wide, so four sixteenths sit edge to edge. A thin gap or outline in
  the background colour separates neighbouring heads, so that a run of one
  sound does not look like one long bar. Group A is drawn in the upper half
  of each row and group B in the lower half. In beginner mode the notes are
  not split by group and sit in a single line centred in the row, with a
  pair shown as one head.
- A correct hit makes the head disappear with the hit effect. A wrong hit
  fades it, less than a bar fades (to 45%), and keeps its outline at full
  strength, so that a light head does not vanish and look hit. A missed
  one stays.
- A drums part has colours of its own, used by its heads, their hit
  effects and its buttons. The scale buttons' rainbow put the three most
  frequent sounds, hi-hat, kick and snare, on neighbouring hues. Group B
  takes the primaries and group A the hues between them, so the eight
  sounds are spread evenly round the colour wheel:

  | Button | Sound | Colour | Light | Dark |
  |---|---|---|---|---|
  | 5 | Bass drum | Yellow | `#f0b400` | `#ffcc33` |
  | 6 | Snare | Red | `#e03a3a` | `#f05757` |
  | 7 | Rim | Green | `#2fa84f` | `#4cc96a` |
  | 8 | Tambourine | Blue | `#2f6fde` | `#5b8ff0` |
  | 1 | Low tom | Yellow-green | `#b4da82` | `#9fc862` |
  | 2 | Mid tom | Orange | `#f5b36c` | `#e29650` |
  | 3 | High tom | Purple-magenta | `#d67fd1` | `#ca68be` |
  | 4 | Closed hi-hat | Cyan | `#6fcfe4` | `#50bed2` |
  | 9 | Open hi-hat | Pink | `#f28aa0` | `#ff98ae` |
  | 0 | Cymbal | Blue-grey | `#7f95b5` | `#8ea6c8` |

  - Kick and snare are related, as yellow and red, since they make one
    phrase, but differ clearly in hue and lightness. Rim and tambourine
    are told apart from them by green and blue.
  - Group A is a step back, so that group B leads: lighter in light
    mode, and a little less saturated in dark mode. Colours that were
    muted as well became murky in dark mode and made the whole group hard
    to notice.
  - The toms run one way round the colour wheel, from yellow-green to
    purple-magenta, so a fill reads as one sweep.
  - 9 and 0 keep the modifiers' pink and blue-grey for consistency with
    the other parts, but as strong as the other heads, since they are
    accents. 9's pink leans warm, away from the high tom's
    purple-magenta.
  - The keys show these colours as their bottom edge, and fill with them
    while held. The sound buttons 9 and 0 keep the modifiers'
    pale colours at rest, and fill with these colours while held.

  This was chosen by comparing the buttons' colours, a soft group A, and
  group A at full strength and a step back, in light and dark mode.
- Two rows of square heads make a row's notes about two and a half times
  as tall as in other parts. Drums rows keep the usual height, and the
  heads use the space that modifier marks take above the notes in other
  parts, and part of the space below, keeping 6 px of the display area
  clear above and below them (at full scale). The heads are a full
  sixteenth note wide where that fits, and smaller on short screens with
  wide bars. This was chosen over smaller heads in the usual height and
  taller rows showing fewer of them, by comparing them side by side.
- So that a drums part reads at a glance, each group has its own shape,
  as the modifier buttons have theirs: squares for group A, circles for
  group B, and squares rounded at the top left corner for 9 and the top
  right corner for 0, like their buttons. Each head is solid colour with a 2 px outline
  in the modifier buttons' outline colour, and its number is white with a
  thin near-black outline, which reads on every colour, pale or bright.
  Unlike other parts, the number has no badge: the outline does the
  badge's work. This was chosen by comparing squares and shapes, with and
  without numbers and badges, white and outlined numbers, and outlines
  like the note buttons' and the modifier buttons'. Beginner mode shows
  no numbers, and every head is a circle: a plain "hit here" that stands
  for neither group, and a pair keeps the round shape of its group B head
  when the player moves up to intermediate.
- The numbers stay on the heads, so that a first-time player can play
  without confusion (see open question 7).
- A drum event has `at` and `button` (0 for the cymbal) and no `length`. A
  part has at most one note in each group at a time, and two notes in one
  group are at least a sixteenth note apart.

### Chord parts

Chord parts, where each button plays one of the chords used in the part.
Done, alone and on two devices together. Chord and drums parts were built
from `docs/parts-plan.md`. They are tried with a chord part added to "Ode
to Joy", and a new song, "When the Saints Go Marching In", arranged for
the project with melody, chords, bass and drums. "Ode to Joy" has no drums
in the original, so it gets no drums part (a rule later dropped; see "The
songs arranged again for the new instruments"). Agreed so far:
- A chord is the exact set of pitches written, octaves included, and it
  sounds exactly as written. Two chords are the same only when their
  pitches match exactly, so C3–E3–G3, E3–G3–C4 and C4–E4–G4 are three
  chords. A chord does not need a standard name.
- The buttons and keys are the same as for scale parts. In advanced mode
  the two modifiers give four groups of eight, so up to 32 chords: buttons
  1 to 8 alone, then with the octave modifier (`V`, `0`), then with the
  semitone modifier (`C`, `9`), then with both. The octave group comes
  second because pressing a note button with the left hand and the octave
  modifier with the right is the easiest pattern to tap.
- The game assigns the chords when the song loads. It counts how many
  times each chord is pressed in the part, and sorts them from most to
  least, with ties in order of first appearance. They then take button 1
  to 8 with no modifier, and the groups after it in turn. The song file
  lists each chord event's notes, with no button numbers. With 32 chords
  or fewer, the assignment is fixed for the whole part.
- Buttons the part's chords leave free play dummy chords, so every button
  sounds a chord. They are three notes in root position, with the root
  from C3 to B3, and button 8 repeats button 1's chord exactly:

  | Buttons | 1 to 8 |
  |---|---|
  | No modifier | C, D, E, F, G, A, B, C |
  | Octave modifier (`0`) | Cm, Dm, Em, Fm, Gm, Am, Bm, Cm |
  | Semitone modifier (`9`) | C7, D7, E7, F7, G7, A7, B7, C7 |
  | Both | Cm7, Dm7, Em7, Fm7, Gm7, Am7, Bm7, Cm7 |

  The seventh chords are the root, third and seventh, with no fifth. A
  dummy chord is never right, even when its notes match a chord the part
  uses, since that chord is on another button.
- A part with more than 32 chords is split into sections. A new section
  begins at the chord event where a 33rd distinct chord would appear, so
  each section has at most 32. Every section is assigned afresh by the
  same rule, counting presses within that section only, so its most
  frequent chords are on buttons 1 to 8 with no modifier. A chord used in
  two sections may be on different buttons in each. The bars show their
  button numbers, so the player follows them as usual. Keeping chords
  that carry on where they were, and giving new chords only the places
  freed, was considered, but it could put a frequent new chord in a
  modifier group. Free buttons in each section play the dummy chords. A
  press plays the buttons of the section of the note it is matched to,
  or of the nearest note.
- The difficulty levels work as for scale parts. In beginner mode any
  button plays the written chord. In intermediate mode the game supplies
  the modifiers, so the button decides. A wrong button sounds its own
  chord in the written chord's group. In advanced mode the button and
  modifiers must match, and each chord has only one way to play it.
- The modifiers keep their colours and shapes on the buttons and the roll,
  but for chords they only pick a group, so "♯" and "↑" would mislead.
  Chord parts label them by their keys on the number row instead: "9"
  for the semitone modifier and "0" for the octave modifier, carrying on
  from the note buttons' 1 to 8. "C" and "V" were considered, but "C" is
  also a chord name.
- Each chord has a name worked out from its notes, such as "Am" or "G7",
  or none when the notes have no standard name. Major, minor, diminished
  and augmented triads, sus2 and sus4, and dominant, major and minor
  sevenths are named, spelled as written, and an inversion is a slash
  chord such as "C/E". The buttons show numbers only, as for other parts,
  and the names are kept for a later setting (see open question 7).
- One chord sounds at a time, and a new press replaces the held chord, as
  for scale parts.
- Frequent chords may land far apart, such as on buttons 1 and 8. This is
  accepted for a simple rule, and looked at after play. Chord parts are
  written for the project with consistent voicings, so that the count of
  chords stays low.

### MIDI conversion

MIDI conversion into the format. MIDI is made for writing music down in
full detail, and Otomo is played by people, so only what serves playing,
or listening without making songs hard to write, becomes part of the
format, as the sixteenth note was chosen as the shortest note. Tempo and
time signature change what the player does, so their limits are set for
playability. Volume, the mixer and instruments only change how the song
sounds. Done, and recorded in `docs/midi-plan.md`. Converting a real MIDI
file of a piece the project has is still to be tried, once one is
available. Agreed:
- **The converter** is a tool for adding songs to the project: a Node
  command in `tools/` that writes a song file for a person to review,
  edit and play before it goes into `songs/`. It reports everything it
  could not convert or had to change. The reader and the converter
  are pure modules in `js/`, which the game also uses to bring a MIDI
  file in as one of a player's songs (see "Composition tool").
- **Order of work:** the game's new features come first, each usable in
  hand-written songs: tempo changes, then velocity and volume changes,
  then the mixer. The converter comes last and writes all of them.
- **Tempo changes.** A song can change tempo any number of times, in
  steps, at any position on the sixteenth-note or triplet grid, so a
  change can fall inside a triplet. The triangles still land on
  every beat: a beat with a change in it is partly at each tempo. The
  tempo given for the song is the tempo at the start, and the count-in
  uses it. Each change is shown on the roll, where it happens, by a
  tempo marker (below). The triangles, the beat band and the scrolling follow the
  beat, so they speed up and slow down with it. The judging windows stay
  in milliseconds, and the duration rule's "one beat" is a beat at the
  tempo of that moment.
- **The tempo marker** is three arrows side by side, pointing right,
  a third of a beat wide from the change, so a change at the start of a
  beat is marked from there whichever grid it is on. The arrows are
  spaced alike in every marker, a ninth of a beat apart, each three
  quarters of that thick, so the gaps between them are narrow.
  They are 60% as tall as a note head, with their points on the top edge
  of the row's display area, so it is clear which row they belong to.
  They are red for faster and blue for slower, and faint, since they are
  not notes. They light up in turn from left to right, one sweep per beat
  at the new tempo starting on the change, so that the stripes seem to
  move and show the new pace before it arrives. With reduced motion they
  stay still. There is no rectangle around them, and a change to the
  same tempo shows none. Changes on consecutive triplets join into one
  run of arrows, each three sweeping at its own tempo, across beat lines
  too. Where a marker starts closer than a stripe after the one
  before, as on consecutive sixteenth notes, each keeps its own
  spacing: it is moved later until its first arrow overlaps the arrow
  before by one stripe's width, and that arrow is cut off one stripe
  before it, so arrows never overlap or show darker. On consecutive
  sixteenth notes that leaves a sliver as wide as a stripe at each
  join, and each marker in the run a thirty-sixth of a beat later than
  the one before. The arrows are three quarters of the spacing thick,
  a twelfth of a beat, and the stripes a quarter, a thirty-sixth of a
  beat. This was chosen by comparing, side by
  side, a line with the new tempo or with arrows below the notes, a pin
  above the row, and faint arrows behind the notes, and then the arrows
  one or two sixteenth notes wide. When changes could fall on the
  triplet grid too, every marker was made a third of a beat wide, so
  that the stripes keep one spacing whichever grid a change is on, and
  the arrows thicker. Arrows overlapping on consecutive sixteenths were
  compared merged into one thicker arrow, spaced evenly over their run,
  hidden one way or the other, and moved to overlap by a stripe or by
  half an arrow at several thicknesses, with every marker starting at
  its change. Overlapping by a stripe at three quarters thick looked
  best.
- **Velocity.** Each note, chord or drum hit can have its own loudness.
- **Volume changes.** A part's volume can change during a song, in steps.
- **Gradual changes** of tempo or volume are not supported for now. They
  may make songs harder to play, and a gradual change of volume moves at
  times that do not follow the player's presses. The format leaves room
  for them, so that they can be tried later and adopted if they work.
- **The player's own notes** follow the velocity and the volume changes
  written for their part, since the player cannot control loudness. A
  correct press sounds at its note's velocity, and any other press at
  the velocity of the nearest note.
- **The mixer** sets each part's volume, stereo position and reverb, fixed
  for the whole song. The mixer volume sets the balance between parts,
  volume changes shape a part over time, and velocity accents single
  notes. The three multiply. The player's own part is always in the
  centre, but has its reverb, which does not change during the song and
  so does not blur timing.
- **Instruments.** Each part has one sound for the whole song, as now. The
  converter maps each MIDI instrument to the nearest built-in sound.
- **Time signature.** One for the whole song: 2/4, 3/4 or 4/4. 6/8 and
  12/8 are not supported. The converter writes 2/2 as 4/4, and a short
  first bar as a pickup, with empty beats before it, as the format
  already allows.
- **What the converter decides.** The person running it names each part's
  source track or channel, its kind and its name. Notes snap to the
  sixteenth or triplet grid, whichever fits each note better. Notes
  shorter than a sixteenth are lengthened, or merged where they collide.
  In a scale part an earlier note is cut where the next begins, and from a
  track playing several notes at once the top note is kept, or the
  bottom one for a bass part. Notes starting together become a chord
  event in a chord part. General MIDI drum notes map to the ten drum
  sounds, for example every tom to the nearest of the three, ride and
  crash to the cymbal, clap to the snare and side stick to the rim, and
  others are dropped. Do comes from the file's key signature, or is
  given, or else is chosen from the notes as for a song written with no
  scale positions, and the scale positions are chosen by the rules in
  [Scale position](#scale-position). Each kind of part gets a default
  sound unless one is given.
- **Thinning dense changes.** MIDI writes a slowdown or crescendo as many
  small steps. The converter snaps tempo and volume changes to the
  nearer point on the sixteenth-note or triplet grid, a tie going to the
  sixteenth, and keeps them at least a sixteenth note apart: a change
  closer than that to the one before gives that one its value, so the
  later value holds from the earlier position. It then drops tempo
  changes under about 3% and volume changes too small to hear. The
  person reviewing the song tidies further if needed.
- **How the converter is used and what it decides in detail.**
  `node tools/midi-to-song.js file.mid` lists the tracks and channels.
  Adding `--part "2:scale"` for each part, where the source is a
  track or a track's channel such as `1/10`, and `--melody 2` for the
  part that is the melody, converts, with `--title` and
  `--do` where the file does not say, and writes the song named by
  `--out` with a report, each part's under its label. A part's
  instrument comes from its first program unless one is given, as in
  `--part "2:scale:acoustic-bass"`: the instrument with that General MIDI
  program, or else the one with the nearest program among programs
  played alike (keyboards and plucked strings; organs, bowed strings,
  ensembles, choirs and pads; basses; brass; reeds, pipes and synth
  leads). A program like none of them, such as a sound effect, and a
  part with no program, play the default for the part's kind. General
  MIDI's ethnic programs (104 to 111, such as the sitar) and
  percussive ones (112 to 119, such as the agogo) stay in no group,
  by the user's choice, though the banjo, shamisen, koto and steel
  drums were added, as more such instruments may come: a program
  without its own instrument there plays the default. A part
  whose instrument is a bass, General MIDI's programs 32 to 39, keeps the
  bottom note of notes played together. MIDI export writes each part's
  instrument's program.
  Velocity is written in steps of 0.05 and left out at 0.8. Channel
  volume and expression multiply into one volume. The mix volume sets
  each part's loudest moment against the loudest part's, which is at 1,
  and volume changes are against the part's own loudest. Where two drum
  sounds of one group fall together, the one kept is, in order: snare,
  bass drum, rim, tambourine, and cymbal, toms from high to low, open
  hi-hat, closed hi-hat. A scale part too wide for one scale position
  shifts as few times as possible, at rests where it can, preferring the
  longest, and the report says where. A chord keeps its lowest eight
  notes, as no more are sent between devices.
- **Rights.** Only MIDI files whose licence allows it, or that were made
  for the project, are converted for the game. MIDI files of
  public-domain pieces are often protected arrangements in their own
  right.
- **Other MIDI events** are ignored: stereo position and instrument
  changes during a song, pitch bend and the sustain pedal.
- **The format** stays at version 1. Everything new is optional, so every
  existing song stays valid.

### Composition tool

A tool for writing songs in the format. It is built from
`docs/composition-plan.md`. Reading and writing the notation, the
project's songs as text, and the page are done, and the page was checked
on a computer and a phone. Players' own songs are done, and were checked
alone and together on two devices where only the host had the song. MIDI
in and out are done, and tested by writing each of Otomo's songs as MIDI
and reading it back. Opening an exported file in another program waits
until one is at hand. Recording a phrase is done, and was checked on a
computer with whistling, humming and an instrument, and on an iPhone,
recording and turning it into notes. Agreed:
- **Who it is for:** players as well as the project. Wanting more songs
  to play is a natural need for players, whether they write a song from
  scratch or adjust one of their own. Otomo's own songs are not
  changed or copied by players.
- **Not a composition program.** Many programs already create and edit
  MIDI files, and those come in through MIDI. The tool meets the need to
  add songs, not to compete with them.
- **Songs are written as text,** in a notation of the project's own,
  which works on any device and in any editor, and suits generative AI
  later. It takes advantage of the game's limits to be shorter and
  simpler than general notations. Each element of the notation is chosen
  by comparing candidates side by side, written in passages from the
  songs, starting with pitch and rhythm.
- **Pitches** are written as full note names on every note, such as
  `F#4` or `Bb3`, with every sharp and flat written out, not taken from a
  key signature. Each note stands alone, so it can be copied, moved or
  deleted without changing how the notes after it are read. Letters are
  uppercase, so that the flat `b` is never taken for the note `B`. The
  text never says which button plays a note: the buttons come from the
  scale positions, a chord part's chords are assigned to buttons when
  the song loads, and drums are written by sound.
- **Rhythm** is written in beat cells. Each item, separated by spaces,
  is one beat. `[ ]` splits a beat evenly into 2, 3 or 4, so a beat is
  either sixteenths or triplets, as the grid rule requires. `-` holds
  the note before, also over a bar line, and `.` is a rest. `|`
  separates bars, and the tool checks that each bar has as many beats as
  the time signature. For example, the last bar of the first phrase of
  "Ode to Joy" is `| F#4 [- E4] E4 - |`, and a triplet across two beats
  is `[E5 - D5] [- C5 -]`.
- Both were chosen by comparing, side by side, the octave written only
  when it changes, each note's octave taken as the nearest to the note
  before, and an octave command as in MML, and for rhythm, note values
  as in MML and one item per sixteenth.
- **Chords** are named in their part. Each chord is defined once, above
  the part's music, such as `D = D3 F#3 A3`, and the music uses its
  name: `| D - A/C# - |`. A name is any word without spaces, such as
  `Open` for a chord with no standard name, so every pitch is still
  written exactly, and a voicing changes everywhere with one edit. A
  chord has at most eight different notes, as many as a chord sends to
  other devices, and the tool reports one with more as a mistake.
- **Drums** are written on two lines of beat cells, one for each group,
  `A` for buttons 1 to 4, 9 and 0 and `B` for 5 to 8. Each group plays
  one sound at a time, so each line reads like a melody. Sounds have
  two-letter names, as on drum machines: `LT`, `MT` and `HT` for the
  toms, `HH` closed hi-hat, `OH` open hi-hat, `CY` cymbal, `BD` bass
  drum, `SD` snare, `RS` rim and `TB` tambourine. A hit has no length,
  so `-` is not used.
- **Parts** are written one after another, each part's whole music
  under its own heading.
- **Headings** have a line for each setting, `name: value`. The song's
  heading has `title:`, `tempo:` and `time:` (such as
  `4/4`). A `composer:` line in an older file is accepted and
  ignored. A part starts with its instrument, `part: flute`, or
  `part: flute, melody` for the song's melody, followed by the mix's
  `volume:`, `pan:` and `reverb:`. Parts have no names. An older file
  named each part in its heading, as `part: Melody`, and its instrument
  with `sound:`, which it wrote for every part but a drums part on the
  default kit: a song with a `sound:` line on any part is read that
  way, and the names are ignored. The kind of
  part is not written, since the music shows it: a part with chord
  definitions is a chord part, a part with `A` and `B` lines a drums
  part, and any other a scale part.
- **Levels** in the text are from 0 to 100: velocity, the mix's
  `volume:` and `reverb:`, and volume changes, with `pan:` from -100
  (left) to 100 (right). The JSON keeps 0 to 1, and the tool converts.
- **Velocity** is a number after a note, chord or hit, following `@`,
  such as `BD@100` or `HH@55`. A note without one has the default.
- **Tempo and volume changes** are listed in the headings, apart from
  the music: `tempo changes:` in the song's heading and `volume
  changes:` in a part's, separate from the mix's `volume:`. Each change
  is on its own line, at a position, such as `17: 126`.
- **Positions** are written `bar.beat.sixteenth`, counted from 1, as
  music programs show them, and the parts at the end are left out when
  they are 1: `17` is the start of bar 17, `17.3` its third beat, and
  `17.3.2` the second sixteenth of that beat. A position on the triplet
  grid inside a beat is written with `t`: `17.3.t2` is a third of the
  way through beat 3 and `17.3.t3` two thirds, so tempo changes, volume
  changes and scale positions can fall inside a triplet. The tool's
  messages use them too.
- **Pickups** are written as rests, as in the format. The first bar
  written is bar 1, even when it holds only a pickup, so the numbers
  always match the bars as written.
- **No repeats** for now: every bar is written out, so every bar is
  where it is played and positions count the bars as written. The
  songs are short, parts often change when a passage comes back, and
  the tool can help copy bars. Repeat signs or named phrases could be
  added later without changing anything else.
- **Scale positions** set by hand are listed under `positions:` in a
  part's heading, each at a position where a note starts, as Do's note
  and button 1's pitch: `1: D from A3`, or just `1: D3` where button 1
  is Do. A part lists all its positions or none, and with none the tool
  chooses them all, by the rules in [Scale position](#scale-position).
  The project's songs keep their tuned positions
  written out, so their text keeps giving the same JSON if the
  arrangement weights change.
- The first scale position applies from the start of the song, so it
  may be written at `1` before a pickup, or at the first note. Each
  later one is where a note starts. Do is written as a note letter
  only in `D from A3`, and is the Do that lies on buttons 1 to 8.
- **Do for chosen positions.** The text has no key, so for the parts
  that list no positions the tool chooses Do once: the key whose major
  scale holds most of those parts' notes, counted by length. On a tie,
  Do is the first such part's last note, or the La below it for a song
  in the relative minor, or else the key with the fewest sharps or
  flats. The positions are then chosen with Do fixed, shifting as few
  times as possible and at rests where it can, as the converter does,
  and the tool reports what it chose.
- **Words and lines.** Setting names, instrument names and `melody` are
  lowercase, as in the JSON. Note, chord and drum names are written as above. A line
  of music holds any number of whole bars, starting and ending with
  `|`.
- **Settings left unwritten.** `title:`, `tempo:` and `time:` are
  needed. A heading with no instrument,
  `part:`, plays `piano` for a scale part, `strings` for a chord part
  and `pop-drums` for a drums part, and the mix and velocity have the
  format's defaults. The tool writes a drums part's kit only when the
  song names one.
- **Comments** start with `//` and run to the end of the line, on a
  line of their own or after anything else.
- **The page** is `compose/`, published with the game. It edits one
  song: a new song, from "Open" under "Song writer" in the game, or a
  song opened with "Open a file…", which also takes song JSON and MIDI
  files. The page's heading is "Song writer", as is the game's
  section that opens it. "Open" opens it in the same tab, and "← Otomo" goes back to the
  game. The text is a plain text area with line numbers, with no
  editor library, and lines with mistakes are marked in the numbers.
  The mistakes are listed by line and position as the text changes,
  and choosing one selects its line. Without mistakes, no list or
  heading is shown. The song saves as an `.otomo` file, or, without mistakes, as a
  MIDI file. Players do not save JSON, which is the
  game's own data: for the project, `node tools/song-to-json.js`
  turns a text file into the JSON beside it, and Otomo's songs are
  edited as files in the repository. The preview draws one part's roll as
  the game does, at a chosen difficulty, and plays the song from a
  chosen bar, with no count-in, with parts muted or played alone. The
  roll waits at that bar until its sound is heard. While the text has
  mistakes, the preview keeps the last song without them. Opening a
  file starts the preview afresh, as when the page opens: playback
  stops, and the part shown, the difficulty, the position and each
  part's mute and solo go back to their first values, with no preview
  until the new song reads without mistakes. A recorded phrase not yet
  put in the text is kept, for the song opened.
- **The preview's instruments.** Each part plays its sampled
  instrument, as in the game. The page loads a song's instruments as
  soon as its text reads without mistakes, and again whenever a part
  names another, and keeps them while it is open. Play does not wait:
  an instrument not ready plays the simple sound until it is. A line
  under Play names the instruments still loading, or any that could not
  be loaded. Each part in Parts shows only its label, with no
  instrument's name beside it: the label already names it. Play tries a
  failed instrument again.
- **The page's tools.** "How to write a song" opens in a dialog, and
  "Record a phrase" is in the toolbar, its panel opening across the
  page below it.
  - **The position and the text, both ways.** The preview's playback
    position follows the text: moving the cursor or the selection
    moves it to the part, bar, beat and sixteenth there. Clicking the
    roll sets the position, to the sixteenth, and selects the note
    there in the text. The position is written as in the notation,
    such as 17.3.2, with buttons to step a sixteenth. The cursor on a
    triplet note sets the position on the triplet grid, such as
    17.3.t2, and stepping goes on from there to the nearest
    sixteenth. The text cannot
    be edited during playback.
  - **Tools for the selection,** which would be awkward to do by typing:
    play only the selection, with only its part's sound; move its
    pitches up or down a semitone, spelled with sharps, or flats in a
    flat key, leaving chord names and drums alone; and lengthen,
    shorten or move its notes by a sixteenth. A note lengthened grows
    only into a rest after it, so that no note moves, and one with no
    rest after it stays as it is. A note moved into a neighbour
    shortens that neighbour, so that everything else stays where it
    is. A space left behind becomes a rest. A tool refuses, saying why, where a neighbour would become
    shorter than a sixteenth, or where a triplet note would need
    sixteenth steps. The lines changed are rewritten as the writer lays
    them out, keeping their bars and end-of-line comments, and each
    change can be undone as typing can.
- **Unsaved changes belong to the tab.** They are kept in the tab's
  session storage, so a reload, or the browser unloading the tab,
  keeps them, and closing the tab, or "← Otomo", discards them. A song
  is saved when it is downloaded. Leaving asks first:
  "← Otomo" in the page's own words, and closing, reloading or going
  back with the browser's own warning, which some browsers, such as
  Safari on iPhone, do not show. Changes are not restored after the
  tab is closed.
- **The guide** on the page describes the whole notation, with what
  keeps a song playable and a complete example, so that it can be
  given to a generative AI with a request for a song. A Copy button
  copies it, and a test checks that its examples read without
  mistakes.
- These were chosen as simple to write and easy to read, since any
  choice needs some help from the tool. The others compared were notes
  joined by `+` and chord names voiced by a rule, drums on one line with
  sounds joined by `+` and drum tabs, and parts with bar numbers or
  written section by section like a score. For headings, one line for
  each heading and Markdown headings; for velocity, marks from sheet
  music and levels that last until changed; for changes, marks in the
  music where they happen; for repeats, repeat signs as in sheet music
  and named phrases; and for scale positions, the JSON's `do` and
  `button1` and the eight buttons' pitches.
- **JSON stays the game's format.** The text is kept for writing and
  editing, and turned into JSON. The project's songs keep a text file
  beside each JSON file in `songs/`, with a test that the text still
  gives the JSON.
- **Text files** are named `.otomo`, such as `songs/ode-to-joy.otomo`,
  so that a file says it is an Otomo song. The page opens any file,
  since a phone's file picker may not offer an extension it does not
  know, reads a `.json` file as song JSON and anything else as text,
  and saves text as `.otomo` with a generic file type, so that the
  browser does not add `.txt`. A device that cannot open an `.otomo`
  file can still open it once it is renamed to `.txt`.
- **MIDI files** can be imported, through the converter's rules, and
  exported, both on the page. "Open a file…" also takes a MIDI file:
  it lists the file's tracks and channels, the player chooses each
  part's source and kind, and which part of single notes is the melody,
  none at first, as with the command, and the song
  opens as text, with a report of what the conversion changed. "Save
  as MIDI" saves the song, without mistakes, as a Standard MIDI File
  for another program. The game plays only `.otomo` files and song
  JSON.
- **Players' own songs** can be played in the game, including when
  playing together. This is a separate step of the work.
  - **Songs are kept in files only.** Neither the game nor the page
    stores a player's songs. A player keeps each song as a `.otomo`
    file, and shares it as a file, or in a group. This replaced a list
    of songs kept in the browser, with editing, locking, duplicating
    and deleting, which was more to understand and could be lost when
    the browser cleared its storage. Songs kept that way were dropped,
    with no step to save them.
  - **Playing a song from a file.** On the setup screen, "Play a song
    from a file…" sits just under the song choice, as in a group's
    lobby, and a section below, "Song writer", says the page writes songs
    for Otomo, from scratch, from MIDI or from a hummed tune, and
    that saved songs play from the file above. Its "Open" button
    opens the page with a new song. The file button takes an `.otomo`
    file or song JSON,
    checks it strictly, with limits on its size, and adds it to the
    song list, after Otomo's and marked as from a file, and chooses
    it. It stays in the list, in memory only, until the page is
    reloaded. The section is hidden while hosting: players add songs
    in a group, but write them alone. Pasting a song's text in the
    game, and sharing a song in a link, were built and then dropped.
  - **Saving.** The page opens a song only from a file, with "Open a
    file…", and keeps it only by downloading it, with "Save to a
    file", a new copy each time in every browser, under the name of
    the file it was opened from, or of its title. Browsers that could
    save over the opened file are not treated differently, so that it
    works the same everywhere. There is no way from the game to open
    a song in the page, or from the page to play it in the game: the
    player saves it and opens the file in the game, until the
    practice mode offers a way to try a song while writing it.
  - **Playing together.** The player whose turn it is chooses one of
    Otomo's songs, or a song from a file at that moment. As on the setup
    screen, the file is checked, added to the chooser's song list and
    shown in the dropdown, and Choose this song chooses it. A guest's
    file then goes to the host, which checks it and sends it to every
    player, and to players who join before the song.
    It is forgotten when the turn passes on, so no player can choose a
    song another player brought, and each brings their own file again
    on each turn. Choose this song starts the device's audio, for a
    file as for one of Otomo's songs. This replaced a list that
    any player could add songs to between songs, shared by the whole
    group until it ended.
- **Recording a phrase** for a part: whistling, humming or a single-note
  instrument, played live into the microphone or from a recording of a
  single-note performance. Chords, such as a strummed guitar, are not
  supported. The sound is analysed on the device into notes. The
  beats come from taps: the recording is played back and the person
  taps once per beat, which can be redone without recording again.
  With no tap, the beat goes on at the last tempo, so the taps settle
  whether a beat is at 60 or at 120 a minute, and follow a recording
  whose tempo drifts. A new phrase can instead be recorded against a
  click at a fixed tempo.
  - On the page, "Record a phrase" opens a panel: record from the
    microphone, or open a recording, then play it back and tap the
    beats on a large Tap button or the space bar, which can be cleared
    and tapped again. Against a click, the tempo starts at the song's,
    can be changed for the recording, and one bar of clicks comes
    first. The clicks are the count-in's sticks (see "Count-in"). The phrase, as lines of music, is inserted at the cursor
    for the person to correct.
  - **An estimate before tapping.** As soon as the notes are found,
    the beats are estimated from them alone, so the phrase shows
    before any tap: the tempo and placing of the beats on which the
    notes' starts fall best on beats, eighths, sixteenths and
    triplets, with a gentle preference for tempos near the song's.
    The same notes fit a tempo and its double or half alike, and
    triplets fit straight notes a third faster, so the estimate is a
    starting point: "Twice as fast" and "Half as fast" try the others,
    and taps replace it. The bar starts on the beat at the first note,
    which the sixteenth buttons can move.
  - The first tap, or the first click after the bar before, is the
    first beat of a bar. A note before it goes in the bar before, and
    a note just before a bar's start, within half a sixteenth, in that
    bar. A note ending just before the next begins, within 0.15 of a
    beat, lasts until it, and a longer gap is a rest. The phrase can
    be moved a sixteenth earlier or later at a time, to set where it
    falls in the bar, as when the first tap was not on the phrase's
    first beat. Notes snap to
    sixteenths or triplets as in MIDI conversion, and a phrase that
    would mix the two in one beat is put on sixteenths.
  - **Basic Pitch** finds the notes: Spotify's open-source model,
    trained on recordings of voices and instruments, run in the
    browser with TensorFlow.js, both under the Apache 2.0 licence and
    agreed for the project. Of the notes it hears at once, the
    strongest are kept as one line. It loads, about 2 MB, when the
    recording panel is first opened, and prepares itself then, which
    takes some seconds the first time on a page. If it cannot load,
    the panel says so. Its speed on a phone is still to be checked.
  - It replaced a pitch detector of the project's own (YIN, with rules
    for vibrato, tuning, dropouts and repeated notes), tuned on a
    recording of electronic strings playing a passage of Beethoven's
    Fifth Symphony. On that recording Basic Pitch kept notes whole
    through the beating of the strings, which the detector's rules
    could not tell from repeated notes, and the detector was removed.

### Sounds

Sampled instrument sounds. Done, and recorded in `docs/sounds-plan.md`.
Each part's sound settings and presets come later (see "Sound settings and
presets" in section 10). Agreed:
- **Samples replace the synthesised sounds,** the three instrument
  sounds and the ten drum sounds. The count-in click stays synthesised.
- **A fallback.** A simple synthesised voice stays inside the engine,
  never chosen or shown, and plays any instrument that is not ready, so
  a slow or failed download never stops a song. A drum kit that is not
  ready plays the synthesised drums the game had before.
- **The first instruments:** piano, strings, flute, trumpet, electric
  bass, a plucked double bass and a drum kit with the ten drum sounds,
  all seven from MuseScore General. A lead and a bass were to be chosen
  by listening, but MuseScore General's instruments are small (about
  4.5 MB for all seven, 2.5 MB of it the piano), so both of each are
  kept and songs can name either.
- **More instruments later.** Each instrument is a folder of recordings
  with a small description: which note each recording is, the keys
  it plays if its source says, its loop, how it fades on release, whether a slide bends it or starts it
  afresh, its range, and its source and licence. Adding an instrument
  is adding a folder.
- **Licences.** CC0, MIT or CC BY. The attributions are gathered from
  the instruments' descriptions into one list kept with the samples.
  GeneralUser GS was ruled out, since its licence is its own and its
  author is not sure where all its samples came from, and TimGM6mb,
  since it is under the GPL and its origin is unclear. FreePats is
  usable only instrument by instrument, where an instrument is CC0.
- **Choosing by ear.** Candidates from VSCO 2 CE and VCSL (CC0), the
  SFZ Instruments collection (mostly CC0), MuseScore General and
  FluidR3_GM (MIT) were compared on a listening page (`trial/sounds/`),
  playing the same passages from the project's songs through the
  game's own playback, switched while playing, with a blind mode. They
  differed, but every candidate was of good quality, so MuseScore
  General was chosen for every instrument, which keeps the setup
  simple: one source, one licence and one attribution.
- **MuseScore General first.** An instrument added later is taken from
  MuseScore General to begin with. Any one instrument can still be
  replaced by another source on its own, by preparing a different
  candidate into its folder: songs name the instrument, not the
  library, so no song changes.
- **Instrument names** are common instrument names, not the library's,
  so a recording can be replaced without changing any song. Each name
  is its label, the name players see, in lowercase words with hyphens,
  with no exceptions: `piano`, `electric-bass` for "Electric bass",
  `pop-drums` for "Pop drums". (At first names followed General MIDI's
  wording and kits ended in `-kit`; the user changed this when more
  instruments were added, so that names and labels match.) The General
  MIDI program in each description, not the name, ties an instrument to
  General MIDI. A plucked double bass is `acoustic-bass` and a bowed one
  `contrabass`, as General MIDI separates them, since they sound and
  play differently: the
  plucked one fades and starts afresh on a slide, and the bowed one
  holds and bends. `contrabass` is among the instruments added next
  (see "More instruments"). Each
  instrument's description gives its General MIDI program, for MIDI
  import and export, and a one-line description in everyday words,
  such as "a plucked double bass, as in jazz", shown in the composition
  page's list of instruments and its guide, since a name such as
  `acoustic-bass` can be read as an acoustic bass guitar.
- **Sound names.** `lead`, `soft` and `bass` are dropped, and every
  song names its instruments, chosen for each part of the project's
  songs by the user: "Ode to Joy" has a flute melody, piano harmony,
  strings for its chords and an acoustic bass; "Rondo alla Turca" and
  "Minuet in G" are piano throughout; and "When the Saints" has a
  trumpet melody, piano chords, an acoustic bass and `pop-drums`. An
  unknown name does not stop a song: the game plays the part with a
  default instrument for its kind, `piano` for a scale part, `strings`
  for a chord part and `pop-drums` for a drums part, also when a part
  names none, and says which name it did not know, and that the part
  plays as its label, in the line under the song choice while the song
  is chosen, whether one of Otomo's or one opened from a file, or to the
  player adding it in a group. Songs that could not be loaded at all
  are named in the same place, above that line. The composition page reports it as a mistake. The format
  stays at version 1, and the setting is still `sound` in the JSON. In
  the text, the instrument later moved into the part's heading (see
  "Parts named by their instruments"). The instruments the code knows are listed in
  `js/instrument-list.js`, which `node tools/prepare-sounds.js
  --chosen` writes from the instruments' descriptions, so adding an
  instrument is still adding its folder.
- **Loading.** The game loads a song's instruments as soon as it is
  chosen, and lets go of those it does not use, to free their memory.
  Alone, a line under Start counts the instruments as they load, and
  Start waits for them before the count-in, ten seconds at most. While
  it waits, Start reads "Loading…" and is disabled, with the choices
  above it, so the tap has an answer and what was chosen is what plays.
  With the instruments loaded, Start starts at once. The line
  stays under Start, apart from the song's other messages under the
  song choice, because it explains the wait after Start is pressed.
  Any that could not be loaded are named there afterwards. When
  playing together, each device loads them once the song is chosen and
  tells the host, the lobby shows who is still loading, and the host
  starts once every device that plays has them, or ten seconds after
  the last player is ready. An instrument not ready by then plays the
  fallback until it is. A recording or description that fails to load
  for a reason that may pass, no response or a server error, is fetched
  again twice, after 0.3 and 1 second, before its instrument gives up:
  Python's development server keeps only five connections waiting, and
  sometimes refuses one when dozens of recordings load at once.
- **The project's songs will sound different.** Levels set for the
  synthesised sounds (the player's, autoplay's, the default velocity,
  the chord scaling) are adjusted for the samples, and the user checks
  them by ear. Done: each recording is matched in loudness over its
  first second, as a song's notes are mostly short, and the samples
  play at a level, and the drums at their own, measured so that the
  project's songs are about as loud as with the synthesised sounds
  they were mixed with. The player's and autoplay's levels, the
  default velocity, the chord scaling and the reverb stay as they
  were. The user listened and found nothing wrong, so instruments have
  no level of their own.
- **Balance between an instrument's notes.** Each instrument keeps
  MuseScore General's own balance between its notes, as its author set
  it by ear, with one gain for the whole instrument, so that its
  typical recording is as loud as before (−20 LUFS over its first
  second). Matching every recording on its own made the piano's G♯5,
  which also plays A5, sound louder than its neighbours: its strike is
  hard, which a loudness measure barely counts, and MuseScore General
  plays it 8.3 dB below G5, which the matching undid. The user compared
  that balance, matching each recording's peak, and the matching as it
  was, on the listening page, and chose MuseScore General's own. Its
  attenuation counts at 0.4, as FluidSynth applies it for compatibility
  with E-MU hardware, against the SoundFont specification, and so as
  MuseScore plays it: at full strength it exaggerated the balance, with
  G♯5 8.4 dB below G5 rather than 5.8. The user compared the two on the
  piano and chose FluidSynth's. A recording whose peak would pass the
  limit is held a little below it, and the tool says by how much. The
  instruments first kept their own envelopes rather than MuseScore
  General's: the user compared the strings with its 0.3 s swell and
  1.3 s release and preferred them as they are. That was replaced in
  the instruments plan, where every instrument is played as MuseScore
  plays it (see "The sound tool's four gaps" under "More
  instruments"). The drum kit keeps MuseScore General's balance
  between its sounds too, as FluidSynth plays it, with one gain set so
  that the kick peaks where it did with the balance set for the
  synthesised kit. Compared with that balance on the listening page,
  MuseScore General's with full attenuation, where the cymbal is 28 dB
  below the kick rather than 9, sounded worse, but as FluidSynth plays
  it, within about 2 dB of it for most sounds, with the open hi-hat 7 dB
  louder and the low tom 5 dB quieter, it sounded better. The other
  kits on the listening page keep the synthesised kit's balance.

### More instruments

About seventy instruments, drum kits and percussion sets, chosen by the
user and then by ear on listening pages (round by round, outside the
repository). Done, and recorded in `docs/instruments-plan.md`. Agreed:
- **An instrument is a sound source.** It is anything that arrives as a
  recording or as a fixed recipe of waveforms, whatever was done to it
  before it was recorded, so a distortion guitar or a recorded synth
  pad is an instrument. Processing is only what Otomo does to a sound
  while playing it, and belongs to the sound settings that come later.
  A sound setting such as distortion may later overlap a little with
  an instrument such as `distortion-guitar`; that is accepted, as a
  recording sounds better and MIDI imports get their own sound.
- **Three kinds of source.** Most instruments are MuseScore General's,
  as before. Some are made in code: plain waveforms layered and
  detuned, played live by the engine from a recipe in their
  description, and the NES-style 8-bit drums, rendered into recordings
  when they are prepared. `rock-guitar` is FreePats' Electric Guitar
  FSBS dist1 (CC0). Some percussion set sounds need other sources (see
  below).
- **No families in the game.** The instruments are listed without
  grouping in the instrument chooser, and their descriptions carry no
  family. The families below only organise this list.
- **Names and labels.** Names follow the rule in "Sounds": each name
  is its label in lowercase words with hyphens. The label is the name
  shown to players, in sentence case, as before. The General MIDI program is the one
  used for MIDI import and export, from 0. Where two instruments share
  a program, import picks the first listed.

  | Family | Label | Name | Program | Source |
  |---|---|---|---|---|
  | Keyboard | Piano | `piano` | 0 | MuseScore General (built) |
  | Keyboard | Electric piano | `electric-piano` | 5 | MuseScore General, the bright FM sound of the 1980s (built) |
  | Keyboard | Harpsichord | `harpsichord` | 6 | MuseScore General (built) |
  | Keyboard | Rock organ | `rock-organ` | 18 | MuseScore General (built) |
  | Keyboard | Pipe organ | `pipe-organ` | 19 | MuseScore General (built) |
  | Keyboard | Accordion | `accordion` | 21 | MuseScore General (built) |
  | Guitar | Classical guitar | `classical-guitar` | 24 | MuseScore General (built) |
  | Guitar | Acoustic guitar | `acoustic-guitar` | 25 | MuseScore General (built) |
  | Guitar | Jazz guitar | `jazz-guitar` | 26 | MuseScore General (built) |
  | Guitar | Clean guitar | `clean-guitar` | 27 | MuseScore General (built) |
  | Guitar | Overdriven guitar | `overdriven-guitar` | 29 | MuseScore General (built) |
  | Guitar | Distortion guitar | `distortion-guitar` | 30 | MuseScore General (built) |
  | Guitar | Rock guitar | `rock-guitar` | 30 | FreePats FSBS dist1, as power chords (built) |
  | Bass | Acoustic bass | `acoustic-bass` | 32 | MuseScore General (built) |
  | Bass | Electric bass | `electric-bass` | 33 | Code: a sawtooth and a pulse (built) |
  | Bass | Picked bass | `picked-bass` | 34 | MuseScore General (built) |
  | Bass | Slap bass | `slap-bass` | 36 | MuseScore General (built) |
  | Bass | Synth bass | `synth-bass` | 38 | MuseScore General, Synth Bass 1 (built) |
  | Strings | Violin | `violin` | 40 | MuseScore General (built) |
  | Strings | Cello | `cello` | 42 | MuseScore General (built) |
  | Strings | Contrabass | `contrabass` | 43 | MuseScore General, bowed (built) |
  | Strings | Harp | `harp` | 46 | MuseScore General (built) |
  | Brass | Trumpet | `trumpet` | 56 | MuseScore General (built) |
  | Brass | Trombone | `trombone` | 57 | MuseScore General (built) |
  | Brass | Tuba | `tuba` | 58 | MuseScore General (built) |
  | Brass | Muted trumpet | `muted-trumpet` | 59 | MuseScore General (built) |
  | Brass | French horn | `french-horn` | 60 | MuseScore General (built) |
  | Woodwind | Soprano sax | `soprano-sax` | 64 | MuseScore General (built) |
  | Woodwind | Alto sax | `alto-sax` | 65 | MuseScore General (built) |
  | Woodwind | Tenor sax | `tenor-sax` | 66 | MuseScore General (built) |
  | Woodwind | Oboe | `oboe` | 68 | MuseScore General (built) |
  | Woodwind | Bassoon | `bassoon` | 70 | MuseScore General (built) |
  | Woodwind | Clarinet | `clarinet` | 71 | MuseScore General (built) |
  | Woodwind | Piccolo | `piccolo` | 72 | MuseScore General (built) |
  | Woodwind | Flute | `flute` | 73 | MuseScore General (built) |
  | Ensemble | Strings | `strings` | 48 | MuseScore General (built) |
  | Ensemble | Pizzicato strings | `pizzicato-strings` | 45 | MuseScore General (built) |
  | Ensemble | Brass section | `brass-section` | 61 | MuseScore General (built) |
  | Ensemble | Choir | `choir` | 52 | MuseScore General (built) |
  | Ensemble | Orchestra hit | `orchestra-hit` | 55 | MuseScore General (built) |
  | Mallet percussion | Music box | `music-box` | 10 | MuseScore General (built) |
  | Mallet percussion | Vibraphone | `vibraphone` | 11 | MuseScore General (built) |
  | Mallet percussion | Marimba | `marimba` | 12 | MuseScore General (built) |
  | Mallet percussion | Timpani | `timpani` | 47 | MuseScore General (built) |
  | Mallet percussion | Steel drums | `steel-drums` | 114 | MuseScore General (built) |
  | Ethnic | Harmonica | `harmonica` | 22 | MuseScore General (built) |
  | Ethnic | Pan flute | `pan-flute` | 75 | MuseScore General (built) |
  | Ethnic | Shakuhachi | `shakuhachi` | 77 | MuseScore General (built) |
  | Ethnic | Ocarina | `ocarina` | 79 | MuseScore General (built) |
  | Ethnic | Banjo | `banjo` | 105 | MuseScore General (built) |
  | Ethnic | Shamisen | `shamisen` | 106 | MuseScore General (built) |
  | Ethnic | Koto | `koto` | 107 | MuseScore General (built) |
  | Synthesizer | Square lead | `square-lead` | 80 | Code: three square waves (built) |
  | Synthesizer | Sine wave synth | `sine-wave-synth` | 80 | Code: a sine wave (built) |
  | Synthesizer | Synth lead | `synth-lead` | 81 | Code: three sawtooths (built) |
  | Synthesizer | Supersaw | `supersaw` | 81 | Code: seven sawtooths (built) |
  | Synthesizer | 8-bit synth | `8-bit-synth` | 80 | Code: the NES pulse at 50% (built) |
  | Synthesizer | 8-bit synth bass | `8-bit-synth-bass` | 38 | Code: the NES triangle (built) |
  | Synthesizer | Synth bell | `synth-bell` | 88 | MuseScore General, Fantasia (built) |
  | Synthesizer | Synth pad | `synth-pad` | 89 | MuseScore General, Warm Pad (built) |

- **The code-made recipes,** as chosen by ear. Each oscillator starts
  with the note and ends 0.04 s after it, so the wave itself is heard.
  - `square-lead`: three square waves, one in tune and two at ±8
    cents at 70% of its level.
  - `synth-lead`: three sawtooths at −12, 0 and +12 cents, at equal
    levels.
  - `supersaw`: seven sawtooths at −15, −9.6, −3.1, 0, +2.9, +10.1 and
    +14.6 cents, the six outer ones at 30% of the middle one's level.
    The uneven spacing keeps their beating from settling into a
    regular wobble. It starts within 1 ms at 1.6 times its level and
    settles to it over about 0.08 s, which gives the attack its
    punch.
  - `8-bit-synth`: the NES pulse channel's wave at 50% width, starting
    and ending within about 1 ms.
  - `8-bit-synth-bass`: the NES triangle channel's wave, 32 steps of 4 bits,
    starting and ending within about 1 ms.
  - `sine-wave-synth`: a plain sine.
  - `electric-bass`: an electronic bass with a steady, buzzing tone,
    after MuseScore General's Bass & Lead, chosen by the user over the
    fingered bass it was. A sawtooth and a pulse of 38% width at 70%
    of its level, in tune and in step, so the sound does not move;
    softened above 2400 Hz as a two-pole filter would; rising over
    0.03 s, so the attack is soft. It is held, bending on a slide, and
    fades over 0.1 s when released. It was first built as a recording
    of each key made from the recipe, until step 3 played recipes live.
    Its General MIDI program stays 33, so a fingered bass in a MIDI file
    plays it. Darker versions, softened above 1200 and 600 Hz, a square
    wave, and MuseScore General's Synth Bass 2 to 4 and Bass & Lead
    were tried too. No song used the fingered bass, so none changes.
  - **How they are built** (step 3 of `docs/instruments-plan.md`). An
    instrument made in code has a recipe in its `instrument.json`
    (`synth`) in place of recordings, and the game plays it live with
    oscillators, so it needs no files. `js/synth.js` reads the recipe
    and makes each wave from its harmonics: the sound tool renders
    the same notes from them to set the level, and the game gives the
    same harmonics to its oscillators as a PeriodicWave. Rendered in
    the browser, the two agree within 0.2%. A wave leaves out the
    harmonics above half the sample rate, so high notes do not alias.
    A note rises over its attack with an eased curve: 4 ms for the
    leads and the sine, 1 ms for the supersaw and the 8-bit sounds,
    30 ms for the electric bass. Released, it falls from the level it
    has then, all but silent after 0.04 s, 1 ms for the 8-bit sounds
    and 0.1 s for the electric bass.
  - **Their copies start in step.** The detuned copies of the square
    lead, synth lead and supersaw beat against each other, so a held
    note swings in level, by up to about 13 dB for the square lead,
    and every note starts at the top of a swing. Starting the copies
    part way into their cycle (an oscillator's `phase`) measured
    shallower swings, as did detuning them unevenly, but the user
    preferred the copies in step by ear. The trial versions stay
    among the sound tool's candidates.
  - **Their level** is set as the recordings' is: notes every three
    semitones across the range rendered, each measured over its first
    second, one gain bringing the middle one to −20 LUFS, lowered if
    a peak would pass −1 dBFS. The supersaw's punch is in that first
    second, as a recording's attack is.
  - The sine wave synth sounded quiet to the user at first, as a pure
    tone is heard as quieter than its measured loudness. Trials 3, 6
    and 9 dB louder (`louder`) were tried, and the user kept it as it
    was.
  - **Their settings,** defaults of this step: all are held and bend
    on a slide. The leads, the sine and the 8-bit synth range from C3
    to C7; the 8-bit synth bass, like the electric bass, from E1 to G4.
    They are credited to Otomo under its MIT licence. Descriptions:
    "a synthesizer lead of square waves", "a pure, soft synthesizer
    tone", "a bright synthesizer lead of sawtooth waves", "a wide,
    rich synthesizer lead, as in dance music", "the square-wave lead
    of 1980s game consoles" and "the triangle-wave bass of 1980s game
    consoles". In a MIDI file, program 80 plays the square lead and
    81 the synth lead, the first of each in the table; 38 stays the
    synth bass.
  - Sound settings later may change these one instrument at a time,
    such as the 8-bit synth's pulse width: the user would like each
    instrument to have its own settings.
- **Rock guitar.** Power chords: each note plays the root, the fifth
  above and the octave, made at preparation time from FreePats' single
  distorted notes into one recording per note, so the engine plays it
  like any other instrument. General MIDI has no power-chord sound,
  and no free multisampled power chords with a clear licence and a
  wide range were found: Ax_Grinder's on Freesound are CC BY 3.0 but
  cover only D2 to F3 and need a login to download.
- **Two built instruments change.** `acoustic-bass`, labelled "Double
  bass" so it would not be read as an acoustic bass guitar, becomes
  "Acoustic bass" beside the bowed "Contrabass", as the user listed
  them; its description, "a plucked double bass, as in jazz", still
  says what it is. The drum kit `pop-kit`, labelled "Drum kit", becomes
  `pop-drums`, labelled "Pop drums", now that there are several kits.
  `pop-kit` is not kept as an old name: the game's users are still
  only developers, so the project's songs and tests change with it.
  Done in step 7 of `docs/instruments-plan.md`; the notes of earlier
  steps below name the kit `pop-kit`, as it was then. A player's own
  song that still names `pop-kit` plays on the default kit, which is
  the same kit, and says it did not know the name.
- **Drum kits.** Each has the ten sounds of a drums part, from
  MuseScore General unless said, with some sounds replaced:

  | Label | Name | Program | Kit | In place of |
  |---|---|---|---|---|
  | Pop drums | `pop-drums` | 0 | Standard (built, as `pop-kit`) | — |
  | Rock drums | `rock-drums` | 16 | Power | — |
  | Electronic drums | `electronic-drums` | 24 | Electronic | rim: ride |
  | Synth drums | `synth-drums` | 25 | TR-808 | rim: scratch |
  | Jazz drums | `jazz-drums` | 40 | Brush | rim: ride; Tom M and tambourine: brush swirl |
  | 8-bit drums | `8-bit-drums` | 0 | Code: NES noise | rim: a short hiss |

  - The scratch is the TR-808 kit's scratch push with its scratch pull
    starting 100 ms later, joined into one recording.
  - The brush swirl is on Tom M (group A) and the tambourine (group B),
    so it can be played by either hand and paired with any sound of
    the other group. Its snare is the brush kit's brushed hit.
  - The 8-bit drums are the NES noise channel: its 15-bit shift
    register at one of its 16 rates, with volume stepped down in 16
    steps. The tambourine is a sizzle, rate 0 for 0.25 s, chosen by
    ear over the short, metallic mode it first had and over rings and
    a double strike in that mode. The toms are 0.06 s shorter than
    first tuned, 0.2, 0.18 and 0.16 s, chosen by ear over 0.04 s
    shorter. The hiss is
    rate 2 for 0.1 s. Tuned by ear on the listening page; the
    implementation keeps those settings.
  - Each kit names its sounds in the text by the two-letter rule in
    "Percussion sets" below: ride `RD`, scratch `SC`, brush swirl `BW`
    and hiss `HS`.
  - **How a kit gives its sounds** (step 4 of
    `docs/instruments-plan.md`). A kit's `instrument.json` may give
    `buttons`, all ten, each with its `sound`, its two-letter `code`,
    its `name` (said for its button) and its General MIDI `note`;
    `slides`, the buttons a finger slides between; and `cuts`, for a
    sound the sounds it ends, as `{ "hihat": ["open-hihat"] }`. A kit
    that gives none has the built kit's: the toms slide and the closed
    hi-hat ends the open one, so `pop-kit` and every song are
    unchanged. `js/instrument-list.js` carries them, so the text and
    MIDI know each kit's sounds without fetching it. In the sound
    tool a kit's candidate gives only the buttons it changes. The
    unused button labels ("Tom L") were dropped. A sound may be on two
    buttons, one in each group, with one name; a name is one sound.
    A kit that is not loaded plays the built kit's synthesised sound
    for each button, as before. Defaults of this step:
    - The text reads a drums part's names by its kit, from its
      heading. A name another kit has is a mistake naming it: "RD is
      not in pop-kit: jazz-drums has it."
    - MIDI export writes each sound's note, and the kit's program on
      channel 10. Import plays a part on the kit whose program its
      channel 10 gives, else the default kit. A note a kit gives one
      of its sounds plays that sound; otherwise the nearest sound it
      has, as before (a mid tom on a kit with none plays the nearest
      tom, a ride the cymbal), or it is dropped. A sound on two
      buttons plays on its first, 1 to 9 then 0, or its other where
      another sound of that group plays at the same moment.
  - **Building the kits** (step 5). Each MuseScore General kit keeps
    its own balance between its sounds, as the built kit does, and
    the 8-bit drums take the built kit's levels by the tool's drum
    rule. Defaults of this step:
    - Every kit is brought to the built kit's loudness, measured over
      one hit of each sound in turn, as pitched instruments are all
      brought to one loudness. Without it the kits were 1 to 3 LU
      louder than `pop-kit`, the synth drums 8 (the TR-808's long
      kick sets its balance) and the 8-bit drums 15, as noise is as
      loud as it can be for its peak; the listening page played them
      at about a third. `pop-kit` is already there and is unchanged.
    - A kit's hits are pitched as a synth plays them: by the key's
      distance from its sample's root, times the zone's scale tuning,
      and by the zone's tune. Before, each played its sample as
      recorded, so the electronic kit's three toms, one sample on
      every tom key, sounded alike, which the user heard; they are now
      7 semitones apart as MuseScore General has them. The TR-808's
      toms take their tunings (−30, −180 and +100 cents), and
      `pop-kit`'s kick, snare and toms move by their 3 to 5 cents.
    - The jazz drums' toms slide but their brush swirl: buttons 1
      and 3.
    - The jazz drums' brush swirl is not MuseScore General's, a
      brushed hit that dies away, but a brush stirred on a snare with
      no impact, from Unruly Drums (Karoryfer, CC0): its 13-inch
      snare's moderate stir, top microphone, chosen by ear over
      longer, softer and unsteadied versions. Each of its four takes
      gives a hit: the steadiest stretch of the take, held at its
      median level and its tone above 2 kHz kept, faded in over
      0.04 s and out over 0.4 s, 0.44 s in all, each take as loud as
      MuseScore General's swirl was in the kit (−35.8 LUFS).
    - MuseScore General's Room kit is the Standard kit's samples,
      balanced for a room, with its own kick, so the rock drums
      sounded close to the pop drums. By ear the user chose its Power
      kit (program 16), with its own kick, snare and toms, so the rock
      drums' program in MIDI is 16, as in GS and General MIDI 2.
    - The 8-bit drums are rendered by `tools/nes-noise.js` as the
      listening page played them, at the built kit's levels, which
      the user chose by ear over every sound at the same peak, as that
      page had them.
- **Percussion sets.** Instruments for drums parts like the kits. Each
  keeps the ten buttons, the two groups (A is buttons 1 to 4, 9 and 0,
  B is 5 to 8), pairs and timing-only scoring, and places its sounds
  by its own layout. The layouts follow the kit's hand roles: button 5
  the main deep sound, 6 the main sharp one, 4 the steady time-keeper,
  and the thumbs accents and ringing sounds. A sound stays in the group
  the user gave it. The same sound on two buttons, one in each group,
  is written with the same name, its line telling them apart.

  | Set | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 0 |
  |---|---|---|---|---|---|---|---|---|---|---|
  | Orchestral percussion (`orchestral-percussion`) | Gong `GO` | Tambourine, shaken `TS` | Tambourine `TB` | Snare `SD` | Bass drum `BD` | Snare `SD` | Snare roll `SR` | Triangle, open `TO` | Cymbal roll `CR` | Cymbal `CY` |
  | Bongo set (`bongo-set`) | Hand clap `CP` | Claves `CV` | Tambourine `TB` | Cabasa `CA` | Bongo, low `LB` | Bongo, high `HB` | Triangle, muted `TM` | Triangle, open `TO` | Timbale, low `LI` | Timbale, high `HI` |
  | Conga set (`conga-set`) | Finger snap `FS` | Sleigh bells `SB` | Cowbell `CB` | Tube shaker `SH` | Conga, low `LC` | Conga, middle `MC` | Conga, high `HC` | Vibraslap `VS` | Wood block, low `LW` | Wood block, high `HW` |
  | Taiko set (`taiko-set`) | Hyoshigi `HY` | Shime-daiko `SM` | Ka `KA` | Don `DN` | Don `DN` | Ka `KA` | Tambourine `TB` | Gong, Chinese `GC` | Tsuzumi, low `LZ` | Tsuzumi, high `HZ` |

  - Don is the taiko struck in the middle, a deep sound, and ka its rim,
    a sharp one. Both hands play don with the index finger and ka with
    the middle finger, mirrored, which breaks the rising pitch within
    group A on purpose. Each set may order its sounds as is easiest to
    play.
  - Sliding: across the bongos (5 and 6) and the congas (5 to 7). None
    in the other two sets.
  - Cutting off, as the closed hi-hat cuts the open: a cymbal ends a
    cymbal roll, a snare ends a snare roll, and the muted triangle
    ends the open one.
  - Rolls, the shaken tambourine and the cymbal roll are fixed-length
    recordings, the same length at any tempo.
  - Two-letter names: the same kind of sound has the same name in
    every kit and set, and different sounds never share one. A drum in
    a family of pitches is named as the toms are, its pitch first, so
    `LB` is the low bongo. The triangles follow General MIDI's mute and
    open triangle, the timbales take `I` since `T` means tom, and the
    Chinese gong `GC` is kept apart from the orchestral `GO`.
  - Changing a part between a kit and a set means rewriting its names
    in the text; the JSON keeps button numbers and does not change.
  - Sources: General MIDI has most of the orchestral, bongo and conga
    sounds, so MuseScore General first. General MIDI has no shaken
    tambourine, gong, cymbal roll, finger snap, tube shaker or sleigh
    bells, only two open congas, and only one taiko sound.
    MuseScore General may have some as Roland GS extras, as it has the
    TR-808 scratches, and a middle conga may be a tuned one. The rest
    need other CC0, MIT or CC BY sources (VSCO 2 CE has orchestral
    percussion), found before each set is built.
  - **Building the sets** (step 6). The sources found, reported
    before building:
    - MuseScore General has, beyond General MIDI, Roland GS's sleigh
      bells (83), small shaker (82), castanets and two taiko hits
      (86, 87); an orchestra kit (bank 128, program 48) with
      orchestral snare, bass drum and clash cymbals; marching
      cymbals with a roll; and a melodic taiko drum.
    - VCSL (CC0) has the gongs, a shaken tambourine, snare rolls,
      suspended cymbal rolls, sleigh bells, shakers, bongos, and
      three congas: quinto, conga and tumba.
    - Body percussion (D. Smolken, CC0, sfzinstruments) has finger
      snaps.
    - No source under CC0, MIT or CC BY has a shime-daiko, ka,
      tsuzumi or hyoshigi. SCC Taiko Drums is CC BY-SA. The user
      chose to build the other three sets first.
  - The orchestral set is MuseScore General's orchestra kit, with
    VCSL's gong (6 s, faded over its last 2 s), shaken tambourine,
    snare roll (1.5 s, faded over its last 0.3 s, chosen by ear over
    2 s and 1.2 s) and a suspended cymbal roll that swells (4 s).
    The bongo set is all MuseScore General's standard kit. The conga
    set is its standard kit with VCSL's three congas and a body
    percussion finger snap.
  - A set's own sounds keep MuseScore General's balance, the loudest
    peaking at the limit before the set is brought to the kits'
    loudness. A borrowed sound peaks at a share of the lead, the
    set's deep sound on button 5 (the conga set's, being borrowed,
    leads by the cowbell), first set by estimate and then by ear.
    The taiko set was then built with stand-ins, at the user's
    choice: MuseScore General's long taiko hit for don, its rim tap
    for ka (chosen by ear over its sticks), its claves for the
    hyoshigi, its short taiko hit for the shime-daiko (chosen by ear
    over its melodic taiko drum an octave up), and VCSL's large and
    small frame drums for the tsuzumi. Its Chinese gong is MuseScore
    General's china cymbal (6 s, faded over its last 2 s), 3 dB below
    its place, chosen by ear over VCSL's gongs, alone or mixed with
    the cymbal, and over 5 dB lower. Real recordings may replace them later. Its notes, as General MIDI
    has no taiko: hyoshigi 75, shime-daiko 65, ka 37, don 35, Chinese
    gong 52, tsuzumi 61 and 60.
    The conga set's sleigh bells and vibraslap are 6 dB below their
    place in MuseScore General's balance, chosen by ear over 3 dB.
  - MIDI notes follow General MIDI, or the nearest: the gong 52
    (Chinese cymbal), the shaken tambourine and tube shaker 82
    (Roland GS's shaker), the snare roll 40, the cymbal roll 57, the
    finger snap 39 (hand clap), the sleigh bells 83, and the congas
    64, 63 and 62.
- **Count-in.** The count-in's clicks, and the click when recording a
  phrase against a fixed tempo, are drumsticks clicked together, as a
  band counts in, in place of the synthesised beep. The user chose by
  ear MuseScore General's marching snare stick click (bank 128,
  program 56, key 55) over its kit's sticks (key 31); no other source
  under CC0, MIT or CC BY has sticks clicked together. It is as loud
  as the beep was (−30.7 LUFS, one hit in a second of silence). It is
  in `sounds/count-in/`, described as a `click` of its hits, and is no
  part's instrument, so it is not in `js/instrument-list.js`. The game
  loads it with the first song and keeps it; the composition page
  loads it when its audio starts. Until it is loaded, or if it cannot
  be, the count is the beep, as before.
- **The sound tool's four gaps** (step 1 of
  `docs/instruments-plan.md`). Decided while building them:
  - Every MuseScore General instrument, fading, held or a kit, is
    prepared as a synth plays it: its zones' loops written out to its
    length and their volume envelope applied (generators 33 to 40), so
    that all are prepared alike. MuseScore General's piano, basses and
    kit loop their zones too, so the seven built instruments change
    with it, which the user agreed to, to keep the processing the same
    for every instrument. The user compared each with it as first built
    on the listening page, and `sounds/` was prepared again.
  - Held instruments keep both sides of a stereo pair, mixed to mono
    as fading ones always were, each side's loop written out and the
    mix looped afresh. Of the built instruments only the strings have
    pairs.
  - The SoundFont's modulators are read, and those that change the
    volume envelope (generators 33 to 40) are applied at the game's
    velocity, 102, and each note's key, as FluidSynth plays them. The
    strings' velocity shortens its 0.3 s attack to 0.05 s, as
    MuseScore plays it: the 0.3 s swell the user turned down earlier
    had come back with the envelope. It also makes the trumpet's
    attack 14 ms and the pop kit's hi-hat ring 0.4 s rather than
    0.26 s. The other modulators, such as those of the filter and
    attenuation, were not applied at first, nor the filter itself.
  - Then every other setting was aligned with MuseScore General as
    MuseScore plays it, with FluidSynth: the low-pass filter (cutoff,
    resonance, its modulation envelope and LFO), vibrato and tremolo,
    every modulator that reaches them or the attenuation, and
    FluidSynth's default modulators (velocity to loudness and to the
    filter's cutoff). All are applied when the instrument is prepared,
    at one velocity, so a softer note is a quieter copy of the same
    sound, not a darker one, and the game plays the same voices as
    before. That velocity was the game's, 102, at first, and is now
    80, as MuseScore plays a note with no dynamic (mf), which the user
    chose. At 80 each instrument is about 3.5 dB quieter, which the
    tool's loudness evens out, and darker: the piano's filter opens to
    about 1.6 kHz rather than 5.4 kHz, the trumpet's to 5.4 rather than
    10.7 kHz. Other sources are still chosen at 102. A held note's loop is a whole number of its LFO's cycles,
    so its wobble carries on through it.
  - Each zone's own recording is kept, rather than one every three
    semitones: the piano has 40, not 29. A layered preset, made key by
    key, and other sources still keep one every three semitones.
  - Each of those recordings plays the keys MuseScore General's author
    gave it, as the user chose, rather than the keys it is nearest:
    before, 7 to 45% of an instrument's keys played a neighbouring
    recording, the double bass's 18 of 40. A recording's description
    may name its keys (`keys`, its lowest and highest); the game plays
    a note on the recording whose keys include it, or else the
    nearest, as before. A bend keeps the sounding recording within
    three semitones, as before.
  - Notes are not cut to a fixed length: a fading note lasts until it
    has fallen 50 dB below its peak. A SoundFont note that settles at
    its sustain level instead, as the distortion guitar does at 42 dB
    below its peak, loops from when it has settled. Only one that
    never fades or settles is cut, at 60 s, which the tool reports.
  - Each recording fades on release in MuseScore General's time, read
    from its zones with their modulators, and kept in the recording's
    description (`release`); the instrument's `release` is the
    typical one, for recordings without their own. The piano's runs
    from 1.4 s in the bass to 0.8 s at D♯6, and from 26 s to 7.5 s
    above, where a piano has no dampers. A release falls steadily in
    dB, by 100 dB over its time, as a SoundFont's does, in place of the
    game's earlier fade.
  - The piano stays mono, and dynamics stay a matter of loudness, as
    the user chose: MuseScore General's second set of piano recordings
    for loud notes and a filter applied live were left out, as they
    would double the piano's size and memory. Reverb and chorus
    amounts belong with the sound settings.
  - The cost is in size: the seven instruments grew from 4.4 MB to
    10.6 MB, and from about 47 MB to 110 MB of memory once decoded, the
    piano from 2.6 to 6.1 MB and 27 to 65 MB, as its low notes now ring
    for up to 22 s. The game loads only a song's own instruments, and
    plays no more voices or audio nodes than before.
  - The user heard breaks in the flute's, trumpet's and synth bell's
    held notes. The flute's and trumpet's loops began in the recorded
    opening, before the SoundFont's own loop, and their crossfade
    reached back into the attack, so each repeat blurred. A SoundFont
    note now loops only after its layers' own loops have begun, with
    room for the crossfade, after it has settled, also before the
    crossfade (the trumpet's filter sweep takes 2.8 s, so its loops
    start at 3.0 s), and after any LFO has begun. When all its layers
    repeat loops of one length, as the flute's and trumpet's do, its
    loop is a whole number of them, the number that comes nearest a
    whole number of the LFO's cycles, so it joins exactly. Its
    crossfade keeps the amplitude even rather than the power, as the
    two ends are the same wave: equal power swelled the trumpet by
    3 dB at each repeat, which the user heard. The
    strings' two sides loop at different lengths, so theirs is still
    found in the sound.
  - The synth bell first faded, as MuseScore General's Fantasia dies
    away even while held: looping it whole made it jump back up by
    about 10 dB at each repeat. The user then wanted it held, a
    departure from the plan, and chose, by ear over Bowed Glass (92),
    Fantasia with its pad held: its sawstack layers hold their level
    rather than fading over 25 s (`holdLayers`), as MuseScore
    General's own pads hold the same recordings, and its two bells
    ring out over the pad as before. A layer that dies away beside
    lasting ones is let fall 40 dB before the note loops, about 8 s
    in, and the loop is a whole number of the pad's own. Short notes
    sound as before. It is held again, and bends on a slide.
  - The synth bell's held sound was then about 9 dB quieter than other
    held instruments, which the user heard. Fantasia passes its pad
    through a low-pass filter that opens as a note starts, to about
    680 Hz, and closes over 1.2 s, to about 290 Hz, so from about C5
    up the pad fell 10 to 17 dB once the bell had faded, while its
    level was set by its first second. The user chose, over the filter
    closing halfway, the pad's filter held open (`filterSustain`):
    held at C5 it is −21.4 dB rather than −29.1, at C6 −25.2 rather
    than −35.0, and the pad keeps the brighter tone it starts with.
  - The synth bell's notes then rang over the next ones, which the
    user heard: it faded on release over its Synth Bell layer's 5 s,
    still audible about 2 s after a note ended. The user chose, over
    2.5 s and over its two bells 3 or 6 dB louder against the pad
    (`layerLevels`) for a stronger attack, a release of 1.5 s alone
    (`releaseTime`), audible about 0.3 s after a note ends. Its
    recordings are unchanged, so held notes and the balance with other
    instruments are as before. Louder bells would have raised the
    strike by 1 to 4 dB, the whole then lowered by 0.6 or 1.9 dB to
    keep its first second at the shared loudness, held notes with it.
  - The sound tool reports a loop whose level changes by more than
    2 dB from its start to its end, or whose end is more than 15%
    brighter or duller than its start. A loop that repeats its
    layers' own loops exactly is instead reported if the two stretches
    its crossfade blends differ by more than 0.5 dB, as the level
    changing across it, such as the synth bell's pad swelling as its
    sawtooths beat, is the sound's own. It reports 9 of the strings' 15
    notes, as their two sides loop at different lengths and drift
    against each other in the mono mix. A trial that searched for
    better loops helped some notes and harmed others, and the user
    heard no jumps in the strings as they are, so they stay as they
    are and the reports are left as information.
  - A layered preset (`layers`) is prepared key by key, as a synth
    plays it: the recording's note is the key, and every layer is
    pitched from its own root and tuning to it, with its own envelope,
    then looped by the usual steady-part rule. Fantasia's first layer
    has one root for the whole keyboard, so taking the first layer's
    root, as for other presets, gave one recording.
  - A candidate's pitch check may only warn or be skipped
    (`pitchCheck`), with its reason beside the candidate, printed when
    it is prepared.
  - Joined recordings (`join`): a power chord's fifth and octave are
    taken from the keys that far above the root's recording and
    pitched to fit; a kit's sound joins keys, each starting at its own
    offset. A power chord measures an octave low, as a root and its
    fifth repeat together an octave below the root, so the rock
    guitar's check is skipped; each note was measured alone instead.
- **The MuseScore General instruments** (step 2 of
  `docs/instruments-plan.md`). The 44 pitched instruments whose source
  is MuseScore General are candidates, each its preset prepared as
  MuseScore plays it, on a listening page with a group per family.
  The plan's defaults were used:
  - Ranges are each instrument's usual range, cut to what its samples
    cover; descriptions are one line in everyday words.
  - Held or fading as the plan lists them. The pan flute, shakuhachi
    and ocarina are winds, so held. A held instrument bends on a slide
    and a fading one starts afresh.
  - The balance was checked across every instrument. Each one's
    typical note is within about 1 dB of the −20 LUFS target over its
    first second, except the shamisen, koto and timpani, which their
    peaks hold 1 to 3 dB below. Over the first 0.4 s plucked and struck
    instruments start louder and bowed or swelling ones softer, the
    synth pad most of all, as their sounds do; the song's mixer can
    make up for it. Within an instrument, notes keep MuseScore
    General's own balance, though some are uneven: the vibraphone is
    about 10 dB quieter from A5 up than to F#5, the piano's G#5
    recording is about 7 dB below its neighbours, the trombone's and
    banjo's lowest recordings are 5 to 6 dB below the next, and the
    classical guitar, harp, electric piano and synth bell grow quieter
    towards the top. The user chose to keep MuseScore General's
    balance for now; any of these can later be evened out recording
    by recording.
  - The marimba, timpani and steel drums roll when held, by the
    user's choice, though the plan had them fading. MuseScore General
    has no rolls for them, so the sound tool makes one (`roll`, see
    `rollNote`): a held note starts with its strike, as before, and
    from a set time the strike repeats, each cut short and faded,
    rising over a quarter second or so until the roll is 4 dB
    quieter than the strike's first quarter second. Each strike is
    off its beat by up to a tenth of the gap and off its level by up
    to 1.5 dB, and every other one is 0.5 dB softer, as two hands
    are. The variations repeat every 2 s, so the roll repeats exactly
    and loops with an equal-gain crossfade. On release the roll
    stops, its last strikes ringing over the roll's own release. A
    shorter note sounds as it did, a single strike, and a slide starts
    afresh.
    - Set by ear: the marimba rolls from 0.42 s at 11 strikes a
      second, each ringing 0.6 s, released over 0.5 s; the timpani
      from 0.6 s at 13, ringing 1 s, released over 0.8 s; the steel
      drums from 0.4 s at 11, ringing 0.5 s, released over 0.4 s.
    - They are made key by key every 3 semitones (`layers`), the strike
      pitched to each key before it rolls, as the game pitching one
      recording across many keys would speed up or slow down its roll
      too: by up to 2.67 times on the timpani's two recordings. Now a
      roll is pitched by at most 1.5 semitones, its timing by at most
      9%. Together they are 2.4 MB.
    - The timpani's low notes come out up to 4.5 dB quieter than
      MuseScore General's balance, as their peaks hold them back.
    - The listening page moves a held note or slide by octaves into
      each candidate's range, as one far outside it was heard several
      times too fast, and its picker shows the selected candidate's
      note.
  - The overdriven, distortion and rock guitars are held, by the
    user's choice, though the plan had all guitars fading: their
    distortion sustains a note for as long as it is played. So they
    loop while held and bend on a slide. Held as MuseScore General
    plays them, they would fall to its sustain level, 16 dB down for
    the overdriven guitar and 42 for the distortion guitar, and the
    rock guitar's recordings die away. Compared by ear on trial copies,
    they are held at full level instead:
    - The two MuseScore General guitars hold their envelope at full
      level (`holdLayers`), as the synth bell's pad does. They still
      fall 3 to 10 dB as the recorded string decays before the
      SoundFont's loop. The overdriven guitar's fall, 8 to 10 dB from
      about E4 up, left its held notes about 9 dB quieter than other
      held instruments, which the user heard, so it too is evened
      out from 0.3 s with a 1 s crossfade, chosen by ear over 0.5 s.
    - The distortion guitar's level falls only 2 to 3 dB, but its
      lower recordings dull for seconds: on D3 the part above 2 kHz
      falls from −7.5 to −36 dB of the whole by 4 s, where the
      SoundFont's loops begin, which the user heard as its volume
      dropping. Looping early, from 1.3 s with a 1 s crossfade, as the
      rock guitar does (`loopEarly`), made the tone pulse at each
      repeat, by up to 9 dB, as it still dulled across the loop, and
      later or longer loops pulsed more. So its tone is kept as it is
      at 0.3 s (`evenTone`): the sound is split at 2 kHz and the upper
      part raised as it dulls, by at most 48 dB, until the SoundFont's
      own loops, which repeat exactly, so nothing pulses: within a
      repeat its level moves 0.2 dB and its tone under 1 dB. Its level
      is kept from 0.3 s too. Chosen by ear over a split at 1 kHz and
      over crossfaded early loops. It keeps the brighter tone of a
      note's start, and the pitch check, misled by E2's raised upper
      part, only warns.
    - The overdriven guitar's tone dulled the same way, on D3 from
      −4.6 to −27.6 dB above 2 kHz over 8 s, as its loops begin only
      about 11 s in. At the user's request it is kept the same way:
      its level and its tone above 2 kHz from 0.3 s, by at most 48 dB,
      to the SoundFont's own loops. Over 8 s its tone now moves 3 to
      4 dB, and within a repeat under 1 dB.
    - The user then heard the overdriven guitar swell as a note
      settled. Its level held, but in most of its recordings the
      fundamental sags after the pick's attack, by up to 12 dB at 0.1
      to 0.6 s, and fills in by about 1.4 s, so a note starts thin.
      Its body, below 1.5 times each note's pitch, is now kept at its
      share from the start, raised by at most 12 dB where it sags
      (`evenBody`), before its tone is kept: the sag is 2 to 5 dB on
      most notes. Chosen by ear over the tone kept alone. Just above
      the body, 400 Hz to 1 kHz on D♯4, the sound still grows about
      6 dB over the first 1.5 s, as in the recording.
    - At the user's request the distortion guitar's body is kept the
      same way, before its tone: its sag after the attack, up to 9 or
      10 dB on D3, B3 and B4, is now 5 dB or less.
    - The user then asked for the rock guitar's held notes to waver
      less. Its loop's 1 s crossfade blends one chord partly in step
      with itself, which dips the level by up to 5 dB at each 2 s
      repeat, and its tone dulls a little across the loop. A trial
      kept the crossfade at the level of the two stretches it blends
      (`levelFade`) and the tone above 2 kHz from 0.3 s: at each repeat
      the level moved 0.2 to 0.6 dB rather than 0.9 to 4.9, and the
      tone 1 to 4 dB rather than 2 to 6.5. By ear the user preferred
      the rock guitar as it was, which is kept; the trial stays among
      the sound tool's candidates.
    - The rock guitar's fall is evened out from 0.3 s (`evenOut`),
      raising it by at most 24 dB so that noise is not brought up. Its
      loop starts a second later, once the pick's attack is over, and
      is crossfaded over 1 s rather than 0.12 s, as its tone still
      dulls a little across the loop and a short crossfade made the
      seam audible.
    - A held note is fetched as far as its loop needs, and one that
      settles far below its peak keeps its sound to its loop's end.
  - The electric piano, cello, music box and harmonica have layers at
    different roots, so they are made key by key (`layers`). The
    cello's bow attack is a layer that does not loop: a held note
    loops once it has ended, as one that dies away beside lasting
    layers does.
  - The music box's octave layer sounds just after its strike, because
    its sample begins with 49 ms of silence. Pitched along with the
    sample, that gap halved with each octave up, and jumped from 22 ms
    to 70 ms where the layer changes from F#5 to D#7. In the game it ran
    from 23 to 74 ms. The silence is now cut and the layer starts a
    fixed 49 ms after the note (`leadDelay`), its envelope running from
    the note as before. Each key is its own recording (`step`), 37
    rather than 13, about 690 KB rather than 230, so that the game does
    not pitch the gap either.
  - Some recordings measure an octave off, though MuseScore General
    maps them as MuseScore plays them: the rock and pipe organs' lowest
    drawbar or stop sounds an octave below the note, low or breathy
    notes of the contrabass, harp, saxophones, bassoon and shamisen
    have a weak fundamental, the steel pan's octave partial is
    stronger, and a slap's click misleads the measure. Their check
    only warns, and they are kept for the user to judge by ear. The
    orchestra hit, a chord, and the timpani have no one pitch to
    measure, so their check is skipped.
  - On the listening page a song's passage moves by octaves into the
    instrument's range, such as the piccolo two octaves up.
  - Together they are about 41 MB, the largest the saxophones and the
    jazz guitar at about 3 MB each.

### The songs arranged again for the new instruments

Done. Each part has an instrument of its own, so each player can hear
their own part, and each song has an easy part, such as a bass line or
percussion, for a beginner. Agreed by listening to drafts:
- The songs keep their lengths, since the built-in songs should be
  short and easy to play casually. Longer drafts (two verses of Ode to
  Joy, the Rondo's theme twice, the Minuet's repeats, three choruses
  of Saints) were tried and set aside.
- Whether the original has drums no longer decides whether a song
  has percussion.
- **Ode to Joy**, as Beethoven's orchestra: the flute on the tune an
  octave higher, so it stays in the flute's range (its lowest note,
  B3, was above the tune's A3), a bassoon countermelody, the choir
  joining at bar 9 with a harmony under the tune, strings chords,
  a contrabass and timpani on D and A. The first half is quiet,
  the second the full orchestra, and it slows over the last two
  bars. The choir on the tune, with a horn on its harmony, was
  tried; the flute was preferred.
- **Rondo alla Turca**, as the piano with the Turkish band Mozart
  imitated: the piano on the tune; the left hand's off-beat chords
  on pizzicato strings, a chord part; its bass notes on a bassoon,
  a note on each beat; and orchestral percussion, light in the first
  phrase (bass drum and triangle), then with tambourine and cymbals,
  the snare on the left hand in the C major section.
- **Minuet in G**, as a baroque group: the violin on the tune, the
  oboe on the middle line, the cello on the bass line, and a
  harpsichord chord part (new), a chord a beat, at a mix volume of
  0.75 as it sounded a little loud. The tune, middle line and bass
  are unchanged.
- **When the Saints Go Marching In**, as a New Orleans jazz band:
  the trumpet on the tune, a clarinet filling around it, a trombone
  with long notes and runs under it, a banjo chord part on every
  beat, a tuba, and the pop drums. The second time through is louder
  and faster, as before, with the trumpet's own fills and the
  clarinet higher. Straight eighths were preferred to a swung draft.
- A part's scale positions are the tool's choices, written out in
  the text. The Rondo's bassoon shifts at bars 18 and 22, where the
  C major section and its second phrase begin.
- Volume changes and mix volumes are chosen so that they survive a
  MIDI round trip, which keeps them to steps of 1/127: the strings'
  quiet half is 70, not 65.

### Parts named by their instruments

Done, after the setup screen and lobby were redesigned, and recorded in
`docs/part-labels-plan.md`. It changed the song format, the text notation,
MIDI import and export and the composition page. Agreed:
- Parts have no names. The format and the text drop them, and a file
  that still has one is accepted and the name ignored, so that existing
  `.otomo` files keep working.
- A part is shown by its instrument's common name, from a display name
  added to each instrument's description and written into
  `js/instrument-list.js` with the rest: Piano, Strings, Flute, Trumpet,
  Electric bass, Double bass (`acoustic-bass`, which could be read as an
  acoustic bass guitar) and Drum kit (`pop-kit`), later Acoustic bass
  and Pop drums (`pop-drums`) (see "More instruments"). Where several parts
  play the same instrument, each is numbered from 1 in the song's
  order, the melody included: Piano 1, Piano 2 and Piano 3. A part
  whose instrument the game does not know shows the instrument it
  plays instead.
- The song's writer marks at most one scale part as the melody. With
  none marked, no part is called the melody. The line under the parts
  then says "The melody, on the notes of a scale." for it. The project's
  songs mark the parts that were named Melody.
- The new label is used wherever a part's name was: the part buttons,
  the play screen and its score, the lobby's players list during a song,
  the composition page's part list, roll and mixer, the converter's
  report and the track names of exported MIDI files. Messages about a
  part number it, as "Part 2", beside the line. The composition page
  keeps mute and solo by each part's place in the song, and its mixer
  shows the label alone.
- The text writes the instrument in the part's heading, `part: flute`,
  with `, melody` after it for the melody, and no `sound:` line (see
  "Composition tool"). `tools/midi-to-song.js` takes `--part
  "2:scale:flute"` and `--melody 2`.
- A song played on one instrument loses the names that said which part
  is the bass line, as in Minuet in G's Piano 1, 2 and 3. This was
  accepted. (The Minuet's parts were later given instruments of their
  own; see "The songs arranged again for the new instruments".)

### A footer with the source and the credits

One centred line of small, muted text, quieter than the hints and clearly
apart from the game's buttons: "© 2026 iOnStage · v1.0.0 · Source on
GitHub · Credits", with the version as "The version in the game" says.
- The copyright notice matches `LICENSE`, and changes only with it.
- "Source on GitHub" links to the repository
  (github.com/ionstage/otomo).
- "Credits" links to `CREDITS.md` at the repository's root, shown on
  its GitHub page, since GitHub Pages would serve it as plain Markdown
  text. It has two sections. Code names the third-party libraries
  (jsQR, Nayuki's QR Code generator, TensorFlow.js and Basic Pitch with
  its model), each with its author, link and licence, while
  `js/vendor/README.md` keeps their technical details. Sounds says the
  sounds come from the works in `sounds/ATTRIBUTION.md` and links to
  it. That list stays as `tools/prepare-sounds.js` writes it, so
  nothing is copied that could drift.
- Both links open in a new tab.
- It replaces the sounds plan's credits link beside the song list.
- It sits at the end of each page's content, not fixed to the bottom
  of the screen, where it would take room from the controls on phones:
  on the setup screen after "Song writer", so also below the host's
  lobby; on the guest's screen after the Leave button; and on the
  composition page at the very end. A song plays on its own screen, so
  the footer is out of sight while playing.

### Release 1.0.0

Done: the version tag `v1.0.0` was pushed on 21 December 2026. The game
was complete enough to be called a release, a milestone in its
development. Development continues after it, and from then on each
change is made on a branch rather than straight on `main`.
Added for it:
- **An icon.** Four short horizontal bars stepping up to the right, like
  notes in the roll playing a rising tune, in buttons 1, 3, 4 and 6's
  colours (red at the bottom, then yellow, green and blue), on a soft
  round disc a shade darker than the game's cream (`#e6e2d6`), on a cream
  square with rounded corners. It was chosen by eye from drafts that
  also tried notes, an octopus and an 8 inside an O. It is drawn as SVG
  in a 64-unit square: the bars are 10 units long and 5.5 thick with
  round ends, 8 units apart, each 5.5 units further right than the one
  below. The browser tab takes the SVG, and a home screen a 180-pixel
  PNG of it on a square without rounded corners, since the system
  rounds them itself. Both pages use it.
- **A description** of the game in each page's `<meta name="description">`,
  so a shared link shows a line of text: "A cooperative music game for
  the browser. Play a song together, each on your own part, with eight
  buttons."
- **A README** at the repository's root, in English: what Otomo is and
  a link to play it, how to play alone and together, how to run it and
  its tests, the licence and the credits, and that the camera and
  microphone are used only on the device.
- **The repository's description** on GitHub, the same line as the
  pages' description.

### The version in the game

The game shows its version, so that a report of a problem can say which
one it was:
- The version, such as `1.0.0`, is in a small module, `js/version.js`,
  and nowhere else in the code. It is changed by hand on the branch that
  prepares a release, before the tag. A test checks that it is in the
  form MAJOR.MINOR.PATCH.
- The footer on every screen that has one (the setup screen, the
  guest's screen and the composition page) shows it as "v1.0.0", after
  the copyright notice: "© 2026 iOnStage · v1.0.0 · Source on GitHub ·
  Credits". The pages fill it in from `js/version.js`, so the number is
  not written in the HTML. It links to that version's GitHub Release
  (github.com/ionstage/otomo/releases/tag/v1.0.0), in a new tab, styled
  like the footer's other links.
- Between releases the published game shows the last release's version,
  with any changes merged since.

### Instruments tuned by their measured pitch

The user heard the alto sax slightly out of tune with the other
instruments, most around F#4. Measured, its recordings sounded up to
11 cents from the pitch their SoundFont tuning gave, and the flute's
up to 11 the other way: at F#4, where both play their G4 recording a
semitone lower, they were 12 cents apart. A comparison page that played
both with the stored and the measured tunings made the difference
clear. Agreed:
- **A recording's tuning is its measured pitch.** `tools/prepare-sounds.js`
  measures each pitched recording over its steady part, its loop or,
  played once, from 0.15 s to 1.5 s, every 0.1 s, and writes the tuning
  that plays it at its note (`measureTuning` in `tools/sound-prep.js`),
  in place of its source's. The game plays it as before, so only the
  descriptions change, not the recordings.
- **Only a steady pitch tunes it.** A recording keeps its source's
  tuning, with a warning, when its pitch was measured fewer than three
  times within 0.4 semitones of where it should sound, or when the
  readings lie more than 10 cents apart, as a choir, a pad, a marimba's
  low bars or a pizzicato does. One whose pitch check is skipped (the
  bells, the timpani, the rock guitar's chords, the orchestra hit) or
  above C7 keeps its source's too.
- **The piano keeps its source's tuning** (`sourceTuning`, with its
  reason). Its treble measured progressively flatter than its tuning,
  to 89 cents at B7, which is mostly the stretch a piano is tuned with,
  sharper towards the top, its strings' overtones misleading the
  measure; its middle and low notes already matched.
- Of the 53 sampled pitched instruments, 47 changed, most by up to 5
  cents, some by 10 to 19 (the bassoon, the cello, the pizzicato
  strings, the synth pad, the pipe organ, the alto sax and the flute).
  65 recordings keep their source's tuning. Drum kits and the
  instruments made in code are not changed.

### Release 1.0.1

A patch release, the version tag `v1.0.1`, gathering the fixes and
small adjustments merged since 1.0.0, all recorded above or beside
what they change:
- The game's version shown in every footer (see "The version in the
  game").
- Held buttons released when the screen turns.
- The composition page's preview started afresh when a file is opened.
- The music box's octave sounding a fixed 49 ms after its strike.
- The instruments tuned by their measured pitch (see above).

### Introducing the game

To bring the game to more people, players first and then contributors:
- **A picture in the README**, `docs/playing.png`: four phones, each
  playing its own part of "When the Saints Go Marching In" at the same
  moment. The screens are captured from the game being played, in
  landscape, which the game recommends on a phone.
- **A link preview.** Both pages have Open Graph tags, so a link shared
  in a chat or a post shows `share.png`, a 1200 by 630 picture of the same
  four phones with the icon, the name and a line about the game. The
  tags give the published page's full address, since previews need one.
- **`CONTRIBUTING.md`**: how to report a problem, suggest a change and
  work on the code, and which sections of this document to read first.
  It asks for an issue before anything larger than a small fix, and
  before preparing a built-in song.

## 10. Later

Additions and improvements still to come. Those under "Next" are taken
up in the order listed. The others wait until their requirements, or
their place in that order, are discussed.

### Next

#### Sound settings and presets

Each part's sound characteristics (envelope, modulation, effects and
filters) could be changed, with presets defined in advance and switched
during a song. They come after the samples (see "Sounds" in section 9).
Processing done to an instrument while playing it belongs to them, not to
the instrument (see "More instruments" in section 9).

#### Other languages

The game and the composition page in more languages, starting with two or
three and adding more over time. The languages are still to be chosen,
weighing both places where playing an instrument is already widespread and
places where the game could help people become familiar with music.
Agreed:
- Translated: the words on every screen, the messages (the
  notation's mistakes included), the instruments' labels and
  descriptions, and the drum sounds' names.
- Not translated: song titles, and the contents of song files. The
  notation stays in English, its keywords and note names alike, so
  that a song file works in every language.
- The browser's language chooses at first, and a setting changes it,
  remembered on the device. When playing together, each player sees
  their own language.
- Each language's text is a plain JavaScript module with no library.
  Text with numbers in it is written as small functions, since word
  order and plurals differ between languages.
- The design and the plans stay in English only.
- Translations are drafted and then reviewed by someone fluent in
  each language.

#### Staff notation

Staff notation on the composition page, as a view that can be switched
with the roll. The game is for people without musical knowledge, but
people with it also write songs, and staff notation is what they read.
Agreed:
- It is only a view. Writing stays in the text, since other software
  already edits music on a staff.
- It shows one part at a time, as the roll does.
- The roll stays the default. The page remembers the view chosen.
- It is not for printing or sharing.
- The key signature comes from the song's `do`, and notes are written
  with the names the text gives them.
- A library may draw it, with the user's agreement once VexFlow and
  abcjs (both MIT) are compared on one of the project's songs.
- Still to decide: whether chord parts show stacked notes, chord names
  above the staff or both, and where each kit's and set's sounds sit
  on the percussion staff.

### Not yet placed

#### Practice mode

An idea whose requirements are still to be discussed: for example starting
from the middle of a song, slowing the tempo and listening to it played
automatically. Once it exists, the page could use it to let the person
writing a song try playing it, since checking that a song is playable by a
person matters to its writer.

#### Metadata

What a song and its file record beyond the title, and how, is still to be
considered. The format's `composer` was dropped until then, since it
covered only part of this and was shown nowhere. MIDI has no field for
such information but the title, only free text and a copyright notice.

#### More built-in songs

None for now: the four songs already show what the game is about, and
players add their own through the composition tool and MIDI. A few songs
may be added in the future, each to bring in instruments no song uses yet,
a different musical character or a new style. Agreed for then:
- A few, not a large number.
- An original song written for Otomo is acceptable, as well as a
  public-domain piece arranged for the project.
- Any of them may be somewhat longer or harder than the "short and
  easy" built-in songs (see "The songs arranged again for the new
  instruments").

#### Checking versions when joining

A page left open from an older deploy could join a group running a newer
one. The connection data carries its own version (see section 7), but
the messages during play do not. Once the game shows its version (see
"The version in the game"), a device joining could compare it with the
host's and be told to reload. Whether it is needed is still to be
discussed.

#### Online play

Deferred because of network latency.

### On hold and set aside

#### Solid heads for other parts

On hold. Drawing scale and chord parts' heads like drum heads, solid with
white outlined numbers and no badge, was considered. A drums part is now
played differently and has its own colours, so the two need not look
alike, and the badge is what sets a scale bar's head apart from its tail.

#### Dropping a song file

Set aside. Dropping a song file on the setup screen, to do what "Play a
song from a file…" does, was agreed and then dropped before it was built.
Nothing on the screen would say that a file can be dropped, and a hint
would add words to a spare screen for something most players, on phones,
cannot do. Loading a song from a file is occasional, and the button takes
two clicks. It can come back if players ask for it.

### Checks still to do

- Converting a real MIDI file of a piece the project has, once one is
  available (see "MIDI conversion" in section 9).
- Opening an exported MIDI file in another program, once one is at hand
  (see "Composition tool" in section 9).

## 11. Open questions

1. **Tuning after play.** The first build has been played, including on a
   real phone, and the round of tuning after it is complete. The scoring
   windows and weights in section 5 and the touch layout in section 4 may
   still be adjusted after further play. For the buttons laid over the roll
   in particular:
   - Dark mode has not been tried with them yet.
   - The heights of the keys and of the row below them may change.
   - A finger resting near the line between two columns could press them in
     turn. Some hysteresis there, so that a slide has to go a little past
     the line, may be added if that happens in play.
   - Names on the buttons (see open question 7) could be shown during the
     count-in only, before the song needs the player's attention.
2. **Latency calibration.** Some devices, and all Bluetooth speakers and
   headphones, delay sound noticeably. The game allows for the output
   latency the browser reports, which covers Bluetooth: Chrome's output
   timestamp already includes it, and on Safari, whose timestamp leaves it
   out, the reported latency is taken off as well. In the trial for
   multiple devices, Safari on an iPhone reported 190 ms for a Bluetooth
   speaker and Chrome on a Mac 200 ms, and allowing for them brought the
   devices' sound together. So no offset setting is planned for now. A
   tap-along calibration (the player taps to a steady click and the median
   offset is saved per device) is the likely approach for a device that
   reports its latency wrongly, if one turns up. On Bluetooth the scoring is
   right, but the player's own notes still sound late, since a note cannot
   start before the button is pressed. The phone's own speakers or wired
   headphones play best.
3. **Licence.** The project uses the MIT License (see `LICENSE`). jsQR's
   Apache-2.0 licence is compatible with it and only needs its licence text
   to be kept with the file, as do those of Basic Pitch and TensorFlow.js,
   used to find the notes of a recorded phrase, whose changed files also
   say what was changed. The project's licence may change if a library
   it comes to depend on requires it.
4. **Multiple devices.** Done (see section 9). The game was also checked
   on an Android phone, on the published page. Phone hotspots were not
   tested, and are looked at if problems arise.
5. **Arrangement weights and shifts.** The costs in
   [Scale position](#scale-position) are starting points. The songs have
   been played with no issues so far. The weights may still change, and a
   shift at a phrase boundary
   may be allowed where a part has long runs of held octave presses.
6. **Key configuration.** Letting players choose their own keys may be
   useful later. If it is added, the labels shown on screen, such as "9"
   and "0" on chord parts' modifiers, must follow the keys actually
   assigned, so the relationship between labels and keys needs to be
   worked out first.
7. **Number display.** Every note shows its number, so that a first-time
   player is never lost. Letting players choose how numbers are shown,
   such as fewer numbers on a drums part's most common sounds, may be
   useful later. So may a setting that shows names on the buttons again:
   each button's current pitch, which also showed shifts, a chord part's
   chord names and a drums part's sound names.
8. **Gamepads.** Supporting gamepads may be useful later. A gamepad is
   closer to a home console's controller than to a keyboard or a
   touchscreen, so it would get a button layout of its own, perhaps
   inspired by console music games such as the Band Brothers series,
   rather than copying the keyboard's.
9. **Autoplay level with headphones.** The autoplay level is lowered by
   the number of devices playing, since their speakers add up in the
   room. When everyone uses headphones nothing adds up, so a setting that
   turns the lowering off may be useful later. The lowering stays the
   default.
10. **Song map with the score.** A map of the player's whole part,
    each note in its button's colour and brighter the better it was
    played, would show where a song went well. It was tried, and is
    wanted later, but not at this stage.
