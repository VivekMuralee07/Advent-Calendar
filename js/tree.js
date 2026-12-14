// Procedurally drawn Christmas tree (SVG) + ornament slot layout.
// Coordinates live in a 300 x 440 viewBox; slots are converted to %.
export const VB = { w: 300, h: 440 };

const ROWS = [
  [78, [130, 170]],
  [132, [108, 150, 192]],
  [184, [90, 130, 170, 210]],
  [229, [80, 123, 177, 220]],
  [272, [62, 106, 150, 194, 238]],
  [314, [38, 83, 128, 172, 217, 262]],
];
export const SLOTS = ROWS.flatMap(([y, xs], row) => xs.map((x) => ({ x: (x / VB.w) * 100, y: (y / VB.h) * 100, row })));
export const PRESENT = { x: 50, y: (392 / VB.h) * 100 };

const TIERS = [
  [16, 112, 58],
  [60, 182, 92],
  [108, 262, 122],
  [162, 342, 150],
];

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
export function seededShuffle(arr, seedStr) {
  let h = 2166136261;
  for (const ch of String(seedStr)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const r = rng(h);
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function tierPath([ay, by, hw]) {
  const cx = 150, h = by - ay;
  const k = Math.max(4, Math.round(hw / 17));
  let d = `M${cx} ${ay} C${cx - hw * 0.12} ${ay + h * 0.35} ${cx - hw * 0.72} ${by - h * 0.18} ${cx - hw} ${by}`;
  let scallop = `M${cx - hw} ${by - 3}`;
  for (let i = 0; i < k; i++) {
    const x0 = cx - hw + (2 * hw * i) / k, x1 = cx - hw + (2 * hw * (i + 1)) / k;
    d += ` Q${(x0 + x1) / 2} ${by + 12} ${x1} ${by}`;
    scallop += ` Q${(x0 + x1) / 2} ${by + 9} ${x1} ${by - 3}`;
  }
  d += ` C${cx + hw * 0.72} ${by - h * 0.18} ${cx + hw * 0.12} ${ay + h * 0.35} ${cx} ${ay}Z`;
  return { d, scallop };
}

function halfWidthAt(tier, y) {
  const [ay, by, hw] = tier;
  return hw * Math.max(0, Math.min(1, (y - ay) / (by - ay)));
}

export function treeSVG(seed = 'tree') {
  const r = rng(7);
  let tiers = '';
  TIERS.slice().reverse().forEach((t, idx) => {
    const { d, scallop } = tierPath(t);
    const [ay, by, hw] = t;
    // texture: needle strokes
    let needles = '';
    for (let i = 0; i < 26; i++) {
      const y = ay + 18 + r() * (by - ay - 18);
      const w = halfWidthAt(t, y) * 0.92;
      const x = 150 + (r() * 2 - 1) * w;
      const dir = x < 150 ? -1 : 1;
      const len = 6 + r() * 9;
      const light = r() < 0.45;
      needles += `<path d="M${x.toFixed(1)} ${y.toFixed(1)} l${(dir * len * 0.7).toFixed(1)} ${(len * 0.6).toFixed(1)} M${x.toFixed(1)} ${y.toFixed(1)} l${(-dir * len * 0.25).toFixed(1)} ${(len * 0.7).toFixed(1)}" class="${light ? 'needle-l' : 'needle-d'}"/>`;
    }
    // snow patches on the shoulders
    let snowBits = '';
    for (let i = 0; i < 3; i++) {
      const y = ay + (by - ay) * (0.3 + r() * 0.5);
      const w = halfWidthAt(t, y);
      const side = i % 2 ? 1 : -1;
      const x = 150 + side * w * (0.35 + r() * 0.3);
      snowBits += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(5 + r() * 6).toFixed(1)}" ry="${(1.8 + r() * 1.4).toFixed(1)}" class="snowbit"/>`;
    }
    const tierIndex = TIERS.length - 1 - idx;
    tiers += `
      <g class="tier" style="--ti:${tierIndex}">
        <ellipse cx="150" cy="${by + 4}" rx="${hw * 0.92}" ry="9" class="tier-shadow"/>
        <path d="${d}" fill="url(#treeFill)"/>
        <path d="${d}" fill="url(#treeShade)"/>
        <g class="needles">${needles}</g>
        ${snowBits}
        <path d="${scallop}" class="snowline"/>
      </g>`;
  });

  // garlands of lights
  let garlands = '';
  const COLORS = ['l1', 'l2', 'l3', 'l4', 'l5'];
  let bulbIndex = 0;
  const swoops = [
    [TIERS[0], 62, 14], [TIERS[1], 110, 18], [TIERS[1], 158, 16], [TIERS[2], 200, 20], [TIERS[2], 246, 18], [TIERS[3], 262, 22], [TIERS[3], 322, 20],
  ];
  swoops.forEach(([t, y, sag], si) => {
    const w = halfWidthAt(t, y) * 0.96;
    const tilt = si % 2 ? -6 : 6;
    const x0 = 150 - w, y0 = y - tilt, x1 = 150 + w, y1 = y + tilt;
    const cx = 150, cy = y + sag;
    garlands += `<path d="M${x0} ${y0} Q${cx} ${cy} ${x1} ${y1}" class="wire"/>`;
    const n = Math.max(4, Math.round(w / 11));
    for (let i = 0; i <= n; i++) {
      const tt = i / n;
      const bx = (1 - tt) ** 2 * x0 + 2 * (1 - tt) * tt * cx + tt * tt * x1;
      const by = (1 - tt) ** 2 * y0 + 2 * (1 - tt) * tt * cy + tt * tt * y1;
      const c = COLORS[bulbIndex % COLORS.length];
      garlands += `<g class="bulb ${c}" style="--bd:${((bulbIndex * 0.37) % 3).toFixed(2)}s"><circle cx="${bx.toFixed(1)}" cy="${(by + 2.2).toFixed(1)}" r="6" class="halo"/><circle cx="${bx.toFixed(1)}" cy="${(by + 2.2).toFixed(1)}" r="2.3" class="core"/></g>`;
      bulbIndex++;
    }
  });

  const deco = (x, y, w, h, cls) => `
    <g class="deco-gift ${cls}" transform="translate(${x} ${y})">
      <rect x="${-w / 2}" y="${-h}" width="${w}" height="${h}" rx="3" class="box"/>
      <rect x="${-w / 2 - 2}" y="${-h - 6}" width="${w + 4}" height="8" rx="2" class="lid"/>
      <rect x="-3" y="${-h - 6}" width="6" height="${h + 6}" class="rib"/>
      <path d="M0 ${-h - 6} c-10 -12 -18 -2 -8 2 M0 ${-h - 6} c10 -12 18 -2 8 2" class="bow"/>
    </g>`;

  return `
  <svg class="tree-svg" viewBox="0 0 ${VB.w} ${VB.h}" aria-hidden="true">
    <defs>
      <linearGradient id="treeFill" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="var(--tree-a)"/><stop offset=".48" stop-color="var(--tree-b)"/><stop offset="1" stop-color="var(--tree-c)"/>
      </linearGradient>
      <linearGradient id="treeShade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fff" stop-opacity=".10"/><stop offset=".7" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".28"/>
      </linearGradient>
      <linearGradient id="trunkG" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#7a4a2c"/><stop offset=".5" stop-color="#5a3420"/><stop offset="1" stop-color="#3a2014"/>
      </linearGradient>
      <radialGradient id="groundG" cx=".5" cy=".3" r=".7">
        <stop offset="0" stop-color="var(--snow)"/><stop offset="1" stop-color="var(--snow-shade)"/>
      </radialGradient>
      <radialGradient id="treeGlow" cx=".5" cy=".55" r=".5">
        <stop offset="0" stop-color="var(--glow)" stop-opacity=".55"/><stop offset="1" stop-color="var(--glow)" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <ellipse cx="150" cy="230" rx="170" ry="210" fill="url(#treeGlow)" class="tree-aura"/>
    <path d="M-10 412 Q20 372 90 370 Q150 360 210 370 Q280 372 310 412 Q150 432 -10 412Z" fill="url(#groundG)"/>
    <rect x="137" y="330" width="26" height="50" rx="4" fill="url(#trunkG)"/>
    <g class="tiers">${tiers}</g>
    <g class="garlands">${garlands}</g>
    ${deco(58, 398, 38, 28, 'g1')}
    ${deco(246, 400, 44, 24, 'g2')}
    ${deco(92, 408, 26, 18, 'g3')}
  </svg>`;
}

export const STAR_SVG = `
  <svg viewBox="-50 -50 100 100" class="star-svg" aria-hidden="true">
    <defs>
      <radialGradient id="starG" cx=".4" cy=".35" r=".7">
        <stop offset="0" stop-color="#fffbe6"/><stop offset=".45" stop-color="#ffd76a"/><stop offset="1" stop-color="#d99a1e"/>
      </radialGradient>
    </defs>
    <path d="M0 -44 L12 -14 L44 -13 L19 7 L28 40 L0 21 L-28 40 L-19 7 L-44 -13 L-12 -14 Z" fill="url(#starG)" stroke="#fff3c4" stroke-width="2" stroke-linejoin="round"/>
    <path d="M0 -44 L12 -14 L0 0 Z M44 -13 L19 7 L0 0 Z M28 40 L0 21 L0 0Z M-28 40 L-19 7 L0 0Z M-44 -13 L-12 -14 L0 0Z" fill="#fff" opacity=".22"/>
  </svg>`;
