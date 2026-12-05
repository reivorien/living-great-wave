// Smoke test of the endless sea: opens the page, steps into the painting, then rows, steers, rides, pulls a print,
// turns the hours and calls a storm, reporting console errors and frame timings as it goes.
//   node tools/play.mjs [outDir] [--shots]     (screenshots only with --shots)
import { chromium } from 'playwright-core';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const shots = process.argv.includes('--shots');
const out = path.resolve(args[0] || path.join(os.tmpdir(), 'living-great-wave-play'));
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-features=WebGPU', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
let errors = 0;
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { errors++; console.log(`  [page ${m.type()}] ${m.text()}`); } });
page.on('pageerror', (e) => { errors++; console.log('  [page exception]', e.message); });
await page.goto(`${pathToFileURL(path.resolve(here, '..', '..', 'index.html')).href}?stats=1&quality=high`);
await page.waitForSelector('body.loaded');
// the endless sea opens once the story has been told: mark it told, as a player's save would be
await page.evaluate(`localStorage.setItem('living-great-wave.story', JSON.stringify({ step: 'told', debt: 0, quests: {}, played: 900 }))`);
await page.reload();
await page.waitForSelector('body.loaded');
let n = 0;
const note = async (label) => {
  const stats = (await page.evaluate("document.getElementById('stats').textContent")).split('\n').join(' | ');
  console.log(`${String(n).padStart(2)} ${label.padEnd(22)} ${stats}`);
  if (shots) await page.screenshot({ path: path.join(out, `play-${String(n).padStart(2, '0')}-${label.replace(/\W+/g, '-')}.png`) });
  n++;
};
const hold = async (keys, ms) => { for (const k of keys) await page.keyboard.down(k); await page.waitForTimeout(ms); for (const k of keys) await page.keyboard.up(k); };

await note('opening wall');
await page.click('#open-sea'); // the endless sea (the Step button begins the story: see tools/story.mjs)
await page.waitForTimeout(3600); await note('the paper gives way');
await page.waitForFunction('window.__lgw.state.mode === "play"', null, { timeout: 30000 });
await page.waitForTimeout(500); await note('at the helm');
await hold(['w'], 5000); await note('rowing');
await page.keyboard.press('e'); await page.waitForTimeout(900); await note('a print');
await hold(['w', 'd'], 4000); await note('turning east');
await hold(['w', 'Shift'], 9000); await note('running with the waves');
await page.keyboard.press('c'); await hold(['w', 'Shift'], 4000); await note('following view');
await page.keyboard.press('t'); await page.waitForTimeout(2500); await note('evening');
await page.keyboard.press('t'); await page.waitForTimeout(2500); await note('night');
await page.keyboard.press('r'); await page.waitForTimeout(16000); await note('storm');
await page.keyboard.press('t'); await page.keyboard.press('t'); await page.waitForTimeout(2500); await note('dawn');
await page.keyboard.press('Tab'); await page.waitForTimeout(600); await note('album');
await page.keyboard.press('Escape');
const state = await page.evaluate("({ views: window.__lgw.album.count, fish: window.__lgw.album.catchTotal, mode: window.__lgw.state.mode })");
console.log(JSON.stringify(state), errors ? `${errors} console problems` : 'no console errors');
await browser.close();
