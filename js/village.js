// "Door" layout: every day is the front door of a tiny snowy townhouse.
// Houses stand in rows along snowy streets; Christmas Day is a grand building
// with double doors.
import { seededShuffle } from './tree.js';

// A restrained, warm palette: limewashed walls, heritage door colours, brass.
const WALLS = ['ivory', 'linen', 'oat', 'clay', 'stone', 'ivory', 'cocoa'];
const DOORS = ['burgundy', 'forest', 'walnut', 'charcoal', 'cream', 'sage', 'burgundy'];
// door colours that look wrong on a given wall
const CLASH = { ivory: ['cream'], linen: ['cream'], oat: ['walnut', 'cream'], clay: ['burgundy', 'walnut'], stone: ['sage'], cocoa: ['walnut', 'charcoal'] };
const SHAPES = ['arch', 'square', 'arch', 'round'];
const DECOS = ['wreath', 'window', 'knocker', 'wreath', 'swag', 'window'];
const BULBS = ['l1', 'l2', 'l3', 'l4', 'l5'];

export function villageCols() {
  const w = window.innerWidth;
  return w >= 1100 ? 8 : w >= 700 ? 6 : 4;
}

function roofSVG(day, chimney, wide = false) {
  const kind = wide ? 'grand' : ['gable', 'steep', 'step'][day % 3];
  let roof, ridge;
  if (kind === 'step') {
    roof = 'M3 42 L18 42 L18 30 L32 30 L32 18 L44 18 L44 8 L56 8 L56 18 L68 18 L68 30 L82 30 L82 42 L97 42 Z';
    ridge = 'M3 42 L18 42 L18 30 L32 30 L32 18 L44 18 L44 8 L56 8 L56 18 L68 18 L68 30 L82 30 L82 42 L97 42';
  } else if (kind === 'steep') {
    roof = 'M3 42 L50 2 L97 42 Z';
    ridge = 'M2 43 L50 2 L98 43';
  } else {
    roof = 'M1 42 L50 10 L99 42 Z';
    ridge = 'M0 43 L50 10 L100 43';
  }
  // icicles under the eave
  let ice = 'M8 42';
  for (let x = 8, k = day; x < 92; x += 6, k++) ice += ` L${x + 3} ${42 + 3 + ((k * 7) % 5)} L${x + 6} 42`;
  ice += ' Z';
  // fairy lights strung under the eave, continuing house to house
  let bulbs = '';
  [0.1, 0.3, 0.5, 0.7, 0.9].forEach((t, i) => {
    const x = t * 100, y = 45 + 22 * t * (1 - t);
    const c = BULBS[(day + i) % BULBS.length];
    bulbs += `<g class="bulb ${c}" style="--bd:${(((day * 5 + i) * 0.37) % 3).toFixed(2)}s"><circle cx="${x}" cy="${y + 2}" r="4.5" class="halo"/><circle cx="${x}" cy="${y + 2}" r="1.9" class="core"/></g>`;
  });
  const attic = kind === 'step'
    ? '<rect x="45" y="22" width="10" height="12" rx="5" class="attic"/><rect x="45" y="22" width="10" height="12" rx="5" class="attic-frame"/>'
    : `<circle cx="50" cy="${kind === 'steep' ? 26 : 30}" r="${kind === 'grand' ? 6 : 5.5}" class="attic"/><circle cx="50" cy="${kind === 'steep' ? 26 : 30}" r="${kind === 'grand' ? 6 : 5.5}" class="attic-frame"/>`;
  const chim = chimney ? '<g class="smoke"><circle cx="72.5" cy="6" r="3"/><circle cx="72.5" cy="6" r="3"/><circle cx="72.5" cy="6" r="3"/></g><rect x="68" y="12" width="9" height="18" class="chim"/><rect x="66.5" y="10" width="12" height="4" rx="1.5" class="snowcap"/>' : '';
  return `<svg class="roof" viewBox="0 0 100 58" ${wide ? 'preserveAspectRatio="none"' : ''} aria-hidden="true">
    ${chim}
    <path d="${roof}" class="rf"/>
    ${wide ? '' : attic}
    <path d="${ridge}" class="rsnow"/>
    <path d="${ice}" class="ice"/>
    <path d="M0 45 Q50 57 100 45" class="wire"/>
    ${bulbs}
  </svg>`;
}

// A leaf of a pair of doors. `inner` is decoration markup; a `.span` wrapper on the
// left leaf covers the whole doorway, so a wreath can straddle the seam and swing with it.
function doorLeaf(extra = '', inner = '') {
  return `<span class="door ${extra}"><span class="door-back"></span>${inner}<span class="knob"></span><span class="padlock"><svg viewBox="0 0 24 24"><rect x="4" y="11" width="16" height="11" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4" fill="none"/></svg></span></span>`;
}

// every house has a pair of doors that open outwards
export function pair(deco) {
  if (deco === 'wreath' || deco === 'swag') {
    return doorLeaf('l', `<span class="span"><span class="deco ${deco}"></span></span>`) + doorLeaf('r');
  }
  const each = `<span class="deco ${deco}"></span>`; // window or knocker on both leaves
  return doorLeaf('l', each) + doorLeaf('r', each);
}

function house({ day, idx, row, col, cls, badge, label, num }) {
  const wall = WALLS[(day * 5 + 2) % WALLS.length];
  let d = (day * 3 + 1) % DOORS.length;
  while ((CLASH[wall] || []).includes(DOORS[d])) d = (d + 1) % DOORS.length;
  const shape = SHAPES[(day * 7) % SHAPES.length];
  const deco = DECOS[(day * 11 + 3) % DECOS.length];
  const chimney = day % 4 === 1;
  const h = ((day * 37) % 10) / 10;
  return `
    <button class="house w-${wall} d-${DOORS[d]} s-${shape} ${cls.join(' ')}" data-day="${day}" style="--i:${idx};--r:${row};--c:${col};--h:${h}" aria-label="${label}">
      ${roofSVG(day, chimney)}
      <span class="wall">
        <span class="sign"><b>${num ?? day}</b>${badge ? `<span class="badge">${badge}</span>` : ''}</span>
        <span class="doorway">
          <span class="lamp"><i></i></span>
          <span class="interior"><span class="glow"></span><span class="gift">✦</span></span>
          ${pair(deco)}
        </span>
        <span class="steps"></span>
      </span>
    </button>`;
}

function grand(day, { cls, badge, label, num, month, finale }) {
  return `
    <div class="plaza">
      <span class="pine left" aria-hidden="true"></span>
      <button class="house grand s-arch ${cls.join(' ')}" data-day="${day}" style="--i:${day + 4};--r:7;--c:0;--h:0" aria-label="${label}">
        <span class="grand-star" aria-hidden="true">★</span>
        ${roofSVG(day, false, true)}
        <span class="wall">
          <span class="sign"><b>${num ?? day}</b><small>${finale && finale !== 'the final door' ? finale : `${month || ''} · the finale`}</small>${badge ? `<span class="badge">${badge}</span>` : ''}</span>
          <span class="doorway double">
            <span class="lamp l"><i></i></span><span class="lamp"><i></i></span>
            <span class="interior"><span class="glow"></span><span class="gift">✦</span></span>
            ${doorLeaf('l')}${doorLeaf('r')}
            <span class="big-wreath"></span>
          </span>
          <span class="steps"></span>
        </span>
      </button>
      <span class="pine right" aria-hidden="true"></span>
    </div>`;
}

// dayInfo(day) -> { cls: [], badge: '', label: '', num, month, finale }
// The last door is always the grand building; the rest line the streets.
export function villageHTML(cal, dayInfo, cols = villageCols()) {
  const count = cal.count || 25;
  const days = Array.from({ length: count - 1 }, (_, i) => i + 1);
  const order = cal.order === 'shuffled' ? seededShuffle(days, cal.id) : days;
  let html = '';
  for (let r = 0; r * cols < order.length; r++) {
    const rowDays = order.slice(r * cols, r * cols + cols);
    html += `<div class="street" style="--cols:${cols}">${rowDays.map((day, c) => house({ day, idx: r * cols + c, row: r, col: c, ...dayInfo(day) })).join('')}</div><div class="walk" style="--r:${r}"></div>`;
  }
  html += grand(count, dayInfo(count)) + '<div class="walk last"></div>';
  return html;
}
