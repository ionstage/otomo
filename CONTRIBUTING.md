# Contributing to Otomo

Thank you for your interest. Playing the game and saying what happened is
already a contribution.

## Reporting a problem

[Open an issue](https://github.com/ionstage/otomo/issues) with:

- what you did, what you expected and what happened
- your device and browser
- the game's version, shown at the bottom of the first screen
- if you were playing together, how many devices there were and what
  network they were on

## Suggesting a change

Please open an issue before writing code for anything larger than a small
fix, so that we can agree on it first. The game's design is deliberate,
and [docs/design.md](docs/design.md) records what was decided and why. It
is long, and there is no need to read it all. These sections are the most
useful:

- **Section 1** says what the game is.
- **Section 7** is the technical approach.
- **Section 10** is what is planned, still being discussed or set aside.

The game is planned to be available in more languages. The support for
that is not built yet, but if you are fluent in a language and would like
to review a translation, please say so in an issue.

You can write your own songs in the
[song writer](https://www.ionstage.org/otomo/compose/?new) and share the
files with anyone. The game itself keeps a small set of built-in songs, so
please open an issue before preparing one for it. A built-in song has to be
an original written for Otomo, or a public-domain piece arranged for it.

## Working on the code

The [README](README.md#running-it-locally) says how to run the game and its
tests. You need Node.js for the tests, and nothing has to be installed or
built.

- Otomo is plain JavaScript with ES modules, with no framework and no
  build step.
- Please do not add third-party code without agreeing on it in an issue
  first, since its licence matters.
- Keep the logic for scoring, pitch, songs, signalling and the clock free
  of DOM, audio and network access, so that it can be tested with
  `node --test`.

To send a change, make a branch, run `node --test`, and open a pull
request against `main` that says what changed and how you tried it. For a
change to the sound or the controls, please try it on a phone too.

By contributing, you agree that your work is released under the project's
[MIT licence](LICENSE).
