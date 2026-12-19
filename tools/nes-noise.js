// The NES noise channel, for the 8-bit drums: rendered by the sound tool
// into recordings, as the listening page that tuned them played it. See
// "NES noise" in the technical notes of docs/instruments-plan.md. Pure,
// so it can be tested.

// The NES's clock, and the noise channel's 16 periods in its cycles.
export const NES_CLOCK = 1789773;
export const NOISE_PERIODS = [4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762, 1016, 2034, 4068];

// One step of the 15-bit shift register: the new bit is bit 0 XOR bit 1,
// or bit 6 in short mode, shifted in at bit 14.
export function noiseStep(register, short = false) {
  const feedback = (register & 1) ^ ((short ? register >> 6 : register >> 1) & 1);
  return (register >> 1) | (feedback << 14);
}

// A noise drum at `rate` samples a second: the register, starting at 1,
// clocked at the period index `from`, moving to `to` over `sweep` seconds,
// its index rounded; its volume stepped down from 15 to 0 over `length`
// seconds, in 16 steps; the output the inverse of bit 0, as plus or minus
// the volume. It runs 20 ms past its length, silent there. `strikes`,
// each { at, volume }, strike it again `at` seconds in, its volume then
// stepping down from `volume` (0 to 15) over the rest of its length, where
// that is louder, as a game rewrites the volume to rattle a tambourine.
export function renderNoise({ from, to = from, sweep = 0, length, short = false, strikes = [] }, rate) {
  for (const index of [from, to]) {
    if (!Number.isInteger(index) || index < 0 || index >= NOISE_PERIODS.length) {
      throw new Error(`A noise period index is from 0 to ${NOISE_PERIODS.length - 1}.`);
    }
  }
  if (!(length > 0) || !(sweep >= 0)) {
    throw new Error('A noise drum needs its length, and a sweep of 0 or more seconds.');
  }
  for (const strike of strikes) {
    if (!(strike.at > 0 && strike.at < length) || !(strike.volume >= 0 && strike.volume <= 15)) {
      throw new Error('A strike is within the length, at a volume from 0 to 15.');
    }
  }
  const samples = new Float32Array(Math.ceil((length + 0.02) * rate));
  let register = 1;
  let phase = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const time = i / rate;
    const index = Math.round(sweep > 0 ? from + (to - from) * Math.min(1, time / sweep) : from);
    phase += NES_CLOCK / NOISE_PERIODS[index] / rate;
    while (phase >= 1) {
      register = noiseStep(register, short);
      phase -= 1;
    }
    let level = Math.max(0, Math.ceil(15 * (1 - time / length)));
    for (const strike of strikes) {
      if (time >= strike.at) {
        level = Math.max(level, Math.max(0, Math.ceil(strike.volume * (1 - (time - strike.at) / (length - strike.at)))));
      }
    }
    const volume = level / 15;
    samples[i] = (register & 1 ? -1 : 1) * volume;
  }
  return samples;
}

