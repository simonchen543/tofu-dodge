// Not a test: prints how sloppy, human-like players fare, for tuning.
import { TofuRun, ChefRun, nearestSafe, LIMIT, HEAT } from '../src/rules.js';
const seeded = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
function tofu(heat, react, err, seed) {
  const g = new TofuRun({ heat, rng: seeded(seed) }), r = seeded(seed + 77);
  let goal = 0, head = 0, planned = new Set(); const when = new Map();
  while (!g.over) {
    const seen = g.slashes.filter((s) => !s.done && !(s.track && !s.locked) && g.t - s.from >= react);
    const fresh = seen.filter((s) => !planned.has(s));
    if (fresh.length) { fresh.forEach((s) => planned.add(s)); const s = nearestSafe(g.poly, g.x, seen, 0.06); if (s !== null) goal = s / LIMIT + (r() + r() - 1) * err; }
    // Dashes are timed by ear: off by a little for good players, by a lot for new ones.
    for (const s of g.slashes) if (s.sweep && !s.done) { if (!when.has(s)) when.set(s, s.hitAt - 0.13 + (r() + r() + r() - 1.5) * err * 2.2); if (g.t >= when.get(s) && g.t - g.dashAt > 1.1) { g.dash(1); when.set(s, Infinity); } }
    head += Math.max(-2.6 / 60, Math.min(2.6 / 60, goal - head)); // heads take time to move
    g.step(1 / 60, { target: head });
  }
  return g;
}
// style: which way they slash. With two knives each hand keeps its own rhythm, or both go at once ('cross').
export function chef(heat, power, spread, every, seed, style = 'mix', knives = 1) {
  const r = seeded(seed + 1000), g = new ChefRun({ heat, knives, rng: seeded(seed) }), next = [1.2, style === 'cross' ? 1.2 : 1.2 + every / 2], seen = [];
  const both = knives === 2 ? every * 1.25 : every; // two hands are harder to keep going than one
  while (!g.over) {
    seen.push(g.x); // the arm and the camera take about 0.22 s
    for (let h = 0; h < knives; h++) if (g.t >= next[h] && g.canSwing(h)) {
      const kind = style === 'mix' ? ['down', 'slant', 'level'][Math.floor(r() * 3)] : style === 'cross' ? 'slant' : style, way = knives === 2 ? (h ? -1 : 1) : r() < 0.5 ? -1 : 1;
      const angle = kind === 'down' ? (r() - 0.5) * 0.5 : way * (kind === 'slant' ? 0.6 + r() * 0.3 : 1.35 + r() * 0.2);
      const lead = kind === 'down' ? 0 : -way * 0.15; // tilted slashes start a little to one side
      g.swing({ hand: h, aim: ((seen[seen.length - 13] ?? 0) + lead + (r() + r() - 1) * spread) / 0.95, angle, power: Math.max(0, Math.min(1, power + (r() - 0.5) * 0.4)) }); next[h] = g.t + both;
    }
    g.step(1 / 60, {});
  }
  return g;
}
const N = 60, runs = (f) => Array.from({ length: N }, (_, i) => f(i + 1));
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
if (process.argv[1]?.endsWith('balance.mjs')) report(process.argv[2]);
function report(only) {
  if (only !== 'chef') for (const h of Object.keys(HEAT)) for (const [n, re, er] of [['good', 0.45, 0.12], ['average', 0.55, 0.22], ['new', 0.65, 0.32]]) {
    const g = runs((s) => tofu(h, re, er, s)), w = g.filter((x) => x.over === 'win');
    console.log(`tofu ${h.padEnd(4)} ${n.padEnd(8)} win ${(w.length / N * 100).toFixed(0).padStart(3)}%  left when won ${(w.length ? mean(w.map((x) => x.left)) * 100 : 0).toFixed(0)}%  hits ${mean(g.map((x) => x.stats.hits)).toFixed(1)}`);
  }
  if (only === 'tofu') return;
  const PLAYERS = [['good', 0.7, 0.25], ['average', 0.45, 0.4], ['new', 0.25, 0.55]];
  for (const knives of [1, 2]) for (const h of Object.keys(HEAT)) for (const [n, p, sp] of PLAYERS) {
    const rate = (style) => { const g = runs((s) => chef(h, p, sp, 0.6, s, style, knives)); return `${style} ${String(Math.round(g.filter((x) => x.over === 'win').length / N * 100)).padStart(3)}%`; };
    console.log(`chef ${knives === 2 ? 'x2' : '  '} ${h.padEnd(4)} ${n.padEnd(8)} ${['mix', 'down', 'slant', 'level', ...(knives === 2 ? ['cross'] : [])].map(rate).join('  ')}`);
  }
}
