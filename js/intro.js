// The explanations shown on the play screen before a song starts: the keys
// and modifier buttons rise in, opaque and with their numbers and symbols
// at full strength (see css/style.css). A short pause of fixed length
// follows the animation before the count-in starts. They fade to how they
// usually look over a fixed time, whatever the tempo, from when the roll
// begins to scroll. The fade is cut short if needed so that it ends one
// beat before the song starts. Times are in seconds: song times are
// negative before beat 0. No DOM here.

// The animation, which js/main.js hands to the CSS. Each key takes `rise`
// to rise in, `step` after the one before. In beginner mode they rise
// together after `beginnerDelay`. Where the modifier row is shown, it
// slides up at `roomStart` and takes `room`. With reduced motion, all
// fade in over `fade`.
export const REVEAL = {
  rise: 0.35,
  step: 0.05,
  beginnerDelay: 0.15,
  roomStart: 0.75,
  room: 0.4,
  fade: 0.3,
};

// The pause between the end of the animation and the count-in, and the
// fade.
export const INTRO_PAUSE = 0.55;
export const INTRO_FADE = 0.5;

// How long the animation takes, for the mode, whether the modifier row is
// shown, and whether the device asks for reduced motion.
export function revealLength({ difficulty, modifierRow, reducedMotion }) {
  if (reducedMotion) {
    return REVEAL.fade;
  }
  if (modifierRow) {
    return REVEAL.roomStart + REVEAL.room;
  }
  if (difficulty === 'beginner') {
    return REVEAL.beginnerDelay + REVEAL.rise;
  }
  return 7 * REVEAL.step + REVEAL.rise;
}

// The longest the animation can take, which a group waits for, since its
// players can be in different modes.
export const LONGEST_REVEAL = revealLength({ modifierRow: true });

// How strongly the explanations show at `time`, from 1 to 0. They fade over
// `fade` seconds from `fadeStart`, when the roll begins to scroll, ending
// one beat before beat 0 at the latest, by the song's `tempoMap`.
export function introStrength(time, { fadeStart, tempoMap, fade }) {
  const end = Math.min(fadeStart + fade, tempoMap.timeAt(-1));
  if (time >= end) {
    return 0;
  }
  if (time <= fadeStart) {
    return 1;
  }
  return (end - time) / (end - fadeStart);
}
