// The coast: one fishing village in a cove, on a long strip of land south of the open sea, with
// Fuji standing across the water to the north. Everything about the land is a function of
// position, so the mesh, the lee it gives the sea and the hull's collisions all agree.
//
// "Local" coordinates are metres from the middle of the cove's mouth line: x along the coast
// (east positive), z inland (south positive). The sea lies toward -z.

import { smoothstep } from './math.js';

export const VILLAGE = { x: 0, z: 5200 };
export const SHELTER_FLOOR = 0.16; // how much of the swell still reaches the cove

const g = (v, c, w) => Math.exp(-(((v - c) / w) ** 2));

/** How much of the open-sea swell reaches world point (x,z): 1 at sea, SHELTER_FLOOR in the lee. */
export function shelter(x, z) {
  const lz = z - VILLAGE.z;
  if (lz < -480 || lz > 2100) return 1;
  const k = smoothstep(-480, -180, lz) * (1 - smoothstep(1500, 2100, lz)) * (1 - smoothstep(2800, 3800, Math.abs(x - VILLAGE.x)));
  return 1 - (1 - SHELTER_FLOOR) * k;
}

/** Great waves do not come inshore at all: 1 at sea, 0 near the coast. */
export function waveShelter(x, z) {
  const lz = z - VILLAGE.z;
  if (lz < -560 || lz > 2300) return 1;
  return 1 - smoothstep(-560, -320, lz) * (1 - smoothstep(1700, 2300, lz)) * (1 - smoothstep(2900, 3900, Math.abs(x - VILLAGE.x)));
}

/** The waterline: local z of the shore at local x. The cove cuts in between two headlands. */
export function shoreLine(lx) {
  const ends = Math.max(Math.abs(lx) - 2300, 0) / 700;
  return 120 * g(lx, 0, 250) - 170 * g(lx, 400, 120) - 140 * g(lx, -420, 135)
    + 30 * Math.sin(lx * 0.0023 + 1) + 18 * Math.sin(lx * 0.0061 + 2) + 650 * ends * ends;
}
function backLine(lx) {
  const ends = Math.max(Math.abs(lx) - 2300, 0) / 700;
  return 1250 + 60 * Math.sin(lx * 0.0017) - 650 * ends * ends;
}

/** Metres inland from the nearer shore (negative over water). */
export function inland(lx, lz) {
  return Math.min(lz - shoreLine(lx), backLine(lx) - lz);
}

/** Height of the ground at local (lx, lz): sea bed below zero, beach, then hills. */
export function landLocal(lx, lz) {
  const d = inland(lx, lz);
  if (d < 0) return Math.max(d * 0.13, -7);
  const beach = 2.4 * (1 - Math.exp(-d / 16));
  const rise = smoothstep(34, 330, d);
  const amp = 44 + 46 * g(lx, 0, 300) + 96 * g(lx, 500, 240) + 74 * g(lx, -540, 250) + 210 * g(lx, -1500, 520) + 160 * g(lx, 1750, 620);
  const rough = 0.8 + 0.2 * Math.sin(lx * 0.011 + 1.3) * Math.cos(lz * 0.009 + 0.4);
  // wooded humps on the two headlands
  const humps = (26 * g(lx, 400, 80) * g(lz, -70, 75) + 19 * g(lx, -420, 90) * g(lz, -45, 75)) * smoothstep(0, 22, d);
  return beach + amp * rise * rough + humps;
}

export function landHeight(x, z) {
  const lx = x - VILLAGE.x, lz = z - VILLAGE.z;
  if (lz < -400 || lz > 1500 || Math.abs(lx) > 3100) return -7;
  return landLocal(lx, lz);
}

// ---------------------------------------------------------------------------------------------
// The village's fixed places (local coordinates)
// ---------------------------------------------------------------------------------------------
export const PLACES = {
  jetty: { x: -110, z0: 84, z1: 150, half: 2.3, top: 1.25 },        // runs out to sea along z
  quay: { x0: 86, x1: 174, z0: 100, z1: 150, top: 1.45 },          // the fish market's stone quay
  mooring: { x: -99, z: 99, heading: 1.25 },                        // the boat's berth off the jetty, bow to the market
  rival: { x: 157, z: 97.2, heading: Math.PI / 2 },                // Gonza's boat, lying along the quay
  shrine: { x: 396, z: -64 },                                      // on the east headland
  lantern: { x: 409, z: -142 },                                    // the stone lantern at its tip
  shoal: { x: -140, z: -330 },                                     // where the season's first bonito run
  eastGate: { x: 370, z: -560 },                                   // the gate beyond the east point (Gonza's race)
  westGate: { x: -500, z: -640 },                                  // the gate beyond the west point (Jinbei's cup)
};

/** Solid things a hull cannot pass through: [x0, x1, z0, z1] in local coordinates. */
const BLOCKS = [
  [PLACES.jetty.x - PLACES.jetty.half, PLACES.jetty.x + PLACES.jetty.half, PLACES.jetty.z0, PLACES.jetty.z1],
  [PLACES.quay.x0, PLACES.quay.x1, PLACES.quay.z0, PLACES.quay.z1],
  [PLACES.rival.x - 6.2, PLACES.rival.x + 6.2, PLACES.rival.z - 1.3, PLACES.rival.z + 1.3],
];

export const local = (x, z) => [x - VILLAGE.x, z - VILLAGE.z];
export const world = (lx, lz) => [lx + VILLAGE.x, lz + VILLAGE.z];

/** Keep a hull off the land, the jetty and the quay. Returns true if it touched something. */
export function collide(boat) {
  const lx0 = boat.x - VILLAGE.x, lz0 = boat.z - VILLAGE.z;
  if (lz0 < -420 || lz0 > 1600 || Math.abs(lx0) > 3200) return false;
  let hit = false, grounded = false;
  const s = Math.sin(boat.heading), c = Math.cos(boat.heading);
  for (const off of [4.4, 0, -4.4]) {
    const px = boat.x + s * off, pz = boat.z - c * off;
    const h = landHeight(px, pz);
    if (h > -0.55) {
      const e = 1.5;
      const gx = landHeight(px + e, pz) - landHeight(px - e, pz), gz = landHeight(px, pz + e) - landHeight(px, pz - e);
      const gl = Math.hypot(gx, gz) || 1;
      const push = Math.min((h + 0.55) / 0.13, 1.6);
      boat.x -= (gx / gl) * push; boat.z -= (gz / gl) * push;
      hit = true; grounded = true;
    }
    // timber and stone: push out along the shallower axis
    const lx = px - VILLAGE.x, lz = pz - VILLAGE.z, r = 1.25;
    for (const [x0, x1, z0, z1] of BLOCKS) {
      if (lx < x0 - r || lx > x1 + r || lz < z0 - r || lz > z1 + r) continue;
      const outs = [[lx - (x0 - r), -1, 0], [x1 + r - lx, 1, 0], [lz - (z0 - r), 0, -1], [z1 + r - lz, 0, 1]];
      let best = outs[0];
      for (const o of outs) if (o[0] < best[0]) best = o;
      boat.x += best[1] * best[0]; boat.z += best[2] * best[0];
      hit = true;
    }
  }
  // (aground the boat stops hard; against timber and stone it slides along, keeping most of its way)
  if (hit) { boat.speed *= grounded ? 0.82 : 0.985; boat.side *= grounded ? 0.5 : 0.9; }
  return hit;
}
