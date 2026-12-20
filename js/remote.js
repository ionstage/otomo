// What a player's note sent from another device may hold, checked before it
// is played or passed on. See "Multiple devices" in section 9 of
// docs/design.md.
//
// A note is one of:
// - { action: 'on', sound, midis, loudness }: a note or chord starts,
//   replacing the player's sounding one. A scale part sends one pitch, a
//   chord part several.
// - { action: 'pitch', midis }: the sounding note or chord changes, as
//   modifiers pressed just after it do.
// - { action: 'off' }: the sounding note or chord ends.
// - { action: 'hit', drum, loudness }: a drum sound, from 0 to 9, which
//   rings out on its own.
// The loudness is the one the player's own device plays it at (see
// song.js). Devices from before loudness was added send none, which is 1.

// No chord has more notes than this, so a bad message cannot start hundreds
// of voices.
import { MAX_CHORD_NOTES } from './chords.js';

export { MAX_CHORD_NOTES };

// Louder than any note can be, so a bad message cannot blast the speakers.
export const MAX_LOUDNESS = 2;

// The loudness in `message`, 1 if it has none, or null if it is not valid.
function readLoudness(message) {
  if (message.loudness === undefined) {
    return 1;
  }
  const value = message.loudness;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_LOUDNESS ? value : null;
}

function readMidis(message) {
  // Older devices sent a single `midi`.
  const midis = Array.isArray(message.midis) ? message.midis : [message.midi];
  const valid = midis.length >= 1 && midis.length <= MAX_CHORD_NOTES &&
    midis.every((midi) => Number.isInteger(midi) && midi >= 0 && midi <= 127);
  return valid ? [...midis] : null;
}

// The note in `message`, with only the fields it needs, or null if it is not
// a valid note.
export function readNote(message) {
  if (typeof message !== 'object' || message === null) {
    return null;
  }
  switch (message.action) {
    case 'on': {
      const midis = readMidis(message);
      const loudness = readLoudness(message);
      return midis && loudness !== null && typeof message.sound === 'string'
        ? { action: 'on', sound: message.sound, midis, loudness }
        : null;
    }
    case 'pitch': {
      const midis = readMidis(message);
      return midis ? { action: 'pitch', midis } : null;
    }
    case 'off':
      return { action: 'off' };
    case 'hit': {
      const loudness = readLoudness(message);
      return Number.isInteger(message.drum) && message.drum >= 0 && message.drum <= 9 && loudness !== null
        ? { action: 'hit', drum: message.drum, loudness }
        : null;
    }
    default:
      return null;
  }
}
