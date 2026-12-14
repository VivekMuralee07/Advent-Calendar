// Ambient canvases: twinkling stars + shooting stars, depth snowfall, and a
// particle FX layer for bursts, confetti and sparkles.
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DPR = Math.min(window.devicePixelRatio || 1, 1.5);

function fit(canvas) {
  const w = window.innerWidth, h = window.innerHeight;
  canvas.width = Math.round(w * DPR);
  canvas.height = Math.round(h * DPR);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  return { ctx, w, h };
}

// Pre-rendered soft flake sprite
function sprite(size, inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.45, inner.replace(/[\d.]+\)$/, '0.7)'));
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return c;
}

const flakeSprite = sprite(64);
const glowSprite = sprite(64, 'rgba(255,236,170,1)', 'rgba(255,200,90,0)');

let snowCtx, starCtx, fxCtx, W = 0, H = 0;
let flakes = [], stars = [], shooting = [], particles = [];
let wind = 0, t = 0, running = true, snowAmount = 1, covered = false, frame = 0;
let pointerX = 0.5;

function makeFlakes() {
  const n = Math.round(Math.min(150, (W * H) / 9000) * (reduce ? 0.35 : 1) * snowAmount);
  flakes = Array.from({ length: n }, () => newFlake(true));
}
function newFlake(anywhere) {
  const depth = Math.random();
  return {
    x: Math.random() * W,
    y: anywhere ? Math.random() * H : -10,
    r: 0.8 + depth * depth * 4.2,
    vy: 0.25 + depth * 1.1,
    sway: 0.4 + Math.random() * 1.2,
    ph: Math.random() * Math.PI * 2,
    a: 0.35 + depth * 0.6,
    d: depth,
  };
}
function makeStars() {
  const n = Math.round(Math.min(140, (W * H) / 6000));
  stars = Array.from({ length: n }, () => ({
    x: Math.random() * W,
    y: Math.random() * H * 0.62,
    r: Math.random() < 0.08 ? 1.6 + Math.random() : 0.4 + Math.random() * 0.9,
    tw: 0.5 + Math.random() * 2.5,
    ph: Math.random() * 6.28,
  }));
}

function resize() {
  ({ ctx: snowCtx, w: W, h: H } = fit(document.getElementById('snow')));
  ({ ctx: starCtx } = fit(document.getElementById('stars')));
  ({ ctx: fxCtx } = fit(document.getElementById('fx')));
  makeFlakes();
  makeStars();
}

function drawStars() {
  starCtx.clearRect(0, 0, W, H);
  const scene = document.body.dataset.scene;
  if (scene === 'dawn') return;
  for (const s of stars) {
    const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * s.tw + s.ph));
    starCtx.globalAlpha = a;
    starCtx.fillStyle = '#fff';
    starCtx.beginPath();
    starCtx.arc(s.x, s.y, s.r, 0, 6.283);
    starCtx.fill();
    if (s.r > 1.5) {
      starCtx.globalAlpha = a * 0.5;
      starCtx.fillRect(s.x - s.r * 3, s.y - 0.3, s.r * 6, 0.6);
      starCtx.fillRect(s.x - 0.3, s.y - s.r * 3, 0.6, s.r * 6);
    }
  }
  // shooting stars
  if (!reduce && Math.random() < 0.0035 && shooting.length < 2) {
    shooting.push({ x: Math.random() * W * 0.8 + W * 0.2, y: Math.random() * H * 0.3, vx: -(6 + Math.random() * 5), vy: 2.5 + Math.random() * 2, life: 1 });
  }
  shooting = shooting.filter((s) => s.life > 0);
  for (const s of shooting) {
    const grd = starCtx.createLinearGradient(s.x, s.y, s.x - s.vx * 12, s.y - s.vy * 12);
    grd.addColorStop(0, `rgba(255,255,255,${s.life})`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    starCtx.globalAlpha = 1;
    starCtx.strokeStyle = grd;
    starCtx.lineWidth = 1.6;
    starCtx.beginPath();
    starCtx.moveTo(s.x, s.y);
    starCtx.lineTo(s.x - s.vx * 12, s.y - s.vy * 12);
    starCtx.stroke();
    s.x += s.vx; s.y += s.vy; s.life -= 0.016;
  }
  starCtx.globalAlpha = 1;
}

function drawSnow() {
  snowCtx.clearRect(0, 0, W, H);
  wind = Math.sin(t * 0.13) * 0.6 + Math.sin(t * 0.041) * 0.4 + (pointerX - 0.5) * 0.8;
  for (let i = 0; i < flakes.length; i++) {
    const f = flakes[i];
    f.y += f.vy * (reduce ? 0.5 : 1);
    f.x += wind * (0.3 + f.d) + Math.sin(t * f.sway + f.ph) * 0.35;
    if (f.y > H + 10) flakes[i] = newFlake(false);
    if (f.x > W + 10) f.x = -10;
    if (f.x < -10) f.x = W + 10;
    const s = f.r * 2.6;
    snowCtx.globalAlpha = f.a;
    snowCtx.drawImage(flakeSprite, f.x - s / 2, f.y - s / 2, s, s);
  }
  snowCtx.globalAlpha = 1;
}

// ---------- particles ----------
const CONFETTI = ['#dcb57e', '#f3e2bf', '#8a2c35', '#b0643c', '#fff6e8', '#c99a55', '#6e1f29'];

let fxDirty = false;
function drawFx() {
  fxCtx.clearRect(0, 0, W, H);
  fxDirty = particles.length > 0; // one last clear after the final particle fades
  particles = particles.filter((p) => p.life > 0);
  for (const p of particles) {
    p.vx *= p.drag; p.vy = p.vy * p.drag + p.g;
    p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= p.decay;
    const a = Math.max(0, Math.min(1, p.life));
    fxCtx.globalAlpha = a;
    if (p.kind === 'confetti') {
      fxCtx.save();
      fxCtx.translate(p.x, p.y);
      fxCtx.rotate(p.rot);
      fxCtx.scale(1, Math.cos(p.rot * 2.3));
      fxCtx.fillStyle = p.c;
      fxCtx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
      fxCtx.restore();
    } else if (p.kind === 'spark') {
      const s = p.s * (0.6 + a * 0.6);
      fxCtx.drawImage(glowSprite, p.x - s, p.y - s, s * 2, s * 2);
      fxCtx.fillStyle = '#fff';
      fxCtx.save();
      fxCtx.translate(p.x, p.y);
      fxCtx.rotate(p.rot);
      star4(fxCtx, s * 0.55);
      fxCtx.restore();
    } else if (p.kind === 'ring') {
      fxCtx.strokeStyle = p.c;
      fxCtx.lineWidth = 3 * a;
      fxCtx.beginPath();
      fxCtx.arc(p.x, p.y, p.s * (1.6 - a), 0, 6.283);
      fxCtx.stroke();
    } else if (p.kind === 'frost') {
      fxCtx.drawImage(flakeSprite, p.x - p.s, p.y - p.s, p.s * 2, p.s * 2);
    }
  }
  fxCtx.globalAlpha = 1;
}
function star4(c, r) {
  c.beginPath();
  for (let i = 0; i < 8; i++) {
    const rr = i % 2 ? r * 0.28 : r;
    const a = (i / 8) * Math.PI * 2;
    c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  c.closePath();
  c.fill();
}

export function burst(x, y, { confetti = 90, sparks = 40, ring = true } = {}) {
  if (reduce) { confetti = Math.round(confetti / 3); sparks = Math.round(sparks / 3); }
  for (let i = 0; i < confetti; i++) {
    const a = Math.random() * Math.PI * 2, v = 4 + Math.random() * 9;
    particles.push({ kind: 'confetti', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 4, g: 0.22, drag: 0.965, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, s: 7 + Math.random() * 7, c: CONFETTI[i % CONFETTI.length], life: 1.6 + Math.random(), decay: 0.012 });
  }
  for (let i = 0; i < sparks; i++) {
    const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 7;
    particles.push({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.03, drag: 0.94, rot: Math.random() * 6, vr: 0.05, s: 5 + Math.random() * 9, life: 1, decay: 0.014 + Math.random() * 0.012 });
  }
  if (ring) {
    particles.push({ kind: 'ring', x, y, vx: 0, vy: 0, g: 0, drag: 1, rot: 0, vr: 0, s: 120, c: 'rgba(255,230,160,.9)', life: 1, decay: 0.03 });
    particles.push({ kind: 'ring', x, y, vx: 0, vy: 0, g: 0, drag: 1, rot: 0, vr: 0, s: 80, c: 'rgba(255,255,255,.9)', life: 1, decay: 0.04 });
  }
}

export function sparkle(x, y, n = 14) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 3.5;
    particles.push({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, g: 0.04, drag: 0.95, rot: Math.random() * 6, vr: 0.06, s: 3 + Math.random() * 6, life: 1, decay: 0.025 + Math.random() * 0.02 });
  }
}

export function frost(x, y, n = 18) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 0.6 + Math.random() * 2.4;
    particles.push({ kind: 'frost', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.02, drag: 0.96, rot: 0, vr: 0, s: 3 + Math.random() * 5, life: 1, decay: 0.02 });
  }
}

export function setCovered(v) { covered = v; }

export function setSnow(amount) {
  snowAmount = amount;
  makeFlakes();
}

function loop() {
  if (running) {
    t += 1 / 60;
    frame++;
    // the sky sits behind open cards: hold it still so their blur stays cheap
    if (!covered) {
      if (frame % 2 === 0) drawStars(); // twinkling reads fine at 30fps
      drawSnow();
    }
    if (particles.length || fxDirty) drawFx();
  }
  requestAnimationFrame(loop);
}

export function start() {
  resize();
  let rt;
  window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(resize, 150); });
  document.addEventListener('visibilitychange', () => { running = !document.hidden; });
  window.addEventListener('pointermove', (e) => { pointerX = e.clientX / W; }, { passive: true });
  requestAnimationFrame(loop);
}
