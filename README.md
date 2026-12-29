# Otomo

A cooperative music game for the browser. Play a song together, each on
your own part, with eight buttons.

**Play it at https://www.ionstage.org/otomo/**

![Four phones showing the trumpet, clarinet, banjo and drums parts of the same song, at the same moment](docs/playing.png)

Otomo is for anyone, with or without musical knowledge. Each player
takes one part of a song, such as the melody, the bass, the chords or
the drums, and plays it on their own device. The parts nobody has taken
play by themselves. Each note is scored on its timing, its length and
whether it was the right note, but players are never ranked against
each other: the aim is to play together, not to compete.

It runs in a web browser on desktop and mobile, with nothing to install.

## How to play

Choose a song, a part of it and a difficulty, then press Start. Your
part scrolls past as a piano roll, a row to each bar. Press each note's
button as the note arrives, and hold it for as long as the note lasts.

The eight note buttons play eight notes of a scale, rising from 1 to 8.
On a keyboard they are the number keys `1` to `8`. Two more buttons, ♯
and ↑, raise a note by a semitone or an octave (keys `C` or `9`, and `V`
or `0`).

| Difficulty | You play | The game plays the rest |
|---|---|---|
| Beginner | When each note starts and how long it lasts. Any button counts. | Which note |
| Intermediate | The note's button, 1 to 8, as well | ♯ and ↑ |
| Advanced | ♯ and ↑ as well | Nothing |

### Together

Each player uses their own device, in the same room and on the same
network, such as one Wi-Fi or a phone's hotspot. Guest and public Wi-Fi
often keeps devices from reaching each other.

1. One player presses **Start a group**, which shows a QR code.
2. Another player scans it with their phone's camera app, which opens the
   game. Their screen then shows a code of its own.
3. The first player presses **Scan their code** and scans it. Invite a
   player shows a fresh code for each one after that.

The devices connect to each other directly, with no server in between.
Each device plays its own part loudest, and everyone's notes more quietly,
so the whole band comes from every device.

### Your own songs

The **Song writer** page writes songs for Otomo in a short text notation,
from scratch, from a MIDI file or from a tune you hum, whistle or play
into the microphone. Its "How to write a song" guide explains the
notation. A saved song plays from **Play a song from a file…**, alone or
in a group.

## Privacy

Otomo has no accounts and no server of its own. The camera is used only
to read QR codes when joining a group, and the microphone only to record
a phrase in the song writer. Both are handled on the device, and nothing
they capture is sent anywhere.

## Running it locally

Otomo is plain JavaScript with ES modules and static files, with no build
step and no dependencies to install. Serve the repository's root over
HTTP:

```sh
python3 -m http.server
```

and open http://localhost:8000/. To try playing together on one
computer, open it in two windows and pass the codes between them by
copying and pasting instead of scanning.

Run the tests with Node.js:

```sh
node --test
```

The tools in `tools/` turn a song's text into its JSON and convert a MIDI
file into a song (see the top of each file). The design, and the plans it
was built from, are in `docs/`.

## Contributing

Reports of problems, ideas and changes are welcome. See
[CONTRIBUTING.md](CONTRIBUTING.md).

## Licence and credits

Otomo is released under the MIT licence (see [LICENSE](LICENSE)). The
libraries and sounds it uses, with their authors and licences, are listed
in [CREDITS.md](CREDITS.md).
