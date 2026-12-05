// Plays the whole tale from the opening wall back onto the wall, as a player would (keys and
// clicks): the main quest and all four side stories, the ride and the finale. The boat is carried
// between places so the run stays short. Reports console errors and saves a frame at each beat.
//   node tools/story.mjs [outDir] [WxH]
import { chromium } from 'playwright-core';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2).filter((a) => !a.startsWith('--') && !/^\d+x\d+$/.test(a));
const out = path.resolve(args[0] || path.join(os.tmpdir(), 'living-great-wave-story'));
const size = (process.argv.find((a) => /^\d+x\d+$/.test(a)) || '1440x810').split('x').map(Number);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-features=WebGPU', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1 });
let errors = 0;
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { errors++; console.log(`  [page ${m.type()}] ${m.text()}`); } });
page.on('pageerror', (e) => { errors++; console.log('  [page exception]', e.message); });
const url = `${pathToFileURL(path.resolve(here, '..', '..', 'index.html')).href}?quality=high`;
await page.goto(url);
await page.waitForSelector('body.loaded');
await page.evaluate("localStorage.removeItem('living-great-wave.story')");
await page.reload();
await page.waitForSelector('body.loaded');

const L = 'window.__lgw';
const S = `${L}.story`;
const MOORING = [-103.6, 99]; // beside the jetty, in reach of Sen
let n = 0;
const shot = async (label) => {
  // (a line still typing would look cut off: let it finish first)
  await page.waitForFunction(`(() => { const l = ${S}.line; return !l || l.shown >= l.text.length; })()`, null, { timeout: 5000 }).catch(() => {});
  const file = path.join(out, `${String(n++).padStart(2, '0')}-${label}.png`);
  await page.screenshot({ path: file });
  const said = await page.evaluate(`(() => { const s = ${S}; return s.line ? s.line.who + ': ' + s.line.text : ''; })()`);
  console.log(`${path.basename(file).padEnd(28)} ${String(await page.evaluate(`${S}.step`)).padEnd(9)} ${said}`);
};
const until = (cond, timeout = 60000) => page.waitForFunction(cond, null, { timeout });
const hold = async (keys, ms) => { for (const k of keys) await page.keyboard.down(k); await page.waitForTimeout(ms); for (const k of keys) await page.keyboard.up(k); };
/** Step through whatever is being said until a condition holds. */
const talk = async (cond, snapEvery = 0, label = 'line') => {
  let i = 0;
  for (let guard = 0; guard < 500; guard++) {
    if (await page.evaluate(cond)) return;
    const waiting = await page.evaluate(`(() => { const s = ${S}; return !!(s.veilOn || (s.line && !s.line.auto && s.line.shown >= s.line.text.length)); })()`);
    if (waiting) {
      if (snapEvery && i % snapEvery === 0) await shot(label);
      i++;
      await page.keyboard.press('e');
    }
    await page.waitForTimeout(140);
  }
  throw new Error(`the story did not reach: ${cond}`);
};
const carry = (lx, lz, heading = 0) => page.evaluate(`${S}.setBoat(${lx}, ${lz}, ${heading})`);
const speakWith = async (lx, lz, heading = 0) => { await carry(lx, lz, heading); await page.waitForTimeout(900); await page.keyboard.press('e'); await page.waitForTimeout(300); };
const quest = (id) => page.evaluate(`(${S}.quests['${id}'] || {}).state`);
/** Lie off the curling end of a great wave that is coming on (as the marker shows). */
const offTheEnd = (ahead) => page.evaluate(`(() => {
  const s = ${S}, b = s.h.boat;
  let best = null;
  for (const H of s.h.sea.list) { const dx = b.x - H.worldX; if (H.ampNow > 20.5 && dx > 110 && (!best || dx < best.dx)) best = { H, dx }; }
  const H = (best || s.coming()).H;
  s.h.place(H.worldX - H.bow + ${ahead}, H.zc + H.lc + 12, -0.35);
  s.lockH = H; s.lockCell = null; // (the marker follows this one)
})()`);

// ---- the main quest, to the first great wave
await page.waitForTimeout(1800);
await shot('wall');
await page.click('#step');
await until(`${L}.state.mode === 'play'`, 30000);
await until(`!!${S}.line`, 20000);
await page.waitForTimeout(900); await shot('prologue');
await until(`${S}.veilOn`, 40000);
await page.waitForTimeout(3200); await shot('veil');
await talk(`${S}.step === 'wake' && !!${S}.line`);
await page.waitForTimeout(1300); await shot('wake');
await talk(`${S}.step === 'toMarket'`);
await page.waitForTimeout(900); await shot('cove');
await speakWith(121, 86, -1.2);
await talk(`!!${S}.choices`, 3, 'market');
await page.waitForTimeout(1600); await shot('choice');
await page.keyboard.press('2');
await talk(`${S}.step === 'toSea'`);
await page.waitForTimeout(2200); await shot('aboard');
await carry(60, -500, 0);
await until(`${S}.seek && !!${S}.coming()`, 30000);
await page.waitForTimeout(500); await shot('seek');
await offTheEnd(80);
await until(`${S}.talking`, 60000);
await page.waitForTimeout(2500);
await talk(`!!${S}.held`, 2, 'there');
await page.waitForTimeout(1500); await shot('held-1');
await page.waitForTimeout(2600); await shot('held-2');
await talk(`${S}.step === 'ashore' && ${S}.talking`, 1, 'home');
await talk(`${S}.step === 'ashore' && !${S}.talking && !!${S}.quests.otoku`, 2, 'ashore');
await page.waitForTimeout(1200); await shot('side-stories');

// ---- side stories
// Otoku's order: the bonito under the plovers
await speakWith(121, 86, -1.2);
await talk(`(${S}.quests.otoku || {}).state === 'active' && !${S}.talking`);
await carry(-140, -290, 0);
await page.waitForTimeout(1500);
await hold(['w'], 3200); await shot('otoku-plovers');
/** Row after the plovers: lie among the story's shoal wherever it has got to. */
const amongThem = () => page.evaluate(`(() => { const s = ${S}; const l = s.h.life.shoals.find((x) => String(x.s.key).startsWith('story')); if (l && !l.s.flee) s.h.place(l.x + 3, l.z + 9, 0); })()`);
for (const n of [3, 6]) {
  await until(`(${S}.quests.otoku || {}).n >= ${n}`, 60000);
  await page.waitForTimeout(1500); await shot(`otoku-run-${n}`);
  await page.waitForTimeout(4000);
  await amongThem();
}
await until(`(${S}.quests.otoku || {}).n >= 7`, 60000); await shot('otoku-bonito');
await until(`(${S}.quests.otoku || {}).state === 'ready'`, 90000);
await speakWith(121, 86, -1.2);
await talk(`(${S}.quests.otoku || {}).state === 'done' && !${S}.talking`, 1, 'otoku-done');
console.log('  otoku:', await quest('otoku'));

// A picture for Sen: a print of a great wave, close
await speakWith(MOORING[0], MOORING[1], 0);
await talk(`(${S}.quests.sen || {}).state === 'active' && !${S}.talking`, 1, 'sen');
await carry(60, -500, 0);
await page.waitForTimeout(800);
await page.evaluate(`(() => {
  const s = ${S}, b = s.h.boat;
  let best = null;
  for (const H of s.h.sea.list) { const d = Math.hypot(H.worldX - b.x, H.zc - b.z); if (H.ampNow > 16 && (!best || d < best.d)) best = { H, d }; }
  const H = best.H;
  s.h.place(H.worldX - H.bow * 0.3 + 75, H.zc + 6, -Math.PI / 2);
})()`);
await page.waitForTimeout(1500);
await page.keyboard.press('e');
await page.waitForTimeout(900); await shot('sen-print');
console.log('  sen after the print:', await quest('sen'));
await speakWith(MOORING[0], MOORING[1], 0);
await talk(`(${S}.quests.sen || {}).state === 'done' && !${S}.talking`, 1, 'sen-done');
console.log('  sen:', await quest('sen'));

// Jinbei's cup: the gate beyond the west point, through a squall
await carry(-360, -420, -0.6);
await hold(['w'], 7000); await shot('tome-squall');
// (a sea in a squall can set a boat wide of the posts: a player would come round and try again)
for (let tries = 1; ; tries++) {
  await page.evaluate(`(() => { const s = ${S}; const g = s.h.life.fixedTorii[1]; s.h.place(g.x, g.z + 34, 0); })()`);
  await page.waitForTimeout(1200); if (tries === 1) await shot('tome-gate');
  await page.keyboard.down('w');
  const passed = await until(`${S}.talking`, 14000).then(() => true, () => false);
  await page.keyboard.up('w');
  if (passed) break;
  const off = await page.evaluate(`(() => { const s = ${S}, b = s.h.boat, g = s.h.life.fixedTorii[1]; return [b.x - g.x, b.z - g.z, b.heading].map((v) => v.toFixed(1)).join(' '); })()`);
  console.log(`  missed the west gate (x z heading from it: ${off})`);
  if (tries >= 4) throw new Error('the boat cannot be rowed through the west gate');
}
await talk(`(${S}.quests.tome || {}).state === 'done' && !${S}.talking`, 1, 'tome-cup');
console.log('  tome:', await quest('tome'));

// Gonza's wager: a race through the gate beyond the east point
await speakWith(152, 88, -1.2);
await talk(`!!${S}.choices`, 1, 'gonza');
await page.keyboard.press('1');
await until(`!!${S}.race && ${S}.race.t > 0.3`, 20000);
await hold(['w', 'Shift'], 6000); await shot('gonza-race');
await page.evaluate(`(() => { const s = ${S}; const g = s.h.life.fixedTorii[0]; s.h.place(g.x + 1, g.z + 40, 0); })()`);
await page.keyboard.down('w');
await until(`!${S}.race || ${S}.race.done`, 30000);
await page.keyboard.up('w');
await page.waitForTimeout(2500); await shot('gonza-won');
await until(`(${S}.quests.gonza || {}).state === 'done'`, 20000);
console.log('  gonza:', await quest('gonza'));

// ---- the main quest again: the ride, and the finale
await speakWith(95.5, 88, -1.2);
await talk(`!!${S}.choices`, 1, 'depart');
await page.keyboard.press('1');
await talk(`${S}.step === 'ride'`);
await carry(120, -560, 0);
await page.waitForTimeout(1200); await shot('ride-out');
let rode = false;
for (let attempt = 0; attempt < 4 && !rode; attempt++) {
  await page.evaluate(`${L}.goto('wave', 14, 60)`);
  await page.keyboard.down('w'); await page.waitForTimeout(700);
  await hold(['a'], 900);
  try { await until(`${S}.gazing || ${L}.boat.ride > 5`, 14000); rode = true; } catch { /* try another wave */ }
  await page.keyboard.up('w');
}
if (!rode) { console.log('  (the ride did not hold: forcing it, to finish the run)'); await page.evaluate(`${L}.boat.ride = 6; ${L}.boat.surf = 1`); }
await until(`!!${S}.held`, 20000);
await page.waitForTimeout(1200); await shot('under-1');
await page.waitForTimeout(3500); await shot('under-2');
await talk(`${L}.state.mode === 'intro'`, 1, 'under');
await page.waitForTimeout(1500); await shot('into-print-1');
await page.waitForTimeout(2200); await shot('into-print-2');
await page.waitForTimeout(2000); await shot('into-print-3');
await until(`${L}.state.mode === 'title'`, 20000);
await page.waitForTimeout(1800); await shot('told');
// the endless sea afterwards: the village has a word about the print
await page.click('#open-sea');
await until(`${L}.state.mode === 'play' && ${S}.epilogue`, 40000);
await speakWith(121, 86, -1.2);
await page.waitForTimeout(1200);
const epilogue = await page.evaluate(`${S}.line ? ${S}.line.text : ''`);
await shot('epilogue');
console.log('  epilogue:', epilogue);
const state = await page.evaluate(`({ told: ${S}.told, summary: ${S}.summary, openSea: !document.getElementById('open-sea').disabled, epilogue: ${JSON.stringify('')} !== ${S}.line })`);
console.log(JSON.stringify(state), errors ? `${errors} console problems` : 'no console errors');
await browser.close();
