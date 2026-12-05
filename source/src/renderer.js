// WebGPU renderer. One multisampled scene pass (colour + an auxiliary target carrying view
// distance and pigment-region ids), then one printing pass that inks and textures the result
// straight onto the canvas.

import { TAU, clamp, v3 } from './math.js';
import { common, water, GLOBALS_SIZE } from './shaders/common.js';
import { oceanShader, heroShader, clawShader, sprayShader, boatShader, skyShader, moteShader } from './shaders/scene.js';
import { paperShader, postShader } from './shaders/post.js';
import { polarStrip, patchGrid, boatMesh, boatCapMesh, birdMesh, fishMesh, toriiMesh, collarMesh, ringMesh, rodMesh } from './meshes.js';
import { groveInstances, villageMeshes } from './village.js';
import { clawTexture } from './claws.js';
import { VILLAGE, SHELTER_FLOOR } from './shore.js';
import { waveData, HERO, getSeaScale } from './waves.js';
import { HOURS, HAIR, editionColors } from './palette.js';

const COLOR_FMT = 'rgba8unorm';
const AUX_FMT = 'rgba16float';
const DEPTH_FMT = 'depth32float';
export const MAX_BOATS = 48;
const BOAT_STRIDE = 20; // floats per boat instance: mat4 + tint
const ABOARD = new Set(['iitsuSit', 'oeiSit', 'gonza']); // props that ride in boats
export const MAX_PROPS = 320; // birds, fish and torii share one instance buffer
export const MAX_MOTES = 640;

// Offsets (in floats) into the Globals uniform block.
const O = { viewProj: 0, camPos: 16, camRight: 20, camUp: 24, camFwd: 28, screen: 32, hero: 36, boat: 40, grid: 44, counts: 48, light: 52, pal: 56, waves: 120, heroes: 184, visible: 1208, env: 1272, sun: 1276, moon: 1280, misc: 1284, shore: 1288, crop: 1292, hulls: 1296 };

export class Renderer {
  static async create(canvas) {
    if (!navigator.gpu) throw new Error('This browser does not support WebGPU.');
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('No WebGPU adapter is available on this device.');
    const timing = adapter.features.has('timestamp-query');
    const device = await adapter.requestDevice({ requiredFeatures: timing ? ['timestamp-query'] : [] });
    const context = canvas.getContext('webgpu');
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: 'opaque' });
    const r = new Renderer(device, context, format, canvas, timing);
    r.adapterInfo = adapter.info || {};
    return r;
  }

  constructor(device, context, format, canvas, timing) {
    this.device = device;
    this.context = context;
    this.format = format;
    this.canvas = canvas;
    this.lost = false;
    device.lost.then((info) => { this.lost = true; this.onLost && this.onLost(info); });

    this.globals = new Float32Array(GLOBALS_SIZE / 4);
    this.globals.set(waveData, O.waves);
    this.globalsBuf = device.createBuffer({ size: GLOBALS_SIZE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.postData = new Float32Array(40);
    this.postBuf = device.createBuffer({ size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.boatData = new Float32Array(MAX_BOATS * BOAT_STRIDE);
    this.boatBuf = device.createBuffer({ size: this.boatData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.boatCount = 0;
    this.propData = new Float32Array(MAX_PROPS * BOAT_STRIDE);
    this.propBuf = device.createBuffer({ size: this.propData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.propRuns = []; // [{ kind: 'bird' | 'fish' | 'torii' | 'ring', first, count }]
    this.propCount = 0;
    this.moteData = new Float32Array(MAX_MOTES * 8);
    this.moteBuf = device.createBuffer({ size: this.moteData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.moteCount = 0;

    this.sceneLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d-array' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    this.clawTex = clawTexture(device);
    this.sceneBind = device.createBindGroup({
      layout: this.sceneLayout,
      entries: [
        { binding: 0, resource: { buffer: this.globalsBuf } },
        { binding: 1, resource: this.clawTex.createView({ dimension: '2d-array' }) },
        { binding: 2, resource: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 4 }) },
      ],
    });
    this.postLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '2d-array' } },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 7, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      ],
    });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });

    // Static meshes (independent of the quality tier).
    // the painting shown on the opening screen (a blank sheet until it has been decoded)
    this.printTex = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    device.queue.writeTexture({ texture: this.printTex }, new Uint8Array([236, 223, 195, 255]), {}, [1, 1]);
    this.printView = this.printTex.createView();
    this.printAspect = 2000 / 1344;

    const pal = editionColors(HOURS[0]);
    this.boatMesh = this.upload(boatMesh({ cloth: pal[11], skin: pal[12], hair: HAIR, wood: pal[9], foam: pal[3], pale: pal[2], red: pal[15] }));
    this.capMesh = this.upload(boatCapMesh());
    this.propMeshes = {
      bird: this.upload(birdMesh({ white: pal[3], dark: HAIR, grey: pal[2] })),
      fish: this.upload(fishMesh({ back: pal[0], side: pal[1], belly: pal[3] })),
      rod: this.upload(rodMesh([0.72, 0.61, 0.37], 0.4, 6)),
      line: this.upload(rodMesh([0.11, 0.14, 0.24])),
      torii: this.upload(toriiMesh({ red: pal[15], dark: HAIR, stone: pal[5] })),
      ring: this.upload(ringMesh({ foam: pal[3], grey: pal[2] })),
      collar: this.upload(collarMesh({ foam: pal[3], grey: pal[2] })),
    };
    // the coast, the village and its people
    for (const [kind, mesh] of Object.entries(villageMeshes())) this.propMeshes[kind] = this.upload(mesh);
    const groves = groveInstances();
    this.groveCount = groves.length / 8;
    this.groveBuf = device.createBuffer({ size: groves.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(this.groveBuf, 0, groves);

    this.modules = {
      ocean: this.module(common + water + oceanShader, 'ocean'),
      hero: this.module(common + water + heroShader, 'great wave'),
      claw: this.module(common + clawShader, 'claws'),
      spray: this.module(common + sprayShader, 'spray'),
      boat: this.module(common + boatShader + '\n@fragment fn fsCap() {}\n', 'boat'),
      sky: this.module(common + skyShader, 'sky'),
      mote: this.module(common + moteShader, 'motes'),
      post: this.module(postShader, 'post'),
      paper: this.module(paperShader, 'paper'),
    };
    this.paperPipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: this.modules.paper, entryPoint: 'vsPaper' },
      fragment: { module: this.modules.paper, entryPoint: 'fsPaper', targets: [{ format: 'rgba8unorm' }, { format: 'rgba8unorm' }] },
      primitive: { topology: 'triangle-list' },
    });
    this.paperSize = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.postPipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.postLayout] }),
      vertex: { module: this.modules.post, entryPoint: 'vsPost' },
      fragment: { module: this.modules.post, entryPoint: 'fsPost', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
    });

    if (timing) {
      this.querySet = device.createQuerySet({ type: 'timestamp', count: 2 });
      this.queryResolve = device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
      this.queryRead = device.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      this.queryBusy = false;
    }
    this.gpuMs = 0;
    this.tier = null;
    this.width = 0;
    this.height = 0;
    this.visibleCount = 0;
    this.stats = { waves: 0, tris: 0 };
  }

  module(code, label) {
    const m = this.device.createShaderModule({ code, label });
    m.getCompilationInfo().then((info) => {
      for (const msg of info.messages) {
        if (msg.type === 'error') console.error(`[wgsl:${label}] ${msg.lineNum}:${msg.linePos} ${msg.message}`);
      }
    });
    return m;
  }

  upload(mesh) {
    const d = this.device;
    const vb = d.createBuffer({ size: mesh.verts.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    d.queue.writeBuffer(vb, 0, mesh.verts);
    const size = Math.ceil(mesh.idx.byteLength / 4) * 4;
    const ib = d.createBuffer({ size, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST, mappedAtCreation: true });
    new mesh.idx.constructor(ib.getMappedRange(0, size), 0, mesh.idx.length).set(mesh.idx);
    ib.unmap();
    return { vb, ib, count: mesh.idx.length, format: mesh.idx instanceof Uint16Array ? 'uint16' : 'uint32' };
  }

  /** (Re)build everything that depends on the quality tier. */
  setTier(tier) {
    const prev = this.tier;
    this.tier = tier;
    for (const k of ['strip', 'patchHi', 'patchLo']) {
      if (this[k]) { this[k].vb.destroy(); this[k].ib.destroy(); }
    }
    this.strip = this.upload(polarStrip(tier.rings));
    this.patchHi = this.upload(patchGrid(...tier.patchHi));
    this.patchLo = this.upload(patchGrid(...tier.patchLo));
    if (!prev || prev.msaa !== tier.msaa) this.buildPipelines();
    this.width = 0; // force target rebuild
  }

  buildPipelines() {
    const d = this.device, M = this.modules;
    const layout = d.createPipelineLayout({ bindGroupLayouts: [this.sceneLayout] });
    const multisample = { count: this.tier.msaa };
    const depth = (write = true, compare = 'greater') => ({ format: DEPTH_FMT, depthWriteEnabled: write, depthCompare: compare });
    const both = [{ format: COLOR_FMT }, { format: AUX_FMT }];
    const none = [{ format: COLOR_FMT, writeMask: 0 }, { format: AUX_FMT, writeMask: 0 }];
    const make = (module, vs, fs, buffers, targets, opts = {}) => d.createRenderPipeline({
      layout, multisample: opts.cutout ? { ...multisample, alphaToCoverageEnabled: multisample.count > 1 } : multisample,
      vertex: { module, entryPoint: vs, buffers },
      fragment: { module, entryPoint: fs, targets },
      primitive: { topology: opts.topology || 'triangle-list', cullMode: 'none' },
      depthStencil: opts.depth || depth(),
    });
    const uvBuf = [{ arrayStride: 8, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }] }];
    const boatBufs = [
      { arrayStride: 40, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x4' },
      ] },
      { arrayStride: BOAT_STRIDE * 4, stepMode: 'instance', attributes: [0, 1, 2, 3, 4].map((i) => ({ shaderLocation: 3 + i, offset: i * 16, format: 'float32x4' })) },
    ];
    this.pipes = {
      ocean: make(M.ocean, 'vsOcean', 'fsOcean', uvBuf, both),
      hero: make(M.hero, 'vsHero', 'fsHero', uvBuf, both),
      claw: make(M.claw, 'vsClaw', 'fsClaw', [], both, { topology: 'triangle-strip', cutout: true }),
      spray: make(M.spray, 'vsSpray', 'fsSpray', [], [{ format: COLOR_FMT }, { format: AUX_FMT, writeMask: 0 }], { topology: 'triangle-strip', depth: depth(false) }),
      boat: make(M.boat, 'vsBoat', 'fsBoat', boatBufs, both),
      cap: make(M.boat, 'vsCap', 'fsCap', boatBufs, none),
      torii: make(M.boat, 'vsBoat', 'fsBoat', boatBufs, both),
      ring: make(M.boat, 'vsAfloat', 'fsBoat', boatBufs, both),
      collar: make(M.boat, 'vsAfloat', 'fsBoat', boatBufs, both),
      bird: make(M.boat, 'vsBird', 'fsBird', boatBufs, both),
      fish: make(M.boat, 'vsFish', 'fsBoat', boatBufs, both),
      static: make(M.boat, 'vsStatic', 'fsStatic', boatBufs, both),
      land: make(M.boat, 'vsStatic', 'fsLand', boatBufs, both),
      grove: make(M.boat, 'vsGrove', 'fsGrove', [{ arrayStride: 32, stepMode: 'instance', attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32x4' }] }],
        both, { topology: 'triangle-strip', cutout: true }),
      mote: make(M.mote, 'vsMote', 'fsMote', [{ arrayStride: 32, stepMode: 'instance', attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32x4' }] }],
        [{ format: COLOR_FMT }, { format: AUX_FMT, writeMask: 0 }], { topology: 'triangle-strip', depth: depth(false) }),
      sky: make(M.sky, 'vsSky', 'fsSky', [], both, { depth: depth(false, 'greater-equal') }),
    };
  }

  /** Match the canvas backing store and scene targets to a display size and render scale. */


  makeTargets(w, h) {
    const tier = this.tier, d = this.device;
    this.width = w; this.height = h; this.targetMsaa = tier.msaa;
    for (const t of this.targets ? Object.values(this.targets) : []) t && t.destroy();
    const tex = (format, samples, sampled) => d.createTexture({
      size: [w, h], format, sampleCount: samples,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | (sampled ? GPUTextureUsage.TEXTURE_BINDING : 0),
    });
    const ms = tier.msaa > 1;
    this.targets = {
      color: tex(COLOR_FMT, 1, true),
      aux: tex(AUX_FMT, 1, true),
      depth: tex(DEPTH_FMT, tier.msaa, false),
      msColor: ms ? tex(COLOR_FMT, tier.msaa, false) : null,
      msAux: ms ? tex(AUX_FMT, tier.msaa, false) : null,
    };
    this.views = Object.fromEntries(Object.entries(this.targets).map(([k, t]) => [k, t && t.createView()]));
    this.bindPost();
  }

  resize(cssW, cssH, dpr, scale) {
    const tier = this.tier;
    let cw = Math.max(2, Math.round(cssW * dpr)), ch = Math.max(2, Math.round(cssH * dpr));
    const lim = this.device.limits.maxTextureDimension2D;
    const fit = Math.min(1, lim / cw, lim / ch, Math.sqrt((3840 * 2400) / (cw * ch)));
    cw = Math.floor(cw * fit); ch = Math.floor(ch * fit);
    if (this.canvas.width !== cw || this.canvas.height !== ch) { this.canvas.width = cw; this.canvas.height = ch; }
    const cap = Math.min(1, Math.sqrt(tier.maxPixels / (cw * ch)));
    const w = Math.max(64, Math.round((cw * scale * cap) / 2) * 2), h = Math.max(64, Math.round((ch * scale * cap) / 2) * 2);
    if (w === this.width && h === this.height && this.targetMsaa === tier.msaa && this.targets) return;
    this.makeTargets(w, h);
  }

  /** Lay down the grain of the sheet for a canvas of this size (once; it never moves). */
  bakePaper(enc, w, h) {
    if (this.paper && this.paper.w === w && this.paper.h === h) return;
    const d = this.device;
    if (this.paper) for (const t of this.paper.tex) t.destroy();
    const tex = [0, 1].map(() => d.createTexture({ size: [w, h], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT }));
    this.paper = { w, h, tex, views: tex.map((t) => t.createView()) };
    d.queue.writeBuffer(this.paperSize, 0, new Float32Array([w, h, 0, 0]));
    const pass = enc.beginRenderPass({ colorAttachments: this.paper.views.map((view) => ({ view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] })) });
    pass.setPipeline(this.paperPipeline);
    pass.setBindGroup(0, d.createBindGroup({ layout: this.paperPipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.paperSize } }] }));
    pass.draw(3);
    pass.end();
    this.bindPost();
  }

  bindPost() {
    if (!this.views || !this.paper) return;
    this.postBind = this.device.createBindGroup({
      layout: this.postLayout,
      entries: [
        { binding: 0, resource: { buffer: this.postBuf } },
        { binding: 1, resource: this.views.color },
        { binding: 2, resource: this.views.aux },
        { binding: 3, resource: this.sampler },
        { binding: 4, resource: this.printView },
        { binding: 5, resource: this.clawTex.createView({ dimension: '2d-array' }) },
        { binding: 6, resource: this.paper.views[0] },
        { binding: 7, resource: this.paper.views[1] },
      ],
    });
  }

  /**
   * Hang the painting for the opening screen: Hokusai's print, decoded, with every smaller size
   * of it made ahead (filtered well), so it stays crisp on the wall and sharp close up.
   */
  async setPrint(img) {
    const d = this.device;
    const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
    const levels = Math.floor(Math.log2(Math.max(w, h))) + 1;
    const tex = d.createTexture({ size: [w, h], mipLevelCount: levels, format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    for (let l = 0; l < levels; l++) {
      const lw = Math.max(1, w >> l), lh = Math.max(1, h >> l);
      const bmp = await createImageBitmap(img, l ? { resizeWidth: lw, resizeHeight: lh, resizeQuality: 'high' } : {});
      d.queue.copyExternalImageToTexture({ source: bmp }, { texture: tex, mipLevel: l }, [lw, lh]);
      bmp.close();
    }
    this.printTex.destroy();
    this.printTex = tex;
    this.printView = tex.createView();
    this.printAspect = w / h;
    this.bindPost();
  }

  /** Begin a frame's list of props. */
  resetProps() { this.propRuns.length = 0; this.propCount = 0; }
  /** Add one prop instance; consecutive instances of a kind are drawn together. */
  addProp(kind, matrix, phase = 0) {
    if (this.propCount >= MAX_PROPS) return;
    const o = this.propCount * BOAT_STRIDE;
    this.propData.set(matrix, o);
    this.propData[o + 16] = 1; this.propData[o + 17] = 1; this.propData[o + 18] = 1; this.propData[o + 19] = phase;
    const last = this.propRuns[this.propRuns.length - 1];
    if (last && last.kind === kind) last.count++;
    else this.propRuns.push({ kind, first: this.propCount, count: 1 });
    this.propCount++;
  }

  /** One run of instances of a prop. Returns the triangles drawn. */
  drawRun(pass, run) {
    const mesh = this.propMeshes[run.kind];
    pass.setPipeline(this.pipes[run.kind] || this.pipes.static);
    pass.setVertexBuffer(0, mesh.vb);
    pass.setVertexBuffer(1, this.propBuf);
    pass.setIndexBuffer(mesh.ib, mesh.format);
    pass.drawIndexed(mesh.count, run.count, 0, 0, run.first);
    return (mesh.count / 3) * run.count;
  }

  /** Per-boat instance: model matrix and timber tint (w = phase offset for the crew). */
  setBoat(i, matrix, tint, phase) {
    const o = i * BOAT_STRIDE;
    this.boatData.set(matrix, o);
    this.boatData[o + 16] = tint[0]; this.boatData[o + 17] = tint[1]; this.boatData[o + 18] = tint[2]; this.boatData[o + 19] = phase;
  }

  /**
   * Hand the water the boats nearest the eye, so that it can mark itself round them (see
   * hullMarks in shaders/common.js). Returns how many. Boat 0 is the player's.
   */
  packHulls(cam, player, time) {
    const B = this.boatData, found = [];
    for (let i = 0; i < this.boatCount; i++) {
      const o = i * BOAT_STRIDE;
      if (B[o] === 0 && B[o + 2] === 0) continue; // (hidden)
      const dist = Math.hypot(B[o + 12] - cam.pos[0], B[o + 14] - cam.pos[2]);
      // (nor those wholly behind the eye)
      const ahead = (B[o + 12] - cam.pos[0]) * cam.fwd[0] + (B[o + 13] - cam.pos[1]) * cam.fwd[1] + (B[o + 14] - cam.pos[2]) * cam.fwd[2];
      if ((dist < 420 && ahead > -22) || i === 0) found.push({ o, i, dist: i === 0 ? -1 : dist });
    }
    found.sort((a, b) => a.dist - b.dist);
    const n = Math.min(found.length, 6);
    for (let k = 0; k < n; k++) {
      const { o, i } = found[k];
      const phase = B[o + 19];
      // (a negative phase marks a boat tied up; held on a wave's face she still cuts the water)
      let way = phase < 0 ? 0 : 0.72;
      if (i === 0) way = Math.min(Math.max((Math.max(Math.abs(player.speed), player.held || 0) - 0.3) / 6.5, 0), 1);
      // the crew's stroke, and how hard they pull (which rides on the length of the side vector).
      // Held on a wave's face they ship their oars along her sides: a negative stroke says how far.
      if (i === 0) this.ship = clamp((this.ship || 0) + (player.held > 0 ? 0.04 : -0.04), 0, 1);
      const shipped = i === 0 && this.ship > 0;
      const stroke = i === 0 ? (shipped ? -this.ship : player.strokePhase || 0) : (((time * 0.334 + phase) % 1) + 1) % 1;
      const pull = i === 0 ? (shipped ? 0 : player.rowing || 0) : phase < 0 ? 0 : 1;
      const len = 1 + pull;
      this.globals.set([
        B[o + 12], B[o + 13], B[o + 14], way,
        B[o], B[o + 1], B[o + 2], phase,
        B[o + 8] * len, B[o + 9] * len, B[o + 10] * len, stroke,
      ], O.hulls + k * 12);
    }
    return n;
  }

  /** Choose which great waves to draw: frustum-cull, nearest first. */
  selectWaves(sea, cam, planes) {
    const out = [];
    for (const H of sea.list) {
      const c = [H.worldX - H.bow * 0.4, H.ampNow * 0.45, H.zc];
      const radius = Math.hypot(H.lc, 52) + 6;
      let inside = true;
      for (const p of planes) {
        if (p[0] * c[0] + p[1] * c[1] + p[2] * c[2] + p[3] < -radius) { inside = false; break; }
      }
      if (!inside) continue;
      const dx = Math.max(Math.abs(cam.pos[0] - c[0]) - 50, 0), dz = Math.max(Math.abs(cam.pos[2] - c[2]) - H.lc, 0);
      out.push({ H, dist: Math.hypot(dx, dz, cam.pos[1] - c[1]) });
    }
    out.sort((a, b) => a.dist - b.dist);
    return out;
  }

  /**
   * Draw one frame.
   * cam: { pos, right, up, fwd, fovY, aspect, viewProj }   sea: Sea   colors: pigment list
   */
  frame(cam, sea, time, colors, boat = { heading: 0, speed: 0 }, fx = {}) {
    if (this.lost || !this.targets) return;
    const d = this.device, T = this.tier, g = this.globals;

    // ---- uniforms
    g.set(cam.viewProj, O.viewProj);
    g.set([cam.pos[0], cam.pos[1], cam.pos[2], time], O.camPos);
    g.set([cam.right[0], cam.right[1], cam.right[2], cam.aspect], O.camRight);
    g.set([cam.up[0], cam.up[1], cam.up[2], Math.max(Math.abs(boat.speed), boat.held || 0)], O.camUp); // (held on a wave's face she still cuts the water)
    g.set([cam.fwd[0], cam.fwd[1], cam.fwd[2], Math.tan(cam.fovY / 2)], O.camFwd);
    g.set([this.width, this.height, 1 / this.width, 1 / this.height], O.screen);
    const ringB = Math.log(9000 / 3.2 + 1);
    g.set([T.rings, T.cols, 3.2, ringB], O.grid);
    g.set([T.claws, T.spray, HERO.frontLen, 0], O.counts);
    g.set(v3.norm([-0.45, 0.8, 0.4]), O.light);
    g[O.light + 3] = boat.heading;
    for (let i = 0; i < colors.length; i++) g.set(colors[i], O.pal + i * 4);
    g.set(sea.data, O.heroes);
    // The polar grid is laid out in rest space, so centre it on the rest point that the swell
    // carries to the camera; otherwise the water at the viewer's feet slides out of the wedge.
    const centre = sea.restPoint(cam.pos[0], cam.pos[2]);
    g.set([sea.boat[0], sea.boat[1], centre[0], centre[1]], O.boat);

    const planes = frustumPlanes(cam.viewProj);
    const vis = this.selectWaves(sea, cam, planes);
    const nVis = Math.min(vis.length, 64);
    let nHi = 0;
    for (let i = 0; i < nVis; i++) {
      g[O.visible + i] = vis[i].H.slot;
      // (past this the dense patch buys nothing the eye can find: its cells are already a few pixels)
      if (i < T.hiWaves && vis[i].dist < 240) nHi = i + 1;
    }
    const nClaw = Math.min(nVis, T.clawWaves), nSpray = Math.min(nVis, T.sprayWaves);
    g.set([sea.shift, HERO.cellX, HERO.cellZ, nVis], O.hero);
    g.set(fx.env || [0, 0, 0, 0], O.env);
    g.set(fx.sun || [0, 0, 0.03, 0], O.sun);
    g.set(fx.moon || [0, 0, 0.03, 0], O.moon);
    g.set([fx.boltAz || 0, fx.boltSeed || 0, getSeaScale(), this.packHulls(cam, boat, time)], O.misc);
    g.set([VILLAGE.x, VILLAGE.z, SHELTER_FLOOR, 0], O.shore);
    g.set(cam.crop || [0, 0, 1, 1], O.crop);
    d.queue.writeBuffer(this.globalsBuf, 0, g);
    if (this.boatCount) d.queue.writeBuffer(this.boatBuf, 0, this.boatData, 0, this.boatCount * BOAT_STRIDE);
    if (this.propCount) d.queue.writeBuffer(this.propBuf, 0, this.propData, 0, this.propCount * BOAT_STRIDE);
    if (this.moteCount) d.queue.writeBuffer(this.moteBuf, 0, this.moteData, 0, this.moteCount * 8);

    const canvasTex = this.context.getCurrentTexture();
    const p = this.postData;
    p.set([this.width, this.height, 1 / this.width, 1 / this.height], 0);
    p.set([canvasTex.width, canvasTex.height, time, Math.max(0.8, (1.25 * this.height) / 1080)], 4);
    p.set([colors[7][0], colors[7][1], colors[7][2], 0.92], 8);
    p.set([colors.paper[0], colors.paper[1], colors.paper[2], 1], 12);
    p.set(fx.intro || [0, 0, 0, 0], 16);
    p.set(fx.rect || [0.5, 0.5, 0.5, 0.5], 20);
    p.set([fx.env ? fx.env[3] : 0, fx.env ? fx.env[2] : 0, fx.env ? fx.env[0] : 0, 0], 24);
    p.set([0.075, 0.105, 0.2, 0], 28);
    p.set(fx.stroke || [0.5, 0.5, 0, 0], 32);
    p.set([0, 0, 0, 0], 36);
    d.queue.writeBuffer(this.postBuf, 0, p);
    // while the painting covers everything there is no scene to draw
    const skipScene = !!fx.skipScene;

    // ---- sea wedge: only the columns of the polar grid that the camera can see
    const wedge = seaWedge(cam, T.cols);

    const enc = d.createCommandEncoder();
    const ms = T.msaa > 1;
    const V = this.views;
    const useQuery = this.querySet && !this.queryBusy;
    const scene = enc.beginRenderPass({
      colorAttachments: [
        { view: ms ? V.msColor : V.color, resolveTarget: ms ? V.color : undefined, loadOp: 'clear', storeOp: ms ? 'discard' : 'store', clearValue: [0, 0, 0, 1] },
        { view: ms ? V.msAux : V.aux, resolveTarget: ms ? V.aux : undefined, loadOp: 'clear', storeOp: ms ? 'discard' : 'store', clearValue: [100000, 0, 0, 0] },
      ],
      depthStencilAttachment: { view: V.depth, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'discard' },
      timestampWrites: useQuery ? { querySet: this.querySet, beginningOfPassWriteIndex: 0 } : undefined,
    });
    scene.setBindGroup(0, this.sceneBind);
    let tris = 0;
    if (!skipScene) {
    if (this.boatCount) {
      scene.setPipeline(this.pipes.boat);
      scene.setVertexBuffer(0, this.boatMesh.vb);
      scene.setVertexBuffer(1, this.boatBuf);
      scene.setIndexBuffer(this.boatMesh.ib, this.boatMesh.format);
      scene.drawIndexed(this.boatMesh.count, this.boatCount);
      // (whoever rides in a hull must be printed before its lid is laid on, or the lid would
      // cut them off at the gunwale)
      for (const run of this.propRuns) if (ABOARD.has(run.kind)) tris += this.drawRun(scene, run);
      scene.setVertexBuffer(1, this.boatBuf);
      scene.setPipeline(this.pipes.cap);
      scene.setVertexBuffer(0, this.capMesh.vb);
      scene.setIndexBuffer(this.capMesh.ib, this.capMesh.format);
      scene.drawIndexed(this.capMesh.count, this.boatCount);
      tris += (this.boatMesh.count / 3) * this.boatCount;
    }
    for (const run of this.propRuns) if (!(this.boatCount && ABOARD.has(run.kind))) tris += this.drawRun(scene, run);
    // (the woods stand wherever the ground they grow on is drawn)
    if (this.propRuns.some((run) => run.kind === 'land')) {
      scene.setPipeline(this.pipes.grove);
      scene.setVertexBuffer(0, this.groveBuf);
      scene.draw(4, this.groveCount);
      tris += 2 * this.groveCount;
    }
    if (nVis) {
      scene.setPipeline(this.pipes.hero);
      for (const [mesh, first, count] of [[this.patchHi, 0, nHi], [this.patchLo, nHi, nVis - nHi]]) {
        if (!count) continue;
        scene.setVertexBuffer(0, mesh.vb);
        scene.setIndexBuffer(mesh.ib, mesh.format);
        scene.drawIndexed(mesh.count, count, 0, 0, first);
        tris += (mesh.count / 3) * count;
      }
    }
    scene.setPipeline(this.pipes.ocean);
    scene.setVertexBuffer(0, this.strip.vb);
    scene.setIndexBuffer(this.strip.ib, this.strip.format);
    // the wedge may straddle column 0: draw it as up to two runs of whole columns
    const head = Math.min(wedge.count, T.cols - wedge.first);
    scene.drawIndexed(this.strip.count, head, 0, 0, wedge.first);
    if (wedge.count > head) scene.drawIndexed(this.strip.count, wedge.count - head, 0, 0, 0);
    tris += (this.strip.count / 3) * wedge.count;
    if (nClaw) {
      scene.setPipeline(this.pipes.claw);
      scene.draw(4, nClaw * T.claws);
      tris += 2 * nClaw * T.claws;
    }
    scene.setPipeline(this.pipes.sky);
    scene.draw(3);
    // Spray goes last and leaves depth and region ids alone: flecks are printed over whatever
    // is behind them and take no outline.
    if (nSpray) {
      scene.setPipeline(this.pipes.spray);
      scene.draw(4, nSpray * T.spray);
    }
    if (this.moteCount) {
      scene.setPipeline(this.pipes.mote);
      scene.setVertexBuffer(0, this.moteBuf);
      scene.draw(4, this.moteCount);
    }
    }
    scene.end();

    this.bakePaper(enc, canvasTex.width, canvasTex.height);
    const post = enc.beginRenderPass({
      colorAttachments: [{ view: canvasTex.createView(), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 1] }],
      timestampWrites: useQuery ? { querySet: this.querySet, endOfPassWriteIndex: 1 } : undefined,
    });
    post.setPipeline(this.postPipeline);
    post.setBindGroup(0, this.postBind);
    post.draw(3);
    post.end();

    if (useQuery) {
      enc.resolveQuerySet(this.querySet, 0, 2, this.queryResolve, 0);
      enc.copyBufferToBuffer(this.queryResolve, 0, this.queryRead, 0, 16);
    }
    d.queue.submit([enc.finish()]);
    if (useQuery) {
      this.queryBusy = true;
      this.queryRead.mapAsync(GPUMapMode.READ).then(() => {
        const t = new BigInt64Array(this.queryRead.getMappedRange());
        const ms2 = Number(t[1] - t[0]) / 1e6;
        if (ms2 > 0 && ms2 < 1000) this.gpuMs = ms2;
        this.queryRead.unmap();
        this.queryBusy = false;
      }).catch(() => { this.queryBusy = false; });
    }
    this.stats.waves = nVis;
    this.stats.tris = tris;
  }
}

/** Five clip planes (left, right, bottom, top, near) of a reversed-Z infinite projection. */
function frustumPlanes(m) {
  const row = (i) => [m[i], m[4 + i], m[8 + i], m[12 + i]];
  const r0 = row(0), r1 = row(1), r2 = row(2), r3 = row(3);
  const add = (a, b, s) => a.map((v, i) => v + s * b[i]);
  return [add(r3, r0, 1), add(r3, r0, -1), add(r3, r1, 1), add(r3, r1, -1), add(r3, r2, -1)].map((p) => {
    const l = Math.hypot(p[0], p[1], p[2]) || 1;
    return p.map((v) => v / l);
  });
}

/** Which columns of the polar sea grid fall inside the view. */
function seaWedge(cam, cols) {
  const th = Math.tan(cam.fovY / 2), tw = th * cam.aspect;
  const yaw = Math.atan2(cam.fwd[0], -cam.fwd[2]);
  let spread = 0, full = false;
  // straight down inside the frustum -> the whole disc is visible
  const df = -cam.fwd[1], dr = -cam.right[1], du = -cam.up[1];
  if (df > 0 && Math.abs(dr) <= tw * df * 1.15 && Math.abs(du) <= th * df * 1.15) full = true;
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [-1, 0], [1, 0]]) {
    const x = cam.fwd[0] + sx * tw * cam.right[0] + sy * th * cam.up[0];
    const y = cam.fwd[1] + sx * tw * cam.right[1] + sy * th * cam.up[1];
    const z = cam.fwd[2] + sx * tw * cam.right[2] + sy * th * cam.up[2];
    if (Math.hypot(x, z) < 0.2 * Math.hypot(x, y, z)) { full = true; break; }
    let a = Math.atan2(x, -z) - yaw;
    a -= Math.round(a / TAU) * TAU;
    spread = Math.max(spread, Math.abs(a));
  }
  if (spread > 2.5) full = true;
  if (full) return { first: 0, count: cols };
  const margin = 0.3; // generous: waves shift the water sideways by several metres near the eye
  let first = Math.floor(((yaw - spread - margin) / TAU) * cols);
  const count = Math.min(cols, Math.ceil(((2 * (spread + margin)) / TAU) * cols) + 2);
  first = ((first % cols) + cols) % cols;
  return { first, count };
}
