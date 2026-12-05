// The living sea: shoals of bonito, the plovers that wheel above them and give them away, the
// vermilion torii that stand far out in the water, and the loose drops thrown up by all of it.
//
// Shoals and torii are laid out by hashing a world grid, so the sea is endless and the same
// place always holds the same things. Birds and fish are pure functions of the clock.

import { TAU, clamp, damp, hash2i, m4, mix, smoothstep } from './math.js';
import { basis } from './boat.js';
import { MAX_MOTES } from './renderer.js';
import { TORII } from './meshes.js';
import { shelter } from './shore.js';

const SHOAL_CELL = 560;
const TORII_CELL = 1500;
const SHOAL_RADIUS = 24;
const FISH_SLOTS = 9;
const G = 8.2;        // gravity for leaping fish (a little slow, to be seen)
const AIR = 1.0;      // seconds a leap lasts
const SWING = 0.72;   // seconds a bonito takes to come over the gunwale on the pole
const SWING_UP = 2.5; // and how high it is swung

const scaled = (v, s) => [v[0] * s, v[1] * s, v[2] * s];

/** Loose drops: a small CPU particle system drawn by the renderer's mote pipeline. */
export class Motes {
  constructor() { this.p = []; }
  emit(x, y, z, vx, vy, vz, size, life) {
    if (this.p.length >= MAX_MOTES) return;
    this.p.push({ x, y, z, vx, vy, vz, size, life, age: 0, seed: Math.random() });
  }
  /** A burst of drops thrown up and outward from a point. */
  splash(x, y, z, n, power = 1, dirX = 0, dirZ = 0) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, r = Math.random();
      this.emit(x + Math.cos(a) * 0.3, y + 0.1, z + Math.sin(a) * 0.3,
        Math.cos(a) * (0.6 + 1.8 * r) * power + dirX, (2.2 + 3.2 * Math.random()) * power, Math.sin(a) * (0.6 + 1.8 * r) * power + dirZ,
        0.05 + 0.09 * Math.random() * power, 0.7 + 0.6 * Math.random());
    }
  }
  update(dt, renderer) {
    const d = renderer.moteData;
    let n = 0;
    for (let i = this.p.length - 1; i >= 0; i--) {
      const m = this.p[i];
      m.age += dt;
      if (m.age >= m.life) { this.p[i] = this.p[this.p.length - 1]; this.p.pop(); continue; }
      m.vy -= 9.4 * dt;
      m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt;
    }
    for (const m of this.p) {
      const u = m.age / m.life;
      const o = n * 8;
      d[o] = m.x; d[o + 1] = m.y; d[o + 2] = m.z; d[o + 3] = m.size * (1 - u * u) * Math.min(1, u * 12);
      d[o + 4] = m.seed; d[o + 5] = 0; d[o + 6] = 0; d[o + 7] = 0;
      n++;
    }
    renderer.moteCount = n;
  }
}

function shoalAt(i, j) {
  if (hash2i(i, j, 31) > 0.6) return null;
  return {
    key: `${i},${j}`,
    cx: (i + 0.5 + (hash2i(i, j, 32) - 0.5) * 0.7) * SHOAL_CELL,
    cz: (j + 0.5 + (hash2i(i, j, 33) - 0.5) * 0.7) * SHOAL_CELL,
    seed: hash2i(i, j, 34),
    size: 7 + Math.floor(hash2i(i, j, 35) * 8),
    birds: 12 + Math.floor(hash2i(i, j, 36) * 11),
  };
}

function toriiAt(i, j) {
  if (hash2i(i, j, 41) > 0.62) return null;
  return {
    key: `t${i},${j}`,
    x: (i + 0.5 + (hash2i(i, j, 42) - 0.5) * 0.6) * TORII_CELL,
    z: (j + 0.5 + (hash2i(i, j, 43) - 0.5) * 0.6) * TORII_CELL,
  };
}

export class Life {
  constructor() {
    this.motes = new Motes();
    this.state = new Map();   // shoal key -> { taken, spentUntil, amount, alt, leap: [], timer }
    this.extra = [];          // shoals and torii placed by hand (the ones that greet a new voyage)
    this.extraTorii = [];
    this.fixedTorii = [];     // gates that belong to the coast: always there
    this.shoals = [];         // shoals near the camera this frame: { ..., x, z, st }
    this.torii = [];          // torii near the camera this frame: { x, z }
    this.events = [];
    this.pending = [];        // splashes still to come: { t, x, z }
    this.flights = [];        // bonito being swung aboard: { t0, from, lx, lz, spin }
    this.rings = [];          // foam rings spreading on the water: { x, z, t0, life, size }
    this.catchTotal = 0;
    this.prevBoat = null;
    this.matrix = m4.identity();
    this.inShoal = null;
  }

  /** Put a shoal and a torii where a new voyage will find them. */
  welcome(x, z) {
    this.extra = [{ key: 'welcome', cx: x - 92, cz: z - 165, seed: 0.37, size: 9, birds: 20 }];
    this.extraTorii = [{ key: 'twelcome', x: x + 150, z: z - 640 }];
  }

  /** A hand-placed shoal turns and runs to a new ground; the plovers go with it. */
  runShoal(s, x, z, dur = 4.5) { s.flee = { from: [s.cx, s.cz], to: [x, z], t0: null, dur }; }

  shoalState(s) {
    let st = this.state.get(s.key);
    if (!st) {
      st = { taken: 0, spentUntil: -1, amount: 1, alt: 14, leap: new Array(FISH_SLOTS).fill(-1), timer: 0 };
      this.state.set(s.key, st);
    }
    return st;
  }

  /**
   * Advance and draw. `boat` is the player's boat when it is really being sailed, else null.
   */
  update(dt, t, sea, cam, renderer, boat) {
    renderer.resetProps();
    const cx = cam.pos[0], cz = cam.pos[2];

    // ---- torii
    this.torii.length = 0;
    const ti = Math.floor(cx / TORII_CELL), tj = Math.floor(cz / TORII_CELL);
    // (nothing is scattered in the lee of the coast: the story places what belongs there)
    for (let j = tj - 2; j <= tj + 2; j++) for (let i = ti - 2; i <= ti + 2; i++) { const g = toriiAt(i, j); if (g && shelter(g.x, g.z) > 0.95) this.torii.push(g); }
    for (const g of this.extraTorii) this.torii.push(g);
    for (const g of this.fixedTorii) this.torii.push(g);
    const flat = basis(0, 0, 0);
    for (const g of this.torii) {
      g.dist = Math.hypot(g.x - cx, g.z - cz);
      if (g.dist > (this.toriiReach ?? (this.farTorii === false ? 700 : 1500))) continue; // further off it would only be a smudge on the horizon
      m4.fromBasis(flat.f, flat.u, flat.r, [g.x, 0, g.z], this.matrix);
      renderer.addProp('torii', this.matrix);
    }
    // the sea breaks white round the foot of each pillar (the collar is let down onto the water
    // in the vertex shader: see vsAfloat)
    for (const g of this.torii) {
      if (g.dist > 420) continue;
      for (const s of [-1, 1]) {
        const px = g.x + s * 6.74;
        const sc = 1.16 + 0.11 * Math.sin(t * 1.7 + s + g.x);
        const turn = s * 0.55 + 0.35 * Math.sin(t * 0.43 + g.x + s);
        const rb = basis(turn, 0, 0);
        m4.fromBasis(scaled(rb.f, sc), rb.u, scaled(rb.r, sc), [px, 0, g.z], this.matrix);
        renderer.addProp('collar', this.matrix);
      }
    }
    // rings left where fish have gone in
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      const u = (t - r.t0) / r.life;
      if (u >= 1 || u < 0) { this.rings[i] = this.rings[this.rings.length - 1]; this.rings.pop(); continue; }
      const sc = r.size * (0.35 + 0.65 * Math.sqrt(u)) * (u > 0.75 ? (1 - u) * 4 : 1);
      // (its crown leaps up at once and falls away as the ring runs out)
      const tall = Math.min(u * 7, 1) * Math.pow(1 - u, 1.5) * 1.05 + 0.02;
      const turn = basis(r.x * 3.7 + r.z, 0, 0);
      m4.fromBasis(scaled(turn.f, sc), scaled(turn.u, tall), scaled(turn.r, sc), [r.x, sea.height(r.x, r.z) + 0.1, r.z], this.matrix);
      renderer.addProp('ring', this.matrix);
    }
    if (boat) {
      const prev = this.prevBoat;
      for (const g of this.torii) {
        if (g.dist > 400) continue;
        const dx = boat.x - g.x, dz = boat.z - g.z;
        // the pillars turn a hull aside: bow, beam and quarter alike, so a post never stands in the deck
        for (const s of [-1, 1]) {
          const px = g.x + s * 6.74;
          const fx = Math.sin(boat.heading), fz = -Math.cos(boat.heading);
          const ax = px - boat.x, az = g.z - boat.z;
          const along = clamp(ax * fx + az * fz, -5.8, 5.8);            // nearest point of the keel
          const need = 1.25 * (1 - 0.42 * (along / 5.8) ** 2) + 0.78;   // half beam there, and half a post
          let ox = boat.x + fx * along - px, oz = boat.z + fz * along - g.z;
          let d = Math.hypot(ox, oz);
          if (d >= need) continue;
          const lat = ax * -fz + az * fx;                               // + when the post is to starboard
          if (d < 0.01) { const k = lat > 0 ? -1 : 1; ox = -fz * k; oz = fx * k; d = 1; }
          const deep = need - Math.min(d, need);
          boat.x += (ox / d) * deep; boat.z += (oz / d) * deep;
          boat.heading -= (lat > 0 ? 1 : -1) * Math.min(deep, 0.6) * 0.09 * (along / 5.8); // she glances off
          boat.speed *= 1 - Math.min(deep * 0.22, 0.25);
        }
        if (prev && Math.abs(dx) < TORII.half - 0.9 && (prev.z - g.z) * dz <= 0 && Math.abs(prev.z - g.z) < 30) {
          this.events.push({ type: 'torii', x: g.x, z: g.z });
        }
      }
      this.prevBoat = { x: boat.x, z: boat.z };
    } else {
      this.prevBoat = null;
    }

    // ---- shoals
    this.shoals.length = 0;
    const si = Math.floor(cx / SHOAL_CELL), sj = Math.floor(cz / SHOAL_CELL);
    const list = [];
    for (let j = sj - 2; j <= sj + 2; j++) for (let i = si - 2; i <= si + 2; i++) { const s = shoalAt(i, j); if (s && shelter(s.cx, s.cz) > 0.95) list.push(s); }
    for (const s of this.extra) list.push(s);
    this.inShoal = null;
    for (const s of list) {
      const st = this.shoalState(s);
      // a shoal on the run: no taking from it until it settles on its new ground
      if (s.flee) {
        const f = s.flee;
        if (f.t0 === null) f.t0 = t;
        const u = clamp((t - f.t0) / f.dur, 0, 1), e = u * u * (3 - 2 * u);
        s.cx = mix(f.from[0], f.to[0], e);
        s.cz = mix(f.from[1], f.to[1], e);
        if (u >= 1) delete s.flee;
      }
      // the shoal wanders slowly round its ground
      const a = t * 0.021 + s.seed * 40;
      const R = s.wander ?? 46;
      const x = s.cx + R * Math.sin(a), z = s.cz + R * Math.cos(a * 0.83 + 1);
      const dist = Math.hypot(x - cx, z - cz);
      if (dist > 1500) continue;
      const spent = st.spentUntil > t;
      st.amount += ((spent ? 0 : 1) - st.amount) * damp(spent ? 0.45 : 0.25, dt);
      const live = { s, st, x, z, dist, spent };
      this.shoals.push(live);
      if (st.amount < 0.02) continue;
      if (dist < 360) this.birds(live, t, dt, sea, renderer);
      if (!spent && dist < 420) this.fish(live, t, sea, renderer, boat);
      // the catch: bonito leap aboard while the boat lies among them
      if (boat && !spent && !s.flee) {
        const d = Math.hypot(boat.x - x, boat.z - z);
        if (d < SHOAL_RADIUS + 4) {
          this.inShoal = live;
          // (a hungry shoal stays under a hull that is working it, as bonito will)
          if (s.keen) { const k = damp(0.16, dt); s.cx += clamp(boat.x - x, -9, 9) * k; s.cz += clamp(boat.z - z, -9, 9) * k; }
          st.timer += dt;
          if (st.timer > 0.85) {
            st.timer = 0;
            st.taken++;
            this.catchTotal++;
            this.events.push({ type: 'catch', n: st.taken, of: s.size, total: this.catchTotal });
            this.swingAboard(t, sea, boat);
            if (st.taken >= s.size) {
              st.spentUntil = t + 200 + 120 * s.seed;
              st.taken = 0;
              this.events.push({ type: 'shoal', total: this.catchTotal });
            }
          }
        }
      }
    }

    // ---- the catch on its way over the gunwale
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i];
      const u = (t - f.t0) / SWING;
      if (u >= 1 || u < 0 || !boat) { this.flights.splice(i, 1); continue; }
      const to = boat.point([f.lx, 0.35, f.lz]);
      const dx = to[0] - f.from[0], dy = to[1] - f.from[1], dz = to[2] - f.from[2];
      const pos = [f.from[0] + dx * u, f.from[1] + dy * u + 4 * SWING_UP * u * (1 - u), f.from[2] + dz * u];
      // (it thrashes on the line, but keeps its barred flank and white belly to the boat)
      const b = basis(Math.atan2(dx, -dz), Math.atan2(dy + 4 * SWING_UP * (1 - 2 * u), Math.hypot(dx, dz)), Math.sign(f.lz) * 0.42 + 0.34 * Math.sin(u * 17 + f.spin));
      m4.fromBasis(scaled(b.f, 0.95), scaled(b.u, 0.95), scaled(b.r, 0.95), pos, this.matrix);
      renderer.addProp('fish', this.matrix, f.spin);
      // the pole that swings it, and the line running down to its mouth
      const side = Math.sign(f.lz) || 1;
      const butt = boat.point([f.lx + 0.3, 0.85, side * 0.55]);
      const lift = Math.sin(Math.PI * Math.min(u * 1.15, 1));
      const tip = boat.point([f.lx + 0.25, 2.3 + 1.9 * lift, side * (2.7 - 3.0 * u)]);
      const mouth = [pos[0] + b.f[0] * 0.48, pos[1] + b.f[1] * 0.48, pos[2] + b.f[2] * 0.48];
      this.stretch(renderer, 'rod', butt, tip, 0.11);
      this.stretch(renderer, 'line', tip, mouth, 0.016);
      if (u < 0.55 && Math.random() < dt * 24) {
        const j = () => (Math.random() - 0.5);
        this.motes.emit(pos[0] + j() * 0.7, pos[1] - 0.2 + j() * 0.5, pos[2] + j() * 0.7, j() * 2.6, j() * 2.2, j() * 2.6, 0.03 + 0.06 * Math.random() * Math.random(), 0.3 + 0.4 * Math.random());
      }
    }

    // ---- splashes that were waiting for a fish to come down
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const q = this.pending[i];
      if (t >= q.t) {
        this.motes.splash(q.x, sea.height(q.x, q.z), q.z, 5, 0.8);
        if (this.rings.length < 24) this.rings.push({ x: q.x, z: q.z, t0: t, life: 0.85, size: 0.82 });
        this.pending[i] = this.pending[this.pending.length - 1];
        this.pending.pop();
      } else if (q.t - t > 3) { this.pending.splice(i, 1); }
    }
    this.motes.update(dt, renderer);
  }

  /** A bonito comes up off one beam in a burst of water and is swung into the boat. */
  /** Lay a unit rod from a to b, of thickness w. */
  stretch(renderer, kind, a, b, w) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const flat = Math.hypot(d[0], d[2]);
    const s = basis(Math.atan2(d[0], -d[2]), Math.atan2(d[1], flat), 0);
    const len = Math.hypot(d[0], d[1], d[2]);
    // (basis() heads along its first axis, which here is the rod's own length)
    m4.fromBasis(scaled(s.f, len), scaled(s.u, w), scaled(s.r, w), a, this.matrix);
    renderer.addProp(kind, this.matrix);
  }

  swingAboard(t, sea, boat) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const along = 0.4 + Math.random() * 3.2; // (forward of the helm, where the eye can follow it)
    const w = boat.point([along, 0, side * (3.6 + 1.6 * Math.random())]);
    const from = [w[0], sea.height(w[0], w[2]) - 0.1, w[2]];
    this.motes.splash(from[0], from[1] + 0.2, from[2], 14, 1.05, boat.vx * 0.4, boat.vz * 0.4);
    if (this.rings.length < 24) this.rings.push({ x: from[0], z: from[2], t0: t, life: 0.95, size: 1.05 });
    if (this.flights.length < 6) this.flights.push({ t0: t, from, lx: along - 0.6, lz: side * 0.25, spin: side * (2.4 + 2 * Math.random()) });
  }

  birds(live, t, dt, sea, renderer) {
    const { s, st, x, z } = live;
    const hC = sea.height(x, z);
    st.alt += (Math.max(11, hC + 8) - st.alt) * damp(1.1, dt);
    const leave = 1 - st.amount; // a fished-out shoal's birds climb away and scatter
    for (let k = 0; k < s.birds; k++) {
      const h1 = hash2i(k, 7, 51 + (s.seed * 1000 | 0)), h2 = hash2i(k, 9, 52), h3 = hash2i(k, 11, 53);
      const dir = h3 > 0.3 ? 1 : -1;
      const w = (0.3 + 0.28 * h2) * dir;
      const R = (8 + 26 * h1) * (1 + 2.5 * leave);
      const th = t * w + h3 * TAU * 7;
      const ct = Math.cos(th), sn = Math.sin(th);
      // now and then a bird stoops to the water
      const stoop = Math.pow(Math.max(0, Math.sin(t * 0.21 + h1 * 30)), 14) * (1 - leave);
      const yUp = st.alt + 9 * h2 + 1.8 * Math.sin(t * 0.8 + h1 * 20) + 70 * leave * leave;
      const y = mix(yUp, hC + 1.6, stoop * 0.9);
      const px = x + ct * R, pz = z + sn * R * 0.72;
      const vx = -sn * R * w, vz = ct * R * 0.72 * w;
      const heading = Math.atan2(vx, -vz);
      const b = basis(heading, 0.12 * Math.cos(t * 0.8 + h1 * 20) - 0.5 * stoop * Math.cos(t * 0.21 + h1 * 30), -dir * 0.42);
      // Fade distant flocks smoothly before sub-pixel outlines turn them into dark ink crumbs
      const sc = 1.5 * (0.85 + 0.3 * h2) * smoothstep(0, 0.15, st.amount) * (1 - smoothstep(210, 345, live.dist));
      m4.fromBasis(scaled(b.f, sc), scaled(b.u, sc), scaled(b.r, sc), [px, y, pz], this.matrix);
      renderer.addProp('bird', this.matrix, h1 + k * 0.13);
    }
  }

  fish(live, t, sea, renderer, boat) {
    const { s, st, x, z } = live;
    const among = boat && Math.hypot(boat.x - x, boat.z - z) < SHOAL_RADIUS + 4;
    for (let k = 0; k < FISH_SLOTS; k++) {
      const period = 1.5 + 2.4 * hash2i(k, 3, 61);
      const ph = t / period + hash2i(k, 5, 62) + s.seed;
      const n = Math.floor(ph);
      const tau = (ph - n) * period;
      if (tau > AIR) continue;
      const r1 = hash2i(k, n, 63), r2 = hash2i(k, n, 64), r3 = hash2i(k, n, 65);
      // among the boat, half the fish leap round the hull
      let ox = x, oz = z, rad = SHOAL_RADIUS * Math.sqrt(r1);
      if (among && r3 < 0.55) { ox = boat.x; oz = boat.z; rad = 3.5 + 6 * r1; }
      const a0 = r2 * TAU;
      const x0 = ox + Math.cos(a0) * rad, z0 = oz + Math.sin(a0) * rad;
      // (a shoal on the run leaps all one way)
      const run = s.flee ? Math.atan2(s.flee.to[0] - s.flee.from[0], -(s.flee.to[1] - s.flee.from[1])) : null;
      const dir = run === null ? r3 * TAU * 3 : run + (r3 - 0.5) * 0.5;
      const vh = 3.6 + 2.6 * r1, vy = 0.5 * G * AIR;
      const dx = Math.sin(dir), dz = -Math.cos(dir);
      const px = x0 + dx * vh * tau, pz = z0 + dz * vh * tau;
      const h0 = sea.height(x0, z0);
      const py = h0 - 0.3 + vy * tau - 0.5 * G * tau * tau;
      const b = basis(dir, Math.atan2(vy - G * tau, vh), (r2 - 0.5) * 0.8);
      const sc = 0.85 + 0.4 * r2; // bonito run to about a metre
      m4.fromBasis(scaled(b.f, sc), scaled(b.u, sc), scaled(b.r, sc), [px, py, pz], this.matrix);
      renderer.addProp('fish', this.matrix, r1 * 10);
      if (st.leap[k] !== n) {
        st.leap[k] = n;
        if (live.dist < 160) {
          this.motes.splash(x0, h0, z0, 4, 0.7, dx * 1.5, dz * 1.5);
          if (this.rings.length < 24) this.rings.push({ x: x0, z: z0, t0: t, life: 0.8, size: 0.85 });
          this.pending.push({ t: t + (AIR - tau), x: x0 + dx * vh * AIR, z: z0 + dz * vh * AIR });
        }
      }
    }
  }

  /** The nearest shoal that still has fish, for the hint that points the way. */
  nearestShoal() {
    let best = null;
    for (const l of this.shoals) if (!l.spent && (!best || l.dist < best.dist)) best = l;
    return best;
  }
}
