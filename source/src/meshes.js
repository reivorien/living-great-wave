// Procedural geometry: sea grids and the oshiokuri-bune (fast fishing boat) with its crew.
// Nothing is loaded; every vertex is computed here.

import { TAU, clamp, mix, rng, smoothstep, v3 } from './math.js';

// ---------------------------------------------------------------------------------------------
// Sea grids
// ---------------------------------------------------------------------------------------------

/** One radial strip of quads for the polar sea. Vertex = (ring index, side 0|1). */
export function polarStrip(rings) {
  const verts = new Float32Array((rings + 1) * 4);
  const idx = new Uint16Array(rings * 6);
  for (let i = 0; i <= rings; i++) verts.set([i, 0, i, 1], i * 4);
  for (let i = 0; i < rings; i++) {
    const a = i * 2;
    idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
  }
  return { verts, idx };
}

/** Regular (u,v) grid for a great-wave patch: ns rows across the wave, nl columns along it. */
export function patchGrid(ns, nl) {
  const verts = new Float32Array((ns + 1) * (nl + 1) * 2);
  const idx = new Uint32Array(ns * nl * 6);
  let o = 0;
  for (let j = 0; j <= nl; j++) for (let i = 0; i <= ns; i++) { verts[o++] = i / ns; verts[o++] = j / nl; }
  o = 0;
  for (let j = 0; j < nl; j++) {
    for (let i = 0; i < ns; i++) {
      const a = j * (ns + 1) + i, b = a + 1, c = a + ns + 1, d = c + 1;
      idx[o++] = a; idx[o++] = b; idx[o++] = c; idx[o++] = b; idx[o++] = d; idx[o++] = c;
    }
  }
  return { verts, idx };
}

// ---------------------------------------------------------------------------------------------
// Boat
// ---------------------------------------------------------------------------------------------

export const BOAT = {
  length: 12.6,
  beam: 1.22, // half beam
  deck: 0.24, // floor boards above the keel
  helm: [-5.0, 2.02, 0], // where the helmsman's eyes are (boat frame: x toward bow, y up)
};

const bx = (u) => (u - 0.5) * BOAT.length;
const halfBeam = (u) =>
  BOAT.beam * (u < 0.4 ? mix(0.6, 1, smoothstep(0, 0.4, u)) : 1 - Math.pow((u - 0.4) / 0.6, 2.3));
const keelY = (u) => 1.3 * Math.pow(smoothstep(0.58, 1, u), 1.5) + 0.22 * Math.pow(1 - smoothstep(0, 0.26, u), 2);
const sheerY = (u) => 0.8 + 1.55 * Math.pow(Math.max(u - 0.52, 0) / 0.48, 2.1) + 0.2 * (1 - smoothstep(0, 0.3, u));
// Half cross-section from keel to gunwale: (fraction of half beam, fraction of depth).
const SECTION = [[0, 0], [0.5, 0.045], [0.83, 0.46], [1, 1]];

function hullPoint(u, k, inset = 0) {
  const b = Math.max(halfBeam(u) - inset, 0), yk = keelY(u) + inset * 0.7, ys = sheerY(u);
  return [bx(u), yk + SECTION[k][1] * (ys - yk), SECTION[k][0] * b];
}

/** Collects flat-shaded triangles. Vertex = position(3) normal(3) colour(3) id(1). */
export class Builder {
  constructor() { this.v = []; this.i = []; }
  tri(a, b, c, col, id, flip = false) {
    let n = v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)));
    if (flip) n = v3.scale(n, -1);
    const base = this.v.length / 10;
    for (const p of [a, b, c]) this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], col[0], col[1], col[2], id);
    this.i.push(base, base + 1, base + 2);
  }
  quad(a, b, c, d, col, id, flip = false) {
    this.tri(a, b, c, col, id, flip);
    this.tri(a, c, d, col, id, flip);
  }
  /** Axis-aligned box, optionally rotated about z (pitch) then y (yaw). */
  box(centre, size, col, id, pitch = 0, yaw = 0) {
    const [hx, hy, hz] = [size[0] / 2, size[1] / 2, size[2] / 2];
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
    const P = (x, y, z) => {
      const x1 = x * cp - y * sp, y1 = x * sp + y * cp;
      return [centre[0] + x1 * cy + z * sy, centre[1] + y1, centre[2] - x1 * sy + z * cy];
    };
    const c = [P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(-hx, hy, -hz), P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz)];
    this.quad(c[0], c[3], c[2], c[1], col, id);
    this.quad(c[4], c[5], c[6], c[7], col, id);
    this.quad(c[0], c[1], c[5], c[4], col, id);
    this.quad(c[3], c[7], c[6], c[2], col, id);
    this.quad(c[0], c[4], c[7], c[3], col, id);
    this.quad(c[1], c[2], c[6], c[5], col, id);
  }
  /** Square-section beam from a to b; `flat` widens it sideways into a blade. */
  beam(a, b, half, col, id, flat = 0) {
    const d = v3.norm(v3.sub(b, a));
    // (a plumb post has no side across the vertical: take one across x instead, or it would
    // collapse to nothing, as every upright post once did)
    const side = v3.norm(v3.cross(d, Math.abs(d[1]) > 0.98 ? [1, 0, 0] : [0, 1, 0]));
    const up = v3.cross(side, d);
    const w = flat || half;
    const c = (p, i, j) => v3.add(p, v3.add(v3.scale(side, i * w), v3.scale(up, j * half)));
    const A = [c(a, -1, -1), c(a, 1, -1), c(a, 1, 1), c(a, -1, 1)], Bq = [c(b, -1, -1), c(b, 1, -1), c(b, 1, 1), c(b, -1, 1)];
    for (let k = 0; k < 4; k++) this.quad(A[k], A[(k + 1) % 4], Bq[(k + 1) % 4], Bq[k], col, id);
    this.quad(Bq[0], Bq[1], Bq[2], Bq[3], col, id);
  }
  /** Smooth ellipsoid (normals are per-vertex so figures read as rounded forms). */
  ellipsoid(centre, radii, col, id, lean = 0, colTop = null, topCut = 0.3, nu = 14, nv = 9) {
    const base = this.v.length / 10;
    const cl = Math.cos(lean), sl = Math.sin(lean);
    for (let j = 0; j <= nv; j++) {
      const phi = (j / nv) * Math.PI;
      for (let i = 0; i <= nu; i++) {
        const th = (i / nu) * TAU;
        const n0 = [Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)];
        const p0 = [n0[0] * radii[0], n0[1] * radii[1], n0[2] * radii[2]];
        const nn = v3.norm([n0[0] / radii[0], n0[1] / radii[1], n0[2] / radii[2]]);
        // lean about z (toward +x)
        const p = [p0[0] * cl + p0[1] * sl, -p0[0] * sl + p0[1] * cl, p0[2]];
        const n = [nn[0] * cl + nn[1] * sl, -nn[0] * sl + nn[1] * cl, nn[2]];
        const c = colTop && n0[1] > topCut ? colTop : col;
        this.v.push(centre[0] + p[0], centre[1] + p[1], centre[2] + p[2], n[0], n[1], n[2], c[0], c[1], c[2], colTop && n0[1] > topCut ? id + 0.03 : id);
      }
    }
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
        this.i.push(a, c, b, b, c, d);
      }
    }
  }
  /** A quad whose corners each carry their own colour: for wiped gradations. */
  wash(pts, cols, n, id) {
    const base = this.v.length / 10;
    for (let k = 0; k < 4; k++) this.v.push(pts[k][0], pts[k][1], pts[k][2], n[0], n[1], n[2], cols[k][0], cols[k][1], cols[k][2], id);
    this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  done() { return { verts: new Float32Array(this.v), idx: new Uint32Array(this.i) }; }
}

/**
 * A faceted body drawn through a run of cross-sections: each is [x, y, half depth, half width,
 * colour, id], eight-sided, tipped to follow the spine. Flat facets give the printer's key
 * block creases to catch, so a figure reads as folded cloth and not as a smooth bean.
 */
export function loft(B, z, rings) {
  const around = (i) => {
    const [x, y, d, w] = rings[i];
    const p = rings[Math.max(i - 1, 0)], q = rings[Math.min(i + 1, rings.length - 1)];
    const tx = q[0] - p[0], ty = q[1] - p[1], len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len, ny = tx / len; // out through the back
    const shape = [[1, 0], [0.82, 0.72], [0.12, 1], [-0.72, 0.8], [-1, 0], [-0.72, -0.8], [0.12, -1], [0.82, -0.72]];
    return shape.map(([a, b]) => [x + nx * a * d, y + ny * a * d, z + b * w]);
  };
  let prev = around(0);
  for (let i = 1; i < rings.length; i++) {
    const next = around(i), [, , , , col, id] = rings[i];
    for (let k = 0; k < 8; k++) B.quad(prev[k], next[k], next[(k + 1) % 8], prev[(k + 1) % 8], col, id);
    prev = next;
  }
  const cap = (ring, c, col, id) => { for (let k = 0; k < 8; k++) B.tri(c, ring[k], ring[(k + 1) % 8], col, id); };
  const first = rings[0], last = rings[rings.length - 1];
  cap(around(0), [first[0], first[1], z], first[4], rings[1][5]);
  cap(prev, [last[0], last[1], z], last[4], last[5]);
}

/** Where a rower holds his oar: ahead of his knees and above them, out to his own side. */
const GRIP = [0.53, 0.67, 0.19];

// A rounder cross-section than loft's, for the crew who are seen close from the helm: twelve
// facets, a little squared across the shoulders.
const ROUND = Array.from({ length: 12 }, (_, k) => {
  const t = (k / 12) * TAU, c = Math.cos(t), s = Math.sin(t);
  return [Math.sign(c) * Math.pow(Math.abs(c), 0.8), Math.sign(s) * Math.pow(Math.abs(s), 0.8)];
});

/** The way out through the back at ring i of a run of cross-sections. */
function spineOut(rings, i) {
  const p = rings[Math.max(i - 1, 0)], q = rings[Math.min(i + 1, rings.length - 1)];
  const tx = q[0] - p[0], ty = q[1] - p[1], len = Math.hypot(tx, ty) || 1;
  return [-ty / len, tx / len];
}

/** A point on the back of a round loft: ring f (may fall between rings), b -1..1 across it. */
function onBack(rings, z, f, b, lift = 0.012) {
  const i = Math.min(Math.floor(f), rings.length - 2), t = f - i;
  const at = (k) => {
    const [x, y, d, w] = rings[k], [nx, ny] = spineOut(rings, k);
    const out = Math.pow(Math.max(1 - Math.pow(Math.abs(b), 2.5), 0), 0.4) * d + lift;
    return [x + nx * out, y + ny * out, z + b * w * 1.02];
  };
  const p = at(i), q = at(i + 1);
  return [mix(p[0], q[0], t), mix(p[1], q[1], t), mix(p[2], q[2], t)];
}

function loftRound(B, z, rings) {
  const around = (i) => {
    const [x, y, d, w] = rings[i], [nx, ny] = spineOut(rings, i);
    return ROUND.map(([a, b]) => [x + nx * a * d, y + ny * a * d, z + b * w]);
  };
  let prev = around(0);
  for (let i = 1; i < rings.length; i++) {
    const next = around(i), [, , , , col, id] = rings[i];
    // (the flanks are cut a block darker, whichever way the light falls)
    for (let k = 0; k < 12; k++) {
      const flank = Math.abs(ROUND[k][1] + ROUND[(k + 1) % 12][1]) > 1.45 ? 0.78 : 1;
      B.quad(prev[k], next[k], next[(k + 1) % 12], prev[(k + 1) % 12], flank < 1 ? v3.scale(col, flank) : col, id);
    }
    prev = next;
  }
  const cap = (ring, c, col, id) => { for (let k = 0; k < 12; k++) B.tri(c, ring[k], ring[(k + 1) % 12], col, id); };
  const first = rings[0], last = rings[rings.length - 1];
  cap(around(0), [first[0], first[1], z], first[4], rings[1][5]);
  cap(prev, [last[0], last[1], z], last[4], last[5]);
}

/** A cord or hem laid along the back, from [ring, across] to [ring, across] through the points. */
function cord(B, rings, z, path, half, col, id) {
  const pts = [];
  for (let i = 0; i < path.length - 1; i++) {
    for (let k = 0; k < 3; k++) {
      const t = k / 3;
      pts.push(onBack(rings, z, mix(path[i][0], path[i + 1][0], t), mix(path[i][1], path[i + 1][1], t)));
    }
  }
  pts.push(onBack(rings, z, ...path[path.length - 1]));
  for (let i = 0; i < pts.length - 1; i++) B.beam(pts[i], pts[i + 1], half * 0.6, col, id, half);
}

/** A flat cut of cloth with a little body to it, seen from both sides: a hanging sleeve, a knot. */
function flap(B, pts, thick, col, id) {
  const other = pts.map((p) => [p[0] + thick[0], p[1] + thick[1], p[2] + thick[2]]);
  for (let i = 1; i < pts.length - 1; i++) {
    B.tri(pts[0], pts[i], pts[i + 1], col, id);
    B.tri(other[0], other[i + 1], other[i], col, id);
  }
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    B.quad(pts[i], other[i], other[j], pts[j], col, id);
  }
}

/**
 * One of the crew, bent low over his oar with his head down against the spray: folded legs, a
 * kimono rounded across the shoulders with a banded sash, a collar and either a house crest on
 * the back or the sleeves tied up with crossed cords; and either a headcloth knotted behind or a
 * shaven pate with its folded topknot. (ids: see vsBoat.)
 */
function rower(B, x, y, z, s, pal, R, n) {
  const cloth = v3.scale(pal.cloth, 0.9 + 0.2 * R());
  const dark = v3.scale(cloth, 0.56), light = v3.scale(cloth, 1.26);
  const linen = v3.scale(pal.foam || [0.93, 0.9, 0.82], 0.96);
  const sash = n % 3 === 1 ? v3.scale(pal.wood, 1.18) : v3.scale(linen, 0.82);
  const bow = (R() - 0.5) * 0.09; // (no two bend alike)
  const tied = [1, 0, 0, 1, 1, 0, 0, 1][n % 8];    // sleeves tied up with a cord
  const wrapped = [1, 0, 0, 1, 0, 1, 1, 1][n % 8]; // a headcloth
  // knees drawn up, shins folded back under him
  for (const t of [-1, 1]) {
    B.beam([x - 0.24, y + 0.13, z + t * 0.11], [x + 0.2, y + 0.27, z + t * 0.17], 0.072, dark, 0.918);
    B.beam([x + 0.2, y + 0.25, z + t * 0.17], [x - 0.12, y + 0.06, z + t * 0.15], 0.048, v3.scale(pal.skin, 0.9), 0.919);
  }
  // seat, sash, the long curved back, the slope of the shoulders, the nape
  const back = [
    [x - 0.31, y + 0.13, 0.085, 0.12, dark, 0.92],
    [x - 0.25, y + 0.22, 0.14, 0.175, dark, 0.92],
    [x - 0.215, y + 0.285, 0.152, 0.182, sash, 0.945],
    [x - 0.165, y + 0.36, 0.158, 0.188, sash, 0.945],
    [x - 0.065, y + 0.5 + bow * 0.4, 0.178, 0.222, cloth, 0.93],
    [x + 0.065, y + 0.61 + bow * 0.8, 0.175, 0.262, cloth, 0.93],
    [x + 0.175, y + 0.665 + bow, 0.15, 0.268, cloth, 0.93],
    [x + 0.255, y + 0.7 + bow, 0.113, 0.205, light, 0.93],
    [x + 0.315, y + 0.725 + bow, 0.078, 0.1, light, 0.93],
    [x + 0.355, y + 0.74 + bow, 0.058, 0.064, pal.skin, 0.958],
  ];
  loftRound(B, z, back);
  // the collar: a pale band round the nape
  cord(B, back, z, [[7.55, -0.62], [8.05, -0.4], [8.3, 0], [8.05, 0.4], [7.55, 0.62]], 0.022, linen, 0.948);
  // folds in the cloth, cut as dark strokes
  cord(B, back, z, [[3.8, 0.04 * s], [5.0, 0.0], [6.1, -0.02 * s]], 0.006, dark, 0.93);
  for (const t of [-1, 1]) cord(B, back, z, [[3.9, t * 0.62], [4.7, t * 0.4], [5.2, t * 0.34]], 0.005, dark, 0.93);
  if (tied) {
    // the tasuki, crossed on his back
    const cordCol = n % 4 === 0 ? v3.scale(pal.red || [0.69, 0.33, 0.24], 1.0) : linen;
    cord(B, back, z, [[6.9, -0.74], [5.9, -0.36], [4.9, 0.06], [3.9, 0.52]], 0.017, cordCol, 0.9445);
    cord(B, back, z, [[6.9, 0.74], [5.9, 0.36], [4.9, -0.06], [3.9, -0.52]], 0.017, cordCol, 0.9445);
  } else {
    // the house crest: a pale ring with its mark
    const c = onBack(back, z, 5.65, 0, 0.016);
    const [nx, ny] = spineOut(back, 6);
    const disc = (r, lift, col, id) => {
      const mid = [c[0] + nx * lift, c[1] + ny * lift, c[2]];
      const rim = Array.from({ length: 10 }, (_, k) => {
        const t = (k / 10) * TAU, a = Math.cos(t) * r, b = Math.sin(t) * r;
        return [mid[0] + ny * a, mid[1] - nx * a, mid[2] + b];
      });
      for (let k = 0; k < 10; k++) B.tri(mid, rim[k], rim[(k + 1) % 10], col, id);
    };
    disc(0.088, 0, linen, 0.9462);
    disc(0.056, 0.006, cloth, 0.93);
    disc(0.026, 0.012, linen, 0.9462);
  }
  // the head, bowed
  const hx = x + 0.455, hy = y + 0.79 + bow, hz = z + s * 0.02;
  B.ellipsoid([hx, hy, hz], [0.128, 0.122, 0.11], pal.skin, 0.962, -0.5, null, 0.3, 11, 8);
  for (const t of [-1, 1]) B.ellipsoid([hx - 0.015, hy - 0.01, hz + t * 0.108], [0.03, 0.038, 0.016], v3.scale(pal.skin, 0.84), 0.9645, -0.5, null, 0.3, 7, 5);
  if (wrapped) {
    // a headcloth drawn over the crown and knotted behind, its two ends loose in the wind
    const cloth2 = n % 5 === 2 ? v3.scale(light, 1.1) : linen;
    B.ellipsoid([hx - 0.014, hy + 0.034, hz], [0.134, 0.103, 0.121], cloth2, 0.9505, -0.62, null, 0.3, 11, 8);
    const k = [hx - 0.135, hy + 0.055, hz - s * 0.015];
    B.ellipsoid(k, [0.034, 0.03, 0.04], cloth2, 0.9535, 0, null, 0.3, 7, 5);
    flap(B, [k, [k[0] - 0.1, k[1] + 0.085, k[2] + 0.05], [k[0] - 0.165, k[1] + 0.055, k[2] + 0.115], [k[0] - 0.08, k[1] + 0.02, k[2] + 0.045]], [0, -0.012, 0], cloth2, 0.9505);
    flap(B, [k, [k[0] - 0.07, k[1] + 0.025, k[2] - 0.05], [k[0] - 0.15, k[1] - 0.035, k[2] - 0.085], [k[0] - 0.055, k[1] - 0.04, k[2] - 0.035]], [0, -0.012, 0], cloth2, 0.9505);
  } else {
    // hair round the sides and back, and the topknot folded forward over the shaven pate
    B.ellipsoid([hx - 0.04, hy - 0.012, hz], [0.108, 0.098, 0.119], pal.hair, 0.955, -0.62, null, 0.3, 11, 8);
    B.ellipsoid([hx - 0.062, hy + 0.1, hz], [0.04, 0.033, 0.034], pal.hair, 0.968, 0, null, 0.3, 7, 5);
    B.beam([hx - 0.06, hy + 0.125, hz], [hx + 0.065, hy + 0.133, hz], 0.015, pal.hair, 0.968, 0.021);
    B.beam([hx - 0.072, hy + 0.07, hz], [hx - 0.066, hy + 0.112, hz], 0.024, linen, 0.949);
  }
  // both arms to the loom of the oar: sleeves (hanging, or tied up short), bare forearms, fists
  const grip = [x + GRIP[0], y + GRIP[1], z + s * GRIP[2]];
  for (const t of [-1, 1]) {
    const shoulder = [x + 0.16, y + 0.66 + bow, z + t * 0.225];
    const elbow = [x + 0.27 + 0.04 * t * s, y + 0.46 + bow * 0.5, z + t * 0.33 + s * 0.035];
    // the near hand a little way down the loom, the far one reaching across under the chin
    const hand = t === s ? [grip[0] - 0.095, grip[1] - 0.045, grip[2] + s * 0.15] : grip;
    const sleeve = t === s ? cloth : v3.scale(cloth, 0.84);
    if (tied) {
      const mid = v3.add(shoulder, v3.scale(v3.sub(elbow, shoulder), 0.56));
      B.beam(shoulder, mid, 0.076, sleeve, 0.935, 0.07);
      B.beam(mid, elbow, 0.048, pal.skin, 0.9575);
    } else {
      B.beam(shoulder, elbow, 0.062, sleeve, 0.935, 0.062);
      // the deep square sleeve of the kimono, hanging from the arm
      flap(B, [shoulder, elbow, [elbow[0] - 0.025, elbow[1] - 0.15, elbow[2] + t * 0.008], [shoulder[0] - 0.17, shoulder[1] - 0.25, shoulder[2] - t * 0.012], [shoulder[0] - 0.13, shoulder[1] - 0.08, shoulder[2]]], [0, 0, t * 0.04], v3.scale(sleeve, 0.9), 0.935);
      B.beam([elbow[0] - 0.025, elbow[1] - 0.15, elbow[2] + t * 0.028], [shoulder[0] - 0.17, shoulder[1] - 0.25, shoulder[2] + t * 0.028], 0.012, light, 0.935);
    }
    B.beam(elbow, hand, 0.04, pal.skin, 0.9575);
    B.ellipsoid(hand, [0.056, 0.05, 0.052], pal.skin, 0.944, 0.4, null, 0.3, 7, 5);
  }
}

/**
 * The water standing up against a hull under way, seen edge on where the flat marks on the sea
 * (hullMarks in the shaders) are foreshortened to nothing: curling claws of spray thrown off
 * where the stem cuts in, and a low lapping edge along the planks. Each piece is two-tone, an
 * ice-blue cut behind the cream. vsBoat raises and works it with the boat's way.
 */
function spray(B, pal) {
  const WL = 0.44, CREAM = 0.5605, ICE = 0.5612;
  const cream = pal.foam || [0.93, 0.9, 0.82], ice = pal.pale || [0.67, 0.77, 0.78];
  // the side of the hull at the waterline, a little proud of the planks
  const side = (x, y) => {
    const u = clamp(x / BOAT.length + 0.5, 0, 1), k = clamp((y - keelY(u)) / Math.max(sheerY(u) - keelY(u), 0.1), 0, 1);
    const f = k < 0.46 ? mix(0.5, 0.83, clamp((k - 0.045) / 0.415, 0, 1)) : mix(0.83, 1, (k - 0.46) / 0.54);
    return halfBeam(u) * f + 0.09;
  };
  // a hooked claw of water: up from its root, over aft and down to a point
  const claw = (x, size, s, lean) => {
    const N = 9, z0 = side(x, WL);
    for (const [col, id, dx, dy, grow, dz] of [[ice, ICE, -0.13, -0.02, 1.16, -0.015], [cream, CREAM, 0, 0, 1, 0]]) {
      let cx = x + dx * size, cy = WL - 0.12 + dy, prev = null;
      for (let i = 0; i <= N; i++) {
        const t = i / N, th = 1.62 + lean + 2.75 * t * t * 0.55 + 1.3 * t;
        const w = size * grow * 0.36 * Math.pow(1 - t, 0.85) * (0.8 + 0.2 * Math.sin(t * 9 + x));
        const nx = -Math.sin(th), ny = Math.cos(th);
        const z = s * (z0 + dz + 0.42 * size * t);
        const a = [cx + nx * w * 0.5, cy + ny * w * 0.5, z], b = [cx - nx * w * 0.5, cy - ny * w * 0.5, z];
        if (prev) B.quad(prev[0], prev[1], b, a, col, id);
        prev = [a, b];
        cx += Math.cos(th) * size * 1.15 / N; cy += Math.sin(th) * size * 1.15 / N;
      }
    }
  };
  for (const s of [-1, 1]) {
    claw(3.75, 1.2, s, -0.2); claw(3.1, 0.85, s, 0.12); claw(2.15, 0.98, s, 0.05);
    claw(1.2, 0.52, s, 0.3); claw(-0.55, 0.43, s, 0.45); claw(-2.7, 0.36, s, 0.35);
    claw(-4.6, 0.62, s, 0.28); claw(-5.9, 0.78, s, 0.18);
    // the lapping edge: torn into little points above and hanging in ragged drips below, with
    // stretches of bare planking between. (A level foot, bared where she lies on a steep face,
    // showed as a slab of white paper glued along her side.)
    const R = rng(31 + s);
    const N = 96;
    let x = -6.34, last = null;
    for (let i = 0; i <= N; i++) {
      const aft = 1 - smoothstep(-6.3, -3.4, x), bowPart = Math.exp(-Math.pow((x - 3.2) / 1.0, 2));
      const peak = i % 4 === 1 ? 1 : i % 4 === 2 ? 0.5 : i % 4 === 3 ? 0.12 : 0.28;
      const swell = 0.55 + 0.45 * Math.sin(x * 2.3 + s * 1.7);
      const h = (0.04 + (0.11 + 0.2 * aft + 0.24 * bowPart) * peak * (0.45 + R()) * (0.5 + swell)) * (1 - smoothstep(3.7, 4.0, x));
      const hang = i % 4 === 3 ? 0.2 + 0.2 * R() : i % 4 === 1 ? 0.015 : 0.05 + 0.05 * R();
      const top = [x - (i % 4 === 1 ? 0.15 : 0), WL + h, s * (side(x, WL + h) + 0.02)];
      const foot = [x - (i % 4 === 3 ? 0.13 : 0), WL - hang, s * (side(x, WL - hang) + 0.05)];
      const bare = bowPart < 0.35 && Math.sin(x * 1.75 + s) + 0.6 * Math.sin(x * 4.3 - s * 2) < -0.7;
      if (last && !bare) {
        B.quad(last[1], foot, top, last[0], cream, CREAM);
        const up = (p) => [p[0] - 0.09, p[1] + 0.065, p[2] - s * 0.015];
        B.quad(last[0], top, up(top), up(last[0]), ice, ICE);
        // a small blue hook cut into the white here and there
        if (i % 7 === 3 && h > 0.1) {
          const at = (dx, dy) => [x + dx, WL + dy, s * (side(x + dx, WL + dy) + 0.075)];
          const k = Math.min(h, 0.22);
          B.quad(at(0.14, -0.02), at(0.02, k * 0.55), at(-0.05, k * 0.52), at(0.04, -0.02), ice, ICE);
          B.quad(at(0.02, k * 0.55), at(-0.14, k * 0.34), at(-0.12, k * 0.28), at(-0.05, k * 0.52), ice, ICE);
        }
      }
      last = [top, foot];
      x += 10.34 / N;
    }
  }
}

/**
 * Build the boat. Colours are 0..1 multipliers of the boat tint for timber (id < 0.9) and
 * absolute colours for the crew (id > 0.9). `pal` supplies cloth/skin colours.
 */
export function boatMesh(pal) {
  const B = new Builder();
  const R = rng(7);
  const NU = 26;
  const ID = 0.7;
  const K = SECTION.length;

  // --- planking: three strakes a side, outside and inside
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < NU; i++) {
      const u0 = i / NU, u1 = (i + 1) / NU;
      for (let k = 0; k < K - 1; k++) {
        const tone = [0.8, 0.9, 1.0][k] * (0.96 + 0.06 * R());
        const col = [tone, tone, tone];
        const m = (p) => [p[0], p[1], p[2] * side];
        B.quad(m(hullPoint(u0, k)), m(hullPoint(u1, k)), m(hullPoint(u1, k + 1)), m(hullPoint(u0, k + 1)), col, ID + k * 0.016, side > 0);
        const ti = tone * 0.86;
        B.quad(m(hullPoint(u0, k, 0.07)), m(hullPoint(u1, k, 0.07)), m(hullPoint(u1, k + 1, 0.07)), m(hullPoint(u0, k + 1, 0.07)), [ti, ti, ti], ID + 0.05 + k * 0.016, side < 0);
      }
      // gunwale rail
      const g = (u, inset, lift) => { const p = hullPoint(u, K - 1, inset); return [p[0], p[1] + lift, p[2] * side]; };
      B.quad(g(u0, -0.05, 0.05), g(u1, -0.05, 0.05), g(u1, 0.09, 0.05), g(u0, 0.09, 0.05), [0.72, 0.7, 0.68], ID + 0.1, side < 0);
      B.quad(g(u0, -0.05, -0.07), g(u1, -0.05, -0.07), g(u1, -0.05, 0.05), g(u0, -0.05, 0.05), [0.66, 0.64, 0.62], ID + 0.1, side > 0);
    }
  }
  // --- transom
  {
    const pts = [];
    for (let k = 0; k < K; k++) pts.push(hullPoint(0, k));
    for (let k = 0; k < K - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      B.quad([a[0], a[1], -a[2]], [a[0], a[1], a[2]], [b[0], b[1], b[2]], [b[0], b[1], -b[2]], [0.84, 0.84, 0.84], ID + 0.02);
    }
  }
  // --- floor boards
  for (let i = 1; i < NU - 3; i++) {
    const u0 = i / NU, u1 = (i + 1) / NU;
    const w0 = halfBeam(u0) * 0.62, w1 = halfBeam(u1) * 0.62;
    const y0 = keelY(u0) + BOAT.deck, y1 = keelY(u1) + BOAT.deck;
    const t = 0.78 + 0.08 * R();
    B.quad([bx(u0), y0, -w0], [bx(u0), y0, w0], [bx(u1), y1, w1], [bx(u1), y1, -w1], [t, t, t], ID + 0.12 + (i & 1) * 0.012);
  }
  // --- cross beams: they run through the hull and stand proud of the sides, as in the print
  const stations = [0.17, 0.29, 0.41, 0.53, 0.65, 0.77];
  for (const u of stations) {
    const y = sheerY(u) - 0.1;
    B.box([bx(u), y, 0], [0.16, 0.1, halfBeam(u) * 2 + 0.5], [0.7, 0.68, 0.66], ID + 0.14);
    // rowlock posts
    for (const s of [-1, 1]) B.box([bx(u) + 0.3, sheerY(u) + 0.13, s * (halfBeam(u) + 0.02)], [0.07, 0.3, 0.07], [0.62, 0.6, 0.58], ID + 0.16);
  }
  // --- stem: the long prow timber
  for (let i = 0; i < 9; i++) {
    const u0 = 0.66 + (i / 9) * 0.36, u1 = 0.66 + ((i + 1) / 9) * 0.36;
    const top = (u) => (u <= 1 ? sheerY(u) : sheerY(1) + (u - 1) * 9) + 0.08;
    const bot = (u) => (u <= 1 ? keelY(u) : keelY(1) + (u - 1) * 14) - 0.1;
    for (const s of [-1, 1]) {
      B.quad([bx(u0), bot(u0), s * 0.055], [bx(u1), bot(u1), s * 0.055], [bx(u1), top(u1), s * 0.055], [bx(u0), top(u0), s * 0.055], [0.74, 0.72, 0.7], ID + 0.18, s > 0);
    }
    B.quad([bx(u0), bot(u0), -0.055], [bx(u1), bot(u1), -0.055], [bx(u1), bot(u1), 0.055], [bx(u0), bot(u0), 0.055], [0.66, 0.64, 0.62], ID + 0.18);
    B.quad([bx(u0), top(u0), -0.055], [bx(u1), top(u1), -0.055], [bx(u1), top(u1), 0.055], [bx(u0), top(u0), 0.055], [0.8, 0.78, 0.76], ID + 0.18, true);
  }
  // --- steering oar (ro) over the stern quarter: built as one collinear shaft + blade beam so
  // the blade never appears detached or offset from any camera angle
  const roA = [bx(0) + 0.55, 1.24, 0.56], roB = [bx(0) - 2.05, 0.05, 0.36];
  const roD = v3.norm(v3.sub(roB, roA));
  B.beam(roA, roB, 0.038, [0.6, 0.58, 0.56], ID + 0.22);
  B.beam(v3.sub(roB, v3.scale(roD, 0.88)), roB, 0.024, [0.6, 0.58, 0.56], ID + 0.22, 0.11);

  // --- crew: eight rowers bent over their oars, heads down against the spray. Each sits just
  // ahead of a cross beam, clear of the next.
  const rows = [0.336, 0.456, 0.576, 0.696];
  const oarWood = v3.scale(pal.wood, 0.7);
  for (const [row, u] of rows.entries()) {
    for (const s of [-1, 1]) {
      const z = s * halfBeam(u) * 0.5;
      const y = keelY(u) + BOAT.deck;
      const x = bx(u) + (R() - 0.5) * 0.1;
      rower(B, x, y, z, s, pal, R, row * 2 + (s > 0 ? 1 : 0));
      // the oar: from the rower's hands, across the gunwale, raked aft into the water
      const hand = [x + GRIP[0], y + GRIP[1], z + s * GRIP[2]];
      const blade = [x - 1.0, 0.44, s * (halfBeam(u) + 2.1)]; // skimming the water, not planted in it
      const oarId = 0.905 + 0.0001 * row; // (the row rides in the id: the shader strokes each pair)
      B.beam(hand, blade, 0.035, oarWood, oarId);
      const d = v3.norm(v3.sub(blade, hand));
      B.beam(v3.sub(blade, v3.scale(d, 0.95)), blade, 0.022, oarWood, oarId, 0.11);
    }
  }

  spray(B, pal);

  return B.done();
}

/** Depth-only lid at gunwale level (keeps the sea out of the open hull). */
export function boatCapMesh() {
  const B = new Builder();
  const NU = 26;
  for (let i = 0; i < NU; i++) {
    const u0 = i / NU, u1 = (i + 1) / NU;
    const a = hullPoint(u0, SECTION.length - 1, 0.02), b = hullPoint(u1, SECTION.length - 1, 0.02);
    B.quad([a[0], a[1], -a[2]], [a[0], a[1], a[2]], [b[0], b[1], b[2]], [b[0], b[1], -b[2]], [0, 0, 0], 0);
  }
  return B.done();
}

// ---------------------------------------------------------------------------------------------
// Plover (chidori): a white body, two wings that bend at the wrist, dark wing tips. One unit is
// half the wingspan; the body lies along x, the wings along z. Wing vertices carry id 0.59 so
// the vertex shader knows what to beat.
// ---------------------------------------------------------------------------------------------
export function birdMesh(pal) {
  const B = new Builder();
  const BODY = 0.575, WING = 0.59;
  const nose = [0.42, 0, 0], tail = [-0.32, 0.02, 0];
  const ring = [[0.05, 0.12, 0], [0.05, 0, 0.13], [0.05, -0.105, 0], [0.05, 0, -0.13]];
  for (let k = 0; k < 4; k++) {
    const a = ring[k], b = ring[(k + 1) % 4];
    B.tri(nose, a, b, k === 0 || k === 3 ? pal.grey : pal.white, BODY);
    B.tri(tail, b, a, pal.white, BODY);
  }
  B.tri([0.4, 0.02, 0.02], [0.4, 0.02, -0.02], [0.58, -0.015, 0], pal.dark, BODY);
  B.tri([-0.28, 0.02, 0], [-0.54, 0.03, 0.095], [-0.54, 0.03, -0.095], pal.white, BODY);
  for (const s of [-1, 1]) {
    const P = (x, z) => [0.05 + (x - 0.05) * 1.5, 0.025, z * s];
    B.quad(P(0.16, 0.06), P(0.24, 0.52), P(0.0, 0.52), P(-0.11, 0.06), pal.white, WING);
    B.quad(P(0.24, 0.52), P(0.09, 0.86), P(-0.07, 0.86), P(0.0, 0.52), pal.white, WING);
    B.tri(P(0.09, 0.86), P(-0.2, 1.04), P(-0.07, 0.86), pal.dark, WING);
  }
  return B.done();
}

// ---------------------------------------------------------------------------------------------
// Bonito: a spindle with a dark back and a paper-white belly, a forked tail and a dorsal fin.
// One unit long, nose toward +x.
// ---------------------------------------------------------------------------------------------
/** A rod of unit length along x and unit thickness: a bonito pole, or its line, once stretched. */
export function rodMesh(col, taper = 1, nodes = 0) {
  const B = new Builder();
  const N = 6;
  const p = (x, t) => { const r = 0.5 * mix(1, taper, x); return [x, Math.cos(t) * r, Math.sin(t) * r]; };
  const cuts = [0];
  for (let j = 1; j <= nodes; j++) { const x = Math.pow(j / (nodes + 1), 0.85); cuts.push(x - 0.012, x + 0.012); }
  cuts.push(1);
  for (let j = 0; j + 1 < cuts.length; j++) {
    const c = j & 1 ? v3.scale(col, 0.55) : col;
    for (let k = 0; k < N; k++) {
      const a = (k / N) * TAU, b = ((k + 1) / N) * TAU;
      B.quad(p(cuts[j], a), p(cuts[j + 1], a), p(cuts[j + 1], b), p(cuts[j], b), c, 0.6);
    }
  }
  return B.done();
}

export function fishMesh(pal) {
  const B = new Builder();
  const ID = 0.6;
  const st = [[0.42, 0.05], [0.3, 0.095], [0.12, 0.13], [-0.08, 0.125], [-0.26, 0.08], [-0.4, 0.032]];
  const NA = 10;
  const pt = (i, k) => { const a = (k / NA) * TAU; return [st[i][0], Math.cos(a) * st[i][1] * 1.3, Math.sin(a) * st[i][1]]; };
  // dark back, a blue flank, and the paper-white belly with the bonito's long dark stripes
  const colour = (k) => { const c = Math.cos((k + 0.5) / NA * TAU); return c > 0.45 ? pal.back : c > -0.1 ? pal.side : pal.belly; };
  const radius = (x) => { let i = 0; while (i < st.length - 2 && x < st[i + 1][0]) i++; const u = (x - st[i][0]) / (st[i + 1][0] - st[i][0]); return mix(st[i][1], st[i + 1][1], clamp(u, 0, 1)); };
  const skin = (x, a, out = 1.07) => [x, Math.cos(a) * radius(x) * 1.3 * out, Math.sin(a) * radius(x) * out];
  /** A cut laid on the skin: from (x0,a0) to (x1,a1), thickest in its middle. */
  const cut = (x0, a0, x1, a1, wide, col, n = 5, out = 1.075) => {
    for (let j = 0; j < n; j++) {
      const t0 = j / n, t1 = (j + 1) / n;
      const x = [mix(x0, x1, t0), mix(x0, x1, t1)], a = [mix(a0, a1, t0), mix(a0, a1, t1)];
      const w = [wide * (0.25 + Math.sin(Math.PI * t0)), wide * (0.25 + Math.sin(Math.PI * t1))];
      B.quad(skin(x[0], a[0] - w[0], out), skin(x[1], a[1] - w[1], out), skin(x[1], a[1] + w[1], out), skin(x[0], a[0] + w[0], out), col, ID);
    }
  };
  const nose = [0.52, -0.01, 0];
  for (let k = 0; k < NA; k++) {
    B.tri(nose, pt(0, k), pt(0, k + 1), colour(k), ID);
    for (let i = 0; i < st.length - 1; i++) B.quad(pt(i, k), pt(i + 1, k), pt(i + 1, k + 1), pt(i, k + 1), colour(k), ID);
  }
  B.tri([-0.38, 0, 0], [-0.62, 0.2, 0], [-0.5, 0, 0], pal.back, ID);   // the forked tail
  B.tri([-0.38, 0, 0], [-0.5, 0, 0], [-0.62, -0.2, 0], pal.back, ID);
  B.tri([0.16, 0.16, 0], [-0.02, 0.27, 0], [-0.12, 0.15, 0], pal.back, ID); // dorsal fin
  for (const s of [-1, 1]) {
    B.tri([0.2, -0.04, s * 0.13], [0.0, -0.13, s * 0.23], [0.05, -0.015, s * 0.14], pal.back, ID); // pectoral fins
    cut(0.2, s * 2.05, -0.31, s * 2.2, 0.075, pal.back);                    // the stripes of the flank
    cut(0.17, s * 2.42, -0.26, s * 2.55, 0.065, pal.back);
    cut(0.06, s * 2.77, -0.2, s * 2.85, 0.055, pal.back);
    cut(0.27, s * 0.55, 0.22, s * 2.75, 0.05, pal.back, 7);                 // the gill plate
    cut(0.46, s * 2.05, 0.31, s * 1.95, 0.09, pal.back, 3);                 // the jaw
    // the eye: a round of bare paper with a black pupil in it
    const eye = (x, y, r, z, col) => { for (let i = 0; i < 9; i++) B.tri([x, y, s * z], [x + Math.cos((i / 9) * TAU) * r, y + Math.sin((i / 9) * TAU) * r, s * z], [x + Math.cos(((i + 1) / 9) * TAU) * r, y + Math.sin(((i + 1) / 9) * TAU) * r, s * z], col, ID); };
    eye(0.355, 0.035, 0.044, 0.087, pal.belly);
    eye(0.362, 0.036, 0.022, 0.0885, pal.back);
  }
  for (let k = 0; k < 4; k++) { // finlets, saw-toothed down to the tail
    const x = -0.18 - 0.056 * k;
    for (const s of [1, -1]) B.tri([x, s * radius(x) * 1.28, 0], [x - 0.055, s * (radius(x - 0.03) * 1.3 + 0.05), 0], [x - 0.045, s * radius(x - 0.045) * 1.28, 0], pal.back, ID);
  }
  B.tri([-0.06, -0.16, 0], [-0.16, -0.25, 0], [-0.18, -0.13, 0], pal.side, ID); // anal fin
  return B.done();
}

// ---------------------------------------------------------------------------------------------
// Torii: a vermilion gate standing in the open sea. The boat passes through along x; the pillars
// stand 13 m apart on z; y = 0 is the mean sea level and the feet go far below it.
// ---------------------------------------------------------------------------------------------
export const TORII = { half: 6.5, top: 17 };
export function toriiMesh(pal) {
  const B = new Builder();
  const ID = 0.98;
  const red = pal.red, foot = v3.scale(pal.red, 0.7);
  for (const s of [-1, 1]) {
    B.beam([0, -18, s * 6.95], [0, 1.4, s * 6.74], 0.66, foot, ID);  // weathered below the tide line
    B.beam([0, 1.4, s * 6.74], [0, 15.3, s * 6.38], 0.56, red, ID);
    // a snug dark shoe at the tide line, two thin hoops binding it
    B.box([0, 1.4, s * 6.74], [1.34, 0.36, 1.34], v3.lerp(pal.dark, foot, 0.34), ID);
    for (const h of [-0.2, 0.2]) B.box([0, 1.4 + h, s * 6.74], [1.4, 0.09, 1.4], pal.dark, ID);
    B.box([0, 15.0, s * 6.39], [1.5, 0.4, 1.5], pal.dark, ID);        // daiwa under the lintel
  }
  B.box([0, 11.3, 0], [0.72, 0.85, 17.0], red, ID);    // nuki, the tie beam, running through the pillars
  B.box([0, 13.3, 0], [0.5, 3.2, 1.0], red, ID);       // gakuzuka, the strut at the centre
  B.box([0, 15.55, 0], [0.98, 0.72, 16.6], red, ID);   // shimaki
  // kasagi: the black lintel, its ends swept upward
  const N = 8, L = 10.2;
  const lift = (z) => 1.05 * Math.pow(Math.abs(z) / L, 2.4);
  for (let i = 0; i < N; i++) {
    const z0 = -L + (i / N) * 2 * L, z1 = -L + ((i + 1) / N) * 2 * L;
    const y0 = 15.92 + lift(z0), y1 = 15.92 + lift(z1), h = 0.82, w = 0.72;
    // (the ends are sawn on a slant, the upper edge reaching further out than the lower)
    const e0 = i === 0 ? -0.55 : 0, e1 = i === N - 1 ? 0.55 : 0;
    const c = [[-w, y0, z0], [w, y0, z0], [w, y0 + h, z0 + e0], [-w, y0 + h, z0 + e0], [-w, y1, z1], [w, y1, z1], [w, y1 + h, z1 + e1], [-w, y1 + h, z1 + e1]];
    B.quad(c[0], c[1], c[5], c[4], pal.dark, ID);
    B.quad(c[3], c[7], c[6], c[2], pal.dark, ID);
    B.quad(c[0], c[4], c[7], c[3], pal.dark, ID);
    B.quad(c[1], c[2], c[6], c[5], pal.dark, ID);
    if (i === 0) B.quad(c[0], c[3], c[2], c[1], pal.dark, ID);
    if (i === N - 1) B.quad(c[4], c[5], c[6], c[7], pal.dark, ID);
    // the weathered capping that lies along its back: a pale ridge, so the black lintel still
    // reads against the black head of a squall
    const cap = v3.scale(pal.stone, 0.86), w2 = w * 1.16, hc = 0.2;
    const d = [[-w2, y0 + h, z0 + e0], [w2, y0 + h, z0 + e0], [w2, y0 + h + hc, z0 + e0 * 1.3], [-w2, y0 + h + hc, z0 + e0 * 1.3], [-w2, y1 + h, z1 + e1], [w2, y1 + h, z1 + e1], [w2, y1 + h + hc, z1 + e1 * 1.3], [-w2, y1 + h + hc, z1 + e1 * 1.3]];
    B.quad(d[0], d[1], d[5], d[4], cap, ID - 0.012);
    B.quad(d[3], d[7], d[6], d[2], cap, ID - 0.012);
    B.quad(d[0], d[4], d[7], d[3], cap, ID - 0.012);
    B.quad(d[1], d[2], d[6], d[5], cap, ID - 0.012);
    if (i === 0) B.quad(d[0], d[3], d[2], d[1], cap, ID - 0.012);
    if (i === N - 1) B.quad(d[4], d[5], d[6], d[7], cap, ID - 0.012);
  }
  return B.done();
}

// ---------------------------------------------------------------------------------------------
// Surf standing on the water (round the foot of a torii pillar, and where a fish has gone in).
// Both lie in the x-z plane and are let down onto the sea by vsAfloat.
// ---------------------------------------------------------------------------------------------
/**
 * A crown of curling surf standing on the water about something (a pillar, or the hole a fish
 * has left): a low scalloped lip, slender hooked fingers thrown up out of it, each curling over,
 * and flecks off their tips. r is the lip's radius; high and fine set how tall and how thin.
 */
function crown(B, pal, { r, fingers, low, tall, width, lipHigh, reach }) {
  const M = 72;
  const lip = (a) => (0.2 + lipHigh * Math.pow(Math.abs(Math.sin(a * 6.5 + 0.8 * Math.sin(a * 2.0))), 1.6) * (0.65 + 0.35 * Math.sin(a * 2.0 + 2.0))) * 0.85 - 0.13;
  for (let i = 0; i < M; i++) {
    const a0 = (i / M) * TAU, a1 = ((i + 1) / M) * TAU;
    if (Math.sin(a0 * 2.0 + 0.4) + 0.4 * Math.sin(a0 * 7.0) < -0.75) continue;
    const foot = (a) => [Math.cos(a) * (r - 0.05), 0.012, Math.sin(a) * (r - 0.05)];
    const top = (a) => { const q = r + 0.55 * lip(a); return [Math.cos(a) * q, lip(a), Math.sin(a) * q]; };
    B.quad(foot(a0), foot(a1), top(a1), top(a0), i % 5 < 3 ? pal.foam : pal.grey || pal.foam, i % 5 < 3 ? 0.56 : 0.564);
  }
  for (let k = 0; k < fingers; k++) {
    const a = (k / fingers) * TAU + (1.3 / fingers) * Math.sin(k * 3.7);
    const h = low + (tall - low) * Math.pow((k * 0.618 + 0.2) % 1, 2.0), lean = (k & 1 ? 0.34 : -0.26) * (0.6 + h);
    // (each rises plump from the boil, swells, and hooks over to a point: drawn thin and even
    // they read close to as white straws)
    const spine = (t) => {
      const q = r + 0.1 * t + reach * (t * t - 0.18 * t ** 5), b = a + lean * t * t;
      return [Math.cos(b) * q, 0.05 + h * (Math.sin(t * Math.PI * 0.84) - 0.3 * t ** 4), Math.sin(b) * q, b, q];
    };
    const edge = (t, s) => { const [, y, , b, q] = spine(t); const w = width * Math.pow(1 - t, 0.55) * (0.72 + 0.55 * Math.sin(Math.PI * t)) + 0.006; return [Math.cos(b + (s * w) / q) * q, y + (s > 0.5 ? -0.35 * w : 0), Math.sin(b + (s * w) / q) * q]; };
    for (let i = 0; i < 8; i++) {
      const t0 = i / 8, t1 = (i + 1) / 8;
      B.quad(edge(t0, -1), edge(t0, 0.2), edge(t1, 0.2), edge(t1, -1), pal.foam, 0.56);
      B.quad(edge(t0, 0.2), edge(t0, 1), edge(t1, 1), edge(t1, 0.2), pal.grey || pal.foam, 0.564);
    }
    const [x, y, z] = spine(1);
    for (let j = 0; j < 1 + (k % 3 === 0 ? 1 : 0); j++) {
      const g = 1.14 + 0.2 * j + 0.06 * (k % 4);
      const c = [x * g, Math.max(y - 0.04 + 0.13 * ((k + j) % 3) - 0.12 * j, 0.06), z * g], s = 0.018 + 0.012 * ((k + j) % 3);
      B.tri([c[0], c[1] - s, c[2]], [c[0] + s, c[1], c[2]], [c[0], c[1] + s, c[2]], pal.foam, 0.56);
      B.tri([c[0], c[1] - s, c[2]], [c[0], c[1] + s, c[2]], [c[0] - s, c[1], c[2]], pal.foam, 0.56);
    }
  }
}

/** Thin broken threads of foam lying flat, running out from a crown. (They carry the water's own
 * id: seen nearly edge-on, a key line round them would print them as black scratches.) */
function threads(B, pal, list) {
  const N = 72;
  const wob = (a, r) => r + 0.07 * Math.sin(a * 5.0 + r * 4.0) + 0.05 * Math.sin(a * 9.0 + 1.0);
  for (const [r, w, y, turn, col] of list) {
    const run = (a) => Math.max(Math.sin(a * 3.0 + turn) + 0.55 * Math.sin(a * 5.0 + turn * 2.0) - 0.1, 0);
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * TAU, a1 = ((i + 1) / N) * TAU;
      if (run(a0) <= 0.01 && run(a1) <= 0.01) continue;
      const p = (a, s) => { const q = wob(a, r) + s * w * Math.min(run(a) * 1.3, 1); return [Math.cos(a) * q, y, Math.sin(a) * q]; };
      B.quad(p(a0, -0.5), p(a1, -0.5), p(a1, 0.5), p(a0, 0.5), col || pal.foam, 0.34);
    }
  }
}

/**
 * The surf about a gate's pillar (metres, the pillar at the origin): a crown of small hooked
 * claws hugging the timber, and broken threads spreading from it with open water between. (As
 * a few great flat tongues it turned into shards of paper when a boat passed close.)
 */
export function collarMesh(pal) {
  const B = new Builder();
  threads(B, pal, [[1.2, 0.2, 0.014, 4.4, pal.grey], [1.56, 0.1, 0.012, 0.4], [1.86, 0.06, 0.009, 2.3]]);
  // the boil: round heads of water heaped about the timber, which is square, so they stand
  // clear of its corners
  for (let k = 0; k < 19; k++) {
    const a = (k / 19) * TAU + 0.11 * Math.sin(k * 5.3);
    const size = 0.12 + 0.12 * ((k * 0.618) % 1) ** 1.5;
    lump(B, pal, a, 0.9 + 0.1 * ((k * 0.371) % 1) + (k & 1 ? 0.07 : 0), size);
  }
  // and out of it the hands, heaped where the sea strikes and lower between
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * TAU + 0.2 * Math.sin(k * 3.7);
    const big = (k * 0.618 + 0.35) % 1;
    hand(B, pal, { a, r: 0.9, h: 0.2 + 0.4 * big, reach: 0.24 + 0.16 * big, width: 0.13 + 0.08 * big, lean: (k & 1 ? 0.2 : -0.16), k });
  }
  // loose drops flung clear
  for (let k = 0; k < 16; k++) {
    const a = k * 2.39996, r = 1.35 + 0.9 * ((k * 0.618) % 1), s = 0.028 + 0.035 * ((k * 0.371) % 1);
    const c = [Math.cos(a) * r, 0.02, Math.sin(a) * r];
    for (let i = 0; i < 6; i++) B.tri(c, [c[0] + Math.cos((i / 6) * TAU) * s, 0.02, c[2] + Math.sin((i / 6) * TAU) * s], [c[0] + Math.cos(((i + 1) / 6) * TAU) * s, 0.02, c[2] + Math.sin(((i + 1) / 6) * TAU) * s], pal.foam, 0.34);
  }
  return B.done();
}

/** A round head of broken water, leaning out from the middle, with a shadow low on one side. */
function lump(B, pal, a, q, size) {
  const at = (tan, y, out) => {
    const r = q + out + y * 0.55;
    return [Math.cos(a) * r - Math.sin(a) * tan, y + 0.01, Math.sin(a) * r + Math.cos(a) * tan];
  };
  const N = 10;
  const rim = (i, k, off, out) => {
    const th = (i / N) * Math.PI, w = 1 + 0.09 * Math.sin(th * 5.0 + a * 7.0);
    return at(off + Math.cos(th) * size * k * w, Math.sin(th) * size * 0.95 * k * w, out);
  };
  for (let i = 0; i < N; i++) {
    B.tri(at(0, 0, 0), rim(i, 1, 0, 0), rim(i + 1, 1, 0, 0), pal.foam, 0.56);
    B.tri(at(size * 0.24, 0, 0.012), rim(i, 0.66, size * 0.24, 0.012), rim(i + 1, 0.66, size * 0.24, 0.012), pal.grey || pal.foam, 0.564);
    B.tri(at(size * 0.1, 0, 0.022), rim(i, 0.46, size * 0.1, 0.022), rim(i + 1, 0.46, size * 0.1, 0.022), pal.foam, 0.56);
  }
}

/** A wave's hand: it rises plump from the boil, bends over, and parts into hooked talons. */
function hand(B, pal, { a, r, h, reach, width, lean, k }) {
  const grey = pal.grey || pal.foam;
  const polar = (q, b, y) => [Math.cos(b) * q, y, Math.sin(b) * q];
  const end = (t) => ({ q: r + 0.1 * t + reach * t * t * 0.7, b: a + lean * t * t, y: 0.03 + h * Math.sin(t * Math.PI * 0.56), w: width * (0.92 - 0.34 * t + 0.34 * Math.sin(Math.PI * t)) });
  const palm = (t, s) => { const e = end(t); return polar(e.q - (Math.abs(s) > 0.9 ? 0.05 : 0), e.b + (s * e.w) / e.q, e.y - (Math.abs(s) > 0.9 ? 0.3 * e.w : 0)); };
  const S = 7, across = [-1, -0.62, 0.3, 1];
  for (let i = 0; i < S; i++) {
    const t0 = i / S, t1 = (i + 1) / S;
    for (let j = 0; j < 3; j++) B.quad(palm(t0, across[j]), palm(t0, across[j + 1]), palm(t1, across[j + 1]), palm(t1, across[j]), j === 2 ? grey : pal.foam, j === 2 ? 0.564 : 0.56);
  }
  const e = end(1);
  const out = [Math.cos(e.b), Math.sin(e.b)], side = [-Math.sin(e.b), Math.cos(e.b)];
  for (let j = 0; j < 3; j++) {
    const A = palm(1, -1 + (2 / 3) * j), C = palm(1, -1 + (2 / 3) * (j + 1));
    const m = [(A[0] + C[0]) / 2, (A[1] + C[1]) / 2, (A[2] + C[2]) / 2];
    const half = [(C[0] - A[0]) / 2, (C[1] - A[1]) / 2, (C[2] - A[2]) / 2];
    const long = reach * (j === 1 ? 0.95 : 0.64) * (1 + 0.22 * Math.sin(k * 2.1 + j * 1.9));
    const fan = (j - 1) * 0.55 + 0.25 * Math.sin(k * 1.3);
    // (out, over, and back under on itself: the hook is what makes it a claw)
    const bone = (u) => {
      const go = long * Math.sin(u * Math.PI * 0.68) * 1.05, slip = long * fan * u * u;
      const y = m[1] + long * (0.42 * Math.sin(u * Math.PI * 0.62) - 0.95 * u * u);
      return [m[0] + out[0] * go + side[0] * slip, Math.max(y, 0.02), m[2] + out[1] * go + side[1] * slip];
    };
    const flank = (u, s) => {
      const c = bone(u), w = Math.pow(1 - u, 0.8) * (1 + 0.2 * Math.sin(Math.PI * u));
      return [c[0] + half[0] * w * s, c[1] + half[1] * w * s, c[2] + half[2] * w * s];
    };
    for (let i = 0; i < 6; i++) {
      const u0 = i / 6, u1 = (i + 1) / 6;
      B.quad(flank(u0, -1), flank(u0, 0.25), flank(u1, 0.25), flank(u1, -1), pal.foam, 0.56);
      B.quad(flank(u0, 0.25), flank(u0, 1), flank(u1, 1), flank(u1, 0.25), j === 2 ? grey : pal.foam, j === 2 ? 0.564 : 0.56);
    }
    // a drop thrown off the point
    if ((k + j) % 2 === 0) {
      const tip = bone(1), g = 0.05 + 0.03 * ((k + j) % 3), s = 0.018 + 0.01 * ((k * 2 + j) % 3);
      const c = [tip[0] + out[0] * g, Math.max(tip[1] + 0.03 * ((k + j) % 3) - 0.02, 0.05), tip[2] + out[1] * g];
      for (let i = 0; i < 6; i++) {
        const p = (n) => [c[0] + side[0] * Math.cos((n / 6) * TAU) * s, c[1] + Math.sin((n / 6) * TAU) * s, c[2] + side[1] * Math.cos((n / 6) * TAU) * s];
        B.tri(c, p(i), p(i + 1), pal.foam, 0.56);
      }
    }
  }
}

/**
 * Where a fish has gone in: a little crown of curling surf about a hole of dark water (unit
 * radius about 1), and a broken thread running out from it. (A flat annulus, seen from the low
 * eye of the helm, closed up into two white slabs.)
 */
export function ringMesh(pal) {
  const B = new Builder();
  threads(B, pal, [[0.58, 0.13, 0.012, 0.7, pal.grey], [1.12, 0.075, 0.008, 2.9]]);
  crown(B, pal, { r: 0.36, fingers: 14, low: 0.17, tall: 0.62, width: 0.09, lipHigh: 0.2, reach: 0.34 });
  return B.done();
}
