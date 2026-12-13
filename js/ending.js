// The end of a song on the play screen. See "End of a song" in
// docs/design.md. As the last bar ends, the line goes and the roll
// scrolls on to the score area, which comes to rest at the top of the
// view. Shortly after, the keys sink away. Times are in seconds. No DOM
// here.

// `delay` after the last bar, the keys sink out of the bottom edge, as
// they rose in at the start: each takes `sink`, `step` after the one
// before. In beginner mode they sink together. The modifier row sinks with
// them, from the start. With reduced motion, all fade out over `fade`.
// The keys still sound until they start to sink, but are not scored, and
// stop as they start, so that a key never lights up as it goes.
export const SINK = {
  delay: 0.5,
  sink: 0.35,
  step: 0.05,
  fade: 0.3,
};

// How long the keys take to sink, from when they start, for the mode and
// whether the device asks for reduced motion.
export function sinkLength({ difficulty, reducedMotion }) {
  if (reducedMotion) {
    return SINK.fade;
  }
  if (difficulty === 'beginner') {
    return SINK.sink;
  }
  return 7 * SINK.step + SINK.sink;
}

// The scroll starts at the speed the roll had as the song ended, a row
// per bar group at its last tempo, and changes smoothly over `change` to
// a row every `rowTime`, as a bar of 4/4 at 120 BPM, whatever the song's
// tempo and time signature. It keeps that pace, then slows smoothly to a
// stop over `stop`. So every song's scroll takes about the same time.
export const END_SCROLL = {
  rowTime: 2,
  change: 0.8,
  stop: 0.8,
};

// The share of the way from one speed to another at `u`, from 0 to 1,
// easing in and out, and the distance it covers by then, as a share of
// `u` at full speed: the integral of the first.
function ease(u) {
  return u * u * (3 - 2 * u);
}

function easeDistance(u) {
  return u * u * u - (u * u * u * u) / 2;
}

// The parts of a scroll over `distance` from `speed` to `target`, in
// pixels and pixels per second: the change of speed, the steady part and
// the stop, each { length, distance }. A scroll too short for all of the
// change and the stop at the full lengths, as after a very fast song,
// changes over a shorter time, with no steady part.
function scrollParts(distance, speed, target) {
  const stop = { length: END_SCROLL.stop, distance: (END_SCROLL.stop * target) / 2 };
  let changeLength = END_SCROLL.change;
  if ((changeLength * (speed + target)) / 2 + stop.distance > distance) {
    changeLength = (2 * Math.max(0, distance - stop.distance)) / (speed + target);
  }
  const change = { length: changeLength, distance: (changeLength * (speed + target)) / 2 };
  const steadyDistance = Math.max(0, distance - change.distance - stop.distance);
  const steady = { length: steadyDistance / target, distance: steadyDistance };
  return { change, steady, stop };
}

// How long the scroll takes over `distance`, starting at `speed` and
// moving at `target` for most of the way.
export function endScrollLength(distance, speed, target) {
  if (distance <= 0) {
    return 0;
  }
  const { change, steady, stop } = scrollParts(distance, speed, target);
  return change.length + steady.length + stop.length;
}

// How far the scroll has gone `elapsed` seconds after the song's end.
export function endScrollOffset(elapsed, distance, speed, target) {
  if (distance <= 0) {
    return 0;
  }
  if (elapsed <= 0) {
    return 0;
  }
  const { change, steady, stop } = scrollParts(distance, speed, target);
  let time = elapsed;
  if (time < change.length) {
    const u = time / change.length;
    return change.length * (speed * u + (target - speed) * easeDistance(u));
  }
  time -= change.length;
  if (time < steady.length) {
    return change.distance + target * time;
  }
  time -= steady.length;
  if (time < stop.length) {
    const u = time / stop.length;
    return change.distance + steady.distance + stop.length * target * (u - easeDistance(u));
  }
  return distance;
}
