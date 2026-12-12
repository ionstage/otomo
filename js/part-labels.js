// How players see a song's parts: by the instrument each plays, numbered
// from 1 in the song's order where several play the same instrument, with
// the kind of part. See "Parts named by their instruments" in section 9 of
// docs/design.md. Pure, so it can be tested.

import { instrumentLabel, partInstrument } from './instruments.js';

// Each part's { label, kind }, in the song's order, for parts as in song
// JSON or resolved: `buttons`, `sound` and `melody`. The label comes from
// the instrument the part plays, so a part naming an instrument the game
// does not have shows its kind's default. The kind is "melody" for the
// part the song marks as its melody, or the part's "scale", "chords" or
// "drums".
export function partLabels(parts) {
  const names = parts.map((part) => partInstrument(part.sound, part.buttons).name);
  const counts = new Map();
  for (const name of names) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const seen = new Map();
  return parts.map((part, index) => {
    const name = names[index];
    const number = (seen.get(name) ?? 0) + 1;
    seen.set(name, number);
    const base = instrumentLabel(name);
    return {
      label: counts.get(name) > 1 ? `${base} ${number}` : base,
      kind: part.melody === true && part.buttons === 'scale' ? 'melody' : part.buttons,
    };
  });
}
