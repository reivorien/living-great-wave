// Reproducible cameras: six viewpoints and the one-minute fly-through.
//
// Every view is anchored to one great wave, chosen deterministically, and is given in that
// wave's own frame, measured from the seaward end of its crest (the end nearest the viewer in the
// classic composition): s metres ahead of the crest in the direction of travel, y metres above
// the mean sea, l metres out beyond the end of the crest (negative runs back along the wave). Because the sea is a pure function of time, a view plus a time always
// produces the same picture.

import { catmull, clamp, smoothstep } from './math.js';
import { HERO, crestOff, pickHero } from './waves.js';

export const VIEW_TIME = 250; // the moment the six viewpoints freeze

/**
 * cam: [s, y, l, yawDeg, pitchDeg, fovDeg]   (yaw 0 looks at Fuji, positive turns right)
 * boat: [s, l, headingDeg] for the player's boat
 */
export const VIEWS = [
  { name: 'Under the Wave off Kanagawa', cam: [36, 2.4, 14, -19, 10, 46], boat: [38, -26, -82] },
  { name: 'At the helm', helm: true, look: [-27, 5], fov: 66, boat: [52, -74, -10] },
  { name: 'The claw', cam: [46, 3, -62, -84, 22, 50], boat: [38, -26, -82] },
  // (a moment later than the rest, when the swell has drawn all three boats clear of one another)
  { name: 'Fishermen in the trough', cam: [62, 4.4, -8, -54, 5, 52], boat: [50, -18, -72], time: 251.6 },
  { name: 'A sea of great waves', cam: [52, 4.5, 28, -27, 5, 58], boat: [38, -26, -82] },
  { name: 'Running before the swell', chase: true, fov: 60, boat: [56, -46, -22] },
];

/**
 * The view the opening painting dissolves into: a long lens from the hollow, framed so that the
 * great wave's claw hangs over Fuji as it does on the sheet. `pos` is [s, y, l] in the anchor
 * wave's frame; `fuji` is where the summit must sit on screen (0..1) and `zoom` how far the
 * print has been enlarged by then. The camera's yaw and pitch follow from those.
 */
export const PRINT_VIEW = { pos: [36, 2.4, 14], fov: 36, zoom: 1.3, fuji: [0.62, 0.64] };

let anchor = null;
/** The great wave every view is framed on. */
export function viewAnchor() {
  if (!anchor) anchor = pickHero(VIEW_TIME, true);
  return anchor;
}

/** World-space centre of the anchor wave's crest at time t. */
function anchorAt(t) {
  const a = viewAnchor();
  return { x: a.cell.cx + HERO.speed * t, z: a.cell.cz, cell: a.cell };
}

/** Convert wave-frame coordinates to world space. */
export function waveToWorld(t, s, l) {
  const a = anchorAt(t);
  const c = a.cell;
  return [a.x - crestOff(c, c.lc) + s, a.z + c.lc + l];
}

const RAD = Math.PI / 180;

/** Fixed camera of a view (not helm/chase): { pos, yaw, pitch, fov }. */
export function viewCamera(v, t) {
  const [s, y, l, yaw, pitch, fov] = v.cam;
  const p = waveToWorld(t, s, l);
  return { pos: [p[0], y, p[1]], yaw: yaw * RAD, pitch: pitch * RAD, fov: fov * RAD };
}

export function viewBoat(v, t) {
  const p = waveToWorld(t, v.boat[0], v.boat[1]);
  return { x: p[0], z: p[1], heading: v.boat[2] * RAD };
}

// ---------------------------------------------------------------------------------------------
// Fly-through: 60 seconds, keyframed in the anchor wave's frame, so the camera travels with the
// sea. Keys: [s, y, l, yawDeg, pitchDeg, fovDeg], equally spaced in time.
// ---------------------------------------------------------------------------------------------
export const FLY_SECONDS = 60;
export const FLY_START = VIEW_TIME - 24;
const FLY_KEYS = [
  [140, 34, 150, -28, -10, 58],  // high and wide: the whole sea, Fuji beyond
  [100, 20, 100, -27, -6, 56],
  [52, 4.5, 28, -27, 5, 58],     // descend to the establishing view
  [36, 2.4, 14, -19, 10, 46],    // the classic composition
  [36, 3.2, 0, -34, 10, 50],
  [50, 3.6, -24, -50, 13, 60],   // the fishermen in the trough
  [36, 4.5, -30, -55, 18, 54],
  [32, 4, -52, -70, 24, 58],     // beneath the claws
  [34, 6, -80, -92, 20, 58],     // along the hollow face
  [44, 5, -130, -130, 10, 58],
  [50, 12, -190, -160, -2, 60],  // out past the far shoulder, looking back down the tube
  [10, 26, -235, -200, -14, 60],
  [-40, 30, -150, -235, -16, 60], // over the white back, spray flying ahead
  [-60, 26, -40, -290, -12, 58],
  [-30, 16, 50, -335, -6, 54],   // round the seaward end
  [36, 2.4, 14, -379, 10, 46],   // and home to the classic view
];

/** Camera on the fly-through at u in 0..1. */
export function flyCamera(u, t) {
  const k = catmull(FLY_KEYS, smoothstep(0, 1, clamp(u, 0, 1)) * 0.35 + clamp(u, 0, 1) * 0.65);
  const p = waveToWorld(t, k[0], k[2]);
  return { pos: [p[0], k[1], p[1]], yaw: k[3] * RAD, pitch: k[4] * RAD, fov: k[5] * RAD };
}
