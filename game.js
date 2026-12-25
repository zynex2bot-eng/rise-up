(() => {
'use strict';
const $ = s => document.querySelector(s);
const canvas = $('#game'), ctx = canvas.getContext('2d');
const W = 400, SHIELD = 27, BR = 25, TAU = Math.PI * 2;
const SKIES = [['#47b5ff', '#c8f1ff'], ['#7c6cf0', '#ffc2d9'], ['#f4647d', '#ffd98a'], ['#35306f', '#c4609b'], ['#0c0a2a', '#294a86']];
const COLORS = ['#ff5d8f', '#ffd23f', '#3ddc97', '#8f6bff', '#ff8a3d'];
const KEY = 'updraftGuardBest';
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

let H = 700, state = 'start', last = 0, time = 0;
let balloon, shield, target, obstacles, particles, dist, bonus, level, spawnIn, shake, overDelay;
let best = 0, muted = false, audio;
const keys = new Set();
try { best = Number(localStorage.getItem(KEY)) || 0; } catch (e) {}
const scenery = Array.from({ length: 36 }, () => ({ x: rand(0, W), y: rand(0, 900), s: rand(.3, 1) }));

function beep(freq, end, dur, type = 'sine', vol = .12) {
  if (muted || !audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(end, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(.001, t + dur);
  o.connect(g).connect(audio.destination);
  o.start(t); o.stop(t + dur);
}
function unlockAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!audio && AC) audio = new AC();
  if (audio && audio.state === 'suspended') audio.resume();
}

function resize() {
  const r = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
  H = W * r.height / r.width;
  ctx.setTransform(canvas.width / W, 0, 0, canvas.width / W, 0, 0);
  if (balloon) {
    balloon.y = H * .74;
    target.y = clamp(target.y, 0, H);
  }
}

function reset() {
  balloon = { x: W / 2, y: H * .74 };
  shield = { x: W / 2, y: H * .55, vx: 0, vy: 0 };
  target = { x: shield.x, y: shield.y };
  obstacles = []; particles = [];
  dist = bonus = shake = 0; level = 1; spawnIn = 1;
}

function show(next) {
  state = next;
  for (const id of ['start', 'pause', 'over']) $('#' + id).hidden = id !== next;
  $('#hud').hidden = next === 'start';
  document.querySelectorAll('.bestOut').forEach(e => e.textContent = best);
  canvas.style.cursor = next === 'play' ? 'none' : 'default';
}
function play() {
  unlockAudio(); reset(); show('play'); announce('Level 1');
  beep(300, 800, .25, 'triangle');
}
function pause() { if (state === 'play') { keys.clear(); show('pause'); } }
function resume() { if (state === 'pause') { unlockAudio(); show('play'); } }
function announce(text) {
  const b = $('#banner');
  b.textContent = text; b.classList.remove('show');
  void b.offsetWidth;
  b.classList.add('show');
}
const score = () => Math.floor(dist) + bonus;

function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), v = rand(.3, 1) * speed;
    particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(.4, .9), r: rand(2, 5), color });
  }
}

function add(type, x, y, r, vx, vy) {
  obstacles.push({ type, x, y, r, vx, vy, a: rand(0, TAU), spin: rand(-1.5, 1.5),
    color: COLORS[Math.random() * COLORS.length | 0], hit: false });
}
function spawn() {
  const fall = 85 + Math.min(level, 12) * 13;
  const kind = Math.random();
  if (level >= 2 && kind < .22) { // wall of crates
    const gap = Math.random() * 5 | 0, x0 = rand(50, 110);
    for (let i = 0; i < 5; i++) if (i !== gap || level < 4) add('box', x0 + i * 55, -40, 21, 0, fall * .8);
  } else if (level >= 3 && kind < .4) { // diagonal flyer
    const left = Math.random() < .5;
    add('ball', left ? -25 : W + 25, rand(0, H * .25), rand(17, 25), left ? fall : -fall, fall * .8);
  } else if (level >= 4 && kind < .52) { // heavy boulder
    add('ball', rand(70, W - 70), -60, rand(40, 52), rand(-15, 15), fall * .7);
  } else {
    const n = 1 + (Math.random() * Math.min(level, 4) | 0);
    for (let i = 0; i < n; i++)
      add(Math.random() < .5 ? 'ball' : 'box', rand(40, W - 40), -40 - i * 65, rand(16, 26), rand(-25, 25), fall);
  }
  spawnIn = Math.max(.7, 1.9 - level * .12);
}

// Contact between a circle and an obstacle. Boxes use their true rotated outline.
function contact(c, radius, o) {
  let px = o.x, py = o.y, pr = o.r;
  if (o.type === 'box') {
    const cos = Math.cos(o.a), sin = Math.sin(o.a), dx = c.x - o.x, dy = c.y - o.y;
    const lx = dx * cos + dy * sin, ly = dy * cos - dx * sin;
    const qx = clamp(lx, -o.r, o.r), qy = clamp(ly, -o.r, o.r);
    if (qx !== lx || qy !== ly) {
      px = o.x + qx * cos - qy * sin; py = o.y + qx * sin + qy * cos; pr = 0;
    }
  }
  const dx = px - c.x, dy = py - c.y, d = Math.hypot(dx, dy) || .01;
  const depth = radius + pr - d;
  return depth > 0 ? { nx: dx / d, ny: dy / d, depth } : null;
}

function update(dt) {
  dist += dt * (8 + Math.min(level, 10) * .4);
  const nextLevel = 1 + Math.floor(dist / 100);
  if (nextLevel > level) {
    level = nextLevel; announce('Level ' + level);
    beep(500, 1100, .4, 'triangle');
    burst(W / 2, H * .22, '#fff', 30, 220);
  }
  balloon.x = W / 2 + Math.sin(time * .9) * 12;

  const step = 420 * dt;
  if (keys.has('arrowleft') || keys.has('a')) target.x -= step;
  if (keys.has('arrowright') || keys.has('d')) target.x += step;
  if (keys.has('arrowup') || keys.has('w')) target.y -= step;
  if (keys.has('arrowdown') || keys.has('s')) target.y += step;
  target.x = clamp(target.x, SHIELD, W - SHIELD);
  target.y = clamp(target.y, SHIELD, H - SHIELD);

  spawnIn -= dt;
  if (spawnIn <= 0) spawn();

  // Small substeps stop a fast swipe from passing through obstacles.
  const travel = Math.hypot(target.x - shield.x, target.y - shield.y);
  const n = clamp(Math.ceil(travel / 10), 4, 40), h = dt / n;
  for (let s = 0; s < n; s++) {
    const ox = shield.x, oy = shield.y, k = 1 - Math.exp(-28 * h);
    shield.x += (target.x - shield.x) * k;
    shield.y += (target.y - shield.y) * k;
    shield.vx = (shield.x - ox) / h; shield.vy = (shield.y - oy) / h;

    for (const o of obstacles) {
      o.x += o.vx * h; o.y += o.vy * h; o.a += o.spin * h;
      const c = contact(shield, SHIELD, o);
      if (!c) continue;
      o.x += c.nx * c.depth; o.y += c.ny * c.depth;
      const closing = (o.vx - shield.vx) * c.nx + (o.vy - shield.vy) * c.ny;
      if (closing < 0) {
        const j = -closing * 1.5 * clamp(24 / o.r, .55, 1);
        o.vx = clamp(o.vx + c.nx * j, -650, 650);
        o.vy = clamp(o.vy + c.ny * j, -650, 650);
        o.spin += rand(-3, 3);
        if (closing < -90) { burst(o.x - c.nx * o.r, o.y - c.ny * o.r, '#bff8ff', 6, 130); beep(220, 440, .08, 'square', .04); }
        o.hit = true;
      }
    }
    for (let i = 0; i < obstacles.length; i++) for (let j = i + 1; j < obstacles.length; j++) {
      const a = obstacles[i], b = obstacles[j];
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || .01, depth = a.r + b.r - d;
      if (depth <= 0) continue;
      const nx = dx / d, ny = dy / d, ma = a.r * a.r, mb = b.r * b.r, sum = ma + mb;
      a.x -= nx * depth * mb / sum; a.y -= ny * depth * mb / sum;
      b.x += nx * depth * ma / sum; b.y += ny * depth * ma / sum;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const jn = -1.8 * rel / sum;
        a.vx -= jn * mb * nx; a.vy -= jn * mb * ny;
        b.vx += jn * ma * nx; b.vy += jn * ma * ny;
      }
    }
    if (obstacles.some(o => contact(balloon, BR, o))) return gameOver();
  }

  obstacles = obstacles.filter(o => {
    const gone = o.x < -90 || o.x > W + 90 || o.y > H + 70 || o.y < -420;
    if (gone && o.hit) bonus += 5;
    return !gone;
  });
}

function gameOver() {
  burst(balloon.x, balloon.y, '#ff4d6d', 60, 330);
  burst(balloon.x, balloon.y, '#ffd23f', 25, 220);
  beep(600, 40, .4, 'sawtooth', .2);
  if (navigator.vibrate) navigator.vibrate(120);
  const total = score(), record = total > best;
  if (record) { best = total; try { localStorage.setItem(KEY, best); } catch (e) {} }
  $('#record').hidden = !record;
  $('#result').textContent = `Score ${total}. You climbed ${Math.floor(dist)} m and reached level ${level}.`;
  state = 'popping'; overDelay = .8; shake = 14; keys.clear();
}

function circle(x, y, r, fill) {
  ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}
function drawBackground() {
  const i = (level - 1) % SKIES.length;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, SKIES[i][0]); g.addColorStop(1, SKIES[i][1]);
  ctx.fillStyle = g; ctx.fillRect(-20, -20, W + 40, H + 40);
  const night = i >= 3, climb = dist * 8 + time * 12;
  for (const c of scenery) {
    const y = (c.y + climb * c.s) % (H + 120) - 60;
    if (night) circle(c.x, y, c.s * 1.8, 'rgba(255,255,255,.8)');
    else if (c.s > .65) for (const [dx, dy, r] of [[0, 0, 20], [22, -9, 25], [48, 0, 18]])
      circle(c.x + dx * c.s - 25, y + dy * c.s, r * c.s, 'rgba(255,255,255,.28)');
  }
}
function drawBalloon() {
  const { x, y } = balloon;
  ctx.save();
  ctx.translate(x, y + Math.sin(time * 3) * 2);
  ctx.rotate(Math.sin(time * 1.8) * .07);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, 30);
  for (let i = 1; i <= 8; i++) ctx.lineTo(Math.sin(time * 5 - i * .8) * i, 30 + i * 7);
  ctx.stroke();
  const g = ctx.createRadialGradient(-9, -12, 3, 0, 0, 34);
  g.addColorStop(0, '#ffb3c6'); g.addColorStop(.35, '#ff4d6d'); g.addColorStop(1, '#b5174a');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(0, 0, 26, 30 + Math.sin(time * 4), 0, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.moveTo(0, 27); ctx.lineTo(-6, 37); ctx.lineTo(6, 37); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.65)';
  ctx.beginPath(); ctx.ellipse(-11, -13, 4, 9, .6, 0, TAU); ctx.fill();
  ctx.restore();
}
function drawObstacle(o) {
  ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(o.a);
  ctx.fillStyle = o.color; ctx.strokeStyle = '#2b2160'; ctx.lineWidth = 3;
  ctx.beginPath();
  if (o.type === 'box') ctx.rect(-o.r, -o.r, o.r * 2, o.r * 2);
  else ctx.arc(0, 0, o.r, 0, TAU);
  ctx.fill(); ctx.stroke();
  circle(-o.r * .35, -o.r * .35, o.r * .2, 'rgba(255,255,255,.6)');
  circle(o.r * .3, o.r * .25, o.r * .28, 'rgba(43,33,96,.22)');
  ctx.restore();
}
function drawShield() {
  const { x, y } = shield;
  ctx.save();
  ctx.shadowColor = '#6ef3ff'; ctx.shadowBlur = 22;
  circle(x, y, SHIELD, 'rgba(190,250,255,.85)');
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.stroke();
  ctx.strokeStyle = '#168aad'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(x, y, SHIELD - 8, time * 3, time * 3 + 4); ctx.stroke();
  ctx.restore();
}

function frame(now) {
  const dt = Math.min((now - last) / 1000 || 0, 1 / 30);
  last = now;
  if (state !== 'pause') {
    time += dt;
    if (state === 'play') update(dt);
    if (state === 'popping' && (overDelay -= dt) <= 0) show('over');
    for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 250 * dt; p.life -= dt; }
    particles = particles.filter(p => p.life > 0);
    shake *= Math.exp(-6 * dt);
  }
  ctx.save();
  ctx.translate(rand(-shake, shake) / 2, rand(-shake, shake) / 2);
  drawBackground();
  obstacles.forEach(drawObstacle);
  if (state === 'play' || state === 'pause' || state === 'start') drawBalloon();
  if (state !== 'start') drawShield();
  for (const p of particles) { ctx.globalAlpha = Math.min(1, p.life * 2); circle(p.x, p.y, p.r, p.color); }
  ctx.restore();
  $('#score').textContent = score();
  $('#dist').textContent = Math.floor(dist) + ' m';
  $('#best').textContent = Math.max(best, score());
  requestAnimationFrame(frame);
}

// Mouse follows the cursor. A finger drags the shield relatively, so it never hides it.
let finger = null;
const stage = $('#stage');
function scale() { return W / canvas.getBoundingClientRect().width; }
function mouseAim(e) {
  const r = canvas.getBoundingClientRect();
  target.x = (e.clientX - r.left) * scale();
  target.y = (e.clientY - r.top) * scale();
}
stage.addEventListener('pointerdown', e => {
  if (state !== 'play' || e.target.closest('button')) return;
  if (e.pointerType === 'mouse') return mouseAim(e);
  finger = { id: e.pointerId, x: e.clientX, y: e.clientY };
  stage.setPointerCapture(e.pointerId);
});
stage.addEventListener('pointermove', e => {
  if (state !== 'play') return;
  if (e.pointerType === 'mouse') return mouseAim(e);
  if (!finger || e.pointerId !== finger.id) return;
  const k = scale() * 1.25;
  target.x = clamp(target.x + (e.clientX - finger.x) * k, SHIELD, W - SHIELD);
  target.y = clamp(target.y + (e.clientY - finger.y) * k, SHIELD, H - SHIELD);
  finger.x = e.clientX; finger.y = e.clientY;
});
for (const type of ['pointerup', 'pointercancel'])
  stage.addEventListener(type, e => { if (finger && finger.id === e.pointerId) finger = null; });

addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === 'p' || k === 'escape') return state === 'pause' ? resume() : pause();
  if (k.startsWith('arrow')) e.preventDefault();
  keys.add(k);
});
addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('resize', resize);

document.querySelectorAll('.play').forEach(b => b.addEventListener('click', play));
$('#resume').addEventListener('click', resume);
$('#pauseBtn').addEventListener('click', pause);
document.querySelectorAll('.mute').forEach(b => b.addEventListener('click', () => {
  muted = !muted;
  document.querySelectorAll('.mute').forEach(m => m.textContent = 'Sound: ' + (muted ? 'off' : 'on'));
}));

resize(); reset(); show('start');
requestAnimationFrame(frame);
})();
