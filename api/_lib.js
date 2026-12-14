// Shared helpers for the API routes (files starting with "_" are not routes on Vercel).
import { head, list, put, del } from '@vercel/blob';
import crypto from 'node:crypto';

export const ID_RE = /^[A-Za-z0-9_-]{16,40}$/;
export const MEDIA_HOST = /\.public\.blob\.vercel-storage\.com$/;
export const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const rand = (n) => crypto.randomBytes(n).toString('base64url');

// Read a JSON blob by pathname, bypassing the CDN cache.
export async function readBlob(pathname) {
  try {
    const meta = await head(pathname);
    const r = await fetch(`${meta.url}?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

// Stored files are public by URL, so their names are derived from a server-only
// secret: knowing a link id is not enough to read the stored calendar directly
// (which would reveal doors that are still locked).
// The secret is LINK_SECRET if set, otherwise derived from the Blob store's own
// token (already a server-only secret, and tied to the same store).
export const serverSecret = (purpose) => {
  const base = process.env.LINK_SECRET || process.env.BLOB_READ_WRITE_TOKEN || '';
  return base ? crypto.createHmac('sha256', base).update(purpose).digest() : null;
};
const SECRET = serverSecret('calendar-file-names');
export const secretName = (id) => (SECRET ? crypto.createHmac('sha256', SECRET).update(String(id)).digest('base64url') : id);
export const calendarPath = (id) => `calendars/${secretName(id)}.json`;
const legacyPath = (id) => `calendars/${id}.json`;

export async function saveCalendar(id, json) {
  await put(calendarPath(id), json, { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60 });
}

export async function loadCalendar(id) {
  const cal = await readBlob(calendarPath(id));
  if (cal || calendarPath(id) === legacyPath(id)) return cal;
  // calendars saved before secret names: move them over on first read
  const old = await readBlob(legacyPath(id));
  if (!old) return null;
  try {
    await saveCalendar(id, JSON.stringify(old));
    const meta = await head(legacyPath(id));
    await del(meta.url);
  } catch {}
  return old;
}

// Every blob under a prefix (follows pagination).
export async function listAll(prefix) {
  const out = [];
  let cursor;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    out.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

export async function readJson(req, max = 2 * 1024 * 1024) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > max) throw new Error('Too large'); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

// ---- dates: door k falls on start + (k - 1) days (all as YYYY-MM-DD strings)
export function addDays(isoDate, n) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const doorISO = (cal, k) => addDays(cal.start, k - 1);

// The calendar date right now in a time zone, as YYYY-MM-DD.
export function todayIn(tz) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

// The latest date that has already begun somewhere on Earth (UTC+14).
// A door is released once its date has started in the earliest time zone,
// so nobody, anywhere, waits past their own midnight.
export const earliestToday = () => new Date(Date.now() + 14 * 3600e3).toISOString().slice(0, 10);

export function mediaUrls(cal) {
  const set = new Set();
  for (const day of Object.values(cal.days || {})) for (const it of day.items || []) if (it.src) set.add(it.src);
  return set;
}
