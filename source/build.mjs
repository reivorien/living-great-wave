// Build the single-file page: bundle src/ into one script and inline it into template.html.
//   node build.mjs             -> ../index.html (minified)
//   node build.mjs --readable  -> ../index.html (unminified, for debugging)

import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const readable = process.argv.includes('--readable');

/** Strip comments and collapse whitespace inside the WGSL template strings. */
const wgslMinify = {
  name: 'wgsl-minify',
  setup(b) {
    b.onLoad({ filter: /shaders[\\/].*\.js$/ }, async (args) => {
      const src = await readFile(args.path, 'utf8');
      const out = src.replace(/`([^`]*)`/g, (_, code) => {
        const min = code
          .replace(/\/\/[^\n]*/g, '')
          .replace(/\s+/g, ' ')
          .replace(/\s*([{}();,=+\-*/<>:&|!])\s*/g, '$1')
          .trim();
        return '`' + min + '`';
      });
      return { contents: out, loader: 'js' };
    });
  },
};

const result = await build({
  entryPoints: [path.join(here, 'src/main.js')],
  bundle: true,
  format: 'iife',
  minify: !readable,
  target: 'es2022',
  write: false,
  plugins: readable ? [] : [wgslMinify],
  legalComments: 'none',
});
const js = result.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const template = await readFile(path.join(here, 'template.html'), 'utf8');
let html = template.replace('<!--SCRIPT-->', () => `<script>\n${js}</script>`);
if (!readable) html = html.replace(/\n\s+/g, '\n').replace(/\/\*[^*]*\*\//g, '');
// Hokusai's print itself hangs on the opening wall, and the way in and the ending pass through it:
// the Metropolitan Museum of Art's public-domain scan (JP1847) at full size when it is in assets/,
// or the smaller copy of the same impression.
const large = path.join(here, 'assets/great-wave-large.jpg');
const print = await readFile(existsSync(large) ? large : path.join(here, 'assets/great-wave.jpg'));
html = html.replace('<!--PRINT-->', () => `<img id="print" alt="Katsushika Hokusai, Under the Wave off Kanagawa" src="data:image/jpeg;base64,${print.toString('base64')}">`);
const out = path.join(here, '..', 'index.html');
await writeFile(out, html);
console.log(`index.html  ${(html.length / 1024 / 1024).toFixed(2)} MB${readable ? '  (readable)' : ''}`);
