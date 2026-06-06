/**
 * game.js — Core game logic for AIM//LAB
 * Handles: state machine, target lifecycle, scoring, HUD, particles, persistence
 */

/* ─────────────────────────────────────────────────────────────
   1. DIFFICULTY DEFINITIONS
   ───────────────────────────────────────────────────────────── */
const DIFFICULTIES = {
  easy:   { label: 'RECRUIT',   minR: 38, maxR: 56, lifetime: 3000,  gameDuration: 30, baseScore: 100 },
  medium: { label: 'OPERATIVE', minR: 26, maxR: 40, lifetime: 2000,  gameDuration: 45, baseScore: 150 },
  hard:   { label: 'ELITE',     minR: 16, maxR: 28, lifetime: 1200,  gameDuration: 60, baseScore: 220 },
  insane: { label: 'APEX',      minR: 10, maxR: 18, lifetime: 800,   gameDuration: 60, baseScore: 350 },
};

const MAX_TARGETS      = 5;   // max simultaneous targets on screen
const SPAWN_INTERVAL   = 650; // ms between spawn attempts
const STREAK_THRESHOLD = 5;   // hits-in-a-row before bonus fanfare
const LS_KEY           = 'aimlab_scores_v2';

/* ─────────────────────────────────────────────────────────────
   2. STATE
   ───────────────────────────────────────────────────────────── */
let state = {
  screen:        'menu',   // 'menu' | 'game' | 'results'
  difficulty:    'medium',
  running:       false,
  paused:        false,
  timeLeft:      0,
  score:         0,
  hits:          0,
  misses:        0,
  streak:        0,
  bestStreak:    0,
  reactionTimes: [],       // ms for each hit
  targets:       [],       // active target objects
  spawnTimer:    null,
  countdownTimer:null,
  lastTimestamp: 0,
};

/* ─────────────────────────────────────────────────────────────
   3. DOM REFS
   ───────────────────────────────────────────────────────────── */
const $ = id => document.getElementById(id);

const screens   = { menu: $('screen-menu'), game: $('screen-game'), results: $('screen-results') };
const arena     = $('arena');
const crosshair = $('crosshair');
const fxCanvas  = $('fxCanvas');
const fxCtx     = fxCanvas.getContext('2d');

// HUD
const hudScore    = $('hudScore');
const hudStreak   = $('hudStreak');
const hudTimer    = $('hudTimer');
const hudAccuracy = $('hudAccuracy');
const hudReact    = $('hudReact');
const timerBar    = $('timerBar');

// Results
const rScore    = $('rScore');
const rAccuracy = $('rAccuracy');
const rHits     = $('rHits');
const rMisses   = $('rMisses');
const rReact    = $('rReact');
const rStreak   = $('rStreak');
const resultsNewRecord = $('resultsNewRecord');

/* ─────────────────────────────────────────────────────────────
   4. SCREEN MANAGEMENT
   ───────────────────────────────────────────────────────────── */
function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.remove('active'));
  screens[name].classList.add('active');
  state.screen = name;
}

/* ─────────────────────────────────────────────────────────────
   5. MENU LOGIC
   ───────────────────────────────────────────────────────────── */

// Difficulty selector
document.querySelectorAll('.diff-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.difficulty = btn.dataset.diff;
    SoundEngine.playClick();
  });
});

// Sound toggle
const soundToggle = $('soundToggle');
soundToggle.addEventListener('click', () => {
  const on = !SoundEngine.isEnabled();
  SoundEngine.setEnabled(on);
  soundToggle.innerHTML = `<span class="toggle-icon">${on ? '🔊' : '🔇'}</span> SOUND: ${on ? 'ON' : 'OFF'}`;
  soundToggle.classList.toggle('muted', !on);
  SoundEngine.playClick();
});

// Start
$('startBtn').addEventListener('click', () => {
  SoundEngine.playClick();
  startGame();
});

// Pause / quit / resume
$('pauseBtn').addEventListener('click', togglePause);
$('quitBtn').addEventListener('click', quitGame);
$('resumeBtn').addEventListener('click', togglePause);
$('pauseQuitBtn').addEventListener('click', quitGame);

// Results actions
$('retryBtn').addEventListener('click', () => { SoundEngine.playClick(); startGame(); });
$('menuBtn').addEventListener('click', () => { SoundEngine.playClick(); showScreen('menu'); renderHiscores(); });

// Keyboard shortcuts
document.addEventListener('keydown', e => {
  if (e.key === 'p' || e.key === 'P') { if (state.screen === 'game') togglePause(); }
  if (e.key === 'Escape') {
    if (state.screen === 'game') {
      if (state.paused) togglePause();
      else quitGame();
    }
  }
  if (e.key === 'r' || e.key === 'R') {
    if (state.screen === 'results') { SoundEngine.playClick(); startGame(); }
  }
});

/* ─────────────────────────────────────────────────────────────
   6. CUSTOM CURSOR — animated pixel rocket with trail
   ───────────────────────────────────────────────────────────── */
const cursorCanvas = document.createElement('canvas');
cursorCanvas.style.cssText = 'position:fixed;top:0;left:0;pointer-events:none;z-index:9998;';
document.body.appendChild(cursorCanvas);
const cc = cursorCanvas.getContext('2d');

// Hide the old #crosshair div entirely
crosshair.style.display = 'none';

let cur = { x: -100, y: -100, px: -100, py: -100, angle: 0, targetAngle: 0,
            clicking: false, clickPop: 0, trail: [] };

function resizeCursorCanvas() {
  cursorCanvas.width  = window.innerWidth;
  cursorCanvas.height = window.innerHeight;
}
resizeCursorCanvas();
window.addEventListener('resize', resizeCursorCanvas);

document.addEventListener('mousemove', e => {
  const dx = e.clientX - cur.x;
  const dy = e.clientY - cur.y;
  if (Math.abs(dx) + Math.abs(dy) > 2) {
    cur.targetAngle = Math.atan2(dy, dx) + Math.PI / 2; // tip points in travel direction
  }
  cur.px = cur.x; cur.py = cur.y;
  cur.x = e.clientX; cur.y = e.clientY;

  // Push trail point
  cur.trail.push({ x: cur.x, y: cur.y, life: 1.0, angle: cur.angle });
  if (cur.trail.length > 18) cur.trail.shift();
});

document.addEventListener('mousedown', () => { cur.clicking = true;  cur.clickPop = 1; });
document.addEventListener('mouseup',   () => { cur.clicking = false; });

// Draw a pixel-art style crosshair / rocket ship
function drawCursor(x, y, angle, clickPop, onTarget) {
  cc.save();
  cc.translate(x, y);
  cc.rotate(angle);

  const scale = 1 + clickPop * 0.4;
  cc.scale(scale, scale);

  const col  = onTarget ? '#ffe000' : '#ff2d78';
  const col2 = onTarget ? '#ff9900' : '#00e5ff';
  const glow = onTarget ? 'rgba(255,224,0,0.6)' : 'rgba(255,45,120,0.6)';

  // Outer glow ring
  cc.shadowColor = glow;
  cc.shadowBlur  = 12 + clickPop * 8;

  // === Pixel rocket body ===
  // Draw as filled pixel blocks for 8-bit feel
  const px = 3; // pixel size

  const pixels = [
    // [col, gridX, gridY]  — grid centered at 0,0, tip pointing up (negative Y)
    [col,  0, -5], // nose tip
    [col, -1, -4], [col, 0, -4], [col, 1, -4],
    [col, -1, -3], [col, 0, -3], [col, 1, -3],
    [col, -2, -2], [col, -1, -2], [col, 0, -2], [col, 1, -2], [col, 2, -2],
    [col, -2, -1], [col, -1, -1], [col, 0, -1], [col, 1, -1], [col, 2, -1],
    [col, -1,  0], [col, 0,  0], [col, 1,  0],
    // wings
    [col2, -3,  1], [col2, -2,  1], [col, -1,  1], [col, 0, 1], [col, 1, 1], [col2, 2, 1], [col2, 3, 1],
    [col2, -3,  2], [col2, -2,  2], [col, -1,  2], [col, 0, 2], [col, 1, 2], [col2, 2, 2], [col2, 3, 2],
    // engine exhaust
    [col,  -1, 3], [col, 0, 3], [col, 1, 3],
  ];

  pixels.forEach(([c, gx, gy]) => {
    cc.fillStyle = c;
    cc.fillRect(gx * px - px/2, gy * px - px/2, px, px);
  });

  // Crosshair lines (outside the ship)
  cc.shadowBlur = 6;
  cc.strokeStyle = col;
  cc.lineWidth = 1.5;
  const gap = 10, len = 7;
  // top
  cc.beginPath(); cc.moveTo(0, -gap - len); cc.lineTo(0, -gap); cc.stroke();
  // bottom
  cc.beginPath(); cc.moveTo(0,  gap + len); cc.lineTo(0,  gap); cc.stroke();
  // left
  cc.beginPath(); cc.moveTo(-gap - len, 0); cc.lineTo(-gap, 0); cc.stroke();
  // right
  cc.beginPath(); cc.moveTo( gap + len, 0); cc.lineTo( gap, 0); cc.stroke();

  cc.restore();
}

// Cursor animation loop
let curAnimRunning = false;
function cursorLoop() {
  curAnimRunning = true;
  cc.clearRect(0, 0, cursorCanvas.width, cursorCanvas.height);

  // Smooth angle interpolation
  let da = cur.targetAngle - cur.angle;
  while (da >  Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  cur.angle += da * 0.18;

  // Click pop decay
  cur.clickPop *= 0.75;

  // Draw exhaust trail
  cur.trail.forEach((pt, i) => {
    pt.life -= 0.06;
    if (pt.life <= 0) return;
    const t = i / cur.trail.length;
    const sz = (2 + t * 3) * pt.life;
    // alternate yellow / pink pixels for rocket exhaust
    const hue = i % 2 === 0 ? '#ffe000' : '#ff6600';
    cc.save();
    cc.globalAlpha = pt.life * 0.55;
    cc.fillStyle = hue;
    cc.shadowColor = hue;
    cc.shadowBlur = 4;
    // pixel-sized exhaust block
    cc.fillRect(pt.x - sz/2, pt.y - sz/2, Math.max(2, sz), Math.max(2, sz));
    cc.restore();
  });
  cur.trail = cur.trail.filter(p => p.life > 0);

  // Check if hovering over a target
  const onTarget = document.elementFromPoint(cur.x, cur.y)?.classList.contains('target');

  // Draw main cursor
  drawCursor(cur.x, cur.y, cur.angle, cur.clickPop, onTarget);

  requestAnimationFrame(cursorLoop);
}
cursorLoop();

/* ─────────────────────────────────────────────────────────────
   7. GAME START / STOP
   ───────────────────────────────────────────────────────────── */
function startGame() {
  const diff = DIFFICULTIES[state.difficulty];

  // Reset state
  Object.assign(state, {
    running:       true,
    paused:        false,
    timeLeft:      diff.gameDuration,
    score:         0,
    hits:          0,
    misses:        0,
    streak:        0,
    bestStreak:    0,
    reactionTimes: [],
    targets:       [],
  });

  // Clear arena
  arena.querySelectorAll('.target').forEach(t => t.remove());

  showScreen('game');
  $('pauseOverlay').style.display = 'none';

  updateHUD();
  resizeFxCanvas();
  startSpawnLoop();
  startCountdown();
}

function endGame() {
  state.running = false;
  clearInterval(state.spawnTimer);
  clearInterval(state.countdownTimer);

  // Remove all targets
  state.targets.forEach(t => { if (t.el && t.el.parentNode) t.el.remove(); if (t.timer) clearTimeout(t.timer); });
  state.targets = [];

  SoundEngine.playEnd();

  // Save score
  const isRecord = saveScore();

  // Show results
  showResults(isRecord);
}

function quitGame() {
  SoundEngine.playClick();
  state.running = false;
  clearInterval(state.spawnTimer);
  clearInterval(state.countdownTimer);
  state.targets.forEach(t => { if (t.el && t.el.parentNode) t.el.remove(); if (t.timer) clearTimeout(t.timer); });
  state.targets = [];
  showScreen('menu');
  renderHiscores();
}

/* ─────────────────────────────────────────────────────────────
   8. PAUSE
   ───────────────────────────────────────────────────────────── */
function togglePause() {
  if (!state.running) return;
  state.paused = !state.paused;
  SoundEngine.playClick();
  $('pauseOverlay').style.display = state.paused ? 'flex' : 'none';

  if (state.paused) {
    clearInterval(state.spawnTimer);
    clearInterval(state.countdownTimer);
    // Freeze shrinking targets by recording paused time
    state.targets.forEach(t => {
      if (t.timer) { clearTimeout(t.timer); t.timer = null; }
      t.pausedAt = Date.now();
    });
  } else {
    // Restore remaining lifetime for each target
    state.targets.forEach(t => {
      const elapsed = Date.now() - t.pausedAt;
      t.expiry += elapsed;
      const remaining = t.expiry - Date.now();
      if (remaining > 0) {
        t.el.style.setProperty('--shrink-dur', remaining + 'ms');
        t.el.classList.remove('shrinking');
        void t.el.offsetWidth; // reflow
        t.el.classList.add('shrinking');
        t.timer = setTimeout(() => expireTarget(t), remaining);
      } else {
        expireTarget(t);
      }
    });
    startSpawnLoop();
    startCountdown();
  }
}

/* ─────────────────────────────────────────────────────────────
   9. COUNTDOWN
   ───────────────────────────────────────────────────────────── */
function startCountdown() {
  const diff = DIFFICULTIES[state.difficulty];
  const totalTime = diff.gameDuration;

  state.countdownTimer = setInterval(() => {
    if (!state.running || state.paused) return;
    state.timeLeft = Math.max(0, state.timeLeft - 1);
    updateTimerHUD(totalTime);

    // Beeps in last 5 seconds
    if (state.timeLeft <= 5 && state.timeLeft > 0) {
      SoundEngine.playBeep(state.timeLeft <= 3 ? 660 : 440);
    }
    if (state.timeLeft <= 0) endGame();
  }, 1000);
}

function updateTimerHUD(totalTime) {
  hudTimer.textContent = state.timeLeft;
  const pct = (state.timeLeft / totalTime) * 100;
  timerBar.style.width = pct + '%';

  const warn   = state.timeLeft <= 10;
  const danger = state.timeLeft <= 5;
  hudTimer.classList.toggle('warn',   warn && !danger);
  hudTimer.classList.toggle('danger', danger);
  timerBar.classList.toggle('warn',   warn && !danger);
  timerBar.classList.toggle('danger', danger);
}

/* ─────────────────────────────────────────────────────────────
   10. TARGET SPAWNING
   ───────────────────────────────────────────────────────────── */
function startSpawnLoop() {
  clearInterval(state.spawnTimer);
  spawnIfNeeded(); // immediate first spawn
  state.spawnTimer = setInterval(spawnIfNeeded, SPAWN_INTERVAL);
}

function spawnIfNeeded() {
  if (!state.running || state.paused) return;
  if (state.targets.length >= MAX_TARGETS) return;

  const diff = DIFFICULTIES[state.difficulty];
  const radius = randInt(diff.minR, diff.maxR);
  const pad    = radius + 8;
  const arenaRect = arena.getBoundingClientRect();
  const hudH = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--hud-h')) || 64;

  // Avoid spawning under HUD
  const x = randInt(pad, arenaRect.width  - pad);
  const y = randInt(pad, arenaRect.height - pad - 10);

  const el = document.createElement('div');
  el.className = 'target';
  const size = radius * 2 + 'px';
  el.style.cssText = `left:${x}px; top:${y}px; width:${size}; height:${size}; --shrink-dur:${diff.lifetime}ms`;

  arena.appendChild(el);

  // Step 1: pop-in animation (120ms)
  void el.offsetWidth;
  el.classList.add('spawning');

  // Step 2: after pop-in, switch to shrink animation
  setTimeout(() => {
    if (el.parentNode) {
      el.classList.remove('spawning');
      void el.offsetWidth;
      el.classList.add('shrinking');
    }
  }, 120);

  const spawnTime = Date.now();
  const expiry    = spawnTime + diff.lifetime + 120; // +120ms for spawn animation

  const target = { el, x, y, radius, spawnTime, expiry, timer: null };
  target.timer = setTimeout(() => expireTarget(target), diff.lifetime + 120);
  state.targets.push(target);

  // Click handler
  el.addEventListener('mousedown', e => {
    e.stopPropagation();
    hitTarget(target, e.clientX, e.clientY);
  });

  SoundEngine.playSpawn();
}

/* ─────────────────────────────────────────────────────────────
   11. HIT & MISS LOGIC
   ───────────────────────────────────────────────────────────── */
function hitTarget(target, cx, cy) {
  if (!state.running || state.paused) return;
  removeTarget(target);

  const reactionMs = Date.now() - target.spawnTime;
  state.reactionTimes.push(reactionMs);

  state.hits++;
  state.streak++;
  if (state.streak > state.bestStreak) state.bestStreak = state.streak;

  // Score: base × speed bonus × streak multiplier
  const diff      = DIFFICULTIES[state.difficulty];
  const speedBonusFactor = Math.max(0.5, 1 - (reactionMs / diff.lifetime) * 0.5);
  const streakMult = 1 + Math.floor(state.streak / 5) * 0.25;
  const gained    = Math.round(diff.baseScore * speedBonusFactor * streakMult);
  state.score    += gained;

  // Streak milestone
  if (state.streak > 0 && state.streak % STREAK_THRESHOLD === 0) {
    SoundEngine.playStreak();
    spawnFloatingText(cx, cy, `×${streakMult.toFixed(2)} STREAK!`, 'bonus');
  } else {
    SoundEngine.playHit(state.streak);
    spawnFloatingText(cx, cy, `+${gained}`, '');
  }

  spawnParticles(cx, cy, '#39ff8f');
  updateHUD();
}

// Miss: clicking the arena background
arena.addEventListener('mousedown', e => {
  if (e.target !== arena) return;
  if (!state.running || state.paused) return;

  state.misses++;
  state.streak = 0;
  SoundEngine.playMiss();
  spawnFloatingText(e.clientX, e.clientY - arena.getBoundingClientRect().top, 'MISS', 'miss');
  flashMiss();
  updateHUD();
});

function expireTarget(target) {
  if (!state.running) return;
  if (!state.targets.includes(target)) return;
  removeTarget(target);
  state.misses++;
  state.streak = 0;
  SoundEngine.playExpire();
  updateHUD();
}

function removeTarget(target) {
  clearTimeout(target.timer);
  target.timer = null;
  if (target.el && target.el.parentNode) target.el.remove();
  state.targets = state.targets.filter(t => t !== target);
}

/* ─────────────────────────────────────────────────────────────
   12. HUD UPDATE
   ───────────────────────────────────────────────────────────── */
function updateHUD() {
  hudScore.textContent  = state.score.toLocaleString();
  hudStreak.textContent = state.streak;
  hudStreak.style.color = state.streak >= 5
    ? `hsl(${45 + state.streak * 2}, 100%, 65%)`
    : '';

  const total = state.hits + state.misses;
  const acc   = total > 0 ? Math.round((state.hits / total) * 100) : null;
  hudAccuracy.textContent = acc !== null ? acc + '%' : '–';

  const avgReact = avgMs(state.reactionTimes);
  hudReact.textContent = avgReact !== null ? avgReact + 'ms' : '–';
}

/* ─────────────────────────────────────────────────────────────
   13. RESULTS
   ───────────────────────────────────────────────────────────── */
function showResults(isRecord) {
  const total  = state.hits + state.misses;
  const acc    = total > 0 ? Math.round((state.hits / total) * 100) : 0;
  const avgR   = avgMs(state.reactionTimes);

  rScore.textContent    = state.score.toLocaleString();
  rAccuracy.textContent = acc + '%';
  rHits.textContent     = state.hits;
  rMisses.textContent   = state.misses;
  rReact.textContent    = avgR !== null ? avgR + ' ms' : '–';
  rStreak.textContent   = state.bestStreak;

  resultsNewRecord.style.display = isRecord ? 'block' : 'none';

  showScreen('results');
}

/* ─────────────────────────────────────────────────────────────
   14. LOCAL STORAGE HIGH SCORES
   ───────────────────────────────────────────────────────────── */
function loadScores() {
  try { return JSON.parse(localStorage.getItem(LS_KEY)) || []; }
  catch { return []; }
}

function saveScore() {
  const scores = loadScores();
  const total  = state.hits + state.misses;
  const acc    = total > 0 ? Math.round((state.hits / total) * 100) : 0;
  const entry  = {
    score:      state.score,
    diff:       state.difficulty,
    diffLabel:  DIFFICULTIES[state.difficulty].label,
    accuracy:   acc,
    avgReact:   avgMs(state.reactionTimes),
    date:       new Date().toLocaleDateString(),
  };
  scores.push(entry);
  scores.sort((a, b) => b.score - a.score);
  const top = scores.slice(0, 10); // keep top 10
  localStorage.setItem(LS_KEY, JSON.stringify(top));

  // Is this a new #1 for this difficulty?
  const prev = scores.filter(s => s.diff === state.difficulty && s.score > state.score);
  return prev.length === 0;
}

function renderHiscores() {
  const table  = $('hiscoreTable');
  const scores = loadScores();

  if (scores.length === 0) {
    table.innerHTML = '<div class="hiscore-empty">NO RECORDS YET — COMPLETE A SESSION</div>';
    return;
  }

  const medals = ['gold', 'silver', 'bronze'];
  table.innerHTML = scores.slice(0, 8).map((s, i) => `
    <div class="hiscore-row ${medals[i] || ''}">
      <span class="hiscore-rank">${i + 1}</span>
      <span class="hiscore-diff">${s.diffLabel}</span>
      <span class="hiscore-score">${s.score.toLocaleString()}</span>
      <span class="hiscore-acc">${s.accuracy}%</span>
      <span class="hiscore-date">${s.date}</span>
    </div>
  `).join('');
}

/* ─────────────────────────────────────────────────────────────
   15. PARTICLE FX (canvas)
   ───────────────────────────────────────────────────────────── */
let particles = [];

function resizeFxCanvas() {
  fxCanvas.width  = window.innerWidth;
  fxCanvas.height = window.innerHeight;
}
window.addEventListener('resize', resizeFxCanvas);
resizeFxCanvas();

function spawnParticles(x, y, color) {
  const count = 10 + Math.floor(Math.random() * 6);
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 1.5 + Math.random() * 4;
    particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1,
      decay: 0.04 + Math.random() * 0.04,
      size: 2 + Math.random() * 3,
      color,
    });
  }
  if (!fxRunning) requestAnimationFrame(fxLoop);
}

let fxRunning = false;
function fxLoop() {
  if (particles.length === 0) { fxRunning = false; fxCtx.clearRect(0,0,fxCanvas.width,fxCanvas.height); return; }
  fxRunning = true;
  fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
  particles = particles.filter(p => {
    p.x += p.vx; p.y += p.vy;
    p.vy += 0.12; // gravity
    p.life -= p.decay;
    if (p.life <= 0) return false;
    fxCtx.globalAlpha = p.life;
    fxCtx.fillStyle   = p.color;
    fxCtx.beginPath();
    fxCtx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
    fxCtx.fill();
    return true;
  });
  fxCtx.globalAlpha = 1;
  requestAnimationFrame(fxLoop);
}

/* ─────────────────────────────────────────────────────────────
   16. FLOATING SCORE TEXT
   ───────────────────────────────────────────────────────────── */
function spawnFloatingText(x, y, text, cls) {
  // Adjust y to be relative to arena
  const arenaTop = arena.getBoundingClientRect().top;
  const pop = document.createElement('div');
  pop.className = 'score-pop' + (cls ? ' ' + cls : '');
  pop.textContent = text;
  pop.style.left = x + 'px';
  pop.style.top  = (y - arenaTop) + 'px';
  arena.appendChild(pop);
  pop.addEventListener('animationend', () => pop.remove());
}

/* ─────────────────────────────────────────────────────────────
   17. MISS FLASH
   ───────────────────────────────────────────────────────────── */
function flashMiss() {
  const el = document.createElement('div');
  el.className = 'miss-flash';
  document.body.appendChild(el);
  el.addEventListener('animationend', () => el.remove());
}

/* ─────────────────────────────────────────────────────────────
   18. UTILITIES
   ───────────────────────────────────────────────────────────── */
function randInt(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function avgMs(arr) {
  if (!arr.length) return null;
  return Math.round(arr.reduce((a, b) => a + b, 0) / arr.length);
}

/* ─────────────────────────────────────────────────────────────
   19. INIT
   ───────────────────────────────────────────────────────────── */
showScreen('menu');
renderHiscores();
