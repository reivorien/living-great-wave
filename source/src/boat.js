// Boats. The player's boat is a small spring-damped rigid body that follows the water under its
// bow, stern and sides; the fishermen's boats are placed directly on the surface each frame so
// the whole scene stays a pure function of time.

import { clamp, damp, m4, mix, smoothstep, v3 } from './math.js';
import { HERO } from './waves.js';
import { BOAT } from './meshes.js';

export const DRAFT = 0.44; // how deep she sits (mirrored by WATERLINE in shaders/common.js)
const HALF_LEN = 4.6;
const HALF_BEAM = 1.0;

/** Heading 0 faces -Z (toward Fuji); positive turns to starboard (+X). */
export function basis(heading, pitch, roll) {
  const s = Math.sin(heading), c = Math.cos(heading);
  const f0 = [s, 0, -c], r0 = [c, 0, s];
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const f = [f0[0] * cp, sp, f0[2] * cp];
  const u1 = [-f0[0] * sp, cp, -f0[2] * sp];
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const r = v3.add(v3.scale(r0, cr), v3.scale(u1, sr));
  const u = v3.sub(v3.scale(u1, cr), v3.scale(r0, sr));
  return { f, u, r };
}

/** Where the water wants a hull at (x,z,heading) to sit: height, pitch and roll. */
export function waterPose(sea, x, z, heading) {
  const s = Math.sin(heading), c = Math.cos(heading);
  const hb = sea.height(x + s * HALF_LEN, z - c * HALF_LEN);
  const hs = sea.height(x - s * HALF_LEN, z + c * HALF_LEN);
  const hr = sea.height(x + c * HALF_BEAM, z + s * HALF_BEAM);
  const hl = sea.height(x - c * HALF_BEAM, z - s * HALF_BEAM);
  const hc = sea.height(x, z);
  return {
    // ride the mean of the samples, but never let a crest stand proud amidships
    y: Math.max(0.2 * (hb + hs + hr + hl) + 0.2 * hc, hc - 0.12) - DRAFT,
    pitch: Math.atan2(hb - hs, 2 * HALF_LEN),
    roll: Math.atan2(hr - hl, 2 * HALF_BEAM) * 0.75,
  };
}

export class Boat {
  constructor() {
    this.x = 0; this.z = 0; this.heading = 0;
    this.y = 0; this.pitch = 0; this.roll = 0;
    this.vy = 0; this.vPitch = 0; this.vRoll = 0;
    this.speed = 0; this.side = 0; this.turn = 0;
    this.matrix = m4.identity();
    this.basis = basis(0, 0, 0);
    this.slam = 0; // how hard the hull is working against the water (drives audio)
    this.face = 0; // 0..1: how squarely the hull sits on the face of a great wave
    this.surf = 0; // 0..1: riding that face, smoothed
    this.ride = 0; // seconds the present ride has lasted
    this.vx = 0; this.vz = 0; // velocity over the ground
    this.wave = null; // the great wave under the hull, if any
    this.held = 0; // held on a great wave's face by the tale: the water still breaks round her
    this.strokePhase = 0;  // 0..1 synchronized 8-oar stroke cycle
    this.strokePulse = false; // true on the exact frame the 8 blades bite water
    this.strokePull = 0;   // 0..1 active power-stroke envelope
    this.rowing = 0;       // 0..1 how fully the eight oars are working
    this.impact = 0;       // 0..1 heavy crest/trough hull slam impulse
    this.dropIn = 0;       // 0..1 wave-catch pickup surge envelope
    this.wasSurfing = false;
    this.taken = 0;         // seconds since the wave took her
  }

  /** Drop the boat onto the water at rest (used by viewpoints and the fly-through). */
  place(sea, x, z, heading) {
    this.x = x; this.z = z; this.heading = heading;
    const p = waterPose(sea, x, z, heading);
    this.y = p.y; this.pitch = p.pitch; this.roll = p.roll;
    this.vy = this.vPitch = this.vRoll = 0;
    this.speed = this.side = this.turn = 0;
    this.face = this.surf = this.ride = 0; this.vx = this.vz = 0;
    this.strokePhase = 0; this.strokePulse = false; this.strokePull = 0; this.rowing = 0;
    this.impact = 0; this.dropIn = 0; this.wasSurfing = false; this.taken = 0;
    this.refresh();
  }

  /** input: { thrust -1..1, turn -1..1, sprint bool } */
  update(dt, input, sea) {
    // --- is the hull on the face of a great wave? Then the wave carries it along.
    let face = 0, wf = 30;
    this.wave = null;
    const q = sea.heroAt(sea.boat[0], sea.boat[1]);
    if (q && q.H.ampNow > 4) {
      const H = q.H;
      wf = mix(H.wf, 34, sea.relaxAt(H, sea.boat[1]));
      face = smoothstep(-3, 2.5, q.s) * (1 - smoothstep(wf * 0.85, wf * 1.5, q.s))
        * smoothstep(4, 10, H.ampNow) * (1 - smoothstep(H.lc * 0.86, H.lc, Math.abs(q.l)));
      if (face > 0.05) this.wave = H;
    }
    this.face = face;
    const hs = Math.sin(this.heading), hc = Math.cos(this.heading);
    const along = Math.max(hs, 0); // 1 when the bow points the way the waves run
    // Once the bow is turned with the wave, the wave holds the hull on its face: high up when
    // the boat runs along the crest, further down toward the trough as she points down the wave.
    const riding = face * smoothstep(0.05, 0.36, along);

    // Rhythmic 8-oar stroke cadence: drives a genuine rowing surge, subtle bow nod, spray & foley
    this.strokePulse = false;
    this.rowing += ((Math.abs(input.thrust) > 0.05 ? 1 : 0) - this.rowing) * damp(2.6, dt);
    if (Math.abs(input.thrust) > 0.05) {
      const rate = input.sprint ? 1.46 : 0.98;
      this.strokePhase += dt * rate;
      if (this.strokePhase >= 1) { this.strokePhase %= 1; this.strokePulse = true; }
      const pPull = this.strokePhase > 0 && this.strokePhase < 0.62
        ? Math.pow(Math.max(0, Math.sin((this.strokePhase / 0.62) * Math.PI)), 1.5)
        : 0;
      this.strokePull += (pPull - this.strokePull) * damp(14, dt);
    } else {
      this.strokePull *= 1 - damp(6, dt);
    }

    // A boat rowing with it is taken at the toe of the wave (asked for more, a crew rowing flat
    // out hung there for ever, just short of being caught). And for the first moments after she
    // is taken the wave keeps hold of her while she settles back onto its face: the easing that
    // met her closes as she is caught, and drew the face out from under her before she was on it.
    const settling = this.wasSurfing && this.taken < 3.2 && along > 0.5 && q && q.H.ampNow > 8 && q.s > -3 && q.s < 54;
    const surfing = settling || riding > (this.wasSurfing ? 0.34 : input.thrust > 0 ? 0.28 : 0.5);
    this.taken = surfing ? this.taken + dt : 0;
    if (surfing && !this.wasSurfing) {
      // Crisp drop-in surge as the great wave grabs the keel
      this.dropIn = 1;
      this.speed = Math.max(this.speed + 1.6, 9.6);
    }
    this.wasSurfing = surfing;
    this.dropIn = Math.max(0, this.dropIn - dt * 1.35);

    const top = (input.sprint ? 12.4 : 7.8) + 3.5 * this.surf;
    const surge = 0.93 + 0.14 * this.strokePull;
    const want = input.thrust * (input.thrust < 0 ? 3.2 : top * surge);
    this.speed += (want - this.speed) * damp((input.thrust ? 0.68 : 0.25) * (1 - 0.52 * this.surf), dt);
    // gravity along the hull: the boat runs down the face of a swell, and races down a great wave
    this.speed -= 9.81 * Math.sin(this.pitch) * (0.32 + 0.42 * face) * dt;
    // subtle athletic stern-carve drift in open water, locking clean into a great wave's face
    this.side += (-this.turn * this.speed * 0.08 * (1 - 0.85 * this.surf) - 9.81 * Math.sin(this.roll) * 0.14 - this.side * 1.65) * dt;
    this.speed = clamp(this.speed, -4.2, 16.5 + 5.5 * this.surf);

    // Crisper low-speed sculling and taut rudder straightening on release without over-steering waves
    const wantTurn = input.turn * (0.36 + 0.44 * Math.min(Math.abs(this.speed) / 6.5, 1)) * (this.speed < -0.5 ? -1 : 1);
    this.turn += (wantTurn - this.turn) * damp(input.turn ? 2.8 : 4.2, dt);
    this.heading += this.turn * dt;

    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    // (a little set with the waves everywhere; on a great wave's face, most of the wave's own pace)
    const free = s * this.speed + c * this.side + 0.35 + HERO.speed * 0.2 * face;
    const held = HERO.speed + clamp((wf * mix(0.24, 0.66, along) - (q ? q.s : 0)) * 0.72, -5.2, 5.2);
    this.vx = mix(free, held, surfing ? Math.max(riding, this.surf) : riding);
    this.vz = -c * this.speed + s * this.side;
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    this.surf += ((surfing ? 1 : 0) - this.surf) * damp(surfing ? 1.8 : 1.15, dt);
    this.ride = this.surf > 0.5 ? this.ride + dt : 0;

    const p = waterPose(sea, this.x, this.z, this.heading);
    // Athletic bank into turns and subtle bow lift on each 8-oar power stroke
    const lean = clamp(-this.turn * this.speed * 0.044, -0.24, 0.24);
    const strokeNod = 0.018 * this.strokePull * Math.sign(input.thrust || 0);
    const prevVy = this.vy;
    const spring = (pos, vel, target, k, c2) => vel + ((target - pos) * k - vel * c2) * dt;
    this.vy = spring(this.y, this.vy, p.y, 44, 8.6);
    this.vPitch = spring(this.pitch, this.vPitch, p.pitch + strokeNod, 32, 7.6);
    this.vRoll = spring(this.roll, this.vRoll, p.roll + lean, 26, 5.6);
    this.y += this.vy * dt;
    this.pitch += this.vPitch * dt;
    this.roll += this.vRoll * dt;
    // Detect real downward crest/chop hull slams for tactile camera heave, spray & hollow cedar thud
    let hit = 0;
    if (this.y < p.y - 0.22) {
      hit = clamp(-prevVy * 0.32, 0, 1);
      this.y = p.y - 0.22;
      this.vy = Math.max(this.vy, 0);
    } else if (prevVy < -1.2 && this.vy > prevVy + 0.6) {
      hit = clamp(-prevVy * 0.24, 0, 0.85);
    }
    this.impact = Math.max(hit, this.impact * (1 - damp(4.5, dt)));
    this.pitch = clamp(this.pitch, p.pitch + strokeNod - 0.11, p.pitch + strokeNod + 0.11);
    this.roll = clamp(this.roll, p.roll + lean - 0.15, p.roll + lean + 0.15);
    this.slam = Math.abs(this.vy) * 0.5 + Math.abs(this.vPitch) * 2 + Math.abs(this.vRoll) + this.impact * 1.4;
    this.refresh();
  }

  /**
   * Sit no steeper than `max` (radians off level), however steep the water: on the steepest part
   * of a great wave's face a hull would otherwise stand on its nose. The tilt keeps its direction;
   * the hull is raised a little so its high end does not dig into the face.
   */
  temper(sea, max) {
    const tilt = Math.hypot(this.pitch, this.roll);
    if (tilt <= max) return;
    const k = max / tilt;
    this.pitch *= k; this.roll *= k;
    const s = Math.sin(this.heading), c = Math.cos(this.heading);
    let lift = 0;
    for (const [a, b] of [[HALF_LEN, 0], [-HALF_LEN, 0], [0, HALF_BEAM], [0, -HALF_BEAM]]) {
      const y = this.y + Math.sin(this.pitch) * a + Math.sin(this.roll) * b;
      lift = Math.max(lift, sea.height(this.x + s * a + c * b, this.z - c * a + s * b) - DRAFT - y);
    }
    this.y += Math.min(lift, 0.3); // (more would leave her hanging clear of the face: better a little foam over the high end)
    this.refresh();
  }

  refresh() {
    this.basis = basis(this.heading, this.pitch, this.roll);
    m4.fromBasis(this.basis.f, this.basis.u, this.basis.r, [this.x, this.y, this.z], this.matrix);
  }

  /** World position of a point given in the boat's frame (x toward bow, y up, z starboard). */
  point(p) { return m4.transformPoint(this.matrix, p); }
  helm() { return this.point(BOAT.helm); }
}

/**
 * Fishermen: up to three boats sheltering in the trough ahead of some great waves, bows to the
 * face, as in the print. Writes instances into the renderer starting at `first`.
 */
export function placeFishermen(sea, renderer, first, max, tints, skip = null) {
  let n = first;
  const m = m4.identity();
  for (const H of sea.list) {
    if (skip && H.cell === skip.cell) continue;
    const count = H.cell.boat;
    if (!count || H.ampNow < 3) continue;
    for (let k = 0; k < count && n < max; k++) {
      const a = H.seed * 7.3 + k * 2.1;
      const l = H.lc * (0.64 + 0.26 * k + 0.03 * Math.sin(a * 5));
      const s = H.wf + 11 + 5 * k + 2 * Math.sin(a * 3);
      const rest = sea.heroPoint(H, s, l);
      // rest -> world: add the swell's horizontal carry so the hull stays put on the water
      const heading = -Math.PI / 2 + 0.42 * Math.sin(a * 11) + 0.1 * Math.sin(sea.time * 0.4 + a);
      const p = waterPose(sea, rest[0], rest[1], heading);
      const b = basis(heading, p.pitch, p.roll);
      m4.fromBasis(b.f, b.u, b.r, [rest[0], p.y, rest[1]], m);
      renderer.setBoat(n++, m, tints[k % tints.length], a);
    }
  }
  return n;
}
