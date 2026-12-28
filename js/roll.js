// The piano roll: one part laid out in rows like sheet music, with a moving
// current-position line. See section 4 of docs/design.md.

import { END_SCROLL, endScrollLength, endScrollOffset } from './ending.js';
import { heldToEnd } from './judge.js';
import { SIXTEENTH } from './song.js';

// Sizes are at full scale. The whole roll shrinks when a bar group does not
// fit. A group is one bar, or two bars of 2/4 (see song.js).
// Space above the first row. The line's top triangle reaches 24 px above the
// row at the top of its bounce, so this leaves some clear space above it. The
// view keeps this space as it scrolls, so short screens, where every pixel
// counts, keep only what the triangle needs.
const TOP_MARGIN = 40;
const SHORT_TOP_MARGIN = 24;
const SIDE_MARGIN = 16;
// A note is a square head, which holds the number badge, and a thinner tail.
// The head fills a sixteenth note but for a short tail, so it grows with the
// row. HEAD_SIZE is its smallest size. The notes sit in the middle of their
// row (see rowSpace).
const HEAD_SIZE = 34;
// The tail's height as a share of the head's.
const TAIL_RATIO = 26 / 34;
// The length of a sixteenth note's tail as a share of the head's width.
const SIXTEENTH_TAIL = 0.25;
const BAR_GAP = 2;
const BAR_RADIUS = 6;
// How far along the tail the curve from the head reaches.
const JOIN_LENGTH = 4;
const BADGE_INSET = 3;
const BADGE_RADIUS = 4;
// The number at the smallest head size, and the modifier symbols above a bar.
const FONT_SIZE = 24;
const SYMBOL_SIZE = 18;
// How far above the baseline a symbol's centre is, as a fraction of the font
// size, in Apple's system font (San Francisco). Digits and "↑" are centred
// on half the height of a capital, and "♯" sits higher. See drawCentered.
const SYMBOL_CENTER = 0.352;
const SYMBOL_CENTERS = { '♯': 0.403 };
// The modifiers' mark above a head: as wide as the head, in the space above
// it with a small gap. Its top corner is rounded on the left for semitone, on
// the right for octave and on both sides for both, like the modifier buttons.
// While a modifier is held, its marks move down onto their heads. While both
// are held, only the marks for both move.
// The gap is wide enough that closing it shows clearly, and the mark is a
// little shorter so that both still fit in the space above the head.
const MARK_HEIGHT = 20;
const MARK_SYMBOLS = { sharp: '♯', octave: '↑' };
// A chord part's modifiers only pick a group, so they are labelled by their
// keys on the number row.
const CHORD_MARK_SYMBOLS = { sharp: '9', octave: '0' };
const MARK_GAP = 6;
// Below this the numbers get too small to read, so short notes squeeze instead.
const MIN_SCALE = 0.75;
// How much wider than its narrowest a bar group may grow, so that bars on
// wide screens do not ask for too much eye movement.
const MAX_STRETCH = 1.25;
// Wider bars mean larger heads and taller rows. A bar grows only while the
// roll still shows this many rows below the space above the first, so that
// the next row is fully in view by halfway through the current one.
const MIN_ROWS_SHOWN = 2.5;
// Short screens, which include every phone in landscape, keep less space
// around the rows and have lower buttons.
export const SHORT_SCREEN = '(max-height: 500px)';
const FADED_ALPHA = 0.3;
const HIT_DURATION = 400;
// How far each row's display area reaches above and below its notes: the
// current-position line, the current-beat band and the grid lines. It is the
// same in every mode, so that the roll does not change with the difficulty,
// and reaches past the modifier marks, so that the line's triangles clear
// them. Short screens use a smaller one.
const REACH = 40;
const SHORT_REACH = 30;
// The current position is marked by a triangle above and below the row's
// display area, pointing at each other, with no line between them. Each
// bounces once per beat: closest to the display area, TRIANGLE_GAP away,
// exactly on each beat, and TRIANGLE_GAP + BOUNCE away halfway between beats.
// "The line" elsewhere in this file means that current position.
// The triangles are brown, a colour no note uses, with rounded corners and an
// outline in the roll's background colour, which keeps them clear where they
// reach into a neighbouring row. Like a ball, they squash as they land: up to
// SQUASH flatter, and wider by SQUASH_WIDEN of that, over the last and first
// SQUASH_TIME of their bounce.
const TRIANGLE_WIDTH = 22;
const TRIANGLE_HEIGHT = 16;
const TRIANGLE_GAP = 2;
const TRIANGLE_RADIUS = 3;
const TRIANGLE_OUTLINE = 2;
const BOUNCE = 12;
const SQUASH = 0.35;
const SQUASH_WIDEN = 0.6;
const SQUASH_TIME = 0.25;
// The space between two rows' display areas. The triangles are drawn large and
// bounce high so the beat reads easily, and may reach past this gap into the
// neighbouring row's display area. They only ever mark the current beat, so
// the overlap does not distract.
const ROW_GAP = 16;

// Drums parts draw heads only, with no tails: squares one sixteenth note
// wide, less a thin separator in the background colour, so that a run of
// one sound does not look like one long bar. Group A is the upper lane and
// group B the lower, or in beginner mode one lane in the middle of the row.
const DRUM_SEPARATOR = 1;
// Two lanes of heads are taller than one row of notes, so they use the
// space above the notes that modifier marks take in other parts, and part
// of the space below, keeping DRUM_MARGIN of the display area clear above
// and below them. The rows keep their usual height.
const DRUM_MARGIN = 6;
// A drum head is solid colour with a white number outlined in near-black,
// and an outline of its own like the modifier buttons'. DRUM_NUMBER_OUTLINE
// is the width of the number's outline at the smallest head size, half of
// it outside the number, and DRUM_EDGE the head's, at full scale.
const DRUM_NUMBER_OUTLINE = 2.5;
const DRUM_EDGE = 2;
const DRUM_FADED_ALPHA = 0.45;

// A tempo change is marked by three arrows side by side, pointing right,
// a third of a beat wide from the change, so a change at the start of a
// beat is marked from there whichever grid it is on. Their points are on
// the top edge of the row's display area. They are red for faster and blue
// for slower, and faint, since they are not notes. They light up in turn
// from left to right, one sweep per beat at the new tempo, so that the
// stripes seem to move. With reduced motion they stay still. A change to
// the same tempo has no marker. The arrows are always spaced alike, a
// ninth of a beat apart, so changes on consecutive triplets join into one
// run of arrows. Where a marker starts closer than a stripe after the one
// before, as on consecutive sixteenth notes, it is moved later until its
// first arrow overlaps the arrow before by one stripe, and that arrow is
// cut off a stripe before it, leaving a sliver as wide as a stripe.
// The height is a share of a note head's, the thickness a share of the
// spacing, and the depth of each arrow's point a share of the height.
const TEMPO_WIDTH = 1 / 3;
const TEMPO_HEIGHT = 0.6;
const TEMPO_THICKNESS = 0.75;
const TEMPO_DEPTH = 0.4;
// How strongly the arrows show, and the arrow lit at the moment.
const TEMPO_ALPHA = 0.3;
const TEMPO_LIT_ALPHA = 0.85;

// Whether each of a song's tempo changes is faster (1), slower (-1) or the
// same (0) as the tempo before it.
export function tempoDirections(song) {
  const steps = song.tempoMap.steps;
  return steps.slice(1).map((step, i) => Math.sign(step.tempo - steps[i].tempo));
}

// Where a tempo marker for a change at `beat` starts and ends, in beats.
export function tempoMarkerSpan(beat) {
  return { start: beat, end: beat + TEMPO_WIDTH };
}

// Tempo markers in one row, in order, each its three arrows as
// { start, end, faster, lit } with `start` and `end` the left and right of
// the arrow's band, and `gap` the stripe between two arrows in a marker. A
// marker whose first arrow starts closer than `gap` after the last arrow
// of the marker before, as placed, is moved later until it overlaps that
// arrow by `gap`, and that arrow is cut off `gap` before it, along its
// notch, which is the shape of the arrow's own point moved back. It is
// left out if nothing is left of it. Markers further apart stay where they
// are. All the arrows, in order from the left.
export function arrangeArrows(markers, gap) {
  const placed = [];
  for (const marker of markers) {
    const arrows = marker.map((arrow) => ({ ...arrow }));
    const before = placed[placed.length - 1];
    const last = before?.[before.length - 1];
    if (last && arrows[0].start < last.end + gap - 1e-6) {
      const shift = last.end - gap - arrows[0].start;
      for (const arrow of arrows) {
        arrow.start += shift;
        arrow.end += shift;
      }
      last.end = Math.min(last.end, arrows[0].start - gap);
      if (last.end <= last.start + 1e-6) {
        before.pop();
      }
    }
    placed.push(arrows);
  }
  return placed.flat();
}

// Which of the three arrows of a tempo marker is lit `time` seconds after
// its change, before or after: they sweep from left to right once per beat
// of `tempo`, starting on the change.
export function litArrow(time, tempo) {
  const phase = time / (60 / tempo);
  return Math.min(2, Math.floor((phase - Math.floor(phase)) * 3));
}

// The size of a drum head: one sixteenth note wide, less the separator, or
// smaller if two lanes of that size would not fit. `headSize` is the height
// of the usual notes, `sixteenth` the width of a sixteenth note, `reach` how
// far the display area reaches above and below the notes, and `separator`
// the space between the lanes, all at the current scale of `scale`.
export function drumHeadSize({ headSize, sixteenth, reach, separator, scale = 1 }) {
  const room = headSize + 2 * (reach - DRUM_MARGIN * scale);
  return Math.min(sixteenth - separator, (room - separator) / 2);
}

// The shape of a drum head: a square for group A, a circle for group B, and
// for 9 and 0 a square rounded at its top left or its top right corner,
// like their buttons. Beginner mode, where any button
// plays, draws every head as a circle, as a plain "hit here" that does not
// stand for either group.
export function drumHeadShape(button, difficulty) {
  if (difficulty === 'beginner') {
    return 'circle';
  }
  if (button === 9 || button === 0) {
    return `pad${button}`;
  }
  return button >= 5 ? 'circle' : 'square';
}

// The radius of each corner of a head of `shape` and `size`, as [top left,
// top right, bottom right, bottom left], given the usual corner `radius`.
// 9 is round only at its top left corner and 0 at its top right, like
// their buttons.
export function drumHeadCorners(shape, size, radius) {
  const round = size / 2;
  switch (shape) {
    case 'circle':
      return [round, round, round, round];
    case 'pad9':
      return [round, radius, radius, radius];
    case 'pad0':
      return [radius, round, radius, radius];
    default:
      return [radius, radius, radius, radius];
  }
}

// A rectangle with its own radius at each corner, [top left, top right,
// bottom right, bottom left].
function cornerRect(context, x, y, width, height, [topLeft, topRight, bottomRight, bottomLeft]) {
  context.moveTo(x + topLeft, y);
  context.arcTo(x + width, y, x + width, y + height, topRight);
  context.arcTo(x + width, y + height, x, y + height, bottomRight);
  context.arcTo(x, y + height, x, y, bottomLeft);
  context.arcTo(x, y, x + width, y, topLeft);
  context.closePath();
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// How far the view has scrolled, in rows. It moves at a steady pace of one
// row per row of music, a row behind the line, so the current row slides from
// the second slot up to the top slot as it is played. `beat` counts from the
// start of the roll, which is the start of the count-in.
// The title sits above the first row, `lead` rows tall. The view starts on
// it and begins to move that much earlier, at the same pace, so the title
// has just left the top when the line reaches the second row. With no title
// the first row stays at the top until then. A title taller than a row
// would start partly scrolled off.
export function scrollRows(beat, beatsPerRow, lead = 0) {
  // 0 - lead, not -lead, so that no title gives 0 rather than -0.
  return Math.max(0 - lead, beat / beatsPerRow - 1);
}

// The beat, from the start of the roll, at which the view begins to scroll
// (see scrollRows). A title a row or more tall starts the view moving at
// once.
export function scrollStartBeat(beatsPerRow, lead = 0) {
  return Math.max(0, (1 - lead) * beatsPerRow);
}

// The bounce of the line's triangles at `beat`, from 0 on a beat to 1
// halfway between beats. It follows a ball's path, so it touches sharply on
// the beat and turns smoothly at the top.
export function bounce(beat) {
  const phase = beat - Math.floor(beat);
  return 4 * phase * (1 - phase);
}

// How far a row's display area reaches above and below its notes, the space
// between rows' display areas, and the space above the first row, at full
// scale. The notes sit in the middle of the row.
export function rowSpace(short) {
  return { reach: short ? SHORT_REACH : REACH, gap: ROW_GAP, top: short ? SHORT_TOP_MARGIN : TOP_MARGIN };
}

// How squashed the triangles are at `beat`: 1 as they touch on the beat,
// easing to 0 as they rise, and 0 for the rest of the bounce.
export function squash(beat) {
  return Math.max(0, 1 - bounce(beat) / SQUASH_TIME);
}

// One row holds one bar group of `beatsPerGroup` beats, keeping a sixteenth
// note wide enough for a head and its tail. If the group does not fit,
// everything is scaled down. The group takes the spare width up to a maximum,
// and the row is centred in what is left. It grows only while the roll still
// shows MIN_ROWS_SHOWN rows, but is not made smaller than its narrowest to
// reach that. `width` and `height` are the canvas's.
export function rowLayout(width, beatsPerGroup, short = false, height = Infinity) {
  const usable = Math.max(1, width - 2 * SIDE_MARGIN);
  const sixteenthFor = (head) => head * (1 + SIXTEENTH_TAIL) + BAR_GAP;
  const minWidth = (sixteenthFor(HEAD_SIZE) / SIXTEENTH) * beatsPerGroup;
  const scale = clamp(usable / minWidth, MIN_SCALE, 1);
  // Rows grow only at full scale, so the space around the head is not scaled.
  const space = rowSpace(short);
  const maxHead = (height - space.top) / MIN_ROWS_SHOWN - 2 * space.reach - space.gap;
  const tallestWidth = (sixteenthFor(maxHead) / SIXTEENTH) * beatsPerGroup;
  const grown = clamp(tallestWidth, minWidth * scale, minWidth * scale * MAX_STRETCH);
  const rowWidth = Math.min(usable, grown);
  return { scale, beatWidth: rowWidth / beatsPerGroup, width: rowWidth };
}

// The two ends can have their own radius, so a bar can start or end square.
function roundedRect(context, x, y, width, height, leftRadius, rightRadius = leftRadius) {
  const left = Math.min(leftRadius, width / 2, height / 2);
  const right = Math.min(rightRadius, width / 2, height / 2);
  context.moveTo(x + left, y);
  context.arcTo(x + width, y, x + width, y + height, right);
  context.arcTo(x + width, y + height, x, y + height, right);
  context.arcTo(x, y + height, x, y, left);
  context.arcTo(x, y, x + width, y, left);
  context.closePath();
}

// Draws a number or a symbol with its middle at (x, y), in the context's fill,
// and outlined first where `outlined` is set. The baseline is placed from the
// symbol's own centre rather than with the "middle" baseline, which WebKit
// works out from heights rounded to whole pixels, up to 2 px too low, and
// rather than from measureText, whose bounds for "♯" are wrong in WebKit.
function drawCentered(context, text, x, y, weight, size, outlined = false) {
  const baseline = y + (SYMBOL_CENTERS[text] ?? SYMBOL_CENTER) * size;
  context.font = `${weight} ${size}px system-ui, sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
  if (outlined) {
    context.strokeText(text, x, baseline);
  }
  context.fillText(text, x, baseline);
  context.textAlign = 'left';
}

// A rectangle with only its top corners rounded, each by its own radius.
function topRoundedRect(context, x, y, width, height, leftRadius, rightRadius) {
  const left = Math.min(leftRadius, width / 2, height);
  const right = Math.min(rightRadius, width / 2, height);
  context.moveTo(x + left, y);
  context.arcTo(x + width, y, x + width, y + height, right);
  context.lineTo(x + width, y + height);
  context.lineTo(x, y + height);
  context.arcTo(x, y, x + width, y, left);
  context.closePath();
}

export class Roll {
  // `title` is the element above the first row, moved up with the rows.
  // `scoreArea` is the element after the last row, where the roll comes to
  // rest at the end of the song (see endScroll). Without one, as on the
  // composition page, the roll stays at the end with its line.
  constructor(canvas, title, scoreArea = null) {
    this.canvas = canvas;
    this.title = title;
    this.scoreArea = scoreArea;
    // The time and states last drawn, drawn again when the size changes,
    // as when the song is paused or over.
    this.lastDraw = null;
    this.context = canvas.getContext('2d');
    this.song = null;
    this.effects = [];
    // Called with the width of a row, in CSS pixels, whenever it changes.
    this.onLayout = null;
    // Gives the height, in CSS pixels, of the part of the roll that is not
    // covered by buttons laid over it, or null when nothing covers it. The
    // rows are sized to show enough of them in that part.
    this.clearHeight = null;
    this.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    this.readColors();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.readColors());
  }

  readColors() {
    const style = getComputedStyle(document.documentElement);
    const read = (name) => style.getPropertyValue(name).trim();
    this.colors = {
      background: read('--roll-bg'),
      // Beginner bars share the colour of a held button, since any button plays.
      beginner: read('--beginner'),
      badge: read('--badge'),
      badgeText: read('--badge-text'),
      // A number drawn straight on a note's colour, with no badge.
      onNote: read('--accent-fg'),
      numberOutline: read('--number-outline'),
      muted: read('--muted'),
      // A drums part's own colours, by button.
      drums: Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((button) => [button, read(`--drum-${button}`)])),
      notes: [1, 2, 3, 4, 5, 6, 7, 8].map((button) => read(`--note-${button}`)),
      symbol: read('--fg'),
      sharp: read('--sharp'),
      octave: read('--octave'),
      grid: read('--grid'),
      gridStrong: read('--grid-strong'),
      gridFaint: read('--grid-faint'),
      currentBeat: read('--current-beat'),
      position: read('--position'),
      tempoFaster: read('--tempo-faster'),
      tempoSlower: read('--tempo-slower'),
    };
  }

  setPart(song, part, difficulty) {
    this.song = song;
    this.part = part;
    this.difficulty = difficulty;
    this.effects = [];
    this.modifiers = { sharp: false, octave: false };
    this.lastDraw = null;
    this.resize();
  }

  resize() {
    const ratio = window.devicePixelRatio || 1;
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    this.ratio = ratio;
    this.canvas.width = Math.round(this.width * ratio);
    this.canvas.height = Math.round(this.height * ratio);
    if (this.song) {
      this.layout();
      if (this.lastDraw) {
        this.draw(this.lastDraw.time, this.lastDraw.states);
      }
    }
  }

  // Each row holds one bar group. See rowLayout.
  layout() {
    const short = matchMedia(SHORT_SCREEN).matches;
    const clear = this.clearHeight?.() ?? this.height;
    const row = rowLayout(this.width, this.song.beatsPerGroup, short, clear);
    this.scale = row.scale;
    this.beatsPerRow = this.song.beatsPerGroup;
    this.beatWidth = row.beatWidth;
    this.left = (this.width - row.width) / 2;
    // The title starts at the rows' left edge, and its height comes after
    // that, since it can change with the width.
    this.title.style.setProperty('--row-left', `${this.left}px`);
    this.titleHeight = this.title.offsetHeight;
    // The buttons keep the width of a row of 4/4 in every song, so they do
    // not change size from song to song.
    this.onLayout?.(rowLayout(this.width, 4, short, clear).width);
    // The empty count-in bars come first, in the same rows as the song.
    this.rows = Math.ceil((this.song.countIn.beats + this.song.lengthBeats) / this.beatsPerRow);
    // A sixteenth note is a head and a short tail, then the gap before the
    // next note.
    this.headSize = (this.beatWidth * SIXTEENTH - this.size(BAR_GAP)) / (1 + SIXTEENTH_TAIL);
    this.tailHeight = this.headSize * TAIL_RATIO;
    this.space = rowSpace(short);
    this.reach = this.size(this.space.reach);
    // The height of the notes, in the middle of the display area. A drums
    // part's heads have their own size, and reach past it.
    this.notesHeight = this.headSize;
    if (this.part.buttons === 'drums') {
      this.separator = this.size(DRUM_SEPARATOR);
      this.drumHead = drumHeadSize({
        headSize: this.headSize,
        sixteenth: this.beatWidth * SIXTEENTH,
        reach: this.reach,
        separator: this.separator,
        scale: this.scale,
      });
    }
    this.rowHeight = this.notesHeight + 2 * this.reach + this.size(this.space.gap);
    // The notes sit in the middle of the row.
    this.headOffset = (this.rowHeight - this.notesHeight) / 2;
  }



  // A length at full scale, in pixels at the current scale.
  size(length) {
    return length * this.scale;
  }

  headTop(row) {
    return row * this.rowHeight + this.headOffset;
  }

  // Beats are song beats, so the count-in has negative beats and the first
  // row starts before the song does.
  rowStart(row) {
    return row * this.beatsPerRow - this.song.countIn.beats;
  }

  rowOf(beat) {
    return Math.floor((beat + this.song.countIn.beats) / this.beatsPerRow);
  }

  x(beat, row) {
    return this.left + (beat - this.rowStart(row)) * this.beatWidth;
  }

  position(time) {
    const beat = clamp(this.song.tempoMap.beatAt(time), -this.song.countIn.beats, this.song.lengthBeats);
    const row = Math.min(this.rowOf(beat), this.rows - 1);
    return { beat, row };
  }

  // Bars take the colour of their button, except in beginner mode where any
  // button plays and every bar has the colour of a held button.
  // A drums part has colours of its own, by group rather than by scale step.
  noteColor(note) {
    if (this.difficulty === 'beginner') {
      return this.colors.beginner;
    }
    if (this.part.buttons === 'drums') {
      return this.colors.drums[note.button];
    }
    return this.colors.notes[note.button - 1];
  }

  // The effect spreads from the centre of the note's head, so it shows which
  // note was hit, whenever within the timing window the press came.
  addHit(note) {
    this.effects.push({ note, color: this.noteColor(note), born: performance.now() });
  }

  // Takes back the effect of a hit that turned out wrong.
  removeHit(note) {
    this.effects = this.effects.filter((effect) => effect.note !== note);
  }

  // The size, left edge and top of a drum note's head. In beginner mode
  // every head is in one lane in the middle of the row, and otherwise group
  // A is in the upper lane and group B in the lower.
  drumHeadBox(note) {
    const row = this.rowOf(note.startBeat);
    const size = this.drumHead;
    const middle = this.headTop(row) + this.notesHeight / 2;
    let top = middle - size / 2;
    if (this.difficulty !== 'beginner') {
      top = note.group === 'A' ? middle - this.separator / 2 - size : middle + this.separator / 2;
    }
    return { row, size, x: this.x(note.startBeat, row), y: top };
  }

  // The centre of a note's head.
  headCenter(note) {
    if (this.part.buttons === 'drums') {
      const box = this.drumHeadBox(note);
      return { x: box.x + box.size / 2, y: box.y + box.size / 2, size: box.size };
    }
    const row = this.rowOf(note.startBeat);
    return { x: this.x(note.startBeat, row) + this.headSize / 2, y: this.headTop(row) + this.headSize / 2, size: this.headSize };
  }

  // The song time, in seconds, at which the view begins to scroll.
  scrollStartTime() {
    const beat = scrollStartBeat(this.beatsPerRow, this.titleHeight / this.rowHeight);
    return this.song.tempoMap.timeAt(beat - this.song.countIn.beats);
  }

  // The scroll after the last bar: from where the view is as it ends to
  // where the last row has just left the top, which brings the score area
  // to the top. It starts at the speed the view had then, a row per bar
  // group at the song's last tempo, and moves on at a row every
  // END_SCROLL.rowTime (see js/ending.js). In pixels, and pixels per
  // second.
  endScroll() {
    const lead = this.titleHeight / this.rowHeight;
    const space = this.size(this.space.top);
    const lengthBeats = this.song.lengthBeats;
    const endTop = scrollRows(this.song.countIn.beats + lengthBeats, this.beatsPerRow, lead) * this.rowHeight - space;
    const tempoMap = this.song.tempoMap;
    const groupTime = tempoMap.timeAt(lengthBeats) - tempoMap.timeAt(lengthBeats - this.beatsPerRow);
    return {
      distance: this.rows * this.rowHeight - endTop,
      speed: this.rowHeight / groupTime,
      target: this.rowHeight / END_SCROLL.rowTime,
    };
  }

  // Whether the scroll after the last bar has come to rest at `time`.
  endScrollDone(time) {
    const { distance, speed, target } = this.endScroll();
    return time - this.song.length >= endScrollLength(distance, speed, target);
  }

  // The beat of the song at point (x, y) on the canvas, in CSS pixels, as
  // last drawn, rounded down to a sixteenth note, or null outside the
  // song's rows, as in the count-in or beside the rows.
  beatAt(x, y) {
    if (!this.song || this.top === undefined) {
      return null;
    }
    const row = Math.floor((y + this.top) / this.rowHeight);
    const offset = (x - this.left) / this.beatWidth;
    if (row < 0 || row >= this.rows || offset < 0 || offset >= this.beatsPerRow) {
      return null;
    }
    const beat = Math.floor((this.rowStart(row) + offset) * 4) / 4;
    return beat >= 0 && beat < this.song.lengthBeats ? beat : null;
  }

  draw(time, states) {
    if (!this.song || !this.width || !this.height) {
      return;
    }
    this.lastDraw = { time, states };
    const context = this.context;
    const now = performance.now();
    const { beat, row } = this.position(time);
    // After the last bar the line goes, and the view scrolls on to the
    // score area, if there is one.
    const ended = this.scoreArea !== null && time >= this.song.length;

    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    context.fillStyle = this.colors.background;
    context.fillRect(0, 0, this.width, this.height);
    // Whole device pixels, so text and grid lines do not shimmer as the view
    // moves.
    const lead = this.titleHeight / this.rowHeight;
    const space = this.size(this.space.top);
    let scrolled = scrollRows(beat + this.song.countIn.beats, this.beatsPerRow, lead) * this.rowHeight - space;
    if (ended) {
      const { distance, speed, target } = this.endScroll();
      scrolled += endScrollOffset(time - this.song.length, distance, speed, target);
    }
    const top = Math.round(scrolled * this.ratio) / this.ratio;
    // Kept for beatAt, which finds where a point on the roll is.
    this.top = top;
    context.translate(0, -top);
    // The title's bottom edge sits the top space above the first row.
    this.title.style.transform = `translateY(${-space - this.titleHeight - top}px)`;
    if (this.scoreArea) {
      this.scoreArea.style.transform = `translateY(${this.rows * this.rowHeight - top}px)`;
    }

    const firstRow = Math.max(0, Math.floor(top / this.rowHeight));
    const lastRow = Math.min(this.rows - 1, Math.floor((top + this.height) / this.rowHeight));
    if (!ended) {
      this.drawCurrentBeat(beat, row);
    }
    for (let r = firstRow; r <= lastRow; r++) {
      this.drawGrid(r);
    }
    if (this.part.buttons === 'drums') {
      this.part.notes.forEach((note, index) => this.drawDrumNote(note, states[index], firstRow, lastRow));
    } else {
      this.part.notes.forEach((note, index) => this.drawNote(note, states[index], beat, firstRow, lastRow));
    }
    this.drawTempoChanges(firstRow, lastRow, time);
    if (!ended) {
      this.drawLine(beat, row);
    }
    this.drawEffects(now);
  }

  // Tempo changes, in the rows in view, over the notes and below the line's
  // triangles.
  drawTempoChanges(firstRow, lastRow, time) {
    const changes = this.song.tempoChanges;
    if (!changes?.length) {
      return;
    }
    const directions = tempoDirections(this.song);
    const rows = new Map();
    changes.forEach((change, i) => {
      const row = this.rowOf(change.beat);
      if (row >= firstRow && row <= lastRow && directions[i] !== 0) {
        if (!rows.has(row)) {
          rows.set(row, []);
        }
        rows.get(row).push(this.tempoArrows(change, directions[i] > 0, row, time));
      }
    });
    const spacing = this.beatWidth * TEMPO_WIDTH / 3;
    const gap = spacing * (1 - TEMPO_THICKNESS);
    for (const [row, markers] of rows) {
      for (const arrow of arrangeArrows(markers, gap)) {
        this.drawTempoArrow(arrow, row);
      }
    }
  }

  // The three arrows of the marker for `change`, as arrangeArrows takes them.
  tempoArrows(change, faster, row, time) {
    const span = tempoMarkerSpan(change.beat);
    const spacing = (this.beatWidth * (span.end - span.start)) / 3;
    const thick = spacing * TEMPO_THICKNESS;
    const depth = this.headSize * TEMPO_HEIGHT * TEMPO_DEPTH;
    // Each arrow centred in its third of the marker.
    const left = this.x(span.start, row) + (spacing - thick - depth) / 2;
    const lit = this.reducedMotion.matches ? -1 : litArrow(time - change.time, change.tempo);
    return [0, 1, 2].map((i) => ({ start: left + i * spacing, end: left + i * spacing + thick, faster, lit: i === lit }));
  }

  // One arrow, its band from `start` to `end` and its point beyond, with
  // the points on the top edge of the row's display area, so it is clear
  // which row it belongs to.
  drawTempoArrow({ start, end, faster, lit }, row) {
    const context = this.context;
    const height = this.headSize * TEMPO_HEIGHT;
    const depth = height * TEMPO_DEPTH;
    const middle = this.headTop(row) - this.reach;
    const top = middle - height / 2;
    const bottom = middle + height / 2;
    context.fillStyle = faster ? this.colors.tempoFaster : this.colors.tempoSlower;
    context.globalAlpha = lit ? TEMPO_LIT_ALPHA : TEMPO_ALPHA;
    context.beginPath();
    context.moveTo(start, top);
    context.lineTo(end, top);
    context.lineTo(end + depth, middle);
    context.lineTo(end, bottom);
    context.lineTo(start, bottom);
    context.lineTo(start + depth, middle);
    context.closePath();
    context.fill();
    context.globalAlpha = 1;
  }

  // A faint band behind the beat the line is in, in the current row, as tall
  // as the row's display area. It moves on at each beat.
  drawCurrentBeat(beat, row) {
    const start = Math.floor(beat);
    if (start >= this.song.lengthBeats) {
      return;
    }
    const context = this.context;
    const top = this.headTop(row) - this.reach;
    const bottom = this.headTop(row) + this.notesHeight + this.reach;
    const x0 = Math.round(this.x(start, row)) + 0.5;
    const x1 = Math.round(this.x(start + 1, row)) + 0.5;
    context.fillStyle = this.colors.currentBeat;
    context.fillRect(x0, top, x1 - x0, bottom - top);
  }

  // Three levels of line across the row's display area: bar lines, beat
  // marks, and fainter sixteenth-note lines between them.
  drawGrid(row) {
    const context = this.context;
    const top = this.headTop(row) - this.reach;
    const bottom = this.headTop(row) + this.notesHeight + this.reach;
    const steps = Math.round(1 / SIXTEENTH);
    context.lineWidth = 1;
    for (let i = 0; i <= this.beatsPerRow * steps; i++) {
      const beat = this.rowStart(row) + i / steps;
      if (beat > this.song.lengthBeats) {
        break;
      }
      const x = Math.round(this.x(beat, row)) + 0.5;
      // Bar lines, including the count-in's, and the end of the song are
      // strong. The count-in is a whole number of bars, so its bar lines
      // follow the song's time signature.
      const strong = beat % this.song.beatsPerBar === 0 || beat === this.song.lengthBeats;
      const onBeat = i % steps === 0;
      context.strokeStyle = strong ? this.colors.gridStrong : onBeat ? this.colors.grid : this.colors.gridFaint;
      context.beginPath();
      context.moveTo(x, top);
      context.lineTo(x, bottom);
      context.stroke();
    }
  }

  // A pressed note is erased (correct) or faded (wrong) from its start up to
  // the line, or up to where it was released. The rest stays fully visible.
  drawNote(note, state, beat, firstRow, lastRow) {
    const context = this.context;
    const start = note.startBeat;
    const end = start + note.lengthBeats;
    const pressed = state.result === 'correct' || state.result === 'wrong';
    let treatedEnd = start;
    if (pressed) {
      // A release the scoring treats as held to the end shows that way too.
      // An early release leaves the remaining time rounded to the note's grid:
      // sixteenth notes, or thirds of a beat for a triplet. A press always
      // takes some time, so at least one grid step goes, however quick it was.
      const held = state.releaseTime === null || heldToEnd(note, state.releaseTime);
      const remainingBeats = end - this.song.tempoMap.beatAt(state.releaseTime);
      const roundedBeat = end - Math.round(remainingBeats / note.gridBeats) * note.gridBeats;
      const releaseBeat = held ? Infinity : Math.max(roundedBeat, start + note.gridBeats);
      treatedEnd = clamp(Math.min(beat, releaseBeat), start, end);
    }
    const startRow = this.rowOf(start);
    const started = pressed && treatedEnd > start;
    // On a correct press, even an early one, the number goes and the head drops
    // to the height of the tail, together with the hit effect.
    const playing = state.result === 'correct';

    for (let r = Math.max(startRow, firstRow); r <= lastRow && this.rowStart(r) < end; r++) {
      const segmentStart = Math.max(start, this.rowStart(r));
      const segmentEnd = Math.min(end, this.rowStart(r + 1));
      const x0 = this.x(segmentStart, r);
      // A bar that carries on to the next row runs to the row's end with no gap.
      const x1 = this.x(segmentEnd, r) - (segmentEnd < end ? 0 : this.size(BAR_GAP));
      if (x1 <= x0) {
        continue;
      }
      const y = this.headTop(r);
      const height = this.headSize;
      const split = clamp(this.x(clamp(treatedEnd, segmentStart, segmentEnd), r), x0, x1);
      context.save();
      this.traceNote(x0, x1, y, r === startRow && !playing, r > startRow, segmentEnd < end);
      context.clip();
      context.fillStyle = this.noteColor(note);
      if (state.result === 'wrong') {
        context.globalAlpha = FADED_ALPHA;
        context.fillRect(x0, y, split - x0, height);
        context.globalAlpha = 1;
      }
      context.fillRect(split, y, x1 - split, height);
      context.restore();
    }

    if (startRow < firstRow || startRow > lastRow) {
      return;
    }
    if (playing) {
      return;
    }
    const x = this.x(start, startRow);
    const y = this.headTop(startRow);
    context.globalAlpha = started ? FADED_ALPHA : 1;
    // The number sits on a square badge so it reads the same on every colour.
    // The badge and its number grow with the head, keeping their proportions.
    // Beginner mode keeps the badge but shows no number, since any button plays.
    const headScale = this.headSize / HEAD_SIZE;
    const inset = BADGE_INSET * headScale;
    const badge = this.headSize - 2 * inset;
    context.fillStyle = this.colors.badge;
    context.beginPath();
    roundedRect(context, x + inset, y + inset, badge, badge, BADGE_RADIUS * headScale);
    context.fill();
    if (this.difficulty !== 'beginner') {
      context.fillStyle = this.colors.badgeText;
      drawCentered(context, String(note.button), x + this.headSize / 2, y + this.headSize / 2, 600, FONT_SIZE * headScale);
    }
    if (this.difficulty === 'advanced' && (note.sharp || note.octave)) {
      this.drawMark(note, x, y);
    }
    context.globalAlpha = 1;
  }

  // A drum note is a head in the shape of its group, solid colour with an
  // outline like the modifier buttons', and its number in white with a
  // near-black outline, which reads on every colour, pale and bright. The
  // number has no badge, unlike other parts. Beginner mode, where any button
  // plays, shows no numbers. A correct hit takes the head away with the hit
  // effect, a wrong one fades it, and a missed one leaves it.
  drawDrumNote(note, state, firstRow, lastRow) {
    if (state.result === 'correct') {
      return;
    }
    const { row, size, x, y } = this.drumHeadBox(note);
    if (row < firstRow || row > lastRow) {
      return;
    }
    const context = this.context;
    const headScale = size / HEAD_SIZE;
    const shape = drumHeadShape(note.button, this.difficulty);
    const radius = BAR_RADIUS * headScale;
    // A wrong hit fades less than a bar does, and keeps its outline, so that
    // a light head does not vanish and look hit.
    const wrong = state.result === 'wrong';
    context.globalAlpha = wrong ? DRUM_FADED_ALPHA : 1;
    context.fillStyle = this.noteColor(note);
    context.beginPath();
    cornerRect(context, x, y, size, size, drumHeadCorners(shape, size, radius));
    context.fill();
    context.globalAlpha = 1;
    // The outline is inside the head, so it keeps its size and the
    // separator.
    const edge = this.size(DRUM_EDGE);
    const inner = size - edge;
    context.lineWidth = edge;
    context.strokeStyle = this.colors.muted;
    context.beginPath();
    cornerRect(context, x + edge / 2, y + edge / 2, inner, inner, drumHeadCorners(shape, inner, Math.max(0, radius - edge / 2)));
    context.stroke();
    context.globalAlpha = wrong ? DRUM_FADED_ALPHA : 1;
    if (this.difficulty !== 'beginner') {
      context.lineJoin = 'round';
      context.lineWidth = DRUM_NUMBER_OUTLINE * headScale;
      context.strokeStyle = this.colors.numberOutline;
      context.fillStyle = this.colors.onNote;
      drawCentered(context, String(note.button), x + size / 2, y + size / 2, 600, FONT_SIZE * headScale, true);
    }
    context.globalAlpha = 1;
  }

  // The modifiers held now, which move their marks onto the heads.
  setModifiers({ sharp, octave }) {
    this.modifiers = { sharp, octave };
  }

  // The modifiers' mark above the head at (x, y). With both, the semitone
  // half is on the left and the octave half on the right.
  drawMark(note, x, y) {
    const context = this.context;
    const height = this.size(MARK_HEIGHT);
    const top = y - this.size(MARK_GAP) - height;
    const round = height / 2;
    const pieces = [];
    if (note.sharp && note.octave) {
      const half = this.headSize / 2;
      pieces.push({ x, width: half, left: round, right: 0, modifier: 'sharp' });
      pieces.push({ x: x + half, width: half, left: 0, right: round, modifier: 'octave' });
    } else if (note.sharp) {
      pieces.push({ x, width: this.headSize, left: round, right: 0, modifier: 'sharp' });
    } else {
      pieces.push({ x, width: this.headSize, left: 0, right: round, modifier: 'octave' });
    }
    const both = this.modifiers.sharp && this.modifiers.octave;
    for (const piece of pieces) {
      const moved = both ? note.sharp && note.octave : this.modifiers[piece.modifier];
      const pieceTop = moved ? top + this.size(MARK_GAP) : top;
      context.fillStyle = this.colors[piece.modifier];
      context.beginPath();
      topRoundedRect(context, piece.x, pieceTop, piece.width, height, piece.left, piece.right);
      context.fill();
      context.fillStyle = this.colors.symbol;
      const symbols = this.part.buttons === 'chords' ? CHORD_MARK_SYMBOLS : MARK_SYMBOLS;
      drawCentered(context, symbols[piece.modifier], piece.x + piece.width / 2, pieceTop + height / 2, 700, this.size(SYMBOL_SIZE));
    }
  }

  // One row's piece of a note, from x0 to x1: a square head that curves into
  // a thinner tail, drawn as one shape. A note carried over from the row above
  // is tail only, and a note no longer than its head is head only. Where a note
  // breaks between rows, both sides of the break are square.
  traceNote(x0, x1, top, withHead, fromRowAbove, toRowBelow) {
    const context = this.context;
    const radius = this.size(BAR_RADIUS);
    const startRadius = fromRowAbove ? 0 : radius;
    const endRadius = toRowBelow ? 0 : radius;
    const tailTop = top + (this.headSize - this.tailHeight) / 2;
    const tailBottom = tailTop + this.tailHeight;
    const bottom = top + this.headSize;
    const headEnd = x0 + this.headSize;
    context.beginPath();
    if (!withHead) {
      roundedRect(context, x0, tailTop, x1 - x0, tailBottom - tailTop, startRadius, endRadius);
      return;
    }
    if (x1 - headEnd < 1) {
      roundedRect(context, x0, top, x1 - x0, bottom - top, radius, endRadius);
      return;
    }
    const join = Math.min(this.size(JOIN_LENGTH), (x1 - headEnd) / 2);
    const tailEndRadius = Math.min(endRadius, x1 - headEnd - join);
    context.moveTo(x0 + radius, top);
    context.lineTo(headEnd - radius, top);
    context.bezierCurveTo(headEnd, top, headEnd, tailTop, headEnd + join, tailTop);
    context.arcTo(x1, tailTop, x1, tailBottom, tailEndRadius);
    context.arcTo(x1, tailBottom, headEnd, tailBottom, tailEndRadius);
    context.lineTo(headEnd + join, tailBottom);
    context.bezierCurveTo(headEnd, tailBottom, headEnd, bottom, headEnd - radius, bottom);
    context.arcTo(x0, bottom, x0, top, radius);
    context.arcTo(x0, top, headEnd, top, radius);
    context.closePath();
  }

  // The current position is shown by two triangles, with no line between
  // them: one above the row's display area pointing down, and one below it
  // pointing up. They bounce once per beat, closest to the display area on the
  // beat, including through the count-in.
  drawLine(beat, row) {
    const context = this.context;
    const x = this.x(beat, row);
    const top = this.headTop(row) - this.reach;
    const bottom = this.headTop(row) + this.notesHeight + this.reach;
    const landing = squash(beat);
    const distance = this.size(TRIANGLE_GAP + BOUNCE * bounce(beat));
    const height = this.size(TRIANGLE_HEIGHT) * (1 - SQUASH * landing);
    const halfWidth = (this.size(TRIANGLE_WIDTH) / 2) * (1 + SQUASH * SQUASH_WIDEN * landing);
    context.lineJoin = 'round';
    context.lineWidth = 2 * this.size(TRIANGLE_OUTLINE);
    context.strokeStyle = this.colors.background;
    context.fillStyle = this.colors.position;
    for (const [tip, direction] of [[top - distance, 1], [bottom + distance, -1]]) {
      this.traceTriangle(x, tip, halfWidth, height, direction);
      context.stroke();
      context.fill();
    }
  }

  // A triangle with rounded corners, its tip at (x, tip), pointing down for
  // `direction` 1 and up for -1.
  traceTriangle(x, tip, halfWidth, height, direction) {
    const context = this.context;
    const base = tip - direction * height;
    const corners = [[x, tip], [x + halfWidth, base], [x - halfWidth, base]];
    const radius = this.size(TRIANGLE_RADIUS);
    context.beginPath();
    context.moveTo((corners[2][0] + x) / 2, (corners[2][1] + tip) / 2);
    corners.forEach((corner, i) => {
      const next = corners[(i + 1) % 3];
      context.arcTo(corner[0], corner[1], next[0], next[1], radius);
    });
    context.closePath();
  }

  drawEffects(now) {
    const context = this.context;
    this.effects = this.effects.filter((effect) => now - effect.born < HIT_DURATION);
    context.lineWidth = 3;
    for (const effect of this.effects) {
      context.strokeStyle = effect.color;
      const progress = (now - effect.born) / HIT_DURATION;
      context.globalAlpha = 1 - progress;
      context.beginPath();
      const { x, y, size } = this.headCenter(effect.note);
      // The effect grows with the head.
      context.arc(x, y, ((8 + 28 * progress) * size) / HEAD_SIZE, 0, Math.PI * 2);
      context.stroke();
    }
    context.globalAlpha = 1;
  }
}
