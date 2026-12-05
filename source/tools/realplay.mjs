// Plays the tale's two wave tasks at real speed, with real keys only (no carrying the boat):
// out from the quay to the first great wave, then the ride. It steers by the on-screen marker and
// the hints, as a player would, and reports how long each took and what went wrong on the way.
//   node tools/realplay.mjs [--shots dir] [--seed n]
import { chromium } from 'playwright-core';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i >= 0 ? process.argv[i + 1] : d; };
const shots = arg('shots', null);
if (shots) await mkdir(shots, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-features=WebGPU'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
let errors = 0;
page.on('console', (m) => { if (m.type() === 'error') { errors++; console.log('  [error]', m.text()); } });
page.on('pageerror', (e) => { errors++; console.log('  [exception]', e.message); });
await page.goto(`${pathToFileURL(path.resolve(here, '..', '..', 'index.html')).href}?quality=medium&story=toSea`);
await page.waitForFunction('window.__lgw && window.__lgw.story && window.__lgw.story.step === "toSea"', null, { timeout: 30000 });

const L = 'window.__lgw', S = `${L}.story`;
const state = () => page.evaluate(`(() => {
  const s = ${S}, b = ${L}.boat, t = s.target;
  return { step: s.step, seek: s.seek, gazing: s.gazing, talking: s.talking, line: !!(s.line && !s.line.auto && s.line.shown >= s.line.text.length), choices: !!s.choices,
    veil: s.veilOn, prompt: s.prompt ? s.prompt.id : null, goal: document.getElementById('goal').textContent, said: s.line ? s.line.who + ': ' + s.line.text : '',
    x: b.x, z: b.z, heading: b.heading, speed: b.speed, face: b.face, surf: b.surf, ride: b.ride, t: t ? { x: t.x, z: t.z, label: t.label } : null,
    coming: (() => { const c = s.coming(); return c ? { dx: c.dx, end: c.end, id: c.H.slot + ':' + c.H.ci + ':' + c.H.cj } : null; })(),
    clock: s.clock };
})()`);
const down = new Set();
const keys = async (want) => {
  for (const k of ['w', 'a', 'd', 'Shift']) {
    if (want.has(k) && !down.has(k)) { await page.keyboard.down(k); down.add(k); }
    if (!want.has(k) && down.has(k)) { await page.keyboard.up(k); down.delete(k); }
  }
};
const wrap = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
/** Turn toward a heading and row (or not). */
const steer = async (heading, row, hard) => {
  const want = new Set();
  const d = wrap(heading - (await state()).heading);
  if (d > 0.07) want.add('d'); else if (d < -0.07) want.add('a');
  if (row) want.add('w');
  if (hard) want.add('Shift');
  await keys(want);
};
let shotN = 0;
const shot = async (label) => { if (shots) await page.screenshot({ path: path.join(shots, `${String(shotN++).padStart(2, '0')}-${label}.png`) }); };
const log = [];
const note = (t0, msg) => { const line = `${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s  ${msg}`; log.push(line); console.log(line); };

// ---------------------------------------------------------------- the first great wave
let t0 = Date.now();
let lastWave = null, lastGoal = '', misses = 0;
for (;;) {
  const s = await state();
  if (Date.now() - t0 > 300000) { note(t0, 'STALLED: no moment after 5 minutes'); break; }
  if (s.gazing) { note(t0, 'the moment begins (the first wave)'); await shot('first-wave'); break; }
  if (s.goal !== lastGoal) { note(t0, `goal: ${s.goal}`); lastGoal = s.goal; }
  if (s.said && s.said !== log.lastSaid) { log.lastSaid = s.said; note(t0, `  “${s.said}”`); }
  if (s.line || s.veil) { await page.keyboard.press('e'); }
  if (s.seek && s.coming) {
    if (lastWave && s.coming.id !== lastWave) { misses++; note(t0, `a great wave went by without the moment (miss ${misses})`); }
    lastWave = s.coming.id;
  }
  if (s.t) {
    const dx = s.t.x - s.x, dz = s.t.z - s.z, d = Math.hypot(dx, dz);
    const bearing = Math.atan2(dx, -dz);
    // a player rows to the marker; near it, eases off and waits
    await steer(bearing, d > 14, d > 80);
  } else await keys(new Set(['w']));
  await page.waitForTimeout(100);
}
const firstWave = (Date.now() - t0) / 1000;
await keys(new Set());

// through the moment and home, then to Iitsu on the quay
for (let i = 0; i < 600; i++) {
  const s = await state();
  if (s.step === 'ashore' && !s.talking && !s.veil) break;
  if (s.line || s.veil) await page.keyboard.press('e');
  await page.waitForTimeout(150);
}
note(t0, 'ashore');
let t1 = Date.now();
for (let i = 0; i < 900; i++) {
  const s = await state();
  if (s.choices) { await keys(new Set()); await page.keyboard.press('1'); break; }
  if (s.line || s.veil) { await page.keyboard.press('e'); await page.waitForTimeout(150); continue; }
  if (s.prompt === 'iitsu' || s.prompt === 'oei') { await keys(new Set()); await page.keyboard.press('e'); await page.waitForTimeout(300); continue; }
  if (s.t) { const dx = s.t.x - s.x, dz = s.t.z - s.z; await steer(Math.atan2(dx, -dz), Math.hypot(dx, dz) > 12, false); }
  await page.waitForTimeout(100);
}
for (let i = 0; i < 300; i++) { const s = await state(); if (s.step === 'ride' && !s.talking && !s.veil) break; if (s.line || s.veil) await page.keyboard.press('e'); await page.waitForTimeout(150); }
note(t1, 'out again, to ride');

// ---------------------------------------------------------------- the ride
t1 = Date.now();
let riding = false, rideStart = 0, falls = 0, best = 0, lastRide = 0;
lastGoal = '';
for (;;) {
  const s = await state();
  if (Date.now() - t1 > 300000) { note(t1, 'STALLED: no ride after 5 minutes'); break; }
  // (the moment holds the boat under the lip, which resets her ride clock: report the ride before it)
  if (s.gazing) { note(t1, `the moment under the lip (after a ride of ${lastRide.toFixed(1)} s)`); await shot('ride'); for (const ms of [1800, 2600, 2600]) { await page.waitForTimeout(ms); await shot('under'); } break; }
  lastRide = s.ride;
  if (s.goal !== lastGoal) { note(t1, `goal: ${s.goal}`); lastGoal = s.goal; }
  if (s.said && s.said !== log.lastSaid) { log.lastSaid = s.said; note(t1, `  “${s.said}”`); }
  if (s.line || s.veil) await page.keyboard.press('e');
  if (s.surf > 0.5 && !riding) { riding = true; rideStart = Date.now(); note(t1, 'picked up by a great wave'); }
  if (riding && s.surf < 0.3) { riding = false; falls++; const r = (Date.now() - rideStart) / 1000; best = Math.max(best, r); note(t1, `fell off after ${r.toFixed(1)} s (fall ${falls})`); }
  if (s.face > 0.05 || s.surf > 0.2) {
    // on the face: bow the way it runs (east), and row hard
    await steer(Math.PI / 2, true, true);
  } else if (s.t) {
    const dx = s.t.x - s.x, dz = s.t.z - s.z, d = Math.hypot(dx, dz);
    // at the mark: bow east, as the goal says, and wait for the wave
    if (d < 16) await steer(Math.PI / 2, false, false);
    else await steer(Math.atan2(dx, -dz), true, d > 80);
  } else await keys(new Set(['w']));
  if (s.coming && s.coming.id !== lastWave) { lastWave = s.coming.id; }
  await page.waitForTimeout(100);
}
const ride = (Date.now() - t1) / 1000;
await keys(new Set());
console.log(JSON.stringify({ misses2: await page.evaluate(`${S}.misses || 0`), firstWave: +firstWave.toFixed(1), misses, ride: +ride.toFixed(1), falls, best: +best.toFixed(1), errors }));
await browser.close();
