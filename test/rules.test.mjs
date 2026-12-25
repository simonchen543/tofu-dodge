import test from 'node:test';
import assert from 'node:assert/strict';
import { FULL, TOFU_W, area, clearance, cut, freshTofu, side } from '../src/slice.js';
import { CHEF_SECONDS, CHEF_STAGES, ChefRun, HEAT, LIMIT, RUN_SECONDS, STAGES, TofuRun, escapable, makeAttack, nearestSafe } from '../src/rules.js';

export function seeded(a) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test('a cut off-centre keeps the bigger part, and nothing vanishes', () => {
  const r = cut(freshTofu(), 0.3, { at: 0.3 + TOFU_W / 4, angle: 0 });
  near(area(r.kept) / FULL, 0.75);
  near(area(r.kept) + r.lost.reduce((s, p) => s + area(p), 0), FULL);
});
test('a slanted heavy cut also conserves area', () => {
  const r = cut(freshTofu(), 0, { at: -0.05, angle: 0.4 }, 0.08);
  assert.equal(r.lost.length, 2);
  near(area(r.kept) + r.lost.reduce((s, p) => s + area(p), 0), FULL);
});
test('a miss changes nothing; clearance has the right sign', () => {
  const p = freshTofu(), l = { at: 0.5, angle: 0 };
  assert.equal(cut(p, 0, l).touched, false);
  assert.ok(clearance(p, 0, l) > 0 && clearance(p, 0.5, l) < 0);
});
test('after many cuts the tofu still rests on the board', () => {
  const rng = seeded(4); let p = freshTofu();
  for (let i = 0; i < 6; i++) {
    p = cut(p, 0, { at: (rng() - 0.5) * 0.2, angle: (rng() - 0.5) * 1.9 }).kept;
    near(Math.min(...p.map((q) => q[1])), 0, 1e-5);
  }
});
test('every kind of attack leaves somewhere to stand', () => {
  const rng = seeded(9);
  for (const kind of new Set(STAGES.flatMap((s) => s.kinds))) {
    let ok = 0;
    for (let i = 0; i < 200; i++) if (nearestSafe(freshTofu(), 0, makeAttack(kind, (rng() * 2 - 1) * LIMIT, rng)) !== null) ok++;
    assert.ok(ok > 150, `${kind}: ${ok}/200`);
  }
});

// A stand-in player: sees the line, waits `react`, then heads for the nearest gap.
export function playTofu(heat, react, seed) {
  const g = new TofuRun({ heat, rng: seeded(seed) });
  let target = 0, known = '';
  while (!g.over) {
    const seen = g.slashes.filter((s) => !s.done && g.t - s.from >= react);
    const key = seen.map((s) => s.hitAt + (s.track && !s.locked ? g.t : 0)).join();
    if (seen.length && key !== known) { known = key; const s = nearestSafe(g.poly, g.x, seen, 0.05); if (s !== null) target = s / LIMIT; }
    const sweep = g.slashes.find((q) => q.sweep && !q.done);
    if (sweep && react < 9 && g.t >= sweep.hitAt - 0.12 && g.t - g.dashAt > 1) g.dash(1);
    g.step(1 / 60, { target });
  }
  return g;
}
export function playChef(heat, power, spread, seed) {
  const rng = seeded(seed + 1000), g = new ChefRun({ heat, rng: seeded(seed) });
  let next = 1;
  while (!g.over) {
    if (g.t >= next && g.ready) { g.swing({ aim: (g.x + g.vx * 0.2 + (rng() - 0.5) * spread) / 0.95, angle: (rng() - 0.5) * 0.4, power }); next = g.t + 0.9; }
    g.step(1 / 60, {});
  }
  return g;
}
const avg = (f, n = 40) => Array.from({ length: n }, (_, i) => f(i + 1)).reduce((a, b) => a + b, 0) / n;

test('standing still gets you made into soup', () => {
  for (let i = 1; i <= 20; i++) assert.equal(playTofu('mid', 99, i).over, 'lose');
});
test('a decent player gets through, a slow one suffers, and heat matters', () => {
  const left = (heat, react) => avg((i) => { const g = playTofu(heat, react, i); return g.over === 'win' ? g.left : 0; });
  const table = { low: left('low', 0.45), mid: left('mid', 0.45), high: left('high', 0.45), slow: left('mid', 0.75) };
  console.log('tofu left', table);
  assert.ok(table.low >= table.mid - 0.02 && table.mid >= table.high - 0.02, 'heat order');
  assert.ok(table.mid > 0.3 && table.slow < table.mid);
});
test('dashing through a blade is safe', () => {
  const g = new TofuRun({ rng: seeded(1) });
  g.slashes.push({ at: 0, angle: 0, kerf: 0, from: 0, hitAt: 0.05, done: false });
  g.dash(1); for (let i = 0; i < 6; i++) g.step(1 / 60, { target: 0 });
  assert.equal(g.left, 1);
  assert.ok(g.events.some((e) => e.type === 'phased'));
});
test('chef: harder swings win more, heat makes it harder', () => {
  const wins = (heat, p) => avg((i) => (playChef(heat, p, 0.3, i).over === 'win' ? 1 : 0));
  const table = { lowHard: wins('low', 0.8), midHard: wins('mid', 0.8), highHard: wins('high', 0.8), midSoft: wins('mid', 0.1) };
  console.log('chef wins', table);
  assert.ok(table.midHard > table.midSoft);
  assert.ok(table.lowHard >= table.midHard && table.midHard >= table.highHard);
  assert.ok(table.midHard > 0.4);
});

test('the chef aims at what is left of the tofu, not where its middle used to be', () => {
  for (const heat of ['mid', 'high']) for (let i = 1; i <= 25; i++) {
    const g = playTofu(heat, 99, i);
    assert.equal(g.over, 'lose');
    assert.ok(g.t < 30, `${heat} seed ${i} lasted ${g.t.toFixed(0)}s standing still`);
  }
});

test('sweeps cannot be side-stepped, only dashed', () => {
  const go = (dashAt) => {
    const g = new TofuRun({ rng: seeded(1) }); g.nextAt = 99;
    g.slashes.push({ ...makeAttack('sweep', 0, seeded(1))[0], kerf: 0, from: 0, hitAt: 0.5, warn: 0, done: false });
    for (let i = 0; i < 60; i++) { if (Math.abs(g.t - dashAt) < 1 / 120) g.dash(1); g.step(1 / 60, { target: 1 }); }
    return g.left;
  };
  assert.ok(go(9) < 0.85 && go(9) > 0.75);
  assert.equal(go(0.4), 1);
  assert.equal(go(0.55), 1, 'a dash the camera saw a moment late still counts');
  assert.ok(go(0.05) < 1, 'dashing far too early does not');
});
test('a tracking blade follows, then locks and leaves time to get out', () => {
  for (const heat of Object.keys(HEAT)) for (let i = 1; i <= 20; i++) {
    const g = new TofuRun({ heat, rng: seeded(i) }); let locked = null;
    while (!g.over && g.t < 32) {
      g.step(1 / 60, { target: Math.sin(g.t * 2) });
      const s = g.slashes.find((q) => q.track && !q.done);
      if (s && !s.locked) assert.ok(Math.abs(s.at - g.aim()) < 0.45);
      if (s?.locked && locked !== s) { locked = s; assert.ok(s.hitAt - g.t > 0.55, `${s.hitAt - g.t}`); }
    }
  }
});
test('blades land on the music, and stages hold whole beats', () => {
  for (const [list, secs, unit] of [[STAGES, RUN_SECONDS, 1], [CHEF_STAGES, CHEF_SECONDS, 7.5 / 8]]) for (const s of list) for (const h of Object.values(HEAT)) {
    const beats = (secs / list.length) * (s.bpm + h.bpm * unit) / 60; near(beats, Math.round(beats));
  }
  const g = new TofuRun({ heat: 'high', rng: seeded(3) }); let n = 0;
  while (!g.over && g.t < 58) {
    const had = new Set(g.slashes); g.step(1 / 60, { target: 0 });
    for (const s of g.slashes) if (!had.has(s)) { const k = (s.hitAt - g.stageAt) / (g.beat / 2); near(k, Math.round(k), 1e-4); n++; }
    g.left = 1; g.poly = freshTofu();
  }
  assert.ok(n > 25);
});
test('no unfair volleys: a player with modest reactions can always get out', () => {
  // Checks each blade against a player of exactly the stated ability, not a perfect one.
  for (const heat of Object.keys(HEAT)) for (let i = 1; i <= 12; i++) {
    const g = new TofuRun({ heat, rng: seeded(i * 7) });
    while (!g.over) {
      const before = g.slashes.length; g.step(1 / 60, { target: Math.sin(g.t * 1.3 + i) * 0.6 });
      const live = g.slashes.filter((s) => !s.done && !s.track);
      if (g.slashes.length > before && live.length) assert.ok(escapable(g.poly, g.x, g.t, live, { react: HEAT[heat].react - 0.02, speed: HEAT[heat].speed + 0.1 }), `${heat} ${g.t}`);
    }
  }
});

test('the special blades really show up in every later stage', () => {
  for (const heat of Object.keys(HEAT)) {
    const seen = {}; const runs = 8;
    for (let i = 1; i <= runs; i++) {
      const g = new TofuRun({ heat, rng: seeded(i) }), had = new Set();
      while (!g.over) {
        g.step(1 / 60, { target: 0 }); g.poly = freshTofu(); g.left = 1;
        for (const s of g.slashes) if (!had.has(s)) { had.add(s); const k = `${STAGES[g.stage].name}:${s.sweep ? 'sweep' : s.track ? 'track' : s.ghost ? 'ghost' : 'line'}`; seen[k] = (seen[k] || 0) + 1 / runs; }
      }
    }
    assert.ok(seen['追刀:track'] >= 2, `track ${heat} ${seen['追刀:track']}`);
    assert.ok(seen['橫掃:sweep'] >= 2, `sweep ${heat} ${seen['橫掃:sweep']}`);
    assert.ok(seen['無影刀:sweep'] + seen['亂刀:sweep'] >= 1, `late sweeps ${heat} ${seen['無影刀:sweep']} ${seen['亂刀:sweep']}`);
    assert.ok(seen['無影刀:ghost'] >= 1.2, `ghost ${heat} ${seen['無影刀:ghost']}`);
  }
});
test('chopping at a natural rhythm never drops a swing', () => {
  for (const every of [0.6, 0.45]) for (let i = 1; i <= 10; i++) {
    const g = new ChefRun({ heat: 'low', rng: seeded(i) }); let tried = 0, next = 0.5;
    while (g.t < 10) { if (g.t >= next && tried < 14) { g.swing({ aim: 0.9, power: 0.4 }); tried++; next += every; } g.step(1 / 60, {}); g.left = 1; g.poly = freshTofu(); if (g.over) break; }
    assert.equal(g.stats.swings, tried, `every ${every}s: ${g.stats.swings}/${tried}`);
  }
});
test('a swing made a touch early waits its turn instead of vanishing, but not for long', () => {
  const g = new ChefRun({ rng: seeded(2) }); g.swing({ aim: 0, power: 0.5 }); g.step(1 / 60, {}); g.swing({ aim: 0.5, power: 0.5 });
  for (let i = 0; i < 30; i++) g.step(1 / 60, {}); assert.equal(g.stats.swings, 2);
});
test('power gathered after the blade is released still counts', () => {
  const g = new ChefRun({ rng: seeded(2) }); g.swing({ aim: 0, power: 0.1 }); const s = g.slashes[0], [k, h] = [s.kerf, s.hitAt];
  g.boost({ power: 0.8, angle: 0.1, speed: 200 }); assert.ok(s.kerf > k && s.hitAt < h && s.hitAt > g.t);
});

const land = (g, n = 40) => { for (let i = 0; i < n && !g.over; i++) { g.x = 0; g.wander = 0; g.step(1 / 60, {}); } };
const still = (o = {}) => { const g = new ChefRun({ rng: seeded(4), ...o }); g.heat = { ...g.heat, ai: 0, aiReact: 9, aiDash: 0 }; g.wanderAt = 99; return g; };
test('the cut runs the way the hand moved', () => {
  const g = still(); g.swing({ aim: 0, angle: 0.7, power: 0.5 }); const s = g.slashes[0]; // down and to the right: "\\"
  assert.ok(side(s, s.at - 0.2, s.h + 0.2 / Math.tan(0.7)) ** 2 < 1e-9, 'passes through the upper left');
  assert.ok(side(s, s.at + 0.1, s.h - 0.1 / Math.tan(0.7)) ** 2 < 1e-9, 'and the lower right');
});
test('a tilted slash hits whether it starts on the tofu or beside it and crosses over', () => {
  for (const angle of [0.8, 1.4]) for (const start of [0, -0.25, -0.45]) for (const way of [1, -1]) {
    const g = still(); g.swing({ aim: (start * way) / 0.95, angle: angle * way, power: 0.5 }); land(g); assert.equal(g.stats.hits, 1, `${angle * way} from ${start * way}`);
  }
});
test('a level slash takes a slice off the top and has a limited reach', () => {
  const g = still(); g.swing({ aim: -0.1, angle: Math.PI / 2, power: 0.5 }); land(g);
  assert.ok(g.left > 0.6 && g.left < 0.9, `left ${g.left}`); near(Math.max(...g.poly.map((p) => p[0])), TOFU_W / 2);
  const far = still(); far.swing({ aim: 0.95, angle: Math.PI / 2, power: 0.5 }); land(far); assert.equal(far.left, 1);
});
test('the tofu ducks level slashes, cannot run while ducking, and an upright chop still gets it', () => {
  let ducked = 0, ran = 0;
  for (let i = 1; i <= 20; i++) {
    const g = new ChefRun({ heat: 'high', rng: seeded(i) }); g.wanderAt = 99; g.swing({ aim: -0.1, angle: Math.PI / 2, power: 0 });
    while (g.slashes.length && !g.ducking) g.step(1 / 60, {});
    if (!g.ducking) continue;
    const x = g.x; g.swing({ hand: 1, aim: x / 0.95, angle: 0, power: 1 }); land2(g); ducked += g.events.some((e) => e.type === 'ducked'); ran += Math.abs(g.x - x) > 0.25 || g.stats.hits === 0;
  }
  assert.ok(ducked >= 15, `ducked ${ducked}`); assert.ok(ran <= 3, `got away ${ran}`);
});
const land2 = (g) => { for (let i = 0; i < 14; i++) g.step(1 / 60, {}); };
test('each hand has its own knife, and both landing together is a cross', () => {
  const g = still({ knives: 2 }); g.swing({ hand: 0, aim: 0, angle: 0.6, power: 0.5 }); g.swing({ hand: 1, aim: 0, angle: -0.6, power: 0.5 });
  assert.equal(g.stats.swings, 2); land(g); assert.equal(g.stats.hits, 2); assert.equal(g.stats.crosses, 1);
  assert.equal(g.events.filter((e) => e.type === 'cross').length, 1);
});
