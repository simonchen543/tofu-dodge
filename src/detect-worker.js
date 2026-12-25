// Runs detection off the main thread so that drawing never waits for it.
// A classic (non-module) worker, because the library loads its runtime with importScripts.

// The page's rules against outside connections do not reach into a worker on every host, so repeat them here:
// the library would otherwise report usage statistics to its maker.
{
  const mine = (u) => new URL(u?.url || u, location.href).origin === location.origin, ask = self.fetch, open = XMLHttpRequest.prototype.open, load = self.importScripts;
  self.fetch = (u, o) => (mine(u) ? ask.call(self, u, o) : Promise.reject(new TypeError('outside connections are off')));
  XMLHttpRequest.prototype.open = function (method, u, ...rest) { if (!mine(u)) throw new TypeError('outside connections are off'); return open.call(this, method, u, ...rest); };
  self.importScripts = (...u) => { if (!u.every(mine)) throw new TypeError('outside connections are off'); return load.apply(self, u); };
}
const models = {};
let lib, files, tools;
self.onmessage = async ({ data: m }) => {
  if (m.type === 'load') {
    try {
      tools ??= await import('./landmarks.js');
      lib ??= await import(m.base + 'mediapipe/vision_bundle.mjs');
      files ??= await lib.FilesetResolver.forVisionTasks(m.base + 'mediapipe/wasm');
      models[m.mode] ??= await tools.makeModel(lib, files, m.base, m.mode, m.prefer);
      self.postMessage({ type: 'ready' });
    } catch (e) { self.postMessage({ type: 'failed', message: String(e?.stack || e) }); }
  } else if (m.type === 'frame') {
    const t0 = performance.now(); let sample = null, error = null;
    try { sample = models[m.mode](m.image, m.w, m.h, m.ms); } catch (e) { error = String(e); }
    m.image.close();
    self.postMessage({ type: 'sample', sample, error, ms: m.ms, turn: m.turn, cost: performance.now() - t0 });
  }
};
