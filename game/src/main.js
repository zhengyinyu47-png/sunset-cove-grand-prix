// Sunset Cove Grand Prix v2 — original pseudo-3D kart racer, offline, no assets.
// Revised after headless-Chromium screenshot rounds: rival scale and placement fixed.
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
let W = 1280, H = 720;
function resize() { W = cv.width = innerWidth; H = cv.height = innerHeight; }
addEventListener('resize', resize); resize();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const overlap = (x1, w1, x2, w2) => Math.abs(x1 - x2) < (w1 + w2) / 2;
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// ---------- track ----------
const SEG = 200, RUMBLE = 3, ROAD_W = 2100, LANES = 3;
const CAM_H = 1150, CAM_DEPTH = 0.84, DRAW = 140, FOG = 5;
const MAX_SPEED = SEG * 60, CENTRIFUGAL = 0.31;
const segments = [];
function lastY() { return segments.length ? segments[segments.length - 1].p2.world.y : 0; }
function addSeg(curve, y) {
  const n = segments.length;
  segments.push({
    index: n, curve,
    p1: { world: { y: lastY(), z: n * SEG }, camera: {}, screen: {} },
    p2: { world: { y, z: (n + 1) * SEG }, camera: {}, screen: {} },
    sprites: [], karts: [], items: [], pads: [],
    color: Math.floor(n / RUMBLE) % 2 ? 'dark' : 'light',
  });
}
function addRoad(enter, hold, leave, curve, dy) {
  const startY = lastY(), endY = startY + dy * SEG, total = enter + hold + leave;
  for (let n = 0; n < enter; n++) addSeg(curve * n / enter, lerp(startY, endY, n / total));
  for (let n = 0; n < hold; n++) addSeg(curve, lerp(startY, endY, (enter + n) / total));
  for (let n = 0; n < leave; n++) addSeg(curve * (1 - n / leave), lerp(startY, endY, (enter + hold + n) / total));
}
addRoad(25, 25, 25, 0, 0); addRoad(40, 40, 40, 2, 10); addRoad(40, 40, 40, -3, -6);
addRoad(30, 30, 30, 0, 14); addRoad(45, 45, 45, 4, -12); addRoad(35, 35, 35, -2, 4);
addRoad(40, 40, 40, 3, 8); addRoad(30, 30, 30, 0, -8);
const trackLength = segments.length * SEG;
const findSeg = z => segments[Math.floor(z / SEG) % segments.length];
const increase = (start, inc, max) => { let r = start + inc; while (r >= max) r -= max; while (r < 0) r += max; return r; };
const KINDS = ['palm', 'lamp', 'sign', 'pine', 'house'];
for (let n = 10; n < segments.length; n += 6) {
  segments[n].sprites.push({ kind: KINDS[n % KINDS.length], offset: n % 12 ? -2.4 : 2.4 });
  if (n % 18 === 0) segments[n].sprites.push({ kind: 'sign', offset: 3.1 });
}
for (let n = 40; n < segments.length; n += 55)
  for (const off of [-0.55, 0, 0.55]) segments[n].items.push({ offset: off, taken: false, respawn: 0 });
for (let n = 80; n < segments.length; n += 90) segments[n].pads.push({ offset: (n % 3 - 1) * 0.55 });

// ---------- state ----------
const RIVALS = [
  ['MIO', '#ff5d8f'], ['REX', '#37c978'], ['UMA', '#ffb340'], ['PIP', '#ff8a3d'],
  ['ZED', '#8a6cff'], ['KAI', '#3db6ff'], ['NOA', '#ffd23d'],
];
const game = {
  state: 'title', position: 0, playerX: 0.32, speed: 0, steer: 0, drift: 0,
  lap: 1, raceTime: 0, lapStart: 0, bestLap: 0, lastLap: 0, rank: 8,
  item: null, boost: 0, shield: 0, spin: 0, message: '', messageT: 0,
  countdown: 0, rivals: [], results: [], muted: false, paused: false, skyOff: 0, hillOff: 0,
};
function resetRace() {
  game.position = 0; game.playerX = 0.32; game.speed = 0; game.steer = 0; game.drift = 0;
  game.lap = 1; game.raceTime = 0; game.lapStart = 0; game.bestLap = 0; game.lastLap = 0;
  game.item = null; game.boost = 0; game.shield = 0; game.spin = 0; game.results = [];
  game.rivals = RIVALS.map(([name, color], i) => ({
    name, color, offset: [-0.55, 0.05, 0.6][i % 3], z: (i + 1) * SEG * 2.2,
    speed: 0, skill: 0.86 + i * 0.016, wobble: rnd() * 10, lap: 1, finished: 0, total: 0,
  }));
  for (const s of segments) for (const it of s.items) { it.taken = false; it.respawn = 0; }
}
const playerTotal = () => (game.lap - 1) * trackLength + game.position + CAM_DEPTH * CAM_H;
function say(msg) { game.message = msg; game.messageT = 2.2; if (statusEl) statusEl.textContent = msg; }

// ---------- audio (synthesized) ----------
let AC = null;
function beep(freq, dur, type = 'sine', vol = 0.06, slide = 0) {
  if (game.muted) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), AC.currentTime + dur);
    g.gain.setValueAtTime(vol, AC.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
    o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + dur);
  } catch (e) { /* audio is optional */ }
}

// ---------- input ----------
const keys = {};
let mouseDown = false, mouseX = 0;
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Space') useItem();
  if (e.code === 'KeyM') game.muted = !game.muted;
  if (e.code === 'KeyP' && game.state === 'race') game.paused = !game.paused;
  if (e.code === 'KeyR' && game.state !== 'title') startRace();
  if (e.code === 'Enter' && (game.state === 'title' || game.state === 'finish')) startRace();
});
addEventListener('keyup', e => { keys[e.code] = false; });
cv.addEventListener('pointerdown', e => { mouseDown = true; mouseX = e.clientX; if (game.state === 'title') startRace(); });
addEventListener('pointerup', () => { mouseDown = false; });
addEventListener('pointermove', e => { mouseX = e.clientX; });
cv.addEventListener('dblclick', useItem);
function startRace() { resetRace(); game.state = 'countdown'; game.countdown = 3.6; game.paused = false; }
const ITEMS = [
  { id: 'comet', label: 'Comet Boost', icon: '★' },
  { id: 'bubble', label: 'Bubble Guard', icon: '◎' },
  { id: 'honey', label: 'Honey Slick', icon: '⬢' },
];
function useItem() {
  if (!game.item || game.state !== 'race') return;
  const item = game.item; game.item = null;
  if (item.id === 'comet') { game.boost = 2.4; say('★ COMET BOOST!'); beep(320, 0.5, 'sawtooth', 0.09, 700); }
  if (item.id === 'bubble') { game.shield = 8; say('◎ BUBBLE GUARD UP!'); beep(660, 0.3, 'sine', 0.1, 330); }
  if (item.id === 'honey') {
    const seg = findSeg(game.position + CAM_DEPTH * CAM_H - SEG * 2);
    seg.slick = { offset: game.playerX, t: 20 };
    say('⬢ HONEY SLICK DROPPED!'); beep(220, 0.35, 'triangle', 0.09, -120);
  }
}

// ---------- update ----------
function update(dt) {
  if (game.messageT > 0) game.messageT -= dt;
  if (game.state === 'countdown') {
    game.countdown -= dt;
    if (game.countdown <= 0) { game.state = 'race'; say('GO!'); beep(880, 0.4, 'square', 0.08); }
    return;
  }
  if (game.state !== 'race' || game.paused) return;
  game.raceTime += dt;
  const playerSeg = findSeg(game.position + CAM_DEPTH * CAM_H);
  const speedPct = game.speed / MAX_SPEED;
  const dx = dt * 2.2 * speedPct;
  const left = keys.ArrowLeft || keys.KeyA, right = keys.ArrowRight || keys.KeyD;
  const up = keys.ArrowUp || keys.KeyW || mouseDown, down = keys.ArrowDown || keys.KeyS;
  let steerIn = (right ? 1 : 0) - (left ? 1 : 0);
  if (mouseDown) steerIn = clamp((mouseX / W - 0.5) * 2.4, -1, 1);
  game.steer = lerp(game.steer, steerIn, Math.min(1, dt * 8));
  const drifting = (keys.ShiftLeft || keys.ShiftRight) && steerIn !== 0 && speedPct > 0.35;
  game.drift = lerp(game.drift, drifting ? game.steer : 0, Math.min(1, dt * 6));
  const startPos = game.position;
  game.position = increase(game.position, dt * game.speed, trackLength);
  game.playerX += dx * game.steer * (drifting ? 1.45 : 1);
  game.playerX -= dx * speedPct * playerSeg.curve * CENTRIFUGAL * (drifting ? 0.55 : 1);
  game.playerX = clamp(game.playerX, -2.6, 2.6);
  game.skyOff = increase(game.skyOff, 0.001 * playerSeg.curve * speedPct, 1);
  game.hillOff = increase(game.hillOff, 0.002 * playerSeg.curve * speedPct, 1);
  const offroad = Math.abs(game.playerX) > 1;
  const limit = game.boost > 0 ? MAX_SPEED * 1.32 : offroad ? MAX_SPEED * 0.36 : MAX_SPEED;
  if (game.boost > 0) game.boost -= dt;
  if (game.shield > 0) game.shield -= dt;
  if (game.spin > 0) { game.spin -= dt; game.speed = Math.max(0, game.speed - MAX_SPEED * dt); }
  else if (up) game.speed += (game.boost > 0 ? MAX_SPEED * 0.85 : MAX_SPEED * 0.42) * dt;
  else if (down) game.speed -= MAX_SPEED * 0.9 * dt;
  else game.speed -= MAX_SPEED * 0.18 * dt;
  if (offroad && game.speed > limit) game.speed -= MAX_SPEED * 0.7 * dt;
  game.speed = clamp(game.speed, 0, MAX_SPEED * 1.35);
  // lap crossing
  if (game.position < startPos) {
    const lapTime = game.raceTime - game.lapStart;
    game.lastLap = lapTime;
    if (!game.bestLap || lapTime < game.bestLap) game.bestLap = lapTime;
    game.lapStart = game.raceTime; game.lap++;
    if (game.lap > 3) { finishRace(); return; }
    say(game.lap === 3 ? 'FINAL LAP!' : 'LAP ' + game.lap + ' / 3');
    beep(740, 0.25, 'square', 0.07);
  }
  // rivals
  for (const rv of game.rivals) {
    const gap = rv.total - playerTotal();
    const rubber = clamp(1 - gap / (trackLength * 0.6), 0.92, 1.09);
    const target = MAX_SPEED * rv.skill * rubber;
    rv.speed = lerp(rv.speed, target, Math.min(1, dt * 0.5));
    rv.z = increase(rv.z, dt * rv.speed, trackLength);
    rv.total += dt * rv.speed;
    rv.offset += Math.sin(game.raceTime * 0.7 + rv.wobble) * dt * 0.25;
    rv.offset = clamp(rv.offset, -0.8, 0.8);
    if (!rv.finished && rv.total >= 3 * trackLength) rv.finished = game.raceTime;
    const seg = findSeg(rv.z);
    if (seg.slick && overlap(rv.offset, 0.5, seg.slick.offset, 0.6)) rv.speed *= 0.55;
    // collision with player
    const rel = ((rv.z - (game.position + CAM_DEPTH * CAM_H)) % trackLength + trackLength) % trackLength;
    if (rel < SEG * 0.9 && overlap(game.playerX, 0.52, rv.offset, 0.52) && game.shield <= 0) {
      game.speed = Math.min(game.speed, rv.speed * 0.92);
      game.playerX += (game.playerX < rv.offset ? -1 : 1) * dt * 1.4;
    }
  }
  game.rank = 1 + game.rivals.filter(rv => rv.total > playerTotal()).length;
  // item crates and boost pads
  for (const it of playerSeg.items) {
    if (it.taken) { it.respawn -= dt; if (it.respawn <= 0) it.taken = false; continue; }
    if (overlap(game.playerX, 0.5, it.offset, 0.42) && !game.item) {
      it.taken = true; it.respawn = 12;
      game.item = ITEMS[Math.floor(rnd() * ITEMS.length)];
      say(game.item.icon + ' ' + game.item.label + ' — SPACE to use');
      beep(990, 0.18, 'sine', 0.08, 220);
    }
  }
  for (const pad of playerSeg.pads)
    if (overlap(game.playerX, 0.5, pad.offset, 0.5) && game.boost <= 0) {
      game.boost = 1.1; say('BOOST PAD!'); beep(440, 0.3, 'sawtooth', 0.06, 500);
    }
  if (playerSeg.slick && overlap(game.playerX, 0.5, playerSeg.slick.offset, 0.6) && game.shield <= 0 && game.spin <= 0) {
    game.spin = 1.1; say('HONEY SLICK!'); beep(180, 0.5, 'triangle', 0.09, -90);
  }
}
function finishRace() {
  game.state = 'finish';
  const rows = [{ name: 'YOU', time: game.raceTime, you: true }];
  for (const rv of game.rivals)
    rows.push({ name: rv.name, time: rv.finished || game.raceTime + (3 * trackLength - rv.total) / MAX_SPEED });
  rows.sort((a, b) => a.time - b.time);
  game.results = rows;
  say('FINISH — ' + ordinal(rows.findIndex(r => r.you) + 1) + ' of 8');
  beep(660, 0.6, 'square', 0.08, 440);
}
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][n % 10 > 3 || (n % 100 >= 11 && n % 100 <= 13) ? 0 : n % 10] || 'th');
const fmt = t => { if (!t) return '--:--.-'; const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + s.toFixed(1).padStart(4, '0'); };

// ---------- drawing helpers ----------
function poly(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color; ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}
function rr(x, y, w, h, r, fill, stroke) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
}
function text(str, x, y, size, color = '#fff', align = 'left', weight = 800) {
  ctx.font = weight + ' ' + size + 'px system-ui, sans-serif';
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(20,8,40,0.55)'; ctx.fillText(str, x + 2, y + 2);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
const COLORS = {
  light: { road: '#4a4a58', grass: '#3fae5a', rumble: '#e8e8e8', lane: '#f5f5f5' },
  dark: { road: '#43434f', grass: '#379a4f', rumble: '#d93b3b', lane: '#43434f' },
};
function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  g.addColorStop(0, '#2b1055'); g.addColorStop(0.55, '#93316e'); g.addColorStop(1, '#ff9a56');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sun
  const sunX = W * (0.72 - game.skyOff * 0.2), sunY = H * 0.42;
  const sg = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, H * 0.24);
  sg.addColorStop(0, 'rgba(255,214,140,0.95)'); sg.addColorStop(0.35, 'rgba(255,160,90,0.55)');
  sg.addColorStop(1, 'rgba(255,140,80,0)');
  ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H * 0.65);
  ctx.fillStyle = '#ffd98c'; ctx.beginPath(); ctx.arc(sunX, sunY, H * 0.075, 0, 7); ctx.fill();
  // clouds
  ctx.fillStyle = 'rgba(255,205,190,0.5)';
  for (let i = 0; i < 7; i++) {
    const cx = ((i * 0.19 - game.skyOff * 0.5) % 1.2 + 1.2) % 1.2 * W - W * 0.1;
    const cy = H * (0.08 + (i % 3) * 0.07);
    ctx.beginPath(); ctx.ellipse(cx, cy, W * 0.07, H * 0.028, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + W * 0.04, cy + 6, W * 0.05, H * 0.022, 0, 0, 7); ctx.fill();
  }
  // mountains
  ctx.fillStyle = '#4a2a6e';
  ctx.beginPath(); ctx.moveTo(0, H * 0.52);
  for (let i = 0; i <= 10; i++) {
    const x = i / 10 * W, peak = H * (0.52 - 0.16 * Math.abs(Math.sin(i * 2.3 + game.hillOff * 9)));
    ctx.lineTo(x, peak); ctx.lineTo(x + W / 20, H * 0.52);
  }
  ctx.lineTo(W, H * 0.52); ctx.closePath(); ctx.fill();
}
function project(p, camX, camY, camZ) {
  p.camera.x = (p.world.x || 0) - camX;
  p.camera.y = p.world.y - camY;
  p.camera.z = p.world.z - camZ;
  p.screen.scale = CAM_DEPTH / Math.max(1, p.camera.z);
  p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
  p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}
function drawSegment(seg) {
  const c = COLORS[seg.color], p1 = seg.p1.screen, p2 = seg.p2.screen;
  ctx.fillStyle = c.grass; ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  const r1 = p1.w / 7, r2 = p2.w / 7;
  poly(p1.x - p1.w - r1, p1.y, p1.x - p1.w, p1.y, p2.x - p2.w, p2.y, p2.x - p2.w - r2, p2.y, c.rumble);
  poly(p1.x + p1.w + r1, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x + p2.w + r2, p2.y, c.rumble);
  poly(p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, c.road);
  if (seg.color === 'light') {
    const lw1 = p1.w * 0.02, lw2 = p2.w * 0.02;
    for (const laneX of [-1 / 3, 1 / 3])
      poly(p1.x + p1.w * laneX - lw1, p1.y, p1.x + p1.w * laneX + lw1, p1.y,
        p2.x + p2.w * laneX + lw2, p2.y, p2.x + p2.w * laneX - lw2, p2.y, c.lane);
  }
  for (const pad of seg.pads)
    poly(p1.x + p1.w * pad.offset - p1.w * 0.16, p1.y, p1.x + p1.w * pad.offset + p1.w * 0.16, p1.y,
      p2.x + p2.w * pad.offset + p2.w * 0.16, p2.y, p2.x + p2.w * pad.offset - p2.w * 0.16, p2.y, '#ffb340');
  if (seg.slick) {
    ctx.fillStyle = 'rgba(245,166,35,0.85)';
    ctx.beginPath();
    ctx.ellipse(p1.x + p1.w * seg.slick.offset, p1.y, p1.w * 0.3, Math.max(2, p1.w * 0.05), 0, 0, 7);
    ctx.fill();
  }
}
function drawSprite(kind, x, y, scale) {
  const s = scale * ROAD_W * W * 0.13;
  if (s < 4) return;
  ctx.save(); ctx.translate(x, y);
  if (kind === 'palm') {
    ctx.strokeStyle = '#7a4a2b'; ctx.lineWidth = Math.max(2, s * 0.05);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(s * 0.12, -s * 0.6, s * 0.3, -s * 1.05); ctx.stroke();
    ctx.strokeStyle = '#2e9e57'; ctx.lineWidth = Math.max(2, s * 0.045);
    for (let i = 0; i < 6; i++) {
      const a = -0.4 - i * 0.5;
      ctx.beginPath(); ctx.moveTo(s * 0.3, -s * 1.05);
      ctx.quadraticCurveTo(s * 0.3 + Math.cos(a) * s * 0.55, -s * 1.05 + Math.sin(a) * s * 0.4 - s * 0.18,
        s * 0.3 + Math.cos(a) * s * 0.85, -s * 1.05 + Math.sin(a) * s * 0.55 + s * 0.12);
      ctx.stroke();
    }
  } else if (kind === 'pine') {
    ctx.fillStyle = '#5d3a22'; ctx.fillRect(-s * 0.04, -s * 0.25, s * 0.08, s * 0.25);
    ctx.fillStyle = '#1f7a46';
    for (let i = 0; i < 3; i++) {
      const w = s * (0.62 - i * 0.16), yy = -s * (0.2 + i * 0.34);
      ctx.beginPath(); ctx.moveTo(-w / 2, yy); ctx.lineTo(w / 2, yy); ctx.lineTo(0, yy - s * 0.55);
      ctx.closePath(); ctx.fill();
    }
  } else if (kind === 'lamp') {
    ctx.fillStyle = '#33333f'; ctx.fillRect(-s * 0.025, -s * 1.1, s * 0.05, s * 1.1);
    ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(0, -s * 1.14, s * 0.09, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,220,150,0.3)'; ctx.beginPath(); ctx.arc(0, -s * 1.14, s * 0.2, 0, 7); ctx.fill();
  } else if (kind === 'house') {
    ctx.fillStyle = '#f3e2c7'; ctx.fillRect(-s * 0.45, -s * 0.55, s * 0.9, s * 0.55);
    ctx.fillStyle = '#c94f4f';
    ctx.beginPath(); ctx.moveTo(-s * 0.55, -s * 0.55); ctx.lineTo(s * 0.55, -s * 0.55);
    ctx.lineTo(0, -s * 0.95); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffe9a8'; ctx.fillRect(-s * 0.3, -s * 0.42, s * 0.18, s * 0.18);
    ctx.fillRect(s * 0.12, -s * 0.42, s * 0.18, s * 0.18);
  } else { // sign
    ctx.fillStyle = '#444'; ctx.fillRect(-s * 0.03, -s * 0.8, s * 0.06, s * 0.8);
    rr(-s * 0.55, -s * 1.25, s * 1.1, s * 0.5, s * 0.06, '#d93b3b', '#fff');
    if (s > 60) text('COVE', 0, -s * 1.08, s * 0.2, '#fff', 'center');
    if (s > 60) text('COLA', 0, -s * 0.87, s * 0.2, '#fff', 'center');
  }
  ctx.restore();
}
function drawKart(x, y, scale, color, name, steerVis = 0, isPlayer = false) {
  const w = scale * ROAD_W * W * 0.116, h = w * 0.62;
  if (w < 6) return;
  ctx.save(); ctx.translate(x, y); ctx.rotate(steerVis * 0.06);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(0, 0, w * 0.55, h * 0.14, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#1c1c24';
  for (const [wx, wy] of [[-0.46, -0.16], [0.46, -0.16], [-0.4, -0.52], [0.4, -0.52]]) {
    ctx.beginPath(); ctx.ellipse(w * wx, h * wy, w * 0.13, h * 0.17, 0, 0, 7); ctx.fill();
  }
  ctx.fillStyle = color;
  rr(-w * 0.42, -h * 0.62, w * 0.84, h * 0.55, w * 0.14, color);
  rr(-w * 0.3, -h * 0.95, w * 0.6, h * 0.42, w * 0.12, color);
  ctx.fillStyle = '#2b2b38'; rr(-w * 0.22, -h * 0.9, w * 0.44, h * 0.3, w * 0.08, '#2b2b38');
  // driver
  ctx.fillStyle = isPlayer ? '#ffd23d' : color;
  ctx.beginPath(); ctx.arc(0, -h * 1.08, w * 0.17, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.ellipse(0, -h * 1.2, w * 0.05, h * 0.13, 0, 0, 7); ctx.fill();
  ctx.restore();
  if (name && w > 46) {
    ctx.font = '800 15px system-ui, sans-serif';
    const tw = ctx.measureText(name).width;
    rr(x - tw / 2 - 12, y - h * 1.62, tw + 24, 24, 12, 'rgba(24,10,44,0.72)');
    text(name, x, y - h * 1.62 + 12, 15, '#fff', 'center');
  }
}
function drawCrate(x, y, scale, t) {
  const s = scale * ROAD_W * W * 0.085;
  if (s < 5) return;
  const bob = Math.sin(t * 3 + x) * s * 0.08;
  ctx.save(); ctx.translate(x, y - s * 0.7 + bob); ctx.rotate(Math.sin(t * 2) * 0.08);
  rr(-s / 2, -s / 2, s, s, s * 0.16, '#29b6e8', '#dff6ff');
  text('?', 0, 2, s * 0.62, '#fff', 'center');
  ctx.restore();
}

function renderWorld() {
  drawSky();
  const baseSeg = findSeg(game.position);
  const basePct = (game.position % SEG) / SEG;
  const playerSeg = findSeg(game.position + CAM_DEPTH * CAM_H);
  const playerPct = ((game.position + CAM_DEPTH * CAM_H) % SEG) / SEG;
  const playerY = lerp(playerSeg.p1.world.y, playerSeg.p2.world.y, playerPct);
  let maxY = H, x = 0, dx = -(baseSeg.curve * basePct);
  const drawn = [];
  for (let n = 0; n < DRAW; n++) {
    const seg = segments[(baseSeg.index + n) % segments.length];
    seg.looped = seg.index < baseSeg.index;
    seg.fog = Math.exp(-FOG * (n / DRAW) * (n / DRAW));
    seg.clip = maxY;
    const camZ = game.position - (seg.looped ? trackLength : 0);
    project(seg.p1, game.playerX * ROAD_W - x, playerY + CAM_H, camZ);
    project(seg.p2, game.playerX * ROAD_W - x - dx, playerY + CAM_H, camZ);
    x += dx; dx += seg.curve;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
    drawSegment(seg);
    drawn.push(seg);
    maxY = seg.p1.screen.y;
  }
  // sprites, crates, rivals back to front
  for (let n = drawn.length - 1; n >= 0; n--) {
    const seg = drawn[n], p1 = seg.p1.screen;
    for (const spr of seg.sprites)
      drawSprite(spr.kind, p1.x + p1.scale * spr.offset * ROAD_W * W / 2, p1.y, p1.scale);
    for (const it of seg.items)
      if (!it.taken) drawCrate(p1.x + p1.scale * it.offset * ROAD_W * W / 2, p1.y, p1.scale, game.raceTime);
    for (const rv of game.rivals) {
      if (findSeg(rv.z) !== seg) continue;
      const pct = (rv.z % SEG) / SEG;
      const rx = lerp(seg.p1.screen.x, seg.p2.screen.x, pct) +
        seg.p1.screen.scale * rv.offset * ROAD_W * W / 2;
      const ry = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
      drawKart(rx, ry, seg.p1.screen.scale, rv.color, rv.name);
    }
    if (seg.fog < 0.92) {
      ctx.fillStyle = 'rgba(255,150,110,' + (1 - seg.fog) * 0.55 + ')';
      ctx.fillRect(0, seg.p2.screen.y, W, seg.p1.screen.y - seg.p2.screen.y);
    }
  }
  // player kart
  const bounce = Math.sin(game.raceTime * 22) * (game.speed / MAX_SPEED) * 3;
  const px = W / 2, py = H - H * 0.045 + bounce;
  const pScale = 0.00105;
  if (game.boost > 0) {
    ctx.fillStyle = 'rgba(255,170,60,0.75)';
    for (const fx of [-0.16, 0.16]) {
      ctx.beginPath();
      ctx.moveTo(px + W * fx - 16, py - 6); ctx.lineTo(px + W * fx + 16, py - 6);
      ctx.lineTo(px + W * fx, py + 46 + Math.random() * 30); ctx.closePath(); ctx.fill();
    }
  }
  const spinRot = game.spin > 0 ? Math.sin(game.spin * 18) * 0.5 : 0;
  drawKart(px, py, pScale, '#e83b3b', null, game.steer + spinRot * 8, true);
  if (game.shield > 0) {
    ctx.strokeStyle = 'rgba(120,220,255,0.8)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(px, py - H * 0.09, W * 0.085, H * 0.13, 0, 0, 7); ctx.stroke();
  }
  if (Math.abs(game.drift) > 0.25 && game.speed > MAX_SPEED * 0.35) {
    ctx.fillStyle = '#ffd76a';
    for (let i = 0; i < 10; i++)
      ctx.fillRect(px + (Math.random() - 0.5) * W * 0.16, py - Math.random() * 14, 4, 4);
  }
}
function panel(x, y, w, h) { rr(x, y, w, h, 16, 'rgba(24,10,44,0.72)', 'rgba(255,200,140,0.65)'); }
function drawHUD() {
  panel(18, 18, 230, 96);
  text('LAP ' + Math.min(game.lap, 3) + '/3', 38, 48, 34, '#ffd76a');
  text(ordinal(game.rank), 38, 88, 40, '#fff');
  text('/ 8', 118, 92, 24, '#cfc4e8');
  panel(W - 248, 18, 230, 96);
  text('TIME  ' + fmt(game.raceTime), W - 228, 42, 24, '#fff');
  text('BEST  ' + fmt(game.bestLap), W - 228, 70, 21, '#cfc4e8');
  text('LAST  ' + fmt(game.lastLap), W - 228, 96, 21, '#cfc4e8');
  // minimap: rounded triangle circuit
  panel(W - 190, 128, 172, 150);
  ctx.strokeStyle = '#e8e2f5'; ctx.lineWidth = 5; ctx.beginPath();
  const mx = W - 104, my = 203;
  for (let i = 0; i <= 60; i++) {
    const a = i / 60 * Math.PI * 2, r = 52 + Math.sin(a * 3) * 13;
    const px = mx + Math.cos(a) * r * 0.82, py = my + Math.sin(a) * r * 0.95;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.stroke();
  const pa = (game.position / trackLength) * Math.PI * 2 - Math.PI / 2;
  const pr = 52 + Math.sin(pa * 3) * 13;
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath(); ctx.arc(mx + Math.cos(pa) * pr * 0.82, my + Math.sin(pa) * pr * 0.95, 7, 0, 7); ctx.fill();
  // item slot
  panel(18, H - 118, 240, 100);
  text('ITEM  [SPACE]', 38, H - 92, 19, '#cfc4e8');
  if (game.item) text(game.item.icon + ' ' + game.item.label, 38, H - 52, 26, '#ffd76a');
  else text('— empty —', 38, H - 52, 22, '#8f84ad');
  // speedometer
  panel(W - 258, H - 118, 240, 100);
  const kmh = Math.round(game.speed / MAX_SPEED * 150);
  text(String(kmh), W - 150, H - 66, 54, '#ffb340', 'right');
  text('km/h', W - 132, H - 58, 22, '#cfc4e8');
  rr(W - 238, H - 38, 200, 12, 6, 'rgba(255,255,255,0.18)');
  rr(W - 238, H - 38, 200 * clamp(game.speed / (MAX_SPEED * 1.35), 0, 1), 12, 6, '#ffb340');
  if (game.messageT > 0)
    text(game.message, W / 2, H * 0.2, 42, '#ffd76a', 'center');
  if (game.paused) text('PAUSED — P to resume', W / 2, H * 0.45, 44, '#fff', 'center');
}
function drawTitle() {
  ctx.fillStyle = 'rgba(20,6,38,0.42)'; ctx.fillRect(0, 0, W, H);
  text('SUNSET COVE', W / 2, H * 0.24, 84, '#ffd76a', 'center');
  text('GRAND PRIX', W / 2, H * 0.24 + 86, 84, '#fff', 'center');
  text('8 karts · 3 laps · items, drift and boost pads', W / 2, H * 0.24 + 156, 27, '#f3e2ff', 'center', 600);
  panel(W / 2 - 330, H * 0.58, 660, 150);
  text('↑/W drive   ←→/AD steer   ↓/S brake', W / 2, H * 0.58 + 38, 25, '#fff', 'center', 600);
  text('Shift drift · Space item · P pause · R restart · M mute', W / 2, H * 0.58 + 76, 25, '#fff', 'center', 600);
  text('Mouse hold drives and steers — click or press Enter to race', W / 2, H * 0.58 + 114, 23, '#ffd76a', 'center', 600);
}
function drawCountdown() {
  const n = Math.ceil(game.countdown);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = i < 4 - n ? '#ff4747' : 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.arc(W / 2 + (i - 1) * 92, H * 0.3, 34, 0, 7); ctx.fill();
  }
  text(n > 0 ? String(n) : 'GO!', W / 2, H * 0.46, 110, '#fff', 'center');
}
function drawFinish() {
  ctx.fillStyle = 'rgba(20,6,38,0.55)'; ctx.fillRect(0, 0, W, H);
  text('🏁 RESULTS', W / 2, H * 0.16, 60, '#ffd76a', 'center');
  panel(W / 2 - 280, H * 0.24, 560, 420);
  game.results.forEach((r, i) => {
    const y = H * 0.24 + 42 + i * 46;
    const col = r.you ? '#ffd76a' : '#fff';
    text(ordinal(i + 1), W / 2 - 230, y, 28, col);
    text(r.name, W / 2 - 130, y, 28, col);
    text(fmt(r.time), W / 2 + 230, y, 28, col, 'right');
  });
  text('Press Enter or R to race again', W / 2, H * 0.24 + 462, 25, '#f3e2ff', 'center', 600);
  // confetti
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = ['#ffd76a', '#ff5d8f', '#3db6ff', '#37c978'][i % 4];
    const cx = (i * 137.5) % W, cy = ((i * 89 + performance.now() * 0.06) % (H * 0.7));
    ctx.fillRect(cx, cy, 8, 5);
  }
}
// ---------- screenshot scenes ----------
function setupShot() {
  resetRace(); game.state = 'race'; game.raceTime = 74.6; game.lap = 2;
  game.bestLap = 71.2; game.lastLap = 73.8; game.lapStart = 2;
  game.position = trackLength * 0.32; game.speed = MAX_SPEED * 0.87; game.rank = 3;
  game.item = ITEMS[0];
  game.rivals.forEach((rv, i) => {
    rv.z = increase(game.position + CAM_DEPTH * CAM_H, (i - 1) * SEG * 3.2, trackLength);
    rv.total = trackLength + (i - 1) * SEG * 3.2;
  });
  if (SHOT === 'start') {
    game.state = 'countdown'; game.countdown = 2.4; game.lap = 1; game.raceTime = 0;
    game.position = 0; game.speed = 0; game.item = null; game.rank = 8;
    game.rivals.forEach((rv, i) => { rv.z = (i + 1) * SEG * 2.2; });
  }
  if (SHOT === 'item') { say('★ COMET BOOST!'); game.boost = 2; }
  if (SHOT === 'play') say('★ COMET BOOST!');
  if (SHOT === 'finish') {
    game.state = 'finish';
    game.results = [
      { name: 'MIO', time: 214.2 }, { name: 'YOU', time: 218.7, you: true },
      { name: 'REX', time: 221.4 }, { name: 'UMA', time: 225.9 },
      { name: 'PIP', time: 230.1 }, { name: 'KAI', time: 234.8 },
      { name: 'ZED', time: 239.3 }, { name: 'NOA', time: 244.6 },
    ];
  }
}
// ---------- main loop ----------
resetRace();
if (SHOT) setupShot();
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!SHOT) update(dt);
  renderWorld();
  if (game.state === 'title') drawTitle();
  else if (game.state === 'countdown') { drawHUD(); drawCountdown(); }
  else if (game.state === 'finish') { drawHUD(); drawFinish(); }
  else drawHUD();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
