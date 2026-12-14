// Camera / microphone recorder for video notes and voice notes.
// Works on iOS Safari 14.3+ (mp4) and Android Chrome (webm/mp4).
import { icon } from './icons.js';

const VIDEO_TYPES = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
const AUDIO_TYPES = ['audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
const MAX_SECONDS = { video: 90, voice: 180 };

function pickType(list) {
  if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
  return list.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

export function canRecord() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function openRecorder(kind = 'video') {
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.className = `recorder rec-${kind}`;
    root.innerHTML = `
      <div class="rec-card">
        <div class="rec-top">
          <span class="rec-title">${kind === 'video' ? 'Record a video note' : 'Record a voice note'}</span>
          <button class="icon-btn" data-r="close" aria-label="Close">${icon('x')}</button>
        </div>
        <div class="rec-stage">
          ${kind === 'video'
            ? '<video class="rec-live" playsinline autoplay muted></video><video class="rec-play" playsinline controls hidden></video>'
            : '<div class="rec-orb"><div class="orb-core"></div><canvas class="rec-wave" width="600" height="160"></canvas></div><audio class="rec-play" controls hidden></audio>'}
          <div class="rec-timer"><i></i><span>0:00</span></div>
          <div class="rec-msg" hidden></div>
        </div>
        <div class="rec-controls">
          ${kind === 'video' ? `<button class="icon-btn ghost" data-r="flip" aria-label="Switch camera">${icon('flip')}</button>` : '<span class="spacer"></span>'}
          <button class="rec-btn" data-r="rec" aria-label="Start recording"><span></span></button>
          <span class="spacer"></span>
        </div>
        <div class="rec-done" hidden>
          <button class="btn ghost" data-r="retake">Retake</button>
          <button class="btn primary" data-r="use">${icon('check')} Use this</button>
        </div>
      </div>`;
    document.getElementById('overlays').appendChild(root);
    requestAnimationFrame(() => root.classList.add('show'));

    const $ = (s) => root.querySelector(s);
    const live = $('.rec-live'), play = $('.rec-play'), timerEl = $('.rec-timer span'), msg = $('.rec-msg');
    let stream, recorder, chunks = [], blob = null, facing = 'user', t0 = 0, tick, analyser, raf, audioCtx;

    async function startStream() {
      stopStream();
      try {
        stream = await navigator.mediaDevices.getUserMedia(kind === 'video'
          ? { video: { facingMode: facing, width: { ideal: 720 }, height: { ideal: 1280 } }, audio: { echoCancellation: true, noiseSuppression: true } }
          : { audio: { echoCancellation: true, noiseSuppression: true } });
        if (live) { live.srcObject = stream; live.classList.toggle('mirror', facing === 'user'); }
        if (kind === 'voice') visualise();
        msg.hidden = true;
      } catch (e) {
        msg.hidden = false;
        msg.textContent = e && e.name === 'NotAllowedError'
          ? 'Camera/microphone permission was blocked. Allow it in your browser settings, or upload a file instead.'
          : 'Could not access the ' + (kind === 'video' ? 'camera' : 'microphone') + ' on this device. You can upload a file instead.';
      }
    }
    function stopStream() {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      stream = null;
      cancelAnimationFrame(raf);
    }
    function visualise() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = audioCtx || new AC();
      const src = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const cv = $('.rec-wave'), c = cv.getContext('2d'), core = $('.orb-core');
      const draw = () => {
        analyser.getByteFrequencyData(data);
        c.clearRect(0, 0, cv.width, cv.height);
        const bars = 48, w = cv.width / bars;
        let sum = 0;
        for (let i = 0; i < bars; i++) {
          const v = data[Math.floor(i * data.length / bars / 1.5)] / 255;
          sum += v;
          const h = Math.max(4, v * cv.height * 0.9);
          const g = c.createLinearGradient(0, cv.height / 2 - h / 2, 0, cv.height / 2 + h / 2);
          g.addColorStop(0, '#ffe08a'); g.addColorStop(1, '#ff7aa2');
          c.fillStyle = g;
          c.beginPath();
          c.roundRect ? c.roundRect(i * w + 3, cv.height / 2 - h / 2, w - 6, h, 4) : c.rect(i * w + 3, cv.height / 2 - h / 2, w - 6, h);
          c.fill();
        }
        core.style.transform = `scale(${1 + (sum / bars) * 0.8})`;
        raf = requestAnimationFrame(draw);
      };
      draw();
    }

    function startRec() {
      if (!stream) return;
      const type = pickType(kind === 'video' ? VIDEO_TYPES : AUDIO_TYPES);
      try { recorder = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 2_000_000 } : undefined); }
      catch { recorder = new MediaRecorder(stream); }
      chunks = [];
      recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      recorder.onstop = () => {
        blob = new Blob(chunks, { type: recorder.mimeType || type || (kind === 'video' ? 'video/mp4' : 'audio/mp4') });
        play.src = URL.createObjectURL(blob);
        play.hidden = false;
        if (live) live.hidden = true;
        $('.rec-orb') && ($('.rec-orb').hidden = true);
        stopStream();
        root.classList.remove('recording');
        root.classList.add('reviewing');
        $('.rec-controls').hidden = true;
        $('.rec-done').hidden = false;
      };
      recorder.start(250);
      t0 = Date.now();
      root.classList.add('recording');
      tick = setInterval(() => {
        const s = (Date.now() - t0) / 1000;
        timerEl.textContent = fmt(s) + ' / ' + fmt(MAX_SECONDS[kind]);
        if (s >= MAX_SECONDS[kind]) stopRec();
      }, 200);
    }
    function stopRec() {
      clearInterval(tick);
      if (recorder && recorder.state !== 'inactive') recorder.stop();
    }

    function close(result) {
      stopRec();
      stopStream();
      if (audioCtx) audioCtx.close().catch(() => {});
      root.classList.remove('show');
      setTimeout(() => root.remove(), 350);
      resolve(result);
    }

    root.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-r]');
      if (!b) return;
      const a = b.dataset.r;
      if (a === 'close') close(null);
      if (a === 'rec') (recorder && recorder.state === 'recording') ? stopRec() : startRec();
      if (a === 'flip') { facing = facing === 'user' ? 'environment' : 'user'; await startStream(); }
      if (a === 'retake') {
        blob = null; play.hidden = true; play.removeAttribute('src');
        if (live) live.hidden = false;
        $('.rec-orb') && ($('.rec-orb').hidden = false);
        root.classList.remove('reviewing');
        $('.rec-controls').hidden = false; $('.rec-done').hidden = true;
        timerEl.textContent = '0:00';
        await startStream();
      }
      if (a === 'use') close(blob);
    });

    startStream();
  });
}
