// Keeps a copy of the game on this device, so it opens without a network.
export const local = ['localhost', '127.0.0.1'].includes(location.hostname); // started from the computer itself: already offline
export const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// report({state: 'saving' | 'ready' | 'failed' | 'none', done: 0..1})
export async function keepOffline(report) {
  if (local || !('serviceWorker' in navigator)) { report({ state: 'none' }); return; }
  navigator.serviceWorker.addEventListener('message', ({ data }) => { if (data?.offline) report(data.offline); });
  try {
    const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    navigator.storage?.persist?.().catch(() => {});
    if (reg.active) { report({ state: 'ready', done: 1 }); return; }
    const w = reg.installing || reg.waiting; report({ state: 'saving', done: 0 });
    w?.addEventListener('statechange', () => { if (w.state === 'activated') report({ state: 'ready', done: 1 }); else if (w.state === 'redundant') report({ state: 'failed' }); });
  } catch (e) { console.warn('Offline copy not available.', e); report({ state: 'failed' }); }
}
