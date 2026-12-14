// Sharing without a server:
//  * "magic link": text-only content compressed into the URL hash
//  * "gift file": a single .json file that carries every photo / video / voice note
import { media, uid } from './db.js';

// ---------------------------------------------------------------- hosted links (Vercel Blob backend)
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/aac': 'aac', 'audio/webm': 'weba', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-m4a': 'm4a' };

// only the doors that are part of the calendar (extra ones stay private when the count shrinks)
const visibleDays = (cal) => Object.entries(cal.days).filter(([d]) => +d >= 1 && +d <= (cal.count || 25));

function mediaItems(cal) {
  const out = [];
  for (const [, day] of visibleDays(cal)) for (const it of day.items || []) if (it.mediaId) out.push(it);
  return out;
}

// Uploads every photo / video / voice note, then saves the calendar and returns
// { id, key }. Items get `remote` set so unchanged media is never re-uploaded;
// the caller persists the calendar afterwards.
export async function publish(cal, onProgress = () => {}) {
  const { upload } = await import('./vendor/blob-client.js');
  const pending = mediaItems(cal).filter((it) => !(it.remote && it.remote.mediaId === it.mediaId && it.remote.src));
  let done = 0;
  for (const it of pending) {
    onProgress({ done, total: pending.length, percentage: 0 });
    const blob = await media.blob(it.mediaId);
    if (!blob) continue;
    const type = (blob.type || 'application/octet-stream').split(';')[0];
    const name = `media/${it.type}-${uid()}.${EXT[type] || 'bin'}`;
    const res = await upload(name, blob, {
      access: 'public',
      handleUploadUrl: '/api/upload',
      contentType: type,
      multipart: blob.size > 20 * 1024 * 1024,
    });
    it.remote = { mediaId: it.mediaId, src: res.url, mime: type };
    done++;
    onProgress({ done, total: pending.length, percentage: 100 });
  }
  const calendar = JSON.parse(JSON.stringify({ ...cal, days: Object.fromEntries(visibleDays(cal)) }));
  for (const day of Object.values(calendar.days)) {
    for (const it of day.items || []) {
      if (it.mediaId && it.remote) { it.src = it.remote.src; it.mime = it.remote.mime; }
      delete it.mediaId; delete it.remote; delete it.redeemed; delete it.posterId;
    }
  }
  delete calendar.share; delete calendar.opened; delete calendar.role;
  const post = (body) => fetch('/api/calendar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let r = await post({ id: cal.share && cal.share.id, key: cal.share && cal.share.key, calendar });
  if (r.status === 403) r = await post({ calendar }); // link was lost: make a fresh one
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Could not save the calendar');
  return data;
}

// key: the creator's edit key, to get every door (for their other devices)
export async function fetchShared(id, key = null) {
  const r = await fetch(`/api/calendar?id=${encodeURIComponent(id)}`, { cache: 'no-store', headers: key ? { 'x-edit-key': key } : {} });
  if (r.status === 404) throw new Error('This calendar link no longer exists.');
  if (r.status === 403) throw new Error('This edit link is not valid any more.');
  if (!r.ok) throw new Error('Could not load the calendar. Check your connection.');
  return r.json();
}

// ---------------------------------------------------------------- activity (opens + reactions)
export async function postActivity(id, body) {
  const r = await fetch('/api/activity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...body }) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not send');
  return r.json();
}
export async function fetchActivity(id, key) {
  const r = await fetch(`/api/activity?id=${encodeURIComponent(id)}`, { cache: 'no-store', headers: { 'x-edit-key': key } });
  if (!r.ok) throw new Error('Could not load activity');
  return (await r.json()).days || {};
}

// ---------------------------------------------------------------- morning reminders (web push)
export const pushSupported = () => location.protocol === 'https:' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64ToBytes = (s) => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
export async function enableReminders(id) {
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('denied');
  const { publicKey } = await (await fetch('/api/push', { cache: 'no-store' })).json();
  if (!publicKey) throw new Error('Reminders are not available right now');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
  const r = await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, subscription: sub.toJSON(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone }) });
  if (!r.ok) throw new Error('Could not turn on reminders');
}
export async function disableReminders(id) {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) await fetch('/api/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, endpoint: sub.endpoint, off: true }) });
}

export const hostedLink = (id) => `${location.origin}/?c=${id}`;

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
  for (const [d, day] of visibleDays(cal)) {
    const items = (day.items || []).filter((it) => {
      if (MEDIA_TYPES.has(it.type)) { dropped++; return false; }
      if (it.type === 'song' && it.mediaId && !it.url) { dropped++; return false; }
      return true;
    }).map((it) => { const c = { ...it }; delete c.mediaId; delete c.redeemed; return c; });
    if (items.length) days[d] = { items };
  }
  const { id, title, to, from, count, start, lock, order, layout } = cal;
  return { data: { id, title, to, from, count, start, lock, order, layout, days }, dropped };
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
