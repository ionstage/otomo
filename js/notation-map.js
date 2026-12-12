// Where things are in a song's text: which part each line belongs to, and
// the position in the music of each item of its lines of music, with where
// the item is in the text. The composition page uses it to move the
// preview to the text's cursor, to select the text of a note clicked on
// the roll, and to find the notes a tool works on. It reads lines as
// js/notation.js does, but keeps going whatever mistakes the text has.
// Pure, so it can be tested.

// Positions are in ticks, twelve to a beat, as in js/notation.js.
const TICKS = 12;

function stripComment(line) {
  const index = line.indexOf('//');
  return index < 0 ? line : line.slice(0, index);
}

// The map of `text`: { bpb, lines, parts }. Each line is { from, to, part }
// with its offsets in the text and the index of the part it belongs to, or
// null before the first part. Parts are in the song's order, as the song
// lists them. Each part is { line, kind, items,
// definitions, music }: its kind, "scale", "chords" or "drums", as
// js/notation.js tells them, the indexes of its chord definition lines,
// its lines of music, each { line, group, firstBar, bars, open, close },
// with the offsets in the text of the line's first | and just after its
// last, and its items,
// where an item is { from, to, text, ticks, size, group, line }: its offsets, its
// text, its position and length in ticks, and for a drums line its group,
// "A" or "B", else null.
export function mapText(text) {
  const source = String(text ?? '');
  const time = /^\s*time:\s*([234])\s*\/\s*4/m.exec(source);
  const bpb = time ? Number(time[1]) : 4;
  const lines = [];
  const parts = [];
  // Each part's bars so far, and each drums group's.
  let bars = null;
  let from = 0;
  for (const [index, raw] of source.split('\n').entries()) {
    const to = from + raw.length;
    const content = stripComment(raw);
    const heading = /^\s*part\s*:\s*(.*)$/.exec(content);
    if (heading) {
      parts.push({ line: index, kind: 'scale', items: [], definitions: [], music: [] });
      bars = { music: 0, A: 0, B: 0 };
    }
    const part = parts.length > 0 ? parts.length - 1 : null;
    lines.push({ from, to, part });
    const music = /^(\s*)(?:([AB])\s*)?\|/.exec(content);
    if (part !== null && !music && !heading && /^\s*[^\s=:|]+\s*=/.test(content)) {
      parts[part].definitions.push(index);
      if (parts[part].kind === 'scale') {
        parts[part].kind = 'chords';
      }
    }
    if (part !== null && music) {
      if (music[2]) {
        parts[part].kind = 'drums';
      }
      const group = music[2] ?? null;
      const start = content.indexOf('|');
      const counter = group ?? 'music';
      const firstBar = bars[counter];
      bars[counter] = readLine(content, start, from, index, bpb, firstBar, group, parts[part].items);
      parts[part].music.push({
        line: index,
        group,
        firstBar,
        bars: bars[counter] - firstBar,
        open: from + start,
        close: from + content.lastIndexOf('|') + 1,
      });
    }
    from = to + 1;
  }
  return { bpb, lines, parts };
}

// The items of one line of music, from the `|` at `start`, added to
// `items`, counting bars on from `firstBar`. Returns the bar after.
function readLine(content, start, offset, line, bpb, firstBar, group, items) {
  let bar = firstBar;
  let position = start + 1;
  while (position < content.length) {
    const end = content.indexOf('|', position);
    const barEnd = end < 0 ? content.length : end;
    readBar(content, position, barEnd, offset, line, bar * bpb * TICKS, group, items);
    bar++;
    if (end < 0) {
      break;
    }
    position = end + 1;
    // A line's last | closes its last bar.
    if (content.slice(position).trim() === '') {
      break;
    }
  }
  return bar;
}

// The items of one bar, the text from `from` to `to` in `content`, its
// first beat at `barTicks`.
function readBar(content, from, to, offset, line, barTicks, group, items) {
  const tokens = [];
  const pattern = /\[|\]|[^\s[\]]+/g;
  pattern.lastIndex = from;
  for (let match = pattern.exec(content); match && match.index < to; match = pattern.exec(content)) {
    tokens.push({ text: match[0], at: match.index });
  }
  let beat = 0;
  let cell = null;
  const place = (members, beatIndex) => {
    const size = TICKS / members.length;
    members.forEach((member, i) => {
      items.push({
        from: offset + member.at,
        to: offset + member.at + member.text.length,
        text: member.text,
        ticks: barTicks + beatIndex * TICKS + i * size,
        size,
        group,
        line,
      });
    });
  };
  for (const token of tokens) {
    if (token.text === '[') {
      cell = [];
    } else if (token.text === ']') {
      if (cell) {
        // A cell split into other than 2, 3 or 4 still counts as a beat.
        place([2, 3, 4].includes(cell.length) ? cell : cell.slice(0, 1), beat);
        beat++;
      }
      cell = null;
    } else if (cell) {
      cell.push(token);
    } else {
      place([token], beat);
      beat++;
    }
  }
  if (cell && cell.length > 0) {
    place(cell, beat);
  }
}

// The line holding `offset`.
function lineAt(map, offset) {
  return map.lines.find((line) => offset >= line.from && offset <= line.to) ?? map.lines[map.lines.length - 1];
}

// What is at `offset` in the text: { part, ticks }, the index of the part
// and the position there, with `ticks` null on a line that is not music,
// as a part's heading, and `part` null before the first part. On a line of
// music it is the item the offset is in or just after, or the line's
// first item before them.
export function positionAt(map, offset) {
  const line = lineAt(map, offset);
  if (!line || line.part === null) {
    return { part: null, ticks: null };
  }
  const index = map.lines.indexOf(line);
  const items = map.parts[line.part].items.filter((item) => item.line === index);
  if (items.length === 0) {
    return { part: line.part, ticks: null };
  }
  const before = items.filter((item) => item.from <= offset);
  const item = before.length > 0 ? before[before.length - 1] : items[0];
  return { part: line.part, ticks: item.ticks };
}

// The item of part `part` sounding at `ticks`: the one that starts there,
// or the last that starts before it. Rests and holds count as items, so a
// held note gives the `-` at that place. Null if the part has none.
export function itemAt(map, part, ticks) {
  const items = map.parts[part]?.items ?? [];
  let found = null;
  for (const item of items) {
    if (item.ticks <= ticks && (!found || item.ticks > found.ticks)) {
      found = item;
    }
  }
  return found;
}

// The items of `map` whose text lies within `from` to `to`, by part.
// Returns { part, items } for the part the selection starts in, with the
// items in it, or null outside any part.
export function itemsIn(map, from, to) {
  const line = lineAt(map, from);
  if (!line || line.part === null) {
    return null;
  }
  const items = map.parts[line.part].items.filter((item) => item.from >= from && item.to <= Math.max(to, from + 1));
  return { part: line.part, items };
}
