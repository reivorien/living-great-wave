// The sea, as a pure function of time.
//
// Two layers make the water:
//   1. A swell of eight Gerstner waves (rolling, sharp-crested open-sea motion).
//   2. "Great waves": towering breakers laid out on a drifting grid of cells, one per cell.
//      Each has a shark-fin profile that the shaders bend forward into Hokusai's curl.
//
// Everything here is mirrored in WGSL (shaders/common.js). The CPU copy lets boats float on the
// exact surface the GPU draws, and decides which great waves are visible each frame.

import { TAU, clamp, hash2i, mix, smoothstep } from './math.js';
import { shelter, waveShelter } from './shore.js';

const G = 9.81;

/** Swell components. dir is degrees off the travel axis (+X). */
const SWELL = [
  { lambda: 150, amp: 2.3, dir: 4, steep: 0.2 },
  { lambda: 97, amp: 1.45, dir: -17, steep: 0.2 },
  { lambda: 61, amp: 0.95, dir: 23, steep: 0.2 },
  { lambda: 38, amp: 0.56, dir: -33, steep: 0.17 },
  { lambda: 23.5, amp: 0.33, dir: 12, steep: 0.14 },
  { lambda: 14.2, amp: 0.19, dir: 47, steep: 0.12 },
  { lambda: 8.7, amp: 0.11, dir: -42, steep: 0.1 },
  { lambda: 5.3, amp: 0.06, dir: 28, steep: 0.08 },
];

export const NUM_WAVES = SWELL.length;
export const WAVE_TIME_SCALE = 0.82; // slightly slower than physics: reads as larger and more majestic

/** Packed for the GPU: two vec4 per wave -> (dirX, dirZ, k, omega), (amp, Q*amp, phase, lambda). */
export const waveData = new Float32Array(NUM_WAVES * 8);
SWELL.forEach((w, i) => {
  const k = TAU / w.lambda;
  const a = (w.dir * Math.PI) / 180;
  waveData.set([Math.cos(a), Math.sin(a), k, Math.sqrt(G * k) * WAVE_TIME_SCALE, w.amp, w.steep / k, i * 1.713 + 0.4, w.lambda], i * 8);
});

/** Gerstner displacement at rest position (x,z): returns [dx, height, dz]. */
export function swell(x, z, t, out = [0, 0, 0]) {
  let dx = 0, h = 0, dz = 0;
  for (let i = 0; i < NUM_WAVES; i++) {
    const o = i * 8;
    const th = waveData[o + 2] * (waveData[o] * x + waveData[o + 1] * z) - waveData[o + 3] * t + waveData[o + 6];
    const c = Math.cos(th), s = Math.sin(th);
    dx += waveData[o + 5] * waveData[o] * c;
    h += waveData[o + 4] * s;
    dz += waveData[o + 5] * waveData[o + 1] * c;
  }
  const k = seaScale * shelter(x, z); // the coast gives a lee
  out[0] = dx * k; out[1] = h * k; out[2] = dz * k;
  return out;
}

// Sea state: storms raise the whole swell. Mirrored on the GPU by Globals.misc.z.
let seaScale = 1;
export function setSeaScale(s) { seaScale = s; }
export function getSeaScale() { return seaScale; }

// ---------------------------------------------------------------------------------------------
// Great waves
// ---------------------------------------------------------------------------------------------

export const HERO = {
  cellX: 250, // spacing along the direction of travel
  cellZ: 330, // spacing along the crests
  speed: 10.5, // m/s, toward +X
  grid: 8, // the GPU keeps an 8x8 window of cells around the camera
  frontLen: 46, // patch extent ahead of the crest
  stride: 16, // floats per great wave in the uniform buffer
};
const SLOTS = HERO.grid * HERO.grid;

/** Static description of the great wave living in cell (i,j), or null if the cell is calm. */
function heroCell(i, j) {
  const h = (k) => hash2i(i, j, k);
  if (h(0) > 0.86) return null;
  const big = h(1);
  return {
    i, j,
    cx: (i + 0.5 + (h(2) - 0.5) * 0.24) * HERO.cellX + (j & 1 ? HERO.cellX * 0.5 : 0),
    cz: (j + 0.5 + (h(3) - 0.5) * 0.2) * HERO.cellZ,
    amp: mix(19, 27, big * big), // height of the un-curled fin; the curled wave stands about 2/3 as tall
    lc: mix(72, 118, h(4)),
    wb: mix(0.9, 1.05, h(5)),  // back length, as a multiple of amp
    wf: mix(0.26, 0.3, h(6)),  // face length, as a multiple of amp
    curl: mix(3.15, 3.45, h(7)),
    seed: h(8),
    bow: mix(6, 22, h(9)),
    period: mix(42, 66, h(10)),
    phase: h(11),
    boat: h(12) < 0.42 ? 1 + Math.floor(h(13) * 1.99) : 0, // how many fishing boats shelter beneath it
  };
}

const cellCache = new Map();
const overrides = new Map();
/**
 * Put a designed great wave in true cell (i, j), in place of whatever the hash put there: the
 * tale uses this to send a wave to a player who has missed one. `cell` has heroCell's fields.
 */
export function setCellOverride(i, j, cell) { cell.prev = cell.prev === undefined ? heroCell(i, j) : cell.prev; overrides.set(i * 65536 + j, cell); }
export function clearCellOverrides() { overrides.clear(); }
function cachedCell(i, j) {
  const key = i * 65536 + j;
  const o = overrides.get(key);
  if (o) return o;
  let c = cellCache.get(key);
  if (c === undefined) {
    if (cellCache.size > 4096) cellCache.clear();
    c = heroCell(i, j);
    cellCache.set(key, c);
  }
  return c;
}

/** Crest line offset: crests bow forward in the middle and wander slightly. Mirrors WGSL crestOff. */
export function crestOff(H, l) {
  const x = l / H.lc;
  return H.bow * x * x + 1.6 * Math.sin(l * 0.09 + H.seed * 40);
}

/** Height of a great wave at crest-local (s,l), with `relax` flattening it where a boat must pass. */
function heroBump(H, s, l, relax) {
  const x = 1 - Math.abs(l) / H.lc;
  if (x <= 0) return 0;
  let env = smoothstep(0, l > 0 ? 0.14 : 0.64, x);
  const billow = 0.5 * Math.sin(l * 0.052 + H.seed * 23) * Math.cos(l * 0.021 + H.seed * 9)
    + 0.32 * Math.sin(l * 0.115 - H.seed * 13) + 0.18 * Math.cos(l * 0.21 + H.seed * 31);
  const crown = 1 + 0.11 * smoothstep(-0.25, 0.55, l / H.lc) * smoothstep(0, 0.22, x);
  env *= crown * mix(0.78 + 0.24 * billow, 0.86 + 0.16 * billow, H.smooth || 0);
  const u = l / H.lc; // round billows down the near end of the crest (mirrors WGSL)
  env *= 1 + 0.085 * (Math.sqrt(Math.abs(Math.sin(l * 0.52 + H.seed * 17))) - 0.62) * smoothstep(0.76, 0.84, u) * (1 - smoothstep(0.94, 1, u));
  if (relax > 0) { // round humps along an eased ridge (mirrors WGSL)
    env *= 1 + relax * (0.25 * (Math.sqrt(Math.abs(Math.sin(l * 0.2 + H.seed * 11))) - 0.64) + 0.12 * (Math.sqrt(Math.abs(Math.sin(l * 0.47 + H.seed * 7))) - 0.64));
  }
  const aloc = H.ampNow * env * (1 - 0.45 * relax);
  const wf = mix(H.wf, 34, relax);
  let prof;
  if (s < 0) {
    const b = clamp(1 + s / H.wb, 0, 1);
    prof = mix(b * b * (3 - 2 * b), Math.pow(b, 1.7), 0.85);
  } else {
    const f = clamp(1 - s / wf, 0, 1);
    const g = Math.max(1 - s / (4.5 * H.wf), 0); // a long concave toe sweeping out ahead of the face
    prof = 0.82 * f * f * (3 - 2 * f) + 0.18 * g * g * g;
  }
  const tr = clamp((s - wf * 0.6) / 26, 0, 1);
  const trough = Math.sin(tr * Math.PI);
  return aloc * (prof - 0.1 * trough * trough);
}

/** Where the great wave of true cell (i,j) is at time t (world x of its crest centre), or null. */
export function heroWorld(i, j, t) {
  const c = cachedCell(i, j);
  if (!c) return null;
  const b = Math.sin(TAU * (t / c.period + c.phase));
  return { cell: c, x: c.cx + HERO.speed * t, z: c.cz, breath: b, amp: c.amp * (0.8 + 0.2 * b) };
}

/** Deterministically pick the most imposing great wave near the origin at time t. */
export function pickHero(t, wantBoats = true, range = 6) {
  let best = null, score = -1;
  for (let j = -range; j <= range; j++) {
    for (let i = -range; i <= range; i++) {
      const h = heroWorld(i, j, t);
      if (!h || (wantBoats && h.cell.boat !== 2)) continue;
      const sc = h.amp * (0.6 + 0.4 * h.breath) * (0.9 + 0.1 * h.cell.lc / 118);
      if (sc > score) { score = sc; best = h; }
    }
  }
  return best;
}

export class Sea {
  constructor() {
    this.time = 0;
    this.shift = 0; // drift of the great-wave grid, wrapped to the 8-cell window
    this.shiftCells = 0;
    this.slots = new Array(SLOTS).fill(null); // live great waves, indexed like the GPU array
    this.data = new Float32Array(SLOTS * HERO.stride);
    this.boat = [1e9, 1e9]; // rest-space position of the player's boat (waves relax around it)
    this.list = []; // live great waves, for iteration
    this.heroScale = 1; // storms raise the great waves too
    this.boost = null;  // { cell, k }: one great wave raised by k (the tale's climax)
  }

  /** Rebuild the 8x8 window of great waves around (camX, camZ) for time t. */
  update(t, camX, camZ, boatX = 1e9, boatZ = 1e9, gate = 1) {
    gate = +gate;
    this.time = t;
    const N = HERO.grid, span = HERO.cellX * N;
    const travel = HERO.speed * t;
    this.shiftCells = Math.floor(travel / span) * N;
    this.shift = travel - this.shiftCells * HERO.cellX;
    // waves and foam are laid out in rest space, so place the boat there too
    if (boatX < 1e8) { this.restPoint(boatX, boatZ, this.boat); boatX = this.boat[0]; boatZ = this.boat[1]; } else { this.boat[0] = boatX; this.boat[1] = boatZ; }
    const ci0 = Math.floor((camX - this.shift) / HERO.cellX) - N / 2;
    const cj0 = Math.floor(camZ / HERO.cellZ) - N / 2;
    this.list.length = 0;
    this.data.fill(0);
    for (let dj = 0; dj < N; dj++) {
      for (let di = 0; di < N; di++) {
        const ci = ci0 + di, cj = cj0 + dj; // cell index in the shifted frame
        const slot = (ci & 7) + 8 * (cj & 7);
        let cell = cachedCell(ci - this.shiftCells, cj);
        // (a wave sent by the tale: the one the hash put there sinks, then the new one makes up)
        let rise = 1;
        if (cell && cell.born !== undefined) {
          const age = t - cell.born;
          if (age < 4 && cell.prev) { rise = 1 - smoothstep(0, 4, age); cell = cell.prev; }
          else rise = smoothstep(4, 11, age);
        }
        if (!cell) { this.slots[slot] = null; continue; }
        const xc = cell.cx + this.shiftCells * HERO.cellX; // crest centre, shifted frame
        const H = this.slots[slot] && this.slots[slot].cell === cell ? this.slots[slot] : { cell };
        H.slot = slot;
        H.ci = ci; H.cj = cj;
        H.xc = xc; H.zc = cell.cz;
        H.lc = cell.lc; H.wb = cell.wb * cell.amp; H.wf = cell.wf * cell.amp; H.seed = cell.seed; H.bow = cell.bow;
        // Slow breathing: the wave gathers, rears up and curls, then eases.
        const b = Math.sin(TAU * (t / cell.period + cell.phase));
        // Fade in at the edge of the window so nothing pops into existence.
        const wx = Math.abs(xc + this.shift - camX) / (HERO.cellX * N * 0.5);
        const wz = Math.abs(cell.cz - camZ) / (HERO.cellZ * N * 0.5);
        // (and great waves never come inshore)
        const fade = (1 - smoothstep(0.45, 0.78, Math.max(wx, wz))) * waveShelter(xc + this.shift, cell.cz);
        const boosted = this.boost && this.boost.cell === cell;
        H.ampNow = cell.amp * (0.8 + 0.2 * b) * fade * rise * this.heroScale * (boosted ? this.boost.k : 1);
        H.smooth = boosted ? this.boost.s || 0 : 0; // and its crest runs in one unbroken sweep
        H.curlNow = cell.curl * (0.72 + 0.28 * smoothstep(-0.7, 0.6, b));
        H.worldX = xc + this.shift;
        // How close the player's boat is to the breaking zone, measured along the travel axis.
        const lb = boatZ - H.zc;
        const sb = boatX - H.worldX + crestOff(H, clamp(lb, -H.lc, H.lc));
        // (the gate is only opened for a boat that is really under way, not for posed viewpoints)
        H.near = gate * (1 - smoothstep(34, 78, sb)) * smoothstep(-50, -18, sb) * (Math.abs(lb) < H.lc + 40 ? 1 : 0);
        H.sb = sb; H.lb = lb;
        this.slots[slot] = H;
        if (fade <= 0.02) { this.slots[slot] = null; continue; }
        this.list.push(H);
        this.data.set([
          xc, H.zc, H.ampNow, H.lc,
          H.wb, H.wf, H.curlNow, H.seed,
          ci, cj, 1, H.bow,
          H.near, cell.boat, H.smooth, 0,
        ], slot * HERO.stride);
      }
    }
  }

  /** The great wave whose cell contains rest position (x,z), with crest-local coords, or null. */
  heroAt(x, z) {
    const xm = x - this.shift;
    const cj = Math.floor(z / HERO.cellZ);
    // Odd rows are staggered by half a cell, like roof tiles.
    const ci = Math.floor(xm / HERO.cellX - (cj & 1 ? 0.5 : 0));
    const H = this.slots[(ci & 7) + 8 * (cj & 7)];
    if (!H || H.ci !== ci || H.cj !== cj || !(H.ampNow > 0)) return null;
    const l = z - H.zc;
    return { H, l, s: xm - H.xc + crestOff(H, l) };
  }

  relaxAt(H, z) {
    return H.near * (1 - smoothstep(11, 30, Math.abs(z - this.boat[1])));
  }

  /** Surface height above rest position (x,z) (no horizontal displacement). */
  restHeight(x, z) {
    let h = swell(x, z, this.time)[1];
    const q = this.heroAt(x, z);
    if (q) h += heroBump(q.H, q.s, q.l, this.relaxAt(q.H, z));
    return h;
  }

  /** Rest-space point that the swell carries to world position (X,Z). */
  restPoint(X, Z, out = [0, 0]) {
    let x = X, z = Z;
    const d = [0, 0, 0];
    for (let n = 0; n < 4; n++) {
      swell(x, z, this.time, d);
      x = X - d[0]; z = Z - d[2];
    }
    out[0] = x; out[1] = z;
    return out;
  }

  /** Water height at world position (X,Z). */
  height(X, Z) {
    const p = this.restPoint(X, Z);
    return this.restHeight(p[0], p[1]);
  }

  /** World position of a point given in the crest-local frame of great wave H (riding the trough). */
  heroPoint(H, s, l) {
    return [H.worldX + s - crestOff(H, l), H.zc + l];
  }
}
