// The turning day and the weather. One cycle of the day lasts nine minutes; storms blow up now
// and then, with slanting rain, lightning and a heavier sea. Everything the renderer and the
// soundscape need is read from this object.

import { clamp, damp, mix, smoothstep } from './math.js';
import { HOURS, hourAmount, hourBlend, skyColors } from './palette.js';

export const DAY_SECONDS = 540;
const START_HOUR = 0.1;

export class Weather {
  constructor() {
    this.hour = START_HOUR;   // position in the day cycle, 0..1
    this.storm = 0;           // 0 calm .. 1 full storm
    this.rain = 0;
    this.flash = 0;           // lightning, 1 at the stroke and dying away
    this.boltAz = 0;
    this.boltSeed = 0;
    this.thunder = null;      // { delay, power } set at a stroke, consumed by the soundscape
    this.fixed = false;       // posed viewpoints hold the weather still
    this.stormTarget = 0;
    this.nextStorm = 150 + Math.random() * 90;
    this.stormLeft = 0;
    this.nextBolt = 3;
    this.elapsed = 0;
    this.lastKey = HOURS[0].key;
    this.announce = null;     // an hour that has just arrived, for a caption
  }

  /** Pose the sky: used by viewpoints, captures and the benchmark. */
  set(hour, storm = 0) {
    this.hour = hour - Math.floor(hour);
    this.storm = this.stormTarget = storm;
    this.rain = storm;
    this.flash = 0;
    this.lastKey = this.key();
  }

  /** The hour that currently dominates. */
  key() {
    const { a, b, t } = hourBlend(this.hour);
    return HOURS[t > 0.5 ? b : a].key;
  }
  name() {
    const { a, b, t } = hourBlend(this.hour);
    return HOURS[t > 0.5 ? b : a];
  }

  /** Jump to the start of the next hour (the P key). */
  skip() {
    const { a, b, t } = hourBlend(this.hour);
    const next = HOURS[((t > 0 ? b : a) + 1) % HOURS.length];
    this.hour = next.hold[0] + 0.004;
    return next;
  }

  /** Call a storm up, or send one away. */
  toggleStorm() {
    if (this.stormTarget > 0.5) { this.stormTarget = 0; this.stormLeft = 0; this.nextStorm = 240 + Math.random() * 180; }
    else { this.stormTarget = 1; this.stormLeft = 80 + Math.random() * 40; }
    return this.stormTarget > 0.5;
  }
  calm() { this.stormTarget = 0; this.stormLeft = 0; this.nextStorm = Math.max(this.nextStorm, 200); }

  update(dt) {
    if (this.fixed) { this.flash = Math.max(0, this.flash - dt * 2.2); return; }
    this.elapsed += dt;
    this.hour = (this.hour + dt / DAY_SECONDS) % 1;

    // storms come and go on their own
    if (this.stormTarget > 0.5) {
      this.stormLeft -= dt;
      if (this.stormLeft <= 0) { this.stormTarget = 0; this.nextStorm = 260 + Math.random() * 200; }
    } else {
      this.nextStorm -= dt;
      if (this.nextStorm <= 0) { this.stormTarget = 1; this.stormLeft = 75 + Math.random() * 45; }
    }
    this.storm += (this.stormTarget - this.storm) * damp(this.stormTarget > this.storm ? 0.09 : 0.06, dt);
    this.rain = smoothstep(0.35, 0.8, this.storm);

    // lightning
    this.flash = Math.max(0, this.flash - dt * 2.2);
    if (this.storm > 0.6) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.nextBolt = 4 + Math.random() * 9;
        this.flash = 1;
        this.boltAz = (Math.random() - 0.5) * 5.4;
        this.boltSeed = Math.random() * 100;
        this.thunder = { delay: 0.4 + Math.random() * 2.2, power: 0.6 + Math.random() * 0.4 };
      }
    }

    const k = this.key();
    if (k !== this.lastKey) { this.lastKey = k; this.announce = this.name(); }
  }

  /** How strongly each hour is present (for sun, moon and stars). */
  amount(key) { return hourAmount(this.hour, key); }

  colors() { return skyColors(this.hour, this.storm); }

  /** Sea state: storms raise the swell and the great waves; the night sea lies a little lower. */
  swellScale() { return 1 + 0.42 * this.storm - 0.1 * this.amount('night') * (1 - this.storm); }
  heroScale() { return 1 + 0.1 * this.storm; }

  /** Sun and moon as (azimuth, elevation, radius, strength). Azimuth 0 is Fuji. */
  sun() {
    const dawn = this.amount('dawn'), dusk = this.amount('dusk');
    const h = this.hour;
    if (dawn > dusk) {
      // rises just to the right of the mountain through the dawn, and dissolves into the day
      const u = clamp((h - 0.79) / 0.2, 0, 1);
      return [0.15, mix(-0.03, 0.17, u), 0.034, dawn * (1 - this.storm)];
    }
    const u = clamp((h - 0.27) / 0.2, 0, 1);
    return [-0.62, mix(0.2, -0.04, u), 0.036, dusk * (1 - this.storm)];
  }
  moon() {
    const night = this.amount('night') + 0.6 * this.amount('blue');
    const u = clamp((this.hour - 0.44) / 0.34, 0, 1);
    return [mix(0.7, 0.3, u), mix(0.16, 0.4, Math.sin(u * Math.PI * 0.75)), 0.03, Math.min(night, 1) * (1 - 0.85 * this.storm)];
  }
  night() { return this.amount('night'); }
}
