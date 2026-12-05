// The printing pass: turns the flat-coloured scene into a woodblock impression.
//   - key-block lines wherever depth or pigment region changes, with a hand-cut wobble
//   - baren streaks and paper showing through the darker pigments
//   - paper fibre, mottling and an aged border

// The grain of the sheet never moves, so it is worked out once for each size of canvas and laid
// down in two small textures (see Renderer.bakePaper): the line's wander and weight and the
// baren's passes in the first; fibre, tooth and uneven inking in the second.
export const paperShader = /* wgsl */ `
@group(0) @binding(0) var<uniform> size: vec4f; // canvas width, height
fn hash21(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.x, p.y, p.x) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
             mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
@vertex fn vsPaper(@builtin(vertex_index) vid: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((vid << 1u) & 2u), f32(vid & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}
struct Sheet { @location(0) a: vec4f, @location(1) b: vec4f };
@fragment fn fsPaper(@builtin(position) fc: vec4f) -> Sheet {
  let pp = fc.xy * (1080.0 / size.y); // keep paper features the same size at any resolution
  // washi: long fibres lying in every direction, a fine tooth, and slow mottling
  let f1 = vnoise(vec2f(pp.x * 0.012 + pp.y * 0.004, pp.y * 0.3 - pp.x * 0.1));
  let f2 = vnoise(vec2f(pp.x * 0.27 + pp.y * 0.16, pp.y * 0.011 - pp.x * 0.006) + 31.0);
  let f3 = vnoise(vec2f((pp.x + pp.y) * 0.19, (pp.x - pp.y) * 0.009) + 57.0);
  let fibre = max(max(smoothstep(0.8, 0.97, f1), smoothstep(0.82, 0.97, f2)), smoothstep(0.84, 0.97, f3));
  let streak = vnoise(pp * vec2f(0.0035, 0.085)) * 0.6 + vnoise(pp * vec2f(0.011, 0.27) + 9.0) * 0.4; // the baren's passes
  let grainN = vnoise(pp * 1.15) * 0.6 + vnoise(pp * 2.7 + 5.0) * 0.4;                              // paper tooth
  let mott = vnoise(pp * 0.011) * 0.6 + vnoise(pp * 0.035 + 3.0) * 0.4;                             // uneven inking
  var o: Sheet;
  o.a = vec4f(vnoise(pp / 43.0), vnoise(pp / 43.0 + 71.0), vnoise(pp / 105.0 + 13.0), streak);
  o.b = vec4f(fibre, grainN, mott, 0.0);
  return o;
}
`;

export const postShader = /* wgsl */ `
struct PostU {
  res: vec4f,   // scene width, height, 1/width, 1/height
  out: vec4f,   // canvas width, height, time, line width (scene pixels)
  ink: vec4f,   // ink colour, strength
  paper: vec4f, // paper colour, texture strength
  intro: vec4f, // the painting: opacity, dissolve into the world 0..1, living warp 0..1, -
  rect: vec4f,  // the painting's centre and half size on screen (uv)
  fx: vec4f,    // rain 0..1, lightning flash 0..1, night 0..1, wall colour mix
  wall: vec4f,  // gallery wall colour, -
  stroke: vec4f, // the carver's stroke passing over a held moment: centre (uv), radius, strength
  spare: vec4f,
};
@group(0) @binding(0) var<uniform> U: PostU;
@group(0) @binding(1) var colorTex: texture_2d<f32>;
@group(0) @binding(2) var auxTex: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
@group(0) @binding(4) var printTex: texture_2d<f32>;
@group(0) @binding(5) var clawTex: texture_2d_array<f32>; // the carved foam motifs (src/claws.js)
@group(0) @binding(6) var paperA: texture_2d<f32>;       // the sheet's grain (paperShader)
@group(0) @binding(7) var paperB: texture_2d<f32>;

// the print's aged paper against fresh: overall, and the extra toward the sheet's edges
const AGE = vec3f(0.974, 0.950, 0.899);
const AGE_EDGE = vec3f(0.912, 0.873, 0.795);

fn hash21(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.x, p.y, p.x) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
             mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

@vertex fn vsPost(@builtin(vertex_index) vid: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((vid << 1u) & 2u), f32(vid & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}

// The darkened border every frame gets (see the end of fsPost), as a factor at uv.
fn border(uv: vec2f) -> vec3f {
  let q = abs(uv - 0.5) * 2.0;
  let vig = smoothstep(0.55, 1.25, length(q * vec2f(0.9, 1.0)));
  let tone = U.paper.rgb / max(U.paper.r, max(U.paper.g, U.paper.b));
  return mix(vec3f(1.0), tone * mix(vec3f(1.0), tone, 0.3) * 0.86, vig * 0.4 * U.paper.w);
}
// What two centuries did to the print's sheet: the paper warmed and yellowed, more toward its
// edges, as a factor at a point of the sheet (matched to the impression on the wall).
fn aged(puv: vec2f, aspect: f32) -> vec3f {
  let q = (clamp(puv, vec2f(0.0), vec2f(1.0)) - 0.5) * vec2f(aspect, 1.0);
  let v = clamp((length(q) - 0.35) / 0.6, 0.0, 1.0);
  return AGE * mix(vec3f(1.0), AGE_EDGE, v);
}

// ---------------------------------------------------------------------------------------------
// The way in and the way out: a breaker made of the print's own blocks. It rears out of the top
// left of the sheet, swallows the whole view (cream claws, then the deep blue under them, ribbed
// and snowed with spray) and draws off to the lower right, leaving the other sea behind it. The
// two pictures change places only where it covers them, so no edge of either is ever cut.
// ---------------------------------------------------------------------------------------------
const CREAM = vec3f(0.944, 0.914, 0.838);
const PALEB = vec3f(0.690, 0.790, 0.808);
const MIDB = vec3f(0.232, 0.402, 0.598);
const DEEPB = vec3f(0.112, 0.176, 0.322);
const KEYB = vec3f(0.150, 0.232, 0.385);
const ROOT = 0.16; // where a motif's root sits in its card (ROOT_V in claws.js)

// A row of carved claws standing along a line: v runs along the line and w out from it (both in
// screen heights), cw apart, each about size across. Laid over c.
fn clawRow(c: vec3f, v: f32, w: f32, cw: f32, size: f32, seed: f32, px: f32) -> vec3f {
  var col = c;
  // (the line they stand on wanders, so that no row reads as a row)
  let wl = w + cw * (0.2 * sin(v * 5.7 + seed) + 0.11 * sin(v * 13.1 + seed * 2.3));
  if (wl < -size * 0.75 || wl > size * 1.9) { return col; }
  let i0 = floor(v / cw);
  for (var k = -2; k <= 2; k++) {
    let i = i0 + f32(k);
    let h = vec2f(hash21(vec2f(i, seed)), hash21(vec2f(i, seed + 7.3)));
    if (hash21(vec2f(i, seed + 5.7)) > 0.9) { continue; } // a gap here and there
    // a few great ones among many lesser, each rooted a little higher or lower and thrown its
    // own way
    let s = size * (0.58 + 0.8 * h.x * h.x + 0.1 * h.y);
    var a = (v - (i + 0.5 + (h.y - 0.5) * 0.5) * cw) / s;
    var b = wl / s + 0.34 * (hash21(vec2f(i, seed + 8.9)) - 0.5);
    let th = 0.7 * (hash21(vec2f(i, seed + 6.1)) - 0.5);
    let turned = vec2f(a * cos(th) - b * sin(th), a * sin(th) + b * cos(th));
    a = turned.x;
    b = turned.y;
    // (they lean as the water throws them)
    a -= 0.16 * b * b;
    if (hash21(vec2f(i, seed + 2.9)) > 0.62) { a = -a; }
    let uv = vec2f(a + 0.5, 1.0 - (b + ROOT));
    if (uv.x <= 0.004 || uv.x >= 0.996 || uv.y <= 0.004 || uv.y >= 0.996) { continue; }
    let pick = hash21(vec2f(i, seed + 4.1));
    let layer = select(select(select(6, 2, pick < 0.78), 1, pick < 0.52), 0, pick < 0.28);
    let m = textureSampleLevel(clawTex, samp, uv, layer, max(0.0, log2(512.0 * px / s)));
    if (m.r < 0.02) { continue; }
    let r = max(m.r, 0.02);
    var cc = mix(CREAM, PALEB, smoothstep(0.35, 0.65, m.g / r));
    cc = mix(cc, mix(KEYB, MIDB, 0.45), smoothstep(0.35, 0.65, m.b / r));
    cc = mix(cc, KEYB, smoothstep(0.22, 0.55, m.a / r)); // its outline
    col = mix(col, cc, smoothstep(0.3, 0.62, m.r));
  }
  return col;
}

// Round lobes along a line, 0 in the cusps.
fn lobes(v: f32, period: f32, seed: f32) -> f32 {
  let c = floor(v / period);
  let x = fract(v / period) * 2.0 - 1.0;
  return mix(0.35, 1.0, hash21(vec2f(c, seed))) * sqrt(max(1.0 - x * x, 0.0));
}

// Flecks of spray: round drops of bare paper, only a little out of true, as on the sheet, one
// chance to each cell of size cell; many fly with a smaller drop beside them.
fn flecks(q: vec2f, cell: f32, share: f32, seed: f32, px: f32) -> f32 {
  let g = q / cell;
  let i = floor(g);
  if (hash21(i + seed) > share) { return 0.0; }
  let o = vec2f(hash21(i + seed + 3.1), hash21(i + seed + 8.7));
  let c = 0.25 + 0.5 * o;
  var d = fract(g) - c;
  // each one turned and drawn out a very little its own way
  let turn = 6.2831853 * hash21(i + seed + 13.0);
  let ct = cos(turn); let st_ = sin(turn);
  d = vec2f(ct * d.x + st_ * d.y, (ct * d.y - st_ * d.x) * (1.0 + 0.25 * hash21(i + seed + 17.0)));
  let ang = atan2(d.y, d.x);
  let size = 0.045 + 0.17 * o.x * o.x;
  let rad = size * (1.0 + 0.04 * sin(ang * 2.0 + o.y * 30.0) + 0.03 * sin(ang * 3.0 + o.x * 17.0));
  var m = 1.0 - smoothstep(rad - px / cell, rad + px / cell, length(d));
  if (o.y > 0.4 && size < 0.15) {
    let mate = fract(g) - c - normalize(0.5 - c + vec2f(0.013, 0.007)) * size * 2.1;
    m = max(m, 1.0 - smoothstep(size * 0.46 - px / cell, size * 0.46 + px / cell, length(mate)));
  }
  return m;
}

// The surge laid over the sheet at progress D: print is the sheet, sea the living picture.
fn surge(uv: vec2f, print: vec3f, sea: vec3f, D: f32) -> vec3f {
  if (D < 0.0005) { return print; }
  if (D > 0.9995) { return sea; }
  let asp = U.out.x / U.out.y;
  let p = uv * vec2f(asp, 1.0);
  let px = 1.0 / U.out.y;
  let dir = normalize(vec2f(0.8, 0.6));
  let u = dot(p, dir);                       // along its travel
  let v = dot(p, vec2f(-dir.y, dir.x));      // along its crest
  let span = dot(vec2f(asp, 1.0), dir);
  // quick to arrive and to leave, slow while it holds the eye
  let go = D + 0.1 * sin(6.2831853 * D);
  let body = span * 0.78 + 0.72;
  let F = -0.62 + go * (span + body + 1.16)
    + 0.085 * sin(v * 4.1 + 1.3 + D * 2.0) + 0.028 * sin(v * 9.7 - D * 5.0) + 0.05 * (vnoise(vec2f(v * 4.0, D * 3.0)) - 0.5);
  let T = F - body + 0.062 * sin(v * 5.3 + 4.0) + 0.026 * sin(v * 11.0 + D * 4.0);
  var col = select(print, sea, u < 0.5 * (F + T));

  let sf = F - u; // depth behind the front
  let st = u - T; // height above the tail
  let aa = px * 1.2;

  // spray flung ahead of it and left hanging behind
  {
    let ahead = smoothstep(0.62, 0.12, -sf) * step(sf, 0.0);
    let behind = smoothstep(0.4, 0.05, -st) * step(st, 0.0);
    let near = max(ahead, behind);
    if (near > 0.0) {
      let q = p + dir * D * 0.35;
      var s = flecks(q, 0.045, near * 0.75, 11.0, px);
      s = max(s, flecks(q * 1.0 + 0.37, 0.019, near * near * 0.8, 23.0, px));
      col = mix(col, CREAM, s);
    }
  }

  // the deep water under it, ribbed as the hollow of the great wave is, and snowed with spray
  let front = 0.44 + 0.07 * lobes(v, 0.19, 5.0) + 0.035 * lobes(v + 0.07, 0.071, 9.0); // depth of the leading foam
  let tail = 0.2 + 0.05 * lobes(v + 0.11, 0.16, 15.0) + 0.025 * lobes(v, 0.06, 19.0);
  if (st > 0.0 && sf > 0.12) {
    var water = DEEPB;
    let up = clamp((sf - front) / max(body - front - tail, 0.2), 0.0, 1.0); // 0 under the claws
    // the ribs sweep round a centre that travels with the wave, as round the hollow of a curl
    let hub = dir * (F - 1.1) - vec2f(-dir.y, dir.x) * 1.75;
    let rel = p - hub;
    let far = length(rel);
    let q = atan2(rel.y, rel.x) * 21.0 + 4.2 * far * far * 0.55 + 0.8 * sin(far * 3.1);
    let r = hash21(vec2f(floor(q), 41.0));
    let tri = abs(fract(q) - 0.5) * 2.0;
    let w = mix(0.2, 0.86, r) * smoothstep(0.92, 0.18, up + 0.25 * (r - 0.5));
    let aq = px * 34.0 / max(far, 0.4);
    water = mix(water, MIDB, (1.0 - smoothstep(w - aq, w + aq, tri)) * smoothstep(0.03, 0.09, w));
    water = mix(water, mix(MIDB, PALEB, 0.75), (1.0 - smoothstep(0.03, 0.03 + aq, abs(tri - w * 0.6))) * step(0.55, r) * smoothstep(0.3, 0.5, w));
    let q2 = vec2f(v, u - D * 1.7);
    var snow = flecks(q2, 0.036, 0.62 * smoothstep(0.55, 0.0, up), 51.0, px);
    snow = max(snow, flecks(q2 + 0.21, 0.095, 0.32, 67.0, px));
    water = mix(water, CREAM, snow);
    col = mix(col, water, smoothstep(0.0, aa, st) * smoothstep(0.12, 0.12 + aa, sf));
  }

  // the trailing foam, its claws raking back
  if (st > -0.45 && st < tail + 0.42) {
    // (claws first, reaching up into the blue and down over the water left behind)
    col = clawRow(col, v + 0.06, st - tail + 0.04, 0.15, 0.24, 71.0, px);
    col = clawRow(col, v + 0.13, st - tail + 0.09, 0.27, 0.36, 77.0, px);
    let shade = tail - st - 0.085 * lobes(v + 0.2, 0.17, 31.0) - 0.03 * lobes(v, 0.067, 37.0);
    let f = mix(PALEB, CREAM, smoothstep(-aa, aa, shade));
    col = mix(col, f, smoothstep(-aa, aa, st) * (1.0 - smoothstep(tail - 0.05 - aa, tail - 0.05 + aa, st)));
    col = clawRow(col, v, 0.07 - st, 0.19, 0.28, 83.0, px);
    col = clawRow(col, v + 0.1, 0.12 - st, 0.31, 0.4, 91.0, px);
  }

  // the leading foam: a claw fringe under it, the cream, and the great hooks thrown forward
  if (sf > -0.72 && sf < front + 0.42) {
    col = clawRow(col, v, sf - front + 0.07, 0.14, 0.24, 97.0, px);
    col = clawRow(col, v + 0.09, sf - front + 0.015, 0.23, 0.33, 103.0, px);
    let on = smoothstep(0.02 - aa, 0.02 + aa, sf) * (1.0 - smoothstep(front - 0.055 - aa, front - 0.055 + aa, sf));
    // washes of ice blue under the upper rows: rounded clouds of it, scalloped underneath
    let low = 0.19 + 0.045 * lobes(v + 0.3, 0.093, 111.0);
    let wash = min(sf - low, low + 0.155 * lobes(v + 0.13, 0.37, 117.0) - 0.035 - sf);
    let f = mix(CREAM, PALEB, smoothstep(-aa, aa, wash));
    col = mix(col, f, on);
    col = clawRow(col, v + 0.047, 0.33 - sf, 0.2, 0.25, 131.0, px);
    col = clawRow(col, v + 0.12, 0.16 - sf, 0.25, 0.34, 139.0, px);
    col = clawRow(col, v, 0.055 - sf, 0.33, 0.52, 149.0, px);
  }
  return col;
}

// The original print, hung on a wall, and the way it gives way to the living sea: first the
// printed water begins to heave, then the living sea washes across the sheet from the lower left.
fn printLayer(uv: vec2f, pp: vec2f, scene: vec3f) -> vec3f {
  let t = U.out.z;
  let r = (uv - U.rect.xy) / U.rect.zw;         // -1..1 across the sheet
  let puv = r * 0.5 + 0.5;
  let aspect = (U.rect.z * U.out.x) / (U.rect.w * U.out.y);
  // the wall: deep indigo with a faint seigaiha (wave-scale) pattern
  var col = U.wall.rgb;
  {
    let g = pp / 46.0;
    let row = floor(g.y * 2.0);
    let c = vec2f(fract(g.x + 0.5 * (row - 2.0 * floor(row / 2.0))) - 0.5, fract(g.y * 2.0) * 0.5);
    var arcs = 0.0;
    for (var i = 0; i < 2; i++) {
      let cc = c + vec2f(0.0, 0.5 * f32(i));
      let d = length(cc);
      arcs = max(arcs, step(d, 0.5) * step(0.0, cc.y) * (0.5 + 0.5 * cos(d * 62.8)));
    }
    col *= 1.0 + 0.16 * arcs;
    let q = (uv - 0.5) * 2.0;
    col *= 1.0 - 0.45 * smoothstep(0.3, 1.5, length(q));
  }
  // the sheet's shadow, its paper margin, and the print itself
  let e = max(abs(r.x) - 1.0, (abs(r.y) - 1.0) / aspect) * U.rect.z * U.out.x; // pixels outside the sheet
  let margin = 13.0 / (1080.0 / U.out.y);
  let off = (uv - U.rect.xy - vec2f(0.004, 0.009)) / U.rect.zw;
  let es = max(abs(off.x) - 1.0, (abs(off.y) - 1.0) / aspect) * U.rect.z * U.out.x;
  col *= 1.0 - 0.5 * (1.0 - smoothstep(margin - 4.0, margin + 34.0, es));
  if (e < margin) {
    let grain = vnoise(pp * 1.15) * 0.6 + vnoise(pp * 2.7 + 5.0) * 0.4;
    col = U.paper.rgb * (1.02 - 0.05 * grain);
    col = mix(col, U.ink.rgb, (1.0 - smoothstep(0.6, 1.6, abs(e - 1.2))) * 0.55);
  }
  // (the print is sampled at the size it lies on screen, from its own smaller copies)
  let lod = max(0.0, log2(f32(textureDimensions(printTex).x) / max(2.0 * U.rect.z * U.out.x, 1.0)));
  if (e < 0.0) {
    // which parts of the sheet are water? the printed blues, and everything outside the sky
    let base = textureSampleLevel(printTex, samp, puv, lod).rgb;
    let blue = smoothstep(0.02, 0.14, base.b - base.r);
    let sky = smoothstep(0.0, 0.16, puv.x - 0.5) * smoothstep(0.0, 0.14, 0.6 - puv.y);
    let water = max(blue, 1.0 - sky);
    // (it settles as the living sea washes in, so the two never sit out of step)
    // (and it lies still at the sheet's edges, so the heave never pulls the border in)
    let rim = min(min(puv.x, 1.0 - puv.x), min(puv.y, 1.0 - puv.y));
    let W = U.intro.z * water * (1.0 - smoothstep(0.0, 0.3, U.intro.y)) * smoothstep(0.004, 0.03, rim);
    let heave = W * vec2f(
      0.0042 * sin(puv.y * 21.0 + t * 1.9 + puv.x * 6.0) + 0.002 * sin(puv.y * 47.0 - t * 2.7),
      0.0075 * sin(puv.x * 13.0 - t * 1.5) + 0.0038 * sin(puv.x * 31.0 + puv.y * 17.0 - t * 2.6));
    col = textureSampleLevel(printTex, samp, puv + heave, lod).rgb;
  }
  // Where the sea shows through it carries the same age as the sheet around it, so it never looks
  // pasted on; the age lifts as the sea comes alive.
  let age = aged(puv, aspect) * border(clamp(puv, vec2f(0.0), vec2f(1.0))) / border(uv);
  let sea = scene * mix(age, vec3f(1.0), smoothstep(0.55, 1.0, U.intro.y));
  var D = U.intro.y;
  // (on the way out the sheet has not yet left the screen's edges while the breaker is on it)
  if (U.intro.w > 0.5 && e > 0.0) { D = 0.0; }
  var out_ = surge(uv, col, sea, D);
  if (D > 0.0005 && D < 0.9995) {
    // pulled on the same paper
    let grain = vnoise(pp * 1.15) * 0.6 + vnoise(pp * 2.7 + 5.0) * 0.4;
    out_ *= 1.0 - U.paper.w * 0.07 * (grain - 0.5) * 2.0;
  }
  return out_;
}

@fragment fn fsPost(@builtin(position) fc: vec4f) -> @location(0) vec4f {
  let uv = fc.xy / U.out.xy;
  let k = 1080.0 / U.out.y;      // keep paper features the same size at any resolution
  let pp = fc.xy * k;
  let px = U.res.zw;

  // the carver's hand: lines wander a little and swell and thin along their length
  let sheetA = textureLoad(paperA, vec2i(fc.xy), 0);
  let sheetB = textureLoad(paperB, vec2i(fc.xy), 0);
  let wob = (sheetA.xy - 0.5) * 2.4;
  let swell = 0.62 + 0.85 * sheetA.z;
  // A held moment: the carver's stroke passes out over the picture from what is being looked at,
  // and behind it the key block cuts deeper for a while, the line heavier and blacker.
  var cut = 0.0;
  if (U.stroke.w > 0.0) {
    let q = (uv - U.stroke.xy) * vec2f(U.out.x / U.out.y, 1.0);
    let d = length(q) + (vnoise(pp / 95.0) - 0.5) * 0.07 + (vnoise(pp / 31.0) - 0.5) * 0.03;
    let behind = smoothstep(U.stroke.z + 0.03, U.stroke.z - 0.03, d);
    let front = 1.0 - smoothstep(0.0, 0.07, abs(d - U.stroke.z));
    cut = U.stroke.w * max(behind * 0.6, front);
  }
  let lw = U.out.w * swell * (1.0 + 0.9 * cut);
  let suv = uv + wob * px;

  let a0 = textureSampleLevel(auxTex, samp, suv, 0.0);
  let aL = textureSampleLevel(auxTex, samp, suv - vec2f(lw * px.x, 0.0), 0.0);
  let aR = textureSampleLevel(auxTex, samp, suv + vec2f(lw * px.x, 0.0), 0.0);
  let aU = textureSampleLevel(auxTex, samp, suv - vec2f(0.0, lw * px.y), 0.0);
  let aD = textureSampleLevel(auxTex, samp, suv + vec2f(0.0, lw * px.y), 0.0);

  // 1/distance is linear across a flat surface on screen, so its second difference isolates
  // true silhouettes and folds and ignores smooth water receding to the horizon.
  let z0 = 1.0 / max(a0.x, 0.05);
  let zL = 1.0 / max(aL.x, 0.05);
  let zR = 1.0 / max(aR.x, 0.05);
  let zU = 1.0 / max(aU.x, 0.05);
  let zD = 1.0 / max(aD.x, 0.05);
  let zmax = max(max(max(zL, zR), max(zU, zD)), z0);
  // A true silhouette steps on one side only; a facet crease on receding water changes slope
  // slightly on both. Weigh each axis by how one-sided its step is.
  let ax = zL - z0; let bx = zR - z0;
  let ay = zU - z0; let by = zD - z0;
  let sx = abs(ax + bx) * smoothstep(0.42, 0.78, abs(ax + bx) / (abs(ax) + abs(bx) + 1e-9));
  let sy = abs(ay + by) * smoothstep(0.42, 0.78, abs(ay + by) / (abs(ay) + abs(by) + 1e-9));
  let lap = (sx + sy) / zmax;
  let nearDist = 1.0 / zmax;
  // Inside unified foam masses (ID_FOAM = 0.56), suppress shallow sub-pixel depth steps between
  // overlapping foam petals so interior foam stays clean two-tone woodblock without 1px seam noise,
  // while keeping bold key-block ink on true silhouettes against sky/water and dramatic overhangs.
  let minId = min(min(min(aL.y, aR.y), min(aU.y, aD.y)), a0.y);
  let maxId = max(max(max(aL.y, aR.y), max(aU.y, aD.y)), a0.y);
  let inFoam = step(0.53, minId) * step(maxId, 0.59);
  let lo = mix(0.11, 0.05, smoothstep(40.0, 400.0, nearDist)) * mix(1.0, 2.5, inFoam);
  var edge = smoothstep(lo, lo * 2.6, lap);
  edge *= 1.0 - smoothstep(1500.0, 5000.0, nearDist);
  // Where one sheet of water merely steps onto another with the same facing (a seam between
  // meshes, a ripple at a grazing angle) there is no silhouette to draw. Real silhouettes turn.
  let turn = max(max(length(aL.zw - a0.zw), length(aR.zw - a0.zw)), max(length(aU.zw - a0.zw), length(aD.zw - a0.zw)));
  edge *= max(smoothstep(0.06, 0.2, turn), smoothstep(lo * 5.0, lo * 9.0, lap));

  // pigment-region boundaries
  let idd = max(max(abs(aL.y - a0.y), abs(aR.y - a0.y)), max(abs(aU.y - a0.y), abs(aD.y - a0.y)));
  edge = max(edge, smoothstep(0.02, 0.07, idd));

  var col = textureSampleLevel(colorTex, samp, uv, 0.0).rgb;
  // A slit a few pixels across between two overlapping claws prints as a little black cross in
  // the middle of the cream. Where foam all but rings so small a mark, the block is left whole.
  if (edge > 0.04 && maxId > 0.53 && minId < 0.53) {
    let rr = max(U.res.y / 1080.0, 0.7) * 5.5;
    var n = 0.0;
    var tone = vec3f(0.0);
    for (var i = 0; i < 8; i++) {
      let a = f32(i) * 0.7853982 + 0.39;
      let at = suv + vec2f(cos(a), sin(a)) * rr * px;
      let id = textureSampleLevel(auxTex, samp, at, 0.0).y;
      if (id > 0.53 && id < 0.59) { n += 1.0; tone += textureSampleLevel(colorTex, samp, at, 0.0).rgb; }
    }
    if (n > 6.5) {
      edge = 0.0;
      if (dot(col, vec3f(0.3, 0.59, 0.11)) < 0.55) { col = tone / n; }
    }
  }
  let lum0 = dot(col, vec3f(0.3, 0.59, 0.11));

  // --- pigment laid on paper
  let T = U.paper.w;
  let paper = U.paper.rgb;
  let fibre = sheetB.x;
  let grainN = sheetB.y;
  let mott = sheetB.z;
  let streak = sheetA.w;
  let dark = 1.0 - lum0;
  col = mix(col, paper, T * dark * dark * (0.2 * smoothstep(0.66, 0.9, grainN) + 0.035 * fibre));
  col *= 1.0 - T * 0.04 * (mott - 0.5) * 2.0;
  col *= 1.0 - T * 0.05 * (grainN - 0.5) * 2.0;
  col *= 1.0 - T * 0.018 * (1.0 - dark) * smoothstep(0.35, 0.75, streak);
  col *= 1.0 - T * 0.02 * (1.0 - dark) * fibre;

  // --- key block
  let inkBreak = 1.0 - T * 0.3 * smoothstep(0.6, 0.9, grainN);
  col = mix(col, U.ink.rgb, clamp(edge * U.ink.a * inkBreak * (1.0 + 0.3 * cut), 0.0, 1.0));

  // --- age: a warm, slightly darker border
  let q = abs(uv - 0.5) * 2.0;
  let vig = smoothstep(0.55, 1.25, length(q * vec2f(0.9, 1.0)));
  let tone = U.paper.rgb / max(U.paper.r, max(U.paper.g, U.paper.b));
  col = mix(col, col * tone * mix(vec3f(1.0), tone, 0.3) * 0.86, vig * 0.4 * T);

  // --- rain, cut as Hiroshige cut the sudden shower: thousands of long hairlines at two angles
  // that cross one another, dense in gusts and thinner between, some black and some faint
  if (U.fx.x > 0.003) {
    var rain = 0.0;
    var pale = 0.0;
    var gustSum = 0.0;
    var blow = 0.0;
    let k = max(f32(textureDimensions(colorTex).y) / 1080.0, 0.7); // lines keep their weight at any size
    let sp = pp / k;
    for (var i = 0; i < 4; i++) {
      let fi = f32(i);
      let odd = f32(i & 1);
      let slant = mix(0.215, 0.075, odd) + 0.012 * fi + 0.014 * sin(sp.y * 0.0021 + fi * 2.0);
      let gap = 10.0 + 4.6 * fi;
      let qx = sp.x + sp.y * slant;
      // (each pair of curtains rides the same gust: one blow, cut at two angles)
      if (i == 0 || i == 2) { blow = smoothstep(0.18, 0.82, vnoise(vec2f(qx * 0.0038 - U.out.z * (0.75 + 0.2 * fi), sp.y * 0.0013 + fi * 13.0))); }
      let gust = blow;
      gustSum += gust;
      let cx = floor(qx / gap);
      let h = hash21(vec2f(cx, 3.0 + fi * 17.0));
      let lx = (fract(qx / gap) - 0.5) * gap + (h - 0.5) * gap * 0.72;
      let stride = 620.0 + 720.0 * h + 90.0 * fi;
      let run = fract(sp.y / stride - U.out.z * (1.5 + 1.1 * h + 0.2 * fi) + h * 9.0);
      let lenFrac = 0.55 + 0.34 * hash21(vec2f(cx, 29.0 + fi));
      let taper = smoothstep(0.0, 0.1, run) * smoothstep(lenFrac, lenFrac * 0.7, run);
      let density = (0.26 + 0.6 * gust) * U.fx.x * mix(1.0, 0.72, fi / 3.0);
      let on = step(1.0 - density, hash21(vec2f(cx, 8.0 + fi * 5.0)));
      let halfW = 0.5 + 0.3 * hash21(vec2f(cx, 61.0 + fi));
      let line = (1.0 - smoothstep(halfW * 0.35, halfW + 0.35 / k, abs(lx))) * taper * on;
      if (i < 3) { rain = max(rain, line * mix(0.55, 1.0, h)); } else { pale = line; }
    }
    let fgSoft = mix(0.3, 1.0, smoothstep(3.2, 15.0, nearDist));
    // (under the rain the whole sheet is damped down a shade toward the ink)
    col = mix(col, vec3f(dot(col, vec3f(0.3, 0.59, 0.11))) * vec3f(0.9, 0.95, 1.04), 0.16 * U.fx.x);
    // black lines over the light places; over the darkest water they must be cut pale to be seen
    let rainTint = mix(U.ink.rgb * 0.7, mix(U.ink.rgb, U.paper.rgb * 0.88, 0.46), smoothstep(0.68, 0.86, dark));
    col = mix(col, rainTint, rain * (0.58 + 0.2 * (gustSum / 4.0)) * U.fx.x * fgSoft);
    col = mix(col, U.paper.rgb * 0.86, pale * 0.34 * U.fx.x * fgSoft);
  }
  // --- lightning lights the whole sheet for an instant
  col = mix(col, U.paper.rgb, U.fx.y * 0.16);

  if (U.intro.x > 0.001) { col = mix(col, printLayer(uv, pp, col), U.intro.x); }
  return vec4f(col, 1.0);
}
`;
