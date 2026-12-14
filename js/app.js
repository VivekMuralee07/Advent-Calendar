import { db, media, uid, compressImage } from './db.js';
import * as fx from './scene.js';
import { sound } from './audio.js';
import * as share from './share.js';
import { openRecorder, canRecord } from './recorder.js';
import { icon } from './icons.js';
import { treeSVG, STAR_SVG, SLOTS, PRESENT, seededShuffle } from './tree.js';
import { villageHTML, villageCols, pair as doorPair } from './village.js';

// ---------------------------------------------------------------- helpers
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };
const app = $('#app');
const overlays = $('#overlays');

const TYPES = {
  note: { label: 'note', icon: 'note' },
  photo: { label: 'photo', icon: 'photo' },
  video: { label: 'video note', icon: 'video' },
  voice: { label: 'voice note', icon: 'voice' },
  song: { label: 'song', icon: 'song' },
  giftcard: { label: 'gift card', icon: 'giftcard' },
  link: { label: 'link', icon: 'link' },
  coupon: { label: 'coupon', icon: 'coupon' },
};
const COLORS = ['ruby', 'gold', 'frost', 'emerald', 'plum', 'rose'];
const PATTERNS = ['plain', 'stripe', 'dots', 'flake'];
const SCENES = [
  { id: 'midnight', label: 'candlelight', icon: 'moon' },
  { id: 'aurora', label: 'evergreen', icon: 'sparkle' },
  { id: 'dawn', label: 'morning', icon: 'heart' },
];
const NOTE_PROMPTS = [
  'The moment I knew you were my person was…',
  'A memory of us I replay when I miss you…',
  'Three tiny things you do that I adore…',
  'Our next adventure should be…',
  'You make ordinary days feel like…',
  'If I could give you one thing this year…',
];

const state = {
  cal: null,
  mode: 'edit', // edit | view
  previewOpened: new Set(),
  peek: new Set(),
  editorDay: null,
  form: null,
  firstRender: true,
};

function safeUrl(u) {
  if (!u) return '';
  let s = String(u).trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try {
    const url = new URL(s);
    return /^https?:$/.test(url.protocol) ? url.href : '';
  } catch { return ''; }
}
const BLOB_HOST = /\.public\.blob\.vercel-storage\.com$/;
// local media lives in IndexedDB (mediaId); shared media is a Vercel Blob URL (src)
async function mediaSrc(it) {
  if (it.mediaId) return media.url(it.mediaId);
  if (!it.src) return '';
  try { const u = new URL(it.src); return u.protocol === 'https:' && BLOB_HOST.test(u.hostname) ? u.href : ''; } catch { return ''; }
}
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

function songEmbed(u) {
  const url = safeUrl(u);
  if (!url) return null;
  const x = new URL(url);
  const h = x.hostname.replace(/^www\./, '');
  let m;
  if (h === 'open.spotify.com' && (m = x.pathname.match(/(?:\/intl-[a-z-]+)?\/(track|album|playlist|episode|show)\/([A-Za-z0-9]+)/)))
    return { src: `https://open.spotify.com/embed/${m[1]}/${m[2]}?theme=0`, h: m[1] === 'track' ? 152 : 352, kind: 'spotify' };
  if (h === 'youtu.be') return { src: `https://www.youtube-nocookie.com/embed/${x.pathname.slice(1)}`, h: 'video', kind: 'youtube' };
  if (/(^|\.)youtube\.com$/.test(h)) {
    const id = x.searchParams.get('v') || (x.pathname.match(/\/(?:shorts|embed|live)\/([\w-]+)/) || [])[1];
    if (id) return { src: `https://www.youtube-nocookie.com/embed/${id}`, h: 'video', kind: 'youtube' };
  }
  if (h === 'music.apple.com') return { src: url.replace('music.apple.com', 'embed.music.apple.com'), h: x.searchParams.get('i') ? 175 : 450, kind: 'apple' };
  if (h === 'soundcloud.com') return { src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&color=%23ff5577&visual=true`, h: 300, kind: 'soundcloud' };
  return null;
}

// ---------------------------------------------------------------- dates
// A calendar has `count` doors (1..31) starting on `start` (YYYY-MM-DD).
// Door k opens on start + (k-1) days; content is keyed by door number k.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function defaultYear() {
  const n = new Date();
  return n.getMonth() === 11 && n.getDate() > 25 ? n.getFullYear() + 1 : n.getFullYear();
}
const clampCount = (n) => Math.min(31, Math.max(1, Math.round(+n) || 25));
// default first day: the last door lands on Christmas Day; 26+ doors start Dec 1
function defaultStart(count, year = defaultYear()) {
  return iso(new Date(year, 11, count <= 25 ? 26 - count : 1));
}
function parseISO(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
function doorDate(k, c = state.cal) {
  const s = parseISO(c.start) || new Date(defaultYear(), 11, 1);
  return new Date(s.getFullYear(), s.getMonth(), s.getDate() + k - 1);
}
const doorNum = (k, c) => doorDate(k, c).getDate();
const doorMonth = (k, c) => MONTHS[doorDate(k, c).getMonth()];
const doorShort = (k) => `${doorMonth(k).slice(0, 3)} ${doorNum(k)}`;
const doorLong = (k) => `${doorMonth(k)} ${doorNum(k)}`;
const doorList = (c = state.cal) => Array.from({ length: c.count }, (_, i) => i + 1);
// what the final, grand door celebrates
function finaleName(c = state.cal) {
  const d = doorDate(c.count, c);
  const md = d.getMonth() * 100 + d.getDate();
  return { 1124: 'Christmas Eve', 1125: 'Christmas Day', 1126: 'Boxing Day', 1131: "New Year's Eve", 1: "New Year's Day" }[md] || 'the final door';
}
function rangeText(c) {
  const a = doorDate(1, c), b = doorDate(c.count, c);
  const f = (d) => `${MONTHS[d.getMonth()].slice(0, 3)} ${d.getDate()}`;
  return c.count === 1 ? f(a) : `${f(a)} – ${f(b)}${b.getFullYear() !== a.getFullYear() ? ` ${b.getFullYear()}` : `, ${b.getFullYear()}`}`;
}
const todayMid = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
function isUnlocked(day) {
  const c = state.cal;
  if (!c.lock) return true;
  return new Date() >= doorDate(day);
}
const isToday = (day) => +doorDate(day) === +todayMid();
const daysUntil = (day) => Math.round((doorDate(day) - todayMid()) / 864e5);
const weekday = (d) => doorDate(d).toLocaleDateString(undefined, { weekday: 'long' });
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

function countdownText() {
  const c = state.cal;
  const t = todayMid();
  const first = doorDate(1), last = doorDate(c.count);
  if (t < first) return `${plural(Math.round((first - t) / 864e5), 'day')} until the first door`;
  const d = Math.round((last - t) / 864e5);
  const fin = finaleName();
  const xmas = fin === 'Christmas Day';
  if (d > 1) return xmas ? `${plural(d, 'sleep')} until Christmas` : `${plural(d, 'day')} until ${fin === 'the final door' ? 'the final door' : fin}`;
  if (d === 1) return xmas ? 'Christmas Eve · one more sleep' : 'one more sleep until the last door';
  if (d === 0) return xmas ? 'Merry Christmas!' : fin === "New Year's Day" ? 'Happy New Year!' : 'The final door is open today';
  return xmas ? 'Hope your Christmas was magical' : 'Every door is open now';
}

// ---------------------------------------------------------------- data
function newCalendar({ title, to, from, count = 25, start } = {}) {
  count = clampCount(count);
  const days = {};
  for (let d = 1; d <= count; d++) days[d] = { items: [] };
  return { id: uid(), role: 'mine', title: title || 'Our December', to: to || '', from: from || '', count, start: parseISO(start) ? start : defaultStart(count), lock: true, order: 'shuffled', days, created: Date.now(), opened: [] };
}
function normalise(cal) {
  cal.days = cal.days || {};
  cal.count = clampCount(cal.count || 25);
  if (!parseISO(cal.start)) cal.start = `${cal.year || defaultYear()}-12-01`; // legacy calendars: Dec 1-25
  delete cal.year;
  for (let d = 1; d <= cal.count; d++) { cal.days[d] = cal.days[d] || { items: [] }; cal.days[d].items = cal.days[d].items || []; }
  // doors beyond the count keep their content (so shrinking is reversible) but are hidden
  cal.opened = cal.opened || [];
  cal.lock = cal.lock !== false;
  cal.order = cal.order || 'shuffled';
  cal.layout = cal.layout === 'tree' && cal.count <= 25 ? 'tree' : 'doors';
  if (cal.count > 25) cal.layout = 'doors';
  return cal;
}
async function save() {
  state.cal.updated = Date.now();
  await db.put('calendars', state.cal);
  if (state.cal.role === 'mine' && state.cal.share) queueSync(state.cal);
}
// once a calendar has a magic link, every edit is pushed to it in the background,
// so the person you sent it to sees the change without a new link
let syncTimer = 0, syncing = null, syncAgain = false;
function queueSync(cal) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => runSync(cal), 2500);
}
async function runSync(cal) {
  if (syncing) { syncAgain = true; return; }
  if (!navigator.onLine) { addEventListener('online', () => queueSync(cal), { once: true }); return; }
  syncing = (async () => {
    try {
      const res = await share.publish(cal);
      cal.share = { id: res.id, key: res.key };
      if (res.updated) cal.syncedAt = Math.max(cal.syncedAt || 0, res.updated);
      await db.put('calendars', cal);
      toast('Saved to your shared link', 'check', 1800);
    } catch (err) {
      console.error(err);
      toast('Couldn’t update your shared link. Will retry.', 'x', 3000);
      setTimeout(() => queueSync(cal), 30000);
    }
  })();
  await syncing; syncing = null;
  if (syncAgain) { syncAgain = false; runSync(cal); }
}
async function setActive(cal) {
  state.cal = normalise(cal);
  localStorage.setItem('advent.active', cal.id);
  const want = cal.role === 'received' && cal.shareId ? `?c=${cal.shareId}` : '';
  if (location.search !== want && (want || /[?&]c=/.test(location.search))) history.replaceState(null, '', location.pathname + want);
  state.mode = cal.role === 'mine' ? (localStorage.getItem('advent.mode.' + cal.id) || 'edit') : 'view';
  state.previewOpened = new Set();
  state.peek = new Set();
}
const isOpened = (d) => (state.cal.role === 'mine' ? state.previewOpened.has(d) : state.cal.opened.includes(d));
async function markOpened(d) {
  if (state.cal.role === 'mine') { state.previewOpened.add(d); return; }
  if (!state.cal.opened.includes(d)) {
    state.cal.opened.push(d);
    state.cal.unreported = [...(state.cal.unreported || []), d];
    await save();
    reportOpens();
  }
}
// tell the creator which doors were opened (retried later when offline)
async function reportOpens(c = state.cal) {
  if (!c || c.role !== 'received' || !c.shareId || !(c.unreported || []).length || !navigator.onLine) return;
  for (const d of [...c.unreported]) {
    try { await share.postActivity(c.shareId, { day: d, open: true }); }
    catch (e) { if (!/locked|Bad day|Not found/.test(e.message)) break; }
    c.unreported = c.unreported.filter((x) => x !== d);
  }
  await db.put('calendars', c);
}
const fmtWhen = (t) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// ---------------------------------------------------------------- creator: other devices + activity
// Take a newer version saved from another device, keeping local copies of media we already have.
function mergeRemote(local, remote) {
  const mine = new Map();
  for (const day of Object.values(local.days || {})) for (const it of day.items || []) mine.set(it.id, it);
  const kept = new Set();
  for (const k of ['title', 'to', 'from', 'count', 'start', 'lock', 'order', 'layout']) if (remote[k] !== undefined) local[k] = remote[k];
  for (const [d, day] of Object.entries(remote.days || {})) {
    local.days[d] = { items: (day.items || []).map((it) => {
      const o = mine.get(it.id);
      if (o && o.mediaId && o.remote && o.remote.src === it.src) { kept.add(o.mediaId); const n = { ...it, mediaId: o.mediaId, remote: o.remote }; delete n.src; delete n.mime; return n; }
      return { ...it };
    }) };
  }
  for (const o of mine.values()) if (o.mediaId && !kept.has(o.mediaId) && !Object.values(local.days).some((day) => day.items.some((i) => i.mediaId === o.mediaId))) media.remove(o.mediaId);
  local.updated = local.syncedAt = remote.updated;
  return normalise(local);
}
let ownerSyncing = false;
async function syncOwner() {
  const c = state.cal;
  if (!c || c.role !== 'mine' || !c.share || !navigator.onLine || ownerSyncing) return;
  ownerSyncing = true;
  try {
    const remote = await share.fetchShared(c.share.id, c.share.key);
    const dirty = (c.updated || 0) > (c.syncedAt || 0);
    if (remote.updated && remote.updated > (c.syncedAt || 0) && !dirty && !syncing) {
      mergeRemote(c, remote);
      await db.put('calendars', c);
      if (state.cal === c && !$('.layer, .dz', overlays)) { state.firstRender = false; renderMain(); }
      toast('Updated with your edits from another device', 'check', 2600);
    } else if (dirty && !syncing) queueSync(c);
  } catch (err) { console.warn(err); }
  try {
    const act = await share.fetchActivity(c.share.id, c.share.key);
    const first = !c.activitySeen;
    const seen = c.activitySeen || {};
    const news = [];
    for (const [d, a] of Object.entries(act)) {
      const sig = `${a.openedAt || ''}|${a.heart ? 1 : 0}|${a.reply || ''}`;
      if (seen[d] !== sig) { news.push({ d: +d, a, old: seen[d] || '' }); seen[d] = sig; }
    }
    c.activity = act; c.activitySeen = seen;
    await db.put('calendars', c);
    if (news.length && !first) {
      const who = c.to || 'They';
      const reply = news.find((n) => n.a.reply && !n.old.endsWith(`|${n.a.reply}`));
      const heart = news.find((n) => n.a.heart && !/\|1\|/.test(n.old));
      const msg = reply ? `${who} replied on ${doorShort(reply.d)}: “${reply.a.reply}”`
        : heart ? `${who} sent a heart for ${doorShort(heart.d)}`
        : news.length === 1 ? `${who} opened ${doorShort(news[0].d)}` : `${who} opened ${news.length} doors`;
      toast(msg, 'heart', 4200);
    }
  } catch (err) { console.warn(err); }
  ownerSyncing = false;
}
const itemsOf = (d) => (state.cal.days[d] ||= { items: [] }).items;
const filledCount = () => doorList().filter((d) => itemsOf(d).length).length;
const openedCount = () => doorList().filter((d) => isOpened(d)).length;

// ---------------------------------------------------------------- toasts
function toast(msg, ic = 'sparkle', ms = 2800) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `${icon(ic)}<span>${msg}</span>`;
  $('#toasts').appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400); }, ms);
}

// ---------------------------------------------------------------- scene
function setScene(id) {
  const run = () => {
    document.body.dataset.scene = id;
    localStorage.setItem('advent.scene', id);
    const meta = $('meta[name="theme-color"]');
    meta.content = { midnight: '#0c0809', aurora: '#060a08', dawn: '#cdbba6' }[id];
  };
  if (document.startViewTransition && !reduceMotion) document.startViewTransition(run);
  else run();
}

// ---------------------------------------------------------------- main view
let treeCache = '';
function renderMain() {
  const c = state.cal;
  const view = state.mode === 'view';
  const mine = c.role === 'mine';
  document.body.classList.toggle('is-view', view);
  document.body.classList.toggle('is-edit', !view);
  const names = [c.to && `for ${esc(c.to)}`, c.from && `from ${esc(c.from)}`].filter(Boolean).join(' <i>✦</i> ');
  const done = view ? openedCount() : filledCount();
  const pct = done / c.count;
  if (!treeCache) treeCache = treeSVG();
  const scene = SCENES.find((s) => s.id === document.body.dataset.scene) || SCENES[0];

  app.innerHTML = `
    <header class="top">
      <button class="icon-btn glass" data-a="library" aria-label="Your calendars">${icon('layers')}</button>
      <div class="titles">
        ${names ? `<p class="eyebrow">${names}</p>` : ''}
        <h1 class="title ${c.title.length > 16 ? 'long' : ''}">${esc(c.title)}</h1>
        <p class="countdown">${icon('sparkle')}${countdownText()}</p>
      </div>
      <div class="ring" style="--p:${pct}" title="${done} of ${c.count} ${view ? 'opened' : 'filled'}">
        <svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" class="track"/><circle cx="22" cy="22" r="19" class="bar" pathLength="1"/></svg>
        <span><b>${done}</b><small>${view ? 'opened' : 'filled'}</small></span>
      </div>
    </header>

    <main class="stage">
      ${c.layout === 'tree' ? `
      <div class="tree-wrap" id="tree">
        <div class="tree-star"><div class="rays"></div>${STAR_SVG}</div>
        ${treeCache}
        <div class="ornaments">${ornamentsHTML()}</div>
      </div>` : `<div class="village">${villageInner()}</div>`}
      <p class="hint">${hintText()}</p>
    </main>

    <nav class="dock glass" aria-label="Controls">
      <button class="dock-btn ${sound.on ? 'on' : ''}" data-a="sound" aria-label="Toggle music">${icon(sound.on ? 'sound' : 'mute')}<span>${sound.on ? 'music on' : 'music off'}</span></button>
      <button class="dock-btn" data-a="scene" aria-label="Change scene">${icon(scene.icon)}<span>${scene.label}</span></button>
      ${mine ? `
        <div class="seg" role="group" aria-label="Mode">
          <button class="${!view ? 'active' : ''}" data-a="mode" data-v="edit">${icon('edit')}<span>create</span></button>
          <button class="${view ? 'active' : ''}" data-a="mode" data-v="view">${icon('eye')}<span>preview</span></button>
          <i class="seg-pill"></i>
        </div>
        <button class="dock-btn accent" data-a="share" aria-label="Share">${icon('share')}<span>send</span></button>` : ''}
      ${!mine && c.shareId && todayMid() <= doorDate(c.count) ? `<button class="dock-btn ${remindOn() ? 'on' : ''}" data-a="remind" aria-label="Morning reminders">${icon('bell')}<span>${remindOn() ? 'reminders on' : 'remind me'}</span></button>` : ''}
      <button class="dock-btn" data-a="settings" aria-label="Settings">${icon('sliders')}<span>settings</span></button>
    </nav>`;

  setTimeout(() => { const v = $('#app .village'); if (v) v.classList.add('no-intro'); }, 3200);
  if (state.firstRender && !reduceMotion) {
    document.body.classList.add('intro');
    setTimeout(() => document.body.classList.remove('intro'), 2600);
  }
  state.firstRender = false;
}

const thing = () => (state.cal.layout === 'tree' ? 'ornament' : 'door');
const remindOn = () => !!(state.cal.shareId && localStorage.getItem('advent.remind.' + state.cal.shareId));
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function hintText() {
  const view = state.mode === 'view';
  if (!view) return `Tap any ${thing()} to fill it with something special.`;
  return state.cal.role === 'mine' ? `Preview: this is what they will see. Tap a ${thing()} to open it.` : `Tap a ${thing()} to open it. A new one unlocks each day.`;
}

// shared per-day state for both layouts
function dayInfo(day) {
  const view = state.mode === 'view';
  const n = itemsOf(day).length;
  const cls = [];
  let badge = '';
  let label = doorLong(day);
  if (view) {
    if (isOpened(day)) { cls.push('opened', 'lit'); badge = icon('check'); label += ', opened'; }
    else if (!isUnlocked(day)) { cls.push('locked'); badge = icon('lock'); label += ', locked'; }
    else { cls.push('ready', 'lit'); label += ', ready to open'; }
    if (isToday(day)) cls.push('today', 'lit');
  } else {
    cls.push(n ? 'filled' : 'empty');
    if (n) { cls.push('lit'); badge = `<b>${n}</b>`; }
    label += n ? `, ${plural(n, 'surprise')}` : ', empty';
  }
  return { cls, badge, label, num: doorNum(day), month: doorMonth(day).slice(0, 3), final: day === state.cal.count, finale: finaleName() };
}
let villageColsNow = 0;
function villageInner() {
  villageColsNow = villageCols();
  return villageHTML(state.cal, dayInfo, villageColsNow);
}

function ornamentsHTML() {
  const c = state.cal;
  const last = c.count;
  const days = doorList().slice(0, -1);
  const order = c.order === 'shuffled' ? seededShuffle(days, c.id) : days;
  // spread fewer baubles evenly over the 24 slots on the tree
  const M = order.length;
  const slotIdx = (i) => (M >= SLOTS.length ? i : M === 1 ? 11 : Math.round((i * (SLOTS.length - 1)) / (M - 1)));
  let html = '';
  order.forEach((day, i) => {
    const s = SLOTS[slotIdx(i)];
    const color = COLORS[(day * 7 + 3) % COLORS.length];
    const pattern = PATTERNS[(day * 5 + 1) % PATTERNS.length];
    const { cls, badge, label } = dayInfo(day);
    const bcls = [`b-${color}`, `p-${pattern}`, ...cls.filter((x) => x !== 'lit')];
    html += `
      <button class="bauble ${bcls.join(' ')}" data-day="${day}" style="left:${s.x}%;top:${s.y}%;--i:${i};--row:${s.row};--sw:${(3.2 + ((day * 13) % 10) / 6).toFixed(2)}s" aria-label="${label}">
        <span class="string"></span>
        <span class="orn"><span class="cap"></span><span class="ball"><span class="num">${doorNum(day)}</span></span></span>
        ${badge ? `<span class="badge">${badge}</span>` : ''}
      </button>`;
  });
  // the final door: the present under the tree
  {
    const { cls, badge, label } = dayInfo(last);
    html += `
      <button class="present ${cls.filter((x) => x !== 'lit').join(' ')}" data-day="${last}" style="left:${PRESENT.x}%;top:${PRESENT.y}%" aria-label="${label}">
        <span class="box"><span class="lid"></span><span class="bow"><i></i><i></i></span><span class="tag">${doorNum(last)}</span></span>
        ${badge ? `<span class="badge">${badge}</span>` : ''}
      </button>`;
  }
  return html;
}
function updateRing() {
  const done = state.mode === 'view' ? openedCount() : filledCount();
  const ring = $('.ring');
  if (ring) { ring.style.setProperty('--p', done / state.cal.count); ring.querySelector('b').textContent = done; }
}
function refreshOrnaments() {
  const o = $('#app .ornaments') || $('#app .village');
  if (!o || o.classList.contains('village') !== (state.cal.layout !== 'tree')) return renderMain();
  o.innerHTML = o.classList.contains('village') ? villageInner() : ornamentsHTML();
  o.classList.add('no-intro');
  updateRing();
}
// Update one door/ornament in place: far cheaper than rebuilding every house.
const STATE_CLS = ['opened', 'locked', 'ready', 'lit', 'today', 'filled', 'empty', 'flown', 'opening-now'];
function refreshDay(day) {
  const el = $(`#app [data-day="${day}"]`);
  if (!el) return refreshOrnaments();
  const { cls, badge, label } = dayInfo(day);
  el.classList.remove(...STATE_CLS);
  el.classList.add(...(el.classList.contains('house') ? cls : cls.filter((x) => x !== 'lit')));
  el.setAttribute('aria-label', label);
  const host = el.querySelector('.sign') || el;
  let b = host.querySelector(':scope > .badge');
  if (badge) {
    if (!b) { b = document.createElement('span'); b.className = 'badge'; host.appendChild(b); }
    b.innerHTML = badge;
  } else if (b) b.remove();
  updateRing();
}

// ---------------------------------------------------------------- day tap
async function onDayTap(day, el) {
  sound.unlock();
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  if (state.mode === 'edit') {
    sound.tap();
    fx.sparkle(cx, cy, 16);
    vibrate(8);
    el.classList.add('boop');
    setTimeout(() => el.classList.remove('boop'), 500);
    if (el.classList.contains('house') && !reduceMotion) {
      el.querySelectorAll('.door').forEach((d) => {
        const s = d.classList.contains('r') ? -1 : 1;
        d.animate([{ transform: 'rotateY(0)' }, { transform: `rotateY(${-38 * s}deg)` }, { transform: 'rotateY(0)' }], { duration: 650, easing: 'cubic-bezier(.3,.7,.3,1)' });
      });
      await wait(260);
    }
    openEditor(day);
    return;
  }
  const unlocked = isUnlocked(day);
  if (!unlocked && !(state.cal.role === 'mine' && state.peek.has(day))) {
    sound.locked();
    vibrate([20, 40, 20]);
    fx.frost(cx, cy, 22);
    el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
    const n = daysUntil(day);
    if (state.cal.role === 'mine') {
      state.peek.add(day);
      toast(`Locked for them until ${doorShort(day)}. Tap again to peek (only you can).`, 'lock', 3400);
    } else {
      toast(n === 1 ? `Not yet! This one opens tomorrow ❄︎` : `Patience! Opens in ${n} days, on ${doorLong(day)} ❄︎`, 'lock');
    }
    return;
  }
  if (state.cal.role === 'received' && (state.cal.withheld || []).includes(day)) {
    await syncReceived();
    if ((state.cal.withheld || []).includes(day)) { toast('Connect to the internet to open this door', 'x', 3200); return; }
    el = $(`#app [data-day="${day}"]`) || el;
  }
  await playOpening(day, el);
}

// ---------------------------------------------------------------- opening animation
async function playDoorOpening(day, el) {
  if (reduceMotion) {
    await markOpened(day); refreshDay(day);
    return openReveal(day);
  }
  const startDay = day;
  // a house brings its own pair of doors; tree ornaments get a plain pair
  const doorway = el.querySelector('.doorway');
  const src = doorway || el.querySelector('.ball, .box') || el;
  const leaves = doorway ? [...doorway.querySelectorAll(':scope > .door')] : [];
  const dir = (l) => (l.classList.contains('r') ? -1 : 1);
  const W = window.innerWidth, H = window.innerHeight;

  sound.jingle();
  vibrate(10);
  const body = revealItems(day); // load the surprise while the doors rattle
  if (leaves.length) {
    await Promise.all(leaves.map((l) => l.animate([
      { transform: 'rotateY(0)' }, { transform: `rotateY(${-7 * dir(l)}deg)` }, { transform: 'rotateY(0)' },
      { transform: `rotateY(${-10 * dir(l)}deg)` }, { transform: 'rotateY(0)' },
    ], { duration: 460, easing: 'ease-in-out' }).finished));
  } else {
    await src.animate([{ transform: 'rotate(0)' }, { transform: 'rotate(-8deg)' }, { transform: 'rotate(7deg)' }, { transform: 'rotate(0)' }], { duration: 420, easing: 'ease-in-out' }).finished;
  }

  // zoom the pair of doors up to fill the screen
  // (laid out at full size so they stay crisp, then scaled down onto the small source)
  const r = src.getBoundingClientRect();
  const ratio = doorway ? r.width / r.height : 0.6;
  const fh = Math.min(H * 0.66, (W * 0.74) / ratio), fw = fh * ratio;
  const fl = (W - fw) / 2, ft = (H - fh) / 2 + H * 0.01;
  const pick = (pre, dflt) => (doorway ? [...el.classList].find((c) => c.startsWith(pre)) : '') || dflt;
  const grandDoor = el.classList.contains('grand');
  const doorColor = doorway ? getComputedStyle(el).getPropertyValue('--door').trim() : '';
  const ov = document.createElement('div');
  ov.className = 'dz';
  ov.innerHTML = `
    <div class="dz-veil"></div>
    <div class="dz-light"></div>
    <div class="dz-frame doorway ${grandDoor ? 'double grand-door' : ''} ${pick('s-', 's-arch')} ${pick('d-', 'd-burgundy')}" role="button" tabindex="0" aria-label="${doorLong(day)}: tap to open the doors"
         style="left:${fl}px;top:${ft}px;width:${fw}px;height:${fh}px;perspective:${Math.round(fw * 3.2)}px;${doorColor ? `--door:${doorColor}` : ''}">
      <span class="interior"><span class="glow"></span></span>
      <div class="dz-content">${await contentHTML(day, body)}</div>
      ${doorway ? leaves.map((l) => l.outerHTML).join('') : doorPair('window')}
      ${grandDoor ? '<span class="big-wreath"></span>' : ''}
    </div>
    <button class="icon-btn dz-close" aria-label="Back" style="top:${Math.max(ft - 54, 10)}px">${icon('x')}</button>
    <div class="dz-bottom" style="top:${ft + fh + 8}px">
      <button class="icon-btn dz-nav prev" aria-label="Previous day" hidden>${icon('left')}</button>
      <p class="dz-hint">tap the doors to open</p>
      <button class="icon-btn dz-nav next" aria-label="Next day" hidden>${icon('right')}</button>
    </div>`;
  overlays.appendChild(ov);
  const frame = $('.dz-frame', ov), content = $('.dz-content', ov), hint = $('.dz-hint', ov);
  const prevBtn = $('.dz-nav.prev', ov), nextBtn = $('.dz-nav.next', ov);
  const big = [...frame.querySelectorAll(':scope > .door')];
  el.classList.add('zooming');
  $('.dz-veil', ov).animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: 'ease-out', fill: 'forwards' });
  sound.whoosh();
  const zoom = (from, to, ms, extra = {}) => frame.animate([{ transform: from, ...extra.from }, { transform: to, ...extra.to }], { duration: ms, easing: 'cubic-bezier(.65,0,.25,1)', fill: 'forwards' }).finished;
  // the small source on screen (centred, scaled to its width)
  const small = () => {
    const q = src.getBoundingClientRect();
    if (!q.width) return 'translate(0, 40px) scale(.2)';
    const k = Math.max(q.width / fw, 0.06);
    return `translate(${q.left + q.width / 2 - (fw * k) / 2 - fl}px, ${q.top + q.height / 2 - (fh * k) / 2 - ft}px) scale(${k})`;
  };
  const fade = doorway ? {} : { from: { opacity: 0 }, to: { opacity: 1 } };
  await zoom(small(), 'translate(0, 0) scale(1)', 720, fade);
  wireReveal(content, day);
  ov.classList.add('live');
  $$('.dz-close, .dz-hint', ov).forEach((x) => x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, fill: 'forwards' }));
  frame.focus({ preventScroll: true });

  let st = 'closed', swing = [], finish;
  const done = new Promise((res) => { finish = res; });
  const say = (t) => { hint.textContent = t; hint.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400 }); };

  // days you can step to from inside the doorway: ones already opened (any day while creating)
  const navDays = () => doorList().filter((d) => d === day || state.mode === 'edit' || isOpened(d));
  function updateNav() {
    const list = navDays(), k = list.indexOf(day);
    const p = k > 0 ? list[k - 1] : null, n = k >= 0 && k < list.length - 1 ? list[k + 1] : null;
    prevBtn.hidden = !p; nextBtn.hidden = !n;
    prevBtn._d = p; nextBtn._d = n;
    if (p) prevBtn.setAttribute('aria-label', `Go to ${doorLong(p)}`);
    if (n) nextBtn.setAttribute('aria-label', `Go to ${doorLong(n)}`);
  }
  async function go(nd) {
    if (st !== 'open' || !nd) return;
    st = 'busy';
    const sign = nd > day ? 1 : -1;
    $$('video, audio', content).forEach((m) => m.pause());
    sound.duck(false);
    sound.tap();
    const html = contentHTML(nd);
    await content.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-24 * sign}px)` }], { duration: 200, easing: 'ease-in', fill: 'forwards' }).finished;
    day = nd;
    content.innerHTML = await html;
    content.scrollTop = 0;
    wireReveal(content, day);
    frame.setAttribute('aria-label', `${doorLong(day)}: tap a door to close`);
    await content.animate([{ opacity: 0, transform: `translateX(${24 * sign}px)` }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out', fill: 'forwards' }).finished;
    updateNav();
    st = 'open';
  }

  async function openDoors() {
    st = 'busy';
    sound.open();
    vibrate([15, 30, 40]);
    const wreath = $('.big-wreath', frame);
    if (wreath) wreath.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateX(-50%) scale(.6)' }], { duration: 300, fill: 'forwards' });
    swing = big.map((l) => l.animate([
      { transform: 'rotateY(0)' },
      { transform: `rotateY(${-122 * dir(l)}deg)`, offset: 0.68 },
      { transform: `rotateY(${-110 * dir(l)}deg)`, offset: 0.86 },
      { transform: `rotateY(${-114 * dir(l)}deg)` },
    ], { duration: 1150, easing: 'cubic-bezier(.3,.6,.3,1)', fill: 'forwards' }));
    $('.dz-light', ov).animate([{ opacity: 0, transform: 'scale(.4)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 900, easing: 'ease-out', fill: 'forwards' });
    content.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 700, delay: 150, easing: 'ease-out', fill: 'forwards' });
    setTimeout(() => fx.burst(W / 2, ft + fh * 0.5, { confetti: 70, sparks: 40 }), 260);
    await markOpened(day);
    frame.setAttribute('aria-label', `${doorLong(day)}: tap a door to close`);
    await Promise.all(swing.map((a) => a.finished));
    say('tap a door to close');
    updateNav();
    $$('.dz-nav:not([hidden])', ov).forEach((x) => x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400 }));
    st = 'open';
  }
  async function closeDoors() {
    st = 'busy';
    $$('video, audio', content).forEach((m) => m.pause());
    sound.duck(false);
    sound.tap();
    prevBtn.hidden = nextBtn.hidden = true;
    content.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, delay: 250, fill: 'forwards' });
    $('.dz-light', ov).animate([{ opacity: 1 }, { opacity: 0 }], { duration: 700, fill: 'forwards' });
    await Promise.all(big.map((l) => l.animate([
      { transform: `rotateY(${-114 * dir(l)}deg)` },
      { transform: `rotateY(${3 * dir(l)}deg)`, offset: 0.85 },
      { transform: 'rotateY(0)' },
    ], { duration: 850, easing: 'cubic-bezier(.5,0,.4,1)', fill: 'forwards' }).finished));
    swing.forEach((a) => a.cancel());
    vibrate(8);
    await wait(200);
  }
  async function leave() {
    if (st === 'busy' || st === 'gone') return;
    closeLightbox();
    const wasOpen = st === 'open';
    if (wasOpen) await closeDoors();
    st = 'gone';
    $$('.dz-close, .dz-hint', ov).forEach((x) => x.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }));
    $('.dz-veil', ov).animate([{ opacity: 1 }, { opacity: 0 }], { duration: 600, delay: 100, fill: 'forwards' });
    sound.whoosh();
    await zoom('translate(0, 0) scale(1)', small(), 620, doorway ? {} : { from: { opacity: 1 }, to: { opacity: 0 } });
    ov.remove();
    el.classList.remove('zooming');
    refreshDay(startDay);
    if (day !== startDay) refreshDay(day);
    finish();
  }
  ov._esc = leave;
  ov._go = (k) => go(k < 0 ? prevBtn._d : nextBtn._d);

  ov.addEventListener('click', (e) => {
    if (e.target.closest('.dz-nav')) return go(e.target.closest('.dz-nav')._d);
    if (e.target.closest('.dz-close') || e.target.classList.contains('dz-veil') || e.target.classList.contains('dz-light') || e.target.classList.contains('dz-hint') || e.target.classList.contains('dz-bottom')) return leave();
    if (!e.target.closest('.dz-frame')) return;
    if (st === 'closed') openDoors();
    else if (st === 'open' && e.target.closest('.door')) leave();
  });
  frame.addEventListener('keydown', (e) => {
    if (e.target !== frame || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    if (st === 'closed') openDoors(); else if (st === 'open') leave();
  });
  return done;
}

// every door, ornament and the editor's preview open through the same doorway
const playOpening = (day, el) => playDoorOpening(day, el);

// ---------------------------------------------------------------- reveal
async function itemHTML(it, idx) {
  const d = `style="--k:${idx}"`;
  switch (it.type) {
    case 'note':
      return `<article class="rv rv-note" ${d}><div class="paper"><p>${esc(it.text).replace(/\n/g, '<br>')}</p></div></article>`;
    case 'photo': {
      const u = await mediaSrc(it);
      if (!u) return '';
      return `<article class="rv rv-photo" ${d}><figure class="polaroid" style="--tilt:${idx % 2 ? 2.5 : -2.5}deg"><span class="tape"></span><img src="${u}" alt="${esc(it.caption || 'photo')}" loading="lazy"/>${it.caption ? `<figcaption>${esc(it.caption)}</figcaption>` : ''}</figure></article>`;
    }
    case 'video': {
      const u = await mediaSrc(it);
      if (!u) return '';
      return `<article class="rv rv-video" ${d}><div class="vframe"><video src="${u}#t=0.1" playsinline controls preload="metadata"></video><button class="rv-zoom" data-a="lightbox" aria-label="Full screen">${icon('expand')}</button></div>${it.caption ? `<p class="rv-cap">${esc(it.caption)}</p>` : ''}</article>`;
    }
    case 'voice': {
      const u = await mediaSrc(it);
      if (!u) return '';
      const bars = Array.from({ length: 28 }, (_, i) => `<i style="--h:${(30 + Math.abs(Math.sin(i * 1.7 + idx)) * 70).toFixed(0)}%;--j:${i}"></i>`).join('');
      return `<article class="rv rv-voice" ${d}><div class="voice-card"><button class="vplay" data-a="vplay" aria-label="Play voice note">${icon('play')}</button><div class="vbars">${bars}</div><audio src="${u}" preload="metadata"></audio></div>${it.caption ? `<p class="rv-cap">${esc(it.caption)}</p>` : ''}</article>`;
    }
    case 'song': {
      const emb = it.url ? songEmbed(it.url) : null;
      const au = await mediaSrc(it);
      const url = safeUrl(it.url);
      let player = '';
      if (au) player = `<div class="vinyl-row"><div class="vinyl"><div class="label">${icon('heart')}</div></div><div class="vinyl-meta"><b>${esc(it.title || 'A song for you')}</b><span>${esc(it.artist || '')}</span><button class="btn primary sm" data-a="vinyl">${icon('play')} play</button></div><audio src="${au}" preload="metadata"></audio></div>`;
      else if (emb) player = `<div class="embed ${emb.h === 'video' ? 'ratio' : ''}" ${emb.h !== 'video' ? `style="height:${emb.h}px"` : ''}><iframe src="${emb.src}" loading="lazy" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" allowfullscreen title="${esc(it.title || 'song')}"></iframe></div>`;
      else if (url) player = `<div class="vinyl-row"><div class="vinyl spin"><div class="label">${icon('song')}</div></div><div class="vinyl-meta"><b>${esc(it.title || 'A song for you')}</b><span>${esc(it.artist || hostOf(url))}</span><a class="btn primary sm" href="${esc(url)}" target="_blank" rel="noopener">${icon('external')} listen</a></div></div>`;
      return `<article class="rv rv-song" ${d}><div class="song-card">${(au || !emb) ? '' : `<p class="song-title">${esc(it.title || '')}${it.artist ? ` <span>· ${esc(it.artist)}</span>` : ''}</p>`}${player}${it.why ? `<p class="why">“${esc(it.why)}”</p>` : ''}</div></article>`;
    }
    case 'giftcard': {
      const url = safeUrl(it.redeemUrl);
      return `<article class="rv rv-gift" ${d}>
        <div class="gcard"><div class="gshine"></div>
          <div class="g-top"><span class="g-brand">${esc(it.brand || 'Gift card')}</span><span class="g-chip"></span></div>
          <div class="g-amount">${esc(it.amount || '')}</div>
          <div class="g-code-wrap">
            <span class="g-code">${esc(it.code || '—')}</span>${it.pin ? `<span class="g-pin">PIN ${esc(it.pin)}</span>` : ''}
            <canvas class="scratch" aria-label="Scratch to reveal the code"></canvas>
          </div>
        </div>
        ${it.message ? `<p class="rv-cap">${esc(it.message)}</p>` : ''}
        <div class="row-actions">
          ${it.code ? `<button class="btn ghost sm" data-a="copy" data-copy="${esc(it.code)}">${icon('copy')} copy code</button>` : ''}
          ${url ? `<a class="btn ghost sm" href="${esc(url)}" target="_blank" rel="noopener">${icon('external')} redeem</a>` : ''}
        </div></article>`;
    }
    case 'link': {
      const url = safeUrl(it.url);
      if (!url) return '';
      return `<article class="rv rv-link" ${d}><a class="link-card" href="${esc(url)}" target="_blank" rel="noopener"><span class="lk-ico">${icon('link')}</span><span class="lk-body"><b>${esc(it.title || hostOf(url))}</b><small>${esc(hostOf(url))}</small>${it.note ? `<em>${esc(it.note)}</em>` : ''}</span>${icon('external', 'lk-go')}</a></article>`;
    }
    case 'coupon':
      return `<article class="rv rv-coupon" ${d}><div class="ticket ${it.redeemed ? 'redeemed' : ''}" data-id="${esc(it.id)}">
        <div class="t-left"><span class="t-kicker">coupon</span><b class="t-title">${esc(it.title || 'A little treat')}</b>${it.details ? `<p>${esc(it.details)}</p>` : ''}${it.expires ? `<small>valid until ${esc(it.expires)}</small>` : ''}</div>
        <div class="t-right"><button class="t-redeem" data-a="redeem" data-id="${esc(it.id)}">${it.redeemed ? 'redeemed' : 'redeem'}</button></div>
        <span class="stamp">redeemed ♥</span></div></article>`;
  }
  return '';
}

// The surprises of one day, as HTML (shared by the reveal card and the open doorway)
const isVisual = (it) => it.type === 'photo' || it.type === 'video';
// pictures and videos lead; the note and everything else follow beneath them
const sortedItems = (day) => itemsOf(day).map((it, n) => [it, n]).sort((a, b) => (isVisual(b[0]) - isVisual(a[0])) || a[1] - b[1]).map((x) => x[0]);
async function revealItems(day) {
  const items = sortedItems(day);
  const vis = [], rest = [];
  for (let i = 0; i < items.length; i++) {
    let h = await itemHTML(items[i], i);
    if (!h) continue;
    if (isVisual(items[i])) vis.push(h.replace('<article ', `<article data-vi="${vis.length}" `));
    else rest.push(h);
  }
  // several photos / videos: one swipeable set
  const gallery = vis.length > 1
    ? `<div class="rv-gallery"><div class="rg-track">${vis.join('')}</div><div class="rg-dots">${vis.map((_, k) => `<i class="${k ? '' : 'on'}"></i>`).join('')}</div></div>`
    : vis.join('');
  return gallery + rest.join(''); // an empty day shows just its date: no filler message
}
// header + surprises + reaction row, for the doorway
async function contentHTML(day, body = revealItems(day)) {
  return `${revealHeader(day)}<div class="rv-list" data-day="${day}">${await body}</div>${reactHTML(day)}${activityHTML(day)}`;
}
// the recipient can send a heart or a short reply from inside a door
function reactHTML(day) {
  const c = state.cal;
  if (c.role !== 'received' || !c.shareId) return '';
  const r = (c.reactions || {})[day] || {};
  return `<div class="rv-react" data-day="${day}">
      <div class="react-row">
        <button class="react-heart ${r.heart ? 'on' : ''}" data-a="react-heart" aria-pressed="${!!r.heart}" aria-label="Send a heart">${icon('heart')}</button>
        <form class="react-form" data-react>
          <input name="reply" maxlength="280" autocomplete="off" enterkeyhint="send" placeholder="${r.reply ? 'change your reply…' : `write back to ${esc(c.from || 'them')}…`}" aria-label="Reply"/>
          <button class="react-send" aria-label="Send reply">${icon('send')}</button>
        </form>
      </div>
      <p class="react-sent" ${r.reply ? '' : 'hidden'}>you replied: “<span>${esc(r.reply || '')}</span>”</p>
    </div>`;
}
// the creator sees what the recipient did with this door
function activityHTML(day) {
  const c = state.cal;
  const a = c.role === 'mine' && c.activity && c.activity[day];
  if (!a) return '';
  const who = esc(c.to || 'They');
  return `<div class="rv-activity">${a.openedAt ? `<p>${icon('eye')} ${who} opened this on ${fmtWhen(a.openedAt)}</p>` : ''}${a.heart ? `<p>${icon('heart')} ${who} sent a heart</p>` : ''}${a.reply ? `<p class="act-reply">“${esc(a.reply)}”</p>` : ''}</div>`;
}

// ---------------------------------------------------------------- full-screen photos & videos
async function openLightbox(day, start = 0) {
  closeLightbox();
  const vis = sortedItems(day).filter(isVisual);
  const slides = [];
  for (const it of vis) {
    const u = await mediaSrc(it);
    if (!u) continue;
    slides.push(`<figure class="lb-slide">${it.type === 'photo' ? `<img src="${u}" alt="${esc(it.caption || 'photo')}"/>` : `<video src="${u}#t=0.1" playsinline controls preload="metadata"></video>`}${it.caption ? `<figcaption>${esc(it.caption)}</figcaption>` : ''}</figure>`);
  }
  if (!slides.length) return;
  const el = document.createElement('div');
  el.className = 'lightbox';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Photos and videos');
  el.innerHTML = `<div class="lb-track">${slides.join('')}</div>
    <button class="icon-btn lb-close" data-a="lb-close" aria-label="Close">${icon('x')}</button>
    ${slides.length > 1 ? `<p class="lb-count"><span>${start + 1}</span> / ${slides.length}</p>` : ''}`;
  overlays.appendChild(el);
  const track = $('.lb-track', el);
  track.scrollLeft = start * track.clientWidth;
  const counter = $('.lb-count span', el);
  track.addEventListener('scroll', () => {
    const k = Math.round(track.scrollLeft / track.clientWidth);
    if (counter) counter.textContent = k + 1;
    $$('video', track).forEach((v, i) => { if (v.closest('.lb-slide') !== track.children[k]) v.pause(); });
  }, { passive: true });
  $$('video', el).forEach((v) => { v.addEventListener('play', () => sound.duck(true)); v.addEventListener('pause', () => sound.duck(false)); });
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
  sound.tap();
}
function closeLightbox() {
  const el = $('.lightbox', overlays);
  if (!el) return false;
  $$('video', el).forEach((v) => v.pause());
  el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180 }).finished.then(() => el.remove());
  return true;
}
function revealHeader(day) {
  return `<header class="rh">
        <span class="rh-month">${doorMonth(day)}</span>
        <span class="rh-num">${doorNum(day)}</span>
      </header>`;
}
// scratch cards, and music ducking while a video or voice note plays
function wireReveal(el, day) {
  $$('.scratch', el).forEach(setupScratch);
  $$('.rg-track', el).forEach((t) => {
    const dots = $$('i', t.nextElementSibling);
    t.addEventListener('scroll', () => {
      const k = Math.round(t.scrollLeft / t.clientWidth);
      dots.forEach((d, i) => d.classList.toggle('on', i === k));
      $$('video', t).forEach((v) => { if (v.closest('.rv') !== t.children[k]) v.pause(); });
    }, { passive: true });
  });
  $$('video, audio', el).forEach((m) => {
    m.addEventListener('play', () => { sound.duck(true); $$('video, audio', el).forEach((o) => o !== m && o.pause()); });
    m.addEventListener('pause', () => sound.duck(false));
    m.addEventListener('ended', () => sound.duck(false));
  });
  if (itemsOf(day).some((i) => i.type === 'song' && !i.mediaId && songEmbed(i.url || ''))) sound.duck(true);
}

async function openReveal(day, fromAnimation = false) {
  closeLayer('.reveal');
  const body = await revealItems(day);
  const opened = doorList().filter((d) => state.mode === 'edit' || isUnlocked(d) || isOpened(d));
  const idx = opened.indexOf(day);
  const prev = idx > 0 ? opened[idx - 1] : null, next = idx >= 0 && idx < opened.length - 1 ? opened[idx + 1] : null;
  const el = document.createElement('div');
  el.className = 'reveal layer' + (fromAnimation ? ' from-burst' : '');
  el.innerHTML = `
    <div class="reveal-backdrop" data-a="close-reveal"></div>
    <section class="reveal-card" role="dialog" aria-modal="true" aria-label="${doorLong(day)}">
      <button class="icon-btn close" data-a="close-reveal" aria-label="Close">${icon('x')}</button>
      ${revealHeader(day)}
      <div class="rv-list" data-day="${day}">${body}</div>
      <footer class="rf">
        <button class="btn ghost sm" data-a="reveal-go" data-day="${prev ?? ''}" ${prev ? '' : 'disabled'}>${icon('left')} ${prev ? doorShort(prev) : ''}</button>
        <span class="rf-dots">✦</span>
        <button class="btn ghost sm" data-a="reveal-go" data-day="${next ?? ''}" ${next ? '' : 'disabled'}>${next ? doorShort(next) : ''} ${icon('right')}</button>
      </footer>
    </section>`;
  overlays.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  wireReveal(el, day);
  el._day = day;
}

function setupScratch(cv) {
  const wrap = cv.parentElement;
  const r = wrap.getBoundingClientRect();
  const dpr = Math.min(devicePixelRatio || 1, 2);
  cv.width = r.width * dpr; cv.height = r.height * dpr;
  const c = cv.getContext('2d');
  c.scale(dpr, dpr);
  const g = c.createLinearGradient(0, 0, r.width, r.height);
  g.addColorStop(0, '#c9ccd6'); g.addColorStop(0.5, '#f4f5f8'); g.addColorStop(1, '#a9aebd');
  c.fillStyle = g; c.fillRect(0, 0, r.width, r.height);
  for (let i = 0; i < 160; i++) { c.fillStyle = `rgba(255,255,255,${Math.random() * 0.6})`; c.fillRect(Math.random() * r.width, Math.random() * r.height, 1.5, 1.5); }
  c.fillStyle = '#5b6072';
  c.font = '600 13px Outfit, system-ui, sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('✦ scratch to reveal ✦', r.width / 2, r.height / 2);
  c.globalCompositeOperation = 'destination-out';
  let down = false, last = null, moves = 0, done = false;
  const pt = (e) => { const b = cv.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  const scratch = (p) => {
    c.lineWidth = 26; c.lineCap = 'round';
    c.beginPath(); c.moveTo((last || p).x, (last || p).y); c.lineTo(p.x, p.y); c.stroke();
    last = p;
    if (++moves % 12 === 0) check();
  };
  const check = () => {
    if (done) return;
    const data = c.getImageData(0, 0, cv.width, cv.height).data;
    let clear = 0;
    for (let i = 3; i < data.length; i += 64) if (data[i] === 0) clear++;
    if (clear / (data.length / 64) > 0.5) {
      done = true;
      cv.classList.add('gone');
      const b = cv.getBoundingClientRect();
      fx.sparkle(b.left + b.width / 2, b.top + b.height / 2, 30);
      sound.jingle();
      vibrate(20);
    }
  };
  cv.addEventListener('pointerdown', (e) => { down = true; last = null; cv.setPointerCapture(e.pointerId); scratch(pt(e)); });
  cv.addEventListener('pointermove', (e) => { if (down) scratch(pt(e)); });
  cv.addEventListener('pointerup', () => { down = false; check(); });
  cv.addEventListener('pointercancel', () => { down = false; });
}

// ---------------------------------------------------------------- layers
function closeLayer(sel) {
  $$(sel, overlays).forEach((el) => {
    el.classList.remove('show');
    el.classList.add('hide');
    $$('video, audio', el).forEach((m) => m.pause());
    setTimeout(() => el.remove(), 420);
  });
  if (sel === '.reveal') sound.duck(false);
}

function sheet(cls, inner) {
  closeLayer('.sheet-wrap');
  const el = document.createElement('div');
  el.className = `sheet-wrap layer ${cls}`;
  el.innerHTML = `<div class="sheet-backdrop" data-a="close-sheet"></div><section class="sheet" role="dialog" aria-modal="true"><div class="grabber" data-drag></div>${inner}</section>`;
  overlays.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  enableDragClose(el);
  return el;
}

function enableDragClose(wrap) {
  const sh = $('.sheet', wrap);
  let y0 = null, x0 = 0, dy = 0, dx = 0, horizontal = false;
  sh.addEventListener('touchstart', (e) => {
    const onHandle = e.target.closest('[data-drag]');
    const scroller = $('.sheet-scroll', sh);
    const atTop = !scroller || scroller.scrollTop <= 0;
    if (!onHandle && !(atTop && e.target.closest('.sheet-head'))) { y0 = null; }
    else y0 = e.touches[0].clientY;
    x0 = e.touches[0].clientX; dx = 0; dy = 0; horizontal = false;
    sh._swipeStart = e.target.closest('.sheet-head') ? { x: x0, y: e.touches[0].clientY } : null;
  }, { passive: true });
  sh.addEventListener('touchmove', (e) => {
    if (sh._swipeStart) { dx = e.touches[0].clientX - sh._swipeStart.x; if (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(e.touches[0].clientY - sh._swipeStart.y)) horizontal = true; }
    if (y0 == null || horizontal) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    sh.style.transition = 'none';
    sh.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  sh.addEventListener('touchend', () => {
    sh.style.transition = '';
    sh.style.transform = '';
    if (horizontal && wrap.classList.contains('editor') && Math.abs(dx) > 60) { gotoEditorDay(state.editorDay + (dx < 0 ? 1 : -1)); }
    else if (y0 != null && dy > 110) closeLayer('.sheet-wrap');
    y0 = null; sh._swipeStart = null;
  });
}

// ---------------------------------------------------------------- editor
function openEditor(day) {
  state.editorDay = day;
  state.form = null;
  const wrap = sheet('editor', `
    <header class="sheet-head ed-head">
      <button class="icon-btn" data-a="ed-prev" aria-label="Previous day">${icon('left')}</button>
      <div class="ed-title"></div>
      <button class="icon-btn" data-a="ed-next" aria-label="Next day">${icon('right')}</button>
      <button class="icon-btn close" data-a="close-sheet" aria-label="Close">${icon('x')}</button>
    </header>
    <div class="sheet-scroll">
      <div class="add-grid">${Object.entries(TYPES).map(([k, t]) => `<button class="chip t-${k}" data-a="add" data-type="${k}">${icon(t.icon)}<span>${t.label}</span></button>`).join('')}</div>
      <div class="ed-form"></div>
      <div class="ed-items"></div>
    </div>
    <footer class="sheet-foot">
      <button class="btn ghost" data-a="ed-preview">${icon('eye')} preview this day</button>
      <button class="btn primary" data-a="close-sheet">${icon('check')} done</button>
    </footer>`);
  renderEditorBody(wrap);
}
function gotoEditorDay(d) {
  if (d < 1 || d > state.cal.count) return;
  state.editorDay = d;
  state.form = null;
  const wrap = $('.sheet-wrap.editor');
  if (!wrap) return;
  const sh = $('.sheet', wrap);
  sh.classList.remove('slide'); void sh.offsetWidth; sh.classList.add('slide');
  sound.tap();
  renderEditorBody(wrap);
}
async function renderEditorBody(wrap = $('.sheet-wrap.editor')) {
  if (!wrap) return;
  const d = state.editorDay;
  $('.ed-title', wrap).innerHTML = `<small>${doorMonth(d)}</small><b>${doorNum(d)}</b><em>${esc(weekday(d))}${d === state.cal.count ? ` · ${finaleName() === 'the final door' ? 'the grand finale' : esc(finaleName())}` : ''}</em>`;
  $('[data-a="ed-prev"]', wrap).disabled = d <= 1;
  $('[data-a="ed-next"]', wrap).disabled = d >= state.cal.count;
  renderForm(wrap);
  const items = itemsOf(d);
  const list = $('.ed-items', wrap);
  const act = activityHTML(d);
  let actEl = $('.ed-activity', wrap);
  if (!actEl) { actEl = document.createElement('div'); actEl.className = 'ed-activity'; list.before(actEl); }
  actEl.innerHTML = act;
  if (!items.length) {
    list.innerHTML = `<div class="ed-empty"><div class="empty-orn"></div><p>This ornament is empty.<br/>Add a note, a memory, a song, or a little treat.</p></div>`;
    return;
  }
  const rows = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let thumb = `<span class="it-ico t-${it.type}">${icon(TYPES[it.type].icon)}</span>`;
    const tu = (it.type === 'photo' || it.type === 'video') ? await mediaSrc(it) : '';
    if (it.type === 'photo' && tu) thumb = `<img class="it-thumb" src="${tu}" alt=""/>`;
    if (it.type === 'video' && tu) thumb = `<video class="it-thumb" src="${tu}#t=0.1" muted playsinline preload="metadata"></video>`;
    rows.push(`
      <div class="ed-item" style="--k:${i}">
        ${thumb}
        <div class="it-body"><small>${TYPES[it.type].label}</small><span>${esc(summary(it))}</span></div>
        <div class="it-actions">
          <button class="icon-btn sm" data-a="it-up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${icon('up')}</button>
          <button class="icon-btn sm" data-a="it-edit" data-i="${i}" aria-label="Edit">${icon('edit')}</button>
          <button class="icon-btn sm danger" data-a="it-del" data-i="${i}" aria-label="Delete">${icon('trash')}</button>
        </div>
      </div>`);
  }
  list.innerHTML = `<p class="ed-count">${plural(items.length, 'surprise')} inside</p>` + rows.join('');
}
function summary(it) {
  switch (it.type) {
    case 'note': return it.text?.slice(0, 90) || '';
    case 'photo': case 'video': case 'voice': return it.caption || (it.type === 'photo' ? 'a photo' : it.type === 'video' ? 'a video message' : 'a voice message');
    case 'song': return [it.title, it.artist].filter(Boolean).join(' · ') || hostOf(safeUrl(it.url)) || 'uploaded song';
    case 'giftcard': return [it.brand, it.amount].filter(Boolean).join(' · ') || 'gift card';
    case 'link': return it.title || hostOf(safeUrl(it.url));
    case 'coupon': return it.title || 'coupon';
  }
  return '';
}

function field(name, label, value = '', { type = 'text', placeholder = '', area = false, required = false, rows = 4, extra = '' } = {}) {
  const v = esc(value);
  return `<label class="field"><span>${label}</span>${area
    ? `<textarea name="${name}" rows="${rows}" placeholder="${esc(placeholder)}" ${required ? 'required' : ''} ${extra}>${v}</textarea>`
    : `<input name="${name}" type="${type}" value="${v}" placeholder="${esc(placeholder)}" ${required ? 'required' : ''} ${extra}/>`}</label>`;
}

function renderForm(wrap) {
  const box = $('.ed-form', wrap);
  $$('.chip', wrap).forEach((c) => c.classList.toggle('active', !!state.form && c.dataset.type === state.form.type && state.form.index == null));
  if (!state.form) { box.innerHTML = ''; box.classList.remove('open'); return; }
  const f = state.form;
  const it = f.item || {};
  let body = '';
  const mediaPick = (accept, kind) => `
    <div class="media-pick">
      <div class="mp-preview">${f.previewUrl ? (kind === 'photo' ? `<img src="${f.previewUrl}" alt=""/>` : kind === 'video' ? `<video src="${f.previewUrl}" playsinline controls></video>` : `<audio src="${f.previewUrl}" controls></audio>`) : `<span class="mp-empty">${icon(kind === 'photo' ? 'photo' : kind === 'video' ? 'video' : kind === 'voice' ? 'voice' : 'song')}</span>`}</div>
      <div class="mp-btns">
        ${(kind === 'video' || kind === 'voice') && canRecord() ? `<button type="button" class="btn primary sm" data-a="record" data-kind="${kind}">${icon(kind === 'video' ? 'camera' : 'voice')} record</button>` : ''}
        <label class="btn ghost sm file-btn">${icon('upload')} ${f.previewUrl ? 'replace' : 'choose file'}<input type="file" accept="${accept}" data-pick="${kind}" hidden/></label>
      </div>
    </div>`;
  switch (f.type) {
    case 'note':
      body = field('text', 'your note', it.text, { area: true, rows: 6, required: true, placeholder: NOTE_PROMPTS[(state.editorDay * 3) % NOTE_PROMPTS.length] });
      break;
    case 'photo':
      body = mediaPick('image/*', 'photo') + field('caption', 'caption (optional)', it.caption, { placeholder: 'our first snow day' });
      break;
    case 'video':
      body = mediaPick('video/*', 'video') + field('caption', 'caption (optional)', it.caption, { placeholder: 'press play, I have something to tell you' });
      break;
    case 'voice':
      body = mediaPick('audio/*', 'voice') + field('caption', 'caption (optional)', it.caption, { placeholder: 'listen with your eyes closed' });
      break;
    case 'song':
      body = field('url', 'song link (Spotify, YouTube, Apple Music, SoundCloud)', it.url, { type: 'url', placeholder: 'https://open.spotify.com/track/…', extra: 'inputmode="url"' })
        + `<div class="or"><span>or upload an audio file</span></div>` + mediaPick('audio/*', 'song')
        + `<div class="two">${field('title', 'title', it.title, { placeholder: 'Song name' })}${field('artist', 'artist', it.artist, { placeholder: 'Artist' })}</div>`
        + field('why', 'why this song?', it.why, { area: true, rows: 2, placeholder: 'it was playing when…' });
      break;
    case 'giftcard':
      body = `<div class="two">${field('brand', 'store / brand', it.brand, { required: true, placeholder: 'Bookshop' })}${field('amount', 'amount', it.amount, { placeholder: '$50' })}</div>`
        + `<div class="two">${field('code', 'code', it.code, { placeholder: 'XXXX-XXXX-XXXX' })}${field('pin', 'PIN (optional)', it.pin, { placeholder: '1234' })}</div>`
        + field('redeemUrl', 'redeem link (optional)', it.redeemUrl, { type: 'url', placeholder: 'https://…' })
        + field('message', 'message', it.message, { placeholder: 'for a cozy new read ☕' })
        + `<p class="fine">The code stays hidden under a scratch-off foil until they scratch it.</p>`;
      break;
    case 'link':
      body = field('url', 'link', it.url, { type: 'url', required: true, placeholder: 'https://…', extra: 'inputmode="url"' })
        + field('title', 'title', it.title, { placeholder: 'A playlist I made for you' })
        + field('note', 'note (optional)', it.note, { placeholder: 'open this when you can’t sleep' });
      break;
    case 'coupon':
      body = field('title', 'coupon for…', it.title, { required: true, placeholder: 'One breakfast in bed' })
        + field('details', 'details', it.details, { area: true, rows: 2, placeholder: 'with pancakes and fresh coffee' })
        + field('expires', 'valid until (optional)', it.expires, { placeholder: 'New Year’s Eve' });
      break;
  }
  box.innerHTML = `
    <form class="form-card t-${f.type}" data-form>
      <div class="fc-head"><span class="it-ico t-${f.type}">${icon(TYPES[f.type].icon)}</span><b>${f.index != null ? 'edit' : 'add'} ${TYPES[f.type].label}</b>
        <button type="button" class="icon-btn sm" data-a="form-cancel" aria-label="Cancel">${icon('x')}</button></div>
      ${body}
      <div class="fc-actions"><button type="button" class="btn ghost" data-a="form-cancel">cancel</button><button class="btn primary" type="submit">${icon('check')} ${f.index != null ? 'save' : 'add to ornament'}</button></div>
    </form>`;
  box.classList.add('open');
  const first = $('textarea, input:not([type=file])', box);
  if (first && f.type === 'note' && !matchMedia('(pointer: coarse)').matches) first.focus();
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function submitForm(form) {
  const f = state.form;
  const data = Object.fromEntries(new FormData(form).entries());
  delete data[''];
  const isMedia = ['photo', 'video', 'voice'].includes(f.type);
  if (isMedia && !f.blob && !(f.item && (f.item.mediaId || f.item.src))) { toast('Please add a file first', 'upload'); return; }
  if (f.type === 'song' && !data.url && !f.blob && !(f.item && (f.item.mediaId || f.item.src))) { toast('Add a song link or upload a file', 'song'); return; }
  if ((f.type === 'link' || (f.type === 'song' && data.url)) && !safeUrl(data.url)) { toast('That link doesn’t look right', 'link'); return; }
  if (data.redeemUrl && !safeUrl(data.redeemUrl)) { toast('That redeem link doesn’t look right', 'link'); return; }
  const btn = $('button[type=submit]', form);
  btn.disabled = true; btn.classList.add('busy');
  try {
    const item = { ...(f.item || {}), ...data, type: f.type, id: (f.item && f.item.id) || uid() };
    for (const k of Object.keys(item)) if (typeof item[k] === 'string') item[k] = item[k].trim();
    if (f.blob) {
      if (item.mediaId) await media.remove(item.mediaId);
      item.mediaId = await media.save(f.blob);
      delete item.src; delete item.mime; delete item.remote;
    }
    const list = itemsOf(state.editorDay);
    if (f.index != null) list[f.index] = item; else list.push(item);
    await save();
    if (f.previewUrl && !f.sharedPreview) URL.revokeObjectURL(f.previewUrl);
    state.form = null;
    sound.jingle();
    vibrate(12);
    const r = form.getBoundingClientRect();
    fx.sparkle(r.left + r.width / 2, r.top + 40, 26);
    toast(f.index != null ? 'Saved ✦' : `Tucked into ${doorLong(state.editorDay)} ✦`, 'check', 1800);
    renderEditorBody();
    refreshDay(state.editorDay);
  } catch (e) {
    console.error(e);
    toast('Could not save. Your device storage may be full.', 'x', 4000);
    btn.disabled = false; btn.classList.remove('busy');
  }
}

async function setFormBlob(blob) {
  if (!state.form || !blob) return;
  if (state.form.previewUrl && !state.form.sharedPreview) URL.revokeObjectURL(state.form.previewUrl);
  state.form.sharedPreview = false;
  if (state.form.type === 'photo') blob = await compressImage(blob);
  if (blob.size > 150 * 1024 * 1024) { toast('That file is too large (max 150 MB)', 'x'); return; }
  state.form.blob = blob;
  state.form.previewUrl = URL.createObjectURL(blob);
  const wrap = $('.sheet-wrap.editor');
  // keep typed values
  const form = $('[data-form]', wrap);
  if (form) state.form.item = { ...(state.form.item || {}), ...Object.fromEntries(new FormData(form).entries()) };
  renderForm(wrap);
}

// ---------------------------------------------------------------- settings / share / library
// ---------------------------------------------------------------- door count picker
const PRESETS = [12, 24, 25, 31];
function pickerSummary(count, start) {
  const c = { count, start };
  const fin = finaleName(c);
  return `${rangeText(c)} · ${fin === 'the final door' ? 'grand finale on the last door' : `grand finale on ${fin}`}`;
}
function doorPicker(count, start) {
  return `
    <div class="door-picker" data-doorpicker>
      <p class="label">how many doors?</p>
      <div class="dp-row">
        <button type="button" class="dp-step" data-dp="-1" aria-label="One fewer door" ${count <= 1 ? 'disabled' : ''}>−</button>
        <output class="dp-count" aria-live="polite"><b>${count}</b><small>${count === 1 ? 'door' : 'doors'}</small></output>
        <button type="button" class="dp-step" data-dp="1" aria-label="One more door" ${count >= 31 ? 'disabled' : ''}>+</button>
      </div>
      <div class="pills dp-presets">${PRESETS.map((n) => `<button type="button" class="pill ${n === count ? 'active' : ''}" data-dpset="${n}">${n}</button>`).join('')}</div>
      <input type="hidden" name="count" value="${count}"/>
      <label class="field"><span>first door opens on</span><input type="date" name="start" value="${start}" required/></label>
      <p class="fine dp-range">${pickerSummary(count, start)}</p>
    </div>`;
}
function updatePicker(box, count, keepStart = false) {
  count = clampCount(count);
  const cnt = $('[name="count"]', box), st = $('[name="start"]', box);
  if (!keepStart) {
    const cur = parseISO(st.value) || new Date(defaultYear(), 11, 1);
    st.value = defaultStart(count, cur.getMonth() === 0 ? cur.getFullYear() - 1 : cur.getFullYear());
  }
  cnt.value = count;
  $('.dp-count', box).innerHTML = `<b>${count}</b><small>${count === 1 ? 'door' : 'doors'}</small>`;
  $$('[data-dpset]', box).forEach((b) => b.classList.toggle('active', +b.dataset.dpset === count));
  $('.dp-range', box).textContent = parseISO(st.value) ? pickerSummary(count, st.value) : 'pick a start date';
  $('[data-dp="-1"]', box).disabled = count <= 1;
  $('[data-dp="1"]', box).disabled = count >= 31;
  // the ornament tree has room for up to 25
  const form = box.closest('form');
  const tree = form && $('input[name="layout"][value="tree"]', form);
  if (tree) {
    tree.disabled = count > 25;
    tree.closest('.pill-radio').title = count > 25 ? 'The tree holds up to 25 ornaments' : '';
    if (count > 25 && tree.checked) $('input[name="layout"][value="doors"]', form).checked = true;
  }
  const b = $('.dp-count b', box);
  if (b && !reduceMotion) b.animate([{ transform: 'scale(.7)', opacity: 0.3 }, { transform: 'scale(1)', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.3,1.4,.5,1)' });
}

function openSettings() {
  const c = state.cal;
  const mine = c.role === 'mine';
  const snow = localStorage.getItem('advent.snow') || '1';
  const wrap = sheet('settings', `
    <header class="sheet-head"><h2>${icon('sliders')} settings</h2><button class="icon-btn close" data-a="close-sheet" aria-label="Close">${icon('x')}</button></header>
    <div class="sheet-scroll">
      ${mine ? `
      <form class="stack" data-settings>
        ${field('title', 'calendar title', c.title, { placeholder: 'Our December' })}
        <div class="two">${field('to', 'for', c.to, { placeholder: 'their name' })}${field('from', 'from', c.from, { placeholder: 'your name' })}</div>
        ${doorPicker(c.count, c.start)}
        <label class="toggle"><input type="checkbox" name="lock" ${c.lock ? 'checked' : ''}/><i></i><span><b>Unlock one day at a time</b><small>Each door opens on its own date. Turn off to let them open everything now.</small></span></label>
        <div class="stack tight"><p class="label">design</p>
          <div class="pills">
            <label class="pill-radio"><input type="radio" name="layout" value="doors" ${c.layout !== 'tree' ? 'checked' : ''}/><span>little doors</span></label>
            <label class="pill-radio" ${c.count > 25 ? 'title="The tree holds up to 25 ornaments"' : ''}><input type="radio" name="layout" value="tree" ${c.layout === 'tree' ? 'checked' : ''} ${c.count > 25 ? 'disabled' : ''}/><span>ornament tree</span></label>
          </div></div>
        <label class="toggle"><input type="checkbox" name="shuffle" ${c.order === 'shuffled' ? 'checked' : ''}/><i></i><span><b>Shuffle the days</b><small>Mix up the numbers like a treasure hunt.</small></span></label>
        <button class="btn primary" type="submit">${icon('check')} save changes</button>
      </form>` : `
      <div class="info-card"><b>${esc(c.title)}</b><p>${c.from ? `A calendar from ${esc(c.from)}. ` : ''}You opened ${c.opened.filter((d) => d <= c.count).length} of ${c.count}.</p></div>`}
      <div class="stack">
        <p class="label">snowfall</p>
        <div class="pills" role="radiogroup">${[['0.3', 'light'], ['1', 'cozy'], ['2', 'blizzard']].map(([v, l]) => `<button class="pill ${snow === v ? 'active' : ''}" data-a="snow" data-v="${v}">${l}</button>`).join('')}</div>
      </div>
      <div class="stack">
        <p class="label">your data</p>
        ${mine ? `<button class="btn ghost" data-a="backup">${icon('download')} save a backup file</button>` : `<button class="btn ghost" data-a="reset-opened">${icon('flip')} close all ornaments again</button>`}
        <button class="btn ghost danger" data-a="delete-cal">${icon('trash')} delete this calendar</button>
        <p class="fine">Everything is stored privately on this device. Nothing is uploaded anywhere.</p>
      </div>
    </div>`);
  return wrap;
}

function openShare() {
  const c = state.cal;
  const filled = filledCount();
  sheet('share', `
    <header class="sheet-head"><h2>${icon('gift')} send your calendar</h2><button class="icon-btn close" data-a="close-sheet" aria-label="Close">${icon('x')}</button></header>
    <div class="sheet-scroll">
      <div class="share-hero"><div class="env"><div class="env-flap"></div><div class="env-letter">${icon('heart')}</div></div>
        <p>${filled ? `${plural(filled, 'day')} filled with love${c.to ? ` for <b>${esc(c.to)}</b>` : ''}.` : 'Your calendar is still empty. Fill a few ornaments first!'}</p></div>
      ${activityListHTML()}
      <button class="share-opt" data-a="send-link">
        <span class="so-ico">${icon('link')}</span>
        <span class="so-body"><b>${c.share ? 'Update &amp; resend the magic link' : 'Send a magic link'}</b><small>One tap to open, nothing to install. Carries everything, including photos, video notes and voice notes.${c.share ? ' <em>Your link stays the same, and your edits are saved to it automatically.</em>' : ''}</small></span>
      </button>
      <button class="share-opt" data-a="edit-link">
        <span class="so-ico">${icon('devices')}</span>
        <span class="so-body"><b>Edit on another device</b><small>A private link that opens this calendar for editing on your other phone or computer. Changes from either one reach the same magic link. Keep this one to yourself!</small></span>
      </button>
      <button class="share-opt" data-a="send-file">
        <span class="so-ico">${icon('download')}</span>
        <span class="so-body"><b>Send as a gift file</b><small>Fully private: nothing is uploaded. One file to share via AirDrop, WhatsApp or email; they open it with “I received a gift file”.</small></span>
      </button>
      <button class="share-opt" data-a="mode" data-v="view">
        <span class="so-ico">${icon('eye')}</span>
        <span class="so-body"><b>Preview as them</b><small>See the tree exactly as they will, with locked days and the opening animation.</small></span>
      </button>
    </div>`);
  syncOwner().then(() => { const box = $('.sheet-wrap.share .act-box'); if (box) box.outerHTML = activityListHTML(); });
}

// what the recipient has opened and sent back, door by door
function activityListHTML() {
  const c = state.cal;
  if (c.role !== 'mine' || !c.share) return '';
  const act = c.activity || {};
  const rows = Object.keys(act).map(Number).filter((d) => d <= c.count).sort((a, b) => a - b).map((d) => {
    const a = act[d];
    return `<li><b>${doorShort(d)}</b><span>${a.openedAt ? `opened ${fmtWhen(a.openedAt)}` : ''}${a.heart ? ` <i class="act-heart">${icon('heart')}</i>` : ''}</span>${a.reply ? `<em>“${esc(a.reply)}”</em>` : ''}</li>`;
  });
  return `<div class="act-box"><h3>${icon('eye')} ${c.to ? esc(c.to) + '’s' : 'Their'} doors</h3>${rows.length ? `<ul class="act-list">${rows.join('')}</ul>` : `<p class="act-none">Nothing opened yet. You’ll see each door here when they open it, with any heart or reply.</p>`}</div>`;
}

async function openLibrary() {
  const all = (await db.all('calendars')).sort((a, b) => (b.updated || b.created || 0) - (a.updated || a.created || 0));
  sheet('library', `
    <header class="sheet-head"><h2>${icon('layers')} your calendars</h2><button class="icon-btn close" data-a="close-sheet" aria-label="Close">${icon('x')}</button></header>
    <div class="sheet-scroll">
      <div class="lib-list">
        ${all.map((c) => `
          <button class="lib-item ${state.cal && c.id === state.cal.id ? 'current' : ''}" data-a="switch" data-id="${esc(c.id)}">
            <span class="lib-orn b-${COLORS[(c.id.charCodeAt(0) + c.id.charCodeAt(1)) % COLORS.length]}"><span class="ball"></span></span>
            <span class="lib-body"><b>${esc(c.title)}</b><small>${c.role === 'mine' ? `made by you${c.to ? ` for ${esc(c.to)}` : ''}` : `received${c.from ? ` from ${esc(c.from)}` : ''}`} · ${esc(rangeText(normalise({ ...c, days: { ...c.days } })))}</small></span>
            ${state.cal && c.id === state.cal.id ? `<span class="lib-cur">open</span>` : icon('right')}
          </button>`).join('')}
      </div>
      <div class="stack">
        <button class="btn primary" data-a="new-cal">${icon('plus')} create a new calendar</button>
        <label class="btn ghost file-btn">${icon('upload')} open a gift file<input type="file" accept=".json,application/json" data-import hidden/></label>
        <button class="btn ghost" data-a="demo">${icon('sparkle')} explore a demo calendar</button>
      </div>
    </div>`);
}

// ---------------------------------------------------------------- welcome / envelope
function showWelcome() {
  app.innerHTML = '';
  const el = document.createElement('div');
  el.className = 'welcome layer';
  const word = 'Advent';
  el.innerHTML = `
    <div class="wl-inner">
      <div class="wl-orns"><span class="w-orn b-ruby"><span class="ball"></span></span><span class="w-orn b-gold"><span class="ball"></span></span><span class="w-orn b-frost"><span class="ball"></span></span></div>
      <h1 class="wl-title">${[...word].map((ch, i) => `<span style="--c:${i}">${ch}</span>`).join('')}</h1>
      <p class="wl-sub">a little door for every day,<br/>one warm and magical december</p>
      <form class="wl-form glass" data-welcome>
        <div class="two">${field('to', 'who is it for?', '', { placeholder: 'their name', required: true, extra: 'autocomplete="off"' })}${field('from', 'from', '', { placeholder: 'your name', extra: 'autocomplete="off"' })}</div>
        ${field('title', 'give it a name', '', { placeholder: 'Our December' })}
        ${doorPicker(25, defaultStart(25))}
        <button class="btn primary big" type="submit">${icon('sparkle')} start decorating</button>
      </form>
      <div class="wl-alt">
        <label class="link-btn file-btn">${icon('gift')} I received a gift file<input type="file" accept=".json,application/json" data-import hidden/></label>
        <button class="link-btn" data-a="demo">${icon('eye')} peek at a demo</button>
      </div>
    </div>`;
  overlays.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
}

function showEnvelope(cal) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'envelope-intro layer';
    el.innerHTML = `
      <div class="ei-inner">
        <div class="ei-env">
          <div class="ei-back"></div>
          <div class="ei-letter"><p class="ei-small">a calendar for</p><p class="ei-name">${esc(cal.to || 'you')}</p><p class="ei-small">${cal.from ? `with love, ${esc(cal.from)}` : 'with love'}</p></div>
          <div class="ei-front"></div>
          <div class="ei-flap"></div>
          <div class="ei-seal">${icon('heart')}</div>
        </div>
        <p class="ei-msg">Something magical arrived for you</p>
        <button class="btn primary big" data-ei>${icon('sparkle')} open it</button>
      </div>`;
    overlays.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    $('[data-ei]', el).addEventListener('click', async () => {
      sound.unlock();
      el.classList.add('opening');
      vibrate(15);
      await wait(reduceMotion ? 0 : 900);
      const b = $('.ei-env', el).getBoundingClientRect();
      fx.burst(b.left + b.width / 2, b.top + b.height / 3, { confetti: 140, sparks: 40 });
      sound.open();
      await wait(reduceMotion ? 0 : 1000);
      el.classList.remove('show'); el.classList.add('hide');
      setTimeout(() => el.remove(), 600);
      resolve();
    });
  });
}

async function receive(cal, { shareId = null, silent = false } = {}) {
  normalise(cal);
  const id = shareId ? 'link-' + shareId : cal.id + '-r';
  const existing = await db.get('calendars', id);
  const rec = { ...cal, id, role: 'received', shareId, opened: existing ? existing.opened : [], received: existing ? existing.received : Date.now(),
    unreported: existing ? existing.unreported || [] : [], reactions: existing ? existing.reactions || {} : {} };
  // keep redeemed coupons from earlier copy
  if (existing) for (const [d, day] of Object.entries(rec.days)) for (const it of day.items) {
    const old = (existing.days[d]?.items || []).find((o) => o.id === it.id);
    if (old && old.redeemed) it.redeemed = true;
  }
  await db.put('calendars', rec);
  if (silent) {
    if (state.cal && state.cal.id === id) { state.cal = normalise(rec); if (!$('.layer', overlays)) refreshOrnaments(); }
    return;
  }
  await setActive(rec);
  closeLayer('.welcome');
  closeLayer('.sheet-wrap');
  await showEnvelope(rec);
  state.firstRender = true;
  renderMain();
}

// ---------------------------------------------------------------- demo
async function demoPhoto() {
  const c = document.createElement('canvas');
  c.width = 900; c.height = 700;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 900, 700);
  grd.addColorStop(0, '#2a1a17'); grd.addColorStop(1, '#8a4a32');
  g.fillStyle = grd; g.fillRect(0, 0, 900, 700);
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.8})`; g.beginPath(); g.arc(Math.random() * 900, Math.random() * 700, Math.random() * 4, 0, 7); g.fill(); }
  g.fillStyle = '#fff'; g.font = 'italic 700 96px Fraunces, Georgia, serif'; g.textAlign = 'center';
  g.fillText('you + me', 450, 340);
  g.font = '400 40px Outfit, sans-serif'; g.fillText('december, always', 450, 420);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
  return media.save(blob);
}
async function createDemo() {
  const cal = newCalendar({ title: 'Twenty-Five Days of Us', to: 'Sam', from: 'Alex' });
  cal.lock = false;
  const put = (d, it) => cal.days[d].items.push({ id: uid(), ...it });
  put(1, { type: 'note', text: 'Welcome to December! Every day until Christmas there is a little something waiting behind a door, just for you. Ready? ✨' });
  put(2, { type: 'coupon', title: 'One breakfast in bed', details: 'Pancakes, berries and the good coffee.', expires: 'any lazy Sunday' });
  put(3, { type: 'song', url: 'https://www.youtube.com/watch?v=yXQViqx6GMY', title: 'All I Want for Christmas Is You', artist: 'Mariah Carey', why: 'Because it is impossible not to dance to it.' });
  put(4, { type: 'photo', mediaId: await demoPhoto(), caption: 'my favourite view' });
  put(5, { type: 'giftcard', brand: 'Cozy Books', amount: '$40', code: 'DEMO-7XQ2-XMAS', message: 'For a new story to curl up with.' });
  put(6, { type: 'link', url: 'https://en.wikipedia.org/wiki/Advent_calendar', title: 'The history of advent calendars', note: 'A little nerdy fun for you.' });
  put(7, { type: 'note', text: 'Three things I love about you:\n1. Your laugh at your own jokes\n2. How you hum while cooking\n3. Everything else' });
  put(8, { type: 'coupon', title: 'A movie night, your pick', details: 'Blankets, popcorn and zero complaints from me.' });
  put(24, { type: 'note', text: 'Christmas Eve. Thank you for every single day of this year. Tomorrow, the big present ♥' });
  put(25, { type: 'coupon', title: 'A weekend getaway', details: 'Pack a bag, I have planned everything.' });
  await db.put('calendars', cal);
  await setActive(cal);
  state.mode = 'view';
  closeLayer('.welcome'); closeLayer('.sheet-wrap');
  state.firstRender = true;
  renderMain();
  toast('A demo calendar for you: tap any ornament!', 'sparkle', 3500);
}

// ---------------------------------------------------------------- events
document.addEventListener('click', async (e) => {
  const dp = e.target.closest('[data-dp], [data-dpset]');
  if (dp) {
    const box = dp.closest('[data-doorpicker]');
    const cur = +$('[name="count"]', box).value;
    updatePicker(box, dp.dataset.dpset ? +dp.dataset.dpset : cur + +dp.dataset.dp);
    sound.tap();
    return;
  }
  const day = e.target.closest('.bauble, .present, .house');
  if (day && !e.target.closest('.layer') && !$('.dz', overlays)) { onDayTap(+day.dataset.day, day); return; }
  const pic = e.target.closest('.rv-photo img');
  if (pic && pic.closest('.rv-list')) { openLightbox(+pic.closest('.rv-list').dataset.day, +(pic.closest('[data-vi]')?.dataset.vi || 0)); return; }
  if (e.target.classList.contains('lb-slide') || e.target.classList.contains('lb-track')) { closeLightbox(); return; }
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const a = b.dataset.a;
  sound.unlock();
  switch (a) {
    case 'sound': {
      const on = await sound.toggle();
      b.classList.toggle('on', on);
      b.innerHTML = `${icon(on ? 'sound' : 'mute')}<span>${on ? 'music on' : 'music off'}</span>`;
      if (on) sound.jingle();
      break;
    }
    case 'scene': {
      const cur = SCENES.findIndex((s) => s.id === document.body.dataset.scene);
      const nx = SCENES[(cur + 1) % SCENES.length];
      setScene(nx.id);
      b.innerHTML = `${icon(nx.icon)}<span>${nx.label}</span>`;
      sound.tap();
      break;
    }
    case 'mode': {
      const v = b.dataset.v;
      closeLayer('.sheet-wrap');
      if (v === state.mode) break;
      state.mode = v;
      state.peek = new Set();
      localStorage.setItem('advent.mode.' + state.cal.id, v);
      sound.jingle();
      const seg = $('.seg');
      if (seg) { $$('button', seg).forEach((x) => x.classList.toggle('active', x.dataset.v === v)); }
      document.body.classList.toggle('is-view', v === 'view');
      document.body.classList.toggle('is-edit', v !== 'view');
      refreshOrnaments();
      const hint = $('.hint');
      if (hint) hint.textContent = hintText();
      const ring = $('.ring small'); if (ring) ring.textContent = v === 'view' ? 'opened' : 'filled';
      toast(v === 'view' ? 'Preview mode: you’re seeing it as they will' : 'Create mode: tap ornaments to fill them', v === 'view' ? 'eye' : 'edit', 2200);
      break;
    }
    case 'share': openShare(); break;
    case 'settings': openSettings(); break;
    case 'library': openLibrary(); break;
    case 'close-sheet': closeLayer('.sheet-wrap'); break;
    case 'close-reveal': closeLayer('.reveal'); break;
    case 'lightbox': {
      const host = b.closest('.rv-list');
      if (host) openLightbox(+host.dataset.day, +(b.closest('[data-vi]')?.dataset.vi || 0));
      break;
    }
    case 'lb-close': closeLightbox(); break;
    case 'react-heart': {
      const c = state.cal, d = +b.closest('.rv-react').dataset.day;
      c.reactions ||= {};
      const r = (c.reactions[d] ||= {});
      r.heart = !r.heart;
      b.classList.toggle('on', r.heart); b.setAttribute('aria-pressed', r.heart);
      if (r.heart) { const q = b.getBoundingClientRect(); fx.sparkle(q.left + q.width / 2, q.top + q.height / 2, 18); sound.jingle(); vibrate(12); }
      await db.put('calendars', c);
      try { await share.postActivity(c.shareId, { day: d, heart: r.heart }); if (r.heart) toast(`Heart sent to ${c.from || 'them'} ♥`, 'heart', 2000); }
      catch { r.heart = !r.heart; b.classList.toggle('on', r.heart); await db.put('calendars', c); toast('Couldn’t send. Check your connection.', 'x'); }
      break;
    }
    case 'remind': {
      const c = state.cal, k = 'advent.remind.' + c.shareId;
      if (!share.pushSupported()) {
        toast(isIOS() && !navigator.standalone ? 'On iPhone: tap Share, then “Add to Home Screen”. Open it from there and tap remind me.' : 'This browser can’t show reminders', 'bell', 6000);
        break;
      }
      b.classList.add('busy');
      try {
        if (localStorage.getItem(k)) { await share.disableReminders(c.shareId); localStorage.removeItem(k); toast('Morning reminders off', 'check'); }
        else { await share.enableReminders(c.shareId); localStorage.setItem(k, '1'); toast('You’ll get a nudge each morning a new door is ready ✨', 'bell', 3800); }
      } catch (err) {
        console.error(err);
        toast(err.message === 'denied' ? 'Notifications are blocked for this site. Allow them in your browser settings.' : 'Couldn’t change reminders. Try again.', 'x', 4200);
      }
      b.classList.remove('busy');
      b.classList.toggle('on', !!localStorage.getItem(k));
      $('span', b).textContent = localStorage.getItem(k) ? 'reminders on' : 'remind me';
      break;
    }
    case 'edit-link': {
      const c = state.cal;
      b.classList.add('busy');
      try {
        if (!c.share) {
          const res = await share.publish(c);
          c.share = { id: res.id, key: res.key };
          if (res.updated) c.syncedAt = res.updated;
          await db.put('calendars', c);
        }
        const url = `${location.origin}${location.pathname}#edit=${c.share.id}.${c.share.key}`;
        const r = await share.shareLink(url, 'Private edit link for my advent calendar');
        if (r === 'copied') toast('Edit link copied. Open it on your other device, and keep it private.', 'copy', 4500);
        if (r === 'failed') prompt('Copy this private edit link:', url);
      } catch (err) { console.error(err); toast('Couldn’t make the edit link. Check your connection.', 'x', 3600); }
      b.classList.remove('busy');
      break;
    }
    case 'reveal-go': {
      const d = +b.dataset.day;
      if (d) {
        sound.tap();
        if (state.mode === 'view' && !isOpened(d)) { await markOpened(d); refreshDay(d); fx.sparkle(window.innerWidth / 2, window.innerHeight * 0.2, 24); sound.open(); }
        openReveal(d);
      }
      break;
    }
    case 'ed-prev': gotoEditorDay(state.editorDay - 1); break;
    case 'ed-next': gotoEditorDay(state.editorDay + 1); break;
    case 'ed-preview': {
      const d = state.editorDay;
      closeLayer('.sheet-wrap');
      await wait(250);
      const el = $(`#app [data-day="${d}"]`);
      if (el) el.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
      if (el) await wait(450);
      if (el) playOpening(d, el); else openReveal(d);
      break;
    }
    case 'add':
      if (state.form && state.form.type === b.dataset.type && state.form.index == null) state.form = null;
      else state.form = { type: b.dataset.type, item: null, index: null };
      sound.tap();
      renderForm($('.sheet-wrap.editor'));
      break;
    case 'form-cancel':
      if (state.form && state.form.previewUrl && !state.form.sharedPreview) URL.revokeObjectURL(state.form.previewUrl);
      state.form = null;
      renderForm($('.sheet-wrap.editor'));
      break;
    case 'it-edit': {
      const i = +b.dataset.i;
      const it = itemsOf(state.editorDay)[i];
      state.form = { type: it.type, item: { ...it }, index: i, previewUrl: (await mediaSrc(it)) || null };
      // previewUrl from cache must not be revoked; mark as shared
      state.form.sharedPreview = true;
      renderForm($('.sheet-wrap.editor'));
      break;
    }
    case 'it-up': {
      const i = +b.dataset.i, list = itemsOf(state.editorDay);
      [list[i - 1], list[i]] = [list[i], list[i - 1]];
      await save(); renderEditorBody();
      break;
    }
    case 'it-del': {
      const i = +b.dataset.i, list = itemsOf(state.editorDay);
      if (!confirm(`Remove this ${TYPES[list[i].type].label}?`)) break;
      const [it] = list.splice(i, 1);
      if (it.mediaId) media.remove(it.mediaId);
      await save(); renderEditorBody(); refreshDay(state.editorDay);
      toast('Removed', 'trash', 1500);
      break;
    }
    case 'record': {
      const blob = await openRecorder(b.dataset.kind);
      if (blob) await setFormBlob(blob);
      break;
    }
    case 'vplay': {
      const card = b.closest('.voice-card'), au = $('audio', card);
      if (au.paused) {
        $$('.reveal audio, .reveal video, .dz audio, .dz video').forEach((m) => m !== au && m.pause());
        au.play();
        card.classList.add('playing'); b.innerHTML = icon('pause');
        au.onended = au.onpause = () => { card.classList.remove('playing'); b.innerHTML = icon('play'); };
      } else au.pause();
      break;
    }
    case 'vinyl': {
      const row = b.closest('.vinyl-row'), au = $('audio', row);
      if (au.paused) {
        $$('.reveal audio, .reveal video, .dz audio, .dz video').forEach((m) => m !== au && m.pause());
        au.play(); row.classList.add('playing'); b.innerHTML = `${icon('pause')} pause`;
        au.onended = au.onpause = () => { row.classList.remove('playing'); b.innerHTML = `${icon('play')} play`; };
      } else au.pause();
      break;
    }
    case 'copy':
      try { await navigator.clipboard.writeText(b.dataset.copy); toast('Code copied', 'copy', 1600); }
      catch { toast(b.dataset.copy, 'copy', 5000); }
      break;
    case 'redeem': {
      const ticket = b.closest('.ticket');
      if (ticket.classList.contains('redeemed')) break;
      const id = b.dataset.id;
      for (const day of Object.values(state.cal.days)) for (const it of day.items) if (it.id === id) it.redeemed = true;
      await save();
      ticket.classList.add('redeemed', 'stamping');
      b.textContent = 'redeemed';
      vibrate([10, 40, 30]);
      sound.open();
      const r = ticket.getBoundingClientRect();
      fx.burst(r.left + r.width / 2, r.top + r.height / 2, { confetti: 60, sparks: 20, ring: false });
      break;
    }
    case 'snow': {
      localStorage.setItem('advent.snow', b.dataset.v);
      fx.setSnow(+b.dataset.v);
      $$('[data-a="snow"]').forEach((x) => x.classList.toggle('active', x === b));
      break;
    }
    case 'backup': {
      const file = await share.makeGiftFile(state.cal);
      await share.shareOrDownload(file, 'Advent calendar backup');
      break;
    }
    case 'reset-opened':
      state.cal.opened = [];
      await save(); closeLayer('.sheet-wrap'); refreshOrnaments();
      toast('All ornaments are closed again', 'flip');
      break;
    case 'delete-cal': {
      if (!confirm(`Delete “${state.cal.title}”? This can’t be undone.`)) break;
      for (const day of Object.values(state.cal.days)) for (const it of day.items) if (it.mediaId) await media.remove(it.mediaId);
      await db.del('calendars', state.cal.id);
      closeLayer('.sheet-wrap');
      const rest = await db.all('calendars');
      if (rest.length) { await setActive(rest[0]); state.firstRender = true; renderMain(); }
      else { localStorage.removeItem('advent.active'); state.cal = null; showWelcome(); }
      toast('Calendar deleted', 'trash');
      break;
    }
    case 'send-file': {
      if (!filledCount()) { toast('Fill at least one ornament first', 'gift'); break; }
      b.classList.add('busy');
      try {
        const file = await share.makeGiftFile(state.cal);
        const res = await share.shareOrDownload(file, `${state.cal.to ? state.cal.to + ', ' : ''}I made you an advent calendar! Open ${location.origin}${location.pathname} and choose “I received a gift file”.`);
        if (res === 'downloaded') toast('Gift file saved. Send it to them, then they choose “I received a gift file”.', 'download', 5000);
        if (res === 'shared') toast('Sent with love ♥', 'heart');
      } catch (err) { console.error(err); toast('Could not create the file', 'x'); }
      b.classList.remove('busy');
      break;
    }
    case 'send-link': {
      if (!filledCount()) { toast('Fill at least one ornament first', 'gift'); break; }
      const small = $('small', b), title = $('b', b);
      const oldSmall = small.innerHTML;
      b.classList.add('busy');
      let url;
      try {
        title.textContent = 'Wrapping it up…';
        const res = await share.publish(state.cal, ({ done, total, percentage }) => {
          small.textContent = done < total ? `Uploading photos & videos: ${done + 1} of ${total}…` : 'Saving your calendar…';
        });
        state.cal.share = { id: res.id, key: res.key };
        await save();
        url = share.hostedLink(res.id);
      } catch (err) {
        console.error(err);
        // no backend reachable (e.g. running locally): fall back to a text-only link
        url = await share.makeLink(state.cal);
        if (share.countMedia(state.cal)) toast('Couldn’t upload media right now, so this link carries text only. Try again later or use the gift file.', 'x', 5000);
      }
      b.classList.remove('busy');
      title.textContent = 'Update & resend the magic link';
      small.innerHTML = oldSmall;
      const res = await share.shareLink(url, `${state.cal.to ? state.cal.to + ', ' : ''}I made you an advent calendar ✨`);
      if (res === 'copied') toast('Magic link copied. Paste it to them ♥', 'copy', 3200);
      if (res === 'shared') toast('Sent with love ♥', 'heart');
      if (res === 'failed') prompt('Copy this link:', url);
      break;
    }
    case 'switch': {
      const c = await db.get('calendars', b.dataset.id);
      if (c) { await setActive(c); closeLayer('.sheet-wrap'); state.firstRender = true; renderMain(); }
      break;
    }
    case 'new-cal': {
      closeLayer('.sheet-wrap');
      showWelcome();
      break;
    }
    case 'demo': await createDemo(); break;
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target;
  e.preventDefault();
  if (form.matches('[data-form]')) return submitForm(form);
  if (form.matches('[data-react]')) {
    const c = state.cal, d = +form.closest('.rv-react').dataset.day;
    const input = $('input', form), text = input.value.trim();
    if (!text) return;
    const btn = $('button', form);
    btn.disabled = true;
    try {
      await share.postActivity(c.shareId, { day: d, reply: text });
      c.reactions ||= {};
      (c.reactions[d] ||= {}).reply = text;
      await db.put('calendars', c);
      input.value = ''; input.placeholder = 'change your reply…'; input.blur();
      const sent = $('.react-sent', form.closest('.rv-react'));
      $('span', sent).textContent = text; sent.hidden = false;
      sound.jingle(); vibrate(12);
      toast(`Sent to ${c.from || 'them'} ♥`, 'heart', 2200);
    } catch { toast('Couldn’t send. Check your connection.', 'x'); }
    btn.disabled = false;
    return;
  }
  if (form.matches('[data-welcome]')) {
    sound.unlock();
    const d = Object.fromEntries(new FormData(form).entries());
    const cal = newCalendar({ title: d.title.trim(), to: d.to.trim(), from: d.from.trim(), count: +d.count, start: d.start });
    await db.put('calendars', cal);
    await setActive(cal);
    state.mode = 'edit';
    const w = $('.welcome');
    w.classList.add('leaving');
    fx.burst(window.innerWidth / 2, window.innerHeight / 2, { confetti: 90, sparks: 30 });
    sound.open();
    await wait(reduceMotion ? 0 : 500);
    closeLayer('.welcome');
    state.firstRender = true;
    renderMain();
    setTimeout(() => toast(`Tap any ${thing()} to start filling it ✦`, 'sparkle', 3500), 1200);
    return;
  }
  if (form.matches('[data-settings]')) {
    const d = Object.fromEntries(new FormData(form).entries());
    const before = state.cal.count;
    const count = clampCount(d.count);
    Object.assign(state.cal, { title: d.title.trim() || 'Our December', to: d.to.trim(), from: d.from.trim(), count, start: parseISO(d.start) ? d.start : state.cal.start, lock: !!d.lock, order: d.shuffle ? 'shuffled' : 'ordered', layout: d.layout === 'tree' ? 'tree' : 'doors' });
    normalise(state.cal);
    await save();
    closeLayer('.sheet-wrap');
    renderMain();
    const hidden = Object.keys(state.cal.days).filter((k) => +k > count && state.cal.days[k].items.length).length;
    if (hidden) toast(`${plural(hidden, 'door')} beyond ${count} keep their surprises tucked away. Add doors back to see them.`, 'lock', 4200);
    else if (count !== before) toast(`Now ${plural(count, 'door')} ✦ surprises stay with their door numbers`, 'check', 2600);
    else toast('Saved ✦', 'check', 1500);
  }
});

document.addEventListener('change', async (e) => {
  const inp = e.target;
  if (inp.matches('[data-doorpicker] [name="start"]')) { const box = inp.closest('[data-doorpicker]'); updatePicker(box, +$('[name="count"]', box).value, true); }
  if (inp.matches('[data-pick]')) {
    const f = inp.files && inp.files[0];
    if (f) await setFormBlob(f);
  }
  if (inp.matches('[data-import]')) {
    const f = inp.files && inp.files[0];
    if (!f) return;
    try {
      toast('Unwrapping…', 'gift', 1500);
      const cal = await share.readGiftFile(f);
      await receive(cal);
    } catch (err) { toast(err.message || 'Could not open that file', 'x', 4000); }
  }
});

document.addEventListener('keydown', (e) => {
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && $('.dz.live', overlays) && !$('.lightbox', overlays) && !e.target.closest('input, textarea')) {
    $('.dz', overlays)._go(e.key === 'ArrowLeft' ? -1 : 1);
  }
  if (e.key === 'Escape') {
    const dz = $('.dz', overlays);
    if (closeLightbox()) return;
    if (dz && dz._esc) dz._esc();
    else if ($('.reveal', overlays)) closeLayer('.reveal');
    else if ($('.sheet-wrap', overlays)) closeLayer('.sheet-wrap');
  }
  if ($('.sheet-wrap.editor') && !e.target.closest('input, textarea, select')) {
    if (e.key === 'ArrowLeft') gotoEditorDay(state.editorDay - 1);
    if (e.key === 'ArrowRight') gotoEditorDay(state.editorDay + 1);
  }
});

// ---------------------------------------------------------------- boot
async function boot() {
  document.body.dataset.scene = localStorage.getItem('advent.scene') || 'midnight';
  fx.start();
  // While a card, sheet or intro covers the screen, pause everything behind it.
  const syncCovered = () => {
    const on = !!overlays.querySelector('.reveal, .sheet-wrap, .recorder, .dz');
    document.body.classList.toggle('covered', on);
    fx.setCovered(on);
  };
  new MutationObserver(syncCovered).observe(overlays, { childList: true });
  syncCovered();
  fx.setSnow(+(localStorage.getItem('advent.snow') || 1));
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    // when a new version takes over an already-controlled page, reload once to pick it up
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded && !$('.layer', overlays) && !$('.recorder', overlays)) { reloaded = true; location.reload(); }
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => reg.update()).catch(() => {});
  }

  const em = /[#&]edit=([A-Za-z0-9_-]{16,40})\.([A-Za-z0-9_-]{16,80})/.exec(location.hash);
  if (em) {
    history.replaceState(null, '', location.pathname);
    try {
      const remote = await share.fetchShared(em[1], em[2]);
      delete remote.withheld; delete remote.savedAt;
      let cal = (await db.all('calendars')).find((c) => c.role === 'mine' && c.share && c.share.id === em[1]);
      if (cal) mergeRemote(cal, remote);
      else cal = normalise({ ...remote, id: uid(), role: 'mine', share: { id: em[1], key: em[2] }, opened: [], created: Date.now(), syncedAt: remote.updated || 0, updated: remote.updated || 0 });
      await db.put('calendars', cal);
      await setActive(cal);
      state.mode = 'edit';
      localStorage.setItem('advent.mode.' + cal.id, 'edit');
      renderMain();
      toast('Ready to edit here ✦ Changes save to the same link.', 'check', 4200);
      syncOwner();
      return;
    } catch (err) {
      console.error(err);
      toast(err.message || 'That edit link didn’t work', 'x', 4500);
    }
  }
  const linkId = new URLSearchParams(location.search).get('c');
  const savedCopy = linkId && (await db.get('calendars', 'link-' + linkId));
  if (savedCopy) {
    // already received on this phone: open it straight away, refresh in the background
    await setActive(savedCopy);
    renderMain();
    syncReceived();
    return;
  }
  if (linkId) {
    try {
      const cal = await share.fetchShared(linkId);
      history.replaceState(null, '', location.pathname);
      await receive(cal, { shareId: linkId });
      return;
    } catch (err) {
      console.error(err);
      history.replaceState(null, '', location.pathname);
      const existing = await db.get('calendars', 'link-' + linkId);
      if (existing) { await setActive(existing); renderMain(); toast('Offline: showing the copy saved on this phone', 'x', 3500); return; }
      toast(err.message || 'That link seems to be broken', 'x', 4500);
    }
  }
  let rz;
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => { if (state.cal && state.cal.layout !== 'tree' && $('#app .village') && villageCols() !== villageColsNow) refreshOrnaments(); }, 200);
  });
  if (/[#&]c=/.test(location.hash)) {
    try {
      const cal = await share.readLink(location.hash);
      history.replaceState(null, '', location.pathname + location.search);
      if (cal) { await receive(cal); return; }
    } catch (err) {
      console.error(err);
      toast(err.message && err.message.includes('browser') ? err.message : 'That link seems to be broken', 'x', 4000);
    }
  }
  const id = localStorage.getItem('advent.active');
  let cal = id && (await db.get('calendars', id));
  if (!cal) cal = (await db.all('calendars'))[0];
  if (!cal) return showWelcome();
  await setActive(cal);
  renderMain();
  syncReceived();
  syncOwner();
}

// pick up days the sender added after sending the link
async function syncReceived() {
  const c = state.cal;
  if (!c || c.role !== 'received' || !c.shareId || !navigator.onLine) return;
  try { await receive(await share.fetchShared(c.shareId), { shareId: c.shareId, silent: true }); } catch {}
  reportOpens();
}

// refresh countdown/locks when the day changes or app is resumed
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.cal && !$('.layer', overlays)) {
    const cd = $('.countdown');
    if (cd) cd.innerHTML = `${icon('sparkle')}${countdownText()}`;
    refreshOrnaments();
    syncReceived();
    syncOwner();
  }
});

boot();
