// The soundscape, synthesised live with the Web Audio API. No samples: everything is shaped
// noise, a few oscillators and plucked strings worked out on the spot.
//
//   sea bed   brown noise, low: the weight of open water
//   wash      pink noise breathing with the swell; the lap of the cove
//   roar      the nearest great wave, panned to where it stands, swelling as it rears up
//   hollow    the tube of a curling face: resonances that open round a boat under the lip
//   breakers  crests coming down: a thud, a long tearing body and the fizz that follows
//   wind      two wandering resonant bands, gusting, stronger aloft and at speed
//   hull      water slapping the planks, the eight oars, timber creaking, bows slamming
//   weather   rain in two layers, thunder, plovers; wind chimes in the village's lee
//   music     koto and shamisen (Karplus-Strong), shakuhachi (breath and pipe), taiko, temple
//             bell and clappers, in the In scale: a theme for the wave, and a score that follows
//             the village, the open sea, the waiting, the ride, the race, the squall and night
//
// Mix: ambience, effects and music have their own buses into a gentle compressor. Ambience
// ducks under speech, closes down behind the paper on the wall, and goes dull and far while a
// moment is held, so that what the tale wants heard stands alone.

import { clamp, mix, smoothstep } from './math.js';

function noiseBuffer(ctx, kind, seconds = 4) {
  const n = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, brown = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'white') d[i] = w * 0.5;
    else if (kind === 'pink') {
      b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.16;
    } else {
      brown = (brown + 0.02 * w) / 1.02;
      d[i] = brown * 3.2;
    }
  }
  // cross-fade the tail into the head so the loop is seamless
  const f = Math.floor(ctx.sampleRate * 0.25);
  for (let i = 0; i < f; i++) {
    const k = i / f;
    d[i] = d[i] * k + d[n - f + i] * (1 - k);
  }
  return buf;
}

// The In scale (miyako-bushi) on D: the half-step pentatonic of koto music.
const SCALE = [0, 1, 5, 7, 8];
const D3 = 146.83;
/** Frequency of scale degree n (0 = D3; five degrees to the octave). */
const degree = (n) => D3 * Math.pow(2, Math.floor(n / 5) + SCALE[((n % 5) + 5) % 5] / 12);

// The theme of the wave, as [degree, beat]: it climbs, hangs a half-step above the fifth, and
// falls home. B answers it from higher up.
const THEME = [[5, 0], [7, 1], [8, 2], [10, 3.5], [11, 5], [10, 5.5], [8, 6], [7, 7.5], [5, 8.5]];
const THEME_B = [[10, 0], [11, 0.5], [13, 1], [15, 2.5], [13, 4], [11, 4.5], [10, 5], [8, 6], [7, 7], [8, 7.5], [10, 8.5]];
// The two bars the crew race to.
const RACE_TUNE = [5, null, 5, 8, 7, null, 5, 3, 5, null, 8, 10, 11, 10, 8, 7];

/** A plucked string, rendered once per pitch (Karplus-Strong with a soft pick). */
function pluckBuffer(ctx, freq, seconds = 3.2) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(1, n, sr);
  const d = buf.getChannelData(0);
  const N = Math.max(2, Math.round(sr / freq));
  let lp = 0;
  for (let i = 0; i < N; i++) {
    lp += ((Math.random() * 2 - 1) - lp) * 0.55;        // a soft pick: less hiss in the attack
    d[i] = lp * (1 - Math.cos((i / N) * Math.PI * 2 * 1.5)) * 0.5; // plucked off-centre
  }
  const decay = Math.pow(0.001, 1 / (freq * (2.2 + 180 / freq)));  // low strings ring longer
  for (let i = N; i < n; i++) d[i] = decay * (0.5 * d[i - N] + 0.5 * d[i - N + 1 < i ? i - N + 1 : i - N]);
  const f = Math.floor(sr * 0.25);
  for (let i = 0; i < f; i++) d[n - 1 - i] *= i / f;
  return buf;
}

export class Soundscape {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.music = true;
    this.strings = new Map();
    this.phrase = 6;      // seconds until the koto's next phrase
    this.flute = 20;
    this.drum = 0;
    this.chirp = 2;
    this.catchNote = 0;
    this.thunders = [];
    this.t = 0;
    this.stroke = 0;
    this.creak = 3;
    this.gust = 0;
    this.slamCd = 0;
    this.dropFired = false;
    this.breakCd = 4;
    this.farCd = 9;
    this.curlWas = new WeakMap();
    this.fizz = 0;
    this.chime = 5;
    this.heart = 0;
    this.beat = 0;
    this.beatClock = 0;
    this.roll = 8;
    this.drift = 0;       // music is held back a while after something large has been played
  }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    const master = (this.master = ctx.createGain());
    master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 14; comp.ratio.value = 3.5; comp.attack.value = 0.012; comp.release.value = 0.38;
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 2048;
    master.connect(comp).connect(ctx.destination);
    comp.connect(this.meter);
    master.gain.setTargetAtTime(this.muted ? 0 : 0.9, ctx.currentTime, 1.2);

    // the buses
    this.amb = ctx.createGain();
    this.ambTone = ctx.createBiquadFilter();
    this.ambTone.type = 'lowpass'; this.ambTone.frequency.value = 18000; this.ambTone.Q.value = 0.4;
    this.amb.connect(this.ambTone).connect(master);
    this.sfx = ctx.createGain();
    this.sfx.connect(master);

    this.buffers = { white: noiseBuffer(ctx, 'white'), pink: noiseBuffer(ctx, 'pink'), brown: noiseBuffer(ctx, 'brown', 6) };
    const layer = (kind, type, freq, q, gain, pan = false) => {
      const src = ctx.createBufferSource();
      src.buffer = this.buffers[kind];
      src.loop = true;
      src.playbackRate.value = 0.9 + Math.random() * 0.2;
      const filter = ctx.createBiquadFilter();
      filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      let tail = g, panner = null;
      if (pan && ctx.createStereoPanner) { panner = ctx.createStereoPanner(); g.connect(panner); tail = panner; }
      src.connect(filter).connect(g);
      tail.connect(this.amb);
      src.start(0, Math.random() * 2);
      return { filter, gain: g, panner };
    };
    this.bed = layer('brown', 'lowpass', 300, 0.3, 0.5);
    this.wash = layer('pink', 'bandpass', 900, 0.5, 0.1, true);
    this.cove = layer('pink', 'bandpass', 460, 1.1, 0, true);    // soft shoreline lap inside the cove
    this.subRoar = layer('brown', 'lowpass', 95, 0.45, 0, true); // deep sub-bass tonnage of a towering wave
    this.roar = layer('brown', 'lowpass', 420, 0.5, 0, true);
    this.roarHi = layer('pink', 'bandpass', 1400, 0.4, 0, true);
    this.hiss = layer('white', 'highpass', 3600, 0.4, 0, true);
    this.hollowA = layer('brown', 'bandpass', 168, 7, 0, true);  // the hollow of the wave
    this.hollowB = layer('brown', 'bandpass', 283, 9, 0, true);
    this.hollowC = layer('pink', 'bandpass', 590, 11, 0, true);
    this.windA = layer('white', 'bandpass', 520, 2.2, 0.03, true);
    this.windB = layer('pink', 'bandpass', 1500, 5.5, 0.0, true);
    this.whistle = layer('white', 'bandpass', 940, 24, 0, true); // the squall in the rigging
    this.hull = layer('pink', 'bandpass', 700, 0.9, 0);
    this.carve = layer('white', 'bandpass', 2800, 0.85, 0, true); // directional spray hiss leaning into turns & surfing
    this.rain = layer('white', 'highpass', 4200, 0.3, 0);
    this.rainBody = layer('pink', 'bandpass', 1450, 0.45, 0);     // mid-body rain pattering on the water
    this.rush = layer('pink', 'bandpass', 1900, 0.6, 0, true);    // water tearing past a surfing hull

    // music: its own bus, and a hall made from a burst of decaying noise
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.music ? 0.9 : 0;
    this.musicBus.connect(master);
    const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 3.1), ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / d.length;
        lp += ((Math.random() * 2 - 1) - lp) * (0.5 - 0.38 * t);
        d[i] = lp * Math.pow(1 - t, 2.5) * (i < 600 ? i / 600 : 1);
      }
    }
    this.hall = ctx.createConvolver();
    this.hall.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.hall.connect(wet).connect(this.musicBus);
  }

  setMusic(on) {
    this.music = on;
    if (this.musicBus) this.musicBus.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.3);
  }

  toggle() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.9, this.ctx.currentTime, 0.15);
  }

  /** Route a voice to the music bus, dry and through the hall. */
  out(node, pan = 0, send = 0.6) {
    const ctx = this.ctx;
    let tail = node;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; node.connect(p); tail = p; }
    tail.connect(this.musicBus);
    const s = ctx.createGain();
    s.gain.value = send;
    tail.connect(s).connect(this.hall);
  }

  /** Where an effect goes: the effects bus, panned. */
  fxOut(node, pan = 0) {
    const ctx = this.ctx;
    if (!pan || !ctx.createStereoPanner) { node.connect(this.sfx); return; }
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    node.connect(p).connect(this.sfx);
  }

  /** A stretch of one of the noise loops through a filter, with a drawn envelope. */
  noise(kind, type, points, when = 0, pan = 0, q = 0.7, sweep = null) {
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.buffers[kind]; src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    const [from, to = from] = sweep || [1000];
    const end = points[points.length - 1][0];
    f.frequency.setValueAtTime(from, t0);
    if (to !== from) f.frequency.exponentialRampToValueAtTime(to, t0 + end);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    for (const [at, v] of points) g.gain.linearRampToValueAtTime(v, t0 + at);
    src.connect(f).connect(g);
    this.fxOut(g, pan);
    src.start(t0, Math.random() * 3);
    src.stop(t0 + end + 0.05);
  }

  /** A short filtered noise burst: a slap of water or an oar stroke. */
  burst(freq, q, level, attack, decay, pan = 0, bufKind = 'white', when = 0) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.buffers[bufKind];
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = q;
    const g = ctx.createGain();
    const t0 = ctx.currentTime + when;
    f.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(level, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0005, t0 + attack + decay);
    f.frequency.exponentialRampToValueAtTime(freq * 0.52, t0 + attack + decay);
    src.connect(f).connect(g);
    this.fxOut(g, pan);
    src.start(t0, Math.random() * 3);
    src.stop(t0 + attack + decay + 0.05);
  }

  /** A falling sine: the thud under a heavy thing. */
  thud(from, to, level, dur, when = 0, pan = 0) {
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(from, t0);
    o.frequency.exponentialRampToValueAtTime(to, t0 + dur * 0.7);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(level, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g);
    this.fxOut(g, pan);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  /** A crest coming down: the thud, the long tearing body, the slap, and the fizz dying after. */
  crash(power, pan = 0, when = 0) {
    if (!this.ctx) return;
    const p = clamp(power, 0.05, 1.2);
    this.thud(66, 27, 0.55 * p, 1.4, when, pan * 0.5);
    this.noise('brown', 'lowpass', [[0.07, 0.95 * p], [0.45, 0.62 * p], [1.2, 0.34 * p], [3.1, 0]], when, pan, 0.5, [1500, 150]);
    this.noise('pink', 'bandpass', [[0.025, 0.5 * p], [0.22, 0.24 * p], [1.0, 0]], when, pan - 0.25, 0.7, [1100, 360]);
    this.noise('pink', 'bandpass', [[0.09, 0.34 * p], [0.5, 0.2 * p], [1.7, 0]], when + 0.08, pan + 0.3, 0.6, [760, 300]);
    this.noise('white', 'highpass', [[0.3, 0.13 * p], [1.3, 0.075 * p], [3.8, 0]], when + 0.05, pan, 0.4, [2600, 6200]);
    for (let i = 0; i < 12; i++) {
      const at = when + 0.25 + Math.random() * 1.9;
      this.burst(1400 + Math.random() * 3200, 5, 0.05 * p * Math.random(), 0.003, 0.07, clamp(pan + (Math.random() - 0.5) * 0.9, -1, 1), 'white', at);
    }
  }

  /** The sea drawing back and gathering before something comes: it rises, then is cut short. */
  gather(power, dur, when = 0, pan = 0) {
    this.noise('pink', 'bandpass', [[dur * 0.5, 0.16 * power], [dur * 0.94, 0.75 * power], [dur + 0.12, 0]], when, pan, 0.9, [180, 1250]);
    this.noise('white', 'highpass', [[dur * 0.6, 0.015 * power], [dur * 0.96, 0.12 * power], [dur + 0.08, 0]], when, pan, 0.4, [6500, 2500]);
  }

  /** One koto note (with warm paulownia soundboard resonance and optional oshi-de pitch bend). */
  koto(n, when = 0, vel = 0.5, pan = 0, bend = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, freq = degree(n);
    let buf = this.strings.get(n);
    if (!buf) { buf = pluckBuffer(ctx, freq); this.strings.set(n, buf); }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const t0 = ctx.currentTime + when;
    if (bend) {
      src.playbackRate.setValueAtTime(1, t0);
      src.playbackRate.setValueAtTime(1, t0 + 0.09);
      src.playbackRate.linearRampToValueAtTime(1 + bend, t0 + 0.24);
      src.playbackRate.linearRampToValueAtTime(1, t0 + 0.62);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel, t0);
    const body = ctx.createBiquadFilter();
    body.type = 'peaking'; body.frequency.value = 310; body.Q.value = 1.4; body.gain.value = 3.5;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1800 + 5200 * vel;
    src.connect(body).connect(lp).connect(g);
    this.out(g, pan, 0.55);
    src.start(t0);
  }

  /** A shamisen stroke: the same string struck hard with the plectrum, short and bright. */
  shamisen(n, when = 0, vel = 0.3, pan = 0.2) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    let buf = this.strings.get(n);
    if (!buf) { buf = pluckBuffer(ctx, degree(n)); this.strings.set(n, buf); }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(1.012, t0);
    src.playbackRate.exponentialRampToValueAtTime(1, t0 + 0.05);
    const buzz = ctx.createBiquadFilter();
    buzz.type = 'peaking'; buzz.frequency.value = 1900; buzz.Q.value = 1.1; buzz.gain.value = 9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel, t0);
    g.gain.exponentialRampToValueAtTime(0.002, t0 + 0.42);
    src.connect(buzz).connect(g);
    this.out(g, pan, 0.22);
    src.start(t0); src.stop(t0 + 0.45);
    const nz = ctx.createBufferSource(); nz.buffer = this.buffers.white;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 2300; nf.Q.value = 1.2;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(vel * 0.55, t0); ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.022);
    nz.connect(nf).connect(ng);
    this.out(ng, pan, 0.2);
    nz.start(t0, Math.random()); nz.stop(t0 + 0.04);
  }

  /** A shakuhachi note: muraiki breath chiff into a bent sine/triangle core with late vibrato. */
  shaku(n, when, dur, vel = 0.12, grace = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, f = degree(n), t0 = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = 'sine';
    if (grace) {
      // struck from the note above and let fall onto this one
      o.frequency.setValueAtTime(degree(n + grace), t0);
      o.frequency.setValueAtTime(degree(n + grace), t0 + 0.11);
      o.frequency.exponentialRampToValueAtTime(f, t0 + 0.2);
    } else {
      o.frequency.setValueAtTime(f * 0.935, t0);
      o.frequency.exponentialRampToValueAtTime(f, t0 + 0.30);
    }
    o.frequency.setValueAtTime(f, t0 + dur * 0.8);
    o.frequency.exponentialRampToValueAtTime(f * 0.955, t0 + dur);
    const o2 = ctx.createOscillator();
    o2.type = 'triangle'; o2.frequency.value = f * 2.003;
    const g2 = ctx.createGain(); g2.gain.value = 0.16;
    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(3.9, t0);
    lfo.frequency.linearRampToValueAtTime(5.4, t0 + dur);
    const lg = ctx.createGain();
    lg.gain.setValueAtTime(0, t0); lg.gain.linearRampToValueAtTime(0, t0 + dur * 0.38); lg.gain.linearRampToValueAtTime(f * 0.016, t0 + dur * 0.78);
    lfo.connect(lg).connect(o.frequency);
    const breath = ctx.createBufferSource();
    breath.buffer = this.buffers.pink; breath.loop = true;
    const bf = ctx.createBiquadFilter(); bf.type = 'bandpass'; bf.frequency.value = f * 2.6; bf.Q.value = 1.4;
    const bg = ctx.createGain();
    // gentle muraiki breath chiff right at note attack before settling into pure bamboo tone
    bg.gain.setValueAtTime(2.8, t0);
    bg.gain.exponentialRampToValueAtTime(1.35, t0 + 0.28);
    bg.gain.linearRampToValueAtTime(2.1, t0 + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t0);
    env.gain.linearRampToValueAtTime(vel, t0 + 0.2);
    env.gain.linearRampToValueAtTime(vel * 0.7, t0 + dur * 0.42);
    env.gain.linearRampToValueAtTime(vel * 0.92, t0 + dur * 0.72); // the breath swells again
    env.gain.linearRampToValueAtTime(0, t0 + dur);
    o.connect(env); o2.connect(g2).connect(env); breath.connect(bf).connect(bg).connect(env);
    this.out(env, -0.25, 0.95);
    for (const x of [o, o2, lfo, breath]) { x.start(t0); x.stop(t0 + dur + 0.1); }
  }

  /** A held low breath of two pipes a fifth apart, under a moment. */
  drone(when, dur, vel = 0.06) {
    this.shaku(0, when, dur, vel);
    this.shaku(3, when + 0.4, dur - 0.4, vel * 0.7);
  }

  /** A taiko stroke: a falling sine, the second mode of the skin, and a thump of noise. */
  taiko(when = 0, vel = 0.5, pitch = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(128 * pitch, t0);
    o.frequency.exponentialRampToValueAtTime(46 * pitch, t0 + 0.32);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vel, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.75);
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(196 * pitch, t0);
    o2.frequency.exponentialRampToValueAtTime(104 * pitch, t0 + 0.18);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(vel * 0.34, t0);
    g2.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
    const nz = ctx.createBufferSource(); nz.buffer = this.buffers.brown;
    const nf = ctx.createBiquadFilter(); nf.type = 'lowpass'; nf.frequency.value = 620;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(vel * 0.9, t0);
    ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
    o.connect(g); o2.connect(g2).connect(g); nz.connect(nf).connect(ng).connect(g);
    this.out(g, 0, 0.35);
    o.start(t0); o.stop(t0 + 0.8); o2.start(t0); o2.stop(t0 + 0.25); nz.start(t0, Math.random() * 3); nz.stop(t0 + 0.2);
  }

  /** A roll that gathers: strokes coming closer and harder. */
  rollTo(when, dur, vel = 0.4) {
    let at = 0, gap = 0.26;
    while (at < dur) {
      const k = at / dur;
      this.taiko(when + at, vel * (0.18 + 0.7 * k * k), 1.18 - 0.1 * k);
      at += gap;
      gap = Math.max(0.07, gap * 0.86);
    }
  }

  /** Taiko wooden rim hit (ka): crisp bachi-on-rim accent alternating with deep skin strokes on a ride. */
  taikoRim(when = 0, vel = 0.22, pan = 0.15) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(840 + Math.random() * 80, t0);
    o.frequency.exponentialRampToValueAtTime(520, t0 + 0.045);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.07);
    const nz = ctx.createBufferSource(); nz.buffer = this.buffers.white;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 2100; nf.Q.value = 2.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(vel * 1.1, t0); ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.028);
    o.connect(g); nz.connect(nf).connect(ng).connect(g);
    this.out(g, pan, 0.32);
    o.start(t0); o.stop(t0 + 0.09); nz.start(t0, Math.random()); nz.stop(t0 + 0.05);
  }

  /** A temple bell: a handful of inharmonic partials, the low ones beating slowly. */
  bell(vel = 0.3, when = 0, far = false) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when, f = 98;
    const g = ctx.createGain();
    g.gain.value = vel;
    for (const [m, a, d] of [[1, 1, 9], [1.004, 0.7, 8], [2.02, 0.55, 6.5], [2.74, 0.4, 5], [3.76, 0.22, 3.6], [5.1, 0.16, 2.4], [6.8, 0.09, 1.6]]) {
      if (far && m > 4) continue;
      const o = ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = f * m;
      const e = ctx.createGain();
      e.gain.setValueAtTime(0, t0);
      e.gain.linearRampToValueAtTime(a, t0 + (far ? 0.09 : 0.012));
      e.gain.exponentialRampToValueAtTime(0.0005, t0 + d);
      o.connect(e).connect(g);
      o.start(t0); o.stop(t0 + d + 0.1);
    }
    // the swing of the beam against the bronze
    if (!far) {
      const nz = ctx.createBufferSource(); nz.buffer = this.buffers.brown;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(1.6, t0); ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.12);
      nz.connect(ng).connect(g); nz.start(t0, Math.random()); nz.stop(t0 + 0.14);
    }
    this.out(g, far ? 0.4 : 0, far ? 1.4 : 0.8);
  }

  /** A glass wind chime under someone's eaves. */
  furin(vel, pan) {
    const ctx = this.ctx, t0 = ctx.currentTime;
    const g = ctx.createGain();
    const strikes = 1 + Math.floor(Math.random() * 3);
    const base = 2050 + Math.random() * 260;
    for (let k = 0; k < strikes; k++) {
      const t = t0 + k * (0.11 + Math.random() * 0.2);
      for (const [m, a, d] of [[1, 1, 1.9], [1.51, 0.5, 1.2], [2.74, 0.25, 0.6]]) {
        const o = ctx.createOscillator();
        o.type = 'sine'; o.frequency.value = base * m * (1 + (Math.random() - 0.5) * 0.006);
        const e = ctx.createGain();
        e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(vel * a * (1 - 0.25 * k), t + 0.004);
        e.gain.exponentialRampToValueAtTime(0.0002, t + d);
        o.connect(e).connect(g);
        o.start(t); o.stop(t + d + 0.05);
      }
    }
    this.out(g, pan, 0.7);
  }

  /** Hyoshigi: the two wooden clappers of the theatre, struck when a print is pulled. */
  clack(when = 0, vel = 0.3) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = 'triangle'; o.frequency.setValueAtTime(1450, t0); o.frequency.exponentialRampToValueAtTime(1180, t0 + 0.05);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.09);
    const nz = ctx.createBufferSource(); nz.buffer = this.buffers.white;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 2600; nf.Q.value = 2;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(vel * 1.4, t0); ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.035);
    o.connect(g); nz.connect(nf).connect(ng).connect(g);
    this.out(g, 0.1, 0.5);
    o.start(t0); o.stop(t0 + 0.12); nz.start(t0, Math.random()); nz.stop(t0 + 0.06);
  }

  /** A plover's call: two quick rising whistles, somewhere to one side. */
  peep(vel, pan) {
    const ctx = this.ctx, t0 = ctx.currentTime;
    const g = ctx.createGain();
    for (let k = 0; k < 2 + (Math.random() < 0.4 ? 1 : 0); k++) {
      const t = t0 + k * 0.16;
      const o = ctx.createOscillator();
      const f = 2700 + Math.random() * 500;
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 1.28, t + 0.06); o.frequency.linearRampToValueAtTime(f * 1.05, t + 0.11);
      const e = ctx.createGain();
      e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(vel, t + 0.015); e.gain.linearRampToValueAtTime(0, t + 0.12);
      o.connect(e).connect(g);
      o.start(t); o.stop(t + 0.14);
    }
    this.fxOut(g, pan);
  }

  /** Thunder: crisp sky crack followed by a stereo-panned double-peaked low rumble rolling away. */
  thunder(power) {
    const pan = (Math.random() - 0.5) * 1.1;
    this.noise('white', 'bandpass', [[0.006, 0.55 * power], [0.09, 0.16 * power], [0.12, 0.32 * power], [0.3, 0]], 0, pan, 0.8, [2100, 340]);
    this.noise('brown', 'lowpass', [[0.04, 1.2 * power], [0.55, 0.45 * power], [1.15, 0.82 * power], [2.3, 0.3 * power], [2.9, 0.46 * power], [5.4, 0]], 0.02, pan * 0.6, 0.5, [900, 80]);
    this.thud(52, 30, 0.3 * power, 1.8, 0.05);
  }

  /** Eight oars: the blades biting, water churned either side, oarlocks knocking, and drips. */
  oarStroke(sprint) {
    const ctx = this.ctx, now = ctx.currentTime;
    const power = sprint ? 1.28 : 0.95;
    // 1. the blades bite (low-mid resonant plunge)
    this.thud(240 + Math.random() * 35, 115, 0.058 * power, 0.12);
    // 2. port and starboard churn
    const baseF = 880 + Math.random() * 240;
    this.burst(baseF, 0.85, 0.075 * power, 0.06, 0.42, -0.55, 'pink');
    this.burst(baseF * 1.07, 0.85, 0.075 * power, 0.085, 0.44, 0.55, 'pink');
    this.burst(2900 + Math.random() * 600, 1.4, 0.022 * power, 0.03, 0.2, (Math.random() - 0.5) * 0.8);
    // 3. the looms knock in their rests, not quite together
    for (let i = 0; i < 3; i++) {
      const at = now + 0.02 + Math.random() * 0.07;
      const tok = ctx.createOscillator();
      tok.type = 'triangle';
      tok.frequency.setValueAtTime(430 + Math.random() * 130, at);
      tok.frequency.exponentialRampToValueAtTime(300, at + 0.035);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.016 * power, at);
      tg.gain.exponentialRampToValueAtTime(0.0005, at + 0.05);
      tok.connect(tg);
      this.fxOut(tg, i === 0 ? -0.4 : i === 1 ? 0.4 : 0);
      tok.start(at); tok.stop(at + 0.07);
    }
    // 4. water running off the lifted blades
    const dripT = sprint ? 0.36 : 0.48;
    this.noise('white', 'highpass', [[0.04, 0.018 * power], [0.25, 0]], dripT, (Math.random() - 0.5) * 0.7, 0.5, [3400]);
    // on a hard stroke the crew call it
    if (sprint && Math.random() < 0.34) this.call(0.05);
  }

  /** The crew's shout on the pull: a rough voiced vowel through two formants. */
  call(vel, when = 0) {
    const ctx = this.ctx, t0 = ctx.currentTime + when;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vel, t0 + 0.04);
    g.gain.linearRampToValueAtTime(vel * 0.7, t0 + 0.16);
    g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.3);
    const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.setValueAtTime(620, t0); f1.frequency.linearRampToValueAtTime(470, t0 + 0.28); f1.Q.value = 5;
    const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1080; f2.Q.value = 7;
    for (const det of [1, 1.19, 0.84]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      const base = (118 + Math.random() * 16) * det;
      o.frequency.setValueAtTime(base * 1.14, t0);
      o.frequency.linearRampToValueAtTime(base * 0.9, t0 + 0.3);
      o.connect(f1); o.connect(f2);
      o.start(t0 + Math.random() * 0.03); o.stop(t0 + 0.34);
    }
    f1.connect(g); f2.connect(g);
    this.fxOut(g, (Math.random() - 0.5) * 0.5);
  }

  /** Heavy hull crest/chop slam: hollow cedar cavity thud + wide stereo water crash + timber strain. */
  hullSlam(power) {
    const p = clamp(power, 0.2, 1);
    this.thud(98, 42, 0.27 * p, 0.34);
    this.burst(480 + Math.random() * 180, 0.65, 0.17 * p, 0.012, 0.44, -0.35, 'pink');
    this.burst(620 + Math.random() * 220, 0.65, 0.15 * p, 0.02, 0.48, 0.35, 'pink');
    this.noise('white', 'highpass', [[0.05, 0.05 * p], [0.6, 0]], 0.04, 0, 0.5, [3000]);
    if (p > 0.45) { this.groan(0.016 * p); this.creakWood(0.07 * p); }
  }

  /** Timber under strain: two detuned low squares, squeezed through a narrow band. */
  groan(level) {
    const ctx = this.ctx, now = ctx.currentTime;
    const f0 = 70 + Math.random() * 60;
    const g = ctx.createGain();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = f0 * 6; bp.Q.value = 9;
    for (const det of [1, 1.013]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.setValueAtTime(f0 * det, now);
      o.frequency.linearRampToValueAtTime(f0 * det * (0.86 + Math.random() * 0.22), now + 0.5);
      o.connect(bp);
      o.start(now); o.stop(now + 0.6);
    }
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(level, now + 0.08);
    g.gain.linearRampToValueAtTime(level * 0.6, now + 0.3);
    g.gain.linearRampToValueAtTime(0, now + 0.55);
    bp.connect(g);
    this.fxOut(g);
  }

  /** The creak of a plank on its frame: a run of tiny slips, quickening or slowing. */
  creakWood(level) {
    const n = 6 + Math.floor(Math.random() * 9);
    const f = 360 + Math.random() * 520, pan = (Math.random() - 0.5) * 0.8;
    const accel = 0.84 + Math.random() * 0.34;
    let at = 0, gap = 0.028 + Math.random() * 0.03;
    for (let i = 0; i < n; i++) {
      const k = Math.sin((Math.PI * (i + 0.5)) / n);
      this.burst(f * (1 + 0.12 * (i / n)), 17, level * k, 0.002, 0.045, pan, 'white', at);
      at += gap * (0.8 + 0.4 * Math.random());
      gap *= accel;
    }
  }

  /** Things that happen in the world. */
  event(type, data = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (type === 'catch') {
      // each fish climbs the scale as it comes over the gunwale and slaps down in the hold
      this.koto(8 + (this.catchNote++ % 8), 0.5, 0.42, 0.2);
      this.burst(1500, 1.2, 0.09, 0.01, 0.22, 0.4);
      this.thud(150, 70, 0.13, 0.12, 0.7);
      this.burst(520, 1.6, 0.1, 0.004, 0.09, 0, 'pink', 0.7);
    } else if (type === 'shoal') {
      this.catchNote = 0;
      [10, 12, 15, 20].forEach((n, i) => this.koto(n, i * 0.09, 0.4, -0.2 + i * 0.12));
    } else if (type === 'run') {
      // the shoal is off: a flurry of strings running after it
      [15, 13, 12, 10, 12, 13, 15, 17].forEach((n, i) => this.shamisen(n, i * 0.075, 0.2, -0.4 + i * 0.1));
      this.gather(0.25, 0.7);
    } else if (type === 'torii') {
      this.bell(0.34);
    } else if (type === 'print') {
      // the baren's hiss across the paper, the sheet lifting, then the clappers
      this.noise('pink', 'bandpass', [[0.05, 0.12], [0.16, 0.05], [0.2, 0.12], [0.34, 0]], 0, -0.1, 1.2, [2200, 900]);
      this.clack(0.34, 0.3); this.clack(0.52, 0.22);
      if (data.fresh) [5, 8, 10, 13].forEach((n, i) => this.koto(n + 5, 0.7 + i * 0.11, 0.38, -0.3 + i * 0.2));
    } else if (type === 'enter') {
      // into the print: a drum for the step, the sea drawing back behind the paper, and the great
      // wave breaking through it as the paper gives way; then the theme, as the helm is reached
      this.taiko(0, 0.7, 0.9);
      this.gather(0.55, 2.2, 0.45);
      this.rollTo(1.1, 1.5, 0.45);
      this.crash(1.05, -0.2, 2.66);
      this.taiko(2.66, 0.85, 0.72);
      [0, 2, 3, 5, 7, 8, 10, 12, 13, 15, 17].forEach((n, i) => this.koto(n, 2.72 + i * 0.062, 0.45 - i * 0.012, -0.6 + i * 0.12));
      this.shaku(12, 4.2, 3.6, 0.1, 1);
      this.theme(5.6, 0.56, 0.3);
      this.crash(0.34, 0.45, 6.4);
      this.drift = 14;
    } else if (type === 'settle') {
      // and back: the wave stands, comes down, and dries into pigment
      this.bell(0.26);
      this.gather(0.4, 1.35, 0.1);
      this.crash(0.7, 0.25, 1.4);
      this.noise('pink', 'bandpass', [[0.9, 0.2], [3.4, 0]], 2.3, -0.2, 0.8, [900, 190]);
      this.theme(3.4, 0.72, 0.32);
      this.drone(3.2, 8, 0.045);
      this.shaku(10, 9.8, 5, 0.09, 1);
      this.bell(0.2, 11, true);
      this.drift = 22;
    } else if (type === 'hour') {
      [10, 7, 5].forEach((n, i) => this.koto(n, i * 0.34, 0.34));
      if (data.key === 'dusk') { this.bell(0.16, 0.8, true); this.bell(0.12, 5.2, true); }
    } else if (type === 'ride') {
      this.taiko(0, 0.55); this.taiko(0.22, 0.34, 1.25); this.call(0.09, 0.05);
    } else if (type === 'count') {
      this.taikoRim(0, 0.34, 0); this.taiko(0, 0.22, 1.35);
    } else if (type === 'go') {
      this.taiko(0, 0.75, 0.85); this.clack(0, 0.34); this.call(0.14, 0.04); this.call(0.1, 0.12);
      this.beat = 0; this.beatClock = 0.45;
    } else if (type === 'win') {
      this.taiko(0, 0.6); this.taiko(0.18, 0.45, 1.2); this.taiko(0.36, 0.6, 0.85);
      [5, 8, 10, 13, 15, 20].forEach((n, i) => this.koto(n, 0.5 + i * 0.1, 0.42, -0.4 + i * 0.16));
    } else if (type === 'lose') {
      [8, 7, 5, 1, 0].forEach((n, i) => this.shamisen(n, i * 0.24, 0.24, 0));
      this.taiko(1.3, 0.3, 0.8);
    } else if (type === 'talk') {
      // each voice is a string of the koto, plucked softly as its line begins
      this.koto(5 + (data.note || 0), 0, 0.2, 0);
    } else if (type === 'coin') {
      this.clack(0, 0.26);
      [12, 15].forEach((n, i) => this.koto(n, 0.12 + i * 0.1, 0.3, 0.2));
    } else if (type === 'done') {
      [5, 8, 10, 12, 15].forEach((n, i) => this.koto(n, i * 0.13, 0.4, -0.3 + i * 0.15));
      this.shaku(10, 0.5, 3, 0.07, 1);
      this.drift = 6;
    } else if (type === 'held') {
      // a moment held still: the roll breaks off on the bell, the sea goes far, and the theme
      // climbs through it as the carver's stroke passes
      this.crash(0.55, -0.3);
      this.bell(0.34);
      this.drone(0.3, 7.4, 0.055);
      [0, 2, 5, 7, 10].forEach((n, i) => this.koto(n, 0.35 + i * 0.16, 0.44 - i * 0.03, -0.5 + i * 0.2));
      this.theme(1.5, 0.46, 0.34);
      this.shaku(12, 2.0, 4.4, 0.1, 1);
      this.rollTo(3.7, 1.9, 0.5);
      this.taiko(5.75, 0.8, 0.7);
      this.crash(0.8, 0.2, 5.8);
      this.drift = 12;
    }
  }

  /** The theme of the wave, on the koto, `beat` seconds to the beat. */
  theme(when, beat, vel, answer = false) {
    const notes = answer ? THEME_B : THEME;
    notes.forEach(([n, b], i) => {
      const last = i === notes.length - 1;
      this.koto(n, when + b * beat, vel * (last ? 1.1 : 0.85 + 0.3 * Math.random()), -0.3 + 0.6 * (i / notes.length), i === 3 ? 0.055 : 0);
      if (b % 4 === 0 || last) this.koto(n - 5, when + b * beat + 0.02, vel * 0.7, 0);
    });
  }

  /** The score: phrases for the quiet water, and figures for the waiting, the ride and the race. */
  score(dt, mood) {
    this.drift = Math.max(0, this.drift - dt);

    // the race: a driving drum and the shamisen over it, quickening as the gate comes on
    if (mood.race != null) {
      this.beatClock -= dt;
      if (this.beatClock <= 0) {
        const step = 0.235 - 0.04 * mood.race;
        const i = this.beat++ % 16;
        this.beatClock += step;
        if (this.beatClock < 0) this.beatClock = step;
        const w = 0.03;
        if (i % 8 === 0 || i % 8 === 3 || i % 8 === 6) this.taiko(w, i % 8 === 0 ? 0.56 : 0.34, i % 8 === 0 ? 0.92 : 1.2);
        else if (i % 2 === 0) this.taikoRim(w, 0.18, i % 4 === 2 ? -0.3 : 0.3);
        const n = RACE_TUNE[i];
        if (n != null) this.shamisen(n + (Math.floor(this.beat / 32) % 2 ? 5 : 0), w, 0.3, 0.25);
        if (i === 12 && mood.race > 0.55) this.call(0.08, w);
      }
      return;
    }

    // riding: escalating figure (skin 'don' + wooden rim 'ka') as the ride builds, and the theme
    // taking wing over it once the ride has held
    if (mood.surf > 0.5) {
      this.drum -= dt;
      if (this.drum <= 0) {
        const heat = clamp((mood.ride || 0) / 8, 0, 1);
        const beat = 0.27 - 0.055 * heat;
        this.drum = beat * 8;
        const fig = [1, 0, 0.5, 0.5, 1, 0.5, 0, 0.65];
        fig.forEach((v, i) => {
          if (v) this.taiko(i * beat, (0.28 + 0.12 * heat) * v, v === 1 ? 0.96 : 1.28);
          else if (heat > 0.25) this.taikoRim(i * beat, 0.16 + 0.08 * heat, i === 1 ? -0.25 : 0.25);
        });
        if (heat > 0.2 && this.drift <= 0) {
          const answer = Math.random() < 0.5;
          this.theme(0, beat * 1.55, 0.24 + 0.1 * heat, answer);
          this.drift = beat * 16;
          if (heat > 0.6) this.shaku(answer ? 15 : 12, beat * 4, beat * 10, 0.08, 1);
        }
      }
      return;
    }
    this.drum = 0;

    // waiting for a great wave: a heart that quickens as it comes on, under a long low breath
    if (mood.seek != null) {
      this.heart -= dt;
      const k = 1 - clamp((mood.seek - 30) / 260, 0, 1);
      if (this.heart <= 0) {
        this.heart = mix(1.9, 0.52, k);
        this.taiko(0, 0.1 + 0.26 * k, 0.72);
        this.taiko(0.17, 0.06 + 0.17 * k, 0.76);
        if (k > 0.7) this.taikoRim(this.heart * 0.6, 0.07 * k, 0.3);
      }
      this.flute -= dt;
      if (this.flute <= 0) {
        this.flute = 7 + Math.random() * 4;
        this.shaku(k > 0.6 ? 11 : 5, 0, 5, 0.045 + 0.035 * k, k > 0.6 ? -1 : 0);
        if (k < 0.4) this.koto([0, 1, 3][Math.floor(Math.random() * 3)], 2.2, 0.3, -0.2, 0.055);
      }
      return;
    }

    if (this.drift > 0) return;

    // a squall: rolls of drum under the rain, and the pipe crying high
    if (mood.storm > 0.5) {
      this.roll -= dt;
      if (this.roll <= 0) {
        this.roll = 6 + Math.random() * 6;
        this.rollTo(0, 1.1 + Math.random(), 0.3);
        if (Math.random() < 0.65) this.shaku([13, 15, 16][Math.floor(Math.random() * 3)], 1.0, 2.6 + Math.random() * 1.4, 0.07, 1);
        if (Math.random() < 0.5) [5, 6, 5, 3].forEach((n, i) => this.shamisen(n, 2.4 + i * 0.2, 0.2, -0.2));
      }
      return;
    }

    // koto: sparse phrases; now and then the theme itself, when the day is quiet
    this.phrase -= dt;
    if (this.phrase <= 0) {
      this.phrase = (mood.title ? 9 : mood.night ? 11 : mood.village ? 6 : 8) + Math.random() * 7;
      if (Math.random() < (mood.title ? 0.5 : mood.village ? 0.22 : 0.16)) {
        this.theme(0, mood.night ? 0.82 : 0.66, mood.title ? 0.22 : 0.28, !mood.title && Math.random() < 0.4);
        this.phrase += 5;
      } else {
        let n = 5 + Math.floor(Math.random() * 8) - (mood.night ? 3 : 0) + (mood.village ? 2 : 0);
        let when = 0;
        const notes = 2 + Math.floor(Math.random() * 5);
        const pan = Math.random() * 0.8 - 0.4;
        for (let i = 0; i < notes; i++) {
          const vel = 0.25 + Math.random() * 0.17;
          const bend = i === notes - 1 && Math.random() < 0.35 ? 0.055 : 0; // expressive oshi-de bend
          this.koto(n, when, vel, pan, bend);
          if (Math.random() < 0.2) this.koto(n - 5, when + 0.025, vel * 0.78, pan); // octave below, struck together
          when += [0.28, 0.42, 0.42, 0.62, 0.9][Math.floor(Math.random() * 5)] * (mood.night ? 1.4 : 1);
          n = clamp(n + [-2, -1, -1, 1, 1, 2, 3][Math.floor(Math.random() * 7)], 0, 15);
        }
        // come to rest on the tonic or the fifth
        this.koto([0, 5, 10, 3, 8][Math.floor(Math.random() * 5)], when + 0.2, 0.34, pan);
      }
    }
    // shakuhachi: a long call now and then, mostly at dawn, dusk and night
    this.flute -= dt * (mood.quiet ? 1.6 : 0.7);
    if (this.flute <= 0) {
      this.flute = 17 + Math.random() * 16;
      const a = [10, 12, 13, 15, 8][Math.floor(Math.random() * 5)];
      const d1 = 2.6 + Math.random() * 2;
      this.shaku(a, 0, d1, 0.072, Math.random() < 0.5 ? 1 : 0);
      if (Math.random() < 0.6) this.shaku(a + (Math.random() < 0.5 ? -1 : -2), d1 * 0.92, 3 + Math.random() * 2, 0.062);
    }
  }

  /**
   * Once a frame. `tale` says what the story is doing: { talking, held, seek (metres until the
   * awaited wave arrives, or null), race (0..1 of the course, or null), intro (seconds into the
   * way in, or null) }.
   */
  update(dt, { boat, sea, cam, mode, input, weather, flock, lee = 1, aboard, tale = {} }) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.t += dt;
    this.slamCd = Math.max(0, this.slamCd - dt);
    const now = ctx.currentTime;
    const set = (param, v, tc = 0.25) => { if (Number.isFinite(v)) param.setTargetAtTime(v, now, tc); };

    // nearest great wave: how close, how tall, and on which side of the listener
    let near = 0, pan = 0, curl = 0, wave = null;
    for (const H of sea.list) {
      const dx = cam.pos[0] - H.worldX;
      const dz = Math.max(Math.abs(cam.pos[2] - H.zc) - H.lc * 0.8, 0);
      const d = Math.hypot(dx, dz, cam.pos[1] * 0.5);
      const g = (H.ampNow / 24) / (1 + (d / 60) * (d / 60));
      if (g > near) {
        near = g;
        wave = H;
        curl = H.curlNow / 3;
        const side = (H.worldX - cam.pos[0]) * cam.right[0] + (H.zc - cam.pos[2]) * cam.right[2];
        pan = clamp(side / 80, -0.8, 0.8);
      }
    }
    const swell = 0.5 + 0.5 * Math.sin(this.t * 0.74) * Math.sin(this.t * 0.21 + 1);
    const openSea = clamp((lee - 0.16) / 0.84, 0, 1);
    const coveAmt = 1 - openSea;
    const speed = Math.abs(boat.speed);
    const aloft = clamp((cam.pos[1] - 4) / 30, 0, 1);
    const onWall = mode === 'title';

    // the mix: behind the paper the sea is muffled; under speech it stands back; while a moment
    // is held it goes dull and far
    let tone = 18000, level = 1, tune = 0.9;
    if (onWall) { tone = 900; level = 0.55; }
    else if (tale.intro != null) { const k = smoothstep(2.3, 3.0, tale.intro); tone = 900 * Math.pow(20, k); level = mix(0.55, 1, k); }
    if (tale.talking) { level *= 0.72; tune = 0.66; }
    if (tale.held) { tone = 1050; level = 0.58; tune = 0.95; }
    set(this.ambTone.frequency, tone, tale.held ? 0.5 : tale.intro != null ? 0.06 : 0.35);
    set(this.amb.gain, level, 0.3);
    if (this.music) set(this.musicBus.gain, tune, 0.4);

    // Acoustic contrast: quiet shoreline lapping in the cove, deep ocean weight past the headlands
    set(this.bed.gain.gain, (0.14 + 0.30 * openSea) + 0.12 * swell * openSea, 0.5);
    set(this.wash.gain.gain, (0.04 + 0.04 * openSea) + 0.09 * swell * openSea + 0.05 * near, 0.4);
    set(this.wash.filter.frequency, 700 + 700 * swell);
    if (this.wash.panner) set(this.wash.panner.pan, 0.35 * Math.sin(this.t * 0.13));
    const lap = 0.5 + 0.5 * Math.sin(this.t * 1.45) * Math.cos(this.t * 0.63 + 1.2);
    set(this.cove.gain.gain, coveAmt * (0.025 + 0.05 * lap * lap), 0.35);
    set(this.cove.filter.frequency, 360 + 280 * lap, 0.35);
    if (this.cove.panner) set(this.cove.panner.pan, 0.45 * Math.sin(this.t * 0.29));

    // Great wave roar + sub-bass physical tonnage hanging overhead
    set(this.subRoar.gain.gain, Math.min(near * near * (0.55 + 0.45 * curl), 0.72), 0.35);
    set(this.subRoar.filter.frequency, 68 + 65 * near, 0.35);
    set(this.roar.gain.gain, Math.min(near * 1.5, 1.1), 0.4);
    set(this.roar.filter.frequency, 260 + 520 * near);
    set(this.roarHi.gain.gain, Math.min(near * near * 0.55, 0.4), 0.4);
    set(this.hiss.gain.gain, Math.min(near * near * curl * 0.24, 0.18), 0.3);
    for (const l of [this.subRoar, this.roar, this.roarHi, this.hiss]) if (l.panner) set(l.panner.pan, pan, 0.3);

    // the hollow: under the curl the roar turns into a tube that sings round the boat
    const hollow = aboard ? clamp(Math.max(boat.face || 0, tale.held ? 0.8 : 0) * smoothstep(0.12, 0.5, near) * (0.35 + 0.65 * curl), 0, 1) : 0;
    const waver = Math.sin(this.t * 1.7) * 0.6 + Math.sin(this.t * 0.9 + 2) * 0.4;
    set(this.hollowA.gain.gain, hollow * 2.3, 0.4);
    set(this.hollowB.gain.gain, hollow * 1.7, 0.4);
    set(this.hollowC.gain.gain, hollow * 0.75, 0.5);
    set(this.hollowA.filter.frequency, 168 + 22 * waver, 0.2);
    set(this.hollowB.filter.frequency, 283 - 34 * waver, 0.2);
    set(this.hollowC.filter.frequency, 590 + 80 * Math.sin(this.t * 0.53), 0.2);
    if (this.hollowA.panner) { set(this.hollowA.panner.pan, -0.5, 0.5); set(this.hollowB.panner.pan, 0.5, 0.5); set(this.hollowC.panner.pan, pan * 0.5, 0.3); }

    if (!onWall && !tale.held) {
      // a crest that curls over near by comes down with a crash
      this.breakCd -= dt;
      if (wave) {
        // (how far through its rearing it is, whatever its own greatest curl)
        const reared = wave.curlNow / Math.max(wave.cell.curl, 0.1);
        const was = this.curlWas.get(wave);
        this.curlWas.set(wave, reared);
        if (was !== undefined && was < 0.9 && reared >= 0.9 && near > 0.13 && this.breakCd <= 0) {
          this.breakCd = 7;
          this.crash(clamp(near * 1.15, 0.15, 0.9), pan);
        }
      }
      // and others fall further off
      this.farCd -= dt;
      if (this.farCd <= 0) {
        this.farCd = 8 + Math.random() * 12;
        if (openSea > 0.5) this.noise('brown', 'lowpass', [[0.5, 0.16], [1.2, 0.09], [3.2, 0]], 0, (Math.random() - 0.5) * 1.6, 0.4, [520, 120]);
      }
      // foam tearing and popping close by
      this.fizz += dt * Math.min(near * near * curl * 34, 16);
      while (this.fizz > 1) {
        this.fizz -= 1;
        this.burst(2600 + Math.random() * 4600, 3.5, 0.008 + 0.026 * Math.random() * Math.min(near, 1), 0.002, 0.045, clamp(pan + (Math.random() - 0.5) * 0.8, -1, 1));
      }
    }

    // wind: slow random gusts, calmer in the cove's lee
    this.gust += (Math.random() - 0.5) * dt * 1.6;
    this.gust = clamp(this.gust * (1 - dt * 0.3), -1, 1);
    const storm = weather ? weather.storm : 0;
    const wind = (0.22 + 0.16 * openSea) + 0.3 * this.gust + 0.5 * aloft + 0.03 * speed + 0.9 * storm;
    set(this.windA.gain.gain, 0.018 + 0.045 * wind, 0.5);
    set(this.windA.filter.frequency, 380 + 420 * wind + 90 * Math.sin(this.t * 0.37), 0.5);
    set(this.windB.gain.gain, Math.max(0, wind - 0.45) * 0.035, 0.6);
    set(this.windB.filter.frequency, 1200 + 900 * wind + 200 * Math.sin(this.t * 0.9), 0.4);
    if (this.windA.panner) set(this.windA.panner.pan, 0.5 * Math.sin(this.t * 0.11 + 2));
    set(this.whistle.gain.gain, storm * storm * Math.max(0, 0.25 + this.gust) * 0.085, 0.4);
    set(this.whistle.filter.frequency, 820 + 340 * this.gust + 120 * Math.sin(this.t * 1.3), 0.25);
    if (this.whistle.panner) set(this.whistle.panner.pan, 0.7 * Math.sin(this.t * 0.23), 0.4);

    // rain (bright high hiss + mid-body pattering on the water) and stereo thunder
    const rainAmt = weather ? weather.rain : 0;
    const gusty = 0.8 + 0.5 * this.gust;
    set(this.rain.gain.gain, rainAmt * 0.085 * gusty, 0.4);
    set(this.rainBody.gain.gain, rainAmt * 0.075 * gusty, 0.6);
    if (rainAmt > 0.2 && Math.random() < dt * 9 * rainAmt) this.burst(1900 + Math.random() * 2400, 6, 0.018 * rainAmt, 0.002, 0.03, (Math.random() - 0.5) * 1.4); // drops on the planks
    if (weather && weather.thunder) { this.thunders.push({ ...weather.thunder }); weather.thunder = null; }
    for (let i = this.thunders.length - 1; i >= 0; i--) {
      const th = this.thunders[i];
      th.delay -= dt;
      if (th.delay <= 0) { this.thunder(th.power); this.thunders.splice(i, 1); }
    }
    // plovers calling
    this.chirp -= dt;
    if (this.chirp <= 0) {
      this.chirp = 1.2 + Math.random() * 3.5;
      if (flock && flock.dist < 170) this.peep(0.05 * (1 - flock.dist / 170), clamp(flock.side / 60, -0.8, 0.8));
    }
    // wind chimes under the village eaves
    this.chime -= dt * (1 + Math.max(0, this.gust) * 2);
    if (this.chime <= 0) {
      this.chime = 5 + Math.random() * 9;
      if (this.music && coveAmt > 0.6 && !onWall && storm < 0.4) this.furin(0.012 * coveAmt, (Math.random() - 0.5) * 1.2);
    }
    if (this.music && weather) {
      const key = weather.key();
      this.score(dt, {
        storm, night: key === 'night', quiet: key !== 'day', title: onWall, village: coveAmt > 0.5,
        surf: aboard && !tale.held ? boat.surf : 0, ride: aboard ? boat.ride : 0,
        seek: tale.held ? null : tale.seek ?? null, race: tale.race ?? null,
      });
    }

    // Hull bow-wave, carving spray leaned into turns, wave-drop punch, synchronized oar strokes & slams
    const carveAmt = aboard ? clamp(Math.abs(boat.turn) * speed * 0.025 + boat.surf * 0.09 + (boat.dropIn || 0) * 0.08, 0, 0.16) : 0;
    set(this.carve.gain.gain, carveAmt, 0.15);
    set(this.carve.filter.frequency, 2200 + speed * 120 + boat.surf * 900, 0.18);
    if (this.carve.panner) set(this.carve.panner.pan, clamp(-boat.turn * 0.75, -0.7, 0.7), 0.18);

    set(this.rush.gain.gain, aboard ? boat.surf * 0.15 + (boat.dropIn || 0) * 0.07 : 0, 0.25);
    set(this.hull.gain.gain, aboard ? Math.min(0.02 + speed * 0.013 + boat.slam * 0.032, 0.22) : 0, 0.15);
    set(this.hull.filter.frequency, 520 + speed * 65);
    if (!aboard) return;
    if (boat.dropIn > 0.75 && !this.dropFired) {
      // the wave takes her: a heave under the keel and white water torn off both bows
      this.dropFired = true;
      this.thud(74, 33, 0.4, 0.9);
      this.noise('pink', 'bandpass', [[0.05, 0.42], [0.4, 0.2], [1.5, 0]], 0, 0, 0.7, [1900, 520]);
      this.taiko(0.02, 0.55, 0.8);
      this.creakWood(0.12);
    } else if (boat.dropIn < 0.2) {
      this.dropFired = false;
    }
    if (boat.strokePulse) {
      this.oarStroke(input.sprint);
    } else if (input.thrust !== 0 && boat.strokePhase === 0) {
      this.stroke -= dt * (input.sprint ? 1.5 : 1);
      if (this.stroke <= 0) { this.stroke = 1.45; this.oarStroke(input.sprint); }
    }
    if (boat.impact > 0.28 && this.slamCd <= 0) {
      this.slamCd = 0.55;
      this.hullSlam(boat.impact);
    }
    this.creak -= dt * (0.4 + boat.slam + 0.8 * boat.surf);
    if (this.creak <= 0) {
      this.creak = 2.2 + Math.random() * 4.4;
      const strain = Math.min(boat.slam, 2);
      this.creakWood(0.035 + 0.04 * strain + 0.03 * boat.surf);
      if (Math.random() < 0.4) this.groan(0.01 + 0.012 * strain);
    }
  }
}
