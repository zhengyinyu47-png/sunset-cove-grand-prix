// Sunset Cove Grand Prix — an original pseudo-3D kart racer.
// Race 7 rival karts over 3 laps of a seaside circuit at golden hour.
// Pick up floating crates for items, drift through corners, hit boost pads,
// and cross the finish line first. Keyboard + mouse, fully offline, no assets:
// every sprite is drawn procedurally and every sound is synthesized.
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
let W = 1280, H = 720;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize); resize();

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot'); // start | play | item | finish (screenshot scenes)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const overlap = (x1, w1, x2, w2, p = 1) => {
  const h1 = w1 * p / 2, h2 = w2 * p / 2;
  return !(x1 + h1 < x2 - h2 || x1 - h1 > x2 + h2);
};
let seed = 1234567;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

// ---------- track ----------
const SEG = 200;              // segment length (world units)
const RUMBLE = 3;
const ROAD_W = 2100;
const LANES = 3;
const CAM_H = 1150;
const CAM_DEPTH = 0.84;
const DRAW_DIST = 190;
const FOG_DENSITY = 4.2;
const MAX_SPEED = SEG * 60;
const CENTRIFUGAL = 0.31;
const TOTAL_LAPS = 3;

const segments = [];
let trackLength = 0;

function lastY() { return segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y; }
function addSegment(curve, y) {
  const n = segments.length;
  segments.push({
    index: n, curve,
    p1: { world: { y: lastY(), z: n * SEG }, camera: {}, screen: {} },
    p2: { world: { y, z: (n + 1) * SEG }, camera: {}, screen: {} },
    sprites: [], karts: [], items: [], pads: [], slicks: [],
    color: Math.floor(n / RUMBLE) % 2,
    fog: 0, clip: 0, looped: false,
  });
}
function addRoad(enter, hold, leave, curve, dy) {
  const startY = lastY();
  const endY = startY + dy * SEG;
  const total = enter + hold + leave;
  for (let n = 0; n < enter; n++) addSegment(curve * (n / enter), lerp(startY, endY, n / total));
  for (let n = 0; n < hold; n++) addSegment(curve, lerp(startY, endY, (enter + n) / total));
  for (let n = 0; n < leave; n++) addSegment(curve * (1 - n / leave), lerp(startY, endY, (enter + hold + n) / total));
}
const LEN = { SHORT: 25, MEDIUM: 50, LONG: 100 };
const CURVE = { EASY: 2, MEDIUM: 4, HARD: 6 };
const HILL = { LOW: 20, MEDIUM: 40, HIGH: 60 };

function buildTrack() {
  segments.length = 0;
  addRoad(LEN.MEDIUM, LEN.MEDIUM, LEN.MEDIUM, 0, 0);                    // start straight
  addRoad(LEN.MEDIUM, LEN.MEDIUM, LEN.MEDIUM, CURVE.EASY, HILL.LOW);   // cove sweep
  addRoad(LEN.SHORT, LEN.MEDIUM, LEN.SHORT, -CURVE.MEDIUM, HILL.MEDIUM);
  addRoad(LEN.MEDIUM, LEN.LONG, LEN.MEDIUM, CURVE.MEDIUM, -HILL.LOW);  // cliff run
  addRoad(LEN.SHORT, LEN.SHORT, LEN.SHORT, -CURVE.HARD, 0);            // hairpin
  addRoad(LEN.MEDIUM, LEN.MEDIUM, LEN.MEDIUM, CURVE.EASY, HILL.HIGH);  // lighthouse climb
  addRoad(LEN.LONG, LEN.MEDIUM, LEN.MEDIUM, -CURVE.EASY, -HILL.MEDIUM);// downhill esses
  addRoad(LEN.SHORT, LEN.MEDIUM, LEN.SHORT, CURVE.HARD, HILL.LOW);
  addRoad(LEN.MEDIUM, LEN.MEDIUM, LEN.MEDIUM, -CURVE.MEDIUM, -HILL.LOW);
  addRoad(LEN.MEDIUM, LEN.LONG, LEN.MEDIUM, CURVE.EASY, 0);            // beach straight
  addRoad(LEN.SHORT, LEN.SHORT, LEN.MEDIUM, -CURVE.HARD, HILL.MEDIUM);
  addRoad(LEN.MEDIUM, LEN.MEDIUM, LEN.MEDIUM, 0, -lastY() / SEG);       // home straight
  trackLength = segments.length * SEG;

  // roadside dressing
  for (let n = 0; n < segments.length; n++) {
    const s = segments[n];
    if (n % 7 === 0) s.sprites.push({ kind: 'lantern', offset: -1.55 });
    if (n % 7 === 3) s.sprites.push({ kind: 'lantern', offset: 1.55 });
    if (n % 11 === 5) s.sprites.push({ kind: rnd() > 0.5 ? 'palm' : 'pine', offset: -(2.1 + rnd() * 2.4) });
    if (n % 13 === 6) s.sprites.push({ kind: rnd() > 0.4 ? 'palm' : 'rock', offset: 2.1 + rnd() * 2.6 });
    if (n % 29 === 10) s.sprites.push({ kind: 'billboard', offset: -2.6, hue: Math.floor(rnd() * 4) });
    if (n % 37 === 20) s.sprites.push({ kind: 'billboard', offset: 2.6, hue: Math.floor(rnd() * 4) });
    if (n % 53 === 30) s.sprites.push({ kind: 'house', offset: -(3.4 + rnd() * 2), hue: Math.floor(rnd() * 4) });
  }
  // start gantry + grandstands
  segments[26].sprites.push({ kind: 'gantry', offset: 0 });
  for (let n = 0; n < 14; n++) {
    segments[n].sprites.push({ kind: 'stand', offset: -3.1 });
    segments[n].sprites.push({ kind: 'stand', offset: 3.1 });
  }
  // item crate rows + boost pads
  for (let base = 60; base < segments.length - 20; base += 95) {
    for (const off of [-0.55, 0, 0.55]) segments[base].items.push({ offset: off, taken: false, respawn: 0 });
  }
  for (let base = 130; base < segments.length - 20; base += 170) {
    segments[base].pads.push({ offset: (rnd() - 0.5) * 0.9 });
    segments[base + 1].pads.push({ offset: segments[base].pads[0].offset });
  }
}
function findSegment(z) {
  return segments[Math.floor(z / SEG) % segments.length];
}
function increase(start, inc, max) {
  let r = start + inc;
  while (r >= max) r -= max;
  while (r < 0) r += max;
  return r;
}

// ---------- procedural sprites ----------
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
const shade = (hex, f) => {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp(Math.round(((n >> 16) & 255) * f), 0, 255);
  const g = clamp(Math.round(((n >> 8) & 255) * f), 0, 255);
  const b = clamp(Math.round((n & 255) * f), 0, 255);
  return `rgb(${r},${g},${b})`;
};

// Rear-view kart with driver, drawn once per colour.
function kartSprite(body, suit, helmet) {
  const c = makeCanvas(240, 200), g = c.getContext('2d');
  // shadow
  g.fillStyle = 'rgba(20,10,40,0.35)';
  g.beginPath(); g.ellipse(120, 186, 104, 15, 0, 0, Math.PI * 2); g.fill();
  // rear wheels
  for (const x of [18, 178]) {
    g.fillStyle = '#17171f'; rr(g, x, 118, 44, 66, 12); g.fill();
    g.fillStyle = '#2c2c3a'; rr(g, x + 6, 126, 32, 50, 9); g.fill();
    g.fillStyle = '#cfd6e4'; g.beginPath(); g.arc(x + 22, 151, 11, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#7d8698'; g.beginPath(); g.arc(x + 22, 151, 5, 0, Math.PI * 2); g.fill();
  }
  // front wheels peeking out
  for (const x of [44, 172]) { g.fillStyle = '#1d1d28'; rr(g, x, 104, 24, 38, 8); g.fill(); }
  // chassis / body
  const grad = g.createLinearGradient(0, 84, 0, 176);
  grad.addColorStop(0, shade(body, 1.25)); grad.addColorStop(0.55, body); grad.addColorStop(1, shade(body, 0.62));
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(52, 172); g.quadraticCurveTo(46, 112, 78, 98); g.lineTo(162, 98);
  g.quadraticCurveTo(194, 112, 188, 172); g.quadraticCurveTo(120, 186, 52, 172); g.fill();
  // side pods
  g.fillStyle = shade(body, 0.8);
  rr(g, 40, 138, 34, 30, 10); g.fill(); rr(g, 166, 138, 34, 30, 10); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.85)';
  rr(g, 46, 146, 22, 6, 3); g.fill(); rr(g, 172, 146, 22, 6, 3); g.fill();
  // rear wing
  g.fillStyle = shade(body, 0.7); rr(g, 58, 74, 124, 16, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.9)'; rr(g, 58, 74, 124, 6, 3); g.fill();
  g.fillStyle = '#26262f'; rr(g, 84, 88, 10, 22, 3); g.fill(); rr(g, 146, 88, 10, 22, 3); g.fill();
  // exhausts
  for (const x of [92, 132]) {
    g.fillStyle = '#9aa3b5'; rr(g, x, 150, 16, 20, 5); g.fill();
    g.fillStyle = '#3a3f4d'; g.beginPath(); g.ellipse(x + 8, 166, 6, 4, 0, 0, Math.PI * 2); g.fill();
  }
  // seat + driver torso
  g.fillStyle = '#22222e'; rr(g, 88, 66, 64, 52, 14); g.fill();
  g.fillStyle = suit; rr(g, 94, 72, 52, 44, 16); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.85)'; rr(g, 114, 72, 12, 44, 5); g.fill();
  // arms to wheel
  g.strokeStyle = suit; g.lineWidth = 13; g.lineCap = 'round';
  g.beginPath(); g.moveTo(98, 88); g.quadraticCurveTo(80, 104, 88, 116); g.stroke();
  g.beginPath(); g.moveTo(142, 88); g.quadraticCurveTo(160, 104, 152, 116); g.stroke();
  g.fillStyle = '#f4f6fb';
  g.beginPath(); g.arc(89, 117, 8, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(151, 117, 8, 0, Math.PI * 2); g.fill();
  // helmet
  const hg = g.createRadialGradient(108, 34, 6, 120, 48, 38);
  hg.addColorStop(0, shade(helmet, 1.35)); hg.addColorStop(0.6, helmet); hg.addColorStop(1, shade(helmet, 0.6));
  g.fillStyle = hg; g.beginPath(); g.arc(120, 48, 31, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.beginPath(); g.ellipse(120, 30, 10, 20, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(30,30,50,0.85)'; rr(g, 96, 62, 48, 9, 4); g.fill(); // helmet strap
  return c;
}
function palmSprite() {
  const c = makeCanvas(220, 320), g = c.getContext('2d');
  g.strokeStyle = '#7a5230'; g.lineWidth = 17; g.lineCap = 'round';
  g.beginPath(); g.moveTo(104, 318); g.quadraticCurveTo(96, 210, 122, 118); g.stroke();
  g.strokeStyle = '#96683c'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(100, 318); g.quadraticCurveTo(94, 214, 118, 122); g.stroke();
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI * 0.95 + i * (Math.PI * 0.95 / 7);
    const ex = 124 + Math.cos(a) * 96, ey = 112 + Math.sin(a) * 58 + 34;
    g.strokeStyle = i % 2 ? '#1e9e6a' : '#27b57c'; g.lineWidth = 11;
    g.beginPath(); g.moveTo(124, 112);
    g.quadraticCurveTo(124 + Math.cos(a) * 58, 112 + Math.sin(a) * 62 - 26, ex, ey); g.stroke();
  }
  g.fillStyle = '#8a5a2b';
  for (const [x, y] of [[112, 120], [134, 122], [123, 132]]) { g.beginPath(); g.arc(x, y, 10, 0, Math.PI * 2); g.fill(); }
  return c;
}
function pineSprite() {
  const c = makeCanvas(180, 320), g = c.getContext('2d');
  g.fillStyle = '#6b4423'; rr(g, 82, 258, 16, 60, 5); g.fill();
  const layers = [[90, 18, 46], [90, 78, 66], [90, 142, 86], [90, 206, 104]];
  for (const [x, y, w] of layers) {
    const grad = g.createLinearGradient(x - w, y, x + w, y);
    grad.addColorStop(0, '#14532d'); grad.addColorStop(0.5, '#1f7a44'); grad.addColorStop(1, '#14532d');
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y + 86); g.quadraticCurveTo(x, y + 66, x - w, y + 86); g.closePath(); g.fill();
  }
  return c;
}
function lanternSprite() {
  const c = makeCanvas(90, 260), g = c.getContext('2d');
  g.fillStyle = '#3d3358'; rr(g, 40, 60, 10, 198, 4); g.fill();
  g.fillStyle = '#574a7d'; rr(g, 28, 250, 34, 10, 4); g.fill();
  const glow = g.createRadialGradient(45, 38, 4, 45, 38, 44);
  glow.addColorStop(0, 'rgba(255,214,120,0.95)'); glow.addColorStop(0.4, 'rgba(255,170,60,0.45)'); glow.addColorStop(1, 'rgba(255,170,60,0)');
  g.fillStyle = glow; g.beginPath(); g.arc(45, 38, 44, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#ffd678'; rr(g, 31, 20, 28, 36, 9); g.fill();
  g.fillStyle = '#fff3cf'; rr(g, 37, 25, 16, 26, 6); g.fill();
  g.fillStyle = '#2c2447'; rr(g, 27, 13, 36, 9, 4); g.fill(); rr(g, 27, 54, 36, 8, 4); g.fill();
  return c;
}
function rockSprite() {
  const c = makeCanvas(200, 130), g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 10, 0, 130);
  grad.addColorStop(0, '#a8a3b8'); grad.addColorStop(1, '#5d5872');
  g.fillStyle = grad;
  g.beginPath(); g.moveTo(8, 126); g.lineTo(38, 58); g.lineTo(86, 22); g.lineTo(142, 34); g.lineTo(186, 84); g.lineTo(194, 126); g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.28)';
  g.beginPath(); g.moveTo(86, 22); g.lineTo(142, 34); g.lineTo(118, 74); g.lineTo(70, 66); g.closePath(); g.fill();
  g.fillStyle = '#2f9e63';
  for (const [x, y] of [[52, 52], [120, 30], [160, 66]]) { g.beginPath(); g.ellipse(x, y, 18, 8, -0.3, 0, Math.PI * 2); g.fill(); }
  return c;
}
const BOARD_TEXT = [['COVE', 'COLA'], ['SUNSET', 'GP'], ['TURBO', 'BERRY'], ['PIER 9', 'DINER']];
const BOARD_COL = ['#e63946', '#f4841f', '#7b2ff7', '#118ab2'];
function billboardSprite(hue) {
  const c = makeCanvas(340, 240), g = c.getContext('2d');
  g.fillStyle = '#4a4364'; rr(g, 70, 168, 16, 70, 4); g.fill(); rr(g, 254, 168, 16, 70, 4); g.fill();
  g.fillStyle = '#fff8ec'; rr(g, 6, 6, 328, 168, 14); g.fill();
  g.fillStyle = BOARD_COL[hue]; rr(g, 16, 16, 308, 148, 10); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.arc(282, 44, 52, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.font = '900 62px system-ui, sans-serif';
  g.fillText(BOARD_TEXT[hue][0], 170, 86);
  g.font = '900 54px system-ui, sans-serif'; g.fillText(BOARD_TEXT[hue][1], 170, 146);
  return c;
}
function houseSprite(hue) {
  const c = makeCanvas(300, 250), g = c.getContext('2d');
  const walls = ['#ffe8d6', '#d8f3dc', '#caf0f8', '#ffe5ec'][hue];
  const roofs = ['#c44536', '#386641', '#22577a', '#9d4edd'][hue];
  g.fillStyle = walls; rr(g, 45, 110, 210, 132, 6); g.fill();
  g.fillStyle = roofs;
  g.beginPath(); g.moveTo(28, 116); g.lineTo(150, 34); g.lineTo(272, 116); g.closePath(); g.fill();
  g.fillStyle = 'rgba(0,0,0,0.16)';
  g.beginPath(); g.moveTo(150, 34); g.lineTo(272, 116); g.lineTo(150, 116); g.closePath(); g.fill();
  g.fillStyle = '#5a3d2b'; rr(g, 128, 172, 44, 70, 6); g.fill();
  g.fillStyle = '#ffd678';
  rr(g, 66, 138, 38, 38, 5); g.fill(); rr(g, 196, 138, 38, 38, 5); g.fill();
  g.strokeStyle = '#8a6d4f'; g.lineWidth = 4;
  g.strokeRect(66, 138, 38, 38); g.strokeRect(196, 138, 38, 38);
  g.beginPath(); g.moveTo(85, 138); g.lineTo(85, 176); g.moveTo(215, 138); g.lineTo(215, 176); g.stroke();
  return c;
}
function standSprite() {
  const c = makeCanvas(420, 240), g = c.getContext('2d');
  g.fillStyle = '#3a3260'; rr(g, 10, 60, 400, 180, 8); g.fill();
  const cols = ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#f8f9fa', '#ff9f1c'];
  for (let row = 0; row < 6; row++) {
    for (let i = 0; i < 34; i++) {
      g.fillStyle = cols[(i * 7 + row * 3) % cols.length];
      const x = 24 + i * 11.4, y = 84 + row * 24 + (i % 2) * 3;
      g.beginPath(); g.arc(x, y, 4.6, 0, Math.PI * 2); g.fill();
      g.fillRect(x - 4, y + 4, 8, 9);
    }
  }
  g.fillStyle = '#e63946'; rr(g, 0, 34, 420, 30, 8); g.fill();
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.font = '900 24px system-ui, sans-serif';
  g.fillText('★ SUNSET COVE ★', 210, 57);
  return c;
}
function gantrySprite() {
  const c = makeCanvas(1100, 330), g = c.getContext('2d');
  for (const x of [26, 1034]) {
    g.fillStyle = '#2e2a4a'; rr(g, x, 90, 40, 240, 8); g.fill();
    g.fillStyle = '#ffd166'; rr(g, x, 150, 40, 16, 4); g.fill(); rr(g, x, 220, 40, 16, 4); g.fill();
  }
  g.fillStyle = '#241f45'; rr(g, 6, 18, 1088, 96, 20); g.fill();
  g.strokeStyle = '#ffd166'; g.lineWidth = 6; rr(g, 14, 26, 1072, 80, 16); g.stroke();
  // chequer strip
  for (let i = 0; i < 36; i++) for (let j = 0; j < 2; j++) {
    g.fillStyle = (i + j) % 2 ? '#16132b' : '#ffffff';
    g.fillRect(30 + i * 29, 118 + j * 15, 29, 15);
  }
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.font = '900 58px system-ui, sans-serif';
  g.fillText('SUNSET COVE GRAND PRIX', 550, 84);
  return c;
}
function crateSprite(t) {
  const c = makeCanvas(120, 120), g = c.getContext('2d');
  const glow = g.createRadialGradient(60, 60, 8, 60, 60, 58);
  glow.addColorStop(0, 'rgba(120,240,255,0.75)'); glow.addColorStop(1, 'rgba(120,240,255,0)');
  g.fillStyle = glow; g.beginPath(); g.arc(60, 60, 58, 0, Math.PI * 2); g.fill();
  g.save(); g.translate(60, 60); g.rotate(Math.sin(t * 2) * 0.16);
  const grad = g.createLinearGradient(-34, -34, 34, 34);
  grad.addColorStop(0, '#a5f3fc'); grad.addColorStop(0.5, '#22d3ee'); grad.addColorStop(1, '#0369a1');
  g.fillStyle = grad; rr(g, -34, -34, 68, 68, 14); g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 5; rr(g, -34, -34, 68, 68, 14); g.stroke();
  g.fillStyle = '#ffffff'; g.font = '900 46px system-ui, sans-serif'; g.textAlign = 'center';
  g.fillText('?', 0, 17);
  g.restore();
  return c;
}
const SPRITES = {
  palm: palmSprite(), pine: pineSprite(), lantern: lanternSprite(), rock: rockSprite(),
  stand: standSprite(), gantry: gantrySprite(),
  billboard: [0, 1, 2, 3].map(billboardSprite),
  house: [0, 1, 2, 3].map(houseSprite),
};
const SPRITE_SCALE = { palm: 0.62, pine: 0.55, lantern: 0.20, rock: 0.55, stand: 1.7, gantry: 2.7, billboard: 1.0, house: 1.05 }; // width as a fraction of road half-width

// ---------- racers ----------
const RACERS = [
  { name: 'YOU', body: '#e63946', suit: '#f1fa8c', helmet: '#ffd166' },
  { name: 'MIO', body: '#118ab2', suit: '#caf0f8', helmet: '#4cc9f0' },
  { name: 'REX', body: '#06d6a0', suit: '#073b4c', helmet: '#06d6a0' },
  { name: 'PIP', body: '#ff9f1c', suit: '#5a189a', helmet: '#ffcf56' },
  { name: 'ZED', body: '#7b2ff7', suit: '#e0aaff', helmet: '#c77dff' },
  { name: 'UMA', body: '#ef476f', suit: '#fff0f3', helmet: '#ff8fab' },
  { name: 'KAI', body: '#2a9d8f', suit: '#e9f5db', helmet: '#a7c957' },
  { name: 'NOA', body: '#4361ee', suit: '#ffd60a', helmet: '#90e0ef' },
];
for (const r of RACERS) r.sprite = kartSprite(r.body, r.suit, r.helmet);

const ITEMS = [
  { id: 'comet', label: 'Comet Boost', icon: '★', color: '#ff9f1c' },
  { id: 'bubble', label: 'Bubble Guard', icon: '◎', color: '#4cc9f0' },
  { id: 'honey', label: 'Honey Slick', icon: '⬣', color: '#ffd166' },
];

const game = {
  state: 'title', // title | countdown | race | finish
  time: 0, raceTime: 0, countdown: 0, finishTime: 0,
  position: 0, playerX: 0, speed: 0, steer: 0, drift: 0,
  lap: 1, lapStart: 0, bestLap: 0, lastLap: 0, rank: 8,
  item: null, boost: 0, shield: 0, spin: 0, message: '', messageT: 0,
  skyOffset: 0, hillOffset: 0, shake: 0, confetti: [], sparks: [],
  results: [], muted: false, paused: false, mouseSteer: false,
};
let rivals = [];

function resetRace() {
  buildTrack();
  game.position = 0; game.playerX = 0.32; game.speed = 0; game.steer = 0; game.drift = 0;
  game.lap = 1; game.raceTime = 0; game.lapStart = 0; game.bestLap = 0; game.lastLap = 0;
  game.item = null; game.boost = 0; game.shield = 0; game.spin = 0;
  game.message = ''; game.results = []; game.confetti = []; game.sparks = [];
  // grid: player starts 8th, rivals staggered ahead
  rivals = RACERS.slice(1).map((r, i) => ({
    ...r, z: (7 - i) * SEG * 2.2 + SEG * 3, offset: (i % 2 ? -0.42 : 0.42),
    speed: 0, skill: 0.86 + i * 0.016, wobble: rnd() * 10, lap: 1, finished: 0, total: 0,
  }));
  for (const rv of rivals) rv.total = rv.z;
  game.rank = 8;
}
const playerTotal = () => (game.lap - 1) * trackLength + game.position + CAM_DEPTH * CAM_H;

// ---------- audio (synthesized, starts on first input) ----------
let AC = null, engineOsc = null, engineGain = null;
function audioInit() {
  if (AC || game.muted) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = AC.createOscillator(); engineOsc.type = 'sawtooth';
    const filter = AC.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 700;
    engineGain = AC.createGain(); engineGain.gain.value = 0;
    engineOsc.connect(filter).connect(engineGain).connect(AC.destination);
    engineOsc.start();
  } catch { AC = null; }
}
function beep(freq, dur = 0.12, type = 'square', vol = 0.08, slide = 0) {
  if (!AC || game.muted) return;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, AC.currentTime);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), AC.currentTime + dur);
  g.gain.setValueAtTime(vol, AC.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
  o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
}
const jingle = (notes, step = 0.11) => notes.forEach((n, i) => setTimeout(() => beep(n, 0.16, 'triangle', 0.1), i * step * 1000));

// ---------- input ----------
const keys = {};
let mouseX = 0.5, mouseDown = false;
window.addEventListener('keydown', (e) => {
  keys[e.code] = true; audioInit();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Enter' || e.code === 'Space') confirm();
  if (e.code === 'KeyR' && (game.state === 'race' || game.state === 'finish')) startCountdown();
  if (e.code === 'KeyP' && game.state === 'race') game.paused = !game.paused;
  if (e.code === 'KeyM') { game.muted = !game.muted; if (engineGain) engineGain.gain.value = 0; }
  if (e.code === 'Space' && game.state === 'race') useItem();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });
canvas.addEventListener('pointermove', (e) => { mouseX = e.clientX / W; });
canvas.addEventListener('pointerdown', (e) => { mouseDown = true; mouseX = e.clientX / W; audioInit(); confirm(); });
window.addEventListener('pointerup', () => { mouseDown = false; });
canvas.addEventListener('dblclick', () => { if (game.state === 'race') useItem(); });

function confirm() {
  if (game.state === 'title' || game.state === 'finish') startCountdown();
}
function startCountdown() {
  resetRace();
  game.state = 'countdown'; game.countdown = 3.6; game.paused = false;
  statusEl.textContent = 'Race starting. Get ready.';
}
function say(msg, t = 2.2) { game.message = msg; game.messageT = t; }

function useItem() {
  if (!game.item || game.state !== 'race') return;
  const item = game.item; game.item = null;
  if (item.id === 'comet') { game.boost = 2.4; say('★ COMET BOOST!'); beep(320, 0.5, 'sawtooth', 0.09, 700); }
  if (item.id === 'bubble') { game.shield = 8; say('◎ BUBBLE GUARD UP!'); beep(660, 0.3, 'sine', 0.1, 330); }
  if (item.id === 'honey') {
    const seg = findSegment(game.position + CAM_DEPTH * CAM_H - SEG * 2);
    seg.slicks.push({ offset: game.playerX });
    say('⬣ HONEY SLICK DROPPED!'); beep(240, 0.25, 'triangle', 0.1, -120);
  }
}

// ---------- update ----------
function update(dt) {
  game.time += dt;
  if (game.messageT > 0) game.messageT -= dt;
  const playerSeg = findSegment(game.position + CAM_DEPTH * CAM_H);
  const speedPct = game.speed / MAX_SPEED;
  const dx = dt * 2.1 * speedPct;

  if (game.state === 'countdown') {
    const before = Math.ceil(game.countdown);
    game.countdown -= dt;
    const after = Math.ceil(game.countdown);
    if (after !== before && after > 0) beep(440, 0.15, 'square', 0.09);
    if (game.countdown <= 0) {
      game.state = 'race'; say('GO! 🏁', 1.4); beep(880, 0.4, 'square', 0.11);
      statusEl.textContent = 'Go! Lap 1 of 3.';
    }
  }

  if (game.state === 'race' && !game.paused) {
    game.raceTime += dt;
    const left = keys.ArrowLeft || keys.KeyA;
    const right = keys.ArrowRight || keys.KeyD;
    const up = keys.ArrowUp || keys.KeyW || mouseDown;
    const down = keys.ArrowDown || keys.KeyS;
    const drifting = (keys.ShiftLeft || keys.ShiftRight) && (left || right) && speedPct > 0.35;

    game.steer = lerp(game.steer, (left ? -1 : 0) + (right ? 1 : 0), Math.min(1, dt * 10));
    if (mouseDown && !left && !right) game.steer = clamp((mouseX - 0.5) * 2.4, -1, 1);
    game.drift = lerp(game.drift, drifting ? game.steer : 0, Math.min(1, dt * 6));
    if (drifting && Math.random() < 0.7) {
      game.sparks.push({ x: W / 2 + (Math.random() - 0.5) * 150, y: H * 0.93, vx: -game.steer * 260 + (Math.random() - 0.5) * 120, vy: -60 - Math.random() * 90, life: 0.45 });
    }

    const startPosition = game.position;
    game.position = increase(game.position, dt * game.speed, trackLength);
    game.playerX += dx * game.steer * (drifting ? 1.45 : 1);
    game.playerX -= dx * speedPct * playerSeg.curve * CENTRIFUGAL * (drifting ? 0.55 : 1);
    game.playerX = clamp(game.playerX, -2.4, 2.4);
    game.skyOffset = increase(game.skyOffset, 0.0011 * playerSeg.curve * speedPct, 1);
    game.hillOffset = increase(game.hillOffset, 0.0022 * playerSeg.curve * speedPct, 1);

    const offroad = Math.abs(game.playerX) > 1;
    const limit = game.boost > 0 ? MAX_SPEED * 1.32 : offroad ? MAX_SPEED * 0.36 : MAX_SPEED;
    if (game.boost > 0) game.boost -= dt;
    if (game.shield > 0) game.shield -= dt;
    if (game.spin > 0) { game.spin -= dt; game.speed = Math.max(0, game.speed - MAX_SPEED * dt * 1.6); }
    else if (up) game.speed += (game.boost > 0 ? MAX_SPEED * 0.85 : MAX_SPEED * 0.42) * dt;
    else game.speed -= MAX_SPEED * 0.22 * dt;
    if (down) game.speed -= MAX_SPEED * 0.85 * dt;
    if (offroad && game.speed > limit) game.speed -= MAX_SPEED * 0.75 * dt;
    game.speed = clamp(game.speed, 0, Math.max(limit, game.speed - MAX_SPEED * dt * 0.5));

    // collisions with rivals in the player's segment
    for (const rv of rivals) {
      if (findSegment(rv.z) === playerSeg && game.speed > rv.speed &&
          overlap(game.playerX, 0.52, rv.offset, 0.52, 0.85)) {
        if (game.shield > 0) { rv.speed *= 0.45; say(`◎ BUMPED ${rv.name}!`); }
        else { game.speed = rv.speed * 0.92; game.shake = 0.35; beep(120, 0.18, 'square', 0.1, -50); }
        game.playerX += (game.playerX < rv.offset ? -1 : 1) * 0.12;
      }
    }
    // item crates
    for (const it of playerSeg.items) {
      if (!it.taken && overlap(game.playerX, 0.5, it.offset, 0.42, 1)) {
        it.taken = true; it.respawn = 9;
        if (!game.item) {
          game.item = ITEMS[Math.floor(Math.random() * ITEMS.length)];
          say(`${game.item.icon} ${game.item.label.toUpperCase()} — SPACE TO USE`);
          jingle([784, 988, 1175]);
        }
      }
    }
    // boost pads
    for (const pad of playerSeg.pads) {
      if (overlap(game.playerX, 0.5, pad.offset, 0.55, 1) && game.boost < 0.7) {
        game.boost = 0.9; beep(520, 0.3, 'sawtooth', 0.07, 520);
      }
    }
    // own honey does not hurt; rival slicks are visual only for the player here
    // lap crossing
    if (game.position < startPosition) {
      const lapTime = game.raceTime - game.lapStart;
      game.lastLap = lapTime;
      if (!game.bestLap || lapTime < game.bestLap) game.bestLap = lapTime;
      game.lapStart = game.raceTime;
      if (game.lap >= TOTAL_LAPS) finishRace();
      else {
        game.lap++;
        say(game.lap === TOTAL_LAPS ? '🏁 FINAL LAP!' : `LAP ${game.lap} / ${TOTAL_LAPS}`);
        jingle([659, 880]);
        statusEl.textContent = `Lap ${game.lap} of ${TOTAL_LAPS}, position ${game.rank}.`;
      }
    }
    updateRivals(dt);
    game.rank = 1 + rivals.filter(rv => rv.total > playerTotal()).length;
  }

  if (game.state === 'finish') {
    game.finishTime += dt;
    if (game.confetti.length < 160 && Math.random() < 0.5) {
      game.confetti.push({ x: Math.random() * W, y: -12, vx: (Math.random() - 0.5) * 60, vy: 90 + Math.random() * 130, rot: Math.random() * 6, col: ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#f8f9fa'][Math.floor(Math.random() * 5)] });
    }
    for (const p of game.confetti) { p.x += p.vx * dt; p.y += p.vy * dt; p.rot += dt * 5; }
    game.confetti = game.confetti.filter(p => p.y < H + 20);
    // victory lap cruise
    game.position = increase(game.position, dt * MAX_SPEED * 0.32, trackLength);
    game.speed = lerp(game.speed, MAX_SPEED * 0.32, dt);
    updateRivals(dt, true);
  }
  for (const s of game.sparks) { s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt; }
  game.sparks = game.sparks.filter(s => s.life > 0);
  if (game.shake > 0) game.shake -= dt;

  // item respawn timers
  for (const seg of segments) for (const it of seg.items) {
    if (it.taken) { it.respawn -= dt; if (it.respawn <= 0) it.taken = false; }
  }
  if (engineOsc && !game.muted) {
    engineOsc.frequency.value = 55 + speedPct * 165 + (game.boost > 0 ? 40 : 0);
    engineGain.gain.value = (game.state === 'race' || game.state === 'countdown') ? 0.028 + speedPct * 0.03 : 0;
  }
}

function updateRivals(dt, cruise = false) {
  for (const rv of rivals) {
    const seg = findSegment(rv.z);
    const rubber = clamp(1 + (playerTotal() - rv.total) / (trackLength * 0.55), 0.9, 1.1);
    const target = cruise ? MAX_SPEED * 0.3
      : MAX_SPEED * rv.skill * rubber * (1 - Math.min(0.34, Math.abs(seg.curve) * 0.045));
    rv.speed = lerp(rv.speed, target, Math.min(1, dt * 0.7));
    // honey slicks slow rivals
    for (const sl of seg.slicks) {
      if (overlap(rv.offset, 0.5, sl.offset, 0.5, 1) && rv.speed > MAX_SPEED * 0.3) {
        rv.speed = MAX_SPEED * 0.3; say(`⬣ ${rv.name} HIT YOUR HONEY!`);
      }
    }
    rv.z = increase(rv.z, dt * rv.speed, trackLength);
    rv.total += dt * rv.speed;
    rv.wobble += dt;
    const want = Math.sin(rv.wobble * 0.55) * 0.55 - seg.curve * 0.07;
    rv.offset = lerp(rv.offset, clamp(want, -0.78, 0.78), Math.min(1, dt * 1.4));
    if (!rv.finished && rv.total >= TOTAL_LAPS * trackLength) rv.finished = game.raceTime;
  }
}

function finishRace() {
  game.state = 'finish'; game.finishTime = 0;
  const rows = [{ name: 'YOU', total: playerTotal(), time: game.raceTime, body: RACERS[0].body },
    ...rivals.map(rv => ({ name: rv.name, total: rv.total, time: rv.finished || game.raceTime + (TOTAL_LAPS * trackLength - rv.total) / MAX_SPEED, body: rv.body }))];
  rows.sort((a, b) => b.total - a.total);
  game.results = rows;
  game.rank = rows.findIndex(r => r.name === 'YOU') + 1;
  statusEl.textContent = `Finished in position ${game.rank}.`;
  jingle(game.rank === 1 ? [523, 659, 784, 1047, 784, 1047] : [523, 659, 784], 0.14);
}

// ---------- render ----------
function project(p, cameraX, cameraY, cameraZ) {
  p.camera.x = (p.world.x || 0) - cameraX;
  p.camera.y = p.world.y - cameraY;
  p.camera.z = p.world.z - cameraZ;
  p.screen.scale = CAM_DEPTH / Math.max(1, p.camera.z);
  p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
  p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}
function polygon(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}
const COLORS = {
  light: { road: '#4b4a63', grass: '#2fae6d', rumble: '#f8f9fa', lane: '#ffe9a8', sand: '#f4d58d' },
  dark: { road: '#43425a', grass: '#2a9d63', rumble: '#e63946', lane: null, sand: '#ecc987' },
};

function drawSky() {
  const horizon = H * 0.52;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#2b1a5e'); sky.addColorStop(0.38, '#7b2d8b');
  sky.addColorStop(0.68, '#e85d75'); sky.addColorStop(0.9, '#ffb35c'); sky.addColorStop(1, '#ffd98a');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, horizon + 2);
  // sun with halo
  const sunX = W * (0.72 - game.skyOffset * 0.35), sunY = horizon - H * 0.16, sunR = H * 0.085;
  const halo = ctx.createRadialGradient(sunX, sunY, sunR * 0.4, sunX, sunY, sunR * 4.2);
  halo.addColorStop(0, 'rgba(255,220,150,0.85)'); halo.addColorStop(1, 'rgba(255,160,90,0)');
  ctx.fillStyle = halo; ctx.fillRect(sunX - sunR * 4.2, sunY - sunR * 4.2, sunR * 8.4, sunR * 8.4);
  const sunGrad = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
  sunGrad.addColorStop(0, '#fff3c4'); sunGrad.addColorStop(1, '#ff9e4f');
  ctx.fillStyle = sunGrad; ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2); ctx.fill();
  // clouds
  ctx.fillStyle = 'rgba(255,205,190,0.55)';
  for (let i = 0; i < 7; i++) {
    const cx = ((i * 0.19 + 0.06 - game.skyOffset * 0.6) % 1.15) * W;
    const cy = H * (0.07 + (i % 3) * 0.075), s = H * (0.028 + (i % 4) * 0.008);
    ctx.beginPath();
    ctx.ellipse(cx, cy, s * 3.1, s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - s * 1.7, cy + s * 0.3, s * 1.9, s * 0.75, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + s * 1.8, cy + s * 0.35, s * 2.1, s * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // birds
  ctx.strokeStyle = 'rgba(43,26,94,0.8)'; ctx.lineWidth = Math.max(2, H * 0.003); ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const bx = W * (0.14 + i * 0.055) + Math.sin(game.time * 0.7 + i) * 14;
    const by = H * (0.15 + (i % 3) * 0.035) + Math.cos(game.time * 2 + i * 2) * 4;
    const flap = Math.sin(game.time * 9 + i * 1.7) * H * 0.008, s = H * 0.016;
    ctx.beginPath();
    ctx.moveTo(bx - s, by + flap); ctx.quadraticCurveTo(bx, by - s * 0.5, bx + s, by + flap);
    ctx.stroke();
  }
  // distant mountains (two parallax ridges)
  ridge(horizon, H * 0.24, '#5b3a7d', game.hillOffset * 0.5, 11);
  ridge(horizon, H * 0.155, '#3d2a63', game.hillOffset, 7);
  // sea strip on the horizon
  const sea = ctx.createLinearGradient(0, horizon - H * 0.035, 0, horizon + H * 0.05);
  sea.addColorStop(0, '#ffb35c'); sea.addColorStop(0.35, '#c95d8f'); sea.addColorStop(1, '#35507d');
  ctx.fillStyle = sea; ctx.fillRect(0, horizon - H * 0.012, W, H * 0.06);
  ctx.fillStyle = 'rgba(255,240,200,0.55)';
  for (let i = 0; i < 26; i++) {
    const x = ((i * 0.041 + game.time * 0.004) % 1) * W;
    ctx.fillRect(x, horizon + (i % 4) * H * 0.009, W * 0.02, 2);
  }
}
function ridge(baseY, height, color, offset, peaks) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(0, baseY);
  for (let i = 0; i <= peaks * 2; i++) {
    const x = (i / (peaks * 2)) * W;
    const ph = height * (0.45 + 0.55 * Math.abs(Math.sin(i * 2.7 + offset * 40)));
    ctx.lineTo(x, baseY - (i % 2 ? ph : ph * 0.35));
  }
  ctx.lineTo(W, baseY); ctx.closePath(); ctx.fill();
}

function renderSegment(seg) {
  const c = seg.color ? COLORS.dark : COLORS.light;
  const x1 = seg.p1.screen.x, y1 = seg.p1.screen.y, w1 = seg.p1.screen.w;
  const x2 = seg.p2.screen.x, y2 = seg.p2.screen.y, w2 = seg.p2.screen.w;
  // ground: grass with sandy shoulders near the road
  ctx.fillStyle = c.grass; ctx.fillRect(0, y2, W, y1 - y2);
  polygon(x1 - w1 * 1.55, y1, x1 - w1 * 1.12, y1, x2 - w2 * 1.12, y2, x2 - w2 * 1.55, y2, c.sand);
  polygon(x1 + w1 * 1.12, y1, x1 + w1 * 1.55, y1, x2 + w2 * 1.55, y2, x2 + w2 * 1.12, y2, c.sand);
  const r1 = w1 / 7, r2 = w2 / 7;
  polygon(x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2, c.rumble);
  polygon(x1 + w1 + r1, y1, x1 + w1, y1, x2 + w2, y2, x2 + w2 + r2, y2, c.rumble);
  polygon(x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, c.road);
  if (c.lane) {
    const lw1 = w1 * 0.035, lw2 = w2 * 0.035;
    for (const lx of [-1 / 3, 1 / 3]) {
      polygon(x1 + w1 * lx - lw1, y1, x1 + w1 * lx + lw1, y1, x2 + w2 * lx + lw2, y2, x2 + w2 * lx - lw2, y2, c.lane);
    }
  }
  // start/finish chequers
  if (seg.index < 3) {
    const cols = 10;
    for (let i = 0; i < cols; i++) {
      ctx.fillStyle = (i + seg.index) % 2 ? '#14121f' : '#ffffff';
      const fx1 = x1 - w1 + (2 * w1 * i) / cols, fx2 = x1 - w1 + (2 * w1 * (i + 1)) / cols;
      const gx1 = x2 - w2 + (2 * w2 * i) / cols, gx2 = x2 - w2 + (2 * w2 * (i + 1)) / cols;
      polygon(fx1, y1, fx2, y1, gx2, y2, gx1, y2, ctx.fillStyle);
    }
  }
  // boost pads
  for (const pad of seg.pads) {
    const px1 = x1 + w1 * pad.offset, px2 = x2 + w2 * pad.offset;
    const pw1 = w1 * 0.34, pw2 = w2 * 0.34;
    polygon(px1 - pw1, y1, px1 + pw1, y1, px2 + pw2, y2, px2 - pw2, y2, '#22d3ee');
    polygon(px1 - pw1 * 0.55, y1, px1, y1 - (y1 - y2) * 0.1, px2, y2, px2 - pw2 * 0.55, y2, '#ecfeff');
    polygon(px1, y1 - (y1 - y2) * 0.1, px1 + pw1 * 0.55, y1, px2 + pw2 * 0.55, y2, px2, y2, '#ecfeff');
  }
  // honey slicks
  for (const sl of seg.slicks) {
    ctx.fillStyle = 'rgba(245,176,65,0.92)';
    ctx.beginPath();
    ctx.ellipse(x1 + w1 * sl.offset, (y1 + y2) / 2, w1 * 0.3, Math.max(2, (y1 - y2) * 0.55), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,240,190,0.8)';
    ctx.beginPath(); ctx.ellipse(x1 + w1 * sl.offset - w1 * 0.1, (y1 + y2) / 2 - 2, w1 * 0.11, Math.max(1, (y1 - y2) * 0.2), 0, 0, Math.PI * 2); ctx.fill();
  }
  if (seg.fog > 0.02) {
    ctx.fillStyle = `rgba(255,183,140,${(seg.fog * 0.85).toFixed(3)})`;
    ctx.fillRect(0, y2, W, y1 - y2);
  }
}

function drawSprite(img, seg, offset, widthFrac = 0.5, bob = 0) {
  const scale = seg.p1.screen.scale;
  const destX = seg.p1.screen.x + scale * offset * ROAD_W * W / 2;
  const destY = seg.p1.screen.y + bob * seg.p1.screen.w * 0.08;
  const destW = seg.p1.screen.w * widthFrac;
  const destH = destW * img.height / img.width;
  if (destW < 2 || destX + destW / 2 < 0 || destX - destW / 2 > W) return;
  const clipH = seg.clip ? Math.max(0, destY - seg.clip) : 0;
  if (clipH >= destH) return;
  ctx.drawImage(img, 0, 0, img.width, img.height * (1 - clipH / destH),
    destX - destW / 2, destY - destH, destW, destH - clipH);
}

function renderWorld() {
  drawSky();
  const baseSeg = findSegment(game.position);
  const basePct = (game.position % SEG) / SEG;
  const playerSeg = findSegment(game.position + CAM_DEPTH * CAM_H);
  const playerPct = ((game.position + CAM_DEPTH * CAM_H) % SEG) / SEG;
  const playerY = lerp(playerSeg.p1.world.y, playerSeg.p2.world.y, playerPct);
  let maxY = H;
  let x = 0, dx = -(baseSeg.curve * basePct);

  for (const seg of segments) seg.karts.length = 0;
  for (const rv of rivals) findSegment(rv.z).karts.push(rv);

  const shakeX = game.shake > 0 ? (Math.random() - 0.5) * 14 * game.shake : 0;
  ctx.save(); ctx.translate(shakeX, 0);

  for (let n = 0; n < DRAW_DIST; n++) {
    const seg = segments[(baseSeg.index + n) % segments.length];
    seg.looped = seg.index < baseSeg.index;
    seg.fog = Math.pow(n / DRAW_DIST, 2) * (FOG_DENSITY / 5);
    seg.clip = maxY;
    const camZ = game.position - (seg.looped ? trackLength : 0);
    project(seg.p1, game.playerX * ROAD_W - x, playerY + CAM_H, camZ);
    project(seg.p2, game.playerX * ROAD_W - x - dx, playerY + CAM_H, camZ);
    x += dx; dx += seg.curve;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
    renderSegment(seg);
    maxY = seg.p1.screen.y;
  }
  // sprites + karts, far to near
  for (let n = DRAW_DIST - 1; n > 0; n--) {
    const seg = segments[(baseSeg.index + n) % segments.length];
    for (const sp of seg.sprites) {
      const img = sp.kind === 'billboard' ? SPRITES.billboard[sp.hue]
        : sp.kind === 'house' ? SPRITES.house[sp.hue] : SPRITES[sp.kind];
      if (img) drawSprite(img, seg, sp.offset, SPRITE_SCALE[sp.kind] || 0.5);
    }
    for (const it of seg.items) {
      if (!it.taken) drawSprite(crateSprite(game.time + seg.index), seg, it.offset, 0.17, Math.sin(game.time * 3 + seg.index) * 0.6 - 1.6);
    }
    for (const rv of seg.karts) {
      const pct = (rv.z % SEG) / SEG;
      const scale = lerp(seg.p1.screen.scale, seg.p2.screen.scale, pct);
      const destX = lerp(seg.p1.screen.x, seg.p2.screen.x, pct) + scale * rv.offset * ROAD_W * W / 2;
      const destY = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
      const destW = lerp(seg.p1.screen.w, seg.p2.screen.w, pct) * 0.36;
      const destH = destW * rv.sprite.height / rv.sprite.width;
      if (destW > 3) {
        ctx.drawImage(rv.sprite, destX - destW / 2, destY - destH, destW, destH);
        if (destW > 46) { // name tag
          ctx.font = `800 ${clamp(destW * 0.13, 10, 17)}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillStyle = 'rgba(20,14,45,0.65)';
          const tw = ctx.measureText(rv.name).width + 14;
          rr(ctx, destX - tw / 2, destY - destH - 24, tw, 19, 9); ctx.fill();
          ctx.fillStyle = '#ffffff'; ctx.fillText(rv.name, destX, destY - destH - 10);
        }
      }
    }
  }
  ctx.restore();
  drawPlayerKart();
}

function drawPlayerKart() {
  if (game.state === 'title' || game.state === 'finish') return;
  const bounce = Math.sin(game.time * 26) * (game.speed / MAX_SPEED) * 3;
  const kartW = clamp(W * 0.27, 230, 420);
  const kartH = kartW * RACERS[0].sprite.height / RACERS[0].sprite.width;
  const cx = W / 2 + game.steer * W * 0.012;
  const cy = H - kartH * 0.40 + bounce;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(game.drift * 0.16 + game.steer * 0.035 + (game.spin > 0 ? Math.sin(game.time * 30) * 0.5 : 0));
  if (game.boost > 0) { // comet flames
    for (const fx of [-kartW * 0.14, kartW * 0.14]) {
      const fl = kartH * (0.35 + Math.random() * 0.3);
      const grad = ctx.createLinearGradient(0, kartH * 0.32, 0, kartH * 0.32 + fl);
      grad.addColorStop(0, 'rgba(255,240,180,0.95)');
      grad.addColorStop(0.45, 'rgba(255,140,40,0.85)');
      grad.addColorStop(1, 'rgba(255,60,40,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(fx - kartW * 0.045, kartH * 0.3);
      ctx.quadraticCurveTo(fx, kartH * 0.32 + fl, fx + kartW * 0.045, kartH * 0.3);
      ctx.closePath(); ctx.fill();
    }
  }
  ctx.drawImage(RACERS[0].sprite, -kartW / 2, -kartH / 2, kartW, kartH);
  if (game.shield > 0) {
    ctx.strokeStyle = 'rgba(120,225,255,0.85)'; ctx.lineWidth = 5;
    ctx.fillStyle = 'rgba(120,225,255,0.16)';
    ctx.beginPath(); ctx.ellipse(0, -kartH * 0.05, kartW * 0.58, kartH * 0.62, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.ellipse(-kartW * 0.3, -kartH * 0.38, kartW * 0.1, kartH * 0.07, -0.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // drift sparks + speed lines
  for (const s of game.sparks) {
    ctx.fillStyle = s.life > 0.25 ? '#7df9ff' : '#ffd166';
    ctx.beginPath(); ctx.arc(s.x, s.y, 3.4, 0, Math.PI * 2); ctx.fill();
  }
  if (game.boost > 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 3;
    for (let i = 0; i < 14; i++) {
      const y = ((i * 97 + game.time * 900) % H);
      const side = i % 2 ? 1 : -1;
      const x0 = W / 2 + side * (W * 0.3 + (i % 5) * W * 0.035);
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + side * 26, y + 64); ctx.stroke();
    }
  }
  // vignette
  const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.55, W / 2, H / 2, H * 1.05);
  vg.addColorStop(0, 'rgba(20,8,40,0)'); vg.addColorStop(1, 'rgba(20,8,40,0.34)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
}

// ---------- HUD & screens ----------
const fmtTime = (t) => {
  if (!t) return '--:--.-';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};
function panel(x, y, w, h, r = 16) {
  ctx.fillStyle = 'rgba(24,16,52,0.72)';
  rr(ctx, x, y, w, h, r); ctx.fill();
  ctx.strokeStyle = 'rgba(255,209,102,0.55)'; ctx.lineWidth = 2;
  rr(ctx, x, y, w, h, r); ctx.stroke();
}
function text(str, x, y, size, color = '#ffffff', align = 'left', weight = 800) {
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align; ctx.fillStyle = color;
  ctx.shadowColor = 'rgba(20,8,40,0.55)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
  ctx.fillText(str, x, y);
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
}
const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

function drawHUD() {
  if (game.state === 'title' || game.state === 'finish') return;
  const u = clamp(H / 720, 0.7, 1.3);
  // lap + position (top left)
  panel(18 * u, 16 * u, 238 * u, 104 * u);
  text(`LAP ${Math.min(game.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 36 * u, 58 * u, 34 * u, '#ffd166');
  text(ORDINAL[game.rank - 1], 36 * u, 102 * u, 40 * u, game.rank === 1 ? '#7df9ff' : '#ffffff');
  text('/ 8', 118 * u, 102 * u, 22 * u, 'rgba(255,255,255,0.75)');
  // times (top right)
  panel(W - 256 * u, 16 * u, 238 * u, 104 * u);
  text(`TIME  ${fmtTime(game.raceTime)}`, W - 36 * u, 54 * u, 25 * u, '#ffffff', 'right');
  text(`BEST  ${fmtTime(game.bestLap)}`, W - 36 * u, 88 * u, 21 * u, 'rgba(255,255,255,0.8)', 'right');
  text(`LAST  ${fmtTime(game.lastLap)}`, W - 36 * u, 114 * u, 21 * u, 'rgba(255,255,255,0.8)', 'right');
  // item slot (bottom left)
  panel(18 * u, H - 128 * u, 228 * u, 110 * u);
  text('ITEM  [SPACE]', 36 * u, H - 96 * u, 17 * u, 'rgba(255,255,255,0.75)');
  if (game.item) {
    text(game.item.icon, 52 * u, H - 40 * u, 44 * u, game.item.color);
    text(game.item.label, 98 * u, H - 46 * u, 20 * u, '#ffffff');
  } else {
    text('— grab a ? crate —', 36 * u, H - 48 * u, 19 * u, 'rgba(255,255,255,0.55)');
  }
  if (game.shield > 0) text(`◎ shield ${game.shield.toFixed(0)}s`, 36 * u, H - 140 * u, 18 * u, '#7df9ff');
  // speedometer (bottom right)
  const kmh = Math.round((game.speed / MAX_SPEED) * 148);
  panel(W - 232 * u, H - 128 * u, 214 * u, 110 * u);
  text(`${kmh}`, W - 96 * u, H - 52 * u, 58 * u, game.boost > 0 ? '#ffb35c' : '#ffffff', 'right', 900);
  text('km/h', W - 36 * u, H - 52 * u, 20 * u, 'rgba(255,255,255,0.75)', 'right');
  // speed bar
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  rr(ctx, W - 214 * u, H - 40 * u, 178 * u, 10 * u, 5 * u); ctx.fill();
  ctx.fillStyle = game.boost > 0 ? '#ff9f1c' : '#06d6a0';
  rr(ctx, W - 214 * u, H - 40 * u, 178 * u * clamp(game.speed / (MAX_SPEED * 1.32), 0, 1), 10 * u, 5 * u); ctx.fill();
  drawMinimap(u);
  // centre message
  if (game.messageT > 0 && game.message) {
    const a = clamp(game.messageT, 0, 1);
    ctx.globalAlpha = a;
    text(game.message, W / 2, H * 0.24, clamp(H * 0.052, 28, 52), '#ffd166', 'center', 900);
    ctx.globalAlpha = 1;
  }
  if (game.paused) {
    ctx.fillStyle = 'rgba(16,10,38,0.55)'; ctx.fillRect(0, 0, W, H);
    text('PAUSED', W / 2, H * 0.48, 64 * u, '#ffffff', 'center', 900);
    text('P to resume · R to restart', W / 2, H * 0.55, 24 * u, '#ffd166', 'center');
  }
}
function drawMinimap(u) {
  const mw = 150 * u, mh = 150 * u, mx = W - mw - 26 * u, my = 136 * u;
  panel(mx - 8 * u, my - 8 * u, mw + 16 * u, mh + 16 * u, 14 * u);
  // stylised loop path
  const pts = [];
  for (let i = 0; i <= 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const rad = 0.36 + 0.13 * Math.sin(a * 3 + 1.2);
    pts.push([mx + mw / 2 + Math.cos(a) * mw * rad, my + mh / 2 + Math.sin(a) * mh * rad * 0.92]);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 7 * u; ctx.lineJoin = 'round';
  ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.stroke();
  ctx.strokeStyle = '#4b4a63'; ctx.lineWidth = 4.4 * u;
  ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.stroke();
  const dot = (frac, color, r) => {
    const idx = ((frac % 1) + 1) % 1 * 60;
    const [x, y] = pts[Math.floor(idx) % 60];
    ctx.fillStyle = color; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  };
  for (const rv of rivals) dot(rv.z / trackLength, rv.body, 5 * u);
  dot(game.position / trackLength, '#ffd166', 7.5 * u);
}

function drawTitle() {
  const u = clamp(H / 720, 0.7, 1.3);
  ctx.fillStyle = 'rgba(20,10,45,0.34)'; ctx.fillRect(0, 0, W, H);
  text('SUNSET COVE', W / 2, H * 0.20, clamp(H * 0.105, 44, 96), '#ffd166', 'center', 900);
  text('GRAND PRIX', W / 2, H * 0.20 + clamp(H * 0.095, 40, 86), clamp(H * 0.105, 44, 96), '#ffffff', 'center', 900);
  text('🏁  8 karts · 3 laps · items, drifts & boost pads  🏁', W / 2, H * 0.415, 25 * u, '#ffe9a8', 'center');
  // lineup of all karts
  const kw = clamp(W * 0.115, 110, 180), kh = kw * 200 / 240;
  RACERS.forEach((r, i) => {
    const x = W / 2 + (i - 3.5) * kw * 0.98;
    const y = H * 0.60 + Math.abs(i - 3.5) * H * 0.012 + Math.sin(game.time * 3 + i) * 3;
    ctx.drawImage(r.sprite, x - kw / 2, y - kh / 2, kw, kh);
    text(r.name, x, y + kh / 2 + 24 * u, 17 * u, i === 0 ? '#ffd166' : '#ffffff', 'center');
  });
  const pulse = 0.72 + Math.sin(game.time * 4.5) * 0.28;
  ctx.globalAlpha = pulse;
  text('▶  CLICK OR PRESS ENTER TO RACE', W / 2, H * 0.80, 32 * u, '#7df9ff', 'center', 900);
  ctx.globalAlpha = 1;
  text('W/up drive - A D steer - S/down brake - SHIFT drift - SPACE item - mouse hold = drive + steer',
    W / 2, H * 0.87, 20 * u, 'rgba(255,255,255,0.9)', 'center');
  text('P pause · R restart · M mute', W / 2, H * 0.915, 18 * u, 'rgba(255,255,255,0.65)', 'center');
}

function drawCountdown() {
  const n = Math.ceil(game.countdown);
  // start lights
  const u = clamp(H / 720, 0.7, 1.3);
  panel(W / 2 - 130 * u, H * 0.10, 260 * u, 74 * u, 20 * u);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = n <= 3 - i ? '#e63946' : 'rgba(255,255,255,0.22)';
    ctx.beginPath(); ctx.arc(W / 2 + (i - 1) * 72 * u, H * 0.10 + 37 * u, 24 * u, 0, Math.PI * 2); ctx.fill();
  }
  if (n >= 1 && n <= 3) {
    const frac = game.countdown - Math.floor(game.countdown);
    const scale = 1 + frac * 0.35;
    ctx.save(); ctx.translate(W / 2, H * 0.42); ctx.scale(scale, scale);
    text(String(n), 0, 0, 150 * u, '#ffd166', 'center', 900);
    ctx.restore();
  }
  text('Hold UP / W to rev... release on GO for a clean start!', W / 2, H * 0.56, 23 * u, '#ffffff', 'center');
}

function drawFinish() {
  const u = clamp(H / 720, 0.7, 1.3);
  ctx.fillStyle = 'rgba(18,10,42,0.52)'; ctx.fillRect(0, 0, W, H);
  for (const p of game.confetti) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
    ctx.fillStyle = p.col; ctx.fillRect(-5, -3, 10, 6); ctx.restore();
  }
  text(game.rank === 1 ? '🏆 YOU WIN!' : `FINISHED ${ORDINAL[game.rank - 1].toUpperCase()}`,
    W / 2, H * 0.16, clamp(H * 0.085, 40, 78), game.rank === 1 ? '#ffd166' : '#ffffff', 'center', 900);
  text(`Your time ${fmtTime(game.raceTime)} · Best lap ${fmtTime(game.bestLap)}`,
    W / 2, H * 0.225, 25 * u, '#ffe9a8', 'center');
  // podium
  const order = [1, 0, 2]; // 2nd, 1st, 3rd visual order
  const heights = [H * 0.16, H * 0.24, H * 0.11];
  order.forEach((place, vi) => {
    const row = game.results[place];
    if (!row) return;
    const bw = clamp(W * 0.17, 150, 240), bh = heights[vi];
    const x = W / 2 + (vi - 1) * (bw + 14), y = H * 0.72 - bh;
    const racer = RACERS.find(r => r.name === row.name) || RACERS[0];
    const kw = bw * 0.86, kh = kw * 200 / 240;
    ctx.drawImage(racer.sprite, x - kw / 2, y - kh - 4, kw, kh);
    const grad = ctx.createLinearGradient(0, y, 0, y + bh);
    grad.addColorStop(0, ['#ffd166', '#e8edf5', '#e0a370'][place]);
    grad.addColorStop(1, ['#c9932b', '#9aa7bd', '#a96a3f'][place]);
    ctx.fillStyle = grad; rr(ctx, x - bw / 2, y, bw, bh, 10); ctx.fill();
    text(String(place + 1), x, y + bh * 0.52, 56 * u, 'rgba(30,20,60,0.85)', 'center', 900);
    text(row.name, x, y + bh + 30 * u, 24 * u, row.name === 'YOU' ? '#ffd166' : '#ffffff', 'center', 900);
  });
  // full results strip
  const strip = game.results.map((r, i) => `${i + 1}. ${r.name}`).join('   ');
  text(strip, W / 2, H * 0.845, 22 * u, 'rgba(255,255,255,0.92)', 'center');
  const pulse = 0.72 + Math.sin(game.time * 4.5) * 0.28;
  ctx.globalAlpha = pulse;
  text('▶  CLICK OR PRESS R TO RACE AGAIN', W / 2, H * 0.915, 28 * u, '#7df9ff', 'center', 900);
  ctx.globalAlpha = 1;
}

// ---------- screenshot scenes (?shot=…) ----------
function setupShot(name) {
  resetRace();
  game.state = 'race';
  if (name === 'start') {
    game.state = 'countdown'; game.countdown = 2.4;
    game.position = 0; game.playerX = 0.32; game.speed = 0;
  } else if (name === 'play') {
    game.position = SEG * 150; game.playerX = -0.25; game.speed = MAX_SPEED * 0.88;
    game.lap = 2; game.raceTime = 74.6; game.bestLap = 71.2; game.lastLap = 73.8; game.rank = 3;
    game.item = ITEMS[0]; game.boost = 1.2;
    rivals.forEach((rv, i) => { rv.z = game.position + SEG * (5 + i * 5); rv.offset = [-0.45, 0.4, -0.1, 0.65, -0.7, 0.15, -0.35][i]; rv.speed = MAX_SPEED * 0.85; });
    say('★ COMET BOOST!', 2);
  } else if (name === 'item') {
    // just before an item-crate row, shield up, rivals close
    game.position = SEG * 245; game.playerX = 0.1; game.speed = MAX_SPEED * 0.8;
    game.lap = 3; game.raceTime = 148.3; game.bestLap = 70.4; game.lastLap = 72.1; game.rank = 2;
    game.item = ITEMS[1]; game.shield = 6;
    rivals.forEach((rv, i) => { rv.z = game.position + SEG * (4 + i * 5); rv.offset = [0.5, -0.5, 0.05, -0.75, 0.7, -0.2, 0.3][i]; rv.speed = MAX_SPEED * 0.82; });
    say('🏁 FINAL LAP!', 2);
  } else if (name === 'finish') {
    game.position = SEG * 40; game.playerX = 0; game.speed = MAX_SPEED * 0.4;
    game.lap = 3; game.raceTime = 213.4; game.bestLap = 69.8;
    rivals.forEach((rv, i) => { rv.z = game.position + SEG * (10 + i * 9); rv.offset = (i % 2 ? -0.5 : 0.5); rv.total = TOTAL_LAPS * trackLength - (i + 1) * SEG * 40; });
    finishRace();
    game.rank = 1;
    game.results = [
      { name: 'YOU', total: 9, time: 213.4 }, { name: 'MIO', total: 8, time: 216.1 },
      { name: 'REX', total: 7, time: 219.8 }, { name: 'PIP', total: 6, time: 224.0 },
      { name: 'UMA', total: 5, time: 228.5 }, { name: 'ZED', total: 4, time: 233.2 },
      { name: 'KAI', total: 3, time: 238.9 }, { name: 'NOA', total: 2, time: 245.0 },
    ];
    for (let i = 0; i < 130; i++) {
      game.confetti.push({ x: Math.random() * W, y: Math.random() * H * 0.7, vx: 0, vy: 0, rot: Math.random() * 6, col: ['#ffd166', '#ef476f', '#06d6a0', '#4cc9f0', '#f8f9fa'][i % 5] });
    }
  }
}

// ---------- main loop ----------
buildTrack();
resetRace();
if (SHOT) setupShot(SHOT);
else game.state = 'title';

let last = performance.now();
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  if (!SHOT) update(dt);
  else { game.time += dt; if (game.messageT > 0) game.messageT -= dt; }
  renderWorld();
  drawHUD();
  if (game.state === 'title') drawTitle();
  if (game.state === 'countdown') drawCountdown();
  if (game.state === 'finish') drawFinish();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
