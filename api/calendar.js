// Stores and serves shared calendars as JSON in Vercel Blob.
//   GET  /api/calendar?id=ID            -> the calendar (public, read-only)
//   POST /api/calendar {calendar}        -> creates a link, returns {id, key}
//   POST /api/calendar {id, key, calendar} -> updates an existing link
import { put, head } from '@vercel/blob';
import crypto from 'node:crypto';

const ID_RE = /^[A-Za-z0-9_-]{16,40}$/;
const MAX_JSON = 2 * 1024 * 1024;
const MEDIA_HOST = /\.public\.blob\.vercel-storage\.com$/;

const pathFor = (id) => `calendars/${id}.json`;
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const rand = (n) => crypto.randomBytes(n).toString('base64url');

async function load(id) {
  try {
    const meta = await head(pathFor(id));
    const r = await fetch(`${meta.url}?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

const str = (v, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : undefined);

// Whitelist the calendar shape so nothing unexpected is stored or served.
function clean(cal) {
  if (!cal || typeof cal !== 'object' || !cal.days || typeof cal.days !== 'object') throw new Error('Invalid calendar');
  const TYPES = new Set(['note', 'photo', 'video', 'voice', 'song', 'giftcard', 'link', 'coupon']);
  const FIELDS = ['id', 'type', 'text', 'caption', 'url', 'title', 'artist', 'why', 'brand', 'amount', 'code', 'pin', 'redeemUrl', 'message', 'note', 'details', 'expires', 'src', 'mime'];
  const days = {};
  const count = Number.isInteger(cal.count) && cal.count >= 1 && cal.count <= 31 ? cal.count : 25;
  for (let d = 1; d <= count; d++) {
    const items = (cal.days[d] && Array.isArray(cal.days[d].items) ? cal.days[d].items : []).slice(0, 30);
    days[d] = {
      items: items.filter((it) => it && TYPES.has(it.type)).map((it) => {
        const o = {};
        for (const f of FIELDS) { const v = str(it[f]); if (v !== undefined && v !== '') o[f] = v; }
        if (o.src) {
          try { const u = new URL(o.src); if (u.protocol !== 'https:' || !MEDIA_HOST.test(u.hostname)) delete o.src; } catch { delete o.src; }
        }
        return o;
      }),
    };
  }
  return {
    id: str(cal.id, 64) || rand(8),
    title: str(cal.title, 120) || 'Our December',
    to: str(cal.to, 80) || '',
    from: str(cal.from, 80) || '',
    count,
    start: typeof cal.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(cal.start) ? cal.start : `${Number.isInteger(cal.year) ? cal.year : new Date().getFullYear()}-12-01`,
    lock: cal.lock !== false,
    order: cal.order === 'ordered' ? 'ordered' : 'shuffled',
    layout: cal.layout === 'tree' ? 'tree' : 'doors',
    days,
  };
}

async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > MAX_JSON) throw new Error('Too large'); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const id = String(req.query.id || '');
      if (!ID_RE.test(id)) return res.status(400).json({ error: 'Bad id' });
      const data = await load(id);
      if (!data) return res.status(404).json({ error: 'Not found' });
      delete data.keyHash;
      return res.status(200).json(data);
    }
    if (req.method === 'POST') {
      const body = await readJson(req);
      const calendar = clean(body.calendar);
      let id = body.id, key = body.key;
      if (id) {
        if (!ID_RE.test(String(id))) return res.status(400).json({ error: 'Bad id' });
        const existing = await load(id);
        if (!existing || existing.keyHash !== hash(key)) return res.status(403).json({ error: 'Not allowed to update this calendar' });
      } else {
        id = rand(12);
        key = rand(24);
      }
      const json = JSON.stringify({ ...calendar, keyHash: hash(key), savedAt: new Date().toISOString() });
      if (json.length > MAX_JSON) return res.status(413).json({ error: 'Calendar too large' });
      await put(pathFor(id), json, { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60 });
      return res.status(200).json({ id, key });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Something went wrong' });
  }
}
