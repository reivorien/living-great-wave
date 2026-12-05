// WGSL for everything drawn into the scene: open sea, great-wave patches, foam claws, spray,
// boats, sky and Mount Fuji. Each is appended to common + water (see renderer.js).

// ---------------------------------------------------------------------------------------------
// Open sea: a polar grid centred on the camera. One radial strip of quads is instanced around
// the circle, so any wedge of the sea is a single draw with a tiny vertex buffer.
// ---------------------------------------------------------------------------------------------
export const oceanShader = /* wgsl */ `
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) rest: vec2f,
  @location(1) wpos: vec3f,
  @location(2) nrm: vec3f,
};

fn ringRadius(i: f32) -> f32 { return G.grid.z * (exp(G.grid.w * i / G.grid.x) - 1.0); }

@vertex fn vsOcean(@location(0) a: vec2f, @builtin(instance_index) inst: u32) -> VOut {
  let theta = (f32(inst) + a.y) * TAU / G.grid.y;
  let dir = vec2f(sin(theta), -cos(theta));
  var o: VOut;
  if (a.x > G.grid.x - 0.5) {
    // outermost ring: a flat skirt out to the horizon
    let far = G.boat.zw + dir * 400000.0;
    o.rest = far;
    o.wpos = vec3f(far.x, 0.0, far.y);
    o.nrm = vec3f(0.0, 1.0, 0.0);
  } else {
    // (past some eighty metres the rings lie closer than a pixel apart: every other one is
    // folded onto its neighbour there)
    let fold = 2.0 * floor(G.grid.x * 0.21);
    var ix = a.x;
    var wide = 1.0;
    if (ix > fold) { ix = fold + 2.0 * floor((ix - fold) * 0.5); wide = 2.0; }
    let r = ringRadius(ix);
    let sp = max(r * G.grid.w / G.grid.x * wide, 0.05);
    let rest = G.boat.zw + dir * r;
    let at = surfaceFlatTri(rest, sp, max(sp * 0.5, 0.12));
    o.rest = rest;
    o.wpos = at.o;
    o.nrm = cross(at.z - at.o, at.x - at.o);
  }
  o.clip = G.viewProj * vec4f(bailed(o.wpos), 1.0);
  return o;
}

@fragment fn fsOcean(in: VOut) -> FragOut {
  let fwv = fwidth(in.rest);
  let dist = distance(in.wpos, G.camPos.xyz);
  let ink = shadeWater(in.rest, in.wpos, length(fwv) * 0.6, fwv.y, dist);
  // Inside a great wave's footprint its own patch draws the water (curl included).
  let q = heroAt(in.rest);
  if (q.on > 0.5) {
    let H = G.heroes[q.slot];
    if (q.s > 3.0 - H.b.x && q.s < G.counts.z - 3.0 && abs(q.l) < H.a.w - 3.0) { discard; }
  }
  return fragOut(ink.col, ink.id, in.wpos, normalize(in.nrm));
}
`;

// ---------------------------------------------------------------------------------------------
// Great-wave patch: a dense grid in the wave's own frame, bent into the curl.
// ---------------------------------------------------------------------------------------------
export const heroShader = /* wgsl */ `
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) rest: vec2f,
  @location(1) wpos: vec3f,
  @location(2) nrm: vec3f,
};

@vertex fn vsHero(@location(0) uv: vec2f, @builtin(instance_index) inst: u32) -> VOut {
  let slot = i32(G.visible[inst / 4u][inst % 4u]);
  let H = G.heroes[slot];
  let wb = H.b.x;
  let wf = H.b.y;
  // Rows are spent where the surface curls: the crown and the hollow face.
  let u = uv.x;
  var s: f32;
  if (u < 0.2) { s = mix(-wb - 2.0, -10.0, u / 0.2); }
  else if (u < 0.5) { s = mix(-10.0, 0.0, (u - 0.2) / 0.3); }
  else if (u < 0.85) { s = mix(0.0, wf, (u - 0.5) / 0.35); }
  else { s = mix(wf, G.counts.z, (u - 0.85) / 0.15); }
  let l = (uv.y * 2.0 - 1.0) * H.a.w;
  let rest = vec2f(H.a.x + G.hero.x + s - crestOff(H, l), H.a.y + l);
  let sp = max(distance(rest, G.boat.zw) * G.grid.w / G.grid.x, 0.05);
  let e = 0.1;
  let c = surfaceCurledTri(rest, sp, e);
  // Feather the outer 3m overlap margin smoothly into surfaceFlat so the patch meets the polar
  // sea with zero normal or height step (eliminating stray trough seam lines).
  let rim = min(min(smoothstep(0.0, 0.06, u), smoothstep(0.0, 0.06, 1.0 - u)),
                min(smoothstep(0.0, 0.05, uv.y), smoothstep(0.0, 0.05, 1.0 - uv.y)));
  var wpos = c.o;
  var nrm = cross(c.z - c.o, c.x - c.o);
  if (rim < 0.999) {
    let f = surfaceFlatTri(rest, sp, e);
    wpos = mix(f.o, wpos, rim);
    nrm = mix(cross(f.z - f.o, f.x - f.o), nrm, rim);
  }
  var o: VOut;
  o.rest = rest;
  o.wpos = wpos;
  o.nrm = nrm;
  o.clip = G.viewProj * vec4f(bailed(o.wpos), 1.0);
  return o;
}

@fragment fn fsHero(in: VOut) -> FragOut {
  let fwv = fwidth(in.rest);
  let dist = distance(in.wpos, G.camPos.xyz);
  let ink = shadeWater(in.rest, in.wpos, length(fwv) * 0.6, fwv.y, dist);
  return fragOut(ink.col, ink.id, in.wpos, normalize(in.nrm));
}
`;

// ---------------------------------------------------------------------------------------------
// Foam claws. Each is a carved motif (src/claws.js) on a card that stands out from the water
// along its own direction and turns about it to face the eye, so it always shows its cut shape.
// They crowd the breaking lip and the head of the curl, run along the skyline, and hang from the
// two lines where the cream ends on the face and on the back.
// ---------------------------------------------------------------------------------------------
export const clawShader = /* wgsl */ `
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) wpos: vec3f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) layer: i32,
  @location(3) @interpolate(flat) lines: f32,
};

// The rest offset s at which a great wave's face (or back) stands at a given share of its height.
fn faceAt(want: f32, wf: f32, toe: f32) -> f32 {
  var lo = 0.0;
  var hi = wf;
  for (var i = 0; i < 9; i++) {
    let s = 0.5 * (lo + hi);
    let f = clamp(1.0 - s / wf, 0.0, 1.0);
    let g = max(1.0 - s / (4.5 * toe), 0.0);
    let tr = sin(clamp((s - wf * 0.6) / 26.0, 0.0, 1.0) * PI);
    if (0.82 * f * f * (3.0 - 2.0 * f) + 0.18 * g * g * g - 0.1 * tr * tr > want) { lo = s; } else { hi = s; }
  }
  return 0.5 * (lo + hi);
}
fn backAt(want: f32, wb: f32) -> f32 {
  var lo = 0.0;
  var hi = 1.0;
  for (var i = 0; i < 9; i++) {
    let b = 0.5 * (lo + hi);
    if (mix(b * b * (3.0 - 2.0 * b), pow(b, 1.7), 0.85) > want) { hi = b; } else { lo = b; }
  }
  return (0.5 * (lo + hi) - 1.0) * wb;
}

const Z_LIP = 0.23;  // shares of a wave's claws given to each place
const Z_HEAD = 0.28;
const Z_SKY = 0.50;
const Z_FACE = 0.84;

@vertex fn vsClaw(@builtin(vertex_index) vid: u32, @builtin(instance_index) inst: u32) -> VOut {
  let per = u32(G.counts.x);
  let vi = inst / per;
  let c = f32(inst % per);
  let n = f32(per);
  let slot = i32(G.visible[vi / 4u][vi % 4u]);
  let H = G.heroes[slot];
  let seed = H.b.w * 97.0;
  let h = hash22(vec2f(c + 3.0, seed + 1.0));
  let h2 = hash22(vec2f(c + 29.0, seed + 8.0));
  let h3 = hash22(vec2f(c + 71.0, seed + 15.0));
  let f = (c + 0.5) / n;
  let zone = i32(f >= Z_LIP) + i32(f >= Z_HEAD) + i32(f >= Z_SKY) + i32(f >= Z_FACE);

  // where along the crest: spread evenly within each place, then jittered
  var z0 = 0.0;
  var z1 = Z_LIP;
  if (zone == 1) { z0 = Z_LIP; z1 = Z_HEAD; }
  else if (zone == 2) { z0 = Z_HEAD; z1 = Z_SKY; }
  else if (zone == 3) { z0 = Z_SKY; z1 = Z_FACE; }
  else if (zone == 4) { z0 = Z_FACE; z1 = 1.0; }
  let across = clamp((f - z0) / (z1 - z0) + (h.x - 0.5) * 1.3 / ((z1 - z0) * n), 0.0, 1.0);
  var uCrest: f32;
  if (zone == 0) { uCrest = mix(-0.88, 0.97, pow(across, 0.78)); }
  else if (zone == 1) { uCrest = mix(0.2, 0.98, across); }
  else if (zone == 2) { uCrest = mix(-0.97, 0.9, across); }
  else if (zone == 3) { // (nearly half of these are saved for the long left shoulder, which wants a fringe)
    uCrest = select(mix(-0.93, 0.6, (across - 0.45) / 0.55), mix(0.6, 0.965, across / 0.45), across < 0.45);
  }
  else { uCrest = mix(-0.95, 0.92, across); }
  let l = uCrest * H.a.w;
  let zc = H.a.y + l;
  let relax = heroRelax(H, zc);
  let curl = curlAmount(H, l, relax);
  let xc = H.a.x + G.hero.x - crestOff(H, l); // rest x of the crest line here
  let wbScale = clamp(H.b.x / 24.0, 0.85, 1.55);

  // the place on the wave
  var s: f32;
  var edgeOk = 1.0;
  var mid = 0.0; // > 0 for a claw on the second line, half way down the face
  var rear = false;
  let lain = smoothstep(0.1, 0.45, relax); // 1 where the wave has lain down for the boat
  if (zone == 0) { s = mix(mix(-0.15, 0.55, h.y), mix(0.4, 3.8, h.y), lain); }
  else if (zone == 1) { s = mix(-1.6, 1.0, h.y); }
  else if (zone == 2) { s = mix(mix(-4.0, -0.7, h.y) * wbScale, mix(1.4, 6.4, h.y), lain); }
  else {
    let bump = heroBump(H, 0.0, l, relax);
    let aloc = max(bump.y, 0.01);
    let A = max(H.a.z, 0.01);
    let p = vec2f(xc, zc);
    if (zone == 3) {
      let share = clamp(aloc / A, 0.0, 1.0);
      var tEdge = faceReach(uCrest, share) + faceDepth(curl / 3.0) * faceScale(uCrest, share) * (foamBreath(p) + faceRag(p) + easeDraw(relax)) - 0.055 + 0.035 * h.y;
      let mp = midPatch(zc, uCrest, share) * (1.0 - relax);
      var want = (BEND_BASE + tEdge * (1.0 - BEND_BASE)) * A / aloc;
      if (h2.x < 0.5 && mp > 0.6) {
        // half of these hang from its lower edge and half rear up from the upper one
        mid = mp;
        rear = h2.x < 0.13;
        // (those that hang are rooted at its lower edge, so that they dangle into the blue and
        // their cut lines never scribble across the white)
        want = midLine(zc) + select(-0.03 + 0.016 * h.y, 0.045 * mp + 0.02 * h.y, rear);
      }
      edgeOk = 1.0 - smoothstep(0.99, 1.04, want);
      s = faceAt(min(want, 0.992), mix(H.b.y, 34.0, relax), H.b.y);
    } else {
      let hEdge = backReach(uCrest) - backNoise(p) + 0.18 * (foamBreath(p) + backRag(p) + easeDraw(relax)) + 0.03 + 0.07 * h.y;
      let want = hEdge * A / aloc;
      edgeOk = 1.0 - smoothstep(0.99, 1.04, want);
      s = backAt(min(want, 0.992), H.b.x);
    }
  }
  let rest = vec2f(xc + s, zc);
  let sp = max(distance(rest, G.boat.zw) * G.grid.w / G.grid.x, 0.05);
  let P = surfaceCurled(rest, sp);

  // the frame of the bent fin here: F runs up the spine toward the tip, U out of its back
  let F = vec3f(sin(P.phi), cos(P.phi), 0.0);
  let U = vec3f(-cos(P.phi), sin(P.phi), 0.0);
  let lat = vec3f(0.0, 0.0, 1.0);

  var O: vec3f;      // the way the claw reaches
  var K: vec3f;      // the way its hooks turn
  var size: f32;
  var layer: i32;
  var grow: f32;     // how far this part of the wave is ready to throw claws
  // gathered into bunches along the crest, with open sky between
  let bunch = smoothstep(0.24, 0.66, vnoise(vec2f(l * 0.13 + f32(zone) * 7.3, seed)));
  let curling = smoothstep(0.55, 1.45, curl);
  if (zone == 0) {
    O = F + U * mix(0.05, 0.55, h2.x);
    K = -U;
    size = mix(3.8, 7.6, h2.y * h2.y) * (1.0 + 0.4 * smoothstep(0.1, 0.8, uCrest)) * (0.6 + 0.6 * bunch);
    layer = select(select(2, 1, h3.x > 0.3), 0, h3.x > 0.62);
    grow = smoothstep(0.42, 0.78, P.t) * curling;
  } else if (zone == 1) {
    O = F * mix(0.5, 1.0, h2.x) + U * mix(0.25, 0.9, h3.y);
    K = F - U;
    size = mix(5.5, 9.5, h2.y) * (0.75 + 0.35 * smoothstep(0.4, 0.9, uCrest));
    layer = select(select(0, 1, h3.x > 0.36), 6, h3.x > 0.6);
    grow = smoothstep(0.5, 0.85, P.t) * smoothstep(0.9, 1.8, curl);
  } else if (zone == 2) {
    O = U * mix(0.7, 1.1, h2.x) + F * mix(0.15, 0.8, h3.y);
    K = F - U * 0.4;
    // (measured against the crest's own height here, so the lower shoulders carry smaller ones)
    let local = clamp(heroBump(H, 0.0, l, relax).y / max(H.a.z, 0.01), 0.0, 1.0);
    size = mix(2.2, 6.4, h2.y * h2.y) * (0.25 + 1.05 * bunch) * sqrt(local);
    layer = select(select(0, 2, h3.x > 0.25), 3, h3.x > 0.62);
    grow = smoothstep(0.52, 0.84, P.t / max(local, 0.3)) * smoothstep(0.3, 1.25, curl) * smoothstep(0.08, 0.3, bunch) * smoothstep(0.3, 0.6, local) * smoothstep(-0.84, -0.62, uCrest);
  } else {
    // down the face, or down the back
    let ds = select(-0.7, 0.7, zone == 3);
    let Q = surfaceCurled(rest + vec2f(ds, 0.0), sp);
    var T = Q.pos - P.pos;
    T = normalize(T + vec3f(0.0, -0.001, 0.0));
    let nrm = normalize(select(vec3f(T.y, -T.x, 0.0), vec3f(-T.y, T.x, 0.0), zone == 3));
    O = T + nrm * 0.22;
    if (zone == 3) { O = T * 0.55 + nrm * 0.2 + vec3f(0.0, -0.75, 0.0); } // those under the face dangle
    if (rear) { O = -T * 0.5 + nrm * 0.35 + vec3f(0.0, 0.55, 0.0); }
    K = nrm;
    if (zone == 3) {
      size = mix(3.4, 6.6, h2.y * h2.y) * (0.65 + 0.55 * bunch);
      layer = select(select(4, 5, h3.x > 0.45), 0, h3.x > 0.86);
      grow = smoothstep(0.25, 0.9, curl) * edgeOk;
      if (mid > 0.0) { size = max(size * (0.55 + 0.25 * mid) * clamp(heroBump(H, 0.0, l, relax).y / max(H.a.z, 0.01) + 0.15, 0.5, 1.0), 2.3); grow = smoothstep(0.68, 0.9, mid) * smoothstep(0.1, 0.5, curl); }
      if (rear) { size *= 0.9; layer = select(2, 3, h3.x > 0.5); }
    } else {
      size = mix(2.6, 4.8, h2.y) * (0.55 + 0.7 * bunch);
      layer = select(select(4, 5, h3.x > 0.42), 3, h3.x > 0.8);
      grow = smoothstep(0.15, 0.7, curl) * edgeOk * smoothstep(0.2, 0.5, bunch + h3.y * 0.4);
    }
  }
  O = normalize(O + lat * (h3.y - 0.5) * 0.75);

  let camD = distance(P.pos, G.camPos.xyz);
  // (a wave that has lain down still frays along its ridge: lower hooks in bunches, rooted on
  // the side of it that faces its way, and never within reach of the boat)
  var fray = 0.0;
  if (zone == 0 || zone == 2) { fray = lain * smoothstep(9.0, 16.0, distance(P.pos.xz, G.boat.xy)) * smoothstep(0.1, 0.42, bunch + 0.3 * h3.y); }
  let thrown = grow * (1.0 - smoothstep(0.25, 0.7, relax));
  if (fray > thrown) { size *= mix(1.0, select(0.55, 0.72, zone == 2), lain); }
  let gate = max(thrown, fray) * smoothstep(6.0, 17.0, camD)
    * smoothstep(5.0, 11.0, H.a.z) * smoothstep(0.015, 0.09, 1.0 - abs(uCrest));
  // those hanging on a side of the wave are not carried round to the other side of it
  var facing = 1.0;
  if (zone > 2) { facing = smoothstep(-0.22, 0.05, dot(K, normalize(G.camPos.xyz - P.pos))); }
  let breathe = 1.0 + 0.05 * sin(G.camPos.w * 1.7 + c * 2.3);
  size *= (H.a.z / 22.5) * smoothstep(0.16, 0.46, gate) * mix(0.75, 1.0, gate) * facing * breathe;

  // stand the card up along O and turn it about O to face the eye
  let A0 = P.pos + U * select(0.0, 0.25, zone < 3);
  let V = normalize(G.camPos.xyz - A0);
  var Op = O - V * dot(O, V);
  let seen = length(Op);
  let hung = vec3f(0.0, -1.0, 0.0) + V * V.y;
  Op = normalize(mix(hung * 0.35, Op, smoothstep(0.05, 0.4, seen)) + vec3f(0.0, -1e-4, 0.0));
  var W = normalize(cross(Op, V));
  let turn = dot(W, normalize(K));
  var way = select(-1.0, 1.0, h.y > 0.5);
  if (abs(turn) > 0.08 + 0.3 * h2.x) { way = sign(turn); }
  W *= way;

  let corner = vec2f(f32(vid & 1u), f32(vid >> 1u));
  var q = vec2f(corner.x - 0.5, corner.y - ROOT_V);
  let sway = (h.x - 0.5) * 0.3 + 0.07 * sin(G.camPos.w * 1.3 + c * 1.9);
  q = vec2f(q.x * cos(sway) + q.y * sin(sway), q.y * cos(sway) - q.x * sin(sway));
  var wpos = A0 + size * (q.x * W + q.y * Op);
  // brought toward the eye along its own line of sight: it lies on the water without cutting it
  let toEye = G.camPos.xyz - wpos;
  let far = length(toEye);
  var lift = size * 0.2 + 0.35 + 0.7 * h2.x;
  if (zone > 2) { lift = 0.3 + 0.35 * h2.x; }
  if (zone == 3) { lift += 0.17 * size; } // clear of the hollow it hangs in
  wpos += toEye / max(far, 0.01) * min(lift, far * 0.3);

  var o: VOut;
  o.wpos = wpos;
  o.uv = vec2f(corner.x, 1.0 - corner.y);
  o.layer = layer;
  // only some of those heaped on the lip are cut with inner lines: the rest keep the mass calm
  o.lines = 1.0;
  if (zone < 2 && h3.y < 0.5) { o.lines = 0.0; }
  o.clip = G.viewProj * vec4f(wpos, 1.0);
  if (size < 0.9) { o.clip = vec4f(0.0, 0.0, -1.0, 1.0); }
  return o;
}

@fragment fn fsClaw(in: VOut) -> FragOut {
  let m = textureSample(clawTex, clawSamp, in.uv, in.layer);
  let fw = fwidth(in.uv);
  // texels per pixel: far off, the thin hooks are let swell a little so they do not vanish
  let small = clamp(max(fw.x, fw.y) * 512.0 / 6.0, 0.0, 1.0);
  let cut = mix(0.5, 0.32, small);
  let a = clamp((m.r - cut) / max(fwidth(m.r), 0.02) + 0.5, 0.0, 1.0);
  let shade = clamp(m.g / max(m.r, 0.02), 0.0, 1.0);
  let line = clamp(m.b / max(m.r, 0.02), 0.0, 1.0);
  let sw = max(fwidth(shade), 0.04);
  let lw = max(fwidth(line), 0.04);
  var col = mix(pal(P_FOAM), pal(P_PALE), clamp((shade - 0.5) / sw + 0.5, 0.0, 1.0));
  col = mix(col, mix(pal(P_INK), pal(P_MID), 0.55 + 0.3 * small), clamp((line - 0.5) / lw + 0.5, 0.0, 1.0) * (1.0 - 0.5 * small) * mix(0.0, 1.0, in.lines));
  let dist = distance(in.wpos, G.camPos.xyz);
  col = mix(col, pal(P_FAR), smoothstep(500.0, 2600.0, dist) * 0.9);
  if (a < 0.02) { discard; }
  var o = fragOut(col, ID_FOAM, in.wpos, normalize(G.camPos.xyz - in.wpos));
  o.color.a = a;
  return o;
}
`;

// ---------------------------------------------------------------------------------------------
// Spray: the white specks flung from each lip. Stateless: every dot's flight is a function of
// its index and the clock.
// ---------------------------------------------------------------------------------------------
export const sprayShader = /* wgsl */ `
struct VOut {
  @builtin(position) clip: vec4f,
  // (judged sample by sample, so that even the smallest drops print round)
  @location(0) @interpolate(perspective, sample) uv: vec2f,
  @location(1) seed: f32,
};

@vertex fn vsSpray(@builtin(vertex_index) vid: u32, @builtin(instance_index) inst: u32) -> VOut {
  let per = u32(G.counts.y);
  let vi = inst / per;
  let k = f32(inst % per);
  let slot = i32(G.visible[vi / 4u][vi % 4u]);
  let H = G.heroes[slot];
  let seed = H.b.w * 131.0;
  let r0 = hash22(vec2f(k, seed + 1.0));
  let life = mix(1.8, 3.4, r0.y);
  let ph = G.camPos.w / life + r0.x;
  let cycle = floor(ph);
  let tau = fract(ph);
  let r1 = hash22(vec2f(k + cycle * 7.13, seed + 2.0));
  let r2 = hash22(vec2f(k + cycle * 3.71, seed + 9.0));

  let l = (r1.x * 2.0 - 1.0) * H.a.w * 0.95;
  let rest = vec2f(H.a.x + G.hero.x + 0.3 - crestOff(H, l), H.a.y + l);
  let relax = heroRelax(H, rest.y);
  let curl = curlAmount(H, l, relax);
  let P = surfaceCurled(rest, 0.6);
  let gate = smoothstep(0.5, 0.9, P.t) * smoothstep(0.7, 1.7, curl);

  let T = tau * life;
  // thrown forward and up off the lip, then falling; the wave itself runs forward beneath
  let v = vec3f(mix(1.0, 7.5, r1.y), mix(-1.0, 6.5, r2.x * r2.x), (r2.y - 0.5) * 5.0);
  var p = P.pos + v * T + vec3f(0.0, -2.6 * T * T, 0.0);
  // (near the eye a drop keeps the size it has a little way off, so spray that passes close by
  // stays a fleck and never swells into a blot across the picture)
  // Keep the lower dark trough directly under the player's hull clear of isolated stray spray dots
  let hullHide = 1.0 - (1.0 - smoothstep(8.0, 15.0, distance(p.xz, G.boat.xy))) * (1.0 - smoothstep(4.0, 8.0, p.y));
  let size = mix(0.1, 0.36, r0.y * r0.y) * (H.a.z / 22.0) * gate * (1.0 - tau * tau) * smoothstep(0.0, 0.06, tau)
    * clamp(distance(p, G.camPos.xyz) / 24.0, 0.2, 1.0) * hullHide;
  // far off, the fuller drops hold on to a size that still reads as a dot
  var grain = size;
  if (size > 0.02) { grain = max(size, distance(p, G.camPos.xyz) * (0.0009 + 0.0017 * r0.y * r0.y)); }

  let corner = vec2f(f32(vid & 1u), f32((vid >> 1u) & 1u)) * 2.0 - 1.0;
  p += (G.camRight.xyz * corner.x + G.camUp.xyz * corner.y) * grain;
  var o: VOut;
  o.uv = corner;
  o.seed = r0.x;
  o.clip = G.viewProj * vec4f(p, 1.0);
  if (size < 0.004) { o.clip = vec4f(0.0, 0.0, -1.0, 1.0); }
  return o;
}

@fragment fn fsSpray(in: VOut) -> @location(0) vec4f {
  // slightly irregular hand-cut dots
  // each dot is cut differently: turned, stretched, and lobed two to five times
  let h = hash22(vec2f(in.seed * 91.0, in.seed * 37.0 + 2.0));
  let ca = cos(h.x * TAU); let sa = sin(h.x * TAU);
  // (Hokusai's spray is round drops of bare paper: only a little out of true, never flakes)
  let v = vec2f(ca * in.uv.x + sa * in.uv.y, (ca * in.uv.y - sa * in.uv.x) * (1.0 + 0.16 * h.y));
  let a = atan2(v.y, v.x);
  let lobes = 2.0 + floor(h.y * 3.99);
  let r = length(v) * (1.0 + 0.05 * sin(a * lobes + in.seed * 40.0) + 0.025 * sin(a * (lobes + 2.0) + in.seed * 17.0));
  if (r > 0.74) { discard; }
  return vec4f(pal(P_FOAM), 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// Boats (player and fishermen): flat-shaded timber with a two-tone woodcut shadow.
// ---------------------------------------------------------------------------------------------
export const boatShader = /* wgsl */ `
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) wpos: vec3f,
  @location(1) nrm: vec3f,
  @location(2) col: vec4f,
  @location(3) local: vec3f,
};

@vertex fn vsBoat(
  @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) col: vec4f,
  @location(3) m0: vec4f, @location(4) m1: vec4f, @location(5) m2: vec4f, @location(6) m3: vec4f,
  @location(7) tint: vec4f, @builtin(instance_index) inst: u32,
) -> VOut {
  let M = mat4x4f(m0, m1, m2, m3);
  var p = pos;
  // the water standing up against her (ids 0.5605, 0.5612; see spray() in meshes.js) rises and
  // works with her way, and lies down under the surface when she is at rest or tied up
  if (col.a > 0.5602 && col.a < 0.5615) {
    var way = select(0.72, 0.0, tint.w < 0.0);
    if (inst == 0u && tint.w == 0.0) { way = G.hulls[0].w; }
    let t = G.camPos.w;
    let heave = 0.82 + 0.26 * sin(t * 6.3 + pos.x * 4.1 + tint.w * 3.0 + sign(pos.z)) + 0.17 * sin(t * 10.7 - pos.x * 7.3);
    if (p.y > 0.44) {
      let rise = (p.y - 0.44) * heave * smoothstep(0.05, 0.6, way) * (0.45 + 0.75 * way);
      p.x -= 0.22 * rise * sin(t * 4.7 + pos.x * 2.3 + tint.w);
      p.y = 0.44 + rise;
    }
    // (at rest it sinks bodily out of sight: merely pressed flat, the claws at the bow lay on
    // the water as a hard white chevron wherever the sea fell away under her)
    p.y -= 0.9 * (1.0 - smoothstep(0.0, 0.14, way));
  }
  // the crew row (ids 0.9 to 0.97): each oar levers about its rowlock, and the men swing to it
  if (col.a > 0.9 && col.a < 0.97) {
    var stroke = fract(G.camPos.w * 0.334 + tint.w);
    var amp = select(1.0, 0.0, tint.w < 0.0);
    var ship = 0.0;
    if (inst == 0u && tint.w == 0.0) { // the player's
      ship = max(-G.hulls[2].w, 0.0);
      stroke = select(G.hulls[2].w, 0.0, ship > 0.0);
      amp = length(G.hulls[2].xyz) - 1.0;
    }
    // a boat left at the quay (phase below -5) lies empty, her oars shipped: only the steering
    // oar over the stern is left of what is not timber
    if (tint.w < -5.0) { ship = 1.0; }
    if (col.a > 0.9045 && col.a < 0.9055) {
      let sw = oarSweep(fract(stroke - 0.012 * round((col.a - 0.905) * 10000.0) + 1.0));
      let lever = (abs(pos.z) - 1.1) / 2.1; // 1 at the blade, a little negative at the hands
      p.x += sw.x * lever * amp;
      p.y += sw.y * max(lever, -0.25) * amp;
      // (shipped: swung aft to lie close along her side, clear of the wall of water)
      let out = max(abs(pos.z) - 1.1, 0.0) * ship;
      p.x -= 0.92 * out;
      p.z -= sign(pos.z) * 0.74 * out;
      p.y += 0.05 * out;
    } else {
      let swing = -oarSweep(stroke).x * amp;
      let reach = select(select(1.0, 0.3, col.a < 0.925), 1.35, col.a > 0.95);
      p.x += 0.3 * swing * reach;
      p.y -= 0.09 * abs(swing) * reach * step(0.0, swing);
      if (tint.w < -5.0 && pos.x > -4.5) { p = vec3f(0.0, -3.0, 0.0); } // (the crew are ashore)
    }
  }
  var o: VOut;
  o.wpos = (M * vec4f(p, 1.0)).xyz;
  o.nrm = (M * vec4f(nrm, 0.0)).xyz;
  o.col = vec4f(col.rgb, col.a);
  o.local = pos;
  // timber parts take the boat's own tint (cream or rosy, as in the print)
  if (col.a > 0.62 && col.a < 0.9) { o.col = vec4f(col.rgb * tint.rgb, col.a); }
  o.clip = G.viewProj * vec4f(o.wpos, 1.0);
  return o;
}

@fragment fn fsBoat(in: VOut) -> FragOut {
  let aa = fwidth(in.local.y) + 1e-4;
  let n = normalize(in.nrm);
  let ndl = dot(n, G.light.xyz);
  let lit = smoothstep(-0.02, 0.06, ndl);
  var col = in.col.rgb * mix(0.76, 1.0, lit);
  if (in.col.a < 0.62) { col = in.col.rgb; } // foam round the hull, birds and fish: flat pigment
  if (in.col.a < 0.57) { col = pal(P_FOAM); }
  if (abs(in.col.a - 0.564) < 0.001 || abs(in.col.a - 0.5612) < 0.0003) { col = pal(P_PALE); }
  // colours baked into the meshes (cloth, skin, feathers, vermilion) are re-inked with the hour:
  // they take the cast that the paper-white of the foam has taken
  if (in.col.a > 0.57 && (in.col.a < 0.62 || in.col.a > 0.9)) { col *= pal(P_FOAM) / vec3f(0.949, 0.918, 0.843); }
  if (in.col.a > 0.9 && in.col.a < 0.91) { col = pal(P_WOOD) * 0.68 * mix(0.76, 1.0, lit); } // oars
  if (in.col.a > 0.62 && in.col.a < 0.9) {
    // wood grain: long faint streaks along the planks
    let g = vnoise(vec2f(in.local.x * 0.9, (in.local.y + in.local.z) * 46.0));
    col *= 1.0 - 0.1 * smoothstep(0.62, 0.75, g);
  }
  // the gate's great timbers, close to: the grain of the block along them, and weathered bands
  if (abs(in.col.a - 0.98) < 0.0015) {
    let around = in.local.x + in.local.z;
    let grain = vnoise(vec2f(around * 11.0, in.local.y * 0.32)) + 0.45 * vnoise(vec2f(around * 31.0 + 7.0, in.local.y * 0.9));
    let near_ = 1.0 - smoothstep(60.0, 170.0, distance(in.wpos, G.camPos.xyz));
    col *= 1.0 - near_ * (0.15 * smoothstep(0.86, 0.94, grain) - 0.09 * smoothstep(0.62, 0.74, vnoise(vec2f(around * 2.3 + 3.0, in.local.y * 0.17))));
  }
  // the outer planks the sea has had: a wet dark strake along her waterline, which also seats
  // her in the water wherever the surface cuts across the hull
  if (in.col.a > 0.62 && in.col.a < 0.745) {
    let line = 0.55 + 0.09 * (vnoise(vec2f(in.local.x * 2.1, 5.0 + sign(in.local.z))) - 0.5);
    col = mix(col * vec3f(0.5, 0.49, 0.55), col, smoothstep(line - aa, line + aa, in.local.y));
  }
  return fragOut(col, in.col.a, in.wpos, n);
}

// Plovers: the same instance layout as the boats. Wing vertices (ids above 0.583) beat in
// bursts and glide between; the wing bends at the wrist, which gives the birds their M.
@vertex fn vsBird(
  @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) col: vec4f,
  @location(3) m0: vec4f, @location(4) m1: vec4f, @location(5) m2: vec4f, @location(6) m3: vec4f,
  @location(7) tint: vec4f,
) -> VOut {
  let M = mat4x4f(m0, m1, m2, m3);
  var p = pos;
  if (col.a > 0.583) {
    let ph = G.camPos.w * (8.0 + 4.0 * fract(tint.w * 7.3)) + tint.w * 40.0;
    let burst = smoothstep(-0.3, 0.4, sin(G.camPos.w * 0.8 + tint.w * 13.0));
    let a = mix(0.16, 0.18 + 0.85 * sin(ph), burst);
    let w = abs(pos.z);
    let inner = min(w, 0.5);
    let outer = max(w - 0.5, 0.0);
    let a2 = a * 0.35 - 0.28;
    p.y = pos.y + sin(a) * inner + sin(a2) * outer;
    p.z = sign(pos.z) * (cos(a) * inner + cos(a2) * outer);
  }
  // A printed plover shows its wings: seen edge-on from a low boat they closed to a black dash,
  // so the whole bird is tipped about itself until the eye has a good part of their breadth.
  let o0 = M[3].xyz;
  var v = (M * vec4f(p, 1.0)).xyz - o0;
  var nn = (M * vec4f(nrm, 0.0)).xyz;
  let eye = normalize(G.camPos.xyz - o0);
  let up = normalize(M[1].xyz);
  let d = dot(up, eye);
  let tipped = normalize(up + eye * (select(-1.0, 1.0, d >= 0.0) * 1.5 * max(0.62 - abs(d), 0.0)));
  let ax = cross(up, tipped);
  let c = dot(up, tipped);
  v = v * c + cross(ax, v) + ax * (dot(ax, v) / (1.0 + c));
  nn = nn * c + cross(ax, nn) + ax * (dot(ax, nn) / (1.0 + c));
  v *= 1.0 + 0.65 * smoothstep(62.0, 150.0, distance(o0, G.camPos.xyz)); // (far flocks are cut large enough to read)
  var o: VOut;
  o.wpos = o0 + v;
  o.nrm = nn;
  o.col = col;
  o.local = pos;
  o.clip = G.viewProj * vec4f(o.wpos, 1.0);
  return o;
}

// Near to, a plover is paper white inside its ink line. Far off the line is wider than the wing
// and the flock printed as black crumbs on the sky, so there it is cut as one flat dark blue with
// no line round it at all, as distant birds are on the sheet.
@fragment fn fsBird(in: VOut) -> FragOut {
  let far = distance(in.wpos, G.camPos.xyz);
  var col = in.col.rgb * pal(P_FOAM) / vec3f(0.949, 0.918, 0.843);
  col = mix(col, mix(pal(P_DEEP), pal(P_MID), 0.4), smoothstep(62.0, 82.0, far));
  var o = fragOut(col, in.col.a, in.wpos, normalize(in.nrm));
  if (far > 82.0) { o.aux = vec4f(100000.0, ID_SKY, 0.0, 0.0); }
  return o;
}

// Foam lying on the sea about a pillar or where a fish went in: every point of it is let down onto
// the water itself, so no flat sheet of it is ever sawn through by a swell or left standing proud.
@vertex fn vsAfloat(
  @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) col: vec4f,
  @location(3) m0: vec4f, @location(4) m1: vec4f, @location(5) m2: vec4f, @location(6) m3: vec4f,
  @location(7) tint: vec4f,
) -> VOut {
  let M = mat4x4f(m0, m1, m2, m3);
  var w = (M * vec4f(pos, 1.0)).xyz;
  // (the swell shifts water sideways as well as up: step back by that once to find what lies here)
  let a = surfaceFlat(w.xz, 0.4);
  let heave = 0.86 + 0.24 * sin(G.camPos.w * 5.3 + pos.x * 3.1 + pos.z * 4.7) + 0.12 * sin(G.camPos.w * 9.1 - pos.z * 6.3);
  w.y = surfaceFlat(2.0 * w.xz - a.xz, 0.4).y + 0.2 + pos.y * M[1].y * select(1.0, heave, pos.y > 0.05);
  w = bailed(w); // (and pressed down under any hull that rides over it, as the sea itself is)
  var o: VOut;
  o.wpos = w;
  o.nrm = vec3f(0.0, 1.0, 0.0);
  o.col = col;
  o.local = pos;
  o.clip = G.viewProj * vec4f(o.wpos, 1.0);
  return o;
}

// Leaping bonito: the body flexes from the shoulders to the tail.
@vertex fn vsFish(
  @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) col: vec4f,
  @location(3) m0: vec4f, @location(4) m1: vec4f, @location(5) m2: vec4f, @location(6) m3: vec4f,
  @location(7) tint: vec4f,
) -> VOut {
  let M = mat4x4f(m0, m1, m2, m3);
  var p = pos;
  p.z += 0.16 * sin(G.camPos.w * 17.0 + tint.w * 9.0 + pos.x * 4.0) * smoothstep(0.25, -0.5, pos.x);
  p.y -= 0.75 * pos.x * pos.x; // arched over the top of its leap
  var o: VOut;
  o.wpos = (M * vec4f(p, 1.0)).xyz;
  o.nrm = (M * vec4f(nrm, 0.0)).xyz;
  o.col = col;
  o.local = pos;
  o.clip = G.viewProj * vec4f(o.wpos, 1.0);
  return o;
}

// Things that stand still: the village, its people, the land itself. Colours are baked into the
// mesh and take the hour's cast; the id is whatever the mesh says, so parts outline each other.
@vertex fn vsStatic(
  @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) col: vec4f,
  @location(3) m0: vec4f, @location(4) m1: vec4f, @location(5) m2: vec4f, @location(6) m3: vec4f,
  @location(7) tint: vec4f,
) -> VOut {
  let M = mat4x4f(m0, m1, m2, m3);
  var o: VOut;
  o.wpos = (M * vec4f(pos, 1.0)).xyz;
  o.nrm = (M * vec4f(nrm, 0.0)).xyz;
  o.col = col;
  o.local = pos;
  o.clip = G.viewProj * vec4f(o.wpos, 1.0);
  return o;
}

// the coast under the hour: the greens go over to indigo by night, and under a squall the whole
// land is printed down in greys against the black head of the sheet
fn weathered(c: vec3f) -> vec3f {
  let night = mix(c, c * vec3f(0.44, 0.53, 0.8), G.env.x * 0.85);
  let lum = dot(night, vec3f(0.3, 0.59, 0.11));
  return mix(night, vec3f(lum) * vec3f(0.52, 0.6, 0.74), G.env.y * 0.66);
}

// The village and its people. Colour is baked on the vertices; certain region ids call for a
// second block over it: straw in the thatch, ribs of tile, the lattice skirt of a storehouse,
// paving joints, plank seams, needle strokes in the pines, and the weave of a robe.
fn isId(id: f32, at: f32) -> f32 { return 1.0 - step(0.0024, abs(id - at)); }
// 1 on a cut line every unit of s, half-width w (in units), faded out where it would only shimmer
fn cuts(s: f32, w: f32, fw: f32) -> f32 {
  let d = abs(fract(s) - 0.5);
  return smoothstep(0.5 - w - fw, 0.5 - w + fw, d) * (1.0 - smoothstep(0.22, 0.5, fw));
}

@fragment fn fsStatic(in: VOut) -> FragOut {
  var n = normalize(in.nrm);
  if (dot(n, G.camPos.xyz - in.wpos) < 0.0) { n = -n; } // thin things (nets, cloth) are seen from both sides
  let lit = smoothstep(-0.02, 0.06, dot(n, G.light.xyz));
  let hourCast = pal(P_FOAM) / vec3f(0.949, 0.918, 0.843);
  let dist = distance(in.wpos, G.camPos.xyz);
  let l = in.local;
  var id = in.col.a;
  var col = in.col.rgb;
  let flat_ = abs(n.y) > 0.7;
  // the coordinate that runs across the fall of a roof, or along a wall
  let across = select(l.x, l.z, abs(in.nrm.x) > abs(in.nrm.z));
  let fx = fwidth(l.x); let fy = fwidth(l.y); let fz = fwidth(l.z);
  let fa = fwidth(across);

  // straw: fine broken strokes down the fall, and the courses it was laid in
  let ss = across * 5.4 + 0.5 * vnoise(vec2f(across * 1.9, l.y * 1.4));
  let straw = cuts(ss, 0.13, fa * 5.2) * step(0.3, hash21(vec2f(floor(ss), floor(l.y * 2.1 + 0.4 * sin(across * 2.2)))));
  let laid = cuts(l.y * 1.9 + 0.08 * sin(across * 2.6) + 0.5, 0.06, fy * 1.9);
  let isStraw = isId(id, 0.485);
  col = col * (1.0 - isStraw * (0.2 * straw + 0.17 * laid));
  // tiles: round ribs running down, a shadowed gutter beside each
  let rs = across / 0.56;
  let rib = cuts(rs + 0.5, 0.17, fa / 0.56);
  let gutter = cuts(rs + 0.2, 0.07, fa / 0.56);
  let isRib = isId(id, 0.405);
  col = col * (1.0 + isRib * (0.32 * rib - 0.46 * gutter - 0.1 * cuts(l.y * 2.4, 0.05, fy * 2.4)));
  // namako-kabe: dark tiles set diamond-wise, pointed with white plaster
  let na = (across + l.y) / 0.44; let nb = (across - l.y) / 0.44;
  let diamond = max(cuts(na, 0.075, (fa + fy) / 0.44), cuts(nb, 0.075, (fa + fy) / 0.44));
  col = mix(col, vec3f(0.9, 0.87, 0.79), isId(id, 0.445) * diamond);
  // paving: irregular flags laid in rows
  let pr = (l.z + 0.12 * sin(l.x * 0.8)) / 1.25;
  let pc = l.x / 2.1 + hash11(floor(pr) + 3.0) * 3.0;
  let flags = max(cuts(pr, 0.028, fz / 1.25), cuts(pc, 0.018, fx / 2.1));
  let flagTone = (hash21(vec2f(floor(pc), floor(pr))) - 0.5) * (1.0 - smoothstep(0.3, 0.9, fx + fz));
  let isPave = isId(id, 0.115);
  col = col * (1.0 + isPave * (0.1 * flagTone - 0.24 * flags));
  // planks: seams across a deck, or up a boarded wall
  let bs = select(across / 0.34, (l.z + 0.03 * sin(l.x * 3.0)) / 0.42, flat_);
  let bw = select(fa / 0.34, fz / 0.42, flat_);
  let seam = cuts(bs, 0.045, bw);
  let isPlank = isId(id, 0.265);
  col = col * (1.0 + isPlank * (0.12 * (hash11(floor(bs + 0.5) * 7.0) - 0.5) - 0.3 * seam));
  // dressed and field stone: a mottle in the block, the mason's pocks, and here and there a crack
  let isStone = isId(id, 0.1) + isId(id, 0.145);
  let sp = vec2f(l.x + 0.83 * l.z, l.y * 1.25 + 0.37 * l.z);
  let stoneFoot = fx + fy + fz;
  let mottle = vnoise(sp * 2.1 + 5.0) - 0.5;
  let pock = smoothstep(0.78, 0.86, vnoise(sp * 9.0)) * (1.0 - smoothstep(0.05, 0.13, stoneFoot));
  let crack = (1.0 - smoothstep(0.006, 0.006 + stoneFoot * 1.6, abs(vnoise(sp * vec2f(1.3, 2.4) + 7.0) - 0.5)))
    * smoothstep(0.6, 0.72, vnoise(sp * 0.7 + 19.0)) * (1.0 - smoothstep(0.04, 0.11, stoneFoot));
  col = col * (1.0 + isStone * (0.13 * mottle - 0.17 * pock - 0.3 * crack));
  // pine and shrub: short needle strokes, darker below and paler on the crown
  // (set in small fans, so they never read as the grain of a plank)
  let ncell = vec2f((l.x + l.z * 0.62) / 0.52, (l.y * 1.6 + (l.z - l.x * 0.4) * 0.8) / 0.4);
  let nrow = floor(ncell.y);
  let nf = vec2f(fract(ncell.x + 0.5 * nrow) - 0.5, fract(ncell.y) - 0.08);
  let nfw = (fx + fz) / 0.5 + fy * 2.5;
  let spoke = atan2(nf.x, max(nf.y, 0.001)) * 3.6;
  let reach = max(length(nf), 0.16);
  let saa = clamp(nfw * 0.6 / reach, 0.03, 0.4);
  let needle = smoothstep(0.31 - saa, 0.31 + saa, abs(fract(spoke) - 0.5)) * step(length(nf * vec2f(1.0, 0.8)), 0.58) * step(0.08, length(nf))
    * (1.0 - smoothstep(0.16, 0.36, nfw)) * step(0.2, hash21(floor(vec2f(ncell.x + 0.5 * nrow, ncell.y))));
  col = col * (1.0 - isId(id, 0.31) * 0.3 * needle);
  col = col * (1.0 + isId(id, 0.345) * 0.24 * needle);
  // robes: kasuri's small crosses reserved in the indigo, or a woven stripe
  let cloth = vec2f(l.z + l.x * 0.8, l.y);
  let fc = fx * 0.8 + fz;
  let kq = vec2f(cloth.x / 0.1, cloth.y / 0.1 + 0.5 * floor(cloth.x / 0.1));
  let kf = abs(fract(kq) - 0.5);
  let cross_ = max(step(kf.x, 0.09) * step(kf.y, 0.32), step(kf.y, 0.09) * step(kf.x, 0.32)) * step(0.3, hash21(floor(kq)));
  let isKasuri = step(0.8138, id) * step(id, 0.829);
  col = mix(col, vec3f(0.82, 0.8, 0.72), isKasuri * cross_ * (1.0 - smoothstep(0.25, 0.6, fc / 0.1)));
  let isStripe = step(0.833, id) * step(id, 0.8495);
  col = col * (1.0 + isStripe * (0.42 * cuts(cloth.x / 0.075, 0.12, fc / 0.075) - 0.24 * cuts(cloth.x / 0.075 + 0.34, 0.07, fc / 0.075)));

  var out_ = weathered(col * mix(0.8, 1.0, lit) * hourCast);
  // lamps are lit at dusk and under the squall: paper screens burn warm, each house its own
  // strength, and the red lanterns glow from within
  let dim = max(G.env.x, 0.75 * G.env.y);
  if (dim > 0.02) {
    let house = hash21(floor(l.xz / 9.0));
    let flicker = 0.94 + 0.06 * sin(G.camPos.w * (5.0 + 4.0 * house) + house * 40.0);
    out_ = mix(out_, vec3f(1.0, 0.76, 0.38) * flicker, isId(in.col.a, 0.165) * smoothstep(0.1, 0.6, dim) * step(0.22, house));
    out_ = mix(out_, vec3f(1.0, 0.46, 0.24) * flicker, isId(in.col.a, 0.986) * smoothstep(0.1, 0.6, dim));
    out_ = mix(out_, vec3f(1.0, 0.86, 0.52) * flicker, isId(in.col.a, 0.572) * smoothstep(0.1, 0.5, dim));
  }
  // far off, the key block gives up the small cuts and leaves pine and window to colour alone
  let leafy = step(0.2175, id) * step(id, 0.2225) + step(0.3075, id) * step(id, 0.3125) + step(0.3425, id) * step(id, 0.3475);
  id = mix(id, 0.665, leafy * smoothstep(140.0, 360.0, dist));
  id = mix(id, 0.14, (isId(id, 0.165) + isId(id, 0.235)) * smoothstep(110.0, 240.0, dist));
  id = mix(id, 0.665, 0.82 * smoothstep(330.0, 620.0, dist));
  out_ = mix(out_, mix(pal(P_FAR), pal(P_SKY), 0.5), 0.5 * smoothstep(420.0, 1300.0, dist));
  // (a lamp carries further than the wall it is set in)
  if (dim > 0.02 && isId(in.col.a, 0.165) > 0.5) { out_ = mix(out_, vec3f(1.0, 0.74, 0.36), 0.6 * smoothstep(0.3, 0.7, dim) * step(0.22, hash21(floor(l.xz / 9.0)))); id = 0.165; }
  // the far ranges: no light falls on them, they are wiped straight from the sky's own blocks
  // (in.col.r: how far given way to the sky; in.col.g: how deep the crest pigment lies)
  if (in.col.a < 0.05) {
    out_ = mix(mix(pal(P_FAR), mix(pal(P_FUJI), pal(P_MID), 0.45), in.col.g), pal(P_SKY), in.col.r);
    id = in.col.a;
  }
  return fragOut(out_, id, in.wpos, n);
}

// The land, printed as Hiroshige cuts a coast: pigment wiped in bands that hang from curving
// folds of the ground, terraced fields stepping up the lower slopes on ledges of fitted stone,
// woods stamped crown over crown across the heights, and long mist banks lying between.
// in.col carries (metres inland, -, -, -).

@fragment fn fsLand(in: VOut) -> FragOut {
  let n = normalize(in.nrm);
  let y = in.wpos.y;
  let p = in.wpos.xz;
  let lp = in.local.xz;       // position in the village's frame
  let inl = in.col.r;         // metres inland from the shore
  let hourCast = pal(P_FOAM) / vec3f(0.949, 0.918, 0.843);
  let wob = vnoise(p * 0.03) - 0.5;
  let fine = vnoise(p * 0.11 + 7.0) - 0.5;
  let broad = vnoise(p * 0.0105 + 3.0) - 0.5;
  let dist = distance(in.wpos, G.camPos.xyz);
  let aaY = max(fwidth(y), 0.03);
  let aaX = max(fwidth(lp.x) + fwidth(lp.y), 0.03);

  // --- the shore: surf, wet sand, dry sand with the tide's lines drawn along it
  // (the surf's upper edge: long uneven tongues run up the beach with smaller lobes along them,
  // and a thread of lace is left on the wet sand where the last sheet of water drew back)
  let reach = vnoise(p * 0.047 + 31.0) - 0.5;
  let sx = p.x + 5.5 * reach + 1.9 * (vnoise(p * 0.16 + 9.0) - 0.5);
  let surf = 0.28 + 0.16 * sin(G.camPos.w * 0.6 + p.x * 0.07 + 3.0 * wob) + 0.7 * fine + 0.2 * scallop(sx, 3.4, 101.0)
    + 0.09 * scallop(sx + 0.7, 1.3, 103.0) + 0.34 * scallop(sx * 0.93, 9.7, 107.0) * smoothstep(-0.25, 0.3, reach);
  let left = y - surf - 0.2 - 0.2 * (vnoise(p * 0.12 + 53.0) - 0.5) - 0.05 * scallop(sx + 1.4, 1.9, 111.0);
  let lace = (0.026 + aaY * 0.35) * smoothstep(0.5, 0.72, vnoise(vec2f(sx * 0.19, 21.0))) - abs(left);
  let offS = offshore(p);
  let aaS = max(fwidth(offS), 0.05);
  var col = vec3f(0.925, 0.86, 0.69);
  var id = 0.62;
  if (y < surf || (lace > 0.0 && dist < 420.0)) {
    col = vec3f(0.949, 0.918, 0.843); id = ID_FOAM;
    if (y < surf) { col = mix(col, pal(P_PALE) / max(hourCast, vec3f(0.05)), surfCut(p, offS, aaS) * clamp(0.5 + (surf - 0.035 - y) / aaY, 0.0, 1.0)); }
  } else if (y < 0.9 + 0.5 * fine) {
    col = vec3f(0.80, 0.73, 0.57);
  } else if (y < 2.75 + 1.6 * wob) {
    id = 0.63;
    let tide = 1.0 - smoothstep(0.0, 0.09 + aaY, abs(fract(y * 1.05 + 1.3 * wob + 0.4 * fine) - 0.5) - 0.02);
    col = mix(col, vec3f(0.84, 0.76, 0.58), tide * smoothstep(0.55, 0.7, vnoise(p * vec2f(0.09, 0.5))) * 0.8);
  }

  // --- the hill: the height, bent into long curving folds
  // (the last, finer wander keeps a fold from ever showing the straight facets of the ground)
  let fold = y + 17.0 * broad + 7.0 * wob + 2.2 * fine + 5.5 * sin(lp.x * 0.021 + 0.8 * sin(lp.y * 0.013)) + 6.5 * (vnoise(p * 0.062 + 13.0) - 0.5);
  let green = y >= 2.75 + 1.6 * wob;
  if (green) {
    id = 0.72;
    // pigment wiped in bands: each is darkest along its upper fold and thins downward, then the
    // next fold begins pale above it (bokashi under a cut edge)
    let h = max(fold, 0.0);
    let band = floor(h / 21.0);
    let f = fract(h / 21.0);
    let height = clamp(h / 120.0, 0.0, 1.0);
    let low = mix(vec3f(0.83, 0.81, 0.53), vec3f(0.42, 0.57, 0.45), smoothstep(0.0, 0.62, height));
    let deep = mix(vec3f(0.55, 0.66, 0.43), vec3f(0.17, 0.31, 0.33), smoothstep(0.05, 0.75, height));
    col = mix(low, deep, smoothstep(0.28, 1.0, f) * 0.9);
    // the folds are keyed in line only where the cutter chose to: broken, never a contour map
    let keyed = step(0.52, vnoise(vec2f(lp.x * 0.014 + band * 7.3, band)));
    if (keyed > 0.5 && band > 0.5 && dist < 700.0) { id = select(0.72, 0.665, (i32(band) & 1) == 1); }
    // slanting grass cuts
    let tuft = vnoise(vec2f(p.x * 0.085 + 2.2 * wob, y * 0.42 + p.x * 0.05));
    col *= 1.0 - 0.12 * smoothstep(0.62, 0.8, tuft) * (1.0 - smoothstep(500.0, 1100.0, dist));
    // the floor of the woods lies in their shade (in.col.g: how thick the trees stand here)
    let under = smoothstep(0.16, 0.5, in.col.g + 0.45 * fine + 0.3 * wob);
    col = mix(col, mix(vec3f(0.24, 0.39, 0.32), vec3f(0.16, 0.29, 0.31), height), under * 0.82);
  }

  // --- terraces: fields stepping up the lower slopes, their edges following the ground
  let step_ = (y + 3.4 * wob + 1.1 * fine + 2.6 * broad) / 3.3;
  let aaT = aaY / 3.3 + 0.004;
  if (green && inl > 40.0 && y < 40.0 && abs(lp.x) < 900.0) {
    let lv = floor(step_);
    let run = lp.x / 27.0 + hash11(lv * 3.1) * 7.0 + 0.5 * wob;
    let plot = floor(run);
    // (a plot is a field or it is not: each ends at its own dyke, never part way across)
    let mid = (plot + 0.5 - hash11(lv * 3.1) * 7.0) * 27.0;
    if (vnoise(vec2f(mid * 0.0105, lv * 0.21) + 21.0) > 0.415 && inl + 22.0 * wob > 50.0 && y + 9.0 * broad < 31.0) {
      let ft = fract(step_);
      let kind = hash21(vec2f(plot, lv));
      var field = vec3f(0.80, 0.75, 0.46);                       // standing barley
      if (kind > 0.3) { field = vec3f(0.64, 0.73, 0.44); }       // young rice
      if (kind > 0.56) { field = vec3f(0.43, 0.59, 0.40); }      // greens
      if (kind > 0.78) { field = vec3f(0.57, 0.70, 0.64); }      // a flooded paddy
      let furrow = 1.0 - smoothstep(0.05, 0.12 + aaX * 0.3, abs(fract(lp.x * 0.62 + ft * 1.7 + kind * 9.0) - 0.5) - 0.0);
      field *= 1.0 - 0.13 * furrow * step(0.4, ft) * step(kind, 0.78) * (1.0 - smoothstep(0.3, 0.8, aaX));
      field = mix(field, field * 1.13, smoothstep(0.72, 1.0, ft));
      // the dyke between neighbouring plots
      let dyke = 1.0 - smoothstep(0.012, 0.02 + aaX / 27.0, abs(fract(run) - 0.5) - 0.478 + 0.5 - 0.5);
      field = mix(field, vec3f(0.86, 0.80, 0.58), 1.0 - smoothstep(0.014, 0.018 + aaX / 27.0, min(fract(run), 1.0 - fract(run))));
      col = field;
      let close = dist < 210.0; // (far off the key block leaves the fields to colour alone)
      id = select(0.72, 0.66 + 0.1 * f32((i32(lv) + i32(plot)) & 1), close);
      // the ledge: a wall of fitted stones under each field
      if (ft < 0.27) {
        let s = lp.x / 1.5 + lv * 0.43 + 0.9 * vnoise(vec2f(lp.x * 0.5, lv));
        let stone = hash21(vec2f(floor(s), lv + 3.0));
        let joint = smoothstep(0.41, 0.47, abs(fract(s) - 0.5)) * (1.0 - smoothstep(0.25, 0.6, aaX));
        col = mix(vec3f(0.62, 0.60, 0.52), vec3f(0.76, 0.73, 0.62), stone) * (1.0 - 0.34 * joint) * (0.84 + 0.6 * ft);
        id = select(0.72, 0.58 + 0.06 * f32(i32(floor(s)) & 1) * step(dist, 120.0), close);
        col = mix(col, field * 0.74, smoothstep(250.0, 620.0, dist)); // (and the walls sink into the shade of the fields)
      }
      // (a lip of grass hangs over the top of the wall)
      if (ft >= 0.27 && ft < 0.27 + 0.09 * scallop(lp.x + lv * 3.0, 1.9, 109.0) + 0.02 && dist < 520.0) { col = vec3f(0.33, 0.48, 0.32); id = 0.72; }
    }
  }

  // Beaten-earth village ground under the house clusters and winding paths down to the jetty
  // and market quay, softly graded into the green.
  if (abs(lp.x) < 280.0 && inl > 4.0 && inl < 145.0) {
    let cluster = (1.0 - smoothstep(185.0, 265.0, abs(lp.x - 15.0))) * smoothstep(14.0, 32.0, inl) * (1.0 - smoothstep(70.0, 96.0 + 18.0 * wob, inl));
    let patchN = smoothstep(0.36, 0.68, vnoise(lp * vec2f(0.032, 0.055) + 3.1));
    col = mix(col, vec3f(0.85, 0.80, 0.62), cluster * patchN * 0.55);
    let pJetty = -110.0 + 14.0 * sin(inl * 0.038 + 0.4) + 5.0 * wob;
    let pQuay = 118.0 - 16.0 * sin(inl * 0.033 + 1.2) + 5.0 * wob;
    let alongCove = 30.0 + 9.0 * sin(lp.x * 0.017) + 5.0 * sin(lp.x * 0.043 + 2.0);
    var path = (1.0 - smoothstep(1.4, 2.2, abs(lp.x - pJetty))) * (1.0 - smoothstep(82.0, 108.0, inl));
    path = max(path, (1.0 - smoothstep(1.6, 2.5, abs(lp.x - pQuay))) * (1.0 - smoothstep(96.0, 124.0, inl)));
    path = max(path, (1.0 - smoothstep(1.5, 2.4, abs(inl - alongCove))) * (1.0 - smoothstep(170.0, 230.0, abs(lp.x - 10.0))));
    col = mix(col, vec3f(0.91, 0.85, 0.67), path * 0.88);
  }
  let lit = smoothstep(-0.05, 0.25, dot(n, G.light.xyz));
  col = weathered(col * mix(0.9, 1.0, lit) * hourCast);

  // --- suyari mist: long flat banks with rounded ends, lying along the slopes
  let m = max(mistBank(lp.x, y, 33.0, 170.0, 4.6, 1.0), 0.75 * mistBank(lp.x, y, 80.0, 250.0, 7.0, 2.0));
  let veil = m * smoothstep(170.0, 420.0, dist);
  col = mix(col, mix(pal(P_CLOUD), pal(P_SKY), 0.35), veil * 0.86);
  if (veil > 0.5) { id = 0.72; }
  // far hills pale and cool toward the horizon, as in the print's distances
  let far = smoothstep(520.0, 3600.0, dist);
  col = mix(col, mix(pal(P_FAR), pal(P_SKY), 0.52), far * 0.72);
  return fragOut(col, id, in.wpos, n);
}

// The woods: every tree an upright block of its own, planted on the slope and turned to the eye
// (see groveInstances in village.js). Round heads lie in scalloped tiers; cedars lift in points.
struct Tree {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) wpos: vec3f,
  @location(2) @interpolate(flat) size: vec4f,
  @location(3) @interpolate(flat) seed: f32,
};
@vertex fn vsGrove(@builtin(vertex_index) vi: u32, @location(0) at: vec4f, @location(1) size: vec4f) -> Tree {
  let corner = vec2f(select(-1.0, 1.0, (vi & 1u) == 1u), select(0.0, 1.0, vi >= 2u));
  let foot = vec3f(at.x + G.shore.x, at.y, at.z + G.shore.y);
  let toEye = normalize(G.camPos.xz - foot.xz + vec2f(0.001, 0.0));
  let uv = vec2f(corner.x * 1.14, mix(-0.12, 1.1, corner.y));
  // (stood a little toward the eye, so the slope it grows from never saws it off)
  var pos = foot + vec3f(toEye.y, 0.0, -toEye.x) * uv.x * size.x + vec3f(0.0, uv.y * size.y, 0.0);
  pos += vec3f(toEye.x, 0.0, toEye.y) * size.x * 0.9;
  var o: Tree;
  o.clip = G.viewProj * vec4f(pos, 1.0);
  o.uv = uv; o.wpos = pos; o.size = size; o.seed = at.w;
  return o;
}
@fragment fn fsGrove(in: Tree) -> FragOut {
  let cedar = in.size.z;
  let height = in.size.w;
  let sway = in.seed * 37.0;
  let m = vec2f(in.uv.x * in.size.x, in.uv.y * in.size.y); // metres on the tree's own sheet
  // the head: lumpy round, or a stack of drooping boughs
  let d = vec2f(in.uv.x, (in.uv.y - 0.43) / 0.55);
  let ang = atan2(d.y, d.x);
  let round_ = length(d) * (1.0 + 0.13 * abs(sin(ang * 4.5 + sway)) - 0.06 + 0.05 * sin(ang * 2.0 + sway * 1.7));
  let up01 = clamp(in.uv.y, 0.0, 1.05);
  let tier = fract(up01 * 3.6 + in.seed + 0.5 * abs(in.uv.x));
  let point = abs(in.uv.x) / (0.16 + 0.94 * (1.0 - up01) * (0.72 + 0.4 * (1.0 - tier)) + 0.04);
  let edge = mix(round_, max(point, (up01 - 0.96) * 9.0), cedar);
  let inside = min(1.0 - edge, (in.uv.y - 0.015 - 0.05 * abs(sin(in.uv.x * 9.0 + sway))) * 7.0);
  let aa = max(fwidth(inside), 0.012);
  let cover = clamp(0.5 + inside / aa, 0.0, 1.0);
  let footprint = max(fwidth(m.x), fwidth(m.y));
  let lx = in.wpos.x - G.shore.x;
  let dist = distance(in.wpos, G.camPos.xyz);
  // pigment: dark in the belly, lifting to a pale lit shoulder with a cut rim
  let crownUp = mix(d.y + 0.2 * d.x, (tier - 0.45) * 1.7 + 0.25 * in.uv.x, cedar);
  let tone = smoothstep(-0.55, 0.7, crownUp);
  let dark = mix(vec3f(0.14, 0.28, 0.27), vec3f(0.1, 0.21, 0.29), height);
  let lit_ = mix(vec3f(0.41, 0.57, 0.38), vec3f(0.27, 0.45, 0.42), height);
  var col = mix(dark, lit_, tone);
  col = mix(col, mix(lit_, vec3f(0.68, 0.75, 0.47), 0.62), smoothstep(0.6, 0.72, edge) * smoothstep(0.15, 0.55, crownUp) * (1.0 - cedar));
  col *= 0.9 + 0.2 * fract(in.seed * 7.31);
  // near at hand the heads are stippled with leaf: little arched cuts in staggered rows
  let lr = floor(m.y / 0.6);
  let lq = vec2f(fract(m.x / 1.0 + 0.5 * lr + sway) - 0.5, fract(m.y / 0.6) - 0.5);
  let tick = clamp(0.5 + (0.12 - abs(lq.y - 0.2 + 1.5 * lq.x * lq.x)) * 0.6 / max(footprint, 0.01), 0.0, 1.0)
    * step(abs(lq.x), 0.3) * (1.0 - smoothstep(0.09, 0.2, footprint));
  col = mix(col, mix(dark * 0.78, vec3f(0.7, 0.76, 0.49), step(0.62, tone)), tick * 0.72);
  if (cover < 0.02) { discard; }
  let hourCast = pal(P_FOAM) / vec3f(0.949, 0.918, 0.843);
  col = weathered(col * 0.98 * hourCast);
  // the mist banks lie across the woods as they do across the ground
  let bank = max(mistBank(lx, in.wpos.y, 33.0, 170.0, 4.6, 1.0), 0.75 * mistBank(lx, in.wpos.y, 80.0, 250.0, 7.0, 2.0));
  let veil = bank * smoothstep(170.0, 420.0, dist);
  col = mix(col, mix(pal(P_CLOUD), pal(P_SKY), 0.35), veil * 0.86);
  col = mix(col, mix(pal(P_FAR), pal(P_SKY), 0.52), smoothstep(520.0, 3600.0, dist) * 0.72);
  var id = select(0.665, 0.69, in.seed > 0.5 && dist < 300.0);
  if (dist > 430.0 || veil > 0.5) { id = 0.72; }
  var o = fragOut(col, id, in.wpos, normalize(vec3f(G.camPos.x - in.wpos.x, 0.0, G.camPos.z - in.wpos.z)));
  o.color.a = cover;
  return o;
}

// a tier of mist: bars set in cells along the coast, each with its own length, height and weight
fn mistBank(x: f32, y: f32, level: f32, cell: f32, thick: f32, seed: f32) -> f32 {
  var out_ = 0.0;
  let c0 = floor(x / cell);
  for (var k = -1; k <= 1; k++) {
    let c = c0 + f32(k);
    let h = hash22(vec2f(c, seed * 13.0));
    if (h.x < 0.42) { continue; }
    let half = cell * mix(0.14, 0.42, h.y);
    let cx = (c + 0.5 + (fract(h.x * 5.7) - 0.5) * 0.5) * cell + 9.0 * sin(G.camPos.w * 0.03 + c);
    let cy = level + (fract(h.y * 9.1) - 0.5) * 13.0;
    let r = thick * mix(0.55, 0.95, fract(h.x * 11.3));
    let wave = 0.8 * (vnoise(vec2f(x * 0.045, seed + c)) - 0.5);
    let q = vec2f(max(abs(x - cx) - half, 0.0), y - cy + wave);
    var d = length(q) - r;
    // (shorter bars stepped off the first, above to one side and below to the other)
    let q2 = vec2f(max(abs(x - cx - half * 0.55) - half * 0.46, 0.0), y - cy - r * 1.5 + wave);
    d = min(d, length(q2) - r * 0.6);
    let q3 = vec2f(max(abs(x - cx + half * 0.7) - half * 0.55, 0.0), y - cy + r * 1.45 + wave);
    d = min(d, length(q3) - r * 0.52);
    if (d > 0.4) { continue; }
    // wiped: crisp where the bank was cut along its top, thinning below and away to one end
    let soft = smoothstep(cy + r * 0.5, cy - r * 2.0, y);
    let along = (x - cx) / (half + r) * select(-1.0, 1.0, h.y > 0.5);
    let thin = 1.0 - 0.75 * smoothstep(-0.35, 1.0, along);
    out_ = max(out_, (1.0 - smoothstep(-0.5 - 1.6 * soft, 0.35, d)) * (1.0 - 0.55 * soft) * thin);
  }
  return out_;
}

// Depth-only lid over the open hull so the sea is not drawn inside the boat.
@vertex fn vsCap(
  @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) col: vec4f,
  @location(3) m0: vec4f, @location(4) m1: vec4f, @location(5) m2: vec4f, @location(6) m3: vec4f,
  @location(7) tint: vec4f,
) -> @builtin(position) vec4f {
  return G.viewProj * (mat4x4f(m0, m1, m2, m3) * vec4f(pos, 1.0));
}
`;

// ---------------------------------------------------------------------------------------------
// Sky: graded bokashi wash, a pale cumulus bank, and Mount Fuji fixed on the northern horizon.
// ---------------------------------------------------------------------------------------------
export const skyShader = /* wgsl */ `
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) ndc: vec2f,
};

@vertex fn vsSky(@builtin(vertex_index) vid: u32) -> VOut {
  let p = vec2f(f32((vid << 1u) & 2u), f32(vid & 2u)) * 2.0 - 1.0;
  var o: VOut;
  o.clip = vec4f(p, 0.0, 1.0);
  o.ndc = (p - G.crop.xy) / G.crop.zw; // (in the camera's own picture, when it is cropped)
  return o;
}

const FUJI_W = 0.2;    // half-width of the mountain in radians of azimuth
const FUJI_H = 0.092;  // height in radians of elevation

// Ridge elevation of Fuji at azimuth az (0 = due north), or below the horizon outside it.
// the jig of a lightning stroke: straight runs between kinks, one every 'step_' of height
fn boltKink(el: f32, step_: f32, seed: f32) -> f32 {
  let s = el / step_;
  let k = floor(s);
  return mix(hash11(k + seed), hash11(k + 1.0 + seed), fract(s)) - 0.5;
}

fn fujiRidge(az: f32) -> f32 {
  let x = abs(az) / FUJI_W;
  if (x >= 1.0) { return -1.0; }
  let top = 0.05;
  var y: f32;
  if (x < top) {
    // the broken crater rim: three small peaks
    y = 1.0 - 0.035 * (0.5 - 0.5 * cos(az / (FUJI_W * top) * PI * 1.5 + 0.6));
  } else {
    let xs = (x - top) / (1.0 - top);
    // long concave flanks
    y = 0.72 * pow(1.0 - xs, 2.6) + 0.28 * (1.0 - xs) - 0.035 * (1.0 - xs);
    y = max(y, 0.0) / 0.965;
  }
  return y * FUJI_H - 0.004;
}

// Suyari-gasumi: the stylised mist bands of ukiyo-e, long flat bars with rounded ends that
// stack and overlap in steps. Three tiers ring the horizon; one group always stands near Fuji.
fn mist(az: f32, el: f32) -> f32 {
  var d = 1.0;
  for (var tier = 0; tier < 3; tier++) {
    let ft = f32(tier);
    let n = 9.0 + ft * 2.0;                 // cells round the horizon on this tier
    let W = TAU / n;
    let base = 0.06 + ft * 0.052;
    // (no bank strays more than this from its tier: most of the sky is passed over at once)
    if (abs(el - base) > 0.076) { continue; }
    let i = floor(az / W);
    for (var k = -1; k <= 1; k++) {
      let c = i + f32(k);
      let cm = c - n * floor(c / n);
      let h = hash22(vec2f(cm + ft * 17.0, 4.7 + ft));
      if (h.x < 0.52 && !(cm == 0.0 && tier < 2)) { continue; }
      let h2 = hash22(vec2f(cm * 3.0 + ft * 5.0, 9.3));
      let half = W * mix(0.2, 0.6, h.y);
      let cx = (c + 0.5 + (h2.y - 0.5) * 0.5) * W;
      if (abs(az - cx) > half + 0.046) { continue; }
      // a drifting bank, not a ruled bar: it thins toward its ends, sags a little, and swells
      // into soft lumps along its upper edge
      let t = clamp((az - cx) / half, -1.2, 1.2);
      // (the lumps are uneven, a few big and many small, never a ruled row of scallops)
      let lumps = vnoise(vec2f(az * (24.0 + 16.0 * h.y) + h2.x * 40.0, ft * 7.0 + cm)) - 0.5
        + 0.45 * (vnoise(vec2f(az * 71.0 + h.x * 30.0, ft * 3.0 + cm * 1.7)) - 0.5);
      let rad = mix(0.012, 0.024, h2.x) * (1.0 - 0.6 * t * t)
        + 0.013 * lumps * step(0.0, el - base) + 0.0035 * (vnoise(vec2f(az * 140.0, cm + ft)) - 0.5);
      let cy = base + (h2.x - 0.5) * 0.024 + 0.012 * t * (h.y - 0.5) - 0.006 * t * t;
      let q = vec2f(max(abs(az - cx) - half, 0.0), el - cy);
      d = min(d, length(q) - max(rad, 0.001));
    }
  }
  // (wiped in with a wet brush: the edges are soft, the upper one softest)
  if (d > 0.0072) { return 0.0; }
  let wob = 0.007 * (vnoise(vec2f(az * 30.0, el * 70.0)) - 0.5);
  return 1.0 - smoothstep(-0.005, 0.0035, d + wob);
}

// value noise round the compass with no seam: n cells to the full circle, shifted along by s
fn ringNoise(az: f32, n: f32, s: f32, y: f32) -> f32 {
  let x = (az / TAU + 0.5) * n + s;
  let i = floor(x);
  let j = floor(y);
  let f = vec2f(x - i, y - j);
  let u = f * f * (3.0 - 2.0 * f);
  let a = i - n * floor(i / n);
  let b = i + 1.0 - n * floor((i + 1.0) / n);
  return mix(mix(hash21(vec2f(a, j)), hash21(vec2f(b, j)), u.x), mix(hash21(vec2f(a, j + 1.0)), hash21(vec2f(b, j + 1.0)), u.x), u.y);
}

// A flat disc in the sky (sun or moon): 1 inside. b = (azimuth, elevation, radius, strength).
fn disc(az: f32, el: f32, b: vec4f) -> f32 {
  var da = az - b.x;
  da -= TAU * round(da / TAU);
  let d = length(vec2f(da * cos(b.y), el - b.y));
  return (1.0 - smoothstep(b.z - 0.0012, b.z + 0.0012, d)) * b.w;
}

@fragment fn fsSky(in: VOut) -> FragOut {
  let dir = normalize(G.camFwd.xyz + in.ndc.x * G.camRight.w * G.camFwd.w * G.camRight.xyz
    + in.ndc.y * G.camFwd.w * G.camUp.xyz);
  let el = asin(clamp(dir.y, -1.0, 1.0));
  let az = atan2(dir.x, -dir.z);
  let night = G.env.x;
  let storm = G.env.y;
  let flash = G.env.z;

  // grey bokashi wash: darkest at the sea line, lifting into bare cream paper
  let wash = smoothstep(-0.02, 0.42, el + 0.025 * sin(az * 3.0 + 1.0));
  var col = mix(pal(P_DUSK), pal(P_SKY), pow(wash, 0.6));
  col = mix(col, pal(P_DUSK) * 0.8, (1.0 - smoothstep(0.0, 0.12, el)) * 0.55 * (1.0 - 0.7 * night));

  let cloud = mist(az, el);
  // stars: a few hand-placed dots of bare paper, only at night
  if (night > 0.01 && el > 0.05) {
    let sg = vec2f(az, el) * 46.0;
    let ci = floor(sg);
    let h = hash22(ci);
    let dd = length(fract(sg) - 0.5 - (h - 0.5) * 0.7);
    let big = hash21(ci + 7.7);
    let star = step(0.985, h.x * 0.5 + h.y * 0.5 + 0.3 * big) * (1.0 - smoothstep(0.04 + 0.06 * big * big, 0.055 + 0.07 * big * big, dd)) * (1.0 - cloud);
    let twinkle = 0.75 + 0.25 * sin(G.camPos.w * (1.0 + 2.0 * h.y) + h.x * 40.0);
    col = mix(col, pal(P_FOAM), star * twinkle * night * smoothstep(0.05, 0.16, el) * (1.0 - storm));
  }

  // the moon, with a faint ring of lighter sky, and the red sun of morning and evening
  // (flat discs, as a block would print them: no glow)
  col = mix(col, pal(P_SUN), disc(az, el, G.moon));

  // a storm: Hiroshige's sudden shower, the head of the sheet brushed almost black, its lower
  // edge ragged where the wet brush dragged, and ink bleeding downward into the grey
  if (storm > 0.01) {
    let drift = G.camPos.w * 0.012;
    let rag = 0.07 * (ringNoise(az, 20.0, drift, 1.0) - 0.5) + 0.034 * (ringNoise(az, 70.0, drift * 2.0, el * 9.0) - 0.5)
      + 0.014 * (ringNoise(az, 232.0, 0.0, el * 55.0) - 0.5);
    let e = el + rag + 0.018 * sin(az * 2.0 + 0.6);
    // (grain of the brush: long strokes drawn across)
    let grain = ringNoise(az, 44.0, drift, el * 120.0 + 14.0 * ringNoise(az, 25.0, 0.0, 2.0)) - 0.5;
    let wash2 = smoothstep(0.07, 0.3, e) * 0.5;
    let head = smoothstep(0.235, 0.262, e + 0.03 * grain) * 0.62 + smoothstep(0.31, 0.43, e) * 0.34;
    let bleed = smoothstep(0.56, 0.86, ringNoise(az, 290.0, 3.0 * el, el * 4.5 + drift))
      * smoothstep(0.1, 0.24, e) * (1.0 - smoothstep(0.235, 0.265, e)) * 0.42;
    col = mix(col, pal(P_DUSK) * 0.66, wash2 * storm);
    col = mix(col, pal(P_DEEP) * 0.34 + pal(P_DUSK) * 0.08, clamp(head + bleed + 0.1 * grain * step(0.2, e), 0.0, 0.96) * storm);
  }

  // pale mist bands lying in the wash; the red sun stands clear in front of them
  col = mix(col, pal(P_CLOUD), cloud * 0.4 * (1.0 - wash * 0.4));
  col = mix(col, pal(P_SUN), disc(az, el, G.sun));

  // lightning as Hokusai cut it under the summit: a forked red-gold wedge, broad where it leaves
  // the lid and running out to needle points, a thread of bare paper down its middle
  if (flash > 0.01) {
    var db = az - G.misc.x;
    db -= TAU * round(db / TAU);
    col = mix(col, pal(P_CLOUD), flash * 0.3);
    if (abs(db) < 0.5 && el > 0.0 && el < 0.37) {
      let seed = G.misc.y;
      // (the kinks are struck at uneven heights, long runs and short)
      let eu = el + 0.017 * sin(el * 61.0 + seed) + 0.009 * sin(el * 143.0 + seed * 3.0);
      let lean = select(-1.0, 1.0, hash11(seed) > 0.5) * (0.22 + 0.3 * hash11(seed + 5.0));
      let x = db - 0.062 * boltKink(eu, 0.047, seed) - 0.026 * boltKink(eu, 0.014, seed + 51.0) - (0.36 - el) * lean;
      let w = (0.0007 + 0.018 * pow(el / 0.36, 1.7)) * step(el, 0.362) * (0.8 + 0.55 * abs(boltKink(eu, 0.047, seed + 7.0)));
      var near = abs(x) - w;      // distance outside the red block
      var core = abs(x) - w * 0.3; // and outside the reserve inside it
      for (var i = 0; i < 4; i++) {
        let fi = f32(i);
        let fork = 0.3 - 0.066 * fi + 0.02 * hash11(seed + fi * 7.0);
        let fell = fork - el;
        let reach = 0.1 - 0.012 * fi + 0.07 * hash11(seed + fi * 13.0);
        if (fell < 0.0 || fell > reach) { continue; }
        let dir = select(-1.0, 1.0, ((i + i32(seed)) & 1) == 0);
        let xb = x - dir * fell * (0.6 + 0.8 * hash11(seed + fi * 3.0))
          - 0.034 * (boltKink(eu, 0.021, seed + 9.0 * fi) - boltKink(fork, 0.021, seed + 9.0 * fi));
        let wb = (0.0007 + 0.018 * pow(fork / 0.36, 1.7)) * 0.8 * (1.0 - fell / reach);
        near = min(near, abs(xb) - wb);
        core = min(core, abs(xb) - wb * 0.2);
      }
      let px = 0.0009;
      let on = smoothstep(0.2, 0.45, flash);
      col = mix(col, mix(pal(P_RED), pal(P_SUN), 0.3) * 1.18, clamp(0.5 - near / px, 0.0, 1.0) * on);
      col = mix(col, vec3f(1.0, 0.95, 0.76), clamp(0.5 - core / px, 0.0, 1.0) * on);
    }
  }

  var id = ID_SKY;
  let ridge = fujiRidge(az);
  if (el < ridge && el > -0.006) {
    let v = (el + 0.004) / FUJI_H; // 0 at the foot, 1 at the summit
    // the snow line: a few long gullies of bare rock cut up into the cap, none alike
    let gz = az / FUJI_W * 5.0 + 2.6 * vnoise(vec2f(az * 31.0, 2.0)) + 0.7;
    let gully = 1.0 - abs(fract(gz) - 0.5) * 2.0;           // 1 on a gully's centre line
    let deep = hash11(floor(gz) + 3.0);
    let cut = pow(gully, 2.5) * (0.1 + 0.42 * deep);
    let line = 0.34 + cut + 0.05 * (vnoise(vec2f(az * 45.0, 7.0)) - 0.5) + 0.1 * smoothstep(-0.2, 1.0, az / FUJI_W);
    let snow = step(line, v);
    let body = mix(pal(P_FUJI), pal(P_DEEP), smoothstep(0.3, 0.0, v) * 0.6);
    col = mix(body, pal(P_FOAM), snow);
    id = mix(ID_FUJI, ID_SNOW, snow);
  }
  if (el < -0.006) { col = pal(P_FAR); }

  var o: FragOut;
  o.color = vec4f(col, 1.0);
  o.aux = vec4f(100000.0, id, 0.0, 0.0);
  return o;
}
`;

// ---------------------------------------------------------------------------------------------
// Motes: loose drops of water thrown up by the boat and by leaping fish. Simulated on the CPU,
// drawn like the spray: hand-cut dots of bare paper that take no outline.
// ---------------------------------------------------------------------------------------------
export const moteShader = /* wgsl */ `
struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) @interpolate(perspective, sample) uv: vec2f,
  @location(1) seed: f32,
};

@vertex fn vsMote(@builtin(vertex_index) vid: u32, @location(0) a: vec4f, @location(1) b: vec4f) -> VOut {
  let corner = vec2f(f32(vid & 1u), f32((vid >> 1u) & 1u)) * 2.0 - 1.0;
  let sz = min(a.w, distance(a.xyz, G.camPos.xyz) * 0.0065);
  let p = a.xyz + (G.camRight.xyz * corner.x + G.camUp.xyz * corner.y) * sz;
  var o: VOut;
  o.uv = corner;
  o.seed = b.x;
  o.clip = G.viewProj * vec4f(p, 1.0);
  return o;
}

@fragment fn fsMote(in: VOut) -> @location(0) vec4f {
  let h = hash22(vec2f(in.seed * 91.0, in.seed * 37.0 + 2.0));
  let ca = cos(h.x * TAU); let sa = sin(h.x * TAU);
  let v = vec2f(ca * in.uv.x + sa * in.uv.y, (ca * in.uv.y - sa * in.uv.x) * (1.0 + 0.18 * h.y));
  let a = atan2(v.y, v.x);
  let r = length(v) * (1.0 + 0.055 * sin(a * (2.0 + floor(h.y * 3.99)) + in.seed * 40.0));
  if (r > 0.76) { discard; }
  return vec4f(pal(P_FOAM), 1.0);
}
`;
