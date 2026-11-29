// What a player's note sent from another device may hold, checked before it
// is played or passed on. See "Multiple devices" in section 9 of
// docs/design.md.
//
// A note is one of:
// - { action: 'on', sound, midis }: a note or chord starts, replacing the
//   player's sounding one. A scale part sends one pitch, a chord part
//   several.
// - { action: 'pitch', midis }: the sounding note or chord changes, as
//   modifiers pressed just after it do.
// - { action: 'off' }: the sounding note or chord ends.
// - { action: 'hit', drum }: a drum sound, from 0 to 9, which rings out on
//   its own.

// More notes than any chord needs, so a bad message cannot start hundreds
// of voices.
export const MAX_CHORD_NOTES = 8;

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
      return midis && typeof message.sound === 'string' ? { action: 'on', sound: message.sound, midis } : null;
    }
    case 'pitch': {
      const midis = readMidis(message);
      return midis ? { action: 'pitch', midis } : null;
    }
    case 'off':
      return { action: 'off' };
    case 'hit':
      return Number.isInteger(message.drum) && message.drum >= 0 && message.drum <= 9 ? { action: 'hit', drum: message.drum } : null;
    default:
      return null;
  }
}
