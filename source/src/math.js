// Small math helpers: scalars, vectors, column-major 4x4 matrices, hashing.

export const TAU = Math.PI * 2;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const mix = (a, b, t) => a + (b - a) * t;
export const saturate = (x) => clamp(x, 0, 1);
export function smoothstep(a, b, x) {
  const t = saturate((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}
/** Frame-rate independent exponential approach factor. */
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

/** Deterministic integer hash -> [0,1). Used for all world layout so every visit is identical. */
export function hash2i(i, j, k = 0) {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(j | 0, 0x165667b1) ^ Math.imul(k | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Seeded PRNG (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- vec3 (plain arrays) ----
export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm(a) {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
  lerp: (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)],
};

// ---- mat4, column-major Float32Array(16) ----
export const m4 = {
  identity() {
    const m = new Float32Array(16);
    m[0] = m[5] = m[10] = m[15] = 1;
    return m;
  },
  multiply(a, b, out = new Float32Array(16)) {
    for (let c = 0; c < 4; c++) {
      const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
      out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
      out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
  },
  /** Reversed-Z perspective with an infinite far plane (depth 1 at near, 0 at infinity). */
  perspective(fovY, aspect, near, out = new Float32Array(16)) {
    const f = 1 / Math.tan(fovY / 2);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[11] = -1;
    out[14] = near;
    return out;
  },
  /** View matrix from an orthonormal camera basis (right, up, forward) and position. */
  view(right, up, fwd, pos, out = new Float32Array(16)) {
    out[0] = right[0]; out[4] = right[1]; out[8] = right[2];
    out[1] = up[0]; out[5] = up[1]; out[9] = up[2];
    out[2] = -fwd[0]; out[6] = -fwd[1]; out[10] = -fwd[2];
    out[3] = 0; out[7] = 0; out[11] = 0;
    out[12] = -v3.dot(right, pos);
    out[13] = -v3.dot(up, pos);
    out[14] = v3.dot(fwd, pos);
    out[15] = 1;
    return out;
  },
  /** Rigid transform from basis vectors (columns x,y,z) and translation. */
  fromBasis(x, y, z, t, out = new Float32Array(16)) {
    out[0] = x[0]; out[1] = x[1]; out[2] = x[2]; out[3] = 0;
    out[4] = y[0]; out[5] = y[1]; out[6] = y[2]; out[7] = 0;
    out[8] = z[0]; out[9] = z[1]; out[10] = z[2]; out[11] = 0;
    out[12] = t[0]; out[13] = t[1]; out[14] = t[2]; out[15] = 1;
    return out;
  },
  transformPoint(m, p) {
    return [
      m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
      m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
      m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
    ];
  },
};

/** Camera basis from yaw (0 looks toward -Z, positive turns right toward +X), pitch and roll. */
export function cameraBasis(yaw, pitch, roll = 0) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const fwd = [sy * cp, sp, -cy * cp];
  let right = [cy, 0, sy];
  let up = v3.cross(right, fwd);
  if (roll) {
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const r2 = v3.add(v3.scale(right, cr), v3.scale(up, sr));
    up = v3.sub(v3.scale(up, cr), v3.scale(right, sr));
    right = r2;
  }
  return { right, up, fwd };
}

/** Catmull-Rom interpolation over an array of equally spaced keys (each an array of numbers). */
export function catmull(keys, u) {
  const n = keys.length;
  const x = clamp(u, 0, 1) * (n - 1);
  const i = Math.min(Math.floor(x), n - 2);
  const t = x - i;
  const p0 = keys[Math.max(i - 1, 0)], p1 = keys[i], p2 = keys[i + 1], p3 = keys[Math.min(i + 2, n - 1)];
  const out = new Array(p1.length);
  for (let k = 0; k < p1.length; k++) {
    const a = p0[k], b = p1[k], c = p2[k], d = p3[k];
    out[k] = 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  }
  return out;
}
