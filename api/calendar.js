// Stores and serves shared calendars as JSON in Vercel Blob.
//   GET  /api/calendar?id=ID                  -> the calendar as the recipient may see it:
//                                                doors whose date has not begun yet come back empty
//   GET  /api/calendar?id=ID  (x-edit-key: K) -> the whole calendar, for the creator's other devices
//   POST /api/calendar {calendar}             -> creates a link, returns {id, key}
//   POST /api/calendar {id, key, calendar}    -> updates an existing link (and deletes media it no longer uses)
import { del } from '@vercel/blob';
import { ID_RE, MEDIA_HOST, hash, rand, loadCalendar, saveCalendar, readJson, doorISO, earliestToday, mediaUrls } from './_lib.js';

const MAX_JSON = 2 * 1024 * 1024;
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
    updated: Number.isFinite(cal.updated) ? cal.updated : Date.now(),
    days,
  };
}

// What the recipient receives: future doors are sent empty, so their contents
// cannot be peeked at before the day arrives.
function forRecipient(cal) {
  if (cal.lock === false) return { ...cal, withheld: [] };
  const today = earliestToday();
  const days = {}, withheld = [];
  for (const [k, day] of Object.entries(cal.days)) {
    if (doorISO(cal, +k) > today) { days[k] = { items: [] }; if (day.items && day.items.length) withheld.push(+k); }
    else days[k] = day;
  }
  return { ...cal, days, withheld };
}

// Remove uploaded photos / videos / voice notes that the new version no longer uses.
async function deleteUnused(before, after) {
  const keep = mediaUrls(after);
  const gone = [...mediaUrls(before)].filter((u) => {
    if (keep.has(u)) return false;
    try { const x = new URL(u); return MEDIA_HOST.test(x.hostname) && x.pathname.startsWith('/media/'); } catch { return false; }
  });
  if (gone.length) await del(gone).catch(() => {});
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const id = String(req.query.id || '');
      if (!ID_RE.test(id)) return res.status(400).json({ error: 'Bad id' });
      const data = await loadCalendar(id);
      if (!data) return res.status(404).json({ error: 'Not found' });
      const key = req.headers['x-edit-key'];
      const owner = !!key && data.keyHash === hash(key);
      if (key && !owner) return res.status(403).json({ error: 'Not allowed' });
      delete data.keyHash;
      return res.status(200).json(owner ? data : forRecipient(data));
    }
    if (req.method === 'POST') {
      const body = await readJson(req, MAX_JSON);
      const calendar = clean(body.calendar);
      let id = body.id, key = body.key, existing = null;
      if (id) {
        if (!ID_RE.test(String(id))) return res.status(400).json({ error: 'Bad id' });
        existing = await loadCalendar(id);
        if (!existing || existing.keyHash !== hash(key)) return res.status(403).json({ error: 'Not allowed to update this calendar' });
      } else {
        id = rand(12);
        key = rand(24);
      }
      const json = JSON.stringify({ ...calendar, keyHash: hash(key), savedAt: new Date().toISOString() });
      if (json.length > MAX_JSON) return res.status(413).json({ error: 'Calendar too large' });
      await saveCalendar(id, json);
      if (existing) await deleteUnused(existing, calendar);
      return res.status(200).json({ id, key, updated: calendar.updated });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Something went wrong' });
  }
}
