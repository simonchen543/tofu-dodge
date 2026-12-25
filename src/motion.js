// Pure motion maths: camera samples in, centimetres and gestures out. No DOM.

// Average adult sizes, used to turn pixels into rough centimetres so that
// sitting nearer or farther from the camera feels the same.
export const FACE_CM = 15;
export const PALM_CM = 9.5;

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class OneEuro {
  constructor({ minCutoff = 2, beta = 0.08, dCutoff = 2 } = {}) {
    Object.assign(this, { minCutoff, beta, dCutoff });
    this.reset();
  }
  reset() { this.x = null; this.dx = 0; this.t = 0; }
  filter(x, t) {
    if (this.x === null) { this.x = x; this.t = t; return x; }
    const dt = Math.max(1e-3, t - this.t);
    const a = (fc) => 1 / (1 + 1 / (2 * Math.PI * fc * dt));
    const d = a(this.dCutoff);
    this.dx += d * ((x - this.x) / dt - this.dx);
    this.x += a(this.minCutoff + this.beta * Math.abs(this.dx)) * (x - this.x);
    this.t = t;
    return this.x;
  }
}

// Least-squares slope over a short window: steadier than frame differences.
export function slope(samples, key) {
  const n = samples.length;
  if (n < 2) return 0;
  let st = 0, sv = 0;
  for (const s of samples) { st += s.t; sv += s[key]; }
  const mt = st / n, mv = sv / n;
  let num = 0, den = 0;
  for (const s of samples) { num += (s.t - mt) * (s[key] - mv); den += (s.t - mt) ** 2; }
  return den > 1e-9 ? num / den : 0;
}

// Collects a steady pose. Moving too much restarts the count.
export class Calibrator {
  constructor({ seconds = 1.8, spreadCm = 2.5, unitCm = FACE_CM } = {}) {
    Object.assign(this, { seconds, spreadCm, unitCm });
    this.samples = [];
  }
  push(s) {
    if (!s) { this.samples = []; return { progress: 0, moving: false, result: null }; }
    this.samples.push(s);
    const mean = (k) => this.samples.reduce((a, b) => a + b[k], 0) / this.samples.length;
    const cm = this.unitCm / mean('size');
    const xs = this.samples.map((p) => p.x);
    const spread = (Math.max(...xs) - Math.min(...xs)) * cm;
    if (spread > this.spreadCm) {
      this.samples = [s];
      return { progress: 0, moving: true, result: null };
    }
    const held = s.t - this.samples[0].t;
    const done = held >= this.seconds && this.samples.length >= 8;
    return {
      progress: clamp(held / this.seconds, 0, 1),
      moving: false,
      result: done ? { x: mean('x'), y: mean('y'), size: mean('size') } : null,
    };
  }
}

// Head: side-to-side position plus a "dash" when it moves fast enough.
export class HeadMotion {
  constructor({ rangeCm = 11, sensitivity = 1, dashSpeed = 55, cooldown = 1.1 } = {}) {
    Object.assign(this, { rangeCm, sensitivity, dashSpeed, cooldown });
    this.center = 0; this.size = 1;
    this.reset();
  }
  reset() {
    this.filter = new OneEuro();
    this.window = [];
    this.armed = true;
    this.lastDash = -Infinity;
    this.state = { pos: 0, cm: 0, speed: 0, dash: 0 };
  }
  calibrate({ x, size }) { this.center = x; this.size = size; this.reset(); }
  // s: {x, size, t}; x grows toward the player's own right, t in seconds.
  push(s) {
    if (!s) { this.window = []; this.state = { ...this.state, speed: 0, dash: 0 }; return this.state; }
    const last = this.window[this.window.length - 1];
    if (last && s.t - last.t > 0.25) { this.window = []; this.filter.reset(); }
    this.size += 0.05 * (s.size - this.size);
    const raw = (s.x - this.center) * (FACE_CM / this.size);
    this.window.push({ t: s.t, v: raw });
    while (this.window.length > 2 && s.t - this.window[0].t > 0.11) this.window.shift();
    const speed = this.window.length >= 3 ? slope(this.window, 'v') : 0;
    const cm = this.filter.filter(raw, s.t);
    let dash = 0;
    if (Math.abs(speed) < this.dashSpeed * 0.55) this.armed = true;
    if (this.armed && Math.abs(speed) >= this.dashSpeed && s.t - this.lastDash >= this.cooldown) {
      dash = Math.sign(speed);
      this.armed = false;
      this.lastDash = s.t;
    }
    // A small look-ahead hides part of the camera delay.
    const pos = clamp(((cm + speed * 0.03) * this.sensitivity) / this.rangeCm, -1.1, 1.1);
    this.state = { pos, cm, speed, dash };
    return this.state;
  }
}

// Fills the gaps between camera samples so that what is drawn moves on every frame.
export class Follow {
  constructor(stiff = 38) { this.stiff = stiff; this.x = this.v = this.t = this.out = 0; }
  sample(x, v, t) { this.x = x; this.v = v; this.t = t; }
  jump(x) { this.x = this.out = x; this.v = 0; }
  step(dt, now) {
    // Aim a little ahead along the last known speed; the lead cancels the smoothing's own delay.
    const goal = this.x + this.v * (clamp(now - this.t, 0, 0.05) + 1 / this.stiff);
    this.out += (goal - this.out) * (1 - Math.exp(-dt * this.stiff));
    return this.out;
  }
}

// How much faster than a plain chop a move toward `dir` must be (0 = down, + = right, radians).
// Sideways is also how you aim, so it needs more; lifting the hand is never a slash.
const effort = (dir) => { const d = Math.abs(dir); return d <= 0.9 ? 1 : d <= 1.92 ? 1 + 0.55 * Math.min(1, (d - 0.9) / 0.6) : Infinity; };
// Direction from one point to another; too short a move says nothing, so use the momentary one instead.
const heading = (from, to, momentary) => { const x = to.x - from.x, y = to.y - from.y, d = Math.atan2(x, y); return Math.hypot(x, y) > 1.5 && effort(d) < 9 ? d : momentary; };
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

// Hand: where it hovers is the aim, a fast move down, sideways or anything between is a slash.
export class HandMotion {
  constructor({ rangeCm = 20, sensitivity = 1, swingSpeed = 90, fullSpeed = 310 } = {}) {
    Object.assign(this, { rangeCm, sensitivity, swingSpeed, fullSpeed });
    this.center = 0; this.size = 1;
    this.reset();
  }
  reset() {
    this.filter = new OneEuro({ minCutoff: 2.4, beta: 0.05 });
    this.window = []; this.trail = [];
    this.phase = 'ready';
    this.stroke = null; this.lastDir = 0;
    this.since = -Infinity;
    this.aim = 0;
    this.last = null; this.gone = null; this.restY = null;
    this.state = { aim: 0, aimV: 0, drop: 0, speed: 0, force: 0, swing: null, boost: null, visible: false };
  }
  calibrate({ x, size }) { this.center = x; this.size = size; this.reset(); }
  // The slash as known so far: where it started, which way it goes, its fastest moment.
  slash() {
    const { aim, dir, speed, floor } = this.stroke;
    return { aim, speed, angle: clamp(dir, -Math.PI / 2, Math.PI / 2),
      power: clamp(Math.max(floor, (speed / effort(dir) - this.swingSpeed) / (this.fullSpeed - this.swingSpeed)), 0, 1) };
  }
  begin(t, from, dir, speed, floor = 0) { this.phase = 'swing'; this.since = t; this.stroke = { aim: from.aim, x: from.x, y: from.y, dir, speed, floor }; return this.slash(); }
  rest(t) { this.phase = 'recover'; this.since = t; this.lastDir = this.stroke.dir; this.stroke = null; }
  // Where the hand was before this move got fast: walk back while it was quick and heading the same way.
  origin(dir) {
    const T = this.trail; let i = T.length - 1;
    while (i > 0 && T[T.length - 1].t - T[i - 1].t < 0.26 && T[i].fast > this.swingSpeed * 0.7 && turn(T[i].dir, dir) < 1) i--;
    return T[i];
  }
  push(s, now = s?.t) {
    if (!s) return this.vanish(now);
    const prev = this.window[this.window.length - 1];
    // A long silence (detection fell behind) is treated like losing sight of the hand.
    if (prev && s.t - prev.t > 0.2) { if (this.phase === 'swing') this.rest(prev.t); else if (this.phase === 'ready') this.gone = { x: prev.x, y: prev.y, t: prev.t, aim: this.aim }; this.window = []; this.trail = []; this.filter.reset(); }
    // The palm looks shorter when it tilts, so only let the scale drift slowly.
    this.size += 0.02 * (Math.max(s.size, this.size * 0.8) - this.size);
    const cm = PALM_CM / this.size, x = (s.x - this.center) * cm, y = s.y * cm, k = this.sensitivity / this.rangeCm;
    let swing = this.gone ? this.reappear(x, y, s.t) : null, boost = null;

    const before = this.window[this.window.length - 1];
    this.window.push({ t: s.t, x, y });
    while (this.window.length > 2 && s.t - this.window[0].t > 0.085) this.window.shift();
    const ok = this.window.length >= 2, vx = ok ? slope(this.window, 'x') : 0, vy = ok ? slope(this.window, 'y') : 0;
    const speed = Math.hypot(vx, vy), gap = before ? Math.max(1e-3, s.t - before.t) : 1;
    const ix = before ? (x - before.x) / gap : 0, iy = before ? (y - before.y) / gap : 0, fast = Math.hypot(ix, iy), dir = Math.atan2(ix, iy);
    this.aim = clamp(this.filter.filter(x, s.t) * k, -1, 1);
    this.trail.push({ t: s.t, x, y, aim: this.aim, fast, dir }); if (this.trail.length > 24) this.trail.shift();

    // Two readings: the last step alone is quick to react, the average over a few frames is steady.
    const steady = speed / effort(Math.atan2(vx, vy)), sudden = (fast / effort(dir)) * 0.85, force = Math.max(steady, sudden);
    const agree = ix * vx + iy * vy > 0;
    if (this.phase === 'recover' && s.t - this.since > 0.1 && (Math.max(speed, fast) < this.swingSpeed * 0.5 || turn(dir, this.lastDir) > 1.75)) this.phase = 'ready';
    if (this.phase === 'ready' && !swing && (steady >= this.swingSpeed || (sudden >= this.swingSpeed && (agree || fast > this.swingSpeed * 1.5)))) {
      // Release the blade the moment the hand gets fast; the rest of the move only refines it.
      const from = this.origin(dir), way = heading(from, { x, y }, effort(dir) < 9 ? dir : Math.atan2(vx, vy));
      if (effort(way) < 9) swing = this.begin(s.t, from, way, Math.max(speed, fast * 0.85));
    } else if (this.phase === 'swing') {
      const q = this.stroke, way = Math.atan2(x - q.x, y - q.y), far = Math.hypot(x - q.x, y - q.y) > 5;
      if (fast > this.swingSpeed * 0.5 && far && effort(way) < 9 && turn(way, q.dir) < 0.9) q.dir = way;
      const slowing = speed < q.speed * 0.7 && fast < q.speed * 0.7;
      q.speed = Math.max(q.speed, speed); boost = this.slash();
      if (slowing || s.t - this.since >= 0.12) this.rest(s.t);
    }
    // Height of the drawn blade: how far the hand is below where it usually hovers.
    if (this.restY === null) this.restY = y;
    this.restY += (y - this.restY) * (y < this.restY ? 0.35 : speed < 25 ? 0.03 : 0);
    this.last = { x, y, t: s.t, fast, dir };
    this.state = { aim: this.aim, aimV: Math.abs(this.aim) < 1 ? vx * k : 0, drop: clamp((y - this.restY) / 22, 0, 1), speed, force: Number.isFinite(force) ? force : 0, swing, boost, visible: true };
    return this.state;
  }
  // Fast hands blur until the detector loses them, so vanishing is itself a sign of speed.
  vanish(now) {
    let swing = null, boost = null; const l = this.last;
    if (this.phase === 'swing') { this.stroke.floor = 0.55; boost = this.slash(); this.rest(now); }
    else if (this.phase === 'ready' && l) {
      if (l.fast / effort(l.dir) > this.swingSpeed * (effort(l.dir) > 1 ? 0.75 : 0.6)) {
        const from = this.origin(l.dir);
        swing = this.begin(now, from, heading(from, l, l.dir), l.fast, 0.55); this.rest(now);
      } else this.gone = { x: l.x, y: l.y, t: l.t, aim: this.aim }; // decide once it shows up again
    }
    this.window = []; this.trail = []; this.last = null; this.filter.reset();
    this.state = { ...this.state, aimV: 0, speed: 0, force: 0, swing, boost, visible: false };
    return this.state;
  }
  reappear(x, y, t) {
    const g = this.gone, dx = x - g.x, dy = y - g.y, gap = t - g.t, dir = Math.atan2(dx, dy), len = Math.hypot(dx, dy), e = effort(dir); this.gone = null;
    // Downward moves are swings by nature; sideways ones must also have been quick, or it was only aiming.
    if (this.phase !== 'ready' || gap > 0.6 || len < 9 * e || (e > 1 && len / gap < this.swingSpeed * 0.85)) return null;
    const c = this.begin(t, g, dir, len / gap, clamp(0.5 + (len - 9) / 50, 0, 0.9)); this.rest(t); return c;
  }
}

// Tells two hands apart from frame to frame: whoever is closest to where a hand was last seen is that hand.
export class TwoHands {
  constructor() { this.calibrate({ x: 320, size: 100 }); }
  // labels: what the model called the left and the right hand while they were held apart.
  calibrate({ x, size, labels = [] }) { this.center = x; this.size = size; this.seen = [null, null]; this.labels = labels[0] && labels[1] && labels[0] !== labels[1] ? labels : null; }
  split(list, t) {
    const seen = this.seen.map((h) => (h && t - h.t < 0.6 ? h : null)), palm = this.size;
    // Cost of calling sample s hand i: distance to where it should be by now, else being on the wrong side.
    const cost = (s, i) => {
      const name = this.labels && s.label && s.label !== this.labels[i] ? palm * 2.2 : 0;
      const h = seen[i]; if (!h) return name + palm * 1.5 + Math.max(0, (i ? this.center - s.x : s.x - this.center)) * 2;
      const dt = Math.min(0.1, t - h.t); return name + Math.hypot(s.x - h.x - h.vx * dt, s.y - h.y - h.vy * dt);
    };
    const [a, b] = list; let out = [null, null];
    if (a && b) out = cost(a, 0) + cost(b, 1) <= cost(b, 0) + cost(a, 1) ? [a, b] : [b, a];
    else if (a) out = cost(a, 0) <= cost(a, 1) ? [a, null] : [null, a];
    out.forEach((s, i) => { if (!s) return; const h = seen[i], dt = h ? Math.max(1e-3, t - h.t) : 1; this.seen[i] = { x: s.x, y: s.y, t, vx: h ? (s.x - h.x) / dt : 0, vy: h ? (s.y - h.y) / dt : 0 }; });
    return out;
  }
}
