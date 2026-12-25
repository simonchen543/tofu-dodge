import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fingerprint, tryOpen } from '../src/gate.js';
const root = new URL('../', import.meta.url);
test('the door ignores spaces and full-width typing, and turns wrong words away', async () => {
  const f = (w) => fingerprint(w, '00ff00ff', 1000);
  assert.equal(await f(' １２ ab '), await f('12ab')); assert.notEqual(await f('12ab'), await f('12ac'));
  assert.equal(await tryOpen('not the password'), false);
});
test('the offline list is up to date', () => { execFileSync(process.execPath, ['tools/stamp.mjs', '--check'], { cwd: root }); });
test('nothing in the page points outside except the font', () => {
  for (const f of ['index.html', 'src/main.js', 'src/tracker.js', 'src/landmarks.js', 'src/offline.js', 'src/gate.js'])
    for (const [u] of String(readFileSync(new URL(f, root))).matchAll(/https?:\/\/[a-z0-9.-]+/gi)) assert.match(u, /fonts\.(googleapis|gstatic)\.com|localhost|www\.w3\.org/, `${f}: ${u}`);
});
