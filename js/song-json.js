// Song JSON as the song files are written: one event to a line, so that
// a song reads and compares well. Pure, so it can be used by the tools and
// the composition page.

// One event per line, as the song files are written.
export function formatSong(data) {
  const event = (e) => `{${Object.entries(e).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(', ')}}`;
  const text = JSON.stringify(data, null, 2).replace(
    /"events": \[[\s\S]*?\n {6}\]/g,
    (block) => `"events": [\n${JSON.parse(`{${block}}`).events.map((e) => `        ${event(e)}`).join(',\n')}\n      ]`,
  );
  // Tempo changes are one to a line too.
  const withTempo = text.replace(
    /"tempoChanges": \[[\s\S]*?\n {2}\]/,
    (block) => `"tempoChanges": [\n${JSON.parse(`{${block}}`).tempoChanges.map((e) => `    ${event(e)}`).join(',\n')}\n  ]`,
  );
  // A part's mix is on one line.
  const withMix = withTempo.replace(
    /"mix": \{[\s\S]*?\n {6}\}/g,
    (block) => `"mix": ${event(JSON.parse(`{${block}}`).mix)}`,
  );
  return `${withMix}\n`;
}
