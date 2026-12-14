// Morning reminders: "door 5 is ready".
//   GET  /api/push                         -> { publicKey }   (VAPID key the browser subscribes with)
//   POST /api/push {id, subscription, tz}  -> remember this phone for calendar id
//   POST /api/push {endpoint, off: true}   -> forget it
//   GET  /api/push?cron=1  (Vercel Cron; checks Authorization: Bearer CRON_SECRET when that is set)
//        -> sends today's reminder to every subscribed phone whose door for today has something inside
import webpush from 'web-push';
import { put, del } from '@vercel/blob';
import crypto from 'node:crypto';
import { ID_RE, hash, loadCalendar, readJson, listAll, doorISO, todayIn, serverSecret } from './_lib.js';

// VAPID keys: from env if set, otherwise derived (stable) from the server secret.
function vapidKeys() {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  const seed = serverSecret('vapid');
  if (!seed) return { publicKey: '', privateKey: '' };
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(seed);
  return { publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: seed.toString('base64url') };
}
const { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY } = vapidKeys();
const CRON_SECRET = process.env.CRON_SECRET || '';
// one file per phone and calendar; a phone can follow several calendars
const subPrefix = (endpoint) => `push/${hash(endpoint)}`;
const subPath = (endpoint, id) => `${subPrefix(endpoint)}-${hash(id).slice(0, 16)}.json`;

async function sendReminders() {
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://advent-calendar-rust-ten.vercel.app', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
  const blobs = await listAll('push/');
  const cals = new Map();
  let sent = 0, removed = 0;
  for (const b of blobs) {
    let rec;
    try { rec = await (await fetch(`${b.url}?t=${Date.now()}`, { cache: 'no-store' })).json(); } catch { continue; }
    if (!cals.has(rec.id)) cals.set(rec.id, await loadCalendar(rec.id));
    const cal = cals.get(rec.id);
    const today = todayIn(rec.tz);
    // calendar deleted, or its last door has passed: stop reminding
    if (!cal || doorISO(cal, cal.count) < today) { await del(b.url).catch(() => {}); removed++; continue; }
    if (rec.lastSent === today) continue;
    let k = 0;
    for (let d = 1; d <= cal.count; d++) if (doorISO(cal, d) === today) k = d;
    if (!k || !(cal.days[k] && cal.days[k].items && cal.days[k].items.length)) continue;
    const num = Number(today.slice(8, 10));
    const finale = k === cal.count;
    const payload = JSON.stringify({
      title: finale ? 'The last door is ready ✨' : `Door ${num} is ready ✨`,
      body: `${cal.from ? `${cal.from} left` : 'There’s'} something for you behind today’s door.`,
      url: `/?c=${rec.id}`,
      tag: `advent-${rec.id}`,
    });
    try {
      await webpush.sendNotification(rec.subscription, payload, { TTL: 12 * 3600 });
      sent++;
      await put(b.pathname, JSON.stringify({ ...rec, lastSent: today }), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60 });
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) { await del(b.url).catch(() => {}); removed++; }
    }
  }
  return { checked: blobs.length, sent, removed };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET' && req.query.cron) {
      // Vercel Cron sends the secret when CRON_SECRET is set. Without it a run is still
      // harmless: each phone gets at most one reminder a day (lastSent).
      if (CRON_SECRET && req.headers.authorization !== `Bearer ${CRON_SECRET}`) return res.status(401).json({ error: 'Unauthorized' });
      return res.status(200).json(await sendReminders());
    }
    if (req.method === 'GET') return res.status(200).json({ publicKey: VAPID_PUBLIC_KEY });
    if (req.method === 'POST') {
      const body = await readJson(req, 16 * 1024);
      if (body.off) {
        if (typeof body.endpoint !== 'string') return res.status(400).json({ error: 'Bad request' });
        const blobs = await listAll(typeof body.id === 'string' ? subPath(body.endpoint, body.id) : subPrefix(body.endpoint));
        if (blobs.length) await del(blobs.map((b) => b.url));
        return res.status(200).json({ ok: true });
      }
      const id = String(body.id || ''), sub = body.subscription;
      if (!ID_RE.test(id)) return res.status(400).json({ error: 'Bad id' });
      if (!sub || typeof sub.endpoint !== 'string' || !/^https:\/\//.test(sub.endpoint) || !sub.keys || typeof sub.keys.p256dh !== 'string' || typeof sub.keys.auth !== 'string') return res.status(400).json({ error: 'Bad subscription' });
      if (!(await loadCalendar(id))) return res.status(404).json({ error: 'Not found' });
      const tz = typeof body.tz === 'string' && body.tz.length < 64 ? body.tz : 'UTC';
      const rec = { id, tz, subscription: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, created: new Date().toISOString() };
      await put(subPath(sub.endpoint, id), JSON.stringify(rec), { access: 'public', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60 });
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Something went wrong' });
  }
}
