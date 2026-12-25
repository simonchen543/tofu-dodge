import test from 'node:test';
import assert from 'node:assert/strict';
import { Calibrator, HeadMotion, HandMotion, FACE_CM, PALM_CM } from '../src/motion.js';

const FPS = 30;
// Deterministic jitter, about what the detector shows on a still face.
const jitter = (i, a) => a * Math.sin(i * 12.9898) * Math.cos(i * 4.1);

function head(motion, path, { size = 150, noise = 0.15 } = {}) {
  const px = size / FACE_CM, out = [];
  path.forEach((cm, i) => out.push({ ...motion.push({ x: 320 + (cm + jitter(i, noise)) * px, size, t: i / FPS }) }));
  return out;
}
const hold = (v, s) => Array(Math.round(s * FPS)).fill(v);
const move = (a, b, s) => Array.from({ length: Math.round(s * FPS) }, (_, i, n = Math.round(s * FPS)) => a + ((b - a) * (i + 1)) / n);

function headAt(size) { const m = new HeadMotion(); m.calibrate({ x: 320, size }); return m; }

test('sitting still never dashes and stays centred', () => {
  const out = head(headAt(150), hold(0, 10));
  assert.equal(out.filter((o) => o.dash).length, 0);
  assert.ok(out.every((o) => Math.abs(o.pos) < 0.06));
});
test('leaning right moves right, leaning left moves left', () => {
  assert.ok(head(headAt(150), [...move(0, 11, 1), ...hold(11, 0.5)]).at(-1).pos > 0.9);
  assert.ok(head(headAt(150), [...move(0, -11, 1), ...hold(-11, 0.5)]).at(-1).pos < -0.9);
});
test('slow lean is not a dash, quick lean is exactly one, with its direction', () => {
  assert.equal(head(headAt(150), move(0, 11, 0.6)).filter((o) => o.dash).length, 0);
  const quick = head(headAt(150), [...hold(0, 0.5), ...move(0, -16, 0.2), ...hold(-16, 0.5)]).filter((o) => o.dash);
  assert.deepEqual(quick.map((o) => o.dash), [-1]);
});
test('sitting near or far gives the same position and speed', () => {
  const path = [...hold(0, 0.3), ...move(0, 9, 0.3), ...hold(9, 0.4)];
  const near = head(headAt(240), path, { size: 240 }), far = head(headAt(90), path, { size: 90 });
  near.forEach((o, i) => {
    assert.ok(Math.abs(o.pos - far[i].pos) < 0.01);
    assert.ok(Math.abs(o.speed - far[i].speed) < 1);
  });
});
test('dash respects its cooldown', () => {
  const m = headAt(150), path = [];
  for (let i = 0; i < 6; i++) path.push(...move(-9, 9, 0.2), ...move(9, -9, 0.2));
  assert.ok(head(m, path).filter((o) => o.dash).length <= 3);
});
test('losing and refinding the face does not fake a dash', () => {
  const m = headAt(150);
  head(m, hold(0, 1)); m.push(null);
  assert.equal(m.push({ x: 420, size: 150, t: 1.6 }).dash, 0);
  assert.equal(m.push({ x: 421, size: 150, t: 1.63 }).dash, 0);
});
test('calibration needs a steady pose', () => {
  const steady = new Calibrator(), shaky = new Calibrator();
  let a, b;
  for (let i = 0; i < 70; i++) {
    a = steady.push({ x: 320 + jitter(i, 2), y: 200, size: 150, t: i / FPS });
    b = shaky.push({ x: 320 + (i % 20) * 6, y: 200, size: 150, t: i / FPS });
  }
  assert.ok(a.result && Math.abs(a.result.x - 320) < 2);
  assert.equal(b.result, null);
});

function hand(m, pts, { size = 100, t0 = 0 } = {}) {
  const px = size / PALM_CM;
  return pts.map((p, i) => ({ ...m.push(p && { x: 320 + p[0] * px, y: 200 + p[1] * px, size, t: t0 + i / FPS }, t0 + i / FPS) }));
}
function handAt() { const m = new HandMotion(); m.calibrate({ x: 320, size: 100 }); return m; }
const line = (a, b, s) => { const n = Math.round(s * FPS); return Array.from({ length: n }, (_, i) => [a[0] + ((b[0] - a[0]) * (i + 1)) / n, a[1] + ((b[1] - a[1]) * (i + 1)) / n]); };
const swings = (o) => o.map((s) => s.swing).filter(Boolean);
// A chop is released early and may gain power afterwards, so judge it by where it ends up.
const finalPower = (o) => Math.max(...o.flatMap((s) => [s.swing, s.boost]).filter(Boolean).map((c) => c.power));

test('hovering and slow lowering do not chop', () => {
  assert.equal(swings(hand(handAt(), [...line([0, 0], [15, 0], 0.5), ...line([15, 0], [15, 25], 0.6)])).length, 0);
});
test('a fast drop chops once at the hovering spot', () => {
  const s = swings(hand(handAt(), [...line([10, 0], [10, 0], 0.6), ...line([10, 0], [10, 30], 0.15), ...line([10, 30], [10, 30], 0.4)]));
  assert.equal(s.length, 1);
  assert.ok(Math.abs(s[0].aim - 0.5) < 0.05);
  assert.ok(Math.abs(s[0].angle) < 0.05);
});
test('faster hands chop harder', () => {
  const go = (sec) => finalPower(hand(handAt(), [...line([0, 0], [0, 0], 0.5), ...line([0, 0], [0, 34], sec), ...line([0, 34], [0, 34], 0.3)]));
  assert.ok(go(0.13) > go(0.24) + 0.2);
});
test('a slanted swing gives a slanted cut and keeps its aim', () => {
  const s = swings(hand(handAt(), [...line([0, 0], [0, 0], 0.5), ...line([0, 0], [14, 30], 0.16), ...line([14, 30], [14, 30], 0.3)]));
  assert.equal(s.length, 1);
  assert.ok(s[0].angle > 0.3 && Math.abs(s[0].aim) < 0.15);
});
test('a hand lost to motion blur mid-swing still chops once', () => {
  const s = swings(hand(handAt(), [...line([0, 0], [0, 0], 0.5), [0, 5], [0, 12], null, null, null, [0, 30], [0, 30]]));
  assert.equal(s.length, 1);
});
test('raising the hand quickly is not a chop, and the next drop works', () => {
  const s = swings(hand(handAt(), [...line([0, 0], [0, 0], 0.4), ...line([0, 0], [0, 30], 0.15), ...line([0, 30], [0, 0], 0.25), ...line([0, 0], [0, 0], 0.2), ...line([0, 0], [0, 30], 0.15), ...line([0, 30], [0, 30], 0.2)]));
  assert.equal(s.length, 2);
});
test('a hand that vanishes at rest and reappears lower was a hard chop', () => {
  const s = swings(hand(handAt(), [...line([6, 0], [6, 0], 0.5), null, null, null, null, ...line([6, 25], [6, 25], 0.5)]));
  assert.equal(s.length, 1);
  assert.ok(s[0].power >= 0.5, `power ${s[0].power}`);
  assert.ok(Math.abs(s[0].aim - 0.3) < 0.05);
});
test('vanishing in the middle of a fast drop is a hard chop, and only one', () => {
  const o = hand(handAt(), [...line([0, 0], [0, 0], 0.5), [0, 8], null, null, null, ...line([0, 28], [0, 28], 0.6)]);
  assert.equal(swings(o).length, 1);
  assert.ok(finalPower(o) >= 0.5);
});
test('a flicker, a hand coming back elsewhere, or a long absence is not a chop', () => {
  const back = (p, frames) => swings(hand(handAt(), [...line([0, 0], [0, 0], 0.5), ...Array(frames).fill(null), ...line(p, p, 0.5)])).length;
  assert.equal(back([0, 1], 4), 0);
  assert.equal(back([0, -20], 4), 0);
  assert.equal(back([25, 10], 10), 0);
  assert.equal(back([0, 25], 40), 0);
});

// ---- "the knife feels sticky": what is drawn, how soon a chop registers
import { Follow } from '../src/motion.js';
test('the drawn blade moves on every frame although the camera only updates every other one', () => {
  const f = new Follow(); let prev = 0, frozen = 0, worst = 0, lag = 0;
  for (let i = 0; i < 120; i++) { // 60 fps frames, 30 fps samples, hand crossing at 1.5 boards a second
    const t = i / 60; if (i % 2 === 0) f.sample(-0.9 + 1.5 * Math.min(t, 1.2), t < 1.2 ? 1.5 : 0, t);
    const x = f.step(1 / 60, t);
    if (i > 12 && i < 70) { const d = x - prev; if (Math.abs(d) < 0.004) frozen++; worst = Math.max(worst, Math.abs(d)); lag = Math.max(lag, Math.abs(x - (-0.9 + 1.5 * t))); }
    prev = x;
  }
  assert.equal(frozen, 0); assert.ok(worst < 0.04, `jump ${worst}`); assert.ok(lag < 0.06, `lag ${lag}`);
  assert.ok(Math.abs(prev - 0.9) < 0.01, 'settles where the hand stopped');
});
test('a chop registers within two camera frames of getting fast, and keeps gaining power', () => {
  const m = handAt(); hand(m, line([0, 0], [0, 0], 0.5));
  const px = 100 / PALM_CM, at = [], boosts = [];
  for (let i = 1; i <= 8; i++) { const s = m.push({ x: 320, y: 200 + Math.min(32, i * 8) * px, size: 100, t: 0.5 + i / FPS }); if (s.swing) at.push(i); if (s.boost) boosts.push(s.boost.power); }
  assert.equal(at.length, 1); assert.ok(at[0] <= 2, `registered on frame ${at[0]}`);
  assert.ok(boosts.length && Math.max(...boosts) > 0.3, `${boosts}`);
});
test('the blade height follows the hand down and back up', () => {
  const o = hand(handAt(), [...line([0, 0], [0, 0], 0.5), ...line([0, 0], [0, 24], 0.2), ...line([0, 24], [0, 0], 0.3)]);
  assert.ok(o[14].drop < 0.05); assert.ok(Math.max(...o.map((s) => s.drop)) > 0.8); assert.ok(o.at(-1).drop < 0.15);
});

// ---- "sometimes nothing happens" and "can I only cut downwards?"
import { TwoHands } from '../src/motion.js';
const near = (a, b, e) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
// An eased stroke of `cm` toward `deg` (0 = down, 90 = right) and back; frames faster than `blur` are lost.
function stroke({ deg, cm, ms, fps = 30, blur = 1e9, phase = 0 }) {
  const m = handAt(), px = 100 / PALM_CM, a = (deg * Math.PI) / 180, d = ms / 1000, out = []; let prev = null;
  const pos = (t) => { const u = t < 0 ? 0 : t < d ? t / d : t < d + 0.12 ? 1 : Math.max(0, 1 - (t - d - 0.12) / 0.45), e = u * u * (3 - 2 * u); return [Math.sin(a) * cm * e, Math.cos(a) * cm * e]; };
  for (let i = -15; i < fps * 1.3; i++) {
    const t = (i + phase) / fps, p = pos(t), v = prev ? Math.hypot(p[0] - prev[0], p[1] - prev[1]) * fps : 0; prev = p;
    out.push({ ...m.push(v > blur ? null : { x: 320 + p[0] * px, y: 200 + p[1] * px, size: 100, t: t + 5 }, t + 5) });
  }
  return out;
}
const lastDir = (o) => o.flatMap((s) => [s.swing, s.boost]).filter(Boolean).at(-1).angle;
test('swings in every direction from left through down to right register exactly once', () => {
  for (const deg of [-90, -75, -60, -45, -30, 0, 30, 45, 60, 75, 90]) for (const ms of [110, 150]) for (const phase of [0, 0.25, 0.5, 0.75]) for (const [fps, blur] of [[30, 1e9], [30, 150], [20, 120]]) {
    const o = stroke({ deg, cm: 28, ms, fps, blur, phase }), n = swings(o).length;
    assert.equal(n, 1, `${deg} deg, ${ms} ms, ${fps} fps, blur ${blur}, phase ${phase}: ${n}`);
    assert.ok(Math.abs(lastDir(o) - (deg * Math.PI) / 180) < 0.3, `${deg} deg read as ${(lastDir(o) * 57.3).toFixed(0)}`);
  }
});
test('short wrist chops register too', () => {
  let hit = 0, n = 0; for (const deg of [-45, 0, 45]) for (const ms of [110, 150]) for (const phase of [0, 0.25, 0.5, 0.75]) { n++; hit += swings(stroke({ deg, cm: 13, ms, phase })).length === 1; }
  assert.ok(hit / n > 0.95, `${hit}/${n}`);
});
test('lifting the hand, aiming sideways and chasing the tofu are not swings', () => {
  for (const deg of [135, 180, 225]) assert.equal(swings(stroke({ deg, cm: 26, ms: 200 })).length, 0, `${deg}`);
  for (const ms of [350, 600]) assert.equal(swings(stroke({ deg: 90, cm: 26, ms })).length, 0, `aim in ${ms} ms`);
});
test('slashing right and straight back left is two swings', () => {
  const s = swings(hand(handAt(), [...line([-14, 0], [-14, 0], 0.5), ...line([-14, 0], [14, 0], 0.14), ...line([14, 0], [14, 0], 0.1), ...line([14, 0], [-14, 0], 0.14), ...line([-14, 0], [-14, 0], 0.3)]));
  assert.equal(s.length, 2); assert.ok(s[0].angle > 1.2 && s[1].angle < -1.2);
});
test('a swing starts from where the hand was before it got fast', () => {
  const s = swings(hand(handAt(), [...line([-12, 0], [-12, 0], 0.5), ...line([-12, 0], [16, 2], 0.14), ...line([16, 2], [16, 2], 0.3)]));
  near(s[0].aim, -0.6, 0.12);
});
test('a swing made while detection stalled still counts, once', () => {
  for (const deg of [0, 50, -90]) for (const [from, to] of [[-0.05, 0.25], [0.03, 0.3], [-0.1, 0.35]]) {
    if (deg === -90 && to > 0.3) continue; // sideways after a long silence could just as well be aiming
    const m = handAt(), px = 100 / PALM_CM, a = (deg * Math.PI) / 180; let n = 0;
    for (let i = -15; i < 45; i++) { const t = i / 30; if (t > from && t < to) continue; // no answer at all, not even "no hand"
      const e = Math.min(1, Math.max(0, t / 0.14)) * (t < 0.5 ? 1 : Math.max(0, 1 - (t - 0.5) / 0.5));
      if (m.push({ x: 320 + Math.sin(a) * 28 * e * px, y: 200 + Math.cos(a) * 28 * e * px, size: 100, t: t + 5 }, t + 5).swing) n++; }
    assert.equal(n, 1, `${deg} deg, silent ${from} to ${to}: ${n}`);
  }
});
test('the model naming a hand settles who is who when they meet', () => {
  const at = (x, label, y = 200) => ({ x, y, size: 100, label }), T = new TwoHands();
  T.calibrate({ x: 320, size: 100, labels: ['A', 'B'] }); const ids = (l, t) => T.split(l, t).map((s) => s && s.x);
  ids([at(200, 'A'), at(450, 'B')], 0); ids([at(225, 'A'), at(450, 'B')], 0.03);
  assert.deepEqual(ids([at(400, 'A')], 0.12), [400, null], 'a left hand that swept across is still the left hand');
  const U = new TwoHands(); U.calibrate({ x: 320, size: 100, labels: ['A', 'B'] });
  U.split([at(200, 'A'), at(450, 'B')], 0); assert.deepEqual(U.split([at(190, 'B', 330), at(440, 'A', 330)], 0.2).map((s) => s.x), [440, 190], 'both crossed while unseen');
  const V = new TwoHands(); V.calibrate({ x: 320, size: 100, labels: ['A', 'A'] }); // useless names are ignored
  V.split([at(200, 'A'), at(450, 'A')], 0); assert.deepEqual(V.split([at(440, 'A')], 0.05).map((s) => s && s.x), [null, 440]);
  const W = new TwoHands(); W.calibrate({ x: 320, size: 100, labels: ['A', 'B'] }); // one wrong name on a resting hand does not swap it
  W.split([at(200, 'A'), at(450, 'B')], 0); assert.deepEqual(W.split([at(200, 'B'), at(450, 'B')], 0.03).map((s) => s.x), [200, 450]);
});
test('two hands keep their own knife through crossing, blur and one hand leaving', () => {
  const T = new TwoHands(); T.calibrate({ x: 320, size: 100 }); const at = (x, y = 200) => ({ x, y, size: 100 });
  const ids = (l, t) => T.split(l, t).map((s) => s && s.x);
  assert.deepEqual(ids([at(450), at(200)], 0), [200, 450], 'sorted by side at first');
  assert.deepEqual(ids([at(440)], 0.03), [null, 440], 'the left one blurred away');
  assert.deepEqual(ids([at(210, 330), at(430)], 0.1), [210, 430]);
  for (let i = 1; i <= 8; i++) { const l = 210 + i * 28, r = 430 - i * 28, got = ids(i % 2 ? [at(l, 330), at(r)] : [at(r), at(l, 330)], 0.1 + i / 30); assert.deepEqual(got, [l, r], `crossing step ${i}`); }
  assert.deepEqual(ids([at(500)], 3), [null, 500], 'after a long absence the side decides');
});
