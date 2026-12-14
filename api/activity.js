// What the recipient did with each door: when they first opened it, and any reaction.
//   POST /api/activity {id, day, open?: true, heart?: bool, reply?: string}   (anyone with the link)
//   GET  /api/activity?id=ID   (x-edit-key: K)  -> { days: { [day]: {openedAt, heart, reply, reactedAt} } }  (creator only)
import { put } from '@vercel/blob';
import { ID_RE, hash, secretName, loadCalendar, readBlob, readJson, listAll, doorISO, earliestToday } from './_lib.js';

const pathFor = (id, day) => `activity/${secretName(id)}/${day}.json`;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'POST') {
      const body = await readJson(req, 16 * 1024);
      const id = String(body.id || ''), day = Number(body.day);
      if (!ID_RE.test(id)) return res.status(400).json({ error: 'Bad id' });
      const cal = await loadCalendar(id);
      if (!cal) return res.status(404).json({ error: 'Not found' });
      if (!Number.isInteger(day) || day < 1 || day > cal.count) return res.status(400).json({ error: 'Bad day' });
      if (cal.lock !== false && doorISO(cal, day) > earliestToday()) return res.status(400).json({ error: 'This door is still locked' });
      const now = new Date().toISOString();
      const rec = (await readBlob(pathFor(id, day))) || {};
      if (body.open && !rec.openedAt) rec.openedAt = now;
      if (typeof body.heart === 'boolean') { rec.heart = body.heart; rec.reactedAt = now; rec.openedAt ||= now; }
      if (typeof body.reply === 'string') { rec.reply = body.reply.trim().slice(0, 280); rec.reactedAt = now; rec.openedAt ||= now; }
      await put(pathFor(id, day), JSON.stringify(rec), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60 });
      return res.status(200).json(rec);
    }
    if (req.method === 'GET') {
      const id = String(req.query.id || '');
      if (!ID_RE.test(id)) return res.status(400).json({ error: 'Bad id' });
      const cal = await loadCalendar(id);
      if (!cal) return res.status(404).json({ error: 'Not found' });
      if (cal.keyHash !== hash(req.headers['x-edit-key'] || '')) return res.status(403).json({ error: 'Not allowed' });
      const blobs = await listAll(`activity/${secretName(id)}/`);
      const days = {};
      await Promise.all(blobs.map(async (b) => {
        const m = /\/(\d+)\.json$/.exec(b.pathname);
        if (!m) return;
        try {
          const r = await fetch(`${b.url}?t=${Date.parse(b.uploadedAt) || Date.now()}`, { cache: 'no-store' });
          if (r.ok) days[m[1]] = await r.json();
        } catch {}
      }));
      return res.status(200).json({ days });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Something went wrong' });
  }
}
