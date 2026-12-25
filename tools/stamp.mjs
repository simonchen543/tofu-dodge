// Run after changing any file the web version uses: node tools/stamp.mjs   (--check only compares)
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url), read = (f) => readFileSync(new URL(f, root));
const list = (d, ok = () => true) => readdirSync(new URL(d, root)).filter(ok).sort().map((f) => d + f);
const app = ['index.html', 'style.css', 'manifest.webmanifest', ...list('src/', (f) => f.endsWith('.js')), ...list('icons/', (f) => f.endsWith('.png'))];
const lib = ['vendor/mediapipe/vision_bundle.mjs', ...list('vendor/mediapipe/wasm/'), ...list('vendor/models/')];
const stamp = (files) => { const h = createHash('sha256'); for (const f of files) h.update(f).update(read(f)); return h.digest('hex').slice(0, 10); };
const sizes = (files) => JSON.stringify(files.map((f) => [f === 'index.html' ? './' : f, read(f).length]));
const now = String(read('sw.js')), next = now.replace(/const APP = '[^']*', LIB = '[^']*'/, `const APP = 'app-${stamp(app)}', LIB = 'lib-${stamp(lib)}'`)
  .replace(/const APP_FILES = .*;/, () => `const APP_FILES = ${sizes(app)};`).replace(/const LIB_FILES = .*;/, () => `const LIB_FILES = ${sizes(lib)};`);
if (process.argv.includes('--check')) { if (now !== next) { console.error('sw.js is out of date: run node tools/stamp.mjs'); process.exit(1); } } else writeFileSync(new URL('sw.js', root), next);
