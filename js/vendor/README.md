# Third-party code

Kept as plain files, with no package manager and no build step. See section 7
of `docs/design.md`.

| File | Source | Version | Licence |
|---|---|---|---|
| `jsQR.js` | `dist/jsQR.js` from the npm package `jsqr`, https://github.com/cozmo/jsQR | 1.4.0, unchanged | Apache-2.0, `jsQR-LICENSE` |
| `qrcodegen.js` | `typescript-javascript/qrcodegen.ts` from https://github.com/nayuki/QR-Code-generator | tag v1.8.0, converted once to JavaScript (see the note at the top of the file) | MIT, `qrcodegen-LICENSE` |
| `tf.fesm.min.js` | `dist/tf.fesm.min.js` from the npm package `@tensorflow/tfjs`, https://github.com/tensorflow/tfjs | 3.21.0, unchanged | Apache-2.0, `tfjs-LICENSE` and the notice at the top of the file |
| `basic-pitch/inference.js`, `basic-pitch/toMidi.js` | `esm/` from the npm package `@spotify/basic-pitch`, https://github.com/spotify/basic-pitch-ts | 1.0.1, with their imports changed (see the note at the top of each file) | Apache-2.0, `basic-pitch-LICENSE` |
| `basic-pitch/model/` | `model/` from the same package: the trained model | 1.0.1, unchanged | Apache-2.0, `basic-pitch-LICENSE` |

`tf.fesm.min.js` is TensorFlow.js as a single ES module. Basic Pitch imports
it by a relative path, and is loaded only when a phrase is recorded on the
composition page (`js/note-model.js`), as together they are about 2 MB.

`jsQR.js` is a UMD bundle, not an ES module. Loaded with a classic `<script>`,
it sets `window.jsQR`. `qrcodegen.js` is an ES module exporting `QrCode` and
`QrSegment`.
