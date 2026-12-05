// Graphics tiers. "Auto" picks a tier from the device and then steps between tiers at run time
// if the frame rate stays out of range; within a tier, resolution adapts continuously.

export const TIERS = {
  low: {
    name: 'Low', msaa: 1, rings: 224, cols: 512, patchHi: [112, 96], patchLo: [56, 40],
    hiWaves: 3, claws: 110, clawWaves: 3, spray: 180, sprayWaves: 3, maxScale: 0.8, minScale: 0.45, maxPixels: 1280 * 720,
  },
  medium: {
    name: 'Medium', msaa: 4, rings: 304, cols: 640, patchHi: [160, 128], patchLo: [72, 56],
    hiWaves: 5, claws: 160, clawWaves: 5, spray: 420, sprayWaves: 5, maxScale: 1, minScale: 0.5, maxPixels: 1920 * 1200,
  },
  high: {
    name: 'High', msaa: 4, rings: 384, cols: 768, patchHi: [208, 176], patchLo: [96, 72],
    hiWaves: 8, claws: 220, clawWaves: 8, spray: 800, sprayWaves: 8, maxScale: 1, minScale: 0.55, maxPixels: 2880 * 1800,
  },
};
export const TIER_ORDER = ['low', 'medium', 'high'];

const KEY = 'living-great-wave.quality';

export function loadSetting() {
  try { return localStorage.getItem(KEY) || 'auto'; } catch { return 'auto'; }
}
export function saveSetting(v) {
  try { localStorage.setItem(KEY, v); } catch { /* private mode */ }
}

/** First guess for Auto, from what the browser tells us about the machine. */
export function guessTier() {
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  const mem = navigator.deviceMemory || 8;
  const cores = navigator.hardwareConcurrency || 4;
  if (mobile) return mem >= 8 ? 'medium' : 'low';
  if (mem <= 4 || cores <= 4) return 'medium';
  return 'high';
}

/**
 * Keeps the frame rate near the target by scaling render resolution, and (in Auto) by moving
 * between tiers when resolution alone is not enough.
 */
export class Governor {
  constructor() {
    this.scale = 1;
    this.avg = 16.7;
    this.sinceChange = 0;
    this.ceiling = 1; // highest scale known to hold the frame rate
    this.ceilingAge = 0;
    this.slowTime = 0;
    this.fastTime = 0;
  }
  /** Returns 'down' | 'up' | null as a tier-change request. */
  update(dtMs, tier, auto, gpuMs = 0) {
    if (dtMs > 250) return null; // tab was hidden
    this.warm = (this.warm || 0) + dtMs;
    if (this.warm < 2500) return null; // let shader compilation and first frames settle
    this.avg += (dtMs - this.avg) * 0.08;
    this.sinceChange += dtMs;
    this.ceilingAge += dtMs;
    // With GPU timing we can see real headroom behind vsync; without it, probe upward now and then.
    const roomy = gpuMs > 0 && gpuMs < 8.5;
    // If the GPU finishes well inside the frame and frames still come slowly (a 30 Hz display, a
    // battery saver, a busy main thread), drawing fewer pixels would only blur the picture.
    const gpuBound = !(gpuMs > 0 && gpuMs < this.avg * 0.45);
    if (roomy || this.ceilingAge > 20000) { this.ceiling = Math.min(tier.maxScale, this.ceiling + (roomy ? 0.05 : 0.1)); this.ceilingAge = 0; }
    const target = 1000 / 60;
    let request = null;
    if (this.sinceChange > 700) {
      if (gpuBound && this.avg > target * 1.22 && this.scale > tier.minScale) {
        this.scale = Math.max(tier.minScale, this.scale * (this.avg > target * 1.7 ? 0.82 : 0.92));
        this.ceiling = this.scale; this.ceilingAge = 0;
        this.sinceChange = 0;
      } else if ((this.avg < target * 1.06 || !gpuBound) && this.scale < Math.min(tier.maxScale, this.ceiling)) {
        this.scale = Math.min(tier.maxScale, this.ceiling, this.scale * 1.06);
        this.sinceChange = 0;
      }
    }
    if (auto) {
      const slow = gpuBound && this.avg > target * 1.3 && this.scale <= tier.minScale + 0.01;
      const fast = this.avg < target * 1.04 && this.scale >= tier.maxScale - 0.01;
      this.slowTime = slow ? this.slowTime + dtMs : 0;
      this.fastTime = fast ? this.fastTime + dtMs : 0;
      if (this.slowTime > 2500) { request = 'down'; this.slowTime = 0; }
      if (this.fastTime > 12000) { request = 'up'; this.fastTime = 0; }
    }
    return request;
  }
  reset(scale) { this.scale = scale; this.ceiling = 1; this.sinceChange = 0; this.slowTime = 0; this.fastTime = 0; this.warm = 0; }
}
