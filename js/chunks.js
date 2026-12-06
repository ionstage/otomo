// Splits a message too large for one data channel message into pieces, and
// puts them back together on the other side. A song sent to the other
// players can be larger than the lobby's other messages, and browsers
// differ in the largest message a channel carries, so anything over a size
// every browser sends is split. Pure, so it can be tested.

// Characters in each piece. Sent as JSON in UTF-8, a piece is at most
// about six times this in bytes, under the 64 KiB every browser sends.
export const CHUNK_SIZE = 8_000;
// The largest message put back together, in characters. A song is limited
// well below this (see own-songs.js).
export const MAX_MESSAGE = 1_000_000;

// The messages to send for `message`, an object: itself, or pieces of
// { type: 'chunk', id, index, count, text } that join into its JSON.
// `id` tells apart the messages a sender splits.
export function splitMessage(message, id, size = CHUNK_SIZE) {
  const text = JSON.stringify(message);
  if (text.length <= size) {
    return [message];
  }
  const count = Math.ceil(text.length / size);
  const pieces = [];
  for (let index = 0; index < count; index++) {
    pieces.push({ type: 'chunk', id, index, count, text: text.slice(index * size, (index + 1) * size) });
  }
  return pieces;
}

// Puts pieces back together. receive(message) returns the message, for
// one that was not split or the last of its pieces, or null while pieces
// are missing, or for a piece that does not fit. The channel keeps order,
// so the pieces of a message arrive in order.
export function createAssembler(maxLength = MAX_MESSAGE) {
  const pending = new Map();
  return {
    receive(message) {
      if (message?.type !== 'chunk') {
        return message;
      }
      const { id, index, count, text } = message;
      if (!Number.isInteger(count) || count < 2 || count * CHUNK_SIZE > maxLength || typeof text !== 'string'
        || text.length > CHUNK_SIZE || !Number.isInteger(index)) {
        pending.delete(id);
        return null;
      }
      const parts = index === 0 ? [] : pending.get(id);
      if (!parts || parts.length !== index) {
        pending.delete(id);
        return null;
      }
      parts.push(text);
      if (parts.length < count) {
        pending.set(id, parts);
        return null;
      }
      pending.delete(id);
      try {
        return JSON.parse(parts.join(''));
      } catch {
        return null;
      }
    },
  };
}
