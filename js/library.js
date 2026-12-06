// The player's own songs, kept in the browser's IndexedDB, shared by the
// game and the composition page, which are on the same site. Each is
// { id, text, added }, the song's text as it came in. The song being
// written on the page is the draft, whose id is DRAFT_ID, and which "Try
// in the game" replaces each time. See "Players' own songs" in section 9
// of docs/design.md. Songs are checked before they are kept (see
// own-songs.js) and again when they are read.

const DATABASE = 'otomo';
const STORE = 'songs';

export const DRAFT_ID = 'draft';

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
    const request = work(transaction.objectStore(STORE));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

// Every kept song, oldest first, with the draft last.
export async function listSongs() {
  const songs = await run('readonly', (store) => store.getAll());
  return songs.sort((a, b) => (a.id === DRAFT_ID) - (b.id === DRAFT_ID) || a.added - b.added);
}

// Keeps `text` as a new song, or as the song `id` when given, and asks the
// browser to keep the site's storage (see keepStorage). Returns its id.
export async function saveSong(text, id = newId()) {
  await run('readwrite', (store) => store.put({ id, text, added: Date.now() }));
  keepStorage();
  return id;
}

export async function deleteSong(id) {
  await run('readwrite', (store) => store.delete(id));
}

// Safari may clear a site's storage after seven days without a visit,
// unless the site's storage is kept. Browsers decide for themselves, and
// some ask the player, so the answer is not waited for.
export function keepStorage() {
  navigator.storage?.persist?.().catch(() => {});
}

// An id unique on this device. crypto.randomUUID needs a secure context,
// which a computer's address on the local network is not.
function newId() {
  return `own-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
