// Tiny IndexedDB wrapper. Media is stored as ArrayBuffer + mime type
// (more reliable than Blob storage on older iOS Safari).
const DB_NAME = 'advent-calendar';
const VERSION = 1;
let dbp;

function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('calendars')) db.createObjectStore('calendars', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function run(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    const r = fn(s);
    if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const db = {
  get: (store, key) => run(store, 'readonly', (s) => s.get(key)),
  put: (store, val) => run(store, 'readwrite', (s) => s.put(val)),
  del: (store, key) => run(store, 'readwrite', (s) => s.delete(key)),
  all: (store) => run(store, 'readonly', (s) => s.getAll()),
};

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 16);

// ---------- media ----------
const urlCache = new Map();

export const media = {
  async save(blob, id = uid()) {
    const buf = await blob.arrayBuffer();
    await db.put('media', { id, type: blob.type || 'application/octet-stream', buf });
    return id;
  },
  async blob(id) {
    const rec = await db.get('media', id);
    if (!rec) return null;
    return new Blob([rec.buf], { type: rec.type });
  },
  async url(id) {
    if (!id) return '';
    if (urlCache.has(id)) return urlCache.get(id);
    const b = await media.blob(id);
    if (!b) return '';
    const u = URL.createObjectURL(b);
    urlCache.set(id, u);
    return u;
  },
  async remove(id) {
    if (urlCache.has(id)) { URL.revokeObjectURL(urlCache.get(id)); urlCache.delete(id); }
    await db.del('media', id);
  },
};

// Downscale large photos before storing so calendars stay light to share.
export async function compressImage(file, max = 1600, quality = 0.85) {
  try {
    if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 900_000) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
    return out || file;
  } catch {
    return file;
  }
}

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
