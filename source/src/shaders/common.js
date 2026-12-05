// WGSL shared by every pipeline: the frame uniforms, noise, the sea itself and its woodblock
// colouring. The wave functions mirror src/waves.js exactly.

export const GLOBALS_SIZE = 5472; // bytes, see struct Globals

export const common = /* wgsl */ `
const PI = 3.14159265;
const TAU = 6.2831853;
const NW = 8;

struct Hero {
  a: vec4f, // crest centre x (drifting frame), centre z, amplitude, half crest length
  b: vec4f, // back width, front width, curl angle, seed
  c: vec4f, // cell i, cell j, alive, crest bow
  d: vec4f, // boat nearness (waves relax to let it pass), boats sheltering, smooth crest 0..1, -
};

struct Globals {
  viewProj: mat4x4f,
  camPos: vec4f,   // xyz, time
  camRight: vec4f, // xyz, aspect
  camUp: vec4f,    // xyz, player boat speed
  camFwd: vec4f,   // xyz, tan(fovY/2)
  screen: vec4f,   // render width, height, 1/width, 1/height
  hero: vec4f,     // grid drift, cell size x, cell size z, visible count
  boat: vec4f,     // player boat rest x, z; centre of the polar sea grid x, z
  grid: vec4f,     // polar rings, columns per turn, ring scale a, ring scale b
  counts: vec4f,   // claws per wave, spray per wave, patch front length, quality
  light: vec4f,    // light direction, player boat heading
  pal: array<vec4f, 16>,
  waves: array<vec4f, 16>,
  heroes: array<Hero, 64>,
  visible: array<vec4f, 16>,
  env: vec4f,      // night, storm, lightning flash, rain
  sun: vec4f,      // azimuth, elevation, radius, strength
  moon: vec4f,     // azimuth, elevation, radius, strength
  misc: vec4f,     // lightning azimuth, lightning seed, swell scale, -
  shore: vec4f,    // the village: world x, z; how much swell reaches its lee; -
  crop: vec4f,     // a sub-rectangle of the camera's own picture fills the screen: offset xy, scale zw (NDC)
  hulls: array<vec4f, 18>, // the nearest boats, three each: (origin, way), (forward, phase), (right, -)
};
@group(0) @binding(0) var<uniform> G: Globals;
// the carved claw motifs (src/claws.js): silhouette, ice-blue shadow, key line, rim
@group(0) @binding(1) var clawTex: texture_2d_array<f32>;
@group(0) @binding(2) var clawSamp: sampler;
const ROOT_V = 0.16;

// Palette slots (pigments of the print).
const P_DEEP = 0;   // Prussian blue, darkest
const P_MID = 1;    // mid blue bands
const P_PALE = 2;   // pale blue-grey foam shadow
const P_FOAM = 3;   // unprinted paper white of the foam
const P_SKY = 4;    // cream sky
const P_DUSK = 5;   // grey bokashi near the horizon
const P_CLOUD = 6;  // pale cloud
const P_INK = 7;    // key-block outline
const P_FUJI = 8;   // mountain body
const P_WOOD = 9;   // boat timber
const P_WOOD2 = 10; // boat timber, rosy
const P_CLOTH = 11; // rowers' indigo cloth
const P_SKIN = 12;  // rowers' heads
const P_FAR = 13;   // distant sea
const P_SUN = 14;   // the sun's disc
const P_RED = 15;   // vermilion (torii, seals)

fn pal(i: i32) -> vec3f { return G.pal[i].rgb; }

// ---- hashing and noise (no trig, stable across GPUs) ----
fn hash11(x: f32) -> f32 {
  var p = fract(x * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}
fn hash21(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.x, p.y, p.x) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
fn hash22(p: vec2f) -> vec2f {
  var p3 = fract(vec3f(p.x, p.y, p.x) * vec3f(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
fn hash31(p: vec3f) -> f32 {
  var p3 = fract(p * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
             mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn fbm(p: vec2f) -> f32 {
  return 0.5 * vnoise(p) + 0.3 * vnoise(p * 2.03 + 17.1) + 0.2 * vnoise(p * 4.01 + 43.7);
}

// The lee of the coast (mirrors shelter() in src/shore.js): 1 at sea, G.shore.z in the cove.
fn shelter(p: vec2f) -> f32 {
  let lz = p.y - G.shore.y;
  let k = smoothstep(-480.0, -180.0, lz) * (1.0 - smoothstep(1500.0, 2100.0, lz)) * (1.0 - smoothstep(2800.0, 3800.0, abs(p.x - G.shore.x)));
  return 1.0 - (1.0 - G.shore.z) * k;
}

// ---- the swell: eight Gerstner waves. 'sp' is the local sample spacing; waves too short to be
// represented at that spacing fade out instead of aliasing. Returns (dx, height, dz). ----
fn swell(p: vec2f, t: f32, sp: f32) -> vec3f {
  var d = vec3f(0.0);
  for (var i = 0; i < NW; i++) {
    let w0 = G.waves[2 * i];
    let w1 = G.waves[2 * i + 1];
    let fade = clamp(w1.w / (sp * 3.0) - 1.0, 0.0, 1.0);
    if (fade <= 0.0) { continue; }
    let th = w0.z * dot(w0.xy, p) - w0.w * t + w1.z;
    let c = cos(th);
    let s = sin(th);
    d += fade * vec3f(w1.y * w0.x * c, w1.x * s, w1.y * w0.y * c);
  }
  return d * G.misc.z * shelter(p);
}

// The surface at a rest point and at two points e beyond it along x and z, worked out in one pass:
// a vertex needs all three for its normal.
struct Tri { o: vec3f, x: vec3f, z: vec3f };
fn swellTri(p: vec2f, t: f32, sp: f32, e: f32) -> Tri {
  var o = vec3f(0.0);
  var x = vec3f(0.0);
  var z = vec3f(0.0);
  for (var i = 0; i < NW; i++) {
    let w0 = G.waves[2 * i];
    let w1 = G.waves[2 * i + 1];
    let fade = clamp(w1.w / (sp * 3.0) - 1.0, 0.0, 1.0);
    if (fade <= 0.0) { continue; }
    let th = w0.z * dot(w0.xy, p) - w0.w * t + w1.z;
    let at = th + vec3f(0.0, w0.z * w0.x * e, w0.z * w0.y * e);
    let c = fade * cos(at);
    let s = fade * sin(at);
    let a = vec3f(w1.y * w0.x, w1.x, w1.y * w0.y);
    o += a * vec3f(c.x, s.x, c.x);
    x += a * vec3f(c.y, s.y, c.y);
    z += a * vec3f(c.z, s.z, c.z);
  }
  // (the lee of the coast changes over hundreds of metres: once is enough)
  let g = G.misc.z * shelter(p);
  return Tri(vec3f(p.x, 0.0, p.y) + o * g, vec3f(p.x + e, 0.0, p.y) + x * g, vec3f(p.x, 0.0, p.y + e) + z * g);
}

// ---- great waves ----
struct HeroQ { on: f32, s: f32, l: f32, slot: i32 };

fn crestOff(H: Hero, l: f32) -> f32 {
  let x = l / H.a.w;
  return H.c.w * x * x + 1.6 * sin(l * 0.09 + H.b.w * 40.0);
}

// Which great wave owns rest position p, and where p sits in its crest-local frame:
// s runs along the direction of travel (0 at the crest, positive ahead), l along the crest.
fn heroAt(p: vec2f) -> HeroQ {
  let xm = p.x - G.hero.x;
  let cj = floor(p.y / G.hero.z);
  let jj = i32(cj);
  let ci = floor(xm / G.hero.y - 0.5 * f32(jj & 1));
  let slot = (i32(ci) & 7) + 8 * (jj & 7);
  let H = G.heroes[slot];
  var q: HeroQ;
  q.slot = slot;
  q.on = H.c.z * step(abs(H.c.x - ci), 0.5) * step(abs(H.c.y - cj), 0.5);
  q.l = p.y - H.a.y;
  q.s = xm - H.a.x + crestOff(H, q.l);
  return q;
}

fn heroRelax(H: Hero, z: f32) -> f32 {
  return H.d.x * (1.0 - smoothstep(11.0, 30.0, abs(z - G.boat.y)));
}

// Un-curled height of a great wave: a shark fin with a long back and a steep face.
// Returns (height, local crest amplitude).
// (in two parts, since two of the three points a vertex is measured at lie on one line across the
// wave: what the crest is like at l, and then the profile at s)
fn heroLine(H: Hero, l: f32, relax: f32) -> vec2f { // (local crest amplitude, reach of the face)
  let x = 1.0 - abs(l) / H.a.w;
  if (x <= 0.0) { return vec2f(0.0, 1.0); }
  var env = smoothstep(0.0, select(0.64, 0.14, l > 0.0), x);
  let billow = 0.5 * sin(l * 0.052 + H.b.w * 23.0) * cos(l * 0.021 + H.b.w * 9.0)
    + 0.32 * sin(l * 0.115 - H.b.w * 13.0) + 0.18 * cos(l * 0.21 + H.b.w * 31.0);
  let crown = 1.0 + 0.11 * smoothstep(-0.25, 0.55, l / H.a.w) * smoothstep(0.0, 0.22, x);
  env *= crown * mix(0.78 + 0.24 * billow, 0.86 + 0.16 * billow, H.d.z);
  // (the near end of the crest does not run down to the sea as straight as a roof: it descends
  // in round billows)
  let u_ = l / H.a.w;
  env *= 1.0 + 0.085 * (sqrt(abs(sin(l * 0.52 + H.b.w * 17.0))) - 0.62) * smoothstep(0.76, 0.84, u_) * (1.0 - smoothstep(0.94, 1.0, u_));
  // (where it lies down for the boat its ridge goes in round humps: never a ruled line)
  if (relax > 0.0) {
    env *= 1.0 + relax * (0.25 * (sqrt(abs(sin(l * 0.2 + H.b.w * 11.0))) - 0.64) + 0.12 * (sqrt(abs(sin(l * 0.47 + H.b.w * 7.0))) - 0.64));
  }
  return vec2f(H.a.z * env * (1.0 - 0.45 * relax), mix(H.b.y, 34.0, relax));
}
fn heroProfile(H: Hero, s: f32, line: vec2f) -> vec2f {
  let aloc = line.x;
  let wf = line.y;
  var prof: f32;
  if (s < 0.0) {
    let b = clamp(1.0 + s / H.b.x, 0.0, 1.0);
    prof = mix(b * b * (3.0 - 2.0 * b), pow(b, 1.7), 0.85);
  } else {
    let f = clamp(1.0 - s / wf, 0.0, 1.0);
    let g = max(1.0 - s / (4.5 * H.b.y), 0.0); // a long concave toe sweeping out ahead of the face
    prof = 0.82 * f * f * (3.0 - 2.0 * f) + 0.18 * g * g * g;
  }
  let tr = clamp((s - wf * 0.6) / 26.0, 0.0, 1.0);
  let trough = sin(tr * PI);
  return vec2f(aloc * (prof - 0.1 * trough * trough), aloc);
}
fn heroBump(H: Hero, s: f32, l: f32, relax: f32) -> vec2f { return heroProfile(H, s, heroLine(H, l, relax)); }

// Semicircular ukiyo-e C-scallops along a foam line: 0 in the cusps, 1 at each rounded lobe peak.
// the rowing stroke at s (0..1): how far a blade stands fore and aft of its rest (x, metres, bow
// positive) and how far it is lifted (y). It drives aft through the water until 0.62, then
// comes forward again high and quick.
fn oarSweep(s: f32) -> vec2f {
  if (s < 0.62) { let u = s / 0.62; return vec2f(0.55 * cos(3.14159265 * u), -0.14 * sin(3.14159265 * u)); }
  let u = (s - 0.62) / 0.38;
  return vec2f(-0.55 * cos(3.14159265 * u), 0.55 * sin(3.14159265 * u));
}

fn scallop(z: f32, P: f32, seed: f32) -> f32 {
  let c = floor(z / P);
  let h = hash22(vec2f(c, seed));
  let x = (fract(z / P) - 0.5) * 2.0;
  return mix(0.32, 1.0, h.x) * sqrt(max(1.0 - x * x, 0.0));
}

// metres out to sea from the waterline (mirrors shoreLine in src/shore.js)
fn offshore(p: vec2f) -> f32 {
  let lx = p.x - G.shore.x;
  let a = lx / 250.0;
  let b = (lx - 400.0) / 120.0;
  let c = (lx + 420.0) / 135.0;
  let ends = max(abs(lx) - 2300.0, 0.0) / 700.0;
  let line = 120.0 * exp(-a * a) - 170.0 * exp(-b * b) - 140.0 * exp(-c * c)
    + 30.0 * sin(lx * 0.0023 + 1.0) + 18.0 * sin(lx * 0.0061 + 2.0) + 650.0 * ends * ends;
  return line - (p.y - G.shore.y);
}

// A broad sheet of surf is never left blank: a second sheet lies in it in ice blue behind its own
// scalloped edge, with a thread drawn above it and round holes let through, all running with the
// shore (water and sand print it alike, so it crosses the waterline unbroken).
fn surfCut(p: vec2f, off: f32, aa: f32) -> f32 {
  let fade = 1.0 - smoothstep(0.35, 0.9, aa);
  if (fade <= 0.0) { return 0.0; }
  let x = p.x + 5.5 * (vnoise(p * 0.047 + 31.0) - 0.5) + 1.9 * (vnoise(p * 0.16 + 9.0) - 0.5);
  let drift = 0.45 * sin(G.camPos.w * 0.55 + p.x * 0.041 + 1.3);
  let a = off - drift + 0.4 - 1.5 * scallop(x + 2.3, 5.1, 121.0) - 0.55 * scallop(x + 0.4, 1.7, 123.0) + 2.4 * (vnoise(p * 0.07 + 4.0) - 0.5);
  let wide = 1.1 + 1.7 * smoothstep(0.34, 0.68, vnoise(vec2f(x * 0.13, 6.0)));
  let band = min(a, wide - a);
  let b = off - 0.7 * drift + 3.3 - 0.95 * scallop(x + 1.1, 2.9, 125.0) + 2.8 * (vnoise(p * 0.09 + 14.0) - 0.5);
  let thread_ = 0.24 * smoothstep(0.4, 0.66, vnoise(vec2f(x * 0.21, 12.0))) - 0.03 - abs(b);
  // (where it lies broad, a scalloped cream thread parts it, so it too is cut and not filled)
  let part = abs(a - 0.55 * wide + 0.5 * scallop(x + 0.8, 1.9, 129.0) - 0.25) - 0.11 + 0.3 * (1.0 - smoothstep(1.4, 1.9, wide));
  // (drops of ice blue gathered in clusters about the sheet, never sown evenly)
  let g = vec2f(x * 1.05, (off + 0.7 * scallop(x, 3.0, 127.0)) * 1.4);
  let h = hash22(floor(g) + 41.0);
  let clump = smoothstep(0.4, 0.62, vnoise(vec2f(x * 0.27, 33.0))) * (1.0 - smoothstep(0.5, 2.0, abs(a + 0.7)));
  let drops = (select(-0.4, (0.12 + 0.24 * h.y * h.y) * clump, h.x > 0.55) - length(fract(g) - 0.3 - 0.4 * hash22(floor(g) + 7.0))) * 0.75;
  return clamp(0.5 + max(max(min(band, part), thread_), drops) / aa, 0.0, 1.0) * fade;
}


// Where the cream ends on a great wave. The surface paints these lines and the claws hang from
// them, so both read them here. crestU is -1..1 along the crest, curl01 is curlAmount / 3.
// share is the crest's own height here as a fraction of the whole wave's: along the left shoulder,
// where the crest comes down toward its seaward end, the cream is measured against that height, so
// the cap keeps its depth right along the slope, as it does on the sheet.
fn shoulderW(crestU: f32) -> f32 { return smoothstep(0.2, 0.56, crestU); }
fn crestTop(crestU: f32, share: f32) -> f32 { return mix(1.0, clamp((share - BEND_BASE) / (1.0 - BEND_BASE), 0.2, 1.0), shoulderW(crestU)); }
fn faceReach(crestU: f32, share: f32) -> f32 { // in tb (share may be roughened by the caller)
  let r = mix(0.85, 0.74, smoothstep(0.05, 0.75, crestU)) * mix(1.0, 0.86 * crestTop(crestU, share), shoulderW(crestU));
  // (and where the shoulder runs out into the sea the cap lifts clean away)
  return r + shoulderW(crestU) * (1.0 - smoothstep(0.1, 0.32, share)) * 0.85;
}
fn faceDepth(curl01: f32) -> f32 { return 0.48 * (0.38 + 0.62 * curl01); }
fn faceScale(crestU: f32, share: f32) -> f32 { return max(crestTop(crestU, share), 0.68); }
fn faceRag(p: vec2f) -> f32 {
  let broken = (vnoise(vec2f(p.y * 0.034, p.x * 0.018) + 4.7) - 0.5) * 0.95
    + (vnoise(vec2f(p.y * 0.095, p.x * 0.05) + 9.2) - 0.5) * 0.42;
  return broken * 0.34 - 0.24 * scallop(p.y, 9.4, 2.0) - 0.12 * scallop(p.y + 2.3, 3.9, 9.0);
}
fn backReach(crestU: f32) -> f32 { return mix(0.68, 0.47, smoothstep(-0.15, 0.65, crestU)); } // in height 0..1
fn backNoise(p: vec2f) -> f32 { return (vnoise(p * vec2f(0.06, 0.13)) - 0.5) * 0.18; }
fn backRag(p: vec2f) -> f32 { return -0.42 * scallop(p.y + 2.0, 11.2, 4.0) - 0.24 * (vnoise(p * 0.038 + 2.1) - 0.5); }
fn foamBreath(p: vec2f) -> f32 { return 0.05 * sin(G.camPos.w * 0.7 + p.y * 0.4); }
// how far the cream's edges draw back toward the crest where a wave has eased for the boat (the
// claws that hang from them go with them)
fn easeDraw(relax: f32) -> f32 { return smoothstep(0.3, 0.85, relax) * 3.0; }
// A second line breaks half way down the left shoulder of a great wave, in patches: the lower
// tiers of foam in the print. midPatch is its strength here, midLine its height (as a share of
// the crest's own height there, so it runs across the shoulder as that falls away).
fn midPatch(z: f32, crestU: f32, share: f32) -> f32 {
  return mix(0.34, 1.0, smoothstep(0.34, 0.56, vnoise(vec2f(z * 0.17, 13.7)))) * smoothstep(0.55, 0.72, crestU)
    * smoothstep(0.995, 0.93, crestU) * smoothstep(0.26, 0.48, share);
}
fn midLine(z: f32) -> f32 { return 0.25 + 0.16 * (vnoise(vec2f(z * 0.071, 4.1)) - 0.5) + 0.05 * sin(z * 0.21); }

// How strongly the crest curls at lateral position l: breaking sections travel along the crest
// with organic multi-scale undulation so the upper barrel skyline billows naturally.
fn curlAmount(H: Hero, l: f32, relax: f32) -> f32 {
  let peel = 0.76 + 0.17 * sin(l * 0.047 - G.camPos.w * 0.33 + H.b.w * 17.0)
    + 0.09 * sin(l * 0.115 + H.b.w * 11.0) + 0.05 * cos(l * 0.23 - H.b.w * 29.0);
  // (where the wave eases for the boat it still curls a little: an eased wave is a gentler wave,
  // not a blunt one)
  return H.b.z * peel * (1.0 - 0.72 * relax);
}

const BEND_BASE = 0.05;  // fraction of the amplitude below which the wave is not bent
fn bendAngle(curl: f32, t: f32) -> f32 { return curl * (0.06 * t + 0.94 * pow(t, 2.2)); }

// Bend the fin forward into a curl. The fin is treated as a beam standing on the wave: its spine
// (above s = 0) is rolled over with a bend angle that grows toward the tip, and the water on
// either side is carried around the spine. Returns (forward shift, bent height, t, bend angle),
// where t in 0..1 is how far up the bent part this point sits.
fn heroBend(H: Hero, s: f32, hh: f32, curl: f32) -> vec4f {
  let A = max(H.a.z, 0.01);
  let h0 = BEND_BASE * A;
  let amax = (1.0 - BEND_BASE) * A;
  let t = clamp((hh - h0) / amax, 0.0, 1.0);
  if (t <= 0.0 || curl <= 0.001) { return vec4f(0.0, hh, t, 0.0); }
  var c = vec2f(0.0);
  let dt = t / 8.0;
  for (var i = 0; i < 8; i++) {
    let ph = bendAngle(curl, (f32(i) + 0.5) * dt);
    c += vec2f(sin(ph), cos(ph));
  }
  c *= dt * amax;
  let phi = bendAngle(curl, t);
  let lever = A * mix(0.095, 0.028, t * t);
  let de = lever * tanh((s - 0.35) / max(lever, 0.2));
  return vec4f(c.x + de * (cos(phi) - 1.0), h0 + c.y - de * sin(phi), t, phi);
}

fn archWave(H: Hero, l: f32) -> f32 {
  return (0.52 * sin(l * 0.082 + H.b.w * 19.0) + 0.32 * sin(l * 0.185 - H.b.w * 7.0)
    + 0.20 * cos(l * 0.35 + H.b.w * 31.0)) * H.a.z * 0.072;
}

// Full surface position for rest point p, great-wave curl included.
struct SurfPt { pos: vec3f, t: f32, phi: f32, foam: f32 };
fn surfaceCurled(p: vec2f, sp: f32) -> SurfPt {
  let sw = swell(p, G.camPos.w, sp);
  var o: SurfPt;
  o.pos = vec3f(p.x + sw.x, sw.y, p.y + sw.z);
  let q = heroAt(p);
  if (q.on > 0.5) {
    let H = G.heroes[q.slot];
    let relax = heroRelax(H, p.y);
    let hb = heroBump(H, q.s, q.l, relax);
    let bd = heroBend(H, q.s, hb.x, curlAmount(H, q.l, relax));
    // Organic upper-arch crest undulation (t^2 weighted: zero effect on lower faces where boats ride,
    // turns the cylindrical arch skyline into rolling asymmetric Hokusai billows).
    let archWob = archWave(H, q.l) * bd.z * bd.z * (1.0 - relax);
    o.pos.x += bd.x + archWob * 0.35;
    o.pos.y += bd.y + archWob;
    o.t = bd.z;
    o.phi = bd.w;
  }
  return o;
}

// surfaceCurled at p, p + (e, 0) and p + (0, e). The roll of the curl is summed once, at p; the
// other two points are carried on from it by the short step up the wave that parts them.
fn surfaceCurledTri(p: vec2f, sp: f32, e: f32) -> Tri {
  var o = swellTri(p, G.camPos.w, sp, e);
  let q = heroAt(p);
  if (q.on < 0.5) { return o; }
  let H = G.heroes[q.slot];
  let A = max(H.a.z, 0.01);
  let amax = (1.0 - BEND_BASE) * A;
  let relax = heroRelax(H, p.y);
  let relaxZ = heroRelax(H, p.y + e);
  let lz = q.l + e;
  let s = vec3f(q.s, q.s + e, q.s + crestOff(H, lz) - crestOff(H, q.l));
  let line = heroLine(H, q.l, relax);
  let lineZ = heroLine(H, lz, relaxZ);
  let hh = vec3f(heroProfile(H, s.x, line).x, heroProfile(H, s.y, line).x, heroProfile(H, s.z, lineZ).x);
  let curl = curlAmount(H, q.l, relax);
  let curlZ = curlAmount(H, lz, relaxZ);
  let t = clamp((hh - vec3f(BEND_BASE * A)) / amax, vec3f(0.0), vec3f(1.0));
  var c = vec4f(0.0); // the spine summed to t.x, for the curl here and the curl at p + (0, e)
  if (t.x > 0.0) {
    let dt = t.x / 8.0;
    for (var i = 0; i < 8; i++) {
      let g = bendAngle(1.0, (f32(i) + 0.5) * dt);
      let ph = vec2f(curl, curlZ) * g;
      c += vec4f(sin(ph.x), cos(ph.x), sin(ph.y), cos(ph.y));
    }
    c *= dt * amax;
  }
  let wo = archWave(H, q.l);
  let a = bentPoint(H, s.x, hh.x, t.x, t.x, curl, c.xy);
  let b = bentPoint(H, s.y, hh.y, t.y, t.x, curl, c.xy);
  let d = bentPoint(H, s.z, hh.z, t.z, t.x, curlZ, c.zw);
  let wa = wo * a.z * a.z * (1.0 - relax);
  let wb = wo * b.z * b.z * (1.0 - relax);
  let wd = archWave(H, lz) * d.z * d.z * (1.0 - relaxZ);
  o.o += vec3f(a.x + wa * 0.35, a.y + wa, 0.0);
  o.x += vec3f(b.x + wb * 0.35, b.y + wb, 0.0);
  o.z += vec3f(d.x + wd * 0.35, d.y + wd, 0.0);
  return o;
}
// (forward shift, bent height, t) of a point t up the bent part, given the spine c summed to t0
fn bentPoint(H: Hero, s: f32, hh: f32, t: f32, t0: f32, curl: f32, c0: vec2f) -> vec3f {
  if (t <= 0.0 || curl <= 0.001) { return vec3f(0.0, hh, t); }
  let A = max(H.a.z, 0.01);
  let mid = bendAngle(curl, 0.5 * (t0 + t));
  let c = c0 + (t - t0) * (1.0 - BEND_BASE) * A * vec2f(sin(mid), cos(mid));
  let phi = bendAngle(curl, t);
  let lever = A * mix(0.095, 0.028, t * t);
  let de = lever * tanh((s - 0.35) / max(lever, 0.2));
  return vec3f(c.x + de * (cos(phi) - 1.0), BEND_BASE * A + c.y - de * sin(phi), t);
}

// surfaceFlat at p, p + (e, 0) and p + (0, e).
fn surfaceFlatTri(p: vec2f, sp: f32, e: f32) -> Tri {
  var o = swellTri(p, G.camPos.w, sp, e);
  let q = heroAt(p);
  if (q.on < 0.5) { return o; }
  let H = G.heroes[q.slot];
  let lz = q.l + e;
  let line = heroLine(H, q.l, heroRelax(H, p.y));
  o.o.y += heroProfile(H, q.s, line).x;
  o.x.y += heroProfile(H, q.s + e, line).x;
  o.z.y += heroProfile(H, q.s + crestOff(H, lz) - crestOff(H, q.l), heroLine(H, lz, heroRelax(H, p.y + e))).x;
  return o;
}

// Surface position without the curl (what the open-sea mesh draws).
fn surfaceFlat(p: vec2f, sp: f32) -> vec3f {
  let sw = swell(p, G.camPos.w, sp);
  var pos = vec3f(p.x + sw.x, sw.y, p.y + sw.z);
  let q = heroAt(p);
  if (q.on > 0.5) {
    let H = G.heroes[q.slot];
    pos.y += heroBump(H, q.s, q.l, heroRelax(H, p.y)).x;
  }
  return pos;
}

fn octEncode(n: vec3f) -> vec2f {
  let m = n / (abs(n.x) + abs(n.y) + abs(n.z));
  if (m.y >= 0.0) { return m.xz; }
  return (1.0 - abs(m.zx)) * vec2f(select(-1.0, 1.0, m.x >= 0.0), select(-1.0, 1.0, m.z >= 0.0));
}

struct FragOut {
  @location(0) color: vec4f,
  @location(1) aux: vec4f, // view distance, region id, normal (octahedral)
};
fn fragOut(col: vec3f, id: f32, wpos: vec3f, n: vec3f) -> FragOut {
  var o: FragOut;
  o.color = vec4f(col, 1.0);
  o.aux = vec4f(distance(wpos, G.camPos.xyz), id, octEncode(n));
  return o;
}

// Region ids written for the ink pass: a line is drawn wherever the id changes.
const ID_SKY = 0.0;
const ID_FUJI = 0.12;
const ID_SNOW = 0.2;
const ID_WATER = 0.34;
const ID_PALE = 0.46;
const ID_FOAM = 0.56;
const ID_BOAT = 0.7;

// Keeps the sea out of the nearest hulls. She sits low enough that a following swell would stand
// up through her deck, higher than the lid over her can hide: so the water's own vertices are
// pressed down under the lid. (Mirrors halfBeam and sheerY in meshes.js.)
fn bailed(pos: vec3f) -> vec3f {
  var w = pos;
  let n = min(i32(G.misc.w), 3);
  for (var i = 0; i < n; i++) {
    let rel = w - G.hulls[3 * i].xyz;
    if (dot(rel, rel) > 64.0) { continue; }
    let F = G.hulls[3 * i + 1].xyz;
    let Rn = normalize(G.hulls[3 * i + 2].xyz);
    let U = cross(Rn, F);
    let u = dot(rel, F) / 12.6 + 0.5;
    if (u <= 0.0 || u >= 0.93) { continue; }
    let b = 1.22 * select(1.0 - pow(max(u - 0.4, 0.0) / 0.6, 2.3), mix(0.6, 1.0, smoothstep(0.0, 0.4, u)), u < 0.4);
    let sheer = 0.8 + 1.55 * pow(max(u - 0.52, 0.0) / 0.48, 2.1) + 0.2 * (1.0 - smoothstep(0.0, 0.3, u));
    let inside = (1.0 - smoothstep(b - 0.2, b - 0.05, abs(dot(rel, Rn)))) * smoothstep(0.0, 0.03, u) * (1.0 - smoothstep(0.89, 0.93, u));
    // (only down to just under the lid, which hides whatever lies below it: pressed to the
    // bilge, the sea just within the planks cut the hull in a row of saw teeth)
    w -= U * max(dot(rel, U) - sheer + 0.16, 0.0) * inside;
  }
  return w;
}
`;

// ---------------------------------------------------------------------------------------------
// Woodblock water: flat pigments chosen from where a point sits on its wave.
// ---------------------------------------------------------------------------------------------
export const water = /* wgsl */ `
// Coverage of 'x < edge' filtered over a footprint w.
fn below(edge: f32, x: f32, w: f32) -> f32 {
  return 1.0 - smoothstep(edge - w, edge + w, x);
}

// Single pass of non-wrapping, organically hooked Hokusai claws (curved sickle talons with plump
// scalloped roots and rounded hooked tips — never straight angular shards or flat ovals).
fn fringeOne(z: f32, dd: f32, P: f32, bend: f32, seed: f32, L: f32, shiftX: f32) -> f32 {
  let c = floor(z / P);
  let h = hash22(vec2f(c, seed));
  // Strong asymmetric length clustering so tall hooked claw groups alternate with deep blue arches
  let len = L * mix(0.32, 1.20, h.x * h.x * 0.5 + h.x * 0.5);
  let v = dd / len;
  let vv = clamp(v, 0.0, 1.25);
  let dir = select(-1.0, 1.0, fract(h.x * 5.7 + h.y) > 0.25) * sign(bend);
  let u0 = (fract(z / P) - 0.5) * 2.0 + shiftX;
  // Graceful C-hooked Hokusai talon curve accelerating into the curling tip
  let x = u0 - dir * abs(bend) * (0.72 + 0.54 * h.y) * vv * vv;
  let halfW = 0.56 * sqrt(max(1.0 - clamp(v, 0.0, 1.0) * 0.94, 0.0));
  let mainClaw = select(-1.0, halfW - abs(x), v < 1.02);
  // Curved side talon bud hooking outward along the arc
  let sv = (v - (0.30 + 0.16 * h.y)) / 0.36;
  let svc = clamp(sv, 0.0, 1.0);
  let sx = x - dir * (0.28 + 0.38 * svc * svc);
  let sHalf = 0.26 * sqrt(max(1.0 - svc, 0.0));
  let spur = select(-1.0, sHalf - abs(sx), h.x > 0.26 && sv > 0.0 && sv < 1.0);
  return min(max(mainClaw, spur) * len * 0.64, 1.04 * len - dd);
}

fn fringeS(z: f32, dd: f32, P: f32, bend: f32, seed: f32, fd: f32, L: f32, shiftX: f32) -> f32 {
  // Two half-staggered rows let hooked talons curve freely past cell centres with zero clipping
  let a = fringeOne(z, dd, P, bend, seed, L, shiftX);
  let b = fringeOne(z + P * 0.5, dd + 0.04 * L, P, bend * 0.82, seed + 19.0, L * 0.76, shiftX);
  let claw = max(a, b);
  return mix(0.22 * L - dd, select(claw, max(claw, -dd), dd < 0.0), fd);
}

fn fringe(z: f32, dd: f32, P: f32, bend: f32, seed: f32, fd: f32, L: f32) -> f32 {
  return fringeS(z, dd, P, bend, seed, fd, L, 0.0);
}

// ---------------------------------------------------------------------------------------------
// What a hull does to the water, for the boats nearest the eye. The water is marked in each
// boat's own measure (x toward the bow, z to starboard, y 0 at her waterline), so the marks lie
// on whatever slope she is riding: a dark indigo shadow under her and to her lee, a collar of
// two-tone foam that churns along the planks, the bow's moustache and the wake drawn out
// astern in inked ribbons, and a pocket where each blade bites.
// ---------------------------------------------------------------------------------------------
const WATERLINE = 0.44; // height of the water above the keel (mirrors DRAFT in boat.js)
fn hullHalf(x: f32) -> f32 {
  let u = clamp(x / 12.6 + 0.5, 0.0, 1.0);
  let a = mix(0.6, 1.0, smoothstep(0.0, 0.4, u));
  let b = 1.0 - pow(max(u - 0.4, 0.0) / 0.6, 2.3);
  return 1.06 * select(b, a, u < 0.4);
}
// distance outside the waterline plan (negative inside)
fn hullDist(x: f32, z: f32) -> f32 {
  let ex = max(max(-6.2 - x, x - 5.35), 0.0);
  let ez = abs(z) - hullHalf(x);
  if (ex > 0.0) { return length(vec2f(ex, max(ez, 0.0))); }
  return ez;
}

struct Hull { shade: f32, calm: f32, clear: f32, foam: f32, pale: f32 };

// one of a train of curling foam strokes: t counts strokes along the water, q is metres off the
// train's line; each swells from nothing, then thins to a tip that hooks away by curl metres
fn wakeClaw(t: f32, q: f32, thick: f32, curl: f32) -> f32 {
  let k = fract(t);
  let body = thick * sqrt(k) * (1.0 - k) * 2.6;
  let ends = smoothstep(0.0, 0.07, k) * (1.0 - smoothstep(0.93, 1.0, k));
  let side = q - curl * k * k * k;
  // (its outer edge is torn into small points that trail aft)
  let tk = fract(t * 4.0 + 0.3 * sin(t * 2.0));
  let tooth = (1.0 - tk) * (1.0 - tk) * smoothstep(0.0, 0.16, tk) * body * 1.1 * smoothstep(-0.05, 0.12, side);
  return body + tooth - abs(side) - 0.035 - 2.0 * (1.0 - ends);
}

fn hullMarks(wpos: vec3f, dist: f32) -> Hull {
  // metres under one pixel there: a stroke too fine to hold white between its two key lines
  // prints as a black scratch, so such strokes are left off the block
  let px = dist / 920.0;
  let hair = 2.0 * smoothstep(0.022, 0.038, px);
  var m = Hull(0.0, -2.5, 0.0, -2.5, -2.5);
  let time = G.camPos.w;
  let count = i32(G.misc.w);
  for (var i = 0; i < count; i++) {
    let P = G.hulls[3 * i];
    let rel = wpos - P.xyz;
    if (dot(rel.xz, rel.xz) > 484.0) { continue; }
    let F = G.hulls[3 * i + 1];
    let R = G.hulls[3 * i + 2];
    let amp = length(R.xyz) - 1.0; // (how hard her crew are rowing rides on the side vector's length)
    let Rn = R.xyz / (1.0 + amp);
    let U = cross(Rn, F.xyz);
    let x = dot(rel, F.xyz);
    let z = dot(rel, Rn);
    // (nothing she does reaches outside the spread of her own wake)
    if (x > 8.5 || abs(z) > 5.8 + 0.42 * max(-x, 0.0)) { continue; }
    let y = dot(rel, U) - WATERLINE;
    // (astern the water may stand well above her plank line, where she lies down a wave's face,
    // and the wake still has to follow it up)
    let astern = smoothstep(-4.8, -7.2, x);
    let near = (1.0 - smoothstep(1.1 + 3.9 * astern, 2.4 + 5.2 * astern, y)) * (1.0 - smoothstep(0.8, 1.9, -y));
    // how far water astern has travelled from her counter, climbing included
    let climb = max(y - 0.7, 0.0) * astern;
    if (near <= 0.0) { continue; }
    let way = P.w;
    let d = hullDist(x, z);
    m.clear = max(m.clear, (1.0 - smoothstep(3.0, 6.5, d)) * near);
    // (each mark is worked out only within its own reach: along her planks, in the two combs at
    // her bow, down her wake and where the blades bite; anywhere else every one prints as nothing)
    let back = 5.4 - x;
    let aft = -5.9 - x + 0.85 * climb;
    let len = 5.0 + 10.0 * way;
    let planks = d < 3.2;
    let atBow = way >= 0.06 && back > 0.0 && back < 11.5 && abs(z) < 0.42 * back + 3.6;
    let atWake = way >= 0.06 && aft > -0.5 && aft < len && abs(z) < 0.27 * max(aft, 0.0) + 3.3;
    let atOar = amp > 0.02 && x > -7.2 && x < 3.8 && abs(abs(z) - 3.05) < 1.15;
    if (!(planks || atBow || atWake || atOar)) { continue; }
    let n = vnoise(wpos.xz * vec2f(0.9, 1.1) + vec2f(time * 0.5, 0.0)) - 0.5;

    // her shadow, thrown down and to the lee: one continuous dark shape, never ruled
    // (hull marks are drawn from above: where the face stands high over her counter they must
    // stop, or they are drawn up it into a flag of blank paper and a smear of shadow)
    // (held on a great face, the same all along her: nothing of the collar or shadow stands up it)
    let over = smoothstep(0.75, 1.35, y + 0.5 * n) * max(smoothstep(-3.6, -5.4, x), clamp(-R.w, 0.0, 1.0));
    if (planks) {
      let off = -normalize(G.light.xz) * 0.85;
      let sd = hullDist(x - dot(off, F.xz), z - dot(off, R.xz));
      let shade = max(1.0 - smoothstep(0.42, 0.55, sd + 0.34 * n), 1.0 - smoothstep(0.2, 0.34, d + 0.3 * n));
      m.shade = max(m.shade, shade * smoothstep(0.3, 0.62, near + 0.3 * n) * step(over, 0.5)); // (cut, not airbrushed)
      let calm = 0.55 + 0.85 * scallop(x + F.w + time * 1.6 * way, 2.3, 97.0) + 0.45 * n - d;
      m.calm = max(m.calm, mix(-2.5, calm, near) - 5.0 * over);
    }

    let drift = time * (0.9 + 3.6 * way) + F.w;
    var foam = -2.5;
    var pale = -2.5;
    if (way < 0.06) {
      // at rest the water only laps her
      // (only along the planks that are wet: forward her stem lifts clear, and a ring carried on
      // round it lay under the overhang as a hard white chevron)
      if (d > -0.25) {
        pale = 0.07 + 0.06 * scallop(x + 0.35 * sin(time * 1.3 + F.w), 0.9, 73.0) - d - 1.6 * smoothstep(2.7, 3.5, x);
        foam = pale - 0.1;
      }
    } else {
      if (planks) {
        // the collar: lobes heaped along the planks, each drawn out aft into a little hook
        let lob = 0.62 * scallop(x + drift, 1.35, 61.0) + 0.38 * scallop(x + drift * 0.8 + 0.4, 0.55, 67.0);
        let ends = smoothstep(-7.3, -6.3, x) * (1.0 - smoothstep(5.7, 6.6, x));
        // heaviest where she cuts in and where the water closes behind her
        let heavy = 0.75 + 0.8 * exp(-pow((x - 4.4) / 1.3, 2.0)) + 0.35 * (1.0 - smoothstep(-6.4, -3.6, x));
        let hk = fract((x + drift) / 0.85);
        let hook = (1.0 - hk) * (1.0 - hk) * smoothstep(0.0, 0.09, hk) * 0.42 * scallop(x + drift, 2.7, 69.0);
        let width = (0.07 + way * heavy * (0.04 + 0.32 * lob + 0.7 * hook)) * ends;
        // its outer edge is torn into points that trail aft
        let tk = fract((x + drift) * 1.9 + 0.22 * n);
        let tooth = (1.0 - tk) * (1.0 - tk) * smoothstep(0.0, 0.14, tk) * 0.34 * way * heavy * ends * smoothstep(0.04, 0.2, d);
        foam = width + tooth - d + 0.2 * n - 2.0 * (1.0 - ends);
        // ice-blue spreads wider than the white, so the collar is printed in two tones
        pale = foam + 0.12 + way * 0.44 * scallop(x + drift * 0.7, 0.85, 71.0) * ends;
        // (where it heaps up broad, curved cuts run through the white and leave it ice-blue)
        let carve = abs(fract((x + drift) * 1.05 - 1.9 * d - 0.35 * n) - 0.5) * 0.95 - 0.12 + 0.34 * (1.0 - smoothstep(0.08, 0.34, d));
        // and the blue shows through it in torn holes: lace, never a slab
        let lace = (0.6 - vnoise(vec2f((x + drift) * 2.7, z * 3.1 + 11.0))) * 0.9 + 0.3 * (1.0 - smoothstep(0.08, 0.26, d));
        foam = min(foam, min(carve, lace));
        pale = min(pale, lace + 0.17);
        // a ring along the planks only: should she stand clear of the face, what shows under her
        // is her shadow, never a white footprint
        foam = min(foam, d + 0.24);
        pale = min(pale, d + 0.44);
        // (close under the helm's eye a broad collar prints as a slab of blank paper: there it is
        // combed into threads that run aft along her, each torn short, dark water between them,
        // and only a narrow lip against her planks stays whole)
        let nighE = 1.0 - smoothstep(6.0, 13.0, dist);
        if (nighE > 0.0) {
          let thread_ = abs(fract(d * 3.3 + 0.55 * n + 0.2 * sin((x + drift) * 1.9)) - 0.5) * 0.3;
          let torn_ = abs(fract((x + drift) * 0.58 + 2.1 * d + 0.3 * n) - 0.5) - 0.07;
          let lip_ = min(0.05 + 0.08 * n - d, d + 0.09);
          foam = mix(foam, min(foam, max(min(0.05 - thread_, torn_), lip_)), nighE);
          pale = mix(pale, min(pale, max(min(0.1 - thread_, torn_ + 0.04), lip_ + 0.07)), nighE);
        }
        foam -= 2.5 * over;
        pale -= 2.5 * over;
      }
      let side = select(1.0, 0.0, z < 0.0);

      // the bow wave: two combs of curling foam peeling off the stem and spreading aft
      if (atBow) {
        let age = back / 11.5;
        let line = hullHalf(4.6) * smoothstep(-0.3, 2.0, back) + 0.3 + 0.42 * back;
        let q = abs(z) - line - 0.3 * n;
        let run = back - drift * 1.15 + side * 1.1;
        let claw = wakeClaw(run / 1.7, q, (0.27 - 0.17 * age) * way, 0.62) - 2.0 * smoothstep(0.82, 1.0, age) - 2.0 * (1.0 - smoothstep(0.0, 0.5, back));
        var clawF = claw - 0.02;
        var clawP = claw + 0.13 * (1.0 - 0.6 * age);
        // (close by, the long stroke is seen almost end on and reads as a lath laid on the water:
        // there it gives way to short curling heads, one after another, smaller ones outside them)
        let nighB = 1.0 - smoothstep(9.0, 18.0, dist);
        if (nighB > 0.0) {
          let curls = max(wakeClaw(run / 0.78, q - 0.02, (0.3 - 0.15 * age) * way, 0.52),
            wakeClaw((run + 0.41) / 0.58, q - 0.34 - 0.12 * n, (0.17 - 0.09 * age) * way, 0.34))
            - 2.0 * smoothstep(0.82, 1.0, age) - 2.0 * (1.0 - smoothstep(0.0, 0.5, back));
          clawF = mix(clawF, curls - 0.015, nighB);
          clawP = mix(clawP, curls + 0.08, nighB);
        }
        foam = max(foam, clawF);
        pale = max(pale, clawP);
        // a finer pale one inside it
        let fine = wakeClaw((back - drift * 1.35 + side * 0.6) / 1.5, abs(z) - line * 0.6 - 0.62 - 0.24 * n, (0.13 - 0.08 * age) * way, 0.34);
        pale = max(pale, fine + 0.02 - 2.0 * (1.0 - smoothstep(2.2, 3.8, back)) - 2.0 * smoothstep(0.7, 0.9, age) - hair);
        // and spray flung off the outer edge
        if (q > 0.15 && q < 2.1) {
          let g = vec2f(run * 1.5, q * 1.9);
          let h = hash22(floor(g) + vec2f(17.0, side * 31.0));
          let r = (0.12 + 0.2 * h.y) * way * (1.0 - age) * (1.0 - q / 2.3);
          if (h.x > 0.64 && r > 0.07) {
            let dot_ = (r - length(fract(g) - 0.3 - 0.4 * hash22(floor(g) + 5.0))) * 0.55
              - (1.0 - smoothstep(0.15, 0.4, q)) - smoothstep(1.8, 2.1, q) - (1.0 - smoothstep(0.3, 0.9, back));
            foam = max(foam, dot_ - 0.01);
            pale = max(pale, dot_ + 0.03);
          }
        }
      }
      // the wake: torn white water close under the stern, then two trains of curls drawn out astern
      if (atWake) {
        let a = max(aft, 0.0);
        let age = a / len;
        let run = a - drift * 1.1;
        let reach = 2.4 + 3.6 * way;
        let tear = vnoise(vec2f(run * 1.7, z * 2.5 + 7.0));
        // (it snakes a little and is never the same on both hands)
        let zw = z + 0.2 * sin(a * 1.8 - drift * 0.7) + 0.12 * n;
        let churn = 0.8 * way * (1.0 - a / reach) - abs(zw) * 1.3 + 0.62 * (scallop(run + 0.9 * zw, 1.05, 89.0) - 0.5)
          + 0.36 * (scallop(run - zw * 1.5 + 0.3, 0.62, 93.0) - 0.5) + 0.35 * n
          - 0.85 * smoothstep(0.54, 0.7, tear) * smoothstep(0.1, 1.4, a) - 2.0 * smoothstep(0.78, 1.0, a / reach)
          - 2.0 * (1.0 - smoothstep(-0.5, -0.1, aft));
        // (and the white is carved with curved blue gouges, as the block cutter would leave it)
        // (cut two ways: across in curves, and along in the long threads the water draws out)
        let across = abs(fract(run * 0.95 + 0.42 * zw * zw + 0.31 * zw + 0.5 * n) - 0.5) * 0.95 - 0.13 + 0.1 * (1.0 - smoothstep(0.2, 1.3, a));
        let along = abs(fract((zw - 0.07 * a) * 2.1 + 0.55 * n + 0.22 * sin(a * 1.3 - drift) + 0.27) - 0.5) * 0.43 - 0.056 + 0.055 * (1.0 - smoothstep(0.4, 1.6, a));
        // (and torn open here and there right under the counter, so it never closes into a flag)
        let torn = (0.59 - vnoise(vec2f(run * 2.6 + 3.0, zw * 3.4 + 5.0))) * 1.2 + 0.1 * (1.0 - smoothstep(0.0, 0.4, a));
        // (a blue seam opens down the middle as the two sides of the water draw apart)
        let seam = abs(zw + 0.13 * sin(a * 2.1 - drift * 1.3)) - 0.15 * smoothstep(0.1, 0.9, a);
        let gouge = min(min(across, along), min(torn, seam));
        let q = abs(z) - (0.72 + 0.27 * a + 0.24 * sin(a * 0.75 - drift * 0.8 + side * 2.0)) - 0.25 * n;
        let start = 2.0 * (1.0 - smoothstep(-0.5, -0.1, aft));
        let arms = wakeClaw((run + side * 1.05) / 1.9, q, (0.25 - 0.17 * age) * way, 0.55) - 2.0 * smoothstep(0.8, 1.0, age) - start;
        let thread = wakeClaw((run * 1.1 + side * 0.4 + 1.2) / 1.6, abs(z) - 0.2 - 0.13 * a - 0.45 * n, (0.14 - 0.1 * age) * way, -0.28)
          - 2.0 * smoothstep(0.55, 0.75, age) - start - hair;
        // (the long strokes are threaded through too: close under the stern a plain one would
        // read as a blade of blank paper)
        foam = max(foam, max(min(churn, gouge), min(arms - 0.02, along + 0.034)));
        // each train of curls grows from one unbroken line, so that far off, and standing up a
        // wave's face, it is still a wake and not a row of paper slips
        let spine = (0.105 - 0.065 * age) * way + 0.55 * px - abs(q - 0.02 - 0.06 * n) - 2.0 * smoothstep(0.78, 0.95, age) - start;
        foam = max(foam, spine - 0.012);
        pale = max(pale, spine + 0.065);
        pale = max(pale, max(max(churn + 0.22, arms + 0.13 * (1.0 - 0.6 * age)), thread + 0.03));
        // (a fine pale line runs through each train and ties its curls together)
        pale = max(pale, 0.05 * (1.0 - age) - abs(q - 0.2 - 0.1 * n) - 2.0 * smoothstep(0.55, 0.8, age) - start);
      }
    }
    // held broadside on a great face (her oars shipped), no wake climbs it astern: torn off up
    // those ribs it printed as loose slips of paper
    let on_ = clamp(-R.w, 0.0, 1.0);
    let lost = 2.5 * on_ * smoothstep(0.1, 1.1, -5.9 - x + climb);
    // and where the face stands steep under her, the sea cuts the hull so sharply that marks laid
    // on it break into white shards: her collar then is the one carved along her planks (spray())
    let steep = on_ * smoothstep(0.965, 0.9, U.y);
    foam -= lost + 2.5 * steep;
    pale -= lost + 0.3 * steep;
    // the oars: each blade bites a pocket where it is, drives a crescent of white before it, and
    // leaves the broken water drifting astern while it swings forward through the air
    if (atOar) {
      let st = R.w;
      let drive = st < 0.62;
      let after = max(st - 0.62, 0.0) / 0.38;
      let cx = select(-0.55 - 2.2 * after * max(way, 0.25), oarSweep(st).x, drive);
      let bite = amp * select(1.0 - 0.85 * after, smoothstep(0.0, 0.14, st), drive);
      let k = clamp(round((x - cx + 3.07) / 1.512), 0.0, 3.0);
      let dx = x - (-3.07 + k * 1.512 + cx);
      let lat = abs(z) - 3.05;
      let q = vec2f(dx * 1.35, lat * 1.9);
      let r = length(q) + 0.2 * (vnoise(vec2f(dx * 6.0 + k * 7.3, lat * 7.0 - time * 2.5)) - 0.5);
      let cut = 2.0 * smoothstep(0.6, 0.74, abs(dx)) + 2.0 * (1.0 - smoothstep(0.05, 0.2, bite));
      let nighO = 1.0 - smoothstep(9.0, 18.0, dist);
      if (drive) { m.shade = max(m.shade, (1.0 - smoothstep(0.3, 0.38, r + 0.08 * nighO)) * near * step(0.2, bite)); }
      // thick astern of the blade, running out to two fine horns toward the bow
      let thick = (0.1 + 0.34 * bite) * smoothstep(0.55, -0.55, q.x + 0.5 * abs(q.y) * select(0.0, 1.0, !drive));
      let mid_ = 0.4 + 0.3 * after + 0.5 * thick;
      let arc = thick * 0.5 - abs(r - mid_) - 0.22 * (1.0 - smoothstep(0.02, 0.18, thick));
      let drop = 0.11 * bite - length(vec2f(dx + 0.5 + 0.12 * sin(k * 3.1), (lat - 0.3 * sin(k * 5.7 + 1.0)) * 1.3));
      var white = arc;
      var blue = arc;
      // (close under the eye a smooth crescent is a blot: there the splash is carved, hooked
      // points off its outer edge, a gouge of blue run round it and slits that part it in claws)
      if (nighO > 0.0) {
        let th = atan2(q.y, q.x);
        let tk = fract(th * 2.2 + 0.3 * sin(th * 5.0 + k) + 0.13 * k);
        let hooks = (1.0 - tk) * (1.0 - tk) * smoothstep(0.0, 0.2, tk) * smoothstep(-0.03, 0.08, r - mid_) * thick * 0.9;
        let slit = (abs(fract(th * 1.15 + 0.31 * k + 1.6 * (r - mid_)) - 0.5) - 0.055) * 0.55;
        let gouge = abs(r - mid_ - 0.13 * thick + 0.035 * sin(th * 4.0 + k)) - 0.016;
        white = mix(arc, min(min(arc + hooks - 0.015, slit), gouge), nighO);
        blue = mix(arc, min(arc + hooks - 0.05, slit + 0.04), nighO);
      }
      let ring = max(white, drop * 0.8) - cut - 0.02;
      let halo = max(blue, drop * 0.8) - cut - 0.02;
      m.foam = max(m.foam, mix(-2.5, ring * 0.75 - 0.01, near));
      m.pale = max(m.pale, mix(-2.5, halo * 0.75 + 0.09, near));
    }
    // (marks fade off a hull's own level, so they never climb a neighbouring wall of water)
    m.foam = max(m.foam, mix(-2.5, foam, near));
    m.pale = max(m.pale, mix(-2.5, pale, near));
  }
  return m;
}

// ---------------------------------------------------------------------------------------------
// Quiet water in the lee of the coast, as the harbour prints give it: the blue wiped paler in
// toward the beach, ripple strokes cut as shallow arcs that follow the shore, and the surf's
// two scalloped lines along the sand.
// ---------------------------------------------------------------------------------------------
// one scale of ripple strokes: rows P metres apart, each stroke an arc swelling and thinning
fn ripples(u: f32, v: f32, P: f32, seed: f32, aa: f32) -> f32 {
  let vv = v + 0.34 * P * sin(u * 0.2 / P + seed * 2.1) + 0.2 * P * sin(u * 0.53 / P - G.camPos.w * 0.35 + seed);
  let row = floor(vv / P);
  let h = hash22(vec2f(row, seed * 7.0 + 3.0));
  let L = P * mix(1.9, 4.6, h.x);
  let s = u / L + h.y * 9.0 + 0.05 * sin(G.camPos.w * 0.4 + row * 1.9);
  let pick = hash21(vec2f(floor(s), row * 1.7 + seed));
  if (pick < 0.36) { return 0.0; }
  let tt = (fract(s) - 0.5) / mix(0.5, 0.96, fract(pick * 7.3)) + 0.5;
  if (tt <= 0.0 || tt >= 1.0) { return 0.0; }
  let body = sin(PI * tt);
  // (each stroke bows, its head curling a little further than its tail)
  let arc = P * 0.44 * body * (1.0 + 0.7 * (tt - 0.5)) * select(-0.75, 1.0, pick > 0.72);
  let at = (fract(vv / P) - 0.5) * P - arc;
  let half = P * 0.115 * body * body * (1.0 + 0.5 * (0.5 - tt));
  var m = clamp(0.5 + (half - abs(at)) / aa, 0.0, 1.0) * smoothstep(0.0, 0.5 * aa, half);
  // and many are cut double, a shorter hairline running above
  if (fract(pick * 13.7) > 0.45) {
    let inner = sin(PI * clamp((tt - 0.2) / 0.58, 0.0, 1.0));
    let thin = P * 0.05 * inner * inner;
    m = max(m, clamp(0.5 + (thin - abs(at - P * 0.2)) / aa, 0.0, 1.0) * smoothstep(0.0, 0.5 * aa, thin));
  }
  return m;
}

struct Bay { tone: f32, line: f32, white: f32, dark: f32, wipe: f32, surf: f32, lace: f32 };

fn bayWater(p: vec2f, aa: f32, aaX: f32, dist: f32) -> Bay {
  var o = Bay(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  let off = offshore(p);
  let wander = vnoise(p * 0.021) - 0.5;
  // (and a second, broader wash drawn across the middle of the bay)
  let mid_ = 0.34 * (1.0 - smoothstep(0.0, 70.0, abs(off - 230.0 + 120.0 * wander)));
  o.tone = max(0.82 * (1.0 - smoothstep(3.0, 150.0, off + 40.0 * wander)), mid_);
  // (strokes seen end-on would run off toward the horizon like lines ruled on a road, so there
  // are two sets, one lying along the shore and one across it, and the one that lies across the
  // view is printed)
  let toP = normalize(p - G.camPos.xz + vec2f(0.001, 0.0));
  let across = 1.0 - smoothstep(0.62, 0.8, abs(toP.x));
  let lod = clamp(log2(max(dist / 44.0, 0.25)), -2.0, 5.0);
  let l0 = floor(lod);
  let k = smoothstep(0.3, 0.7, lod - l0);
  let P = 2.1 * exp2(l0);
  var along_ = vec2f(0.0); // (pale and dark strokes lying along the shore, and across it)
  var athwart = vec2f(0.0);
  let reach = 1.0 - smoothstep(1400.0, 2800.0, dist);
  // (two scales are cut, one taking over from the other as the water recedes: only a narrow
  // band between needs both)
  if (reach > 0.0) {
    for (var j = 0; j < 2; j++) {
      let share_ = select(1.0 - k, k, j == 1);
      if (share_ <= 0.0) { continue; }
      let s = f32(j + 1);
      let at = l0 + f32(j);
      if (across > 0.001) {
        along_ += share_ * vec2f(ripples(p.x, off, s * P, at, aa), ripples(p.x + 37.0, off + 0.45 * s * P, 1.55 * s * P, at + 40.0, aa));
      }
      if (across < 0.999) {
        athwart += share_ * vec2f(ripples(off, p.x, s * P, at + 20.0, aaX), ripples(off + 37.0, p.x + 0.45 * s * P, 1.55 * s * P, at + 60.0, aaX));
      }
    }
  }
  let pale_ = max(across * along_.x, (1.0 - across) * athwart.x);
  let dark_ = max(across * along_.y, (1.0 - across) * athwart.y);
  // clusters: some stretches of the bay are busy with strokes, others left as plain colour
  let busy = smoothstep(0.3, 0.62, vnoise(p * vec2f(0.017, 0.043) + 8.3));
  o.line = pale_ * mix(0.45, 1.0, busy) * reach;
  o.dark = dark_ * mix(1.0, 0.4, busy) * reach;
  // the printer's wipes: deep under the boat, a broad pale breath across the middle water, as
  // the harbour sheets are graded from the foot of the block upward
  let drift = dist * (1.0 + 0.7 * (vnoise(p * vec2f(0.016, 0.07) + 5.1) - 0.5));
  o.wipe = smoothstep(17.0, 34.0, drift) * (1.0 - smoothstep(55.0, 130.0, drift)) - 0.5 * (1.0 - smoothstep(4.5, 15.0, drift));
  if (off < 19.0) {
    // the surf comes in unevenly, never as ruled bands: the line itself wanders, long tongues
    // reach up the sand with lobes upon their lobes, and outside it run broken strokes that swell
    // and draw out to points
    let w1 = vnoise(p * 0.047 + 31.0) - 0.5;
    let w2 = vnoise(p * 0.16 + 9.0) - 0.5;
    let x = p.x + 5.5 * w1 + 1.9 * w2;
    let run = 1.35 + 0.75 * sin(G.camPos.w * 0.55 + p.x * 0.041 + 3.0 * vnoise(p * 0.027)) + 3.4 * w1 + 1.1 * w2;
    let tongue = 2.6 * scallop(x * 0.93, 9.7, 107.0) * smoothstep(-0.25, 0.3, w1);
    let first = run + tongue + 1.0 * scallop(x, 3.4, 101.0) + 0.55 * scallop(x + 0.7, 1.3, 103.0) - off;
    // (blue is let into the broad of it in long hooked slots, so it is lace and not a slab)
    let slot = 0.2 * smoothstep(0.5, 0.74, vnoise(vec2f(x * 0.42, off * 0.2 + 4.0))) - abs(first - 0.75 - 0.7 * w2);
    let seg = vnoise(vec2f(p.x * 0.085 + 2.2 * w2, 3.0));
    let second = 0.5 * smoothstep(0.44, 0.76, seg) - 0.06
      - abs(off - run - 5.2 - 4.2 * w2 - 1.2 * scallop(x + 1.9, 5.7, 105.0));
    let third = 0.2 * smoothstep(0.52, 0.8, vnoise(vec2f(p.x * 0.19 + 40.0, 7.0))) - 0.04
      - abs(off - run - tongue - 2.4 + 1.8 * w1 - 0.9 * scallop(x + 3.1, 2.2, 108.0));
    o.surf = clamp(0.5 + min(first, -slot) / aa, 0.0, 1.0);
    o.white = max(o.surf, clamp(0.5 + max(second, third) / aa, 0.0, 1.0));
    o.lace = surfCut(p, off, aa) * o.surf * clamp(0.5 + (first - 0.35) / aa, 0.0, 1.0); // (its seaward lip stays cream)
  }
  return o;
}

// how full an open-water rib is cut at x: 0 where one stroke ends and the next has not begun
fn strokeRun(x: f32, cell: f32, period: f32) -> f32 {
  let h = hash22(vec2f(cell, 19.0));
  let s = x / (period * mix(7.0, 15.0, h.x)) + h.y * 11.0 + 0.16 * sin(x / (period * 6.0) + cell);
  let t = fract(s);
  let long_ = mix(0.7, 0.98, fract(h.x * 9.7 + floor(s) * 0.618));
  return smoothstep(0.0, 0.3, t) * (1.0 - smoothstep(long_ - 0.3, long_, t));
}

struct Ink { col: vec3f, id: f32 };

// p: rest position, wpos: 3D world position, fw: pixel footprint in metres, fwz: footprint across stripes.
fn shadeWater(p: vec2f, wpos: vec3f, fw: f32, fwz: f32, dist: f32) -> Ink {
  let time = G.camPos.w;

  // --- where is this point on the swell? e runs 0 (trough) .. 1 (crest); sx is the slope
  // along the direction of travel (negative on the advancing face)
  var h = 0.0;
  var sx = 0.0;
  var hL = 0.0;   // the same, for the three longest swells only: these carry the long strokes
  var sxL = 0.0;
  for (var i = 0; i < NW; i++) {
    let w0 = G.waves[2 * i];
    let w1 = G.waves[2 * i + 1];
    let fade = clamp(w1.w / (fw * 4.0) - 1.0, 0.0, 1.0);
    if (fade <= 0.0) { continue; }
    let th = w0.z * dot(w0.xy, p) - w0.w * time + w1.z;
    h += fade * w1.x * sin(th);
    sx += fade * w1.x * w0.z * w0.x * cos(th);
    if (i < 3) { hL += fade * w1.x * sin(th); sxL += fade * w1.x * w0.z * w0.x * cos(th); }
  }
  // (in the lee of the coast the water lies nearly flat, but it is still printed in strokes)
  let sh = shelter(p);
  let lee = G.misc.z * sh;
  let leeL = G.misc.z * max(sh, 0.5);
  h *= lee;
  sx *= lee;
  hL *= leeL;
  sxL *= leeL;
  let eSwell = clamp(0.5 + h / 8.2 - sx * 0.3, 0.0, 1.0);
  // Strokes follow the long swells, so they run as long tapering bands down each flank instead
  // of breaking into spots on every ripple.
  var e = mix(eSwell, clamp(0.5 + hL / 6.6 - sxL * 0.4, 0.0, 1.0), 0.78);
  var striped = smoothstep(0.004, 0.045, abs(sxL) * 0.8 + abs(sx) * 0.2); // flanks carry stripes, flats stay solid

  // --- great wave: its back turns to foam, its hollow face stays dark and striped
  let q = heroAt(p);
  var clearToe = 0.0; // 1 in the trough before a great wave's face, which is kept clean of caps
  var face = 0.0;     // 1 on the hollow front face
  var front = 0.0;    // 1 ahead of the crest line
  var tb = 0.0;       // 0..1 up the curling part
  var he = 0.0;       // 0..1 up the great wave
  var onWave = 0.0;   // 1 once properly on the great wave
  var curl = 0.0;
  var gate = 0.0;     // 1 where the wave has eased to let the boat through
  var crestU = 0.0;   // -1..1 along the crest, +1 at the main curling end
  var amp = 20.0;     // the great wave's own height
  var share = 1.0;    // the crest's own height here, as a fraction of that
  var toe = 1.0;      // 0 at the foot of a great wave's face, 1 well out in the water ahead of it
  var local = 0.0;    // height as a share of the crest's own here
  if (q.on > 0.5) {
    let H = G.heroes[q.slot];
    amp = H.a.z;
    let relax = heroRelax(H, p.y);
    let hb = heroBump(H, q.s, q.l, relax);
    share = clamp(hb.y / max(H.a.z, 0.01), 0.0, 1.0);
    // (a great wave that has all but died away, near the coast, is only swell: no foam, no wall)
    he = clamp(hb.x / max(H.a.z, 0.01), 0.0, 1.0) * smoothstep(1.5, 7.0, H.a.z);
    tb = clamp((he - BEND_BASE) / (1.0 - BEND_BASE), 0.0, 1.0);
    front = smoothstep(-0.6, 0.5, q.s);
    face = front * smoothstep(0.02, 0.2, he);
    onWave = smoothstep(0.03, 0.3, he);
    crestU = clamp(q.l / max(H.a.w, 1.0), -1.0, 1.0);
    let backE = 0.3 + 0.95 * pow(he, 0.7);
    let frontE = 0.36 + 0.3 * he;
    gate = relax;
    toe = mix(1.0, smoothstep(0.0, 1.0, (q.s - 0.5 * H.b.y) / 24.0), front * smoothstep(5.0, 12.0, H.a.z) * smoothstep(0.02, 0.2, 1.0 - abs(crestU)));
    // where the wave has eased for the boat it is drawn as open swell, not as a wall of stripes
    let wall = onWave * (1.0 - 0.3 * smoothstep(0.1, 0.6, gate));
    let lead = smoothstep(0.55, 1.0, toe);
    e = mix(mix(0.08, 0.6, smoothstep(0.0, 0.7, toe)), e, max(lead, wall));
    e = mix(e, mix(backE, frontE, front), wall);
    striped = mix(max(striped, 1.0 - lead), 1.0, wall);
    curl = curlAmount(H, q.l, relax) / 3.0;
    clearToe = front * (1.0 - smoothstep(4.0 * H.b.y, 6.5 * H.b.y, q.s)) * smoothstep(1.5, 7.0, H.a.z);
    local = clamp(hb.x / max(hb.y, 0.01), 0.0, 1.0);
  }

  let calm = 1.0 - smoothstep(0.3, 0.85, sh);

  // what the nearest hulls do to the water about them
  let hull = hullMarks(wpos, dist);
  // (their edges are smoothed on their own, with a bound on the filter width, so that the far
  // limits of each mark can never print as a ghost line)
  let hullAA = vec3f(hull.calm, hull.foam, hull.pale);
  let shadeW = min(fwidth(hull.shade) * 1.1, 0.45) + 1e-3;
  let shadeCover = clamp(0.5 + (hull.shade - 0.5) / shadeW, 0.0, 1.0);
  let hullW = min(fwidth(hullAA) * 1.2, vec3f(0.6)) + vec3f(1e-4);
  let hullCover = clamp(0.5 + hullAA / hullW, vec3f(0.0), vec3f(1.0));
  let pocket = hullCover.x;
  let boatClear = hull.clear;

  // --- comb stripes: hand-carved tapering bands that run up the waves, with varied width/spacing,
  // crisp tapered woodblock bottom tips, and lateral barrel sweep curving into the curl.
  let lod = min(log2(max(dist / 38.0, 1.0)), 7.5);
  let l0 = floor(lod);
  let k = smoothstep(0.36, 0.64, lod - l0);
  let period = 1.9 * exp2(l0);
  // (the wandering of the strokes grows with their spacing, and must grow without a step, or a
  // ruled line is printed across the sea at each distance where the spacing doubles)
  let lk = l0 + k;
  let wob = (0.45 * sin(p.x * 0.05 + 1.7 * sin(p.y * 0.021)) + 0.85 * (vnoise(p * vec2f(0.03, 0.05)) - 0.5)) * exp2(lk * 0.6);
  let spacingVar = (0.55 * sin(p.y * 0.16 + 2.4 * vnoise(p * 0.035))) * exp2(lk * 0.45);
  let barrelSweep = face * (9.0 * he * he + 7.0 * tb * tb * curl - 2.0 * sin(he * PI)) * (1.0 - 0.5 * gate);
  // (and close under the eye no stroke runs true: each wavers as the hand that cut it did)
  let handW = 1.0 - smoothstep(22.0, 75.0, dist);
  var hand = 0.0;
  if (handW > 0.0) { hand = handW * (0.24 * sin(p.x * 0.47 + 2.3 * sin(p.y * 0.29)) + 0.6 * (vnoise(p * vec2f(0.15, 0.19) + 4.1) - 0.5)); }
  let zz = p.y + wob + spacingVar + barrelSweep + hand;
  let triA = abs(fract(zz / period) - 0.5) * 2.0;
  let triB = abs(fract(zz / (2.0 * period)) - 0.5) * 2.0;
  let tri = mix(triA, triB, k);          // 0 on a stroke's centre line, 1 between strokes
  let side = select(-1.0, 1.0, fract(zz / (period * (1.0 + step(0.5, k)))) > 0.5);
  // per-stroke randomness, handed over smoothly from the fine strokes to the merged ones
  let cellA = floor(zz / period) + l0 * 37.0;
  let cellB = floor(zz / (2.0 * period)) + (l0 + 1.0) * 37.0;
  let r1 = mix(hash11(cellA), hash11(cellB), k);
  let r2 = mix(hash11(cellA + 71.3), hash11(cellB + 71.3), k);
  let aw = clamp(fwz / (period * (1.0 + k)) * 1.2, 0.002, 1.0);
  // strokes dissolve to flat tone at the horizon, and where they are seen too edge-on to resolve
  let detail = (1.0 - smoothstep(5.5, 7.0, lod)) * (1.0 - smoothstep(0.24, 0.62, aw));

  // slow drift so the pattern lives: bands slide up the wave
  let flow = sin(p.x * 0.11 - time * 0.9 + r1 * TAU) * 0.035;
  let eb = e + (r1 - 0.5) * 0.14 + flow;

  // The strokes of the open water and of a wave's back end in points before its face begins.
  let ribWidth = mix(0.14, 0.96, r2 * r2 * 0.45 + r2 * 0.55);
  // (each hands over at its own height on the long toe: taken all at one height they would stop
  // along a contour of the wave, which prints as a ruled line)
  let heF = he - 0.055 * fract(r1 * 3.17 + r2 * 5.3);
  let footEnd = front * smoothstep(0.003, 0.05, heF) * clamp(amp / 8.0, 0.0, 1.0);
  // (out on the open sea no rib runs on for ever: each is a brush stroke of its own length that
  // swells from a point and draws out to another, and the next begins somewhat along from it)
  let open_ = (1.0 - smoothstep(0.02, 0.4, onWave)) * (1.0 - calm);
  var stroke_ = 0.0;
  if (open_ > 0.0) {
    if (k < 1.0) { stroke_ = (1.0 - k) * strokeRun(p.x, cellA, period); }
    if (k > 0.0) { stroke_ += k * strokeRun(p.x, cellB, 2.0 * period); }
  }
  let seaW = smoothstep(0.06, 0.52, eb) * ribWidth * (1.0 - footEnd) * smoothstep(0.0, 0.4, toe + 0.2 * r1 - 0.1)
    * mix(1.0, 0.08 + 1.04 * stroke_, open_);
  // (close under the eye the strokes carry on across the floors of the hollows, which would
  // otherwise fill a third of the sheet with one flat dark: shorter there, and slender)
  let nigh = (1.0 - smoothstep(24.0, 70.0, dist)) * (1.0 - smoothstep(0.05, 0.4, onWave)) * (1.0 - calm);
  var floorW = 0.0;
  if (nigh > 0.0) { floorW = nigh * (1.0 - footEnd) * (0.07 + 0.25 * r2 * r2) * smoothstep(0.0, 0.5, strokeRun(p.x * 2.3 + 17.0, cellA + 3.0, period)); }
  // The ribs of the hollow face are cut one by one: each rises to a point from its own height,
  // swells, and thins again as it passes under the cream. A few broad ones among many slender.
  let r3 = fract(r1 * 7.13 + r2 * 3.7);
  let rise = -0.015 + 0.2 * r3 * r3 + flow * 0.6;
  // (broad ones and slender come in bunches, so the face is never an even row of teeth)
  var bunch = 1.0;
  if (front > 0.0) { bunch = 0.74 + 0.52 * smoothstep(0.32, 0.68, vnoise(vec2f(floor(zz / period) * 0.31 + l0 * 11.0, 5.0))); }
  let broad = (mix(0.34, 0.8, r2) + 0.18 * step(0.74, r3)) * bunch;
  var ribF = broad * smoothstep(rise, rise + 0.12 + 0.24 * r1, he) * mix(1.0, 0.4, smoothstep(0.44, 0.86, he + (r1 - 0.5) * 0.16));
  // and many run on, fine as a thread, down into the foot of the wave
  ribF = max(ribF, (0.07 + 0.07 * r2) * smoothstep(0.008, 0.075, he) * (1.0 - smoothstep(0.3, 0.5, he)) * step(0.48, fract(r1 * 4.7 + r2 * 2.3)));
  let faceT = front * smoothstep(0.0, 0.02, heF) * clamp(amp / 8.0, 0.0, 1.0);
  // (each swells and pinches along its length as the knife leans)
  var lean = 1.0;
  if (handW > 0.0) { lean = 1.0 + handW * (1.1 * vnoise(vec2f(p.x * 0.21 + r1 * 31.0, zz / (period * 2.7))) - 0.58); }
  let midW = clamp(max(mix(seaW, ribF * (1.0 - 0.15 * gate), faceT) * striped, floorW * (1.0 - faceT)) * lean, 0.0, 0.98);
  var mid = below(midW, tri, aw) * smoothstep(0.035, 0.09, midW);
  // the broader ribs part into two as they climb, and some carry a hair of the pale block
  let fork = midW * 0.34 * smoothstep(0.36, 0.7, he) * step(0.62, r3) * faceT;
  mid *= 1.0 - below(fork, tri, aw) * smoothstep(0.02, 0.06, fork);
  let hairOn = faceT * step(0.42, r1) * smoothstep(0.1, 0.22, he) * (1.0 - smoothstep(0.55, 0.8, he));
  let hairW = 0.075 * midW * hairOn;
  var hair = (1.0 - smoothstep(hairW - aw, hairW + aw, abs(tri - midW * 0.62))) * smoothstep(0.012, 0.03, hairW) * step(0.0, side * (r2 - 0.5));
  mid = mix(midW * 0.72, mid, detail);
  hair *= detail;
  // and between them, nearer still, a finer stroke here and there
  if (nigh > 0.001) {
    let between = floor(zz / period + 0.5);
    let h = hash22(vec2f(between, 91.0));
    let thinW = (0.04 + 0.1 * h.x) * nigh * (1.0 - footEnd) * (1.0 - faceT) * (1.0 - smoothstep(14.0, 36.0, dist)) * (1.0 - k)
      * smoothstep(0.05, 0.6, strokeRun(p.x * 3.4 + 5.0 + 9.0 * h.y, between + 11.0, period));
    mid = max(mid, below(thinW, 1.0 - triA, aw) * smoothstep(0.012, 0.035, thinW) * detail);
  }
  mid *= 1.0 - 0.96 * pocket;
  hair *= 1.0 - pocket;
  // in a blow the wind tears spindrift off the open swell: thin pale streaks between the ribs
  if (G.env.y > 0.05) {
    let half = 0.085 * strokeRun(p.x * 2.3 + 40.0, cellA + 7.0, period) * step(0.45, r3);
    let torn = below(half, abs(tri - 0.84), aw) * smoothstep(0.012, 0.035, half);
    hair = max(hair, torn * G.env.y * (1.0 - smoothstep(0.02, 0.4, onWave)) * (1.0 - calm) * detail * (1.0 - pocket));
  }
  // In the lee of the coast the water is printed as it is in quiet bays (see bayWater), and the
  // long bands of the open swell fade out of it.
  var bay = Bay(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
  if (calm > 0.001) {
    bay = bayWater(p, max(fwz, 0.4 * fw) + 0.01, 0.5 * fw + 0.01, dist);
    mid *= 1.0 - calm;
    hair *= 1.0 - calm;
  }

  // --- foam. Three foam lines, each broken into short rounded hooks (the great talons are the
  // carved claws that hang from these lines: see the claw pass). Derivatives (gS/gB/gF) are
  // computed in uniform control flow, then the costlier fringes are skipped far from foam.
  let breathe = foamBreath(p);
  let gateFoam = easeDraw(gate);
  let fd1 = 1.0 - smoothstep(0.22, 0.6, fwz / 1.5);
  let fd2 = 1.0 - smoothstep(0.22, 0.6, fwz / 3.0);

  let ragS = (vnoise(p * vec2f(0.1, 0.22) + vec2f(time * 0.06, 0.0)) - 0.5) * 0.12
    + (vnoise(p * vec2f(0.45, 0.8) - vec2f(time * 0.1, 0.0)) - 0.5) * 0.05;
  let patchS = smoothstep(0.38, 0.62, vnoise(p * vec2f(0.021, 0.034) + vec2f(time * 0.02, 3.7)));
  // (under the eye the heaped swell is held back to its tops and cut to lace, or a whole hump
  // beside the boat prints as one bare sheet)
  let nigh_ = 1.0 - smoothstep(30.0, 95.0, dist);
  let ddS = (0.89 - (eSwell + ragS)) / 0.06 + breathe + 2.6 * patchS + 6.0 * clearToe + 4.0 * calm + nigh_;
  let gS = 1.0 - smoothstep(0.08, 0.26, fwidth(ddS));

  // (each great-wave line is worked out only where there is a great wave to carry it: far above
  // any threshold elsewhere, which prints as nothing)
  var ddB = 10.0;
  var ddF = 10.0;
  var top = 1.0;
  if (onWave > 0.001) {
    top = crestTop(crestU, share);
    if (front < 0.999) { ddB = (backReach(crestU) - (he + backNoise(p))) / 0.18 + breathe + gateFoam + backRag(p) * fd2; }
    if (front > 0.001) {
      // (the end of the cap is torn, not ruled, and the near end of the shoulder, seen almost
      // along the crest, needs its own finer lobes)
      var sh = share;
      if (crestU > 0.2 && share < 0.66) {
        sh = share + (0.2 * (vnoise(p * 0.11 + 7.7) - 0.5) + 0.09 * scallop(p.y + 3.0 * vnoise(p * 0.2), 4.1, 47.0) - 0.05)
          * shoulderW(crestU) * (1.0 - smoothstep(0.5, 0.66, share));
      }
      ddF = (faceReach(crestU, sh) - tb) / (faceDepth(curl) * faceScale(crestU, share)) + breathe + gateFoam + faceRag(p) * fd2;
      if (crestU > 0.82) { ddF -= 0.24 * smoothstep(0.82, 0.93, crestU) * scallop(p.y, 1.25, 51.0) * fd1; }
    }
  }
  var easedCut = 10.0; // an ice-blue course cut along the middle of the eased wave's cap
  if (gate > 0.02 && onWave > 0.001 && local > 0.1) {
    // a great wave that has lain down to let the boat over still breaks along its ridge, in a
    // low cap that hangs in rounded drops and is torn into stretches. (It draws in about the
    // boat and under the eye, where so broad a white would be bare paper, and down the back.)
    let lain = smoothstep(0.03, 0.36, gate) * mix(0.3, 1.0, smoothstep(7.0, 20.0, distance(p, G.boat.xy)))
      * mix(0.22, 1.0, smoothstep(12.0, 42.0, dist));
    let tooth = 0.6 * scallop(p.y, 5.3, 61.0) + 0.4 * scallop(p.y + 1.3, 2.1, 63.0) * fd1;
    let torn = smoothstep(0.22, 0.52, vnoise(vec2f(p.y * 0.083, 8.3)));
    let drop_ = scallop(p.y + 0.7, 2.9, 71.0);
    let nib = scallop(p.y + 0.2, 1.2, 73.0) * fd1;
    let depth = (0.27 + 0.23 * tooth * tooth + 0.11 * drop_ * drop_ * drop_ + 0.045 * nib * nib) * mix(0.72, 1.0, torn) * lain;
    let thin = 3.0 * (1.0 - smoothstep(0.0, 0.35, lain)) + breathe;
    let ddE = (1.0 - depth - local) / 0.085 + thin;
    if (ddE < ddF && depth > 0.08) {
      let course = 1.0 - depth * (0.4 + 0.26 * scallop(p.y + 2.0, 2.4, 75.0));
      easedCut = abs(local - course) / 0.011 - 0.9 + 2.4 * (1.0 - smoothstep(0.3, 0.55, vnoise(p * vec2f(0.31, 0.23) + 61.0))) + 2.0 * (1.0 - fd1);
    }
    ddB = min(ddB, (1.0 - 0.58 * depth - local) / 0.085 + thin);
    ddF = min(ddF, ddE);
  }
  let gB = 1.0 - smoothstep(0.3, 0.9, fwidth(ddB));
  let fwF = fwidth(ddF);
  let gF = 1.0 - smoothstep(0.3, 0.9, fwF);

  var foamS = -ddS;
  var paleS = 0.28 - ddS;
  if (onWave < 0.999 && ddS < 1.35) {
    foamS = max(foamS, fringeS(p.y, ddS, 1.8, 0.62, 3.0, fd1 * gS, 0.62, 0.0));
    paleS = max(paleS, fringeS(p.y, ddS - 0.26, 1.8, 0.62, 3.0, fd1 * gS, 0.62, -0.22));
  }
  // (on the great waves the cream ends in soft round lobes: its talons are the carved claws)
  var foamB = -ddB;
  var paleB = 0.19 - ddB;
  var foamF = -ddF;
  var paleF = 0.13 - ddF;
  if (onWave > 0.001 && front < 0.999 && abs(ddB) < 1.4) {
    let lobe = 0.17 * scallop(p.y, 2.1, 5.0) * fd2 + 0.09 * scallop(p.y + 1.1, 0.85, 6.0) * fd1 * gB;
    foamB = lobe - ddB;
    paleB = lobe + 0.08 + 0.12 * scallop(p.y + 0.5, 1.55, 15.0) * fd2 - ddB;
  }
  if (onWave > 0.001 && front > 0.001 && abs(ddF) < 1.4) {
    let lobe = 0.11 * scallop(p.y, 1.8, 7.0) * fd2 + 0.065 * scallop(p.y + 0.85, 0.75, 8.0) * fd1 * gF;
    foamF = lobe - ddF;
    paleF = lobe + 0.05 + 0.085 * scallop(p.y + 0.4, 1.25, 17.0) * fd2 - ddF;
  }

  var foamField = min(mix(foamS, mix(foamB, foamF, front), onWave), easedCut);
  var paleField = mix(paleS, mix(paleB, paleF, front), onWave);
  // Cream that has no claws or tiers to fill it (the heaped swell of a storm, and the cap seen
  // from behind) was left as sheets of blank paper. Past a fringe along its edge it is combed as
  // the print combs its foam: long torn veins of blue that swell and run out to nothing.
  var comb = (1.0 - onWave) * smoothstep(mix(-0.55, 0.45, nigh_), mix(-1.9, -0.35, nigh_), ddS);
  if (onWave > 0.001 && front < 0.999) {
    comb = min(comb + (1.0 - front) * smoothstep(0.03, 0.2, onWave) * smoothstep(-0.04, -0.3, ddB), 1.0);
  }
  if (comb > 0.001) {
    let drag = vec2f(p.x * 0.17 + 0.6 * vnoise(p * 0.21), p.y * 0.47 + 1.7 * vnoise(p * vec2f(0.075, 0.1) + 4.0) + 0.055 * p.x);
    let swell = smoothstep(0.34, 0.66, vnoise(vec2f(p.x * 0.31 + 11.0, p.y * 0.19)));
    let wide = 0.1 + 0.4 * swell;
    let vein = abs(vnoise(drag) - 0.5) * 2.0;
    let fine = abs(vnoise(drag * vec2f(2.3, 2.1) + 7.0) - 0.5) * 2.0;
    let near_ = 1.0 - smoothstep(0.22, 0.6, fwz / 1.5);
    var cut = min((vein - wide) * 2.4, (fine - 0.45 * wide) * 2.4 + 1.2 * (1.0 - near_));
    // close under the eye the cream is cut again, finer: long hooked threads of blue, and holes
    // torn clean through to the water, so no stretch of it lies bare beside the boat
    let close_ = 1.0 - smoothstep(20.0, 62.0, dist);
    if (close_ > 0.001) {
      let d2 = vec2f(p.x * 0.43 + 1.1 * vnoise(p * 0.47), p.y * 1.18 + 2.2 * vnoise(p * vec2f(0.19, 0.27) + 9.0) + 0.16 * p.x);
      let run2 = smoothstep(0.34, 0.74, vnoise(vec2f(p.x * 0.19 + 3.0, p.y * 0.37)));
      let thread_ = (abs(vnoise(d2) - 0.5) * 2.0 - 0.34 * run2) * 1.7 + 1.0 * (1.0 - smoothstep(0.0, 0.2, run2));
      let holes = (0.7 - vnoise(p * vec2f(1.15, 1.6) + 1.7 * vnoise(p * 0.5) + 23.0)) * 2.1 + 1.3 * (1.0 - smoothstep(0.45, 0.7, vnoise(p * 0.16 + 51.0)));
      cut = min(cut, min(thread_, holes) + 2.4 * (1.0 - close_));
    }
    let hold = (1.0 - comb) * 0.9; // (toward the fringe the veins close up)
    foamField = min(foamField, cut + hold);
    paleField = min(paleField, cut + hold + 0.2);
  }
  if (face > 0.5 && crestU > 0.55) {
    let patch_ = midPatch(p.y, crestU, share) * (1.0 - gate) * smoothstep(9.0, 15.0, amp);
    if (patch_ > 0.01) {
      let base = midLine(p.y) - 0.036 * scallop(p.y, 3.4, 27.0) - 0.018 * scallop(p.y + 0.7, 1.3, 29.0);
      // (its upper edge is torn into points, where the lower one hangs in rounded drops)
      let tear = 1.0 - scallop(p.y + 1.9, 4.6, 33.0);
      let nick = 1.0 - scallop(p.y + 0.4, 1.7, 35.0);
      let head = base + patch_ * patch_ * (0.045 + 0.085 * tear * tear + 0.032 * nick * nick);
      // (it thins to a point at either end; the small bias keeps a strip of no thickness from
      // printing as a hairline)
      let body = (min(local - base, head - local) - 0.008) / 0.05 - 2.0 * (1.0 - smoothstep(0.34, 0.66, patch_));
      foamField = max(foamField, body);
      let rim = smoothstep(0.45, 0.8, patch_);
      paleField = max(paleField, body + rim * (0.12 + 0.55 * scallop(p.y + 2.6, 2.9, 37.0) * scallop(p.y, 8.3, 39.0)));
    }
  }

  // Inside the cream of a great wave the same claws are printed flat, row under row, each picked
  // out by its ice-blue shadow and a fine key line, so the mass reads as heaped foam. They are
  // laid in the wave's own measure: metres along the crest, metres down from the top.
  let ddIn = mix(ddS * 0.7, mix(ddB, ddF, front), onWave);
  let down = select((1.0 - he) * amp * 1.5, max(top - tb, 0.0) * amp * 1.2, front > 0.5)
    + 1.3 * vnoise(p * vec2f(0.05, 0.11) + 3.3);
  let along = p.y + 0.9 * sin(p.y * 0.13 + down * 0.21);
  let cellSize = vec2f(10.5, 6.2);
  let g0 = vec2f(along, down) / cellSize;
  let gx = dpdx(g0);
  let gy = dpdy(g0);
  var inShade = 0.0;
  var inLine = 0.0;
  var inRim = 0.0;
  if (onWave > 0.05 && ddIn < 0.2) {
    let la = length(gx);
    let lb = length(gy);
    let skew = abs(gx.x * gy.y - gx.y * gy.x) / max(max(la, lb) * max(la, lb), 1e-9); // small when seen edge-on
    // (wide of the mark on the side of plain paper: where the sheet is badly foreshortened the
    // slopes jitter from pixel to pixel, and a marginal motif would break up into hatching)
    let fade = smoothstep(0.4, 0.6, smoothstep(0.05, 0.3, onWave) * (1.0 - smoothstep(0.09, 0.22, max(la, lb))) * smoothstep(0.44, 0.66, skew));
    if (fade > 0.0) {
      // two staggered lattices, so the rows lap over one another and no grid shows
      for (var i = 0; i < 2; i++) {
        var g = g0 + f32(i) * vec2f(0.37, 0.53);
        let row = floor(g.y);
        g.x += 0.5 * (row - 2.0 * floor(row * 0.5)) + 0.31 * f32(i);
        let cell = floor(g);
        let h = hash22(cell + vec2f(17.0 + 41.0 * f32(i), 5.0));
        if (h.x < 0.38) { continue; }
        var f = fract(g);
        let mirror = select(1.0, -1.0, h.y > 0.5);
        if (mirror < 0.0) { f.x = 1.0 - f.x; }
        // the motif's root toward the crest, its hooks hanging down
        let uv = vec2f(f.x, 1.0 - mix(0.02, 0.8, f.y));
        let layer = select(select(5, 4, h.x > 0.72), select(1, 2, h.x > 0.47), h.x < 0.58);
        let m = textureSampleGrad(clawTex, clawSamp, uv, layer,
          vec2f(gx.x * mirror, -gx.y * 0.78), vec2f(gy.x * mirror, -gy.y * 0.78));
        let on = smoothstep(0.35, 0.65, m.r);
        // a later row lies over an earlier one
        inShade = mix(inShade, smoothstep(0.35, 0.65, m.g), on);
        inLine = mix(inLine, smoothstep(0.3, 0.7, m.b), on);
        inRim = mix(inRim, smoothstep(0.25, 0.6, m.a) * step(0.72, h.y), on);
      }
      // thinning toward the open top of the mass, which stays plain paper
      // (and the great cap on the shoulder is left nearly all paper, its claws along the lower edge)
      let inner = fade * smoothstep(0.2, -0.35, ddIn) * smoothstep(0.8, 2.6, down + 2.2 * vnoise(p * 0.09))
        * (1.0 - front * shoulderW(crestU) * smoothstep(0.3, 0.55, -ddIn));
      inShade *= inner;
      inLine *= inner;
      inRim *= inner;
    }
  }

  // spray flecks scattered in the hollow of the wave: crisp, hand-cut, no outline. Big ragged
  // ones drift anywhere on the face; just under the cream they crowd into a dense snow of dots.
  var fleck = 0.0;
  if (face > 0.5 && fw < 0.42 && boatClear < 0.15 && local > 0.3) {
    let fwx = sqrt(max(fw * fw / 0.36 - fwz * fwz, 1e-8));
    let aniso = max(fwx, fwz) / max(min(fwx, fwz), 1e-4);
    // seen too edge-on a fleck would smear into a dash, so it closes up instead
    let keep = (1.0 - smoothstep(2.4, 4.4, aniso)) * (1.0 - gate) * (1.0 - boatClear);
    let reachT = faceReach(crestU, share);
    let near = smoothstep(reachT - 0.46, reachT - 0.04, tb) * smoothstep(0.35, 0.8, curl);
    for (var j = 0; j < 3; j++) {
      var g = p * vec2f(2.6, 1.0) + vec2f(-time * 2.6, 0.0);
      if (j == 1) { g = vec2f(p.x * 2.1 - time * 1.5, zz * 1.25 + 0.37); }
      if (j == 2) { g = p * vec2f(1.45, 0.62) + vec2f(-time * 1.9, 0.43); }
      let gi = floor(g);
      // (the great drops under the lip are the third sort)
      let wide = smoothstep(reachT - 0.66, reachT - 0.12, tb) * smoothstep(0.35, 0.8, curl);
      var on = step(0.55, hash21(gi + 9.1)) * step(tb, 0.82);
      if (j == 1) { on = step(1.0 - 0.88 * near, hash21(gi + 19.3)) * step(0.01, near); }
      if (j == 2) { on = step(1.0 - 0.52 * wide, hash21(gi + 27.7)) * step(0.01, wide); }
      if (on < 0.5) { continue; }
      let o = hash22(gi + f32(j) * 31.0);
      let v0 = fract(g) - 0.2 - 0.6 * o;
      // every fleck is cut differently: turned, stretched, and lobed by random harmonics
      let o2 = hash22(gi + 5.7);
      let ca = cos(o2.x * TAU); let sa = sin(o2.x * TAU);
      let v = vec2f(ca * v0.x + sa * v0.y, (ca * v0.y - sa * v0.x) * (1.0 + select(0.4, 0.25, j == 1) * o2.y * o2.y));
      let ang = atan2(v.y, v.x);
      // (round drops of bare paper, only a little out of true, as on the sheet: never flakes)
      var rad = (0.055 + 0.15 * o.x * o.x) * (1.0 - smoothstep(0.05, 0.12, fw))
        * (1.0 + 0.1 * o2.y * sin(ang * 2.0 + o.y * 20.0) + 0.07 * o.x * sin(ang * 3.0 + o2.x * 31.0));
      if (j == 1) {
        rad = (0.07 + 0.14 * o.x * o.x * o.x) * (1.0 - smoothstep(0.1, 0.2, fw)) * (1.0 + 0.06 * sin(ang * 3.0 + o2.x * 31.0));
      }
      if (j == 2) {
        // the great drops under the lip, big enough to be read from across the trough
        rad = (0.085 + 0.15 * o.x * o.x) * smoothstep(0.012, 0.024, fw) * (1.0 - smoothstep(0.3, 0.42, fw))
          * (1.0 + 0.07 * sin(ang * 3.0 + o2.x * 31.0));
      }
      rad *= smoothstep(0.0, 0.8, keep);
      if (rad > fw) {
        // and the bigger drops fly with a smaller one beside them
        let mate = v - vec2f(cos(o.y * TAU), sin(o.y * TAU)) * rad * 2.1;
        let d = min(length(v) - rad, length(mate) - rad * 0.46 * step(0.1, o.x));
        fleck = max(fleck, 1.0 - smoothstep(-fw, fw, d));
      }
    }
  }

  // The great cap is printed in tiers, as the foam lies on the print: row over row, each a lobed
  // edge cut fine with a long swelling stroke of ice blue under it, following the sweep of the
  // crest and running out to points.
  var tierShade = 0.0;
  var tierLine = 0.0;
  var tierDeep = 0.0;
  if (face > 0.5 && crestU > -0.2 && ddF < -0.04) {
    let aaT = min(fwF * 1.1, 0.12) + 1e-4;
    for (var k = 0; k < 4; k++) {
      let fk = f32(k);
      let mean_ = -0.17 - 0.27 * fk - 0.015 * fk * fk;
      if (ddF > mean_ + 0.65 || ddF < mean_ - 0.31 - 0.11 * fk) { continue; }
      let u = p.y + 4.3 * fk + 1.7 * sin(p.y * 0.071 + 2.6 * fk);
      // where this row runs, in the cap's own measure (more negative is nearer the crest)
      let at = -0.17 - 0.27 * fk - 0.015 * fk * fk + 0.085 * sin(p.y * 0.083 + 2.2 * fk) + 0.07 * (vnoise(vec2f(p.y * 0.12, 9.0 * fk + 3.0)) - 0.5)
        - 0.11 * (fk + 1.0) * smoothstep(0.62, 0.08, crestU);
      let lob = scallop(u, 3.1 - 0.35 * fk, 53.0 + fk);
      let fine = scallop(u + 0.9, 1.05, 59.0 + fk);
      // each stroke swells and thins along the crest, and breaks off before the next begins
      // (along the near shoulder, seen almost down the crest, a few metres fill a third of the
      // sheet: there the strokes are shorter, broader and gentler of edge)
      let end_ = smoothstep(0.79, 0.88, crestU);
      let run = mix(clamp(1.7 * (0.5 + 0.5 * sin(u * (0.19 + 0.031 * fk) + 1.9 * fk)) - 0.5, 0.0, 1.0),
        clamp(0.75 + 0.8 * sin(u * 0.62 + 2.4 * fk), 0.0, 1.0), end_);
      let edge = at + (0.085 * lob + 0.036 * fine * (1.0 - end_)) * fd2;
      let thick = (0.135 - 0.018 * fk) * run * (0.65 + 0.7 * lob) * (1.0 + 0.75 * end_);
      let v = min(ddF - edge, edge + thick - ddF);
      tierShade = max(tierShade, clamp(0.5 + v / aaT, 0.0, 1.0) * smoothstep(0.012, 0.035, thick));
      // and the broadest of them open into the dark water under the foam, as on the print
      if (k == 1 || k == 2) {
        // (they draw out to points as the stroke thins, never fading: a block has no soft end)
        let deep = min(ddF - edge - 0.034, edge + thick - 0.03 - 0.05 * fine - ddF) - 0.12 * (1.0 - smoothstep(0.07, 0.16, thick)) - 0.2 * (1.0 - end_);
        tierDeep = max(tierDeep, clamp(0.5 + deep / aaT, 0.0, 1.0));
      }
      let lw = 0.013 * smoothstep(0.02, 0.09, thick);
      tierLine = max(tierLine, clamp(0.5 + (lw - abs(ddF - edge)) / aaT, 0.0, 1.0) * smoothstep(0.002, 0.006, lw));
    }
    let weight = smoothstep(-0.2, 0.25, crestU) * (1.0 - gate) * smoothstep(9.0, 15.0, amp) * fd2;
    tierShade *= weight;
    tierDeep *= weight * fd1;
    tierLine *= weight * fd1;
  }

  // analytic edges: these stay crisp close up and average cleanly far away
  let foam = clamp(0.5 + foamField / (min(fwidth(foamField) * 1.2, 4.0) + 1e-4), 0.0, 1.0);
  let pale = clamp(0.5 + paleField / (min(fwidth(paleField) * 1.2, 4.0) + 1e-4), 0.0, 1.0);

  var col = mix(pal(P_DEEP) * (1.0 - 0.14 * pocket), pal(P_MID), mid);
  if (calm > 0.001) {
    // the wiped gradation, its ripple strokes (paler as the water pales), and the surf
    var quiet = mix(pal(P_DEEP), mix(pal(P_MID), pal(P_PALE), 0.18), bay.tone * (1.0 - 0.6 * pocket));
    quiet = mix(quiet, mix(pal(P_MID), pal(P_PALE), 0.35), max(bay.wipe, 0.0) * 0.55 * (1.0 - pocket));
    quiet = mix(quiet, pal(P_DEEP) * 0.7, max(-bay.wipe, 0.0));
    quiet = mix(quiet, quiet * vec3f(0.6, 0.66, 0.76), bay.dark * (1.0 - 0.7 * bay.tone) * 0.9);
    quiet = mix(quiet, mix(pal(P_MID), pal(P_PALE), 0.36 + 0.4 * bay.tone * bay.tone + 0.16 * max(bay.wipe, 0.0)), bay.line * (1.0 - pocket));
    quiet = mix(quiet, pal(P_FOAM), bay.white);
    quiet = mix(quiet, pal(P_PALE), bay.lace);
    col = mix(col, quiet, calm);
  }
  col = mix(col, pal(P_DEEP) * 0.66, shadeCover); // (a cut block of colour, crisp however steep the water)
  col = mix(col, mix(pal(P_MID), pal(P_PALE), 0.7), hair);
  col = mix(col, pal(P_PALE), pale);
  col = mix(col, pal(P_FOAM), max(foam, fleck));
  col = mix(col, pal(P_PALE), tierShade * foam);
  col = mix(col, mix(pal(P_PALE), pal(P_MID), 0.72), tierLine * foam);
  col = mix(col, mix(pal(P_MID), pal(P_DEEP), 0.35), tierDeep * foam);
  col = mix(col, pal(P_PALE), inShade * foam);
  col = mix(col, mix(pal(P_PALE), pal(P_MID), 0.55), inRim * foam);
  col = mix(col, mix(pal(P_INK), pal(P_MID), 0.6), inLine * foam);
  col = mix(col, pal(P_PALE), hullCover.z);
  col = mix(col, pal(P_FOAM), hullCover.y);

  // far sea settles to a flat dark band under the horizon
  let far = smoothstep(500.0, 2600.0, dist);
  col = mix(col, pal(P_FAR), far * 0.9);

  var o: Ink;
  o.col = col;
  // region id for outlines: foam edges get a crisp key-block line while internal pale-blue
  // foam tiers share unified ID_FOAM (matching 3D claws so roots merge seamlessly with zero scribbles)
  let lineFade = 1.0 - smoothstep(0.2, 0.9, fw);
  let shoreFoam = bay.surf * calm;
  // (the surf along the sand is of one block with the foam the land is printed with, so no key
  // line is ruled along the water's edge through the middle of the white)
  o.id = ID_WATER + lineFade * max(max(max(pale, foam), max(hullCover.y, hullCover.z)), shoreFoam) * (ID_FOAM - ID_WATER);
  return o;
}
`;
