// The coast and the fishing village, built as geometry: the land itself, thatched houses, the
// jetty, the fish market on its stone quay, drying racks, pines, a shrine on the headland, and the
// people. All in the village's local frame (see shore.js); the renderer draws them as props.
//
// Colours are baked per vertex. The fourth colour component is a region id: the printing pass
// draws a key-block line wherever neighbouring ids differ, so parts are given ids a step apart.

import { TAU, mix, rng, smoothstep, v3 } from './math.js';
import { Builder, loft } from './meshes.js';
import { PLACES, inland, landLocal, shoreLine } from './shore.js';

const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

const C = {
  plaster: hex('#e6d9b8'), timber: hex('#a98660'), board: hex('#7a5f45'), dark: hex('#3d342e'), thatch: hex('#c4a466'), thatch2: hex('#a58852'),
  tile: hex('#5a6d84'), stone: hex('#b3ad9f'), stone2: hex('#cfc8b6'), earth: hex('#8f8468'), deck: hex('#cdb284'), post: hex('#8a6e4f'),
  net: hex('#b9a77d'), bed: hex('#4c4a45'), indigo: hex('#2b4877'), ochre: hex('#b88a3e'), persimmon: hex('#a8573a'), red: hex('#b9402c'), paper: hex('#f2ead7'), glow: hex('#f0d27a'),
  pine: hex('#3a685a'), pineTop: hex('#5d8a63'), pineShade: hex('#233f45'), trunk: hex('#7a5a44'),
  bush: hex('#45705a'), bushTop: hex('#6f9660'), bamboo: hex('#7d9c5c'), bambooTop: hex('#a9bd6e'), culm: hex('#9aa860'),
  grass: hex('#86a469'), grassTop: hex('#a9bd7c'), fish: hex('#b4c4cb'), fishBack: hex('#4f6d8c'), dried: hex('#bf9c6c'), rock: hex('#8d8a84'),
  skin: hex('#e6cfab'), hair: hex('#1b2233'), white: hex('#ece6d6'), straw: hex('#d8bf84'), straw2: hex('#b99c62'), shoji: hex('#efe6ca'),
};
const FIELD = ['#b9aa8b', '#cbbd9c', '#a8a28f', '#b7a183', '#aaae9f'].map(hex);
const WET = ['#5c5f52', '#6d6858'].map(hex);
const ID = {
  wall: 0.14, shoji: 0.165, lattice: 0.235, wood: 0.26, plank: 0.265, roof: 0.48, thatch: 0.485, thatchEdge: 0.44, tile: 0.4, rib: 0.405,
  namako: 0.445, stone: 0.1, stone2: 0.145, pave: 0.115, cloth: 0.3, dye: 0.289, red: 0.98, lantern: 0.986, lamp: 0.572, leaf: 0.31, leafTop: 0.345, trunk: 0.22, misc: 0.18, crest: 0.56,
};

// ---------------------------------------------------------------------------------------------
// Land
// ---------------------------------------------------------------------------------------------
function axis(from, to, fineFrom, fineTo, fine, coarse) {
  const out = [];
  let v = from;
  while (v < to) { out.push(v); v += v >= fineFrom && v < fineTo ? fine : coarse; }
  out.push(to);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Where the woods stand. The same figure plants the trees (groveInstances) and darkens the floor
// under them (a vertex channel of the land), so the two can never disagree.
// ---------------------------------------------------------------------------------------------
const F = Math.fround, fr = (v) => v - Math.floor(v);
const hash11 = (x) => { let p = fr(F(x * 0.1031)); p = F(p * F(p + 33.33)); p = F(p * F(p + p)); return fr(p); };
const hash21 = (x, y) => {
  let a = fr(F(x * 0.1031)), b = fr(F(y * 0.1031)), c = fr(F(x * 0.1031));
  const d = F(a * F(b + 33.33) + b * F(c + 33.33) + c * F(a + 33.33));
  a = F(a + d); b = F(b + d); c = F(c + d);
  return fr(F(F(a + b) * c));
};
const vnoise = (x, y) => {
  const i = Math.floor(x), j = Math.floor(y), u0 = x - i, v0 = y - j;
  const u = u0 * u0 * (3 - 2 * u0), v = v0 * v0 * (3 - 2 * v0);
  return mix(mix(hash21(i, j), hash21(i + 1, j), u), mix(hash21(i, j + 1), hash21(i + 1, j + 1), u), v);
};
function woods(x, z) {
  const d = inland(x, z), y = landLocal(x, z);
  const headland = smoothstep(290, 360, Math.abs(x)) * (1 - smoothstep(60, 150, d));
  if (y < 9 - 5.5 * headland || d < 52 - 40 * headland) return 0;
  // (the terraced fields keep their own ground: the same rule as fsLand lays them by)
  if (d > 50 && y < 31 && Math.abs(x) < 900) {
    const lv = Math.floor(y / 3.3), skew = hash11(F(lv * 3.1)) * 7;
    const mid = (Math.floor(x / 27 + skew) + 0.5 - skew) * 27;
    if (vnoise(mid * 0.0105 + 21, lv * 0.21 + 21) > 0.415) return 0;
  }
  const g = vnoise(x * 0.0105 + 0.004 * z + 5, y * 0.047 + z * 0.006 + 5) + 0.5 * (vnoise(x * 0.031 + 9, z * 0.031 + 9) - 0.5);
  return smoothstep(0.5, 0.66, g + 0.34 * headland) * smoothstep(9 - 5.5 * headland, 20 - 9 * headland, y);
}

/**
 * Every tree of the woods: eight floats each (foot x, y, z, its own number; half width, height,
 * 1 for a cedar, how high up the hill 0..1). They are printed upright, turned to the eye.
 */
export function groveInstances() {
  const out = [];
  const R = rng(1831);
  const clear = [[PLACES.shrine.x + 6, PLACES.shrine.z, 16], [PLACES.lantern.x, PLACES.lantern.z, 13], [385, -84, 10], [373, -93, 9]];
  const plant = (x0, x1, step, k) => {
    for (let row = 0, z0 = -250; z0 < 1230; z0 += step * 0.96, row++) {
      for (let x = x0 + (row & 1) * step * 0.5; x < x1; x += step) {
        const px = x + (R() - 0.5) * step * 0.8, pz = z0 + (R() - 0.5) * step * 0.8, pick = R(), a = R(), b = R();
        const d = woods(px, pz);
        if (d <= 0.02 || pick > d * 1.15) continue;
        if (clear.some(([cx, cz, r]) => Math.hypot(px - cx, pz - cz) < r)) continue;
        const y = landLocal(px, pz);
        const cedar = vnoise(px * 0.031 + 3, pz * 0.047 + 11) > 0.63 ? 1 : 0;
        const size = k * (0.82 + 0.42 * a * a + 0.16 * b);
        out.push(px, y - 0.2, pz, R(), size * (cedar ? 1.85 : 2.75), size * (cedar ? 6.6 : 4.5), cedar, Math.min(y / 130, 1));
      }
    }
  };
  plant(-760, 760, 5.1, 1);
  plant(-2350, -760, 10.5, 1.65);
  plant(760, 2350, 10.5, 1.65);
  return new Float32Array(out);
}

/** The ground as a height grid, fine round the cove and coarse along the far coast. */
export function landMesh() {
  const xs = axis(-3100, 3100, -760, 760, 8, 65);
  const zs = axis(-260, 1400, -260, 330, 7, 60);
  const nx = xs.length, nz = zs.length;
  const verts = new Float32Array(nx * nz * 10);
  const hs = new Float32Array(nx * nz);
  let o = 0;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = xs[i], z = zs[j];
      const h = landLocal(x, z);
      hs[j * nx + i] = h;
      const e = 2;
      const n = v3.norm([landLocal(x - e, z) - landLocal(x + e, z), 2 * e, landLocal(x, z - e) - landLocal(x, z + e)]);
      verts.set([x, h, z, n[0], n[1], n[2], inland(x, z), h > 3 ? woods(x, z) : 0, 0, 0.62], o);
      o += 10;
    }
  }
  const idx = [];
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      if (Math.max(hs[a], hs[b], hs[c], hs[d]) < -6.5) continue; // open sea bed: never seen
      idx.push(a, c, b, b, c, d);
    }
  }
  return { verts, idx: new Uint32Array(idx) };
}

// ---------------------------------------------------------------------------------------------
// Small tools of the block-cutter
// ---------------------------------------------------------------------------------------------
// The coast is cut twice: in full for when the boat lies near it, and in a lighter block (LOW) for
// when it is only a distance across the water. Every object draws its chances from a stream of its
// own, seeded by where it stands, so both cuts put every house and tree in the same place.
let LOW = false;
const seeded = (x, z, k = 0) => rng((Math.imul(Math.round(x * 7.1) + 4096, 73856093) ^ Math.imul(Math.round(z * 5.3) + 4096, 19349663) ^ k) >>> 0);

/** A faceted post or log from a to b, tapering from r0 to r1. */
function tube(B, a, b, r0, r1, n, col, id, capCol = null, capId = id) {
  if (LOW) { n = 3; capCol = null; }
  const d = v3.norm(v3.sub(b, a));
  const side = v3.norm(v3.cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  const up = v3.cross(side, d);
  const at = (p, r, i) => {
    const t = (i / n) * TAU, c = Math.cos(t) * r, s = Math.sin(t) * r;
    return [p[0] + side[0] * c + up[0] * s, p[1] + side[1] * c + up[1] * s, p[2] + side[2] * c + up[2] * s];
  };
  for (let i = 0; i < n; i++) B.quad(at(a, r0, i), at(a, r0, i + 1), at(b, r1, i + 1), at(b, r1, i), shade(col, 0.9 + 0.1 * (i % 3)), id);
  if (capCol) for (let i = 0; i < n; i++) B.tri(b, at(b, r1, i), at(b, r1, i + 1), capCol, capId);
}

/**
 * One flat cushion of foliage as the prints cut it: a lobed rim, a low pale crown and a dark
 * hollow underside. Pines, shrubs, bamboo tufts and grassy mounds are all laid up from these.
 */
function pad(B, c, rx, rz, h, yaw, R, tones = [C.pineTop, C.pine, C.pineShade], ids = [ID.leafTop, ID.leaf], lobes = 6) {
  const cy = Math.cos(yaw), sn = Math.sin(yaw);
  const P = (x, y, z) => [c[0] + x * cy + z * sn, c[1] + y, c[2] - x * sn + z * cy];
  const outer = [], inner = [];
  const phase = R() * TAU;
  if (LOW) lobes = 4;
  for (let i = 0; i < lobes; i++) {
    const size = 0.84 + 0.32 * R();
    for (const [f, r] of LOW ? [[0, 0.76], [0.5, 1.02]] : [[0, 0.68], [0.3, 0.97], [0.7, 1.0]]) {
      const t = phase + ((i + f) / lobes) * TAU, rr = r * size;
      outer.push(P(Math.cos(t) * rx * rr, (R() - 0.5) * h * 0.2, Math.sin(t) * rz * rr));
      inner.push(P(Math.cos(t) * rx * rr * 0.62, h * (0.58 + 0.1 * R()), Math.sin(t) * rz * rr * 0.62));
    }
  }
  const crown = P(0, h, 0), belly = P(0, h * 0.14, 0), N = outer.length;
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N;
    B.quad(outer[i], outer[j], inner[j], inner[i], tones[1], ids[1]);
    B.tri(inner[i], inner[j], crown, tones[0], ids[0]);
    B.tri(belly, outer[j], outer[i], tones[2], ids[1]);
  }
}

const BUSH = [C.bushTop, C.bush, C.pineShade];
const MOUND = [C.grassTop, C.grass, C.grass];

function bush(B, _, x, y, z, r) {
  const R = seeded(x, z, 2);
  pad(B, [x, y + r * 0.1, z], r * 1.35, r * 1.05, r * 0.8, R() * TAU, R, BUSH, [ID.leafTop, ID.leaf], 5);
  if (!LOW) pad(B, [x + (R() - 0.5) * r * 1.4, y + r * 0.55, z + (R() - 0.5) * r * 0.5], r * 0.85, r * 0.7, r * 0.62, R() * TAU, R, BUSH, [ID.leafTop, ID.leaf], 5);
}

/** A black pine as Hiroshige draws it: a crooked, leaning trunk, limbs reaching out, flat tiers. */
function pine(B, _, x, z, size = 1, lean = null, reachOut = 0) {
  const R = seeded(x, z, 1);
  const g0 = landLocal(x, z), y0 = g0 - 0.5;
  const ht = (6.4 + 4.2 * R()) * size;
  const a = lean === null ? R() * TAU : lean + (R() - 0.5) * 0.5;
  const amt = (0.7 + 1.9 * R() + reachOut) * size;
  const ax = Math.cos(a), az = Math.sin(a), ph = R() * TAU, wig = (0.35 + 0.45 * R()) * size;
  const at = (u) => {
    const out = amt * Math.pow(u, 1.5), w = Math.sin(u * 7.4 + ph) * wig * u;
    return [x + ax * out - az * w, y0 + ht * u, z + az * out + ax * w];
  };
  const S = LOW ? 2 : 5, girth = 0.36 * size;
  for (let k = 0; k < S; k++) tube(B, at(k / S), at((k + 1) / S), girth * (1 - 0.64 * k / S), girth * (1 - 0.64 * (k + 1) / S), 5, C.trunk, ID.trunk);
  const pads = 3 + (R() < 0.5 ? 1 : 0);
  let side = R() * TAU;
  for (let k = 0; k < pads; k++) {
    const u = 0.46 + 0.45 * (k / pads) + 0.05 * R();
    side += 2.2 + 1.1 * R();
    const reach = (1.2 + 2.3 * (1 - u) + 0.9 * R()) * size;
    const from = at(u - 0.08);
    const c = [from[0] + Math.cos(side) * reach, y0 + ht * u + 0.25 * size, from[2] + Math.sin(side) * reach * 0.7];
    if (!LOW) tube(B, from, [c[0], c[1] + 0.12 * size, c[2]], 0.13 * size, 0.06 * size, 4, C.trunk, ID.trunk);
    const w = (3.0 - 1.5 * u + 0.8 * R()) * size;
    pad(B, c, w, w * 0.68, (0.72 + 0.3 * R()) * size, R() * TAU, R);
  }
  const t = at(1);
  pad(B, [t[0], t[1] - 0.2 * size, t[2]], (2.0 + 0.7 * R()) * size, 1.45 * size, 1.05 * size, R() * TAU, R);
  if (LOW) return;
  pad(B, [t[0] + (R() - 0.5) * 1.6 * size, t[1] + 0.45 * size, t[2]], 1.15 * size, 0.9 * size, 0.7 * size, R() * TAU, R);
  // a little knoll round the foot, so the tree stands on the hill and not on the paper
  pad(B, [x, g0 - 0.12, z], 1.9 * size, 1.5 * size, 0.42 * size, R() * TAU, R, MOUND, [0.665, 0.665], 5);
}

/** A stand of bamboo: pale culms leaning together, each with its plume of leaves. */
function bamboo(B, _, x, z, n = 7) {
  const R = seeded(x, z, 3);
  if (LOW) n = 3;
  for (let k = 0; k < n; k++) {
    const bx = x + (R() - 0.5) * 3.4, bz = z + (R() - 0.5) * 2.4, y = landLocal(bx, bz) - 0.3;
    const ht = 5 + 3 * R(), lx = (bx - x) * 0.55 + (R() - 0.5) * 0.8;
    const mid = [bx + lx * 0.35, y + ht * 0.62, bz], top = [bx + lx, y + ht, bz + (R() - 0.5) * 0.6];
    tube(B, [bx, y, bz], mid, 0.09, 0.075, 4, C.culm, ID.trunk);
    tube(B, mid, top, 0.075, 0.04, 4, C.culm, ID.trunk);
    for (let i = 0; i < 3; i++) {
      const c = v3.lerp(mid, top, 0.35 + 0.34 * i);
      pad(B, [c[0] + (R() - 0.5) * 0.9, c[1], c[2] + (R() - 0.5) * 0.6], 0.95 - 0.16 * i, 0.55, 0.34, R() * TAU, R, [C.bambooTop, C.bamboo, C.bush], [ID.leafTop, ID.leaf], 4);
    }
  }
}

/**
 * A roof of grey tiles with the long concave fall and lifted corners: ridge along local x.
 * P maps (x, y, z) in the building's frame to the village's.
 */
function tileRoof(B, P, yaw, o) {
  const { hl, hd, ridge, y, rise, up = 0.3, col = C.tile } = o;
  const nu = LOW ? 3 : o.nu || 6, nt = LOW ? 2 : o.nt || 3, caps = !LOW && o.caps;
  const prof = (t) => rise * Math.pow(1 - t, 1.5);
  const len = (t) => ridge + (hl - ridge) * Math.pow(t, 0.92);
  const dep = (t) => 0.16 + (hd - 0.16) * t;
  const lift = (u, t) => up * Math.pow(Math.abs(u), 5) * t * t;
  const front = (s, u, t) => P(u * len(t), y + prof(t) + lift(u, t), s * dep(t));
  const hip = (e, v, t) => P(e * len(t), y + prof(t) + lift(v, t), v * dep(t));
  const nv = Math.max(2, Math.round(nu / 3));
  const drop = (p, k) => [p[0], p[1] - k, p[2]];
  for (const s of [-1, 1]) {
    for (let j = 0; j < nt; j++) for (let i = 0; i < nu; i++) {
      const u0 = -1 + (2 * i) / nu, u1 = -1 + (2 * (i + 1)) / nu, t0 = j / nt, t1 = (j + 1) / nt;
      B.quad(front(s, u0, t0), front(s, u1, t0), front(s, u1, t1), front(s, u0, t1), shade(col, s < 0 ? 1.02 : 0.9), ID.rib);
    }
    for (let i = 0; i < nu; i++) {
      const u0 = -1 + (2 * i) / nu, u1 = -1 + (2 * (i + 1)) / nu;
      B.quad(front(s, u0, 1), front(s, u1, 1), drop(front(s, u1, 1), 0.3), drop(front(s, u0, 1), 0.3), shade(col, 0.6), ID.misc);
    }
  }
  for (const e of [-1, 1]) {
    for (let j = 0; j < nt; j++) for (let i = 0; i < nv; i++) {
      const v0 = -1 + (2 * i) / nv, v1 = -1 + (2 * (i + 1)) / nv, t0 = j / nt, t1 = (j + 1) / nt;
      B.quad(hip(e, v0, t0), hip(e, v1, t0), hip(e, v1, t1), hip(e, v0, t1), shade(col, 0.84), ID.rib);
    }
    for (let i = 0; i < nv; i++) {
      const v0 = -1 + (2 * i) / nv, v1 = -1 + (2 * (i + 1)) / nv;
      B.quad(hip(e, v0, 1), hip(e, v1, 1), drop(hip(e, v1, 1), 0.3), drop(hip(e, v0, 1), 0.3), shade(col, 0.55), ID.misc);
    }
    // the corner ridges sweeping down to the lifted eaves
    if (!LOW) for (const s of [-1, 1]) for (let j = 0; j < nt; j++) {
      const a = front(s, e, j / nt), b = front(s, e, (j + 1) / nt);
      tube(B, drop(a, -0.1), drop(b, -0.1), 0.15, 0.14, 4, shade(col, 0.72), ID.misc);
    }
  }
  B.quad(P(-hl + 0.1, y - 0.28, -hd + 0.1), P(hl - 0.1, y - 0.28, -hd + 0.1), P(hl - 0.1, y - 0.28, hd - 0.1), P(-hl + 0.1, y - 0.28, hd - 0.1), shade(col, 0.4), ID.misc);
  // the ridge: stacked courses and the horned end tiles
  B.box(P(0, y + rise + 0.17, 0), [ridge * 2 + 0.3, 0.44, 0.46], shade(col, 0.64), ID.misc, 0, yaw);
  if (LOW) return;
  B.box(P(0, y + rise + 0.47, 0), [ridge * 2 + 0.55, 0.16, 0.62], shade(col, 0.95), ID.tile, 0, yaw);
  for (const e of [-1, 1]) {
    B.box(P(e * (ridge + 0.3), y + rise + 0.42, 0), [0.34, 0.8, 0.74], shade(col, 0.6), ID.misc + 0.05, 0, yaw);
    tube(B, P(e * (ridge + 0.3), y + rise + 0.72, 0), P(e * (ridge + 0.72), y + rise + 1.18, 0), 0.14, 0.02, 4, shade(col, 0.6), ID.misc + 0.05);
  }
  // round end tiles ranged along the front eave
  if (caps) {
    const n = Math.floor((hl * 2) / 0.66);
    for (let k = 0; k <= n; k++) {
      const u = -1 + (2 * k) / n;
      const c = drop(front(-1, u, 1), 0.08);
      for (let i = 0; i < 6; i++) {
        const t0 = (i / 6) * TAU, t1 = ((i + 1) / 6) * TAU;
        B.tri([c[0], c[1], c[2] - 0.07], [c[0] + Math.cos(t0) * 0.19, c[1] + Math.sin(t0) * 0.19, c[2] - 0.05], [c[0] + Math.cos(t1) * 0.19, c[1] + Math.sin(t1) * 0.19, c[2] - 0.05], shade(col, 1.25), 0.45);
      }
    }
  }
}

/** A deep hipped thatch, swelling a little in the slope, with a thick trimmed eave and bound ridge. */
function thatchRoof(B, R, P, yaw, w, d, base, rise, col) {
  const ring = (x, z, y, sag = 0) => [P(-x, y, -z), P(0, y - sag, -z), P(x, y, -z), P(x, y, z), P(0, y - sag, z), P(-x, y, z)];
  const ox = w / 2 + 0.95, oz = d / 2 + 1.1, ridge = w * 0.25;
  const e = ring(ox, oz, base + 0.04, 0.05);
  const m = ring(ox + (ridge - ox) * 0.4, oz * 0.66, base + rise * 0.56);
  const t = ring(ridge, 0.2, base + rise);
  const f = [1.02, 1.02, 0.84, 0.9, 0.9, 0.84];
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    B.quad(e[i], e[j], m[j], m[i], shade(col, f[i]), ID.thatch);
    B.quad(m[i], m[j], t[j], t[i], shade(col, f[i] * 0.93), ID.thatch);
  }
  const under = ring(ox - 0.22, oz - 0.24, base - 0.42, 0.04);
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    B.quad(under[i], under[j], e[j], e[i], shade(col, 0.64 + 0.06 * (i & 1)), ID.thatchEdge);
  }
  B.quad(under[0], under[2], under[3], under[5], shade(col, 0.38), ID.misc);
  B.box(P(0, base + rise + 0.1, 0), [ridge * 2 + 0.55, 0.36, 0.7], shade(col, 0.56), ID.wood, 0, yaw);
  const n = 2 + (R() < 0.5 ? 1 : 0);
  if (LOW) return;
  for (let k = 0; k <= n; k++) B.box(P(-ridge + (2 * ridge * k) / n, base + rise + 0.3, 0), [0.17, 0.15, 1.05], C.dark, ID.misc, 0, yaw);
  B.box(P(0, base + rise + 0.45, 0), [ridge * 2 + 0.7, 0.1, 0.12], C.dark, ID.misc, 0, yaw);
  for (const s of [-1, 1]) for (const k of [-1, 1]) {
    B.beam(P(s * (ridge + 0.18), base + rise - 0.1, -k * 0.42), P(s * (ridge + 0.34), base + rise + 0.78, k * 0.34), 0.055, C.board, ID.wood);
  }
}

/** Fitted stone: courses of unequal blocks laid along a straight face from ground to floor. */
function ishigaki(B, R, P, yaw, u0, u1, at, y0, along) {
  if (LOW) return;
  let u = u0;
  while (u < u1 - 0.2) {
    const len = Math.min(0.55 + 0.75 * R(), u1 - u);
    const mid = u + len / 2;
    const p = along ? P(mid, 0, at) : P(at, 0, mid);
    const g = landLocal(p[0], p[2]) - y0 - 0.25;
    for (let top = -0.12; top > g; top -= 0.44) {
      const h = 0.4 + 0.06 * R(), out = (Math.sign(at) || 1) * 0.13 * R();
      const c = along ? P(mid + (R() - 0.5) * 0.12, top - h / 2, at + out) : P(at + out, top - h / 2, mid + (R() - 0.5) * 0.12);
      const size = along ? [len - 0.05, h, 0.3] : [0.3, h, len - 0.05];
      const k = R();
      B.box(c, size, shade(C.stone, 0.82 + 0.34 * k), k > 0.5 ? ID.stone2 : ID.stone, 0, yaw);
    }
    u += len;
  }
}

/** A short run of brushwood fence between its posts. */
function fence(B, R, x0, z0, x1, z1) {
  if (LOW) return;
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 1.3));
  for (let k = 0; k <= n; k++) {
    const x = x0 + ((x1 - x0) * k) / n, z = z0 + ((z1 - z0) * k) / n, y = landLocal(x, z);
    B.beam([x, y - 0.3, z], [x, y + 1.15, z], 0.065, C.post, ID.wood);
    if (k === n) break;
    const xb = x0 + ((x1 - x0) * (k + 1)) / n, zb = z0 + ((z1 - z0) * (k + 1)) / n, yb = landLocal(xb, zb);
    B.quad([x, y + 0.12, z], [xb, yb + 0.12, zb], [xb, yb + 0.9 + 0.08 * R(), zb], [x, y + 0.9 + 0.08 * R(), z], shade(C.straw2, 0.82 + 0.14 * R()), ID.plank);
    for (const h of [0.34, 0.76]) B.beam([x, y + h, z - 0.04], [xb, yb + h, zb - 0.04], 0.03, C.dark, ID.misc);
  }
}

/** A paper lantern: ribbed belly, black caps. */
function chochin(B, c, r, col, id = ID.lantern) {
  if (LOW) return;
  const rows = [[-1.18, 0.55], [-0.78, 0.92], [0, 1.0], [0.78, 0.92], [1.18, 0.55]];
  for (let j = 0; j < rows.length - 1; j++) {
    tube(B, [c[0], c[1] + rows[j][0] * r, c[2]], [c[0], c[1] + rows[j + 1][0] * r, c[2]], rows[j][1] * r, rows[j + 1][1] * r, 8, j & 1 ? col : shade(col, 0.92), id);
  }
  for (const s of [-1, 1]) tube(B, [c[0], c[1] + s * r * 1.14, c[2]], [c[0], c[1] + s * r * 1.42, c[2]], r * 0.56, r * 0.52, 8, C.dark, ID.misc, C.dark);
  B.beam([c[0], c[1] + r * 1.4, c[2]], [c[0], c[1] + r * 2.0, c[2]], 0.018, C.dark, ID.misc);
}

/** The house crest, dyed white: a ring round three waves, facing -z (or +z with face = 1). */
function crest(B, cx, cy, z, r, ink = ID.dye) {
  if (LOW) return;
  const N = 14;
  for (let i = 0; i < N; i++) {
    const t0 = (i / N) * TAU, t1 = ((i + 1) / N) * TAU;
    B.quad([cx + Math.cos(t0) * r * 0.7, cy + Math.sin(t0) * r * 0.7, z], [cx + Math.cos(t1) * r * 0.7, cy + Math.sin(t1) * r * 0.7, z], [cx + Math.cos(t1) * r, cy + Math.sin(t1) * r, z], [cx + Math.cos(t0) * r, cy + Math.sin(t0) * r, z], C.paper, ink);
  }
  for (let w = 0; w < 3; w++) {
    const yy = cy + (w - 1.2) * r * 0.3;
    for (let i = 0; i < 4; i++) {
      const x0 = cx - r * 0.54 + i * r * 0.27, x1 = x0 + r * 0.27;
      const b0 = r * 0.09 * (i & 1), b1 = r * 0.09 * ((i + 1) & 1);
      B.quad([x0, yy + b0, z], [x1, yy + b1, z], [x1, yy + b1 + r * 0.14, z], [x0, yy + b0 + r * 0.14, z], C.paper, ink);
    }
  }
}

/** A tall banner on a bamboo pole, its cloth tied along one side. */
function nobori(B, x, y, z, col, h = 6.4) {
  tube(B, [x, y - 0.4, z], [x, y + h, z], 0.075, 0.05, 5, C.culm, ID.trunk);
  B.beam([x, y + h - 0.12, z], [x + 1.2, y + h - 0.12, z], 0.035, C.culm, ID.trunk);
  const top = y + h - 0.18, bot = y + h * 0.3;
  const N = 6;
  for (let k = 0; k < N; k++) {
    const a = top + ((bot - top) * k) / N, b = top + ((bot - top) * (k + 1)) / N;
    const sa = Math.sin(k * 1.1) * 0.07, sb = Math.sin((k + 1) * 1.1) * 0.07;
    B.quad([x + 0.09, a, z + sa], [x + 1.12, a, z - sa], [x + 1.12, b, z - sb], [x + 0.09, b, z + sb], col, ID.cloth);
    B.box([x + 0.06, a - 0.05, z], [0.16, 0.09, 0.12], C.white, ID.dye);
  }
  if (LOW) return;
  crest(B, x + 0.6, top - 0.62, z - 0.13, 0.36);
  // brushed characters down the cloth
  for (let k = 0; k < 3; k++) {
    const cy = top - 1.5 - k * 0.72;
    if (cy < bot + 0.3) break;
    for (const [dx, dy, w, hh, p] of [[0, 0.2, 0.5, 0.075, 0], [0.02, 0.0, 0.34, 0.065, 0.12], [-0.12, -0.14, 0.075, 0.28, 0.3], [0.13, -0.15, 0.075, 0.25, -0.34]]) {
      B.box([x + 0.6 + dx, cy + dy, z - 0.12], [w * 1.1, hh * 1.3, 0.03], C.paper, ID.dye, p + 0.08 * Math.sin(k * 3 + dx * 20));
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Buildings and things
// ---------------------------------------------------------------------------------------------

function house(B, _, x, z, yaw, w, d) {
  const R = seeded(x, z, 4);
  const cy = Math.cos(yaw), sn = Math.sin(yaw);
  // On a slope the house stands level on a platform of fitted stone (ishigaki), built up on the
  // downhill side: the floor is set at the highest corner of the ground beneath it.
  const corner = (sx, sz) => landLocal(x + (sx * w / 2) * cy + (sz * d / 2) * sn, z - (sx * w / 2) * sn + (sz * d / 2) * cy);
  const hs = [corner(-1.2, -1.2), corner(1.2, -1.2), corner(-1.2, 1.2), corner(1.2, 1.2), corner(0, -1.3), corner(0, 1.3), corner(-1.3, 0), corner(1.3, 0), landLocal(x, z)];
  const lo = Math.min(...hs), hi = Math.max(...hs);
  if (hi - lo > 2.2) return; // never perch a lone cottage on a steep hillside
  const y0 = (lo + hi) * 0.5 + 0.15;
  const P = (lx, ly, lz) => [x + lx * cy + lz * sn, y0 + ly, z - lx * sn + lz * cy];
  const bx = (lx, ly, lz, sx, sy, sz, col, id, pitch = 0) => B.box(P(lx, ly, lz), [sx, sy, sz], col, id, pitch, yaw);
  // the yard: an earth core sunk well below the ground, faced with stone, floored flat
  B.box([x, (lo - 4.5 + y0 - 0.12) / 2, z], [w + 1.5, y0 - 0.12 - lo + 4.5, d + 1.4], shade(C.earth, 0.86), ID.stone, 0, yaw);
  const px = w / 2 + 0.85, pz = d / 2 + 0.8;
  ishigaki(B, R, P, yaw, -px, px, -pz, y0, true);
  for (const s of [-1, 1]) ishigaki(B, R, P, yaw, -pz, pz, s * px, y0, false);
  bx(0, -0.07, 0, w + 1.95, 0.13, d + 1.85, shade(C.stone2, 0.94 + 0.08 * R()), ID.stone2);

  const wallH = 2.4;
  const tiled = R() < 0.24;
  const warm = shade(C.plaster, 0.93 + 0.1 * R());
  bx(0, wallH / 2 - 0.08, 0, w, wallH + 0.16, d, warm, ID.wall);
  bx(0, 0.38, 0, w + 0.09, 0.8, d + 0.09, shade(C.board, 0.9 + 0.2 * R()), ID.plank);
  const bays = Math.max(3, Math.round(w / 2.1)), bw = w / bays;
  const roof = () => {
    if (tiled) {
      tileRoof(B, P, yaw, { hl: w / 2 + 0.8, hd: d / 2 + 1.0, ridge: w * 0.3, y: wallH + 0.12, rise: 1.75 + 0.45 * R(), up: 0.34, col: shade(C.tile, 0.92 + 0.18 * R()) });
    } else {
      thatchRoof(B, R, P, yaw, w, d, wallH + 0.06, 2.45 + 0.85 * R(), shade(R() < 0.5 ? C.thatch : C.thatch2, 0.94 + 0.12 * R()));
    }
  };
  if (LOW) {
    // from across the water a house is its roof, a dark door and one pale screen
    bx(-w * 0.2, 0.95, -d / 2 - 0.06, w * 0.22, 1.9, 0.06, C.dark, ID.misc);
    bx(w * 0.2, 1.34, -d / 2 - 0.06, w * 0.32, 1.4, 0.06, C.shoji, ID.shoji);
    roof();
    return;
  }
  for (let k = 0; k <= bays; k++) bx(-w / 2 + k * bw, wallH / 2, -d / 2 - 0.02, 0.17, wallH, 0.17, C.timber, ID.wood);
  for (const sx of [-1, 1]) bx(sx * w / 2, wallH / 2, d / 2, 0.2, wallH, 0.2, C.timber, ID.wood);
  bx(0, wallH - 0.16, -d / 2 - 0.05, w + 0.34, 0.2, 0.16, C.board, ID.wood);
  // the seaward front: a doorway under its curtain, papered screens, lattice windows
  const door = Math.floor(R() * bays);
  const cloth = [C.indigo, C.indigo, C.persimmon, C.ochre][Math.floor(R() * 4)];
  let verandaFrom = -1, verandaTo = -1;
  for (let k = 0; k < bays; k++) {
    const m = -w / 2 + (k + 0.5) * bw, f = -d / 2 - 0.06;
    if (k === door) {
      bx(m, 0.93, f + 0.02, bw * 0.74, 1.88, 0.06, C.dark, ID.misc);
      for (let i = -1; i <= 1; i++) bx(m + i * bw * 0.245, 1.5 - 0.03 * Math.abs(i), f - 0.07, bw * 0.215, 0.76, 0.05, cloth, ID.cloth);
      const c = P(m, 1.56, f - 0.11);
      B.box(c, [0.17, 0.17, 0.03], C.paper, ID.crest, 0.785, yaw);
      bx(m, 1.94, f - 0.07, bw * 0.84, 0.09, 0.09, C.dark, ID.misc);
    } else if (R() < 0.58) {
      bx(m, 1.34, f, bw * 0.8, 1.42, 0.05, C.shoji, ID.shoji);
      for (const i of [-1, 0, 1]) bx(m + i * bw * 0.2, 1.34, f - 0.04, 0.035, 1.42, 0.03, C.timber, ID.lattice);
      for (const h of [0.64, 1.0, 1.36, 1.72, 2.04]) bx(m, h, f - 0.04, bw * 0.8, 0.035, 0.03, C.timber, ID.lattice);
      if (verandaFrom < 0) verandaFrom = k;
      verandaTo = k;
    } else {
      bx(m, 1.45, f, bw * 0.78, 1.02, 0.05, C.dark, ID.misc);
      for (let i = 0; i < 6; i++) bx(m + (i - 2.5) * bw * 0.122, 1.45, f - 0.05, 0.065, 1.02, 0.05, shade(C.timber, 1.08), ID.lattice);
      bx(m, 1.99, f - 0.04, bw * 0.86, 0.09, 0.1, C.board, ID.wood);
    }
  }
  if (verandaFrom >= 0 && R() < 0.75) {
    const a = -w / 2 + verandaFrom * bw, b = -w / 2 + (verandaTo + 1) * bw;
    bx((a + b) / 2, 0.44, -d / 2 - 0.44, b - a, 0.1, 0.76, C.deck, ID.wood);
    for (let u = a + 0.15; u <= b - 0.1; u += Math.max(b - a - 0.3, 0.5) / 2) bx(u, 0.2, -d / 2 - 0.76, 0.11, 0.42, 0.11, C.post, ID.wood);
  }
  roof();
  if (R() < 0.34) {
    const side = R() < 0.5 ? -1 : 1, sw = 1.6 + 1.1 * R(), sd = d * (0.55 + 0.25 * R());
    bx(side * (w / 2 + sw / 2), 0.8, 0.2, sw, 1.75, sd, shade(C.board, 1.12), ID.plank);
    B.quad(P(side * (w / 2 - 0.1), 2.14, -sd / 2 - 0.2), P(side * (w / 2 - 0.1), 2.14, sd / 2 + 0.6), P(side * (w / 2 + sw + 0.4), 1.6, sd / 2 + 0.6), P(side * (w / 2 + sw + 0.4), 1.6, -sd / 2 - 0.2), shade(C.thatch2, 0.9), ID.thatch);
  }
  // things set down about the door
  const dm = -w / 2 + (door + 0.5) * bw;
  if (R() < 0.6) { const c = P(dm + bw * 0.62, 0, -d / 2 - 0.5); tub(B, c[0], y0, c[2], 0.33, 0.52, false); }
  if (R() < 0.4) { const c = P(dm - bw * 0.62, 0, -d / 2 - 0.45); basket(B, c[0], y0, c[2], 0.34, 0.3, R() < 0.5); }
  if (R() < 0.2) { const c = P(dm - bw * 0.46, 1.7, -d / 2 - 0.45); chochin(B, c, 0.2, C.paper, ID.lamp); }
  // shrubs at the shoulders of the yard, and here and there a brushwood fence below it
  for (const s of [-1, 1]) {
    if (R() < 0.35) continue;
    const c = P(s * (w / 2 + 1.35 + 0.4 * R()), 0, (R() - 0.3) * d * 0.7);
    bush(B, R, c[0], landLocal(c[0], c[2]), c[2], 0.75 + 0.55 * R());
  }
  if (R() < 0.45) {
    const a = P(-w / 2 - 1.2, 0, -d / 2 - 2.5), b = P(-w * 0.08 + (R() - 0.5), 0, -d / 2 - 2.6);
    if (inland(a[0], a[2]) > 9) fence(B, R, a[0], a[2], b[0], b[2]);
  } else if (R() < 0.5) {
    const c = P((R() - 0.5) * w, 0, -d / 2 - 1.9);
    bush(B, R, c[0], landLocal(c[0], c[2]), c[2], 0.6 + 0.4 * R());
  }
}

/** A beached skiff: a simple open hull lying on its bilge. */
function skiff(B, x, z, yaw, tilt) {
  const y0 = landLocal(x, z) + 0.25;
  const cy = Math.cos(yaw), sn = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
  const P = (lx, ly, lz) => { const y1 = ly * ct - lz * st, z1 = ly * st + lz * ct; return [x + lx * cy + z1 * sn, y0 + y1, z - lx * sn + z1 * cy]; };
  const N = 8, L = 6.6;
  const half = (u) => 0.84 * (u < 0.35 ? 0.72 + 0.8 * u : 1 - Math.pow((u - 0.35) / 0.65, 2.2));
  const keel = (u) => 0.58 * Math.pow(Math.max(u - 0.55, 0) / 0.45, 1.6);
  for (let i = 0; i < N; i++) {
    const u0 = i / N, u1 = (i + 1) / N;
    for (const s of [-1, 1]) {
      const k0 = P((u0 - 0.5) * L, keel(u0), 0), k1 = P((u1 - 0.5) * L, keel(u1), 0);
      const m0 = P((u0 - 0.5) * L, 0.32 + keel(u0) * 0.85, s * half(u0) * 0.86), m1 = P((u1 - 0.5) * L, 0.32 + keel(u1) * 0.85, s * half(u1) * 0.86);
      const g0 = P((u0 - 0.5) * L, 0.72 + keel(u0) * 0.75, s * half(u0)), g1 = P((u1 - 0.5) * L, 0.72 + keel(u1) * 0.75, s * half(u1));
      B.quad(k0, k1, m1, m0, shade(C.board, s > 0 ? 1.05 : 0.9), ID.wood);
      B.quad(m0, m1, g1, g0, shade(C.deck, s > 0 ? 1 : 0.86), ID.wood + 0.045);
      B.beam(g0, g1, 0.05, C.board, ID.misc);
    }
  }
  B.quad(P(-L / 2, 0, 0), P(-L / 2, 0.72, -half(0)), P(-L / 2, 0.72, half(0)), P(-L / 2, 0, 0), shade(C.deck, 0.8), ID.wood + 0.045);
  if (LOW) return;
  for (const u of [0.22, 0.5, 0.72]) B.beam(P((u - 0.5) * L, 0.6 + keel(u) * 0.75, -half(u)), P((u - 0.5) * L, 0.6 + keel(u) * 0.75, half(u)), 0.06, C.post, ID.wood);
}

function rack(B, _, x, z, yaw, len, fish = false) {
  if (LOW) return;
  const R = seeded(x, z, 5);
  const cy = Math.cos(yaw), sn = Math.sin(yaw);
  const y0 = landLocal(x, z);
  const P = (lx, ly, lz) => [x + lx * cy + lz * sn, y0 + ly, z - lx * sn + lz * cy];
  for (const e of [-1, 1]) {
    B.beam(P(e * len / 2, -0.3, -0.7), P(e * len / 2, 2.7, 0.08), 0.075, C.post, ID.wood);
    B.beam(P(e * len / 2, -0.3, 0.7), P(e * len / 2, 2.7, -0.08), 0.075, C.post, ID.wood);
  }
  B.beam(P(-len / 2 - 0.4, 2.46, 0), P(len / 2 + 0.4, 2.46, 0), 0.065, C.post, ID.wood);
  if (fish) {
    // split fish strung up to dry in two ranks
    for (const h of [2.4, 1.55]) {
      if (h < 2) B.beam(P(-len / 2, h + 0.04, 0), P(len / 2, h + 0.04, 0), 0.035, C.post, ID.wood);
      for (let u = -len / 2 + 0.3; u < len / 2 - 0.2; u += 0.36 + 0.1 * R()) {
        const l = 0.48 + 0.2 * R(), sw = (R() - 0.5) * 0.14;
        const col = shade(R() < 0.65 ? C.dried : C.fish, 0.9 + 0.2 * R());
        B.quad(P(u - 0.02, h - 0.05, 0), P(u - 0.14, h - l * 0.55, sw), P(u, h - l, sw), P(u + 0.14, h - l * 0.55, sw), col, ID.tile);
        B.tri(P(u, h - l, sw), P(u - 0.1, h - l - 0.15, sw), P(u + 0.1, h - l - 0.15, sw), shade(col, 0.8), ID.misc);
      }
    }
    return;
  }
  // a net hung to dry, falling in folds between its ties
  const N = 12;
  const drop = [];
  for (let i = 0; i <= N; i++) drop.push(0.62 + 0.5 * Math.abs(Math.sin((i / N) * Math.PI * 3)) + 0.18 * R());
  for (let i = 0; i < N; i++) {
    const a = -len / 2 + (i / N) * len, b = -len / 2 + ((i + 1) / N) * len;
    const za = i & 1 ? 0.3 : 0.05, zb = i & 1 ? 0.05 : 0.3;
    B.quad(P(a, 2.42, 0), P(b, 2.42, 0), P(b, drop[i + 1], zb), P(a, drop[i], za), shade(C.net, i & 1 ? 1.06 : 0.84), ID.cloth);
    B.beam(P(a, drop[i], za), P(b, drop[i + 1], zb), 0.028, C.board, ID.misc);
    if (i % 2 === 0) { const c = P(b, drop[i + 1] - 0.1, zb); B.box(c, [0.16, 0.2, 0.16], C.board, ID.wood, 0.5, yaw); }
  }
}

/** Coopered cedar fish tub (oke) with dark hoops. */
function tub(B, x, y0, z, r = 0.54, h = 0.56, withFish = true) {
  if (LOW) return;
  const N = 10, r0 = r * 0.86, r1 = r;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * TAU, a1 = ((i + 1) / N) * TAU;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    B.quad([x + c0 * r0, y0, z + s0 * r0], [x + c1 * r0, y0, z + s1 * r0], [x + c1 * r1, y0 + h, z + s1 * r1], [x + c0 * r1, y0 + h, z + s0 * r1], shade(C.deck, i & 1 ? 0.98 : 0.84), ID.wood);
    for (const f of [0.22, 0.72]) {
      const rf = (r0 + (r1 - r0) * f) * 1.035, yf = y0 + h * f;
      B.quad([x + c0 * rf, yf - 0.035, z + s0 * rf], [x + c1 * rf, yf - 0.035, z + s1 * rf], [x + c1 * rf, yf + 0.035, z + s1 * rf], [x + c0 * rf, yf + 0.035, z + s0 * rf], C.dark, ID.misc);
    }
    const ri = r1 * 0.82;
    B.quad([x + c0 * ri, y0 + h, z + s0 * ri], [x + c1 * ri, y0 + h, z + s1 * ri], [x + c1 * r1, y0 + h, z + s1 * r1], [x + c0 * r1, y0 + h, z + s0 * r1], shade(C.deck, 1.1), ID.wood + 0.05);
    B.tri([x, y0 + h - 0.1, z], [x + c1 * ri, y0 + h - 0.1, z + s1 * ri], [x + c0 * ri, y0 + h - 0.1, z + s0 * ri], withFish ? hex('#31506f') : C.dark, ID.misc);
  }
  if (withFish) for (let k = 0; k < 3; k++) fishShape(B, [x + (k - 1) * r * 0.4, y0 + h + 0.02 + 0.02 * k, z + (k & 1 ? 0.1 : -0.08)], r * 1.1, 0.5 + k * 0.45 - (k === 2 ? 1.5 : 0));
}

/** A bonito lying flat: dark back, silver belly, forked tail. */
function fishShape(B, c, len, yaw) {
  const cy = Math.cos(yaw), sn = Math.sin(yaw);
  const P = (u, v, h = 0) => [c[0] + u * len * cy + v * len * sn, c[1] + h, c[2] - u * len * sn + v * len * cy];
  const nose = P(0.5, 0), top = P(0.12, 0.19), tail = P(-0.34, 0), bot = P(0.12, -0.17), mid = P(0.1, 0, 0.07);
  B.tri(mid, nose, top, C.fishBack, 0.45); B.tri(mid, top, tail, C.fishBack, 0.45);
  B.tri(mid, tail, bot, C.fish, 0.45); B.tri(mid, bot, nose, C.fish, 0.45);
  B.tri(tail, P(-0.52, 0.15), P(-0.45, 0), C.fishBack, 0.45); B.tri(tail, P(-0.45, 0), P(-0.52, -0.15), C.fishBack, 0.45);
  B.box(P(0.3, 0.03, 0.065), [len * 0.045, 0.02, len * 0.045], C.hair, ID.crest + 0.1);
}

/** Flat-bottomed woven basket (kago) with a bound rim. */
function basket(B, x, y0, z, r = 0.46, h = 0.38, withFish = false) {
  if (LOW) return;
  const N = 10, r0 = r * 0.72, r1 = r;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * TAU, a1 = ((i + 1) / N) * TAU;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    const rm = (r0 + r1) / 2, am = (a0 + a1) / 2;
    // two ranks of weave, over and under
    B.quad([x + c0 * r0, y0, z + s0 * r0], [x + c1 * r0, y0, z + s1 * r0], [x + c1 * rm, y0 + h * 0.5, z + s1 * rm], [x + c0 * rm, y0 + h * 0.5, z + s0 * rm], shade(C.straw, i & 1 ? 1.0 : 0.76), ID.cloth);
    B.quad([x + c0 * rm, y0 + h * 0.5, z + s0 * rm], [x + c1 * rm, y0 + h * 0.5, z + s1 * rm], [x + c1 * r1, y0 + h, z + s1 * r1], [x + c0 * r1, y0 + h, z + s0 * r1], shade(C.straw, i & 1 ? 0.76 : 1.0), ID.cloth);
    const rr = r1 * 1.08;
    B.quad([x + c0 * rr, y0 + h - 0.05, z + s0 * rr], [x + c1 * rr, y0 + h - 0.05, z + s1 * rr], [x + c1 * rr, y0 + h + 0.035, z + s1 * rr], [x + c0 * rr, y0 + h + 0.035, z + s0 * rr], shade(C.straw2, 0.8), ID.wood);
    B.tri([x, y0 + h - 0.06, z], [x + c1 * r1 * 0.93, y0 + h - 0.02, z + s1 * r1 * 0.93], [x + c0 * r1 * 0.93, y0 + h - 0.02, z + s0 * r1 * 0.93], withFish ? hex('#31506f') : shade(C.straw2, 0.62), withFish ? ID.misc : ID.cloth + 0.05);
    void am;
  }
  if (withFish) for (let k = 0; k < 3; k++) fishShape(B, [x + (k - 1) * r * 0.34, y0 + h + 0.03 + 0.025 * k, z + (k & 1 ? 0.09 : -0.07)], r * 1.15, 1.9 + k * 0.8);
}

/** A slatted fish crate with its corner posts and a lashing of rope. */
function crate(B, x, y, z, sx, sy, sz, yaw, _) {
  if (LOW) return;
  const R = seeded(x, z + y, 6);
  const cy = Math.cos(yaw), sn = Math.sin(yaw);
  const P = (a, b, c) => [x + a * cy + c * sn, y + b, z - a * sn + c * cy];
  const col = shade(C.deck, 0.86 + 0.24 * R());
  B.box(P(0, sy / 2, 0), [sx - 0.1, sy - 0.04, sz - 0.1], shade(col, 0.62), ID.misc, 0, yaw);
  for (let k = 0; k < 3; k++) {
    const h = sy * (0.17 + 0.33 * k);
    for (const s of [-1, 1]) {
      B.box(P(0, h, s * (sz / 2 - 0.025)), [sx, sy * 0.23, 0.05], shade(col, 0.96 + 0.08 * (k & 1)), ID.wood, 0, yaw);
      B.box(P(s * (sx / 2 - 0.025), h, 0), [0.05, sy * 0.23, sz - 0.05], shade(col, 0.82), ID.wood, 0, yaw);
    }
  }
  for (const a of [-1, 1]) for (const c of [-1, 1]) B.box(P(a * sx / 2, sy / 2, c * sz / 2), [0.1, sy + 0.04, 0.1], C.post, ID.wood + 0.05, 0, yaw);
  B.box(P(0, sy + 0.02, 0), [sx, 0.05, sz], shade(col, 1.08), ID.plank, 0, yaw);
  for (const a of [-0.22, 0.22]) B.box(P(a * sx, sy / 2 + 0.03, 0), [0.04, sy + 0.04, sz + 0.07], C.straw2, ID.cloth, 0, yaw);
}

/** A sake barrel in its straw wrapping, roped, with a brand on the face. */
function barrel(B, x, y, z, r, h, brand) {
  if (LOW) return;
  const rows = [[0, 0.86], [0.18, 0.98], [0.5, 1.03], [0.82, 0.98], [1, 0.86]];
  for (let j = 0; j < 4; j++) tube(B, [x, y + rows[j][0] * h, z], [x, y + rows[j + 1][0] * h, z], rows[j][1] * r, rows[j + 1][1] * r, 10, shade(C.straw, j & 1 ? 1.04 : 0.94), ID.cloth, j === 3 ? C.straw2 : null, ID.wood);
  for (const f of [0.2, 0.84]) tube(B, [x, y + f * h - 0.03, z], [x, y + f * h + 0.03, z], r * 1.05, r * 1.05, 10, C.board, ID.misc);
  B.box([x, y + h * 0.52, z - r * 1.04], [r * 0.9, h * 0.38, 0.04], brand, ID.cloth + 0.05);
  B.box([x, y + h * 0.52, z - r * 1.07], [r * 0.28, h * 0.24, 0.03], C.paper, ID.crest);
}

/** White-plastered storehouse (kura): lattice-tiled skirt, heavy shutter, a tiled roof. */
function kura(B, _, x, z, yaw, w = 7.4, d = 5.8) {
  const R = seeded(x, z, 7);
  const cy = Math.cos(yaw), sn = Math.sin(yaw);
  const corner = (sx, sz) => landLocal(x + (sx * w / 2) * cy + (sz * d / 2) * sn, z - (sx * w / 2) * sn + (sz * d / 2) * cy);
  const lo = Math.min(corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1));
  const hi = Math.max(corner(-1, -1), corner(1, -1), corner(-1, 1), corner(1, 1));
  const y0 = hi + 0.35;
  const P = (lx, ly, lz) => [x + lx * cy + lz * sn, y0 + ly, z - lx * sn + lz * cy];
  const bx = (lx, ly, lz, sx, sy, sz, col, id) => B.box(P(lx, ly, lz), [sx, sy, sz], col, id, 0, yaw);
  B.box([x, (lo - 2.8 + y0 - 0.1) / 2, z], [w + 0.7, y0 - 0.1 - lo + 2.8, d + 0.7], shade(C.earth, 0.86), ID.stone, 0, yaw);
  ishigaki(B, R, P, yaw, -w / 2 - 0.45, w / 2 + 0.45, -d / 2 - 0.4, y0, true);
  for (const s of [-1, 1]) ishigaki(B, R, P, yaw, -d / 2 - 0.4, d / 2 + 0.4, s * (w / 2 + 0.45), y0, false);
  bx(0, -0.05, 0, w + 1.0, 0.12, d + 0.9, C.stone2, ID.stone2);
  const wallH = 4.2;
  bx(0, wallH / 2, 0, w, wallH, d, C.white, ID.wall);
  bx(0, 0.82, 0, w + 0.14, 1.64, d + 0.14, shade(C.tile, 0.72), ID.namako);
  bx(0, wallH - 0.34, 0, w + 0.2, 0.2, d + 0.2, shade(C.white, 0.9), ID.misc);
  // the one window, its thick plaster shutters standing open
  bx(w * 0.18, 2.9, -d / 2 - 0.05, 0.9, 0.82, 0.06, C.dark, ID.misc);
  for (const s of [-1, 1]) bx(w * 0.18 + s * 0.74, 2.9, -d / 2 - 0.16, 0.5, 0.96, 0.14, shade(C.white, 0.96), ID.misc);
  bx(-w * 0.2, 1.08, -d / 2 - 0.12, 1.3, 2.16, 0.12, C.board, ID.plank);
  bx(-w * 0.2, 2.34, -d / 2 - 0.34, 1.9, 0.14, 0.62, shade(C.tile, 0.8), ID.tile);
  tileRoof(B, P, yaw, { hl: w / 2 + 0.7, hd: d / 2 + 0.85, ridge: w * 0.42, y: wallH + 0.14, rise: 1.9, up: 0.24 });
}

/** Faceted woodblock sea crag: split planes, a mossed crown. */
function crag(B, R, x, z, k0 = 1) {
  const N = 7, rx = (2.4 + 2.2 * R()) * k0, rz = (1.9 + 1.7 * R()) * k0, h = (1.8 + 2.0 * R()) * k0;
  const top = [x + (R() - 0.5) * 1.2, h, z + (R() - 0.5) * 0.9];
  const ring = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + (R() - 0.5) * 0.35;
    const rad = 0.72 + 0.45 * R();
    ring.push([x + Math.cos(a) * rx * rad, -0.8, z + Math.sin(a) * rz * rad], [x + Math.cos(a) * rx * rad * 0.7, h * (0.45 + 0.3 * R()), z + Math.sin(a) * rz * rad * 0.7]);
  }
  for (let i = 0; i < N; i++) {
    const b0 = ring[i * 2], m0 = ring[i * 2 + 1], b1 = ring[((i + 1) % N) * 2], m1 = ring[((i + 1) % N) * 2 + 1];
    const k = 0.7 + 0.36 * ((i * 3) % 4) / 3;
    B.quad(b0, b1, m1, m0, shade(C.rock, k), ID.stone + (i & 1) * 0.045);
    B.tri(m0, m1, top, shade(C.rock, k * 1.24), ID.stone2 - (i & 1) * 0.045);
  }
  if (k0 >= 1 && R() < 0.6) pad(B, [top[0], h * 0.84, top[2]], rx * 0.5, rz * 0.45, 0.5, R() * TAU, R, MOUND, [ID.leafTop, ID.leaf], 5);
}

/** A stone lantern (tōrō). */
function toro(B, x, y, z, k = 1) {
  if (LOW && k < 1) return;
  tube(B, [x, y - 0.3, z], [x, y + 0.34 * k, z], 0.62 * k, 0.52 * k, 6, C.stone, ID.stone, C.stone2, ID.stone2);
  tube(B, [x, y + 0.34 * k, z], [x, y + 1.7 * k, z], 0.24 * k, 0.2 * k, 6, C.stone, ID.stone);
  tube(B, [x, y + 1.7 * k, z], [x, y + 1.96 * k, z], 0.3 * k, 0.56 * k, 6, C.stone2, ID.stone2, C.stone2);
  tube(B, [x, y + 1.96 * k, z], [x, y + 2.55 * k, z], 0.36 * k, 0.36 * k, 4, C.glow, ID.lamp);
  for (let i = 0; i < 4; i++) { const t = (i / 4) * TAU; B.beam([x + Math.cos(t) * 0.38 * k, y + 1.96 * k, z + Math.sin(t) * 0.38 * k], [x + Math.cos(t) * 0.38 * k, y + 2.55 * k, z + Math.sin(t) * 0.38 * k], 0.055 * k, C.stone, ID.stone); }
  tube(B, [x, y + 2.55 * k, z], [x, y + 2.66 * k, z], 0.82 * k, 0.78 * k, 6, shade(C.stone, 0.8), ID.stone);
  tube(B, [x, y + 2.66 * k, z], [x, y + 3.08 * k, z], 0.78 * k, 0.14 * k, 6, C.stone2, ID.stone2);
  tube(B, [x, y + 3.08 * k, z], [x, y + 3.4 * k, z], 0.17 * k, 0.03 * k, 6, C.stone, ID.stone);
}

/** A round-headed broadleaf tree: a short trunk under a dome of leaf cushions. */
function camphor(B, R, x, z, k = 1) {
  const g = landLocal(x, z), y = g + 2.2 * k;
  tube(B, [x, g - 0.5, z], [x + (R() - 0.5) * 0.8, y + 0.6 * k, z], 0.42 * k, 0.26 * k, 5, C.trunk, ID.trunk);
  for (const [dx, dy, dz, r] of [[-1.7, 0.1, -0.3, 1.9], [1.6, 0.3, 0.2, 2.0], [0, 0.5, -1.2, 2.2], [-0.7, 1.7, 0.4, 1.9], [0.9, 1.9, -0.2, 1.7], [0.1, 2.9, 0, 1.4]]) {
    pad(B, [x + (dx + 0.7 * (R() - 0.5)) * k, y + dy * k, z + (dz + 0.7 * (R() - 0.5)) * k], r * k, r * 0.8 * k, r * 0.66 * k, R() * TAU, R, BUSH, [ID.leafTop, ID.leaf], 5);
  }
}

/** The far ranges behind the coast, printed pale: wiped from a darker crest down into mist. */
function ranges(B) {
  const range = (z, base, amp, seed, top, foot, id) => {
    const N = 150, x0 = -5200, x1 = 5200;
    const h = (x) => {
      const taper = Math.min(1, Math.max(0, (5200 - Math.abs(x)) / 1300));
      const a = Math.abs(Math.sin(x * 0.00117 + seed)) * 0.55, b = Math.abs(Math.sin(x * 0.0029 + seed * 2.3)) * 0.27;
      const c = Math.abs(Math.sin(x * 0.0083 + seed * 5.1)) * 0.11, d = Math.abs(Math.sin(x * 0.021 + seed * 3.7)) * 0.035;
      return (base + amp * (a + b + c + d)) * taper;
    };
    for (let i = 0; i < N; i++) {
      const xa = x0 + ((x1 - x0) * i) / N, xb = x0 + ((x1 - x0) * (i + 1)) / N;
      const ha = h(xa), hb = h(xb), za = z + 60 * Math.sin(xa * 0.002 + seed), zb = z + 60 * Math.sin(xb * 0.002 + seed);
      // (r: how far the colour has given way to the sky; g: how deep the crest pigment lies)
      const cuts = [[1, top], [0.82, [top[0] + 0.06, top[1] * 0.72, 0]], [0.5, foot], [0, [foot[0] + 0.16, 0, 0]]];
      for (let k = 0; k < 3; k++) {
        const [fa, ca] = cuts[k], [fb, cb] = cuts[k + 1];
        B.wash([[xa, ha * fa - 4, za], [xb, hb * fa - 4, zb], [xb, hb * fb - 4, zb], [xa, ha * fb - 4, za]], [ca, ca, cb, cb], [0, 0, -1], id);
      }
    }
  };
  range(3300, 330, 420, 0.7, [0.52, 0.2, 0], [0.74, 0.06, 0], 0.014);
  range(2250, 190, 270, 3.9, [0.24, 0.72, 0], [0.55, 0.2, 0], 0.036);
}

/**
 * A squared block of dressed stone, cut by hand: its arrises are chamfered (catching the light
 * above, shadowed below, as the block cutter draws a step) and no corner is quite true.
 */
function dressed(B, R, centre, size, col, id, yaw = 0) {
  const h = [size[0] / 2, size[1] / 2, size[2] / 2];
  const b = Math.min(0.065, Math.min(...h) * 0.42);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const P = new Map();
  for (let k = 0; k < 8; k++) {
    const sg = [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1];
    const knock = R() < 0.14 ? 0.05 : 0; // (here and there a corner broken away)
    const j = [0, 1, 2].map((a) => (R() - 0.5) * 0.03 - sg[a] * knock);
    for (let face = 0; face < 3; face++) {
      const l = [0, 1, 2].map((a) => sg[a] * (h[a] - (a === face ? 0 : b)) + j[a]);
      P.set(k * 3 + face, [centre[0] + l[0] * cy + l[2] * sy, centre[1] + l[1], centre[2] - l[0] * sy + l[2] * cy]);
    }
  }
  const put = (pts, tone) => {
    const mid = pts.reduce((m, q) => v3.add(m, v3.scale(q, 1 / pts.length)), [0, 0, 0]);
    for (let n = 1; n + 1 < pts.length; n++) {
      const normal = v3.cross(v3.sub(pts[n], pts[0]), v3.sub(pts[n + 1], pts[0]));
      B.tri(pts[0], pts[n], pts[n + 1], shade(col, tone), id, v3.dot(normal, v3.sub(mid, centre)) < 0);
    }
  };
  // the six faces
  for (let face = 0; face < 3; face++) {
    const [u, w] = [0, 1, 2].filter((a) => a !== face);
    for (const s of [0, 1]) {
      const at = (i, k) => P.get(((s << face) | (i << u) | (k << w)) * 3 + face);
      put([at(0, 0), at(1, 0), at(1, 1), at(0, 1)], 1);
    }
  }
  // the twelve chamfers between them
  for (let along = 0; along < 3; along++) {
    const [u, w] = [0, 1, 2].filter((a) => a !== along);
    for (const su of [0, 1]) for (const sw of [0, 1]) {
      const k = (e) => (e << along) | (su << u) | (sw << w);
      const up = u === 1 ? su : w === 1 ? sw : -1; // (which way it leans, if it is a level edge)
      put([P.get(k(0) * 3 + u), P.get(k(1) * 3 + u), P.get(k(1) * 3 + w), P.get(k(0) * 3 + w)], up === 1 ? 1.14 : up === 0 ? 0.72 : 0.86);
    }
  }
  // and the eight little corners left over
  for (let k = 0; k < 8; k++) put([P.get(k * 3), P.get(k * 3 + 1), P.get(k * 3 + 2)], k & 2 ? 1.04 : 0.78);
}

/**
 * A face of fitted field stone (nozura-zumi): every stone its own many-sided cut, bevelled and set
 * proud of a dark bed, so the key block runs a line right round each one. The lowest course
 * stands in the tide and prints dark. `at(u, y, d)` places a point u along the face, y up and
 * d out from it.
 */
function fieldStone(B, R, at, u0, u1, y0, y1, cw = 1.2, ch = 0.66) {
  const rows = Math.max(1, Math.round((y1 - y0) / ch)), h = (y1 - y0) / rows;
  const cols = Math.ceil((u1 - u0) / cw) + 1;
  const W = (u1 - u0) / cw; // (cut in a frame of one stone to the unit, so they lie broader than tall)
  const seeds = [];
  for (let j = -1; j <= rows; j++) {
    const row = [];
    for (let i = -1; i <= cols; i++) row.push([i + (j & 1 ? 0.5 : 0) + 0.7 * (R() - 0.5), j + 0.5 + 0.56 * (R() - 0.5)]);
    seeds.push(row);
  }
  const clip = (poly, nx, ny, k) => { // keep what lies where n.p <= k
    const out = [];
    for (let n = 0; n < poly.length; n++) {
      const a = poly[n], b = poly[(n + 1) % poly.length];
      const da = nx * a[0] + ny * a[1] - k, db = nx * b[0] + ny * b[1] - k;
      if (da <= 0) out.push(a);
      if (da * db < 0) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    return out;
  };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < seeds[j + 1].length; i++) {
      const s = seeds[j + 1][i];
      let poly = [[s[0] - 1.6, s[1] - 1.6], [s[0] + 1.6, s[1] - 1.6], [s[0] + 1.6, s[1] + 1.6], [s[0] - 1.6, s[1] + 1.6]];
      poly = clip(clip(clip(clip(poly, -1, 0, 0), 1, 0, W), 0, -1, 0), 0, 1, rows);
      for (let dj = -1; dj <= 1; dj++) for (let di = -2; di <= 2; di++) {
        const t = seeds[j + 1 + dj] && seeds[j + 1 + dj][i + di];
        if (!t || t === s || poly.length < 3) continue;
        const nx = t[0] - s[0], ny = t[1] - s[1];
        poly = clip(poly, nx, ny, nx * (s[0] + t[0]) / 2 + ny * (s[1] + t[1]) / 2);
      }
      if (poly.length < 3) continue;
      const pts = poly.map((p) => [u0 + p[0] * cw, y0 + p[1] * h]);
      const cu = pts.reduce((a, p) => a + p[0], 0) / pts.length, cv = pts.reduce((a, p) => a + p[1], 0) / pts.length;
      const reach = pts.reduce((a, p) => a + Math.hypot(p[0] - cu, p[1] - cv), 0) / pts.length;
      if (reach < 0.14) continue;
      const draw = (p, g) => { const d = Math.hypot(p[0] - cu, p[1] - cv) || 1, k = Math.max(1 - g / d, 0.2); return [cu + (p[0] - cu) * k, cv + (p[1] - cv) * k]; };
      const out = 0.13 + 0.15 * R(), pick = R(), tone = R();
      const wet = cv < 0.34;
      const col = wet ? shade(WET[tone > 0.5 ? 1 : 0], 0.88 + 0.24 * pick) : shade(FIELD[Math.floor(tone * FIELD.length)], 0.9 + 0.18 * pick);
      const id = pick > 0.5 ? ID.stone2 : ID.stone;
      const back = pts.map((p) => draw(p, 0.028)), front = pts.map((p) => draw(p, 0.1 + 0.05 * R()));
      const tilt = (R() - 0.5) * 0.12;
      const F = front.map((p) => at(p[0], p[1], out + tilt * (p[0] - cu))), G_ = back.map((p) => at(p[0], p[1], 0));
      const mid = at(cu, cv, out + 0.035);
      const n = F.length;
      for (let k = 0; k < n; k++) {
        B.tri(mid, F[k], F[(k + 1) % n], col, id);
        B.quad(G_[k], G_[(k + 1) % n], F[(k + 1) % n], F[k], col, id);
      }
    }
  }
}

/** The fish market's stone quay, its tiled halls, stalls and cargo. */
function market(B) {
  const R = rng(77);
  const Q = PLACES.quay;
  const qx = (Q.x0 + Q.x1) / 2, qw = Q.x1 - Q.x0;
  B.box([qx, Q.top - 4.5, (Q.z0 + Q.z1) / 2 + 4], [qw, 9, Q.z1 - Q.z0 + 8], C.bed, ID.misc); // the bed the stones are set in
  // irregular paving over the whole deck of it
  B.quad([Q.x0, Q.top + 0.012, Q.z0], [Q.x1, Q.top + 0.012, Q.z0], [Q.x1, Q.top + 0.012, Q.z1 + 8], [Q.x0, Q.top + 0.012, Q.z1 + 8], shade(C.stone2, 0.96), ID.pave);
  // its sea face and ends are laid up in fitted field stone under a coping of dressed slabs
  const foot = -1.5, head = Q.top - 0.27;
  const sea = (u, y, d) => [u, y, Q.z0 - 0.04 - d];
  fieldStone(B, R, sea, Q.x0 - 0.14, 115.4, foot, head);
  fieldStone(B, R, sea, 120.6, Q.x1 + 0.14, foot, head);
  fieldStone(B, R, (u, y, d) => [Q.x0 - 0.04 - d, y, u], Q.z0 - 0.14, Q.z1, foot, head);
  fieldStone(B, R, (u, y, d) => [Q.x1 + 0.04 + d, y, u], Q.z0 - 0.14, Q.z1, foot, head);
  fieldStone(B, R, (u, y, d) => [u, y, Q.z0 - 1.97 - 0.7 * d], 115.5, 120.5, foot, 0.22, 1.05, 0.58);
  for (let x = Q.x0 + 3.5; x < Q.x1; x += 9.5) {
    if (Math.abs(x - 118) < 3.6) continue;
    tube(B, [x, -4.5, Q.z0 - 0.66], [x, Q.top + 0.3, Q.z0 - 0.66], 0.23, 0.21, 7, C.post, ID.wood, shade(C.deck, 0.9), ID.wood + 0.045); // fender piles
    tube(B, [x, Q.top - 0.06, Q.z0 - 0.66], [x, Q.top + 0.08, Q.z0 - 0.66], 0.26, 0.26, 7, C.dark, ID.misc);
  }
  // coping split cleanly round the stair bay at x = 118, so treads never fight the wall blocks
  for (const [a, b] of [[Q.x0 - 0.28, 115.3], [120.7, Q.x1 + 0.28]]) {
    let u = a;
    while (u < b - 0.05) {
      const len = Math.min(2.4 + 1.4 * R(), b - u);
      const slab = R();
      dressed(B, R, [u + len / 2, Q.top - 0.13, Q.z0 + 0.42], [len - 0.055, 0.3, 1.3], shade(C.stone2, 0.88 + 0.17 * slab), slab > 0.5 ? ID.stone2 : ID.pave);
      u += len;
    }
  }
  // the water stair: treads of dressed slabs, no two quite true to one another, between two cheeks
  // of great squared blocks laid in alternate bond, battered a little at the foot and capped with
  // two slabs apiece. (Plain courses: fitted stones on so narrow a pier read as a heap.)
  for (const sx of [-1, 1]) {
    const x = 118 + sx * 2.75, top = Q.top - 0.12, za = Q.z0 - 1.86, zb = Q.z0 - 0.05;
    B.box([x, (top + foot) / 2, (za + zb) / 2 + 0.05], [0.6, top - foot, zb - za - 0.14], C.bed, ID.misc);
    const courses = Math.max(3, Math.round((top - foot) / 0.7)), h = (top - foot) / courses;
    for (let j = 0; j < courses; j++) {
      const y = foot + (j + 0.5) * h, w = 0.8 + 0.07 * (courses - 1 - j), batter = 0.035 * (courses - 1 - j);
      const joint = za + (zb - za) * (((j + (sx > 0 ? 1 : 0)) & 1 ? 0.4 : 0.66) + 0.08 * (R() - 0.5));
      for (const [k, z0, z1] of [[0, za - batter, joint], [1, joint, zb]]) {
        const tone = 0.8 + 0.2 * (j / (courses - 1)) + 0.1 * (R() - 0.5);
        const col = y < 0.34 ? shade(WET[(j + k) & 1], 1.05 + 0.25 * R()) : shade(C.stone2, tone);
        dressed(B, R, [x + 0.025 * (R() - 0.5), y, (z0 + z1) / 2], [w + 0.04 * (R() - 0.5), h - 0.05, z1 - z0 - 0.05], col, (j + k) & 1 ? ID.stone : ID.stone2, 0.026 * (R() - 0.5));
      }
    }
    // the weed that marks the tide, hanging in a ragged line across the seaward face
    for (let n = 0; n < 3; n++) B.box([x - 0.3 + 0.3 * n + 0.06 * (R() - 0.5), 0.2 - 0.07 * R(), za - 0.11], [0.24, 0.13 + 0.14 * R(), 0.03], shade(WET[0], 1.05 + 0.2 * R()), ID.misc);
    for (const [z, len, k] of [[Q.z0 - 1.5, 1.02, 0], [Q.z0 - 0.5, 0.94, 1]]) {
      dressed(B, R, [x + 0.03 * (R() - 0.5), Q.top + 0.01 - 0.03 * (1 - k), z], [0.92, 0.24, len], shade(C.stone2, 1.0 - 0.07 * k + 0.04 * sx), k ? ID.stone : ID.stone2, 0.05 * (R() - 0.5));
    }
  }
  for (let k = 0; k < 3; k++) {
    let u = 115.5;
    for (let n = 0; n < 4; n++) {
      const len = n === 3 ? 120.5 - u : 0.92 + 0.56 * R();
      const lift = 0.045 * (R() - 0.5), proud = 0.09 * (R() - 0.5), yaw = 0.045 * (R() - 0.5);
      const tone = 0.99 - k * 0.1 + 0.13 * (R() - 0.5);
      dressed(B, R, [u + len / 2, Q.top - 0.19 - k * 0.36 + lift, Q.z0 - 0.28 - k * 0.54 + proud], [len - 0.06, 0.33, 0.55], shade(C.stone2, tone), (n + k) & 1 ? ID.stone : ID.stone2, yaw);
      // a corner knocked off, and the green weed that takes the lowest tread
      if (R() < 0.45) B.box([u + (R() < 0.5 ? 0.12 : len - 0.14), Q.top - 0.06 - k * 0.36 + lift, Q.z0 - 0.53 - k * 0.54 + proud], [0.17, 0.12, 0.12], C.bed, ID.misc, 0.6, 0.7 + R());
      if (k === 2) B.box([u + len * (0.3 + 0.4 * R()), Q.top - 0.34 - k * 0.36 + lift, Q.z0 - 0.545 - k * 0.54 + proud], [len * (0.35 + 0.3 * R()), 0.09 + 0.07 * R(), 0.03], shade(WET[0], 1.1), ID.misc);
      u += len;
    }
  }
  B.box([118, -1.65, Q.z0 - 1.1], [5.0, 3.8, 1.7], C.bed, ID.misc);
  for (let x = Q.x0 + 6; x < Q.x1; x += 14) {
    tube(B, [x, Q.top - 0.1, Q.z0 + 0.62], [x, Q.top + 0.62, Q.z0 + 0.62], 0.19, 0.17, 7, C.post, ID.wood, C.deck, ID.wood + 0.045);
    tube(B, [x, Q.top + 0.2, Q.z0 + 0.62], [x, Q.top + 0.4, Q.z0 + 0.62], 0.23, 0.23, 7, C.straw2, ID.cloth);
  }

  // ---- three halls under tiled roofs of different heights, the middle one the tallest
  const halls = [
    { x0: 99, x1: 114.5, z0: 112.2, z1: 124.4, h: 3.15, rise: 2.7, curtain: C.persimmon },
    { x0: 117.5, x1: 146, z0: 110.8, z1: 126, h: 4.0, rise: 4.1, curtain: C.indigo },
    { x0: 149.5, x1: 166, z0: 112.8, z1: 124.6, h: 3.0, rise: 2.55, curtain: C.indigo },
  ];
  halls.forEach((H, n) => {
    const mx = (H.x0 + H.x1) / 2, mz = (H.z0 + H.z1) / 2, eave = Q.top + H.h;
    const bays = Math.max(2, Math.round((H.x1 - H.x0) / 7.2));
    for (let k = 0; k <= bays; k++) {
      const x = H.x0 + ((H.x1 - H.x0) * k) / bays;
      for (const z of [H.z0, H.z1]) {
        B.box([x, Q.top + 0.13, z], [0.62, 0.26, 0.62], C.stone, ID.stone);
        tube(B, [x, Q.top + 0.24, z], [x, eave + 0.1, z], 0.19, 0.17, 7, C.timber, ID.wood);
        // brackets bearing the plate
        for (const s of [-1, 1]) if (x + s > H.x0 && x + s < H.x1) B.beam([x, eave - 0.78, z], [x + s * 0.8, eave - 0.04, z], 0.07, C.board, ID.wood);
      }
      B.box([x, eave + 0.1, mz], [0.28, 0.3, H.z1 - H.z0 + 0.7], C.board, ID.wood);
    }
    for (const z of [H.z0, H.z1]) {
      B.box([mx, eave + 0.04, z], [H.x1 - H.x0 + 0.9, 0.32, 0.32], C.board, ID.wood);
      if (!LOW) for (let x = H.x0 - 0.8; x <= H.x1 + 0.9; x += 0.95) B.box([x, eave + 0.18, z + (z < mz ? -0.78 : 0.78)], [0.15, 0.15, 1.5], shade(C.timber, 0.86), ID.wood + 0.045);
    }
    const P = (a, b, c) => [mx + a, b, mz + c];
    tileRoof(B, P, 0, { hl: (H.x1 - H.x0) / 2 + 1.5, hd: (H.z1 - H.z0) / 2 + 2.1, ridge: (H.x1 - H.x0) * 0.34, y: eave + 0.52, rise: H.rise, up: 0.6, nu: 12, nt: 5, caps: true });
    // short curtains dyed with the house crest, slit in three, hung between the front posts
    for (let k = 0; k < bays; k++) {
      if (n === 1 && k === 1) continue; // the way in
      const a = H.x0 + ((H.x1 - H.x0) * k) / bays + 0.34, b = H.x0 + ((H.x1 - H.x0) * (k + 1)) / bays - 0.34;
      B.beam([a, eave - 0.2, H.z0 - 0.06], [b, eave - 0.2, H.z0 - 0.06], 0.05, C.culm, ID.trunk);
      const strips = LOW ? 1 : 4;
      for (let i = 0; i < strips; i++) {
        const u0 = a + ((b - a) * i) / strips + 0.035, u1 = a + ((b - a) * (i + 1)) / strips - 0.035;
        const sway = 0.1 * Math.sin(i * 2.1 + k * 3.3 + n);
        const low = eave - 1.28 - 0.05 * ((i + k) & 1);
        B.quad([u0, eave - 0.22, H.z0 - 0.08], [u1, eave - 0.22, H.z0 - 0.08], [u1 + sway * 0.4, low, H.z0 - 0.1 - sway], [u0 + sway * 0.4, low, H.z0 - 0.1 - sway], H.curtain, ID.cloth);
      }
      crest(B, a + (b - a) * 0.375, eave - 0.72, H.z0 - 0.24, 0.33);
      crest(B, a + (b - a) * 0.625, eave - 0.72, H.z0 - 0.24, 0.33);
    }
    // red lanterns at the front corners
    for (const x of [H.x0 - 0.55, H.x1 + 0.55]) chochin(B, [x, eave - 0.86, H.z0 - 1.2], 0.36, C.red);
    // trestles of the morning's catch under the roof
    if (!LOW) for (let x = H.x0 + 3.6; x < H.x1 - 2.4; x += 6.8) {
      const z = H.z0 + 3.4 + (Math.round(x) & 1) * 3.4;
      B.box([x, Q.top + 0.8, z], [4.4, 0.12, 1.7], C.deck, ID.plank);
      for (const e of [-1.9, 1.9]) for (const s of [-0.65, 0.65]) B.beam([x + e, Q.top, z + s * 1.25], [x + e * 0.93, Q.top + 0.78, z + s * 0.7], 0.08, C.post, ID.wood);
      B.beam([x - 1.9, Q.top + 0.36, z], [x + 1.9, Q.top + 0.36, z], 0.06, C.post, ID.wood);
      for (let f = 0; f < 5; f++) fishShape(B, [x - 1.6 + f * 0.8 + 0.1 * R(), Q.top + 0.875, z - 0.25 + 0.5 * (f & 1)], 0.82 + 0.2 * R(), 1.35 + (R() - 0.5) * 0.4);
      basket(B, x + 2.9, Q.top, z + 0.4, 0.48, 0.42, R() < 0.7);
    }
    // behind the stalls: straw-wrapped barrels stacked, and crates
    for (let k = 0; k < 4; k++) {
      const x = H.x0 + 1.2 + k * 1.06;
      barrel(B, x, Q.top, H.z1 - 1.1, 0.5, 0.84, k & 1 ? C.red : C.indigo);
      if (k < 3) barrel(B, x + 0.53, Q.top + 0.84, H.z1 - 1.1, 0.5, 0.84, k & 1 ? C.indigo : C.red);
    }
    for (let k = 0; k < 3; k++) crate(B, H.x1 - 1.5 - 0.2 * k, Q.top + 0.6 * k, H.z1 - 1.4 + 0.15 * k, 1.35, 0.58, 0.95, 0.15 * k - 0.1, R);
  });
  // banners by the stair and at the ends of the quay
  nobori(B, 89.2, Q.top, 108.5, C.indigo, 7.2);
  nobori(B, 168.6, Q.top, 106.8, C.red, 6.6);
  nobori(B, 147.2, Q.top, 128.8, C.persimmon, 6.0);
  // cargo waiting on the open quay
  for (const [x, z, yaw] of [[89.5, 104.5, 0.2], [91.1, 105.2, -0.35], [90.1, 104.8, 0.7], [160, 103.6, -0.15], [161.7, 104.4, 0.4]]) {
    crate(B, x, Q.top + (yaw === 0.7 ? 0.62 : 0), z, 1.35, 0.6, 0.95, yaw, R);
  }
  for (let k = 0; k < (LOW ? 0 : 14); k++) {
    const x = Q.x0 + 12 + R() * (qw - 18), z = Q.z0 + 2.4 + R() * 4.6;
    if (Math.abs(x - 118) < 4.4 || Math.abs(x - 149) < 3.4 || Math.abs(x - 94.4) < 4.4 || Math.abs(x - 131) < 2) continue; // where people stand
    if (k % 4 === 0) tub(B, x, Q.top, z, 0.5 + 0.1 * R(), 0.54, true);
    else if (k % 4 === 1) crate(B, x, Q.top, z, 1.1, 0.5, 0.8, R() * 3, R);
    else basket(B, x, Q.top, z, 0.42 + 0.12 * R(), 0.34 + 0.12 * R(), R() < 0.6);
  }
  // nets heaped to be mended
  for (const [x, z] of LOW ? [] : [[107, 103.6], [139, 104.4]]) {
    netHeap(B, R, [x, Q.top + 0.02, z], 1.2, 0.85, 0.34);
    netHeap(B, R, [x + 0.35, Q.top + 0.2, z], 0.65, 0.5, 0.24);
  }
}

/**
 * A fishing net heaped to be mended: a slack dark bundle with its cords thrown in loops across it
 * and the wooden floats showing. (As one pale rounded mound it read as an egg.)
 */
function netHeap(B, R, c, rx, rz, h) {
  const dark = [shade(C.net, 0.7), shade(C.net, 0.58), shade(C.net, 0.46)], ids = [ID.cloth + 0.05, ID.cloth];
  pad(B, c, rx, rz, h, R() * TAU, R, dark, ids, 7);
  const over = (x, z) => c[1] + h * Math.max(1 - (x / rx) ** 2 - (z / rz) ** 2, 0) ** 0.7 + 0.025;
  const loops = LOW ? 0 : 13;
  for (let k = 0; k < loops; k++) {
    const a = (k / loops) * TAU + R(), b = a + 1.9 + 2.2 * R(), bow = (R() - 0.5) * 0.9;
    let last = null;
    for (let i = 0; i <= 6; i++) {
      const t = i / 6, s = Math.sin(Math.PI * t) * bow;
      const x = rx * 1.08 * mix(Math.cos(a), Math.cos(b), t) - rx * s * 0.6;
      const z = rz * 1.08 * mix(Math.sin(a), Math.sin(b), t) + rz * s;
      const p = [c[0] + x, over(x, z), c[2] + z];
      if (last) B.beam(last, p, 0.022, k % 3 ? C.net : shade(C.net, 1.16), ID.cloth + 0.05);
      last = p;
    }
  }
  for (let k = 0; k < 7; k++) {
    const a = R() * TAU, q = 0.35 + 0.75 * R(), x = Math.cos(a) * rx * q, z = Math.sin(a) * rz * q;
    B.box([c[0] + x, over(x, z) + 0.03, c[2] + z], [0.17, 0.1, 0.12], C.board, ID.wood, R() * 0.5, R() * 3);
  }
}

/** Everything man-made, the trees and the rocks: one static mesh (low: the distant cut). */
export function villageMesh(low = false) {
  LOW = low;
  const B = new Builder();
  const R = rng(31);
  const J = PLACES.jetty;

  ranges(B);

  // ---- houses, nestled along the cove bench and gentle lower slope around the jetty lane and
  // market (leaving the steeper green hillsides above forested with pine groves)
  const rows = [[28, 8.2, 5.6], [46, 7.6, 5.2], [64, 7.0, 4.9]];
  rows.forEach(([d, w, dp], r) => {
    for (let x = -255 + r * 14; x <= 255; x += 17 + 12 * R()) {
      if (x > 64 && x < 196 && d < 68) continue;   // the market stands here
      if (x > 88 && x < 220 && d > 38) continue;   // keep the steep slope behind/east of the market forested
      if (Math.abs(x + 110) < 9.5 && d < 52) continue; // path down to the jetty
      const hamlet = Math.sin(x * 0.024 + r * 1.3) + 0.5 * Math.cos(x * 0.055 - r);
      if (r >= 2 && hamlet < 0.0) continue;
      if (R() < (r < 2 ? 0.12 : 0.25)) continue;
      const hx = x + (R() - 0.5) * 7;
      const hz = shoreLine(hx) + d + (R() - 0.5) * 10 + 4 * Math.sin(hx * 0.03 + r);
      const slope = (shoreLine(hx + 8) - shoreLine(hx - 8)) / 16;
      house(B, R, hx, hz, -Math.atan(slope) + (R() - 0.5) * 0.35, w + 2.2 * R(), dp + 1.2 * R());
    }
  });
  // white-walled storehouses near the market and the west lane for contrast
  kura(B, R, 76, shoreLine(76) + 46, -0.08, 7.8, 6.0);
  kura(B, R, -68, shoreLine(-68) + 42, 0.12, 7.0, 5.5);
  kura(B, R, 188, shoreLine(188) + 30, 0.28, 6.4, 5.2);

  // ---- the jetty: plank deck on round piles, braced, with cargo and a lantern at its head
  const jz = (J.z0 + J.z1) / 2, jl = J.z1 - J.z0;
  B.box([J.x, J.top - 0.13, jz], [J.half * 2 + 0.2, 0.24, jl], C.deck, ID.plank);
  for (const s of [-1, 1]) B.box([J.x + s * (J.half + 0.06), J.top - 0.16, jz], [0.2, 0.34, jl + 0.1], C.board, ID.wood);
  for (let z = J.z0 + 1; z <= J.z1; z += 6.2) {
    for (const s of [-1, 1]) {
      const tall = Math.round(z) % 2 === 0;
      const top = J.top + (tall ? 1.15 : 0.24);
      tube(B, [J.x + s * (J.half + 0.08), -5, z], [J.x + s * (J.half + 0.08), top, z], 0.23, 0.2, 7, C.post, ID.wood, C.deck, ID.wood + 0.045);
      if (tall) tube(B, [J.x + s * (J.half + 0.08), top - 0.34, z], [J.x + s * (J.half + 0.08), top - 0.18, z], 0.245, 0.245, 7, C.straw2, ID.cloth);
    }
    B.box([J.x, J.top - 0.42, z], [J.half * 2 + 0.55, 0.2, 0.24], C.board, ID.wood);
    B.beam([J.x - J.half, -0.3, z + 0.05], [J.x + J.half, J.top - 0.46, z + 0.05], 0.07, C.board, ID.wood);
  }
  crate(B, J.x - 1.25, J.top, J.z0 + 5.2, 0.95, 0.66, 0.9, 0.15, R);
  barrel(B, J.x - 1.4, J.top, J.z0 + 6.6, 0.42, 0.72, C.indigo);
  // (the side toward the boat's berth is left clear where Sen waits)
  basket(B, J.x - 1.3, J.top, J.z0 + 12.8, 0.4, 0.34, true);
  netHeap(B, R, [J.x - 1.0, J.top + 0.02, J.z0 + 15.5], 0.85, 0.65, 0.26);
  netHeap(B, R, [J.x + 1.25, J.top + 0.02, J.z0 + 6.4], 0.7, 0.55, 0.2);
  // (the post is dark and stout enough to read from the water, so the lamp never seems to float)
  tube(B, [J.x - J.half, J.top - 0.2, J.z0 + 1], [J.x - J.half, J.top + 2.15, J.z0 + 1], 0.17, 0.14, 7, C.dark, ID.misc);
  B.box([J.x - J.half, J.top + 2.16, J.z0 + 1], [0.66, 0.12, 0.66], C.dark, ID.misc);
  B.box([J.x - J.half, J.top + 2.55, J.z0 + 1], [0.46, 0.66, 0.46], C.paper, ID.lamp);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box([J.x - J.half + sx * 0.24, J.top + 2.55, J.z0 + 1 + sz * 0.24], [0.07, 0.68, 0.07], C.dark, ID.misc);
  tube(B, [J.x - J.half, J.top + 2.88, J.z0 + 1], [J.x - J.half, J.top + 3.2, J.z0 + 1], 0.56, 0.06, 4, C.dark, ID.misc);

  market(B);

  // ---- on the beach: nets and fish drying, skiffs drawn up, floats and baskets
  rack(B, R, -40, shoreLine(-40) + 13, 0.12, 9);
  rack(B, R, -18, shoreLine(-18) + 19, -0.2, 8, true);
  rack(B, R, 30, shoreLine(30) + 15, 0.3, 9);
  rack(B, R, 46, shoreLine(46) + 19, -0.12, 7, true);
  rack(B, R, -150, shoreLine(-150) + 14, -0.35, 8);
  rack(B, R, -132, shoreLine(-132) + 19, 0.2, 6, true);
  for (const [x, yaw, tilt] of [[-74, 1.5, 0.32], [-64, 1.42, -0.3], [8, 1.75, 0.3], [52, 1.3, -0.34], [-176, 1.9, 0.3], [-196, 1.7, -0.28], [206, 1.5, 0.3]]) skiff(B, x, shoreLine(x) + 6.5, yaw, tilt);
  for (const x of [-69, -33, 4, 40, 57, -142, -184]) {
    const z = shoreLine(x) + 9.5 + 4 * R();
    if (R() < 0.5) basket(B, x, landLocal(x, z) - 0.04, z, 0.45, 0.36, R() < 0.5);
    else tub(B, x, landLocal(x, z) - 0.04, z, 0.44, 0.5, false);
    for (let k = 0; k < 3; k++) { const px = x + (R() - 0.5) * 4, pz = z + (R() - 0.5) * 2, len = 0.5 + R(), turn = R() * 3; if (!LOW) B.box([px, landLocal(px, pz) + 0.07, pz], [len, 0.12, 0.16], C.board, ID.wood, 0, turn); }
  }

  // ---- bamboo behind the lanes
  for (const [x, d] of [[-232, 56], [-132, 62], [-50, 60], [-4, 54], [58, 66], [226, 52], [-84, 82]]) bamboo(B, R, x, shoreLine(x) + d, 7 + Math.floor(R() * 4));

  // ---- pines: thick on the two headlands, woven among the village clusters, and up the ridges
  const tryPine = (x, z, size, lean = null, reach = 0) => { if (inland(x, z) > 6 && landLocal(x, z) > 1.0) pine(B, R, x, z, size, lean, reach); };
  // old shore pines leaning out over the water
  for (const [x, d, size] of [[-202, 11, 1.25], [-188, 15, 0.95], [-54, 10, 1.15], [20, 9, 0.9], [67, 12, 1.2], [214, 10, 1.3], [238, 14, 1.0], [-262, 12, 1.1]]) {
    tryPine(x, shoreLine(x) + d, size, -Math.PI / 2, 2.6);
  }
  for (let k = 0; k < 28; k++) tryPine(400 + (R() - 0.5) * 150, -70 + (R() - 0.5) * 150, 1.05 + 0.5 * R());
  for (let k = 0; k < 22; k++) tryPine(-420 + (R() - 0.5) * 170, -45 + (R() - 0.5) * 140, 1.05 + 0.5 * R());
  for (const [gx, gd, gn] of [
    [-215, 74, 4], [-155, 78, 4], [-92, 66, 3], [-26, 78, 4],
    [42, 80, 4], [108, 76, 5], [156, 80, 5], [202, 72, 4], [250, 84, 3],
  ]) {
    for (let i = 0; i < gn; i++) tryPine(gx + (R() - 0.5) * 28, shoreLine(gx) + gd + (R() - 0.5) * 24, 0.85 + 0.65 * R());
  }
  // on the upper slopes they stand in clumps of three to six, of every size
  for (let k = 0; k < 15; k++) {
    const cx = -340 + R() * 680, cz = shoreLine(cx) + 135 + R() * 225;
    const n = 3 + Math.floor(R() * 4);
    for (let i = 0; i < n; i++) tryPine(cx + (R() - 0.5) * 24, cz + (R() - 0.5) * 18, 0.75 + 1.2 * R() * R() + (i === 0 ? 0.55 : 0));
  }

  // ---- the headland shrine: stone steps, a vermilion hall under a swept roof, lanterns, banners
  const stairFrom = [368, -97], stairTo = [PLACES.shrine.x + 4.5, PLACES.shrine.z - 4];
  const nearStair = (x, z) => {
    const dx = stairTo[0] - stairFrom[0], dz = stairTo[1] - stairFrom[1];
    const t = Math.max(0, Math.min(1.15, ((x - stairFrom[0]) * dx + (z - stairFrom[1]) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(x - stairFrom[0] - dx * t, z - stairFrom[1] - dz * t);
  };
  {
    // the long flight of stone steps up from the beach, lanterns standing beside it
    const dx = stairTo[0] - stairFrom[0], dz = stairTo[1] - stairFrom[1], len = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz), n = Math.floor(len / 0.72);
    for (let i = 0; i <= n; i += LOW ? 2 : 1) {
      const t = i / n, px = stairFrom[0] + dx * t, pz = stairFrom[1] + dz * t, py = landLocal(px, pz);
      B.box([px, py - 0.22, pz], [2.5 + 0.2 * R(), 0.72, 0.68], shade(C.stone2, 0.9 + 0.16 * R()), i & 1 ? ID.stone : ID.stone2, 0, yaw);
      if (i % 9 === 4) for (const s of [-1, 1]) {
        const lx = px + (dz / len) * s * 2.1, lz = pz - (dx / len) * s * 2.1;
        toro(B, lx, landLocal(lx, lz), lz, 0.52);
      }
    }
  }
  // both headlands thickly wooded: pines along the crests, camphors and scrub banked beneath
  for (const [hx, hz, rx, rz, n] of [[398, -72, 74, 62, 90], [-422, -52, 88, 60, 80], [322, -6, 46, 40, 24], [-332, 4, 44, 40, 22]]) {
    for (let i = 0; i < n; i++) {
      const a = R() * TAU, r = Math.sqrt(R());
      const x = hx + Math.cos(a) * r * rx, z = hz + Math.sin(a) * r * rz;
      if (inland(x, z) < 9 || nearStair(x, z) < 5.5 || Math.hypot(x - PLACES.shrine.x - 6, z - PLACES.shrine.z) < 11 || Math.hypot(x - PLACES.lantern.x, z - PLACES.lantern.z) < 9) continue;
      const y = landLocal(x, z), pick = R();
      if (pick < 0.3) pine(B, R, x, z, 0.62 + 0.55 * R(), inland(x, z) < 26 ? -Math.PI / 2 : null, inland(x, z) < 26 ? 1.8 : 0);
      else if (pick < 0.58) camphor(B, R, x, z, 0.8 + 0.6 * R());
      else bush(B, R, x, y, z, 1.1 + 1.3 * R());
    }
  }
  {
    const { x, z } = PLACES.shrine;
    const sx = x + 7, sz = z + 3, y = landLocal(sx, sz);
    B.box([sx, y - 1.4, sz], [5.2, 4.0, 4.6], shade(C.earth, 0.86), ID.stone);
    const P = (a, b, c) => [sx + a, y + 0.6 + b, sz + c];
    ishigaki(B, R, P, 0, -2.75, 2.75, -2.4, y + 0.6, true);
    for (const s of [-1, 1]) ishigaki(B, R, P, 0, -2.4, 2.4, s * 2.75, y + 0.6, false);
    B.box([sx, y + 0.55, sz], [5.8, 0.16, 5.1], C.stone2, ID.stone2);
    B.box([sx, y + 1.6, sz + 0.3], [2.9, 1.95, 2.4], C.red, ID.red);
    B.box([sx, y + 1.5, sz - 0.93], [1.2, 1.6, 0.08], C.dark, ID.misc);
    for (const s of [-1, 1]) for (const k of [-1, 1]) tube(B, [sx + s * 1.9, y + 0.6, sz + 0.3 + k * 1.6], [sx + s * 1.9, y + 2.7, sz + 0.3 + k * 1.6], 0.14, 0.13, 7, C.red, ID.red);
    tileRoof(B, (a, b, c) => [sx + a, b, sz + 0.2 + c], 0, { hl: 2.9, hd: 2.7, ridge: 1.2, y: y + 2.9, rise: 1.7, up: 0.55, nu: 8, nt: 4 });
    for (let k = 0; k < 3; k++) B.box([sx, y + 0.36 - k * 0.3, sz - 2.75 - k * 0.42], [1.9, 0.3, 0.46], C.stone2, k & 1 ? ID.stone : ID.stone2);
    for (const s of [-1, 1]) toro(B, sx + s * 3.6, landLocal(sx + s * 3.6, sz - 3.4), sz - 3.4, 0.8);
    nobori(B, sx - 5.4, landLocal(sx - 5.4, sz - 1), sz - 1, C.red, 5.4);
    for (const [dx, dz, k] of [[6.5, 4.5, 1.35], [-7.5, 6, 1.15]]) tryPine(sx + dx, sz + dz, k);
  }
  // ---- the stone lantern that marks the point
  {
    const { x, z } = PLACES.lantern;
    const y = landLocal(x, z) - 0.6;
    B.box([x, y + 0.7, z], [3.2, 1.4, 3.2], C.stone, ID.stone);
    B.box([x, y + 1.55, z], [2.4, 0.42, 2.4], C.stone2, ID.stone2);
    toro(B, x, y + 1.76, z, 1.75);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * TAU; bush(B, R, x + Math.cos(a) * 3.2, landLocal(x + Math.cos(a) * 3.2, z + Math.sin(a) * 3), z + Math.sin(a) * 3, 0.65); }
    pine(B, R, x + 6.5, z + 5, 1.15, Math.PI * 1.15, 2.4);
  }

  // ---- faceted crags off the points, where the water is too thin for a hull anyway
  for (const [cx, k] of [[410, 1.25], [432, 0.8], [388, 1.0], [-428, 1.3], [-452, 0.85], [-404, 1.0]]) {
    const z = shoreLine(cx) - 5 - 6 * R();
    crag(B, R, cx, z, k);
    crag(B, R, cx + 3.6 * (R() - 0.5), z - 2.5, 0.5);
    if (k > 1.2) pine(B, R, cx + 0.5, z + 9, 0.8, -Math.PI / 2, 1.8);
  }
  LOW = false;
  return B.done();
}

// ---------------------------------------------------------------------------------------------
// People. A figure faces +x, feet at the origin, and stands about 1.8 m (the scale of the crew).
// ---------------------------------------------------------------------------------------------
const FIG = { robe: 0.8, kasuri: 0.815, stripe: 0.835, obi: 0.9, skin: 0.68, cut: 0.667, hair: 0.2, held: 0.56 };

/**
 * o: { robe, obi, pattern: 'kasuri' | 'stripe', hair: 'topknot' | 'bun' | 'bald' | 'band' | 'hat',
 *      arms: 'down' | 'hips' | 'crossed' | 'book' | 'pipe' | 'pole' | 'staff', seated, hunch,
 *      apron, short (a worker's tucked-up robe), scale }
 */
export function figureMesh(o) {
  const B = new Builder();
  const R = rng(7);
  const robe = o.robe, obi = o.obi || shade(o.robe, 0.55);
  const low = shade(robe, 0.84), high = shade(robe, 1.14);
  const rid = o.pattern ? FIG[o.pattern] : FIG.robe;
  const up = o.seated ? -0.62 : 0;      // a seated figure's upper body is simply lower
  const hx = o.hunch || 0;             // old shoulders carry the head forward
  const woman = o.hair === 'bun';

  if (o.seated) {
    // knees forward, shins folded under: one broad wedge of cloth spread on the boards
    loft(B, 0, [[-0.25, 0.14, 0.11, 0.17, low, rid], [-0.08, 0.2, 0.17, 0.25, low, rid], [0.17, 0.19, 0.13, 0.3, robe, rid], [0.36, 0.12, 0.085, 0.29, robe, rid], [0.43, 0.07, 0.05, 0.2, low, rid + 0.012]]);
    B.beam([0.02, 0.37, -0.02], [0.4, 0.2, 0.06], 0.008, shade(robe, 0.5), 0.84);
  } else {
    const hem = o.short ? 0.47 : 0.09;
    if (o.short) for (const s of [-1, 1]) {
      tube(B, [0.01 + s * 0.02, 0.07, s * 0.1], [0.045, 0.31, s * 0.095], 0.045, 0.068, 6, o.leggings || C.indigo, FIG.obi);
      tube(B, [0.045, 0.31, s * 0.095], [-0.01, 0.55, s * 0.09], 0.068, 0.075, 6, C.skin, FIG.skin);
    }
    loft(B, 0, [
      [0.0, hem, 0.15, woman ? 0.2 : 0.185, low, rid],
      [0.0, hem + 0.07, 0.14, 0.18, low, rid],
      [-0.01, 0.56, 0.12, woman ? 0.155 : 0.165, robe, rid],
      [0.0, 0.8, 0.145, 0.2, robe, rid],
      [0.0, 0.95, 0.135, 0.18, robe, rid],
    ]);
    // the front lap of the robe, one edge falling slantwise across the legs, and two folds
    B.beam([0.15, 0.9, -0.11], [0.162, hem + 0.05, 0.07], 0.009, o.lining || C.white, FIG.held, 0.016);
    B.beam([0.155, 0.62, -0.08], [0.15, hem + 0.1, -0.12], 0.005, shade(robe, 0.45), 0.84);
    B.beam([-0.14, 0.82, 0.05], [-0.15, hem + 0.06, 0.1], 0.006, shade(robe, 0.45), 0.84);
    if (hem < 0.2) B.beam([0.0, hem + 0.012, -0.2], [0.0, hem + 0.012, 0.2], 0.016, shade(robe, 0.55), 0.84, 0.15);
    for (const s of [-1, 1]) {
      B.box([0.09, 0.062, s * 0.092], [0.2, 0.062, 0.092], C.white, FIG.held);
      B.box([0.075, 0.017, s * 0.092], [0.27, 0.034, 0.115], C.straw2, FIG.skin + 0.05);
      B.beam([0.17, 0.095, s * 0.092], [0.09, 0.1, s * 0.13], 0.008, C.dark, FIG.hair);
    }
    if (o.apron) {
      B.quad([0.172, 0.92, -0.17], [0.172, 0.92, 0.17], [0.185, 0.3, 0.19], [0.185, 0.3, -0.19], o.apron, FIG.obi + 0.065);
      B.beam([0.19, 0.34, -0.19], [0.19, 0.34, 0.19], 0.014, C.paper, FIG.held);
    }
  }
  // the sash, with its knot
  loft(B, 0, [[0.0, 0.9 + up, 0.148, 0.198, obi, FIG.obi], [0.0, 0.97 + up, 0.152, 0.202, obi, FIG.obi], [0.005, 1.065 + up, 0.142, 0.19, obi, FIG.obi]]);
  if (woman) {
    B.box([-0.2, 0.99 + up, 0], [0.13, 0.22, 0.34], shade(obi, 0.92), FIG.obi + 0.04, 0.12);
    B.box([-0.215, 1.0 + up, 0], [0.13, 0.07, 0.37], shade(obi, 0.7), FIG.obi, 0.12);
  } else {
    B.box([-0.17, 0.95 + up, 0.07], [0.09, 0.08, 0.11], shade(obi, 0.9), FIG.obi + 0.04, 0.3, 0.4);
    B.beam([-0.17, 0.93 + up, 0.08], [-0.21, 0.76 + up, 0.15], 0.012, shade(obi, 0.9), FIG.obi + 0.04, 0.028);
  }
  // the body above: waist, chest, the straight shoulders of a kimono
  loft(B, 0, [
    [0.0, 1.04 + up, 0.132, 0.183, robe, rid],
    [hx * 0.25 + 0.012, 1.18 + up, 0.15, 0.2, robe, rid],
    [hx * 0.5 - 0.005, 1.31 + up, 0.138, 0.245, high, rid],
    [hx * 0.62 - 0.005, 1.385 + up, 0.1, 0.215, high, rid + 0.012],
    [hx * 0.72 + 0.008, 1.425 + up, 0.055, 0.085, high, rid + 0.012],
  ]);
  // the white under-collar and dark over-collar crossing at the throat, left over right
  for (const s of [-1, 1]) {
    B.beam([0.06 + hx * 0.66, 1.41 + up, s * 0.082], [0.17 + hx * 0.3, 1.07 + up, -s * 0.035], 0.012, o.lining || C.white, FIG.held, 0.026);
    B.beam([0.052 + hx * 0.66, 1.415 + up, s * 0.118], [0.17 + hx * 0.3, 1.075 + up, s * 0.006], 0.009, shade(robe, 0.5), 0.84, 0.02);
  }
  const head = [0.035 + hx, 1.56 + up - hx * 0.25, 0];
  tube(B, [hx * 0.72 + 0.008, 1.41 + up, 0], [head[0] - 0.012, head[1] - 0.07, 0], 0.05, 0.046, 7, shade(C.skin, 0.9), FIG.skin);
  const H = (dx, dy, dz) => [head[0] + dx, head[1] + dy, head[2] + dz];
  const headFrom = B.v.length; // (a child's head is swelled about the neck when it is done)
  loft(B, 0, [
    [head[0] + 0.028, head[1] - 0.118, 0.045, 0.034, C.skin, FIG.skin],
    [head[0] + 0.012, head[1] - 0.076, 0.082, 0.072, C.skin, FIG.skin],
    [head[0], head[1] - 0.005, 0.102, 0.094, C.skin, FIG.skin],
    [head[0], head[1] + 0.062, 0.1, 0.094, C.skin, FIG.skin],
    [head[0] - 0.006, head[1] + 0.112, 0.068, 0.062, C.skin, FIG.skin],
  ]);
  // a face in a few cut strokes, as the prints give one: brows, the slits of the eyes, a long
  // hooked nose and a small mouth
  for (const s of [-1, 1]) {
    if (o.child) {
      // round bright eyes set wide and low, high thin brows, and a red cheek
      B.box(H(0.103, -0.008, s * 0.038), [0.012, 0.019, 0.017], C.hair, FIG.cut);
      B.beam(H(0.101, 0.03, s * 0.024), H(0.098, 0.034, s * 0.056), 0.0028, shade(C.hair, 1.6), FIG.cut);
      B.box(H(0.093, -0.039, s * 0.062), [0.012, 0.017, 0.027], v3.lerp(C.skin, C.red, 0.42), FIG.skin);
    } else {
      B.box(H(0.104, 0.01, s * 0.04), [0.012, 0.0075, 0.031], C.hair, FIG.cut, 0, s * 0.24);
      B.box(H(0.1, 0.046, s * 0.043), [0.012, 0.0055, 0.044], C.hair, FIG.cut, 0, s * 0.36);
    }
    B.box(H(-0.004, -0.006, s * 0.098), [0.036, 0.052, 0.016], shade(C.skin, 0.88), FIG.skin + 0.05);
  }
  if (o.child) {
    B.box(H(0.106, -0.028, 0), [0.012, 0.008, 0.009], shade(C.skin, 0.66), FIG.cut);
    B.box(H(0.097, -0.062, 0), [0.012, 0.019, 0.025], shade(C.red, 0.7), FIG.cut); // (mouth open: always asking)
  } else {
    B.beam(H(0.101, 0.03, 0.004), H(0.119, -0.028, 0), 0.0036, shade(C.skin, 0.62), FIG.cut);
    B.box(H(0.097, -0.063, 0), [0.012, 0.009, 0.026], woman ? C.red : shade(C.red, 0.62), FIG.cut);
  }

  const cap = (rings, col, id) => loft(B, 0, rings.map(([dx, dy, d, w]) => [head[0] + dx, head[1] + dy, d, w, col, id]));
  if (o.hair === 'topknot' || o.hair === 'band' || o.hair === 'hat') {
    cap([[-0.05, -0.058, 0.062, 0.088], [-0.048, 0.012, 0.074, 0.105], [-0.026, 0.078, 0.095, 0.103], [-0.014, 0.12, 0.062, 0.066]], C.hair, FIG.hair);
    if (o.hair !== 'hat') {
      tube(B, H(-0.09, 0.115, 0), H(-0.02, 0.158, 0), 0.032, 0.027, 6, C.hair, FIG.hair);
      tube(B, H(-0.02, 0.158, 0), H(0.07, 0.148, 0), 0.027, 0.019, 6, C.hair, FIG.hair, C.hair);
    }
    if (o.hair === 'band') {
      // a twisted hand towel bound round the brow, its ends standing out behind
      cap([[-0.004, 0.052, 0.114, 0.112], [-0.006, 0.096, 0.1, 0.1]], C.white, FIG.held);
      for (const s of [-1, 1]) B.beam(H(-0.1, 0.075, s * 0.02), H(-0.21, 0.11 + s * 0.03, s * 0.085), 0.016, C.white, FIG.held, 0.034);
    }
    if (o.hair === 'hat') {
      // a broad sedge hat, shallow and ringed, tied under the chin
      const N = 14, apex = H(0.0, 0.27, 0);
      for (let i = 0; i < N; i++) {
        const t0 = (i / N) * TAU, t1 = ((i + 1) / N) * TAU;
        const a = (r, y, t) => H(Math.cos(t) * r, y, Math.sin(t) * r);
        B.quad(a(0.2, 0.17, t0), a(0.2, 0.17, t1), a(0.4, 0.07, t1), a(0.4, 0.07, t0), shade(C.straw, i & 1 ? 1.06 : 0.92), 0.5);
        B.tri(apex, a(0.2, 0.17, t0), a(0.2, 0.17, t1), shade(C.straw2, i & 1 ? 1.06 : 0.94), 0.465);
        B.tri(H(0, 0.15, 0), a(0.4, 0.07, t1), a(0.4, 0.07, t0), shade(C.straw2, 0.6), 0.41);
      }
      for (const s of [-1, 1]) B.beam(H(0.02, 0.1, s * 0.11), H(0.05, -0.11, s * 0.02), 0.006, C.red, 0.98);
    }
  } else if (woman) {
    // the high married woman's coiffure: swept wings, a full chignon, comb and pins
    cap([[-0.052, -0.055, 0.078, 0.1], [-0.05, 0.02, 0.096, 0.132], [-0.028, 0.085, 0.108, 0.13], [-0.012, 0.14, 0.078, 0.09], [-0.02, 0.165, 0.035, 0.04]], C.hair, FIG.hair);
    pad(B, H(-0.07, 0.135, 0), 0.075, 0.095, 0.085, 0, R, [shade(C.hair, 1.5), C.hair, C.hair], [FIG.hair + 0.04, FIG.hair], 5);
    B.beam(H(-0.07, 0.19, -0.15), H(-0.06, 0.165, 0.15), 0.007, C.glow, FIG.held);
    B.box(H(0.035, 0.155, 0), [0.035, 0.032, 0.1], C.ochre, FIG.held, -0.35);
  } else if (o.hair === 'tuft') {
    // a child's crown, shaved but for the locks left to grow: a tuft tied up in red on top, a
    // forelock, and one lock over either ear
    cap([[-0.058, -0.05, 0.05, 0.078], [-0.058, 0.02, 0.058, 0.096], [-0.045, 0.072, 0.056, 0.08]], C.hair, FIG.hair);
    tube(B, H(0.0, 0.1, 0), H(-0.012, 0.15, 0), 0.034, 0.02, 6, C.hair, FIG.hair);
    tube(B, H(-0.008, 0.136, 0), H(-0.011, 0.152, 0), 0.027, 0.027, 6, C.red, FIG.held);
    tube(B, H(-0.012, 0.152, 0), H(-0.04, 0.215, 0.012), 0.024, 0.004, 6, C.hair, FIG.hair);
    tube(B, H(-0.012, 0.152, 0), H(0.045, 0.196, -0.014), 0.02, 0.004, 6, C.hair, FIG.hair);
    pad(B, H(0.075, 0.086, 0), 0.034, 0.045, 0.03, 0, R, [shade(C.hair, 1.4), C.hair, C.hair], [FIG.hair + 0.04, FIG.hair], 5);
    for (const s of [-1, 1]) B.box(H(0.014, 0.004, s * 0.103), [0.05, 0.095, 0.022], C.hair, FIG.hair, 0.2);
  } else if (o.hair === 'bald') {
    for (const s of [-1, 1]) tube(B, H(0.02, 0.03, s * 0.096), H(-0.085, -0.035, s * 0.075), 0.016, 0.034, 5, C.white, FIG.held);
    cap([[-0.062, -0.065, 0.05, 0.076], [-0.062, -0.01, 0.058, 0.092]], C.white, FIG.held);
    for (const s of [-1, 1]) B.beam(H(0.1, 0.052, s * 0.02), H(0.09, 0.062, s * 0.075), 0.008, C.white, FIG.held);
    B.beam(H(0.078, -0.098, 0), H(0.092, -0.215, 0), 0.016, C.white, FIG.held, 0.022);
  }

  if (o.child) {
    const at = [hx * 0.72 + 0.008, 1.41 + up, 0];
    for (let i = headFrom; i < B.v.length; i += 10) for (let a = 0; a < 3; a++) B.v[i + a] = at[a] + (B.v[i + a] - at[a]) * 1.34;
  }

  // arms: the wide sleeve falls from the forearm in its own flat pouch
  const sh = (s) => [hx * 0.58, 1.32 + up, s * 0.215];
  const arm = (s, elbow, hand, drop = 0.27) => {
    const S = sh(s), wrist = v3.lerp(elbow, hand, 0.5);
    tube(B, S, elbow, 0.088, 0.083, 7, shade(robe, s > 0 ? 1.0 : 0.92), rid);
    tube(B, elbow, wrist, 0.083, 0.062, 7, shade(robe, s > 0 ? 1.0 : 0.92), rid, shade(robe, 0.5), 0.84);
    const mid = v3.lerp(S, elbow, 0.62);
    const hang = [(mid[0] + wrist[0]) / 2 - 0.035, Math.min(mid[1], wrist[1]) - drop, (elbow[2] + wrist[2]) / 2];
    const heel = [mid[0] - 0.045, hang[1] + 0.05, mid[2] + s * 0.015];
    for (const k of [-0.036, 0.036]) {
      const z = (p) => [p[0], p[1], p[2] + k];
      B.quad(z(mid), z(wrist), z(hang), z(heel), shade(robe, k * s > 0 ? 1.06 : 0.78), rid + 0.012);
    }
    B.beam(heel, hang, 0.038, shade(robe, 0.7), rid + 0.012, 0.014);
    tube(B, wrist, hand, 0.042, 0.033, 6, C.skin, FIG.skin);
    B.box(hand, [0.075, 0.06, 0.062], C.skin, FIG.skin, 0.4, 0);
  };
  const mode = o.arms || 'down';
  if (mode === 'down') {
    for (const s of [-1, 1]) arm(s, [-0.015 + hx * 0.3, 1.07 + up, s * 0.285], [0.075, 0.82 + up, s * 0.265]);
  } else if (mode === 'hips') {
    for (const s of [-1, 1]) arm(s, [-0.05, 1.09 + up, s * 0.39], [0.06, 0.95 + up, s * 0.23], 0.22);
  } else if (mode === 'crossed') {
    arm(-1, [0.1, 1.1 + up, -0.285], [0.22, 1.17 + up, 0.1], 0.2);
    arm(1, [0.1, 1.07 + up, 0.285], [0.215, 1.12 + up, -0.1], 0.2);
  } else if (mode === 'book') {
    arm(-1, [0.12 + hx, 1.07 + up, -0.275], [0.31 + hx, 1.02 + up, -0.12]);
    arm(1, [0.14 + hx, 1.1 + up, 0.275], [0.33 + hx, 1.12 + up, 0.11]);
    B.box([0.37 + hx, 1.05 + up, -0.04], [0.03, 0.29, 0.4], C.paper, FIG.held, -0.5, 0);
    B.box([0.355 + hx, 1.05 + up, -0.04], [0.022, 0.31, 0.42], C.indigo, FIG.obi, -0.5, 0);
    for (let k = 0; k < 3; k++) B.beam([0.395 + hx, 1.09 + up - k * 0.05, -0.19 + k * 0.03], [0.4 + hx, 1.11 + up - k * 0.05, -0.04], 0.006, C.dark, FIG.hair);
    B.beam([0.33 + hx, 1.13 + up, 0.11], [0.44 + hx, 1.25 + up, 0.04], 0.008, C.board, FIG.hair);
  } else if (mode === 'pipe') {
    arm(-1, [0.02, 1.07 + up, -0.285], [0.15, 0.96 + up, -0.16]);
    arm(1, [0.1, 1.1 + up, 0.285], [0.2, 1.37 + up, 0.13]);
    B.beam([0.2, 1.4 + up, 0.12], [0.43, 1.43 + up, 0.15], 0.009, C.dark, FIG.hair);
    tube(B, [0.43, 1.425 + up, 0.15], [0.445, 1.47 + up, 0.152], 0.016, 0.024, 6, C.glow, FIG.held, C.glow);
  } else if (mode === 'pole') {
    // a carrying pole across the shoulder, a laden basket swinging from either end
    arm(1, [0.14, 1.12 + up, 0.31], [0.21, 1.4 + up, 0.25], 0.22);
    arm(-1, [-0.02, 1.07 + up, -0.285], [0.07, 0.83 + up, -0.265]);
    const bend = (t) => [0.02 + 1.02 * t, 1.43 + up - 0.1 * t * t, 0.24];
    for (let k = -4; k < 4; k++) tube(B, bend(k / 4), bend((k + 1) / 4), 0.026, 0.026, 5, C.culm, 0.46);
    for (const e of [-1, 1]) {
      const end = bend(e * 0.95);
      for (const [dx, dz] of [[-0.18, 0], [0.18, 0], [0, 0.18]]) B.beam(end, [end[0] + dx, 0.66, end[2] + dz], 0.006, C.board, FIG.hair);
      basket(B, end[0], 0.42, end[2], 0.22, 0.24, true);
    }
  } else if (mode === 'pinwheel') {
    // one hand holds up a paper windmill, red and white vanes folded to the pin
    arm(-1, [-0.015, 1.07 + up, -0.285], [0.075, 0.82 + up, -0.265], 0.34);
    arm(1, [0.08, 1.07 + up, 0.38], [0.23, 1.19 + up, 0.41], 0.34);
    tube(B, [0.225, 1.1 + up, 0.405], [0.265, 1.6 + up, 0.515], 0.012, 0.012, 5, C.board, 0.46, C.board);
    const hub = [0.29, 1.62 + up, 0.52];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * TAU + 0.3, b = a + 1.15;
      const P = (r, t, d) => [hub[0] + d, hub[1] + Math.sin(t) * r, hub[2] + Math.cos(t) * r];
      B.tri(P(0, 0, 0.01), P(0.185, a, 0.0), P(0.125, b, 0.055), k % 2 ? C.paper : C.red, FIG.held);
      B.tri(P(0, 0, 0.0), P(0.125, b, 0.05), P(0.185, a, -0.006), shade(k % 2 ? C.paper : C.red, 0.7), FIG.held);
    }
    B.box([hub[0] + 0.04, hub[1], hub[2]], [0.03, 0.04, 0.04], C.ochre, FIG.held);
  } else if (mode === 'staff') {
    arm(1, [0.07 + hx * 0.4, 1.08 + up, 0.31], [0.27 + hx * 0.5, 1.05 + up, 0.27]);
    arm(-1, [-0.04, 1.07 + up, -0.285], [-0.1, 0.9 + up, -0.16]);
    tube(B, [0.36 + hx * 0.5, 0.01, 0.29], [0.26 + hx * 0.5, 1.2 + up, 0.265], 0.019, 0.024, 6, C.board, 0.46, C.board);
  }
  const m = B.done();
  const k = (o.scale || 1) * 1.18;
  for (let i = 0; i < m.verts.length; i += 10) { m.verts[i] *= k; m.verts[i + 1] *= k; m.verts[i + 2] *= k; }
  return m;
}

/** Every mesh the coast needs, keyed by the prop kind the renderer draws it as. */
export function villageMeshes() {
  const iitsu = { robe: hex('#566481'), obi: hex('#2c3347'), hair: 'bald', arms: 'book', hunch: 0.09, lining: hex('#d9d2bd') };   // slate
  const oei = { robe: hex('#6a6aa0'), obi: hex('#d8b24a'), pattern: 'stripe', hair: 'bun', arms: 'pipe', lining: hex('#c9533c') }; // a dull indigo-violet
  return {
    land: landMesh(),
    village: villageMesh(),
    villageFar: villageMesh(true),
    otoku: figureMesh({ robe: hex('#3b4a6b'), obi: hex('#c9a456'), pattern: 'kasuri', apron: hex('#b4553a'), hair: 'bun', arms: 'hips' }),
    gonza: figureMesh({ robe: hex('#2f5149'), obi: hex('#c2603f'), pattern: 'stripe', hair: 'band', arms: 'crossed', short: true, scale: 1.07 }),
    iitsu: figureMesh(iitsu),
    oei: figureMesh(oei),
    iitsuSit: figureMesh({ ...iitsu, seated: true }),
    oeiSit: figureMesh({ ...oei, seated: true }),
    villager: figureMesh({ robe: hex('#52607a'), obi: hex('#d8c9a2'), hair: 'hat', arms: 'pole', short: true }),
    elder: figureMesh({ robe: hex('#7c6a55'), obi: hex('#3d3a34'), pattern: 'stripe', hair: 'topknot', arms: 'staff', hunch: 0.11 }),
    child: figureMesh({ robe: hex('#b4553a'), obi: hex('#e6d9b8'), pattern: 'kasuri', child: true, hair: 'tuft', arms: 'pinwheel', short: true, leggings: hex('#e6cfab'), lining: hex('#d8b24a'), scale: 0.6 }),
  };
}
