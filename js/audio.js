// All sound is synthesised with WebAudio: no audio files to download.
// A music-box rendition of "Jingle Bells" (public domain) plus small effects.
let ctx, master, music, fxBus, reverb;
let musicOn = false, musicTimer = null, ducked = false;

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
  // simple feedback-delay "reverb" for a sparkly tail
  reverb = ctx.createDelay(); reverb.delayTime.value = 0.23;
  const fb = ctx.createGain(); fb.gain.value = 0.32;
  const wet = ctx.createGain(); wet.gain.value = 0.35;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
  reverb.connect(lp); lp.connect(fb); fb.connect(reverb); lp.connect(wet); wet.connect(master);
  music = ctx.createGain(); music.gain.value = 0; music.connect(master); music.connect(reverb);
  fxBus = ctx.createGain(); fxBus.gain.value = 0.8; fxBus.connect(master); fxBus.connect(reverb);
  return ctx;
}

const NOTE = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880, C6: 1046.5, E6: 1318.5, G3: 196.0, C3: 130.81, F3: 174.61 };

function bell(freq, when, dur = 1.4, vol = 0.18, dest = music) {
  const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), o3 = ctx.createOscillator();
  const g = ctx.createGain();
  o1.type = 'sine'; o1.frequency.value = freq;
  o2.type = 'sine'; o2.frequency.value = freq * 2.01;
  o3.type = 'triangle'; o3.frequency.value = freq * 3.98;
  const g2 = ctx.createGain(); g2.gain.value = 0.32;
  const g3 = ctx.createGain(); g3.gain.value = 0.08;
  o1.connect(g); o2.connect(g2).connect(g); o3.connect(g3).connect(g);
  g.connect(dest);
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(vol, when + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  for (const o of [o1, o2, o3]) { o.start(when); o.stop(when + dur + 0.05); }
}

// melody as [note, beats]
const MELODY = [
  ['E5', 1], ['E5', 1], ['E5', 2], ['E5', 1], ['E5', 1], ['E5', 2],
  ['E5', 1], ['G5', 1], ['C5', 1.5], ['D5', 0.5], ['E5', 4],
  ['F5', 1], ['F5', 1], ['F5', 1.5], ['F5', 0.5], ['F5', 1], ['E5', 1], ['E5', 1], ['E5', 0.5], ['E5', 0.5],
  ['E5', 1], ['D5', 1], ['D5', 1], ['E5', 1], ['D5', 2], ['G5', 2],
  ['E5', 1], ['E5', 1], ['E5', 2], ['E5', 1], ['E5', 1], ['E5', 2],
  ['E5', 1], ['G5', 1], ['C5', 1.5], ['D5', 0.5], ['E5', 4],
  ['F5', 1], ['F5', 1], ['F5', 1.5], ['F5', 0.5], ['F5', 1], ['E5', 1], ['E5', 1], ['E5', 0.5], ['E5', 0.5],
  ['G5', 1], ['G5', 1], ['F5', 1], ['D5', 1], ['C5', 4],
];
const BASS = ['C4', 'C4', 'C4', 'C4', 'F3', 'C4', 'G3', 'G3', 'C4', 'C4', 'C4', 'C4', 'F3', 'C4', 'G3', 'C4'];
const BEAT = 0.34;

function scheduleLoop() {
  if (!musicOn) return;
  const start = ctx.currentTime + 0.1;
  let tt = start;
  for (const [n, b] of MELODY) { bell(NOTE[n], tt, Math.max(0.9, b * BEAT * 2.2), 0.14); tt += b * BEAT; }
  const bars = (tt - start) / (BEAT * 4);
  for (let i = 0; i < bars; i++) bell(NOTE[BASS[i % BASS.length]] / 2, start + i * BEAT * 4, 1.8, 0.07);
  // little sleigh-bell shimmer every bar
  for (let i = 0; i < bars * 2; i++) jingle(start + i * BEAT * 2 + BEAT, 0.025, music);
  const total = (tt - start + BEAT * 4) * 1000;
  musicTimer = setTimeout(scheduleLoop, total - 150);
}

function jingle(when, vol = 0.06, dest = fxBus) {
  const len = 0.12;
  const buf = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 7000; bp.Q.value = 2.5;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(bp).connect(g).connect(dest);
  src.start(when);
}

export const sound = {
  get on() { return musicOn; },
  async toggle() {
    if (!ensure()) return false;
    if (ctx.state === 'suspended') await ctx.resume();
    musicOn = !musicOn;
    localStorage.setItem('advent.sound', musicOn ? '1' : '0');
    if (musicOn) {
      music.gain.cancelScheduledValues(ctx.currentTime);
      music.gain.setTargetAtTime(ducked ? 0.05 : 0.6, ctx.currentTime, 0.3);
      scheduleLoop();
    } else {
      clearTimeout(musicTimer);
      music.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
    }
    return musicOn;
  },
  duck(on) {
    ducked = on;
    if (!ctx || !musicOn) return;
    music.gain.setTargetAtTime(on ? 0.05 : 0.6, ctx.currentTime, 0.4);
  },
  // unlock audio context on first gesture (iOS)
  unlock() { if (ensure() && ctx.state === 'suspended') ctx.resume(); },
  tap() {
    if (!fxOn()) return;
    bell(NOTE.C6 * (1 + Math.random() * 0.06), ctx.currentTime, 0.5, 0.06, fxBus);
  },
  jingle() {
    if (!fxOn()) return;
    for (let i = 0; i < 4; i++) jingle(ctx.currentTime + i * 0.06, 0.07);
  },
  open() {
    if (!fxOn()) return;
    const n = ['C5', 'E5', 'G5', 'C6', 'E6'];
    n.forEach((k, i) => bell(NOTE[k], ctx.currentTime + i * 0.07, 1.6, 0.11, fxBus));
    for (let i = 0; i < 8; i++) jingle(ctx.currentTime + i * 0.05, 0.08);
  },
  locked() {
    if (!fxOn()) return;
    bell(NOTE.E4, ctx.currentTime, 0.4, 0.1, fxBus);
    bell(NOTE.C4, ctx.currentTime + 0.09, 0.5, 0.1, fxBus);
  },
  whoosh() {
    if (!fxOn()) return;
    const len = 0.5;
    const buf = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.sin((i / d.length) * Math.PI) * 0.6;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8;
    f.frequency.setValueAtTime(400, ctx.currentTime); f.frequency.exponentialRampToValueAtTime(3000, ctx.currentTime + len);
    const g = ctx.createGain(); g.gain.value = 0.12;
    src.connect(f).connect(g).connect(fxBus);
    src.start();
  },
};

// effects follow the same sound toggle as the music
function fxOn() {
  return ctx && ctx.state === 'running' && musicOn;
}
