// The player's own songs, kept in the browser's IndexedDB, shared by the
// game and the composition page, which are on the same site. Each is
// { id, text, added, locked }: the song's text as written, when it was
// first saved, and whether it is locked. A locked song cannot be changed
// or deleted until it is unlocked, and is duplicated to make a copy to
// change. See "Players' own songs" in section 9 of docs/design.md.

const DATABASE = 'otomo';
const STORE = 'songs';

let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = null;
      reject(request.error);
    };
  });
  return opening;
}

async function run(mode, work) {
  const database = await open();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, mode);
    const result = {};
    work(transaction.objectStore(STORE), result);
    transaction.oncomplete = () => resolve(result.value);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

// Every kept song, in the order they were first saved. A song from before
// locking was added is unlocked.
export async function listSongs() {
  const songs = await run('readonly', (store, result) => {
    const request = store.getAll();
    request.onsuccess = () => {
      result.value = request.result;
    };
  });
  return songs.map((song) => ({ ...song, locked: song.locked === true })).sort((a, b) => a.added - b.added);
}

// Saves `text` as a new song, or over the song `id`, which keeps its place
// in the list. A locked song is not changed. Asks the browser to keep the
// site's storage (see keepStorage). Returns the song's id.
export async function saveSong(text, id = null) {
  const songId = id ?? newId();
  await run('readwrite', (store) => {
    const request = store.get(songId);
    request.onsuccess = () => {
      const existing = request.result;
      if (existing?.locked) {
        return;
      }
      store.put({ id: songId, text, added: existing?.added ?? Date.now(), locked: false });
    };
  });
  keepStorage();
  return songId;
}

export async function setLocked(id, locked) {
  await run('readwrite', (store) => {
    const request = store.get(id);
    request.onsuccess = () => {
      if (request.result) {
        store.put({ ...request.result, locked });
      }
    };
  });
}

// Deletes a song, unless it is locked.
export async function deleteSong(id) {
  await run('readwrite', (store) => {
    const request = store.get(id);
    request.onsuccess = () => {
      if (request.result && !request.result.locked) {
        store.delete(id);
      }
    };
  });
}

// Safari may clear a site's storage after seven days without a visit,
// unless the site's storage is kept. Browsers decide for themselves, and
// some ask the player, so the answer is not waited for.
export function keepStorage() {
  navigator.storage?.persist?.().catch(() => {});
}

// A copy's title: the song's own with " (copy)" after it, written into the
// first title line of its text.
export function copyText(text) {
  return text.replace(/^([ \t]*title:[ \t]*)(.*?)([ \t]*(\/\/.*)?)$/m, (line, start, title, end) => `${title ? start : `${start.trimEnd()} `}${title || 'Untitled'} (copy)${end}`);
}

// An id unique on this device. crypto.randomUUID needs a secure context,
// which a computer's address on the local network is not.
function newId() {
  return `own-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
