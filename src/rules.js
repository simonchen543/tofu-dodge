// Game rules for both modes. No DOM: step(dt, input) moves time on and fills `events`.
import { clamp } from './motion.js';
import { FULL, area, centroid, clearance, cut, freshTofu } from './slice.js';

export const LIMIT = 0.8;        // how far the tofu's middle may go from the board's centre
export const LOSE_AT = 0.1;      // below this it is soup
export const RUN_SECONDS = 60;
export const CHEF_SECONDS = 40;
const DASH_GRACE = 0.09;         // the camera sees a dash a moment late; sweeps wait for it

// react/speed describe the slowest player each level must still be fair to; safe is how long a dash protects.
export const HEAT = {
  low: { name: '小火', tele: 1.2, gap: 1.22, react: 0.4, speed: 1.6, bpm: 0, safe: 0.46, aiReact: 0.198, ai: 1.34, aiDash: 0.1, duck: 1 },
  mid: { name: '中火', tele: 0.92, gap: 0.86, react: 0.36, speed: 1.85, bpm: 8, safe: 0.38, aiReact: 0.182, ai: 1.62, aiDash: 0.25, duck: 0.7 },
  high: { name: '大火', tele: 0.78, gap: 0.7, react: 0.31, speed: 2.1, bpm: 16, safe: 0.34, aiReact: 0.155, ai: 1.9, aiDash: 0.45, duck: 0.45 },
};

// Tempos are multiples of 8 so that every 7.5 s stage holds a whole number of beats.
// The first kind listed always opens the stage, to introduce it.
export const STAGES = [
  { name: '單刀', bpm: 112, tele: 1.15, gap: 1.3, kinds: ['straight'] },
  { name: '斜刀', bpm: 120, tele: 1.08, gap: 1.12, kinds: ['slant', 'slant', 'straight'] },
  { name: '雙刀', bpm: 128, tele: 1.1, gap: 1.15, kinds: ['twin', 'cross', 'slant'] },
  { name: '追刀', bpm: 136, tele: 1.3, gap: 1.2, kinds: ['track', 'track', 'twin'] },
  { name: '連切', bpm: 144, tele: 1.05, gap: 1.25, kinds: ['chain', 'chain', 'cross', 'track'] },
  { name: '橫掃', bpm: 152, tele: 1.1, gap: 1.0, kinds: ['sweep', 'slant', 'sweep', 'low', 'twin'] },
  { name: '無影刀', bpm: 160, tele: 1.12, gap: 0.95, kinds: ['ghost', 'ghost', 'ghost', 'twin', 'sweep', 'track'] },
  { name: '亂刀', bpm: 176, tele: 0.92, gap: 0.62, kinds: ['cross', 'straight', 'slant', 'twin', 'chain', 'sweep', 'low'] },
];
// With two knives the tofu is quicker still. duck: seconds of rest before it can duck again.
export const DUAL = { low: { aiReact: 0.17, duck: 0.4 }, mid: { aiReact: 0.162, duck: 0.22 }, high: { aiReact: 0.139, duck: 0.2 } };
export const CHEF_STAGES = [
  { name: '熱鍋', bpm: 120 }, { name: '下油', bpm: 135 }, { name: '快炒', bpm: 150 }, { name: '大火收汁', bpm: 165 }, { name: '起鍋', bpm: 180 },
];

const pick = (list, rng) => list[Math.floor(rng() * list.length)];

// Nearest spot where none of the lines touch the tofu, or null.
export function nearestSafe(poly, x, lines, margin = 0.02) {
  let best = null;
  for (let i = 0; i <= 80; i++) {
    const c = -LIMIT + (2 * LIMIT * i) / 80;
    if (lines.every((l) => l.sweep || clearance(poly, c, l, l.kerf || 0) > margin) &&
        (best === null || Math.abs(c - x) < Math.abs(best - x))) best = c;
  }
  return best;
}

// Can someone who needs `react` seconds and moves at `speed` get past every pending blade in turn?
export function escapable(poly, x, now, slashes, { react, speed }) {
  const N = 81, cell = (2 * LIMIT) / (N - 1);
  let spots = new Array(N).fill(false);
  spots[clamp(Math.round((x + LIMIT) / cell), 0, N - 1)] = true;
  let t = now + react;
  for (const s of slashes.filter((q) => !q.done && !q.sweep).sort((a, b) => a.hitAt - b.hitAt)) {
    const r = Math.floor((Math.max(0, s.hitAt - t) * speed) / cell);
    t = Math.max(t, s.hitAt);
    const next = new Array(N).fill(false);
    let any = false;
    for (let i = 0; i < N; i++) {
      if (clearance(poly, -LIMIT + i * cell, s, s.kerf || 0) <= 0.03) continue;
      for (let j = Math.max(0, i - r); j <= Math.min(N - 1, i + r); j++) if (spots[j]) { next[i] = any = true; break; }
    }
    if (!any) return false;
    spots = next;
  }
  return true;
}

// Lines for one attack aimed at x. `delay` counts grid steps between the blades of a chain.
export function makeAttack(kind, x, rng, poly = freshTofu()) {
  const j = (rng() - 0.5) * 0.14, s = rng() < 0.5 ? -1 : 1;
  switch (kind) {
    case 'slant': return [{ at: x + j - s * 0.06, angle: s * (0.3 + rng() * 0.35), delay: 0 }];
    case 'twin': return [
      { at: x + j - 0.13, angle: 0, delay: 0 }, { at: x + j + 0.2, angle: 0, delay: 0 }];
    case 'cross': return [
      { at: x + j - 0.18, angle: 0.45, delay: 0 }, { at: x + j + 0.18, angle: -0.45, delay: 0 }];
    case 'chain': return [-0.62, 0, 0.62].map((o, i) => ({ at: s * o + j, angle: 0, delay: i }));
    case 'low': return [{ at: x - s * (0.2 + rng() * 0.1), angle: s * 0.98, delay: 0 }];
    case 'ghost': return [{ at: x + j, angle: (rng() - 0.5) * 0.5, delay: 0, ghost: true }];
    // Follows the tofu, then locks on: moving early is wasted, moving late is fatal.
    case 'track': return [{ at: x, angle: 0, delay: 0, track: true, locked: false }];
    // Covers the whole board just above it. Only a dash gets through.
    case 'sweep': return [{ at: 0, angle: Math.PI / 2, delay: 0, sweep: true, h: Math.max(...poly.map((p) => p[1])) * 0.2 }];
    default: return [{ at: x + j, angle: 0, delay: 0 }];
  }
}

export class TofuRun {
  constructor({ heat = 'mid', rng = Math.random, seconds = RUN_SECONDS } = {}) {
    Object.assign(this, { heat: HEAT[heat], rng, seconds });
    this.t = 0; this.progress = 0; this.x = 0; this.vx = 0; this.target = 0;
    this.poly = freshTofu();
    this.left = 1;
    this.slashes = []; this.events = [];
    this.stage = -1; this.stageAt = 0; this.opened = false; this.nextAt = 1.5; this.sweepAt = -9; this.booked = null;
    this.dashAt = -9; this.dashDir = 0;
    this.over = null;
    this.stats = { dashes: 0, near: 0, hits: 0, dodged: 0, topSpeed: 0 };
  }
  get bpm() { return STAGES[Math.max(0, this.stage)].bpm + this.heat.bpm; }
  get beat() { return 60 / this.bpm; }
  get stageEnd() { return this.stageAt + this.seconds / STAGES.length; }
  get dashUntil() { return this.dashAt + this.heat.safe; }
  dash(dir) {
    if (this.over || this.t < this.dashUntil) return;
    this.dashAt = this.t; this.dashDir = dir;
    this.stats.dashes++;
    this.events.push({ type: 'dash', dir });
  }
  aim() { return this.x + centroid(this.poly)[0]; } // cuts leave it lopsided
  step(dt, { target = this.target, speed = 0 } = {}) {
    if (this.over) return;
    this.t += dt;
    this.progress = clamp(this.t / this.seconds, 0, 1);
    this.stats.topSpeed = Math.max(this.stats.topSpeed, Math.abs(speed));
    this.target = clamp(target, -1, 1) * LIMIT;
    const dashing = this.t < this.dashUntil;
    const cap = dashing ? 9 : 2.4;
    const v = clamp((this.target - this.x) * (dashing ? 26 : 16), -cap, cap);
    this.x = clamp(this.x + v * dt, -LIMIT, LIMIT);
    this.vx += (v - this.vx) * Math.min(1, dt * 18);

    const stage = Math.min(STAGES.length - 1, Math.floor(this.progress * STAGES.length));
    if (stage !== this.stage) {
      this.stage = stage; this.opened = false; this.booked = null;
      this.stageAt = this.seconds === Infinity ? 0 : (stage * this.seconds) / STAGES.length;
      this.events.push({ type: 'stage', index: stage, name: STAGES[stage].name });
      if (stage === 0) this.nextAt = Math.max(this.nextAt, 1.5);
      else this.nextAt = Math.max(this.nextAt, this.t + 0.35);
    }
    for (const s of this.slashes) if (s.track && !s.locked) {
      if (this.t >= s.lockAt) this.lock(s);
      else s.at += (this.aim() - s.at) * Math.min(1, dt * 12);
    }
    if (this.t >= this.nextAt && this.t < this.seconds - 1.1) this.attack(STAGES[stage]);

    for (const s of this.slashes) {
      if (s.done) continue;
      if (s.sweep) for (; s.warn > 0 && this.t >= s.hitAt - s.warn * this.beat; s.warn--) this.events.push({ type: 'warn', left: s.warn });
      if (this.t < s.hitAt + (s.sweep ? DASH_GRACE : 0)) continue;
      s.done = true;
      this.land(s);
      if (this.over) return;
    }
    this.slashes = this.slashes.filter((s) => this.t < s.hitAt + 0.35);
    if (this.progress >= 1) { this.over = 'win'; this.events.push({ type: 'win' }); }
  }
  // Blades land on the music's half beats.
  onGrid(t) {
    const g = this.beat / 2;
    return this.stageAt + Math.ceil((t - this.stageAt) / g - 0.25) * g;
  }
  attack(stage) {
    const g = this.beat / 2, last = (this.t - this.stageAt) / (this.stageEnd - this.stageAt || 1);
    // Each stage tightens as it goes on.
    const rush = 1 - 0.1 * clamp(last, 0, 1);
    const pending = this.slashes.filter((s) => !s.done);
    if (pending.some((s) => s.track || s.sweep)) { this.nextAt = this.t + 0.1; return; }
    let made = null, kind;
    for (let i = 0; i < 16 && !made; i++) {
      kind = this.booked || (!this.opened ? stage.kinds[0] : i < 12 ? pick(stage.kinds, this.rng) : 'straight');
      if (kind === 'sweep' && this.t - this.sweepAt < 0.9) { this.booked = null; if (!this.opened) break; continue; }
      if ((kind === 'sweep' || kind === 'track') && pending.length) {
        // These need the board to themselves: hold the next slot until the others have landed.
        this.booked = kind; this.nextAt = Math.max(...pending.map((s) => s.hitAt)) + 0.02; return;
      }
      const tele = kind === 'sweep' ? Math.max(1.15, 1.4 * this.heat.tele) : stage.tele * this.heat.tele * rush;
      const hit = this.onGrid(this.t + tele), gapSteps = Math.max(1, Math.round(0.3 / g));
      const lines = makeAttack(kind, this.aim(), this.rng, this.poly).map((l) => (
        { ...l, kerf: 0, from: this.t, hitAt: hit + l.delay * gapSteps * g, done: false }));
      if (kind === 'track') lines[0].lockAt = hit - Math.max(0.62, 0.5 * tele + 0.08);
      if (kind === 'sweep') lines[0].warn = 3;
      if (kind === 'track' || kind === 'sweep' || escapable(this.poly, this.x, this.t, [...pending, ...lines], this.heat)) made = lines;
    }
    if (!made) { this.nextAt = this.t + 0.12; return; }
    this.opened = true; this.booked = null;
    if (kind === 'sweep') this.sweepAt = made[0].hitAt;
    this.slashes.push(...made);
    this.nextAt = this.t + stage.gap * this.heat.gap * rush + (made[made.length - 1].hitAt - made[0].hitAt);
    const at = made.reduce((a, l) => a + l.at, 0) / made.length;
    this.events.push({ type: 'telegraph', kind, at, count: made.length, tele: made[0].hitAt - this.t });
  }
  lock(s) {
    s.locked = true; s.from = this.t;
    const base = this.aim();
    for (const o of [0, 0.08, -0.08, 0.16, -0.16]) {
      s.at = base + o;
      if (escapable(this.poly, this.x, this.t, this.slashes, { ...this.heat, react: this.heat.react - 0.06 })) {
        this.events.push({ type: 'lock', at: s.at }); return;
      }
    }
    s.at = base + 0.16 * Math.sign(-base || 1); // cornered: give some room instead
    this.events.push({ type: 'lock', at: s.at });
  }
  land(s) {
    const dashing = this.t - this.dashAt <= this.heat.safe + (s.sweep ? DASH_GRACE : 0);
    const gap = clearance(this.poly, this.x, s, s.kerf);
    this.events.push({ type: 'strike', slash: s });
    if (gap > 0) {
      this.stats.dodged++;
      if (gap < 0.05) { this.stats.near++; this.events.push({ type: 'near', at: this.x }); }
      return;
    }
    if (dashing) {
      this.stats.dodged++;
      this.events.push({ type: 'phased', sweep: !!s.sweep });
      return;
    }
    const r = cut(this.poly, this.x, s, s.kerf);
    this.poly = r.kept; this.left = area(r.kept) / FULL;
    this.stats.hits++;
    this.events.push({ type: 'cut', lost: r.lost, x: this.x, left: this.left, slash: s });
    if (this.left < LOSE_AT) { this.over = 'lose'; this.events.push({ type: 'lose' }); }
  }
}

// How the three kinds of slash compare. Tuned with test/balance.mjs so that none of them is the obvious choice.
export const KNIFE = {
  slice: 0.13,          // share of the height a level slash takes off
  reach: [0.05, 0.34],  // how far a level slash goes: behind where it started, and ahead
  carry: 0.2,           // a tilted slash cuts this far past where it started, not right at it
  thin: 0.7,            // how much less a tilted blade crushes than an upright one
  tell: 0.88,           // tilted slashes are seen coming this much sooner
  cross: 0.02,          // extra width lost when two knives meet
};
// Where a slash goes. move: the way the hand went (0 = down, + = right).
// Chops split the tofu where you aim. Level slashes reach further to that side but only take a slice off the top.
export function path(aim, move, top) {
  const flat = clamp((Math.abs(move) - 0.95) / 0.35, 0, 1), way = Math.sign(move), from = clamp(aim, -1, 1) * 0.95, at = from + KNIFE.carry * Math.sin(move);
  const mix = (a, b) => a + (b - a) * flat, h = mix(Math.min(0.22, top * 0.45), top * (1 - KNIFE.slice)), angle = -move; // hand going down-right leaves a "\\"
  const reach = flat ? [from - (way > 0 ? mix(0.8, KNIFE.reach[0]) : mix(0.8, KNIFE.reach[1])), from + (way > 0 ? mix(0.8, KNIFE.reach[1]) : mix(0.8, KNIFE.reach[0]))] : null;
  // The part of the line worth drawing: from the board up, or from end to end.
  const u = [Math.sin(angle), Math.cos(angle)]; let lo = u[1] > 0.05 ? -h / u[1] : -9, hi = 1;
  if (reach) { const [p, q] = [(reach[0] - at) / u[0], (reach[1] - at) / u[0]]; lo = Math.max(lo, Math.min(p, q)); hi = Math.min(hi, Math.max(p, q)); }
  const foot = h + u[1] * lo < 0.01 ? at + u[0] * lo : null;
  return { at, h, angle, flat, reach, foot, seg: [at + u[0] * lo, h + u[1] * lo, at + u[0] * hi, h + u[1] * hi] };
}

export class ChefRun {
  constructor({ heat = 'mid', rng = Math.random, seconds = CHEF_SECONDS, knives = 1 } = {}) {
    Object.assign(this, { heat: { ...HEAT[heat] }, rng, seconds, knives });
    if (knives === 2) Object.assign(this.heat, DUAL[heat]);
    this.t = 0; this.progress = 0; this.x = 0; this.vx = 0;
    this.poly = freshTofu(); this.left = 1;
    this.slashes = []; this.events = [];
    this.stage = -1; this.stageAt = 0;
    this.wander = 0; this.wanderAt = 0;
    this.readyAt = [0, 0]; this.queued = [null, null]; this.lastCut = { hand: -1, t: -9 };
    this.aiDashAt = 2; this.dashUntil = -1; this.duckAt = 0; this.duckUntil = -1;
    this.aim = 0; this.over = null;
    this.stats = { swings: 0, hits: 0, topSpeed: 0, best: 0, crosses: 0 };
  }
  get bpm() { return CHEF_STAGES[Math.max(0, this.stage)].bpm + (this.heat.bpm / 8) * 7.5; }
  get beat() { return 60 / this.bpm; }
  get stageEnd() { return this.stageAt + this.seconds / CHEF_STAGES.length; }
  get ready() { return this.canSwing(0); }
  get ducking() { return this.t < this.duckUntil; }
  canSwing(hand) { return !this.over && this.t >= this.readyAt[hand]; }
  get top() { return Math.max(0.05, ...this.poly.map((p) => p[1])); }
  // Less tofu is lighter tofu, and it panics as it gets closer.
  get panic() { return 1 + 0.22 * (1 - this.left) + 0.12 * this.progress; }
  // power 0..1 from how fast the hand was, angle: which way it went, hand: which knife.
  swing({ aim, angle = 0, power = 0.4, speed = 0, hand = 0 }) {
    if (this.over) return false;
    // A little early: hold it for a moment rather than swallow it.
    if (!this.canSwing(hand)) { this.queued[hand] = { aim, angle, power, speed, hand, until: this.t + 0.3 }; return true; }
    const s = { aim, hand, from: this.t, done: false };
    this.shape(s, power, angle);
    s.seenAt = this.t + this.heat.aiReact * (0.8 + this.rng() * 0.5) * (Math.abs(angle) > 0.45 ? KNIFE.tell : 1);
    s.willDash = this.rng() < this.heat.aiDash;
    this.slashes.push(s);
    this.readyAt[hand] = this.t + 0.2;
    this.stats.swings++;
    this.stats.topSpeed = Math.max(this.stats.topSpeed, speed);
    this.events.push({ type: 'swing', power, at: s.at, slash: s, hand, move: angle });
    return true;
  }
  // Harder swings arrive sooner and take a thicker slice with them.
  shape(s, power, angle) {
    Object.assign(s, path(s.aim, angle, this.top), { power, move: angle });
    Object.assign(s, { kerf: (0.015 + 0.1 * power) * (1 - KNIFE.thin * Math.min(1, Math.abs(angle) / 0.7)),
      hitAt: Math.max(this.t + 0.03, s.from + (0.34 - 0.18 * power) * (1 - 0.3 * this.progress)) });
  }
  // The hand was still speeding up, or settling into its direction, when the blade was released: let that count.
  boost({ power, angle, speed = 0, hand = 0 }) {
    const q = this.queued[hand], s = q || this.slashes.filter((c) => c.hand === hand).pop();
    this.stats.topSpeed = Math.max(this.stats.topSpeed, speed);
    if (!s || s.done) return;
    power = Math.max(power, s.power);
    if (q) Object.assign(q, { power, angle }); else this.shape(s, power, angle);
  }
  step(dt, { aim = this.aim } = {}) {
    if (this.over) return;
    this.t += dt; this.aim = aim;
    this.progress = clamp(this.t / this.seconds, 0, 1);
    for (const hand of [0, 1]) { const q = this.queued[hand]; if (q && this.canSwing(hand)) { this.queued[hand] = null; if (this.t <= q.until) this.swing(q); } }
    const stage = Math.min(CHEF_STAGES.length - 1, Math.floor(this.progress * CHEF_STAGES.length));
    if (stage !== this.stage) {
      this.stage = stage; this.stageAt = this.seconds === Infinity ? 0 : (stage * this.seconds) / CHEF_STAGES.length;
      this.events.push({ type: 'stage', index: stage, name: CHEF_STAGES[stage].name });
    }

    const pace = this.heat.ai * this.panic;
    if (this.t >= this.wanderAt) {
      // Shuffle a little, then stand still for a beat: that beat is the player's chance.
      const hop = (0.25 + this.rng() * 0.45) * (this.rng() < 0.5 ? -1 : 1);
      this.wander = Math.abs(this.x + hop) > LIMIT ? this.x - hop : this.x + hop;
      this.wanderAt = this.t + Math.abs(hop) / (pace * 0.6) + (0.42 + this.rng() * 0.6) / this.panic;
    }
    let goal = this.wander, cap = pace * 0.6;
    const seen = this.slashes.filter((s) => !s.done && this.t >= s.seenAt);
    // Level slashes are ducked rather than outrun, but a ducking tofu cannot run.
    const level = seen.find((s) => s.flat > 0.5 && clearance(this.poly, this.x, s, s.kerf) < 0);
    if (level && !this.ducking && this.t >= this.duckAt) {
      this.duckUntil = level.hitAt + 0.14; this.duckAt = this.duckUntil + this.heat.duck * (0.4 + this.rng() * 1.2); this.events.push({ type: 'duck', x: this.x });
    }
    if (this.ducking) { goal = this.x; cap = 0; } else if (seen.length) {
      const safe = nearestSafe(this.poly, this.x, seen, 0.03);
      goal = safe === null ? this.x : safe;
      cap = pace;
      if (seen[0].willDash && this.t >= this.aiDashAt && Math.abs(goal - this.x) > 0.05) {
        this.aiDashAt = this.t + 3; this.dashUntil = this.t + 0.2;
        this.events.push({ type: 'dash', dir: Math.sign(goal - this.x) });
      }
    }
    if (this.t < this.dashUntil && !this.ducking) cap = 6;
    const v = clamp((goal - this.x) * 14, -cap, cap);
    this.x = clamp(this.x + v * dt, -LIMIT, LIMIT);
    this.vx += (v - this.vx) * Math.min(1, dt * 14);

    for (const s of this.slashes) {
      if (s.done || this.t < s.hitAt) continue;
      s.done = true;
      if (s.flat) Object.assign(s, path(s.aim, s.move, this.top)); // the tofu may have got shorter since
      // Two knives meeting in the tofu take more with them.
      const cross = this.lastCut.hand === 1 - s.hand && this.t - this.lastCut.t < 0.25;
      this.events.push({ type: 'strike', slash: s });
      const under = s.flat > 0.5 && this.ducking;
      const r = under ? { touched: false } : cut(this.poly, this.x, s, s.kerf + (cross ? KNIFE.cross : 0));
      if (!r.touched) {
        this.events.push({ type: under ? 'ducked' : 'miss', at: s.at, x: this.x, slash: s });
        continue;
      }
      const before = this.left;
      this.poly = r.kept; this.left = r.kept.length ? area(r.kept) / FULL : 0;
      this.stats.hits++; this.lastCut = cross ? { hand: -1, t: -9 } : { hand: s.hand, t: this.t };
      if (cross) { this.stats.crosses++; this.events.push({ type: 'cross', x: this.x }); }
      this.stats.best = Math.max(this.stats.best, before - this.left);
      this.events.push({ type: 'cut', lost: r.lost, x: this.x, left: this.left, slash: s });
      if (this.left < LOSE_AT) { this.over = 'win'; this.events.push({ type: 'win' }); return; }
    }
    this.slashes = this.slashes.filter((s) => this.t < s.hitAt + 0.35);
    if (this.progress >= 1) { this.over = 'lose'; this.events.push({ type: 'lose' }); }
  }
}
