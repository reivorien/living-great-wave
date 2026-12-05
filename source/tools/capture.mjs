// Capture real browser frames (headless Chrome with WebGPU), or run the benchmark.
//
//   node tools/capture.mjs                         six viewpoints -> ../screenshots/
//   node tools/capture.mjs --gallery               the full set: opening wall, the way in, the six
//                                                  viewpoints, the hours, a storm, and moments of play
//   node tools/capture.mjs --size 3840x2160        resolution (default 2560x1440)
//   node tools/capture.mjs --views 1,3 --out dir   a subset, somewhere else
//   node tools/capture.mjs --hour 0.58 --storm 1   pose the sky for the viewpoints
//   node tools/capture.mjs --cam "27,3.4,166,-11,5.5,46" [--t 250]   free camera in the anchor wave's frame
//   node tools/capture.mjs --eval "window.__lgw.intro(3.4)" --name intro   any posed state
//   node tools/capture.mjs --bench                 run the 60 s fly-through benchmark and print results
//
// Needs Google Chrome installed (uses your system Chrome through playwright-core).

import { chromium } from 'playwright-core';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const flag = (name) => args.includes('--' + name);

const [width, height] = opt('size', '2560x1440').split('x').map(Number);
const quality = opt('quality', 'high');
const outDir = path.resolve(opt('out', path.join(here, '..', '..', 'screenshots')));
const views = opt('views', '1,2,3,4,5,6').split(',').map(Number);
const sky = (opt('hour', null) ? `&hour=${opt('hour')}` : '') + (opt('storm', null) ? `&storm=${opt('storm')}` : '');
const index = pathToFileURL(path.resolve(here, '..', '..', 'index.html')).href;

const browser = await chromium.launch({
  channel: 'chrome',
  headless: !flag('headed'),
  args: ['--enable-unsafe-webgpu', '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-features=WebGPU', '--hide-scrollbars'],
});
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning' || m.text().startsWith('[')) console.log(`  [page ${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => console.log('  [page exception]', e.message));

const ready = () => page.waitForFunction('window.__lgw && window.__lgw.ready', null, { timeout: 60000 });
const shot = async (name) => { const file = path.join(outDir, `${name}.png`); await page.screenshot({ path: file }); console.log(file); };
/** Pose with a line of script, wait for the frame, and save it. */
const pose = async (name, js) => { await page.evaluate(js); await ready(); await page.waitForTimeout(200); await shot(name); };
const hold = async (keys, ms) => { for (const k of keys) await page.keyboard.down(k); await page.waitForTimeout(ms); for (const k of keys) await page.keyboard.up(k); };

if (flag('bench')) {
  await page.goto(`${index}?bench=1&quality=${quality}`);
  await page.waitForFunction('window.__lgw && window.__lgw.bench', null, { timeout: 120000 });
  console.log(JSON.stringify(await page.evaluate('window.__lgw.bench'), null, 2));
} else {
  await mkdir(outDir, { recursive: true });
  await page.goto(`${index}?capture=1&view=1&quality=${quality}${sky}`);
  await ready();
  const L = 'window.__lgw';
  if (opt('eval', null)) {
    await pose(opt('name', 'custom'), opt('eval'));
  } else if (opt('cam', null)) {
    const t = opt('t', null);
    await pose(opt('name', 'custom'), `${L}.cam(${opt('cam')}${t ? ',' + t : ''})`);
  } else if (flag('gallery')) {
    // the wall and the way in
    await pose('opening', `${L}.title()`);
    await pose('entering-1', `${L}.intro(3.7)`);
    await pose('entering-2', `${L}.intro(4.5)`);
    await pose('entering-3', `${L}.intro(8.6)`);
    // the six viewpoints, by day
    for (const v of views) await pose(`view-${v}`, `${L}.view(${v - 1})`);
    // the hours and the weather
    await pose('hour-dusk', `${L}.cam(46,3.2,22,-30,9,56); ${L}.sky(0.37)`);
    await pose('hour-night', `${L}.cam(40,2.6,18,8,10,60); ${L}.sky(0.6)`);
    await pose('hour-blue', `${L}.view(4); ${L}.sky(0.755)`);
    await pose('hour-dawn', `${L}.view(0); ${L}.sky(0.87)`);
    await pose('storm', `${L}.view(3); ${L}.sky(0.2, 1, 0.9, -0.27)`);
    // at sea: these are played, not posed
    await page.goto(`${index}?capture=1&play=1&quality=${quality}`);
    await page.waitForFunction('window.__lgw && window.__lgw.state.mode === "play"');
    await page.waitForTimeout(600);
    await page.evaluate(`${L}.goto('torii', 0, 30)`);
    await hold(['w'], 2500); await shot('play-torii');
    await page.evaluate(`${L}.goto('shoal', 6, -8)`);
    await page.keyboard.press('c'); await hold(['w'], 3200); await shot('play-shoal');
    await page.keyboard.press('c'); await page.waitForTimeout(1400); await shot('play-plovers');
    // a ride: turn with a great wave, then run along its face toward the curl
    await page.evaluate(`${L}.goto('wave', 14, 60)`);
    await page.keyboard.down('w'); await page.waitForTimeout(700);
    await hold(['a'], 900); await page.waitForTimeout(1900);
    await page.evaluate(`${L}.state.look.yaw = -0.2; ${L}.state.look.pitch = 0.1`);
    await page.waitForTimeout(300); await shot('play-ride');
    await page.keyboard.press('c'); await page.evaluate(`${L}.state.look.yaw = -0.5; ${L}.state.look.pitch = -0.1`);
    await page.waitForTimeout(1300); await shot('play-ride-follow');
    await page.keyboard.up('w');
  } else {
    for (const v of views) await pose(`view-${v}`, `${L}.view(${v - 1})`);
  }
}
await browser.close();
