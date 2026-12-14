// Sharing without a server:
//  * "magic link": text-only content compressed into the URL hash
//  * "gift file": a single .json file that carries every photo / video / voice note
import { media, uid } from './db.js';

const MEDIA_TYPES = new Set(['photo', 'video', 'voice']);

function b64url(bytes) {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function pipe(bytes, Stream) {
  const stream = new Blob([bytes]).stream().pipeThrough(new Stream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function publicCopy(cal) {
  const days = {};
  let dropped = 0;
  for (const [d, day] of Object.entries(cal.days)) {
    const items = (day.items || []).filter((it) => {
      if (MEDIA_TYPES.has(it.type)) { dropped++; return false; }
      if (it.type === 'song' && it.mediaId && !it.url) { dropped++; return false; }
      return true;
    }).map((it) => { const c = { ...it }; delete c.mediaId; delete c.redeemed; return c; });
    if (items.length) days[d] = { items };
  }
  const { id, title, to, from, year, lock, order } = cal;
  return { data: { id, title, to, from, year, lock, order, days }, dropped };
}

export function countMedia(cal) {
  return publicCopy(cal).dropped;
}

export async function makeLink(cal) {
  const { data } = publicCopy(cal);
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let payload;
  if ('CompressionStream' in window) payload = 'z' + b64url(await pipe(bytes, CompressionStream));
  else payload = 'j' + b64url(bytes);
  return `${location.origin}${location.pathname}#c=${payload}`;
}

export async function readLink(hash) {
  const m = /[#&]c=([^&]+)/.exec(hash);
  if (!m) return null;
  const p = m[1];
  let bytes = unb64url(p.slice(1));
  if (p[0] === 'z') {
    if (!('DecompressionStream' in window)) throw new Error('This browser is too old to open the link. Please update it.');
    bytes = await pipe(bytes, DecompressionStream);
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

function blobToDataURL(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

export async function makeGiftFile(cal) {
  const files = {};
  for (const day of Object.values(cal.days)) {
    for (const it of day.items || []) {
      if (it.mediaId && !files[it.mediaId]) {
        const b = await media.blob(it.mediaId);
        if (b) files[it.mediaId] = await blobToDataURL(b);
      }
      if (it.posterId && !files[it.posterId]) {
        const b = await media.blob(it.posterId);
        if (b) files[it.posterId] = await blobToDataURL(b);
      }
    }
  }
  const clean = JSON.parse(JSON.stringify(cal));
  delete clean.role; delete clean.opened;
  for (const day of Object.values(clean.days)) for (const it of day.items || []) delete it.redeemed;
  const payload = { format: 'advent-calendar', version: 1, exportedAt: new Date().toISOString(), calendar: clean, media: files };
  const name = `advent-calendar${cal.to ? '-for-' + cal.to.toLowerCase().replace(/[^a-z0-9]+/g, '-') : ''}.json`;
  return new File([JSON.stringify(payload)], name, { type: 'application/json' });
}

// Returns a calendar object ready to save as "received" (media written to IndexedDB)
export async function readGiftFile(file) {
  const text = await file.text();
  let payload;
  try { payload = JSON.parse(text); } catch { throw new Error('That file is not an advent calendar.'); }
  if (payload.format !== 'advent-calendar' || !payload.calendar) throw new Error('That file is not an advent calendar.');
  const idMap = {};
  for (const [oldId, dataUrl] of Object.entries(payload.media || {})) {
    const blob = await (await fetch(dataUrl)).blob();
    idMap[oldId] = await media.save(blob, uid());
  }
  const cal = payload.calendar;
  for (const day of Object.values(cal.days || {})) {
    for (const it of day.items || []) {
      if (it.mediaId) it.mediaId = idMap[it.mediaId] || null;
      if (it.posterId) it.posterId = idMap[it.posterId] || null;
    }
  }
  return cal;
}

export async function shareOrDownload(file, text) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'An advent calendar for you', text });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  return 'downloaded';
}

export async function shareLink(url, text) {
  if (navigator.share) {
    try { await navigator.share({ title: 'An advent calendar for you', text, url }); return 'shared'; }
    catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
  }
  try { await navigator.clipboard.writeText(url); return 'copied'; }
  catch { return 'failed'; }
}
