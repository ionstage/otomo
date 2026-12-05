// The tempo map: turns song beats into seconds and back. A song starts at
// one tempo and may change it in steps (see "MIDI conversion" in section 9
// of docs/design.md). A beat with a change inside it is partly at each
// tempo. Before beat 0, in the count-in, the start tempo applies. No DOM
// here.

// `changes` are { beat, tempo }, in order of beat, each after beat 0.
export function createTempoMap(startTempo, changes = []) {
  const steps = [{ beat: 0, time: 0, tempo: startTempo }];
  for (const change of changes) {
    const previous = steps[steps.length - 1];
    const time = previous.time + (change.beat - previous.beat) * (60 / previous.tempo);
    steps.push({ beat: change.beat, time, tempo: change.tempo });
  }

  // The last step at or before `value` of `key`, or the first step before
  // any.
  function stepAt(key, value) {
    let low = 0;
    let high = steps.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (steps[middle][key] <= value) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return steps[low];
  }

  return {
    steps,
    startTempo,
    // The time, in seconds from beat 0, of `beat`.
    timeAt(beat) {
      const step = stepAt('beat', beat);
      return step.time + (beat - step.beat) * (60 / step.tempo);
    },
    // The beat at `time` seconds from beat 0.
    beatAt(time) {
      const step = stepAt('time', time);
      return step.beat + (time - step.time) / (60 / step.tempo);
    },
    // The length in seconds of a beat at the tempo in effect at `beat`.
    beatLength(beat) {
      return 60 / stepAt('beat', beat).tempo;
    },
  };
}
