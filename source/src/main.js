// Living Great Wave: entry point. Owns the clock, the camera, input and the page UI, and joins
// the sea to the two ways of playing it: the tale (story.js) and the endless sea.

import { clamp, damp, m4, mix, smoothstep, cameraBasis } from './math.js';
import { Sea, setSeaScale } from './waves.js';
import { Renderer, MAX_BOATS } from './renderer.js';
import { Boat, placeFishermen } from './boat.js';
import { TIERS, TIER_ORDER, Governor, guessTier, loadSetting, saveSetting } from './quality.js';
import { VIEWS, VIEW_TIME, FLY_SECONDS, FLY_START, PRINT_VIEW, viewCamera, viewBoat, flyCamera, waveToWorld, viewAnchor } from './views.js';
import { Soundscape } from './audio.js';
import { Weather } from './weather.js';
import { Life } from './life.js';
import { Album, VIEWS36, composeSheet } from './album.js';
import { Story } from './story.js';
import { VILLAGE, PLACES, collide, shelter, world } from './shore.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const RAD = Math.PI / 180;

const canvas = $('view');
const sea = new Sea();
const boat = new Boat();
const governor = new Governor();
const audio = new Soundscape();
const weather = new Weather();
const life = new Life();
const album = new Album();

const S = {
  mode: 'title',       // title | intro | play | view | fly
  time: VIEW_TIME - 6, // sea clock, seconds
  frozen: false,
  camMode: 'helm',     // helm | chase
  look: { yaw: 0, pitch: 0 },
  view: 0,
  fly: null,           // { wall0, bench, frames: [] }
  intro: null,         // { t, held }
  setting: params.get('quality') || loadSetting(),
  tierName: 'high',
  noUpUntil: 0,
  stats: params.has('stats'),
  capture: params.has('capture'),
  keys: new Set(),
  touch: { thrust: 0, turn: 0 },
  frames: 0,
  sheet: false, albumOpen: false,
  gate: 0,             // 0..1: how far the great waves open for the boat (eases in at the start)
  camFrom: null, camBlend: 1, lastDesc: null,
  wantPrint: false, lastSheet: null,
  gateTime: -99,       // when the boat last passed a torii
  played: 0,           // seconds at the helm, for the few hints
  hint: 0,
  rideBest: 0, wasRiding: 0,
  sprayClock: 0,
  skipGov: 0,
  storyMode: false,    // the tale, or the endless sea
  spot: null,          // a free camera, for composing pictures of the coast
};

let renderer;

// ---------------------------------------------------------------------------------------------
// Quality
// ---------------------------------------------------------------------------------------------
function applySetting(setting) {
  S.setting = TIERS[setting] ? setting : 'auto';
  S.tierName = S.setting === 'auto' ? guessTier() : S.setting;
  renderer.setTier(TIERS[S.tierName]);
  governor.reset(TIERS[S.tierName].maxScale);
  for (const b of document.querySelectorAll('[data-quality]')) b.classList.toggle('on', b.dataset.quality === S.setting);
}
function stepTier(dir) {
  const i = TIER_ORDER.indexOf(S.tierName) + dir;
  if (i < 0 || i >= TIER_ORDER.length) return;
  S.tierName = TIER_ORDER[i];
  renderer.setTier(TIERS[S.tierName]);
  governor.reset(dir > 0 ? TIERS[S.tierName].minScale + 0.2 : TIERS[S.tierName].maxScale);
}

// ---------------------------------------------------------------------------------------------
// Camera. Cameras are described as { pos, yaw, pitch, roll, fov } so they can be blended, with an
// optional aspect of their own and a crop: a sub-rectangle of the camera's own picture that fills
// the screen ([offset x, offset y, scale x, scale y] in NDC). The wall print is one camera's
// picture; cropping that same camera is how the sea and the print register exactly.
// ---------------------------------------------------------------------------------------------
const NO_CROP = [0, 0, 1, 1];
function buildCamera(d, screenAspect = canvas.width / canvas.height) {
  const b = cameraBasis(d.yaw, d.pitch, d.roll);
  const aspect = d.aspect || screenAspect;
  const view = m4.view(b.right, b.up, b.fwd, d.pos);
  const proj = m4.perspective(d.fov, aspect, 0.2);
  const vp = m4.multiply(proj, view);
  const crop = d.crop || NO_CROP;
  if (d.crop) {
    for (let c = 0; c < 4; c++) {
      vp[c * 4] = crop[2] * vp[c * 4] + crop[0] * vp[c * 4 + 3];
      vp[c * 4 + 1] = crop[3] * vp[c * 4 + 1] + crop[1] * vp[c * 4 + 3];
    }
  }
  return { pos: d.pos, right: b.right, up: b.up, fwd: b.fwd, fovY: d.fov, aspect, viewProj: vp, crop };
}
function blendCam(a, b, k) {
  let dy = b.yaw - a.yaw;
  dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
  const screen = canvas.width / canvas.height;
  const ca = a.crop || NO_CROP, cb = b.crop || NO_CROP;
  return {
    pos: [mix(a.pos[0], b.pos[0], k), mix(a.pos[1], b.pos[1], k), mix(a.pos[2], b.pos[2], k)],
    yaw: a.yaw + dy * k, pitch: mix(a.pitch, b.pitch, k), roll: mix(a.roll, b.roll, k), fov: mix(a.fov, b.fov, k),
    aspect: a.aspect || b.aspect ? mix(a.aspect || screen, b.aspect || screen, k) : undefined,
    crop: a.crop || b.crop ? ca.map((v, i) => mix(v, cb[i], k)) : undefined,
  };
}
const ease = (x) => { const t = clamp(x, 0, 1); return t * t * t * (t * (t * 6 - 15) + 10); };

const chase = { pos: null };
function helmDesc(fov) {
  const yaw = boat.heading + S.look.yaw;
  const c = Math.cos(S.look.yaw), s = Math.sin(S.look.yaw);
  // the eye takes part of the hull's motion: enough to feel the sea, the carving turns, and crest
  // impacts through the planks, without ever feeling seasick
  const speedFrac = clamp(Math.abs(boat.speed) / 11, 0, 1);
  const pitch = S.look.pitch + 0.45 * (boat.pitch * c - boat.roll * s) - 0.015 * boat.impact;
  const roll = 0.45 * (boat.roll * c + boat.pitch * s)
    + 0.038 * boat.turn * speedFrac
    + 0.008 * boat.surf * Math.sin(S.time * 24);
  const pos = boat.helm();
  pos[1] -= 0.08 * boat.impact;
  return { pos, yaw, pitch: clamp(pitch, -1.45, 1.45), roll, fov: fov + 0.045 * boat.dropIn };
}
function chaseDesc(dt, fov, snap) {
  const yaw = boat.heading + S.look.yaw;
  // on a ride the camera closes up and climbs, so the face of the wave does not swallow it
  const back = 16 - 4 * boat.surf, up = 4.6 + 2.2 * boat.surf - S.look.pitch * 9;
  const want = [boat.x - Math.sin(yaw) * back, boat.y + up, boat.z + Math.cos(yaw) * back];
  want[1] = Math.max(want[1], sea.height(want[0], want[2]) + 3.4);
  const target = boat.point([4, 3.4, 0]);
  // never let a wall of water stand between the eye and the boat: rise until the view clears it
  let clear = want[1];
  for (let f = 0.25; f < 0.96; f += 0.14) {
    const h = sea.height(mix(target[0], want[0], f), mix(target[2], want[2], f)) + 0.8;
    clear = Math.max(clear, target[1] + (h - target[1]) / f);
  }
  want[1] = Math.min(clear, want[1] + 22);
  if (snap || !chase.pos) chase.pos = want;
  const k = damp(3.2, dt);
  chase.pos = chase.pos.map((v, i) => mix(v, want[i], k));
  // (and however the easing lags, it never goes under)
  chase.pos[1] = Math.max(chase.pos[1], sea.height(chase.pos[0], chase.pos[2]) + 2.2);
  // nor does it brush a torii post, which would fill half the picture with one flat red
  for (const g of life.torii) {
    if (g.dist > 40) continue;
    for (const s of [-1, 1]) {
      const ox = chase.pos[0] - (g.x + s * 6.74), oz = chase.pos[2] - g.z, d = Math.hypot(ox, oz);
      if (d > 5 || d < 0.01) continue;
      const k = (5 - (5 - d) * 0.3) / d;
      chase.pos[0] = g.x + s * 6.74 + ox * k; chase.pos[2] = g.z + oz * k;
    }
  }
  const d = [target[0] - chase.pos[0], target[1] - chase.pos[1], target[2] - chase.pos[2]];
  return { pos: chase.pos, yaw: Math.atan2(d[0], -d[2]), pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])), roll: 0, fov };
}
function playDesc(dt) {
  // the eye opens with speed, jumps as a wave takes the keel, and breathes with a hard stroke
  const kick = 8 * boat.surf + 3 * clamp(Math.abs(boat.speed) / 14, 0, 1) + 5.5 * Math.sin(Math.PI * clamp(boat.dropIn || 0, 0, 1))
    + (S.keys.has('shift') ? 1.3 * (boat.strokePull || 0) : 0);
  const close = story.active || story.epilogue ? story.zoom : 0; // the eye closes in on someone speaking from the shore
  const near = story.closeFov || 30;
  return S.camMode === 'helm' ? helmDesc(mix(62 + kick, near, close) * RAD) : chaseDesc(dt, mix(56 + kick, near + 4, close) * RAD, false);
}

// ---------------------------------------------------------------------------------------------
// The painting on the wall, and the way into it
// ---------------------------------------------------------------------------------------------
const FUJI_ON_SHEET = [0.637, 0.652]; // where Fuji's summit sits on the print
const FUJI_EL = 0.088;                // and its elevation in the world, radians
// (the sheet has swollen past the screen's edges before the sea begins to wash across it)
const HIDDEN = new Float32Array(16); // a model matrix that draws nothing
const gonzaTint = [0, 0, 0];
const INTRO = { zoom: 2.9, warp: [0.3, 2.6], dissolve: [2.6, 5.3], fly: [5.1, 11.6], total: 11.6 };
let slotRect = [0.5, 0.5, 0.3, 0.3];

function measureSlot() {
  const r = $('print-slot').getBoundingClientRect();
  const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
  if (r.width > 4) slotRect = [(r.left + r.width / 2) / w, (r.top + r.height / 2) / h, r.width / 2 / w, r.height / 2 / h];
}

/** The print's rectangle on screen as it swells from the wall to a close view of the hollow. */
function printRect(e) {
  const as = (canvas.clientWidth || innerWidth) / (canvas.clientHeight || innerHeight), ap = renderer.printAspect;
  const cover = as > ap ? [0.5, (0.5 * as) / ap] : [(0.5 * ap) / as, 0.5];
  const Z = PRINT_VIEW.zoom;
  const fx = FUJI_ON_SHEET[0] * 2 - 1, fy = FUJI_ON_SHEET[1] * 2 - 1;
  const from = [slotRect[0] + fx * slotRect[2], slotRect[1] + fy * slotRect[3]];
  const hw = slotRect[2] * Math.pow((cover[0] * Z) / slotRect[2], e), hh = slotRect[3] * Math.pow((cover[1] * Z) / slotRect[3], e);
  const Fs = [mix(from[0], PRINT_VIEW.fuji[0], e), mix(from[1], PRINT_VIEW.fuji[1], e)];
  return { rect: [Fs[0] - fx * hw, Fs[1] - fy * hh, hw, hh], Fs, widen: (cover[0] * Z) / hw };
}

// The sea is held at PRINT_TIME while the print hangs on the wall, and the sheet camera frames it
// as Hokusai did: the way in starts from the print and the tale ends in it.
const PRINT_TIME = VIEW_TIME - 3.7;
const SHEET_TAN = 0.36;              // the sheet's vertical half-angle (tangent)
/** Sea time during the way in: held still until the paper begins to give way, then waking. */
function introSea(T) {
  const a = 2.7, b = 4.3;
  if (T <= a) return PRINT_TIME;
  if (T >= b) return PRINT_TIME + T - (a + b) / 2;
  const u = (T - a) / (b - a);
  return PRINT_TIME + (b - a) * (u * u * u - (u * u * u * u) / 2);
}
const ARRIVE = introSea(INTRO.total); // the sea's time when the way in reaches the helm
/** The print's wave raised by k (1: as the sea has it). Mirrored on CPU and GPU through Sea.boost. */
function printBoost(k) {
  if (k <= 1.0005) { if (sea.boost && sea.boost.print) sea.boost = null; return; }
  sea.boost = { cell: viewAnchor().cell, k, want: k, s: 0, print: true };
}
/** The sheet camera: the classic viewpoint, with Fuji where the print has it. */
function sheetCamera(t) {
  const aspect = renderer.printAspect;
  const p = waveToWorld(t, PRINT_VIEW.pos[0], PRINT_VIEW.pos[2]);
  return {
    pos: [p[0], PRINT_VIEW.pos[1], p[1]],
    yaw: -Math.atan((2 * FUJI_ON_SHEET[0] - 1) * SHEET_TAN * aspect),
    pitch: FUJI_EL + Math.atan((2 * FUJI_ON_SHEET[1] - 1) * SHEET_TAN),
    roll: 0, fov: 2 * Math.atan(SHEET_TAN), aspect,
  };
}
/** The camera the paper gives way to: the sheet camera, cropped to wherever the sheet now lies. */
function printCamera(t, e) {
  const r = printRect(e).rect;
  return { ...sheetCamera(t), crop: [2 * r[0] - 1, 1 - 2 * r[1], 2 * r[2], 2 * r[3]] };
}

const story = new Story({
  boat, sea, life, weather, audio,
  place(x, z, heading) {
    applySea();
    sea.update(S.time, x, z, x, z, 1);
    boat.place(sea, x, z, heading);
    chase.pos = null; S.camBlend = 1;
  },
  look(yaw, pitch) { S.look.yaw = yaw; S.look.pitch = pitch; },
  caption(title, sub, hold) { setCaption(title, sub, hold); },
  finale() { intoPrint(); },
});

function setMode(mode) {
  S.mode = mode;
  document.body.classList.toggle('title', mode === 'title');
  document.body.classList.toggle('playing', mode === 'play');
  if (mode !== 'title') document.body.classList.remove('leaving');
}

function showTitle() {
  setMode('title');
  document.body.classList.remove('leaving');
  $('ride').classList.remove('show');
  S.fly = null; S.intro = null; S.frozen = false;
  closeSheets();
  if (document.pointerLockElement) document.exitPointerLock();
  setCaption('');
  story.stop();
  updateTally();
  // the endless sea opens once the story has been told
  const told = story.told;
  $('step').textContent = story.resumable ? 'Continue the story' : 'Step into the painting';
  $('restart-story').hidden = !(story.resumable || told);
  $('restart-story').textContent = told ? 'Tell the story again' : 'Begin the story again';
  $('open-sea').disabled = !told;
  $('open-sea').textContent = told ? 'The endless sea' : 'The endless sea opens when the story is told';
  const sum = story.summary;
  $('told').textContent = told ? `The story is told · ${sum.minutes} minute${sum.minutes === 1 ? '' : 's'} · ${sum.done} of ${sum.of} side stories` : '';
  document.body.classList.toggle('told', told);
  requestAnimationFrame(measureSlot);
}

/**
 * The end of the tale: the moment holds, and under a turned page the eye finds the print's own
 * composition; then the living sea gives way, back into the print on the wall.
 */
function intoPrint() {
  const veil = $('veil');
  veil.classList.add('show');
  audio.event('settle');
  setTimeout(() => {
    story.stop();
    S.storyMode = false; S.spot = null; S.fly = null; S.frozen = false;
    if (document.pointerLockElement) document.exitPointerLock();
    weather.fixed = true;
    weather.set(0.1, 0);
    S.time = PRINT_TIME; // the very moment the print was made from
    const p = waveToWorld(ARRIVE, 92, -24);
    S.introBoat = { x: p[0], z: p[1], heading: -0.1 };
    S.intro = { t: 5.0, held: null, reverse: true };
    setCaption('');
    $('ride').classList.remove('show');
    S.wasRiding = 0;
    setMode('intro');
    document.body.classList.add('title', 'leaving');
    setTimeout(() => veil.classList.remove('show'), 400);
  }, 1300);
}

/** The tale: from the painting if it is new, or straight to where it was left. */
function beginStory(fresh = false) {
  // once the tale is told, the painting opens onto the endless sea
  if (story.told && !fresh) { S.storyMode = false; startIntro(); return; }
  S.storyMode = true;
  if (fresh) story.forget();
  if (!story.resumable) { startIntro(); return; }
  audio.start();
  const veil = $('veil');
  veil.classList.add('show');
  setTimeout(() => {
    S.intro = null; S.fly = null; S.frozen = false; S.spot = null;
    S.time = VIEW_TIME + 20;
    S.camMode = 'helm'; S.camBlend = 1; S.gate = 1;
    setMode('play');
    story.start();
    updateTally();
    setTimeout(() => veil.classList.remove('show'), 500);
  }, 1150);
}

function startIntro(held = null) {
  measureSlot();
  audio.start();
  if (held === null) audio.event('enter');
  S.intro = { t: held ?? 0, held };
  S.fly = null; S.frozen = false;
  // the designed moment arrives as the paper gives way
  S.time = introSea(held ?? 0);
  weather.fixed = false;
  weather.set(0.1, 0);
  // the boat waits where the camera will come down, bow toward Fuji, the wave crossing ahead
  const p = waveToWorld(ARRIVE, 92, -24);
  S.introBoat = { x: p[0], z: p[1], heading: -0.1 };
  // (a voyage of the endless sea is met by a shoal and a gate; the tale places its own)
  if (S.storyMode) { life.extra = []; life.extraTorii = []; } else life.welcome(p[0], p[1]);
  S.look.yaw = -0.5; S.look.pitch = 0.09;
  S.camMode = 'helm'; S.camBlend = 1; S.gate = 0; S.played = 0;
  setMode('intro');
  document.body.classList.add('title', 'leaving');
  setCaption('');
}

/** Ask for the mouse. Browsers refuse without a fresh click; that is fine, a click on the sea asks again. */
function lockPointer() {
  if (S.capture || !canvas.requestPointerLock || document.pointerLockElement) return;
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* refused */ }
}

function enterPlay() {
  S.intro = null;
  printBoost(1);
  setMode('play');
  S.gate = 0;
  lockPointer();
  if (S.storyMode) story.start('prologue');
  else {
    // the endless sea: once the tale is told, the village has a word about the print
    if (story.told) story.startEpilogue();
    setCaption('Living Great Wave', 'W A S D to row and steer · mouse to look');
  }
  updateTally();
}

/** Enter the tale at a given step without the opening (tests, captures, ?story=step). */
function jumpStory(step) {
  S.storyMode = true;
  S.intro = null; S.fly = null; S.frozen = false; S.spot = null;
  S.time = VIEW_TIME + 20;
  S.camMode = 'helm'; S.camBlend = 1; S.gate = 1;
  setMode('play');
  story.start(step || 'wake');
  updateTally();
}

/** Skip the way in (or begin without it): straight to the helm. */
function playNow() {
  if (S.mode === 'title') startIntro(INTRO.total);
  const b = S.introBoat;
  S.time = ARRIVE;
  applySea();
  sea.update(S.time, b.x, b.z, b.x, b.z, 0);
  boat.place(sea, b.x, b.z, b.heading);
  enterPlay();
}

// ---------------------------------------------------------------------------------------------
// Modes
// ---------------------------------------------------------------------------------------------
function setCaption(title, sub = '', hold = 4200) {
  $('caption').innerHTML = title ? `<b>${title}</b>${sub ? `<span>${sub}</span>` : ''}` : '';
  $('caption').classList.toggle('show', !!title);
  clearTimeout(setCaption.timer);
  if (title && S.mode === 'play') setCaption.timer = setTimeout(() => $('caption').classList.remove('show'), hold);
}

function openSheet(on) {
  S.sheet = on;
  document.body.classList.toggle('sheet-open', on);
  $('resume').textContent = S.mode === 'title' ? 'Close' : 'Back to the sea';
  $('to-title').style.display = S.mode === 'title' ? 'none' : '';
  if (on && document.pointerLockElement) document.exitPointerLock();
}
function closeSheets() { openSheet(false); openAlbum(false); $('sheet-view').classList.remove('show'); }

/** In the posed views and the fly-through she is placed afresh each frame, but under way: oars pulling, so that she cuts the water. */
function underWay(stroke) {
  boat.speed = 5.4; boat.rowing = 1; boat.strokePhase = (stroke + 1) % 1;
}

function gotoView(i) {
  const v = VIEWS[i];
  if (!v) return;
  setMode('view');
  story.stop();
  S.spot = null;
  S.view = i;
  S.time = v.time || VIEW_TIME;
  S.frozen = true;
  S.fly = null; S.intro = null;
  weather.fixed = true;
  weather.set(params.has('hour') ? +params.get('hour') : 0.1, params.has('storm') ? +params.get('storm') : 0);
  const b = viewBoat(v, S.time);
  applySea();
  sea.update(S.time, b.x, b.z, b.x, b.z);
  boat.place(sea, b.x, b.z, b.heading);
  if (v.look) { S.look.yaw = v.look[0] * RAD; S.look.pitch = v.look[1] * RAD; }
  if (v.chase) { S.look.yaw = 0; S.look.pitch = 0; chase.pos = null; }
  // plovers keep company with the wave in the posed views
  const f = waveToWorld(S.time, 150, -60);
  life.extra = [{ key: 'view', cx: f[0], cz: f[1], seed: 0.52, size: 9, birds: 18, fixed: true }];
  life.extraTorii = [];
  S.camBlend = 1;
  setCaption(`${i + 1} · ${v.name}`, 'the moment is held · press Space to let it move');
}

function startFly(bench) {
  setMode('fly');
  story.stop();
  S.spot = null;
  S.frozen = false;
  S.time = FLY_START;
  S.intro = null;
  S.fly = { wall0: performance.now(), bench, frames: [], gpu: [] };
  weather.fixed = true;
  closeSheets();
  $('bench').classList.remove('show');
  if (bench) { governor.reset(TIERS[S.tierName].maxScale); }
  setCaption(bench ? 'Benchmark' : 'Fly-through', '60 seconds');
}

/** The fly-through carries its own weather, so every run of the benchmark draws the same thing. */
function flyWeather(u) {
  const sec = u * FLY_SECONDS;
  weather.set(0.14 + 0.86 * u, smoothstep(0.28, 0.4, u) * (1 - smoothstep(0.5, 0.62, u)));
  weather.flash = 0;
  for (const [at, az] of [[19.5, -0.5], [23.2, 0.7], [27.6, 0.1], [31.4, -1.1]]) {
    if (sec >= at && sec < at + 0.5) { weather.flash = 1 - (sec - at) * 2; weather.boltAz = az; weather.boltSeed = at; }
  }
}

function finishFly() {
  const f = S.fly;
  S.fly = null;
  if (f.bench && f.frames.length > 10) {
    const fr = f.frames.slice(5).sort((a, b) => a - b);
    const n = fr.length;
    const q = (p) => fr[Math.min(n - 1, Math.floor(p * n))];
    const mean = fr.reduce((a, b) => a + b, 0) / n;
    const worst = fr.slice(Math.floor(n * 0.99));
    const low1 = 1000 / (worst.reduce((a, b) => a + b, 0) / worst.length);
    const med = q(0.5);
    const res = {
      tier: TIERS[S.tierName].name, resolution: `${renderer.width}x${renderer.height}`, frames: n,
      avgFps: +(1000 / mean).toFixed(1), medianMs: +med.toFixed(2), p95Ms: +q(0.95).toFixed(2), p99Ms: +q(0.99).toFixed(2),
      maxMs: +fr[n - 1].toFixed(2), low1Fps: +low1.toFixed(1), stutters: fr.filter((x) => x > med * 1.8).length,
      gpuMs: f.gpu.length ? +(f.gpu.reduce((a, b) => a + b, 0) / f.gpu.length).toFixed(2) : null,
    };
    window.__lgw.bench = res;
    console.log('[benchmark]', JSON.stringify(res));
    $('bench').innerHTML = `<h3>Benchmark · ${res.tier} · ${res.resolution}</h3>
      <table><tr><td>Average</td><td>${res.avgFps} fps</td></tr>
      <tr><td>1% low</td><td>${res.low1Fps} fps</td></tr>
      <tr><td>Frame time median / p95 / p99</td><td>${res.medianMs} / ${res.p95Ms} / ${res.p99Ms} ms</td></tr>
      <tr><td>Longest frame</td><td>${res.maxMs} ms</td></tr>
      <tr><td>Stutters (&gt;1.8× median)</td><td>${res.stutters} of ${res.frames}</td></tr>
      ${res.gpuMs ? `<tr><td>GPU time</td><td>${res.gpuMs} ms</td></tr>` : ''}</table><p>press any key to close</p>`;
    $('bench').classList.add('show');
  }
  gotoView(0);
  S.frozen = false;
  setCaption('');
}

/** Leave a held viewpoint or the fly-through and take the helm where the boat is. */
function resume() {
  if (S.mode !== 'view' && S.mode !== 'fly') return;
  S.camFrom = S.lastDesc; S.camBlend = S.lastDesc ? 0 : 1;
  setMode('play');
  S.frozen = false;
  S.fly = null;
  S.gate = 0;
  weather.fixed = false;
  life.extra = [];
  setCaption('');
}

// ---------------------------------------------------------------------------------------------
// The album
// ---------------------------------------------------------------------------------------------
function updateTally() {
  $('tally-fish').lastElementChild.textContent = album.catchTotal;
  $('tally-views').textContent = `${album.count} / 36 views`;
  $('album-count').textContent = $('album-count-2').textContent = album.count ? `· ${album.count} of 36` : '';
}
function bump(el) { el.classList.add('bump'); setTimeout(() => el.classList.remove('bump'), 260); }

function openAlbum(on) {
  S.albumOpen = on;
  S.skipGov = 8; // laying out the pages costs a frame or two; that is not the renderer struggling
  document.body.classList.toggle('album-open', on);
  if (!on) return;
  if (document.pointerLockElement) document.exitPointerLock();
  $('album-note').textContent = album.count
    ? `${album.count} of 36 found. Best ride ${album.bestRide.toFixed(0)} s. ${album.catchTotal} bonito landed. Press E at sea to pull a print of what you see.`
    : 'Empty pages, each with a hint. Press E at sea to pull a print of what you see; it is filed under the rarest view it shows.';
  const grid = $('album-grid');
  grid.textContent = '';
  // the pages run from the commonest sight to the rarest
  [...VIEWS36].reverse().forEach((v, i) => {
    const f = album.found[v.id];
    const card = document.createElement('figure');
    card.className = 'card' + (f ? ' found' : '');
    const pic = document.createElement('div');
    pic.className = 'pic';
    if (f && f.img) {
      const img = new Image();
      img.src = f.img; img.alt = v.title;
      pic.appendChild(img);
      pic.addEventListener('click', () => showSheet(f.img, v.title));
    } else {
      pic.textContent = f ? v.title : v.hint;
    }
    const cap = document.createElement('figcaption');
    const b = document.createElement('b');
    b.textContent = f ? v.title : `View ${i + 1}`;
    const sm = document.createElement('small');
    sm.textContent = f ? new Date(f.when).toLocaleDateString() : 'not yet found';
    cap.append(b, sm);
    card.append(pic, cap);
    grid.appendChild(card);
  });
}

function showSheet(src, title) {
  const el = $('sheet-view');
  el.querySelector('img').src = src;
  el.dataset.title = title;
  el.classList.add('show');
}
function download(href, title) {
  const a = document.createElement('a');
  a.href = href;
  a.download = `living-great-wave-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
  a.click();
}
function saveLastSheet() {
  if (!S.lastSheet) return;
  S.lastSheet.canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    download(url, S.lastSheet.title);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, 'image/png');
}

/** Can the camera see this point? Returns its distance, or 0 if it is out of frame. */
function sees(cam, p, margin = 0.9) {
  const m = cam.viewProj;
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  if (w <= 0.01) return 0;
  const x = (m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w, y = (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w;
  if (Math.abs(x) > margin || Math.abs(y) > margin) return 0;
  return Math.hypot(p[0] - cam.pos[0], p[1] - cam.pos[1], p[2] - cam.pos[2]);
}
const skyPoint = (cam, az, el) => [cam.pos[0] + Math.sin(az) * Math.cos(el) * 1e5, cam.pos[1] + Math.sin(el) * 1e5, cam.pos[2] - Math.cos(az) * Math.cos(el) * 1e5];

/** What is in front of the camera, in the album's terms. */
function sceneFlags(cam) {
  const sun = weather.sun(), moon = weather.moon();
  const s = {
    hour: weather.key(), storm: weather.storm > 0.5, rain: weather.rain > 0.3, flash: weather.flash > 0.2,
    fuji: !!sees(cam, skyPoint(cam, 0, 0.05), 0.92),
    sun: sun[3] > 0.4 && !!sees(cam, skyPoint(cam, sun[0], sun[1])),
    moon: moon[3] > 0.4 && !!sees(cam, skyPoint(cam, moon[0], moon[1])),
    wave: false, waveBig: false, waves: 0,
    hollow: boat.face > 0.35 && cam.fwd[1] > 0.02, surfing: boat.surf > 0.5, ride: boat.ride, crest: boat.y > 7.5,
    birds: false, fish: false, among: !!life.inShoal, catchTotal: album.catchTotal,
    boats: false, torii: false, toriiNear: false, gate: S.time - S.gateTime < 9, helm: S.camMode === 'helm' && S.mode === 'play',
  };
  for (const H of sea.list) {
    if (H.ampNow < 8) continue;
    let best = 0;
    for (const l of [-0.6, 0, 0.6]) {
      const d = sees(cam, [H.worldX, H.ampNow * 0.55, H.zc + l * H.lc]);
      if (d && (!best || d < best)) best = d;
    }
    if (!best) continue;
    if (best < 750) s.waves++;
    if (best < 300) s.wave = true;
    if (best < 130) s.waveBig = true;
  }
  for (const l of life.shoals) {
    if (l.st.amount > 0.5 && l.dist < 330 && sees(cam, [l.x, l.st.alt + 5, l.z])) s.birds = true;
    if (!l.spent && l.dist < 170 && sees(cam, [l.x, sea.height(l.x, l.z) + 1, l.z])) s.fish = true;
  }
  for (let i = 1; i < renderer.boatCount; i++) {
    const o = i * 20 + 12;
    const d = sees(cam, [renderer.boatData[o], renderer.boatData[o + 1] + 1, renderer.boatData[o + 2]]);
    if (d && d < 150) s.boats = true;
  }
  for (const g of life.torii) {
    const d = sees(cam, [g.x, 10, g.z]);
    if (d && d < 1500) s.torii = true;
    if (d && d < 300) s.toriiNear = true;
  }
  return s;
}

/** Pull a print: file the present frame in the album. Runs straight after the frame is drawn. */
function makePrint(cam) {
  const flags = sceneFlags(cam);
  story.onPrint(flags);
  const { view, fresh } = album.classify(flags);
  const number = VIEWS36.length - VIEWS36.indexOf(view);
  const full = composeSheet(canvas, view.title, number, Math.min(canvas.width, 1920));
  S.lastSheet = { canvas: full, title: view.title };
  const small = document.createElement('canvas');
  small.width = 640; small.height = Math.round((640 * full.height) / full.width);
  small.getContext('2d').drawImage(full, 0, 0, small.width, small.height);
  const img = small.toDataURL('image/jpeg', 0.8);
  if (fresh || !album.found[view.id].img) album.add(view, img);
  audio.event('print', { fresh });
  const fl = $('flash'), pull = $('pull');
  fl.classList.remove('go'); pull.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
  // (the sheet itself, not a copy: encoding another would cost a frame)
  const proof = document.createElement('canvas');
  proof.width = full.width; proof.height = full.height;
  proof.getContext('2d').drawImage(full, 0, 0);
  pull.replaceChildren(proof);
  pull.classList.add('go');
  const toast = $('toast');
  toast.innerHTML = `<img alt="" src="${img}"><em>${fresh ? `new view · ${album.count} of 36` : 'already in the album'}</em><b></b><small>Enter keeps a copy · Tab opens the album</small>`;
  toast.querySelector('b').textContent = view.title;
  toast.classList.remove('show');
  clearTimeout(makePrint.timer); clearTimeout(makePrint.arrive);
  makePrint.arrive = setTimeout(() => toast.classList.add('show'), 1150);
  makePrint.timer = setTimeout(() => toast.classList.remove('show'), 6300);
  updateTally();
  if (fresh) bump($('tally-views'));
}

// ---------------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------------
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey) return;
  const k = e.key.toLowerCase();
  if (k === 'tab') e.preventDefault();
  if (e.repeat) return;
  S.keys.add(k); // held keys are tracked in every mode, so rowing can begin the moment the helm is reached
  if ($('bench').classList.contains('show')) { $('bench').classList.remove('show'); return; }
  if ($('sheet-view').classList.contains('show')) { $('sheet-view').classList.remove('show'); return; }
  if (S.albumOpen) { if (k === 'escape' || k === 'tab') openAlbum(false); return; }
  if (S.sheet) { if (k === 'escape' || k === 'enter') openSheet(false); return; }
  if (S.mode === 'title') { if (k === 'enter' || k === ' ') beginStory(); else if (k === 'tab') openAlbum(true); return; }
  if (S.mode === 'intro') { if (k === 'enter' || k === ' ' || k === 'escape') playNow(); return; }
  if ((story.active || story.epilogue) && S.mode === 'play') {
    if (story.choices && (k === '1' || k === '2')) { story.pick(+k - 1); return; }
    if (k === 'e' || k === ' ' || k === 'enter') {
      if (k === ' ' && (story.active || story.talking)) e.preventDefault();
      if (story.advance()) return;
      if (k === 'e' && story.interact()) return;
      if (story.talking || story.veilOn || story.justSpoke) return;
      // (in the tale Space and Enter only ever go on with a conversation; in the endless sea
      // they keep their usual work: holding time, saving the last print)
      if (story.active && k !== 'e') return;
    }
    // the tale keeps its own hour and weather, and has no use for the fixed viewpoints
    if (story.active && k.length === 1 && 'tpr123456fb'.includes(k)) return;
  }
  if (k >= '1' && k <= '6') gotoView(+k - 1);
  else if (k === 'f') startFly(false);
  else if (k === 'b') startFly(true);
  else if (k === 'h') { S.stats = !S.stats; $('stats').classList.toggle('show', S.stats); }
  else if (k === 'm') { audio.toggle(); $('opt-sound').classList.toggle('on', !audio.muted); }
  else if (k === 'n') { audio.setMusic(!audio.music); $('opt-music').classList.toggle('on', audio.music); }
  else if (k === 'e') S.wantPrint = true;
  else if (k === 'enter') saveLastSheet();
  else if (k === 'tab') openAlbum(true);
  else if (k === 't' || k === 'p') { if (S.mode === 'play') { const h = weather.skip(); weather.lastKey = h.key; audio.event('hour', { key: h.key }); setCaption(h.name, h.note); } }
  else if (k === 'r') { if (S.mode === 'play') setCaption(weather.toggleStorm() ? 'A storm is coming' : 'The storm is passing', ''); }
  else if (k === 'c') { S.camFrom = S.lastDesc; S.camBlend = 0; S.camMode = S.camMode === 'helm' ? 'chase' : 'helm'; chase.pos = null; resume(); }
  else if (k === ' ') { S.frozen = !S.frozen; e.preventDefault(); }
  else if (k === 'escape') openSheet(true);
  else if ('wasd'.includes(k) || k.startsWith('arrow')) resume();
});
addEventListener('keyup', (e) => S.keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => S.keys.clear());
addEventListener('resize', () => requestAnimationFrame(measureSlot));

canvas.addEventListener('click', () => {
  if (S.mode === 'title') return;
  if (S.mode === 'intro') { playNow(); return; }
  audio.start();
  lockPointer();
  if (story.active || story.epilogue) story.advance();
});
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  S.look.yaw += e.movementX * 0.0022;
  S.look.pitch = clamp(S.look.pitch - e.movementY * 0.0022, -1.2, 1.3);
});
document.addEventListener('pointerlockchange', () => {
  document.body.classList.toggle('locked', document.pointerLockElement === canvas);
});

// Touch: left half of the screen rows and steers, right half looks around.
const touches = new Map();
canvas.addEventListener('touchstart', (e) => {
  for (const t of e.changedTouches) touches.set(t.identifier, { x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY, left: t.clientX < innerWidth / 2 });
  if (S.mode === 'intro') playNow(); else resume();
  if (story.active || story.epilogue) story.advance(); // a tap goes on to the next line
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) {
    const s = touches.get(t.identifier);
    if (!s) continue;
    if (s.left) {
      S.touch.thrust = clamp((s.y0 - t.clientY) / 70, -1, 1);
      S.touch.turn = clamp((t.clientX - s.x0) / 70, -1, 1);
    } else {
      S.look.yaw += (t.clientX - s.x) * 0.005;
      S.look.pitch = clamp(S.look.pitch - (t.clientY - s.y) * 0.005, -1.2, 1.3);
    }
    s.x = t.clientX; s.y = t.clientY;
  }
  e.preventDefault();
}, { passive: false });
const endTouch = (e) => {
  for (const t of e.changedTouches) {
    const s = touches.get(t.identifier);
    if (s && s.left) { S.touch.thrust = 0; S.touch.turn = 0; }
    touches.delete(t.identifier);
  }
};
canvas.addEventListener('touchend', endTouch);
canvas.addEventListener('touchcancel', endTouch);

function readInput() {
  const K = S.keys;
  const axis = (pos, neg) => (pos.some((k) => K.has(k)) ? 1 : 0) - (neg.some((k) => K.has(k)) ? 1 : 0);
  return {
    thrust: clamp(axis(['w', 'arrowup'], ['s', 'arrowdown']) + S.touch.thrust, -1, 1),
    turn: clamp(axis(['d', 'arrowright'], ['a', 'arrowleft']) + S.touch.turn, -1, 1),
    sprint: K.has('shift'),
  };
}

// ---------------------------------------------------------------------------------------------
// Play: the little that happens
// ---------------------------------------------------------------------------------------------
const REST = { thrust: 0, turn: 0, sprint: false };
const HINTS = [
  [16, 'E pulls a print', 'of whatever is in front of you'],
  [44, 'Plovers wheel where the bonito run', 'lie among the fish and they leap aboard'],
  [80, 'Turn with a great wave', 'bow the way it runs, and it will carry you'],
  [120, 'T turns the hour · R calls a storm', 'or let the day turn by itself'],
];

function applySea() {
  setSeaScale(weather.swellScale());
  sea.heroScale = weather.heroScale();
}

/** What a ride on the endless sea is worth, longest first. */
const RIDE_WORDS = [[30, 'One for the Thirty-six Views'], [20, 'The old painter would weep'], [12, 'Jinbei would have nodded'], [0, 'A fair ride']];

function playEvents(dt) {
  S.played += dt;
  if (!story.active && S.hint < HINTS.length && S.played > HINTS[S.hint][0] && album.count < 3) {
    setCaption(HINTS[S.hint][1], HINTS[S.hint][2], 6000);
    S.hint++;
  }
  for (const ev of life.events) {
    if (ev.type === 'catch') {
      album.catchTotal++;
      album.saveLog();
      story.onCatch();
      audio.event('catch');
      $('tally-fish').lastElementChild.textContent = album.catchTotal;
      bump($('tally-fish'));
    } else if (ev.type === 'shoal') {
      audio.event('shoal');
      if (!story.active) setCaption('The shoal has gone down', `${album.catchTotal} bonito aboard · the plovers will find another`);
    } else if (ev.type === 'torii') {
      S.gateTime = S.time;
      if (story.onTorii(ev)) continue;
      audio.event('torii');
      weather.calm();
      setCaption('Through the gate', 'the sea is quiet for a while');
    }
  }
  life.events.length = 0;

  // the moment a great wave takes her: a burst of white off both bows
  if (boat.dropIn > 0.9 && !S.dropped) {
    S.dropped = true;
    const out = boat.basis.r;
    for (const side of [-1, 1]) {
      for (const along of [4.8, 2.6]) {
        const p = boat.point([along, 0.4, side * 1.1]);
        life.motes.splash(p[0], p[1], p[2], 14, 1.3, boat.vx * 0.45 + out[0] * side * 2.4, boat.vz * 0.45 + out[2] * side * 2.4);
      }
    }
  } else if (boat.dropIn < 0.15) S.dropped = false;

  // riding a great wave
  const ride = $('ride');
  if (boat.ride > 2) {
    ride.textContent = `riding the wave · ${boat.ride.toFixed(0)} s`;
    ride.classList.add('show');
    if (S.wasRiding <= 2) audio.event('ride');
  } else if (S.wasRiding > 2) {
    ride.classList.remove('show');
    if (S.wasRiding > 5) {
      const best = S.wasRiding > album.bestRide;
      if (best) { album.bestRide = S.wasRiding; album.saveLog(); }
      if (!story.active) {
        const word = RIDE_WORDS.find(([least]) => S.wasRiding >= least);
        setCaption(`${word[1]} · ${S.wasRiding.toFixed(0)} s`, best ? '最長 · your longest ride yet' : `your longest is ${album.bestRide.toFixed(0)} s`, 5200);
      }
    }
  }
  S.wasRiding = boat.ride > 0 ? boat.ride : (boat.surf > 0.5 ? S.wasRiding : 0);

  // water thrown from the bow, oars, and wave impacts
  const speed = Math.hypot(boat.vx, boat.vz);
  const r = boat.basis.r, f = boat.basis.f;
  S.sprayClock += dt * (clamp((speed - 5) / 9, 0, 1) * 44 + (boat.slam > 1.3 ? 32 : 0) + boat.impact * 42);
  while (S.sprayClock > 1) {
    S.sprayClock -= 1;
    const side = Math.random() < 0.5 ? -1 : 1;
    const p = boat.point([5.4 + Math.random() * 0.8, 0.5, side * 0.5]);
    const out = 1.4 + Math.random() * 2.6, up = 1.6 + Math.random() * 2.6 + speed * 0.12;
    life.motes.emit(p[0], p[1], p[2], boat.vx * 0.55 + r[0] * side * out + f[0], up, boat.vz * 0.55 + r[2] * side * out + f[2], 0.038 + Math.random() * 0.068, 0.55 + Math.random() * 0.45);
  }
  // Rhythmic oar-blade spray droplets on each synchronized 8-oar catch
  if (boat.strokePulse && speed > 1.2) {
    for (const side of [-1, 1]) {
      for (const ox of [-2.0, 0.2]) {
        const p = boat.point([ox + Math.random() * 0.6, 0.35, side * 2.55]);
        life.motes.emit(p[0], p[1], p[2], boat.vx * 0.35 + r[0] * side * 1.4 - f[0] * 1.6, 1.4 + Math.random() * 1.1, boat.vz * 0.35 + r[2] * side * 1.4 - f[2] * 1.6, 0.035 + Math.random() * 0.045, 0.42 + Math.random() * 0.25);
      }
    }
  }
  if (weather.announce) {
    const h = weather.announce;
    weather.announce = null;
    audio.event('hour', { key: h.key });
    setCaption(h.name, h.note);
  }
}

// ---------------------------------------------------------------------------------------------
// Frame
// ---------------------------------------------------------------------------------------------
let last = performance.now();
let statClock = 0;
const recent = [];

function frame(now) {
  requestAnimationFrame(frame);
  const dtMs = now - last;
  last = now;
  const dt = Math.min(dtMs / 1000, 0.05);
  const tier = TIERS[S.tierName];

  // --- resolution governor (held still for captures and benchmarks)
  const fixed = S.capture || (S.fly && S.fly.bench);
  if (S.skipGov > 0) S.skipGov--;
  else if (!fixed) {
    const req = governor.update(dtMs, tier, S.setting === 'auto' && S.mode === 'play', renderer.gpuMs);
    if (req === 'down') { stepTier(-1); S.noUpUntil = now + 90000; }
    else if (req === 'up' && now > S.noUpUntil) stepTier(1);
  }
  const dpr = S.capture ? +(params.get('dpr') || 1) : Math.min(devicePixelRatio || 1, 2);
  renderer.resize(canvas.clientWidth, canvas.clientHeight, dpr, fixed ? TIERS[S.tierName].maxScale : governor.scale);

  // --- clock
  const halted = S.frozen || ((S.sheet || S.albumOpen) && S.mode === 'play');
  let wdt = halted ? 0 : dt;
  const storyDt = wdt; // the tale keeps real time even when it slows the sea
  if (story.active && S.mode === 'play') wdt *= story.timeScale;
  if (S.mode === 'fly') {
    const u = S.fly.held ?? (now - S.fly.wall0) / 1000 / FLY_SECONDS;
    S.time = FLY_START + u * FLY_SECONDS;
    if (S.fly.bench) { S.fly.frames.push(dtMs); if (renderer.gpuMs) S.fly.gpu.push(renderer.gpuMs); }
    if (u >= 1) { finishFly(); return; }
    flyWeather(u);
  } else if (S.mode === 'title') {
    wdt = 0;
  } else if (S.mode === 'intro' && (S.intro.held != null || S.intro.reverse)) {
    wdt = 0;
  } else if (S.mode === 'intro') {
    // the printed sea holds still until the paper gives way, then wakes
    const next = introSea(S.intro.t + dt);
    wdt = Math.max(0, next - S.time);
    S.time = next;
  } else {
    S.time += wdt;
  }
  const t = S.time;
  weather.update(S.mode === 'play' ? wdt : 0);
  applySea();

  // --- world and camera
  let desc;
  const fx = {};
  const input = readInput();
  if (S.mode === 'play') {
    // (a wave being ridden eases less: the boat is held on its face, and its crest keeps its claws)
    const gateWant = story.active && story.noGate ? 0 : 1 - 0.45 * clamp(boat.surf, 0, 1);
    S.gate = gateWant < S.gate ? Math.max(gateWant, S.gate - wdt / 1.5) : Math.min(gateWant, S.gate + wdt / 2.5);
    sea.update(t, boat.x, boat.z, boat.x, boat.z, S.gate);
    // while someone is speaking to the helm, or the page is turning, the oars rest
    const held = (story.active || story.epilogue) && (story.talking || story.veilOn || story.holdBoat);
    if (wdt > 0) {
      boat.update(wdt, held ? REST : input, sea);
      if (held) boat.speed *= 1 - damp(2.2, wdt);
      if (collide(boat)) boat.refresh();
      // (eased to where the tale would have her lie)
      if (story.cup) {
        const c = story.cup, k = damp(0.85, wdt);
        boat.x += (c.x - boat.x) * k; boat.z += (c.z - boat.z) * k;
        boat.heading += Math.atan2(Math.sin(c.heading - boat.heading), Math.cos(c.heading - boat.heading)) * k;
        boat.place(sea, boat.x, boat.z, boat.heading);
      }
      // (held on the face of a wave that rears up for the moment)
      if (story.pinBoat) {
        // (and eased a little way up it, back toward the crest, until she sits under the lip)
        if (story.pinUp > 0 && boat.y < story.pinUp && (story.pinMoved || 0) < 16) { boat.x -= dt * 2.4; story.pinMoved = (story.pinMoved || 0) + dt * 2.4; }
        // (she comes round across the face, bow toward the curl, the way the print's boats lie
        // along their waves, and never sits steeper than a laden boat can)
        if (story.pinHeading != null) {
          const turn = Math.atan2(Math.sin(story.pinHeading - boat.heading), Math.cos(story.pinHeading - boat.heading));
          boat.heading += turn * damp(0.8, dt);
        }
        boat.place(sea, boat.x, boat.z, boat.heading);
        boat.temper(sea, 0.52);
        boat.held = 5.8; // (the wave runs past her: the water breaks white round the hull)
        // and flings drops up from her stem and counter, which hang in the slowed air
        for (let i = 0; i < 2; i++) if (Math.random() < dt * 14) {
          const bow = i === 0, side = Math.random() < 0.5 ? -1 : 1;
          const q = boat.point([bow ? 5.2 + Math.random() : -5.4 - 1.4 * Math.random(), 0.5, side * (0.5 + 0.7 * Math.random())]);
          const out = boat.basis.r, fwd = boat.basis.f, push = bow ? 1.8 : -2.4;
          life.motes.splash(q[0], q[1], q[2], 3, 0.85 + 0.5 * Math.random(), out[0] * side * 1.6 + fwd[0] * push, out[2] * side * 1.6 + fwd[2] * push);
        }
      } else { story.pinMoved = 0; boat.held = 0; }
    }
    if ((story.active || story.epilogue) && story.lookAt) {
      // turn to whoever is speaking
      const eye = boat.helm(), p = story.lookAt;
      let d = Math.atan2(p[0] - eye[0], -(p[2] - eye[2])) - boat.heading - S.look.yaw;
      d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
      S.look.yaw += d * damp(2.6, dt);
      S.look.pitch += (Math.atan2(p[1] - eye[1], Math.hypot(p[0] - eye[0], p[2] - eye[2])) - S.look.pitch) * damp(2.6, dt);
    }
    desc = playDesc(dt);
    if (S.camBlend < 1) {
      S.camBlend = Math.min(1, S.camBlend + dt / 1.1);
      if (S.camFrom) desc = blendCam(S.camFrom, desc, ease(S.camBlend));
    }
    // a moment the tale frames itself: the eye leaves the helm for a while and comes back
    if (story.cinema && story.cinemaK > 0.001) {
      const c = story.cinema;
      const pos = [c.pos[0], Math.max(c.pos[1], sea.height(c.pos[0], c.pos[2]) + (c.lift || 3)), c.pos[2]];
      const dx = c.target[0] - pos[0], dy = c.target[1] - pos[1], dz = c.target[2] - pos[2];
      const cd = { pos, yaw: Math.atan2(dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), roll: 0, fov: c.fov };
      desc = blendCam(desc, cd, ease(story.cinemaK));
    }
  } else if (S.mode === 'fly') {
    const c = flyCamera((t - FLY_START) / FLY_SECONDS, t);
    const b = viewBoat(VIEWS[0], t);
    sea.update(t, c.pos[0], c.pos[2], b.x, b.z, 0);
    boat.place(sea, b.x, b.z, b.heading);
    underWay((t * 0.334) % 1);
    c.pos[1] = Math.max(c.pos[1], sea.height(c.pos[0], c.pos[2]) + 1.2);
    desc = { pos: c.pos, yaw: c.yaw, pitch: c.pitch, roll: 0, fov: c.fov };
    const f = waveToWorld(t, 150, -60);
    life.extra = [{ key: 'view', cx: f[0], cz: f[1], seed: 0.52, size: 9, birds: 18 }];
  } else if (S.mode === 'title' || S.mode === 'intro') {
    const I = S.intro || { t: 0 };
    if (S.intro && I.held == null) I.t += I.reverse ? -dt * 0.95 : dt;
    const e = ease(I.t / (I.reverse ? 2.8 : INTRO.zoom));
    const c0 = printCamera(t, e);
    const b = S.introBoat || { x: c0.pos[0] + 60, z: c0.pos[2], heading: 0 };
    sea.update(t, c0.pos[0], c0.pos[2], b.x, b.z, 0);
    boat.place(sea, b.x, b.z, b.heading);
    // The flight has two legs: across the water to a point astern of the boat and above her,
    // looking the way the helmsman will look; then straight down that line into his place.
    const k = I.reverse ? 0 : clamp((I.t - INTRO.fly[0]) / (INTRO.fly[1] - INTRO.fly[0]), 0, 1);
    desc = c0;
    if (k > 0) {
      const helm = helmDesc(62 * RAD);
      const astern = { ...helm, pos: [helm.pos[0] - Math.sin(helm.yaw) * 26, helm.pos[1] + 8, helm.pos[2] + Math.cos(helm.yaw) * 26], pitch: -0.2, roll: 0, fov: 54 * RAD };
      desc = k < 0.6 ? blendCam(c0, astern, ease(k / 0.6)) : blendCam(astern, helm, ease((k - 0.6) / 0.4));
    }
    const D = I.forceD ?? (I.reverse ? clamp((I.t - 2.85) / 2.15, 0, 1) : clamp((I.t - INTRO.dissolve[0]) / (INTRO.dissolve[1] - INTRO.dissolve[0]), 0, 1));
    // (the printed water heaves before it gives way; as the sea washes back off the sheet at the
    // end, the sheet stays full-bleed until the wash is done, then pulls back onto the wall)
    fx.intro = [I.t < INTRO.dissolve[1] + 0.05 || I.reverse || I.forceD != null ? 1 : 0, D, I.reverse ? 0 : smoothstep(INTRO.warp[0], INTRO.warp[1], I.t), I.reverse ? 1 : 0];
    const tall = I.reverse ? 1 : 1 - smoothstep(INTRO.dissolve[1], INTRO.dissolve[1] + 3, I.t);
    printBoost(1 + 0.3 * tall);
    fx.rect = printRect(e).rect;
    fx.skipScene = (S.mode === 'title' || I.t < (I.reverse ? 2.85 : INTRO.dissolve[0] - 0.4)) && S.frames > 40;
    if (S.intro && I.held == null && I.t >= INTRO.total) enterPlay();
    if (S.intro && I.reverse && I.t <= 0) showTitle(); // back on the wall: the story is told
  } else {
    // a held viewpoint
    const v = VIEWS[S.view];
    const b = S.spot ? S.spot.boat : viewBoat(v, t);
    if (S.spot) {
      sea.update(t, S.spot.pos[0], S.spot.pos[2], b.x, b.z, 0);
      boat.place(sea, b.x, b.z, b.heading);
      desc = S.spot;
    } else if (v.helm || v.chase) {
      sea.update(t, b.x, b.z, b.x, b.z);
      boat.place(sea, b.x, b.z, b.heading);
      underWay((0.3 + (t - VIEW_TIME) * 0.334) % 1);
      desc = v.helm ? helmDesc(v.fov * RAD) : chaseDesc(dt, v.fov * RAD, true);
    } else {
      const c = viewCamera(v, t);
      sea.update(t, c.pos[0], c.pos[2], b.x, b.z, 0);
      boat.place(sea, b.x, b.z, b.heading);
      underWay((0.3 + (t - VIEW_TIME) * 0.334) % 1);
      desc = { pos: c.pos, yaw: c.yaw, pitch: c.pitch, roll: 0, fov: c.fov };
    }
  }
  S.lastDesc = desc;
  const cam = buildCamera(desc);

  // --- boats, birds, fish, torii
  const colors = weather.colors();
  // (as the sea washes back into the print at the end, the print's own boats are the ones left:
  // the living ones are gone, so no hull is cut in two by the wash beside a printed one)
  const washing = S.mode === 'intro' && S.intro && S.intro.reverse;
  renderer.setBoat(0, washing ? HIDDEN : boat.matrix, colors[9], 0);
  // (while the ride's moment is framed, the ridden wave's own fishing boats keep out of the picture)
  // (Gonza's timber is stained with bengara, red ochre, so his boat is known across the bay)
  for (let k = 0; k < 3; k++) gonzaTint[k] = (colors[10][k] + (colors[15][k] - colors[10][k]) * 0.3) * 0.9;
  renderer.boatCount = washing ? 1 : placeFishermen(sea, renderer, story.boats(sea, renderer, 1, gonzaTint, cam), MAX_BOATS, [colors[9], colors[10]], story.cinema ? story.gazeH : null);
  // (the fixed viewpoints, the memory and the ride's framed moment keep their horizon clean)
  life.farTorii = S.mode === 'play' && story.step !== 'prologue';
  life.toriiReach = story.cinema ? 240 : null;
  life.update(wdt, t, sea, cam, renderer, S.mode === 'play' && wdt > 0 ? boat : null);
  story.draw(renderer, t, dt, boat, cam, sea);
  if (S.mode === 'play' && wdt > 0) { playEvents(wdt); story.update(storyDt, cam); } else life.events.length = 0;
  if (story.active) story.fx(fx);
  // (as a wave catches the keel one cut of the carver's knife runs out from under her)
  if (!fx.stroke && S.mode === 'play' && boat.dropIn > 0.02) fx.stroke = [0.5, 0.76, 1.7 * (1 - boat.dropIn) ** 0.7, 0.5 * Math.sin(Math.PI * Math.min(boat.dropIn, 1))];

  fx.env = [weather.night(), weather.storm, weather.flash, weather.rain];
  fx.sun = weather.sun();
  fx.moon = weather.moon();
  fx.boltAz = weather.boltAz; fx.boltSeed = weather.boltSeed;
  renderer.frame(cam, sea, t, colors, boat, fx);
  if (S.wantPrint) { S.wantPrint = false; S.skipGov = 4; if (S.mode === 'play' || S.mode === 'view') makePrint(cam); }

  let flock = null;
  for (const l of life.shoals) {
    if (l.st.amount < 0.5) continue;
    const dx = l.x - cam.pos[0], dz = l.z - cam.pos[2];
    const d = Math.hypot(dx, dz);
    if (!flock || d < flock.dist) flock = { dist: d, side: dx * cam.right[0] + dz * cam.right[2] };
  }
  const tale = story.active || story.epilogue ? story.heard() : {};
  tale.intro = S.mode === 'intro' && S.intro ? S.intro.t : null;
  audio.update(dt, { boat, sea, cam, mode: S.mode, input, weather, flock, lee: shelter(cam.pos[0], cam.pos[2]), aboard: S.mode === 'play' && !halted, tale });

  // --- stats
  S.frames++;
  recent.push(dtMs);
  if (recent.length > 240) recent.shift();
  statClock += dtMs;
  if (S.stats && statClock > 400) {
    statClock = 0;
    const sorted = [...recent].sort((a, b) => a - b);
    const mean = recent.reduce((a, b) => a + b, 0) / recent.length;
    $('stats').textContent =
      `${(1000 / mean).toFixed(0)} fps   ${mean.toFixed(1)} ms   p99 ${sorted[Math.floor(sorted.length * 0.99)].toFixed(1)} ms\n` +
      (renderer.gpuMs ? `gpu ${renderer.gpuMs.toFixed(1)} ms\n` : '') +
      `${renderer.width}×${renderer.height}  ${tier.name}${S.setting === 'auto' ? ' (auto)' : ''}  scale ${governor.scale.toFixed(2)}\n` +
      `${renderer.stats.waves} great waves   ${(renderer.stats.tris / 1000).toFixed(0)}k tris   ${renderer.propCount} creatures\n` +
      `boat ${boat.x.toFixed(0)}, ${boat.z.toFixed(0)}   ${Math.hypot(boat.vx, boat.vz).toFixed(1)} m/s   surf ${boat.surf.toFixed(2)}   t ${t.toFixed(1)}\n` +
      `hour ${weather.hour.toFixed(3)} ${weather.key()}   storm ${weather.storm.toFixed(2)}`;
  }
  if (S.capture && S.frames > 8) window.__lgw.ready = true;
}

// ---------------------------------------------------------------------------------------------
// The wall print: Hokusai's own impression, hung on the wall. The way in starts from it and the
// tale ends in it; the sheet camera sees the living sea with Fuji where the print has him.
// ---------------------------------------------------------------------------------------------
async function hangWallPrint() {
  const img = $('print');
  if (!img) return;
  await img.decode();
  await renderer.setPrint(img);
}

// ---------------------------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------------------------
async function boot() {
  const again = (o) => { o.ready = false; S.frames = 0; };
  window.__lgw = {
    ready: false, bench: null, state: S, boat, weather, life, album,
    /** Hold viewpoint n (0..5); resolves once it has been drawn. */
    view(n) { gotoView(n); again(this); },
    /** Free camera in the anchor wave's frame, for composing new views. */
    cam(s, y, l, yaw, pitch, fov, time = VIEW_TIME, boatAt = VIEWS[0].boat) {
      VIEWS[6] = { name: 'custom', cam: [s, y, l, yaw, pitch, fov], boat: boatAt };
      gotoView(6); S.time = time; again(this);
    },
    /** Pose the sky: hour 0..1 of the day cycle, storm 0..1, optional lightning. */
    sky(hour, storm = 0, flash = 0, az = 0.3) { weather.fixed = true; weather.set(hour, storm); weather.flash = flash; weather.boltAz = az; weather.boltSeed = 3; again(this); },
    benchmark() { startFly(true); },
    /** Milliseconds the GPU spent on the last timed frame (0 where timing is unavailable). */
    gpuMs() { return renderer.gpuMs; },
    /** Hold the fly-through at u (0..1), for checking the path frame by frame. */
    fly(u) { startFly(false); S.fly.held = u; setCaption(''); again(this); },
    /** The opening wall, and the way in held at T seconds. */
    title() { showTitle(); again(this); },
    intro(T, D = null) { showTitle(); startIntro(T); if (D != null) S.intro.forceD = D; again(this); },
    printView: PRINT_VIEW,
    play() { playNow(); again(this); },
    /** Put the boat somewhere interesting (for tests and captures): 'wave' | 'shoal' | 'torii'. */
    goto(what, a = 0, b = 0) {
      if (S.mode !== 'play') playNow();
      let x = boat.x, z = boat.z, heading = boat.heading;
      if (what === 'wave') {
        let best = null;
        for (const H of sea.list) { const d = Math.hypot(H.worldX - boat.x, H.zc - boat.z); if (H.ampNow > 18 && (!best || d < best.d)) best = { H, d }; }
        if (best) { const p = sea.heroPoint(best.H, a || 16, b); x = p[0]; z = p[1]; heading = Math.PI / 2 - 0.5; }
      } else if (what === 'shoal') {
        const l = life.nearestShoal();
        if (l) { x = l.x + a; z = l.z + 30 + b; heading = 0; }
      } else if (what === 'torii') {
        let best = null;
        for (const g of life.torii) if (!best || g.dist < best.dist) best = g;
        if (best) { x = best.x + a; z = best.z + 60 + b; heading = 0; }
      }
      S.gate = 1;
      sea.update(S.time, x, z, x, z, 1);
      boat.place(sea, x, z, heading);
      S.look.yaw = 0; S.look.pitch = 0.05; chase.pos = null; S.camBlend = 1;
      again(this);
    },
    sea,
    audio,
    print() { S.wantPrint = true; },
    /** The tale's last moment: the sea dries back into the print (for tests). */
    finale() { intoPrint(); },
    story,
    /** Jump into the tale at a step (for tests and captures). */
    act(step) { jumpStory(step); again(this); },
    /** A free camera on the coast: position in the village's frame, angles in degrees. */
    spot(lx, y, lz, yaw = 0, pitch = 0, fov = 58, boatAt = [PLACES.mooring.x, PLACES.mooring.z, 0]) {
      const p = world(lx, lz), b = world(boatAt[0], boatAt[1]);
      setMode('view');
      S.fly = null; S.intro = null; S.frozen = false;
      weather.fixed = true;
      S.spot = { pos: [p[0], y, p[1]], yaw: yaw * RAD, pitch: pitch * RAD, roll: 0, fov: fov * RAD, boat: { x: b[0], z: b[1], heading: boatAt[2] * RAD } };
      setCaption('');
      again(this);
    },
    village: VILLAGE,
  };
  try {
    renderer = await Renderer.create(canvas);
  } catch (err) {
    $('error-text').textContent = `${err.message} The living sea needs WebGPU: try a current version of Chrome, Edge or Safari.`;
    document.body.classList.add('failed');
    return;
  }
  renderer.onLost = () => { $('error-text').textContent = 'The graphics device was lost. Reload the page to continue.'; document.body.classList.add('failed'); };
  applySetting(S.setting);
  for (const b of document.querySelectorAll('[data-quality]')) {
    b.addEventListener('click', () => { saveSetting(b.dataset.quality); applySetting(b.dataset.quality); });
  }

  // the painting for the opening wall
  try { await hangWallPrint(); } catch (err) { console.warn('The print could not be hung:', err); }

  $('step').addEventListener('click', () => { beginStory(); lockPointer(); });
  $('restart-story').addEventListener('click', () => { beginStory(true); lockPointer(); });
  $('open-sea').addEventListener('click', () => { if (!story.told) return; S.storyMode = false; startIntro(); lockPointer(); });
  $('talk').addEventListener('click', () => story.advance());
  $('veil').addEventListener('click', () => story.advance());
  $('open-settings').addEventListener('click', () => openSheet(true));
  $('open-album').addEventListener('click', () => openAlbum(true));
  $('menu-album').addEventListener('click', () => { openSheet(false); openAlbum(true); });
  $('album-close').addEventListener('click', () => openAlbum(false));
  $('resume').addEventListener('click', () => { openSheet(false); if (S.mode === 'play') lockPointer(); });
  $('to-title').addEventListener('click', showTitle);
  $('sheet-view').addEventListener('click', (e) => { if (e.target.id !== 'sheet-save') $('sheet-view').classList.remove('show'); });
  $('sheet-save').addEventListener('click', () => download($('sheet-view').querySelector('img').src, $('sheet-view').dataset.title || 'print'));
  $('stats').classList.toggle('show', S.stats);
  $('opt-stats').addEventListener('click', () => { S.stats = !S.stats; $('stats').classList.toggle('show', S.stats); $('opt-stats').classList.toggle('on', S.stats); });
  $('opt-stats').classList.toggle('on', S.stats);
  $('opt-sound').addEventListener('click', () => { audio.toggle(); $('opt-sound').classList.toggle('on', !audio.muted); });
  $('opt-music').addEventListener('click', () => { audio.setMusic(!audio.music); $('opt-music').classList.toggle('on', audio.music); });
  $('menu-button').addEventListener('click', () => openSheet(true));

  if (S.capture) document.body.classList.add('capture');
  if (params.has('view')) gotoView(clamp(+params.get('view') - 1, 0, 5));
  else if (params.has('bench')) startFly(true);
  else if (params.has('story')) { showTitle(); jumpStory(params.get('story')); }
  else if (params.has('play')) { showTitle(); playNow(); }
  else showTitle();
  updateTally();
  document.body.classList.add('loaded');
  requestAnimationFrame((t) => { last = t; measureSlot(); frame(t); });
}

boot();
