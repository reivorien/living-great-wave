// Hokusai's claws, cut at boot. A small set of foam motifs is carved on 2D canvases with the
// grammar of the print: a finger of foam leaves a rounded root, swells, then curls hard over into
// a hooked point; smaller hooks bud from its outer side; a flat ice-blue shadow lies in the crook;
// a blue key line, heavier toward the tip, rides its back; and loose drops fly on ahead.
//
// Each motif is a layer of a texture array. Channels: red = the foam's silhouette, green = the
// ice-blue shadow, blue = the key line drawn inside the foam. (The outline against sky and water
// is cut by the printing pass, which sees where the foam region ends.)
//
// Motif frame: u runs 0..1 across, v runs 0..1 outward from the root; the root sits at v = ROOT_V
// and the hooks of the asymmetrical motifs curl toward +u.

import { rng } from './math.js';

export const CLAW_SIZE = 512;
export const CLAW_LAYERS = 8;
export const ROOT_V = 0.16;
/** Layers by use (mirrored by the constants in shaders/scene.js). */
export const MOTIF = { hand: 0, hand2: 1, bouquet: 2, bouquet2: 3, edge: 4, edge2: 5, monster: 6, drops: 7 };

const FOAM = '#ff0000', SHADE = '#ffff00', LINE = '#ff00ff';
const LW = 0.0098; // key line, in motif units

/** A finger's spine: starts at (x, y) heading th (radians from +v toward +u), turning by `turn`. */
function spine(x, y, th0, len, turn, k = 3.0, n = 44) {
  const at = (s) => th0 + turn * (0.17 * s + 0.83 * Math.pow(s, k));
  const pts = [];
  let px = x, py = y;
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    pts.push({ x: px, y: py, th: at(s), s });
    const m = at((i + 0.5) / n);
    px += (Math.sin(m) * len) / n;
    py += (Math.cos(m) * len) / n;
  }
  return pts;
}

class Carver {
  constructor(size) {
    this.c = document.createElement('canvas');
    this.c.width = this.c.height = size;
    this.g = this.c.getContext('2d', { willReadFrequently: true });
    this.S = size;
    this.g.fillStyle = '#000';
    this.g.fillRect(0, 0, size, size);
  }
  X(u) { return u * this.S; }
  Y(v) { return (1 - v) * this.S; }

  poly(points, color) {
    const g = this.g;
    g.beginPath();
    points.forEach(([u, v], i) => (i ? g.lineTo(this.X(u), this.Y(v)) : g.moveTo(this.X(u), this.Y(v))));
    g.closePath();
    g.fillStyle = color;
    g.fill();
  }
  disc(u, v, r, color) {
    const g = this.g;
    g.beginPath();
    g.arc(this.X(u), this.Y(v), r * this.S, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
  }

  /**
   * A band along a spine between s0 and s1. `convex` and `concave` give the half widths on the
   * outer and inner side of the curl, `shift` moves the band toward the inner side.
   */
  band(pts, dir, convex, concave, color, s0 = 0, s1 = 1, shift = () => 0) {
    const a = [], b = [];
    for (const p of pts) {
      if (p.s < s0 - 1e-6 || p.s > s1 + 1e-6) continue;
      const nx = Math.cos(p.th) * dir, ny = -Math.sin(p.th) * dir; // toward the inside of the curl
      const o = shift(p.s);
      const cx = p.x + nx * o, cy = p.y + ny * o;
      const wo = convex(p.s), wi = concave(p.s);
      a.push([cx - nx * wo, cy - ny * wo]);
      b.push([cx + nx * wi, cy + ny * wi]);
    }
    if (a.length < 2) return;
    this.poly(a.concat(b.reverse()), color);
  }

  /** One finger of foam with its key line and its shadow. */
  finger(o) {
    const { x, y, th, len, turn, w, k = 3.0, knob = 0, shade = 1, line = 1 } = o;
    const pts = spine(x, y, th, len, turn, k);
    const dir = Math.sign(turn) || 1;
    // plump at the root, then drawn out to a talon point that swells a little just before it closes
    const wid = (s) => w * (Math.pow(Math.max(1 - s, 0), 0.82) * 0.96 + 0.045 + knob * Math.exp(-(((s - 0.87) / 0.07) ** 2)));
    // the key line is a brush stroke on the back of the hook: nothing at the root, heavy at the bend
    const lw = (s) => LW * line * Math.min(1.12, 0.45 + w * 9.5) * smooth(0.12, 0.42, s) * (0.5 + 1.25 * Math.sin(Math.PI * clamp01(0.08 + 0.9 * s)));
    const end = pts[pts.length - 1];
    this.band(pts, dir, (s) => wid(s) + lw(s) * 1.45, (s) => wid(s) + lw(s) * 0.34, LINE, 0.12, 1);
    this.disc(end.x, end.y, wid(1) + lw(1) * 0.8, LINE);
    this.band(pts, dir, wid, wid, FOAM);
    this.disc(end.x, end.y, wid(1), FOAM);
    if (shade > 0) {
      // the flat ice-blue in the crook, rounded at both ends
      const env = (s) => Math.sqrt(Math.max(Math.sin(Math.PI * clamp01((s - 0.14) / 0.64)), 0));
      this.band(pts, dir, (s) => wid(s) * 0.44 * env(s) * shade, (s) => wid(s) * 0.5 * env(s) * shade, SHADE, 0.14, 0.78, (s) => wid(s) * 0.46);
    }
    return pts;
  }

  /**
   * A claw: a stem with a great hook, smaller hooks budding from the back of its curl, and now
   * and then a dewclaw in the crook that turns the other way.
   */
  hand(o, buds, R) {
    const dir = Math.sign(o.turn) || 1;
    const k = o.k || 3.0;
    const pts = spine(o.x, o.y, o.th, o.len, o.turn, k);
    const widthAt = (at) => o.w * (Math.pow(Math.max(1 - at, 0), 0.82) * 0.96 + 0.045);
    // buds first, so the parent's key line separates them from it
    for (const b of buds) {
      const p = pts[Math.round(b.at * (pts.length - 1))];
      const side = b.inner ? -1 : 1;
      const nx = Math.cos(p.th) * dir * side, ny = -Math.sin(p.th) * dir * side;
      const pw = widthAt(b.at);
      this.finger({
        x: p.x - nx * pw * 0.55, y: p.y - ny * pw * 0.55, th: p.th - dir * side * (b.splay ?? 0.85),
        len: o.len * b.len * 1.12, turn: dir * side * (2.35 + 0.8 * R()), w: pw * (b.w ?? 0.62), k: 2.4, knob: R() < 0.3 ? 0.1 : 0,
        shade: b.len > 0.3 ? 1 : 0,
      });
    }
    return this.finger(o);
  }

  /** The rounded mass the fingers grow out of, with a few scales of shadow and curl lines in it. */
  mound(lumps, scales, curls) {
    for (const [x, y, r] of lumps) this.disc(x, y, r, FOAM);
    for (const [x, y, r] of scales) {
      // a hanging crescent: a disc of shadow, mostly painted out again from above
      this.disc(x, y, r, SHADE);
      this.disc(x + r * 0.16, y + r * 0.42, r * 0.93, FOAM);
    }
    for (const [x, y, r, a0, a1] of curls) this.arc(x, y, r, a0, a1, LINE, LW * 0.95);
  }

  /** A brush arc, thick in the middle, fine at both ends. Angles run from +v toward +u. */
  arc(x, y, r, a0, a1, color, w) {
    const outer = [], inner = [];
    const n = 24;
    for (let i = 0; i <= n; i++) {
      const s = i / n;
      const a = a0 + (a1 - a0) * s;
      const hw = w * 0.5 * Math.pow(Math.sin(Math.PI * (0.06 + 0.88 * s)), 0.8);
      outer.push([x + Math.sin(a) * (r + hw), y + Math.cos(a) * (r + hw)]);
      inner.push([x + Math.sin(a) * (r - hw), y + Math.cos(a) * (r - hw)]);
    }
    this.poly(outer.concat(inner.reverse()), color);
  }

  /** A loose drop flung off a tip. */
  drop(u, v, r, R) {
    const n = 14, ring = [], core = [];
    const a = R() * 7, e = 1 + 0.5 * R();
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      const wob = 1 + 0.16 * Math.sin(3 * t + a) + 0.1 * Math.sin(5 * t - a * 2);
      const cx = Math.cos(t) * wob * e, cy = Math.sin(t) * wob / e;
      const rx = cx * Math.cos(a) - cy * Math.sin(a), ry = cx * Math.sin(a) + cy * Math.cos(a);
      ring.push([u + rx * (r + LW * 0.6), v + ry * (r + LW * 0.6)]);
      core.push([u + rx * r, v + ry * r]);
    }
    this.poly(ring, LINE);
    this.poly(core, FOAM);
    if (r > 0.026) this.disc(u + r * 0.2, v - r * 0.22, r * 0.4, SHADE);
  }
}

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Drops scattered past the tips of the given spines, thinning outward. */
function fling(C, R, tips, n, spread = 0.11) {
  for (let i = 0; i < n; i++) {
    const t = tips[Math.floor(R() * tips.length)];
    const p = t[t.length - 1];
    const dx = Math.sin(p.th), dy = Math.cos(p.th);
    const go = 0.04 + R() * spread;
    const u = p.x + dx * go + (R() - 0.5) * 0.09, v = p.y + dy * go + (R() - 0.5) * 0.09;
    if (u > 0.05 && u < 0.95 && v > 0.1 && v < 0.95) C.drop(u, v, 0.005 + 0.014 * R() * R(), R);
  }
}

const jit = (R, a) => (R() - 0.5) * a;

/** An irregular blot of the ice-blue block: overlapping discs strung along a slant. */
function blot(C, R, x, y, r, slant = 0) {
  for (let i = -2; i <= 2; i++) {
    const t = i / 2;
    C.disc(x + t * r * 1.7 + jit(R, r * 0.4), y + t * r * 1.7 * slant - r * 0.5 * t * t + jit(R, r * 0.35), r * (1 - 0.55 * Math.abs(t)), SHADE);
  }
}

/**
 * The root a bunch of claws grows from: a broken run of lumps along the foot, long scallops of
 * blue lying under them, and a few quick curl lines, so the mass reads as heaped foam.
 */
function root(C, R, x0, x1, y, h) {
  const n = Math.max(6, Math.round((x1 - x0) / 0.07));
  const lumps = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const hump = 1 - (2 * t - 1) ** 2;
    lumps.push([x0 + (x1 - x0) * t + jit(R, 0.025), y - 0.045 + h * 0.42 * hump + jit(R, 0.03), 0.034 + 0.042 * hump + jit(R, 0.018)]);
  }
  for (const [lx, ly, lr] of lumps) {
    C.disc(lx, ly, lr, FOAM);
    C.disc(lx + jit(R, 0.05), ly - 0.045 + jit(R, 0.02), lr * 0.72, FOAM);
  }
  C.poly([[x0, y - 0.05], [x0 + 0.1, y + h * 0.35], [x1 - 0.12, y + h * 0.3], [x1, y - 0.055], [x1 - 0.2, y - 0.085], [x0 + 0.2, y - 0.08]], FOAM);
  const m = Math.max(2, Math.round((x1 - x0) / 0.22));
  for (let i = 0; i < m; i++) {
    const t = (i + 0.2 + 0.6 * R()) / m;
    const bx = x0 + 0.07 + (x1 - x0 - 0.14) * t, by = y - 0.03 + jit(R, 0.035);
    blot(C, R, bx, by, 0.019 + 0.013 * R(), jit(R, 0.9));
    // a long lazy curl of the key block over the blot, its end turned in
    const r = 0.04 + 0.02 * R();
    C.arc(bx + jit(R, 0.02), by - 0.008, r, -1.15 + jit(R, 0.4), 0.9 + jit(R, 0.5), LINE, LW * 0.95);
    C.arc(bx + r * 0.55 + jit(R, 0.015), by + r * 0.3, r * 0.42, 0.5, 3.4, LINE, LW * 0.8);
  }
}

/** The cascading hand of the breaking lip: big hooks all curling one way, crowding each other. */
function carveHand(C, R, variant) {
  const R0 = ROOT_V;
  const specs = variant
    ? [
      { x: 0.17, y: R0 - 0.02, th: -0.62, len: 0.36, turn: 3.4, w: 0.05 },
      { x: 0.31, y: R0 + 0.02, th: -0.34, len: 0.58, turn: 3.55, w: 0.068 },
      { x: 0.46, y: R0 + 0.05, th: 0.02, len: 0.72, turn: 3.6, w: 0.078 },
      { x: 0.60, y: R0 + 0.0, th: 0.55, len: 0.45, turn: 3.45, w: 0.058 },
      { x: 0.72, y: R0 - 0.05, th: 1.02, len: 0.25, turn: 3.0, w: 0.038 },
    ]
    : [
      { x: 0.16, y: R0 - 0.03, th: -0.48, len: 0.45, turn: 3.3, w: 0.056 },
      { x: 0.30, y: R0 + 0.03, th: -0.16, len: 0.63, turn: 3.55, w: 0.074 },
      { x: 0.47, y: R0 + 0.03, th: 0.22, len: 0.60, turn: 3.5, w: 0.07 },
      { x: 0.60, y: R0 - 0.01, th: 0.66, len: 0.42, turn: 3.35, w: 0.054 },
      { x: 0.73, y: R0 - 0.06, th: 1.12, len: 0.24, turn: 2.9, w: 0.036 },
    ];
  const tips = [];
  specs.forEach((s, i) => {
    const buds = [];
    if (s.len > 0.3) buds.push({ at: 0.3 + jit(R, 0.08), len: 0.4 + jit(R, 0.1), splay: 0.95 });
    if (s.len > 0.4) buds.push({ at: 0.54 + jit(R, 0.08), len: 0.3 + jit(R, 0.06), splay: 0.9 });
    if (s.len > 0.55) buds.push({ at: 0.72, len: 0.19, splay: 0.95 });
    if (i % 2 === 1) buds.push({ at: 0.36, len: 0.24, splay: 1.05, inner: true });
    tips.push(C.hand({ ...s, knob: i % 2 ? 0.13 : 0 }, buds, R));
  });
  root(C, R, 0.1, 0.82, R0 - 0.01, 0.13);
  fling(C, R, tips, 12);
}

/** A crest bouquet: hooks curling out to both sides, as they stand along the skyline. */
function carveBouquet(C, R, variant) {
  const R0 = ROOT_V;
  const specs = variant
    ? [
      { x: 0.22, y: R0 - 0.02, th: -0.85, len: 0.30, turn: -3.1, w: 0.043 },
      { x: 0.35, y: R0 + 0.03, th: -0.28, len: 0.48, turn: -3.4, w: 0.062 },
      { x: 0.48, y: R0 + 0.05, th: -0.12, len: 0.62, turn: 3.5, w: 0.072 },
      { x: 0.63, y: R0 + 0.01, th: 0.52, len: 0.44, turn: 3.35, w: 0.056 },
      { x: 0.76, y: R0 - 0.05, th: 1.0, len: 0.24, turn: 3.0, w: 0.036 },
    ]
    : [
      { x: 0.21, y: R0 - 0.03, th: -0.98, len: 0.27, turn: -3.0, w: 0.04 },
      { x: 0.34, y: R0 + 0.02, th: -0.46, len: 0.44, turn: -3.35, w: 0.057 },
      { x: 0.46, y: R0 + 0.05, th: 0.1, len: 0.50, turn: -3.2, w: 0.061 },
      { x: 0.56, y: R0 + 0.04, th: 0.1, len: 0.56, turn: 3.45, w: 0.067 },
      { x: 0.70, y: R0 - 0.01, th: 0.72, len: 0.36, turn: 3.25, w: 0.048 },
    ];
  const tips = [];
  specs.forEach((s, i) => {
    const buds = [];
    if (s.len > 0.28) buds.push({ at: 0.34 + jit(R, 0.1), len: 0.4 + jit(R, 0.08), splay: 0.95 });
    if (s.len > 0.46) buds.push({ at: 0.62 + jit(R, 0.08), len: 0.27, splay: 1.0 });
    if (i === 3) buds.push({ at: 0.36, len: 0.25, splay: 1.0, inner: true });
    tips.push(C.hand({ ...s, knob: i % 2 ? 0 : 0.12 }, buds, R));
  });
  root(C, R, 0.12, 0.84, R0 - 0.02, 0.12);
  fling(C, R, tips, 9, 0.09);
}

/** A run of short hooks along a foam line: the lower edge of the cream on a dark face. */
function carveEdge(C, R, variant) {
  const R0 = ROOT_V;
  const tips = [];
  const n = variant ? 7 : 8;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const big = (i + (variant ? 1 : 0)) % 3 === 0;
    const mid = (i + (variant ? 1 : 0)) % 3 === 2;
    const len = (big ? 0.46 : mid ? 0.31 : 0.19) * (1 + jit(R, 0.3)) * (1 - 0.35 * Math.abs(t - 0.5));
    const s = { x: 0.1 + 0.75 * t + jit(R, 0.03), y: R0 + 0.005 + jit(R, 0.03), th: -0.3 + jit(R, 0.6), len, turn: 3.0 + R() * 0.7, w: (big ? 0.047 : mid ? 0.037 : 0.028) * (1 + jit(R, 0.2)), knob: R() < 0.45 ? 0.16 : 0 };
    const buds = big ? [{ at: 0.34 + jit(R, 0.1), len: 0.4, splay: 0.95 }, { at: 0.62, len: 0.26 }] : mid ? [{ at: 0.4, len: 0.42, splay: 0.9 }] : [];
    tips.push(C.hand(s, buds, R));
  }
  root(C, R, 0.06, 0.94, R0 - 0.025, 0.085);
  fling(C, R, tips, 14, 0.09);
}

/** The monster: one great hook crawling with smaller ones, for the head of the curl. */
function carveMonster(C, R) {
  const R0 = ROOT_V;
  const second = C.hand({ x: 0.52, y: R0 - 0.01, th: 0.68, len: 0.42, turn: 3.45, w: 0.054, knob: 0.12 }, [{ at: 0.32, len: 0.44 }, { at: 0.58, len: 0.3 }], R);
  const back = C.hand({ x: 0.16, y: R0 - 0.03, th: -0.75, len: 0.38, turn: 3.2, w: 0.048 }, [{ at: 0.4, len: 0.4 }], R);
  const big = C.hand(
    { x: 0.27, y: R0, th: -0.4, len: 0.96, turn: 4.0, w: 0.1, k: 2.5, knob: 0.08 },
    [{ at: 0.13, len: 0.24, splay: 1.0 }, { at: 0.25, len: 0.25, splay: 0.95 }, { at: 0.37, len: 0.22, splay: 0.95 }, { at: 0.49, len: 0.19, splay: 0.9 }, { at: 0.6, len: 0.16, splay: 0.9 }, { at: 0.71, len: 0.13, splay: 1.0 }, { at: 0.3, len: 0.2, splay: 1.05, inner: true }],
    R,
  );
  const inner = C.hand({ x: 0.42, y: R0 + 0.03, th: 0.16, len: 0.34, turn: 3.2, w: 0.05 }, [{ at: 0.4, len: 0.42 }], R);
  root(C, R, 0.1, 0.72, R0 - 0.015, 0.13);
  fling(C, R, [big, second, inner, back], 18, 0.12);
}

/** Loose spray: a drift of drops of every size. */
function carveDrops(C, R) {
  for (let i = 0; i < 44; i++) {
    const a = R() * Math.PI * 2, d = Math.pow(R(), 0.7) * 0.42;
    C.drop(0.5 + Math.cos(a) * d, 0.5 + Math.sin(a) * d * 0.85, 0.006 + 0.03 * R() ** 3, R);
  }
}

/** Carve every motif: a list of canvases, one per layer. */
export function carveClaws() {
  const out = [];
  const carve = [
    (C, R) => carveHand(C, R, 0), (C, R) => carveHand(C, R, 1),
    (C, R) => carveBouquet(C, R, 0), (C, R) => carveBouquet(C, R, 1),
    (C, R) => carveEdge(C, R, 0), (C, R) => carveEdge(C, R, 1),
    carveMonster, carveDrops,
  ];
  carve.forEach((fn, i) => {
    const C = new Carver(CLAW_SIZE);
    fn(C, rng(1831 + 97 * i));
    out.push(C.c);
  });
  return out;
}

/**
 * Close the pinholes. Where fingers cross they leave slivers of sky a few texels wide, and the
 * printing pass, which rules a key line round any opening, filled each one solid and printed a
 * little black cross in the foam. Openings under `most` texels become foam; the great eyes of the
 * curls and everything open to the edge of the sheet are left as they were carved.
 */
function closePinholes(px, n, most) {
  const seen = new Uint8Array(n * n), stack = new Int32Array(n * n), found = new Int32Array(n * n);
  const open = (i) => px[i * 4] < 128 && !seen[i];
  for (let start = 0; start < n * n; start++) {
    if (!open(start)) continue;
    let top = 0, count = 0, outside = false;
    stack[top++] = start; seen[start] = 1;
    while (top) {
      const i = stack[--top];
      found[count++] = i;
      const x = i % n, y = (i / n) | 0;
      if (x === 0 || y === 0 || x === n - 1 || y === n - 1) outside = true;
      if (x > 0 && open(i - 1)) { seen[i - 1] = 1; stack[top++] = i - 1; }
      if (x < n - 1 && open(i + 1)) { seen[i + 1] = 1; stack[top++] = i + 1; }
      if (y > 0 && open(i - n)) { seen[i - n] = 1; stack[top++] = i - n; }
      if (y < n - 1 && open(i + n)) { seen[i + n] = 1; stack[top++] = i + n; }
    }
    if (outside || count >= most) continue;
    // (the antialiased lip of each opening goes with it)
    for (let k = 0; k < count; k++) {
      const i = found[k];
      for (const j of [i, i - 1, i + 1, i - n, i + n]) {
        if (px[j * 4] === 255) continue;
        px[j * 4] = 255; px[j * 4 + 1] = 0; px[j * 4 + 2] = 0;
      }
    }
  }
}

/**
 * The rim of a motif's silhouette, inside it, into the alpha channel: where a motif is printed
 * flat inside a larger mass of foam this is the carved line that picks its claws out.
 */
function rim(px, n, r = 5) {
  const out = new Uint8Array(n * n), tmp = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) out[i] = 255 - px[i * 4]; // how far outside the silhouette
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let m = 0;
      for (let k = Math.max(x - r, 0), e = Math.min(x + r, n - 1); k <= e; k++) if (out[y * n + k] > m) m = out[y * n + k];
      tmp[y * n + x] = m;
    }
  }
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let m = 0;
      for (let k = Math.max(y - r, 0), e = Math.min(y + r, n - 1); k <= e; k++) if (tmp[k * n + x] > m) m = tmp[k * n + x];
      px[(y * n + x) * 4 + 3] = (m * px[(y * n + x) * 4]) / 255;
    }
  }
}

/** Half size of an RGBA square, averaging each block of four. */
function halve(px, n) {
  const m = n >> 1, out = new Uint8Array(m * m * 4);
  for (let y = 0; y < m; y++) {
    for (let x = 0; x < m; x++) {
      const a = (y * 2 * n + x * 2) * 4, b = a + 4, c = a + n * 4, d = c + 4, o = (y * m + x) * 4;
      for (let k = 0; k < 4; k++) out[o + k] = (px[a + k] + px[b + k] + px[c + k] + px[d + k] + 2) >> 2;
    }
  }
  return out;
}

/** Upload the motifs as a mipmapped texture array. */
export function clawTexture(device) {
  const levels = Math.log2(CLAW_SIZE) + 1;
  const tex = device.createTexture({
    size: [CLAW_SIZE, CLAW_SIZE, CLAW_LAYERS], mipLevelCount: levels, format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  carveClaws().forEach((canvas, layer) => {
    let px = new Uint8Array(canvas.getContext('2d').getImageData(0, 0, CLAW_SIZE, CLAW_SIZE).data.buffer);
    closePinholes(px, CLAW_SIZE, 760);
    rim(px, CLAW_SIZE);
    for (let l = 0; l < levels; l++) {
      const n = CLAW_SIZE >> l;
      if (l) px = halve(px, n * 2);
      device.queue.writeTexture({ texture: tex, mipLevel: l, origin: [0, 0, layer] }, px, { bytesPerRow: n * 4, rowsPerImage: n }, [n, n, 1]);
    }
  });
  return tex;
}
