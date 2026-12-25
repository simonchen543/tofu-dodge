// Offline copy. The two stamps are written by tools/stamp.mjs; a changed stamp makes devices fetch that part again.
const APP = 'app-34ac510cb3', LIB = 'lib-44d6441281', FONT = 'font-1';
const APP_FILES = [["./",6498],["style.css",9126],["manifest.webmanifest",418],["src/detect-worker.js",1836],["src/gate.js",1319],["src/landmarks.js",2683],["src/main.js",25551],["src/motion.js",13390],["src/offline.js",1219],["src/rules.js",20271],["src/scene.js",30993],["src/slice.js",3102],["src/sound.js",16693],["src/tracker.js",5949],["icons/apple-touch-icon.png",5537],["icons/icon-192.png",6194],["icons/icon-512.png",21732],["icons/maskable-512.png",18803]];
const LIB_FILES = [["vendor/mediapipe/vision_bundle.mjs",168229],["vendor/mediapipe/wasm/vision_wasm_internal.js",345233],["vendor/mediapipe/wasm/vision_wasm_internal.wasm",13793926],["vendor/models/blaze_face_short_range.tflite",229746],["vendor/models/hand_landmarker.task",7819105]];
const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Chiron+GoRound+TC:wght@900&display=swap';
const tell = async (offline) => { for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage({ offline }); };

async function save(name, files, step) {
  const cache = await caches.open(name);
  for (const [file, size] of files) {
    if (!(await cache.match(file))) { // carries on where an interrupted download stopped
      const r = await fetch(file, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${file}: ${r.status}`);
      await cache.put(file, r);
    }
    await step(size);
  }
}
// The display font comes in a hundred pieces; keep the ones holding characters this game uses.
async function saveFont() {
  const cache = await caches.open(FONT), app = await caches.open(APP);
  const text = (await Promise.all(APP_FILES.filter(([f]) => /html|js$/.test(f)).map(([f]) => app.match(f).then((r) => r.text())))).join('');
  const used = new Set([...text].map((c) => c.codePointAt(0))), css = await fetch(FONT_CSS); await cache.put(FONT_CSS, css.clone());
  for (const [face] of (await css.text()).matchAll(/@font-face\s*{[^}]*}/g)) {
    const url = face.match(/url\(([^)]+)\)/)?.[1], ranges = (face.match(/unicode-range:([^;}]+)/)?.[1] || '').split(',').map((r) => r.trim().replace(/^U\+/i, '').split('-').map((h) => parseInt(h, 16)));
    if (url && [...used].some((c) => ranges.some(([a, b = a]) => c >= a && c <= b)) && !(await cache.match(url))) await cache.put(url, await fetch(url));
  }
}
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const total = [...APP_FILES, ...LIB_FILES].reduce((a, [, s]) => a + s, 0); let got = 0;
  const step = (s) => tell({ state: 'saving', done: (got += s) / total });
  await save(APP, APP_FILES, step); await save(LIB, LIB_FILES, step);
  await saveFont().catch(() => {}); // without it the system font is used
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (![APP, LIB, FONT].includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url), mine = url.origin === location.origin;
  if (e.request.method !== 'GET' && mine) return;
  if (!mine && !/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) { e.respondWith(Response.error()); return; } // nothing else leaves this device
  e.respondWith((async () => {
    const key = e.request.mode === 'navigate' ? './' : e.request;
    return (await caches.match(key, { ignoreSearch: mine, ignoreVary: true })) || fetch(e.request);
  })());
});
