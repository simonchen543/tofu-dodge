// Camera + on-device detection. Calls onSample({x, y, size, t} | null, seconds) once per analysed frame.
// Frames never leave this page.
import { makeModel } from './landmarks.js';
const BASE = new URL('../vendor/', import.meta.url).href;

export class CameraError extends Error { constructor(kind, cause) { super(kind); this.kind = kind; this.cause = cause; } }

export class Tracker {
  constructor(video) { this.video = video; this.local = {}; this.onSample = () => {}; this.on = false; this.mode = 'face'; this.last = null; this.turn = 0; this.prefer = 'GPU'; this.fails = 0; }

  async open() {
    if (this.stream?.active) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new CameraError('unsupported');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
      });
    } catch (e) {
      const kind = { NotAllowedError: 'denied', SecurityError: 'denied', NotFoundError: 'missing', OverconstrainedError: 'missing', NotReadableError: 'busy' }[e.name] || 'failed';
      throw new CameraError(kind, e);
    }
    const track = this.stream.getVideoTracks()[0];
    track.addEventListener('ended', () => { if (this.stream?.getVideoTracks()[0] === track) { this.last = null; this.onSample(null, performance.now() / 1000); } });
    this.video.srcObject = this.stream;
    await this.video.play();
  }

  // Phones stop the camera when the game goes to the background.
  async wake() {
    if (!this.stream) return;
    if (!this.stream.active || this.stream.getVideoTracks()[0]?.readyState === 'ended') { this.stream = null; await this.open(); }
    else if (this.video.paused) await this.video.play();
  }
  // Detection keeps failing or never answers: background -> main thread -> without the graphics chip.
  async stepDown() {
    if (this.moving) return; this.moving = true; this.fails = 0; this.busy = false;
    console.warn('Detection failed, trying a simpler way.');
    if (this.worker) { this.worker.terminate(); this.worker = null; this.noWorker = true; } else if (this.prefer === 'GPU') { this.prefer = 'CPU'; this.local = {}; } else { this.moving = false; return; }
    try { await this.load(this.mode); } catch (e) { console.error(e); }
    this.moving = false;
  }

  async load(mode) {
    this.mode = mode;
    if (!this.noWorker) {
      try { await this.loadWorker(mode); return; } catch (e) { console.warn('Detection worker unavailable, using the main thread.', e); this.worker?.terminate(); this.worker = null; this.noWorker = true; }
    }
    if (this.local[mode]) return;
    try {
      this.lib ??= await import(BASE + 'mediapipe/vision_bundle.mjs');
      this.files ??= await this.lib.FilesetResolver.forVisionTasks(BASE + 'mediapipe/wasm');
      this.local[mode] = await makeModel(this.lib, this.files, BASE, mode, this.prefer);
    } catch (e) { throw new CameraError('model', e); }
  }
  loadWorker(mode) {
    return new Promise((ok, no) => {
      if (typeof createImageBitmap !== 'function') { no(new Error('no createImageBitmap')); return; }
      this.worker ??= new Worker(new URL('./detect-worker.js', import.meta.url));
      this.worker.onerror = (e) => no(new Error(e.message || 'worker error'));
      this.worker.onmessage = ({ data: m }) => {
        if (m.type === 'ready') ok(); else if (m.type === 'failed') no(new Error(m.message)); else this.received(m);
      };
      this.worker.postMessage({ type: 'load', mode, base: BASE, prefer: this.prefer });
    });
  }

  start() {
    if (this.on) return;
    this.on = true; this.turn++; this.stamp = 0; this.seen = -1; this.busy = false; this.waiting = 0;
    const v = this.video, rvfc = 'requestVideoFrameCallback' in v, turn = this.turn;
    const tick = (now, meta) => {
      if (!this.on || turn !== this.turn) return;
      if (rvfc) v.requestVideoFrameCallback(tick); else requestAnimationFrame(tick);
      if (v.readyState < 2 || (!rvfc && v.currentTime === this.seen)) return;
      this.seen = v.currentTime;
      // Capture time gives truer speeds than the time we happened to look.
      const ms = Math.max(this.stamp + 1, meta?.captureTime ?? performance.now());
      this.stamp = ms;
      if (this.moving) return;
      if (this.worker) { if (!this.busy) this.send(ms); else { this.waiting = ms; if (performance.now() - this.sentAt > 8000) this.stepDown(); } return; }
      const t0 = performance.now(); let s = null;
      try { s = this.local[this.mode](v, v.videoWidth, v.videoHeight, ms); this.fails = 0; } catch (e) { console.error(e); if (++this.fails >= 3) this.stepDown(); }
      this.deliver(s, ms, performance.now() - t0);
    };
    if (rvfc) v.requestVideoFrameCallback(tick); else requestAnimationFrame(tick);
  }
  // One frame in flight at a time; if more arrive meanwhile only the newest is worth analysing.
  send(ms) {
    const v = this.video, turn = this.turn; this.busy = true; this.waiting = 0; this.sentAt = performance.now();
    createImageBitmap(v).then((image) => {
      if (!this.worker || turn !== this.turn) { image.close(); return; }
      this.worker.postMessage({ type: 'frame', image, w: v.videoWidth, h: v.videoHeight, ms, mode: this.mode, turn }, [image]);
    }).catch(() => { this.busy = false; });
  }
  received(m) {
    if (!this.on || m.turn !== this.turn) return;
    this.busy = false;
    if (m.error) { console.error(m.error); if (++this.fails >= 3) { this.stepDown(); return; } } else this.fails = 0;
    if (this.waiting) this.send(this.waiting);
    this.deliver(m.sample, m.ms, m.cost);
  }
  deliver(s, ms, cost) { this.cost = cost; this.age = performance.now() - ms; this.last = s; this.onSample(s, ms / 1000); }
  stop() { this.on = false; this.turn++; this.last = null; }
  close() { this.stop(); this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.video.srcObject = null; }
}
