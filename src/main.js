import { Calibrator, FACE_CM, Follow, HandMotion, HeadMotion, PALM_CM, TwoHands, clamp } from './motion.js';
import { CHEF_STAGES, ChefRun, HEAT, STAGES, TofuRun } from './rules.js';
import { Scene, idleTofu } from './scene.js';
import { Tracker } from './tracker.js';
import { conduct, play, setVolume, wake } from './sound.js';
import { opened, tryOpen } from './gate.js';
import { installed, keepOffline, local } from './offline.js';

const $ = (id) => document.getElementById(id);
const store = {
  get(k, d) { try { return { ...d, ...JSON.parse(localStorage.getItem(k) || '{}') }; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } },
};
const settings = store.get('tofu.settings', { sens: 1, dash: 55, chop: 90, music: 70, fx: 80 });
if (!settings.v) { if (settings.chop === 110) settings.chop = 90; settings.v = 2; } // the old default missed light swings
if (settings.sound === false) { settings.music = settings.fx = 0; } delete settings.sound; // older saves had one switch
const best = store.get('tofu.best2', {}); // records from the easier first version stay under tofu.best

const scene = new Scene($('stage'));
const tracker = new Tracker($('video'));
const head = new HeadMotion(), two = new TwoHands();
// One knife uses the first of these; with two, 0 is the left hand and 1 the right.
const hands = [0, 1].map(() => ({ motion: new HandMotion(), x: new Follow(), y: new Follow(55), seen: -9, swungAt: -9 }));

const G = { screen: 'title', mode: 'tofu', heat: 'mid', knives: 1, camera: false, run: null, time: 0, target: 0, speed: 0, aim: 0,
  lostAt: null, job: 0, count: 0, countStep: 0, calib: null, done: new Set(), result: null, autoPaused: false };
const keys = new Set();
const handheld = matchMedia('(pointer: coarse)').matches; // phones and tablets: tracking two hands is too much for them
const stand = handheld ? '手指' : '鍵盤滑鼠', prop = handheld ? '先把手機或平板立在桌上，鏡頭對著你。' : '';
const dual = () => G.mode === 'chef' && G.knives === 2;
const recordKey = () => `${G.mode}.${G.heat}${dual() ? '.2' : ''}`;

function applySettings() {
  head.sensitivity = settings.sens; head.dashSpeed = settings.dash;
  for (const { motion } of hands) Object.assign(motion, { sensitivity: settings.sens, swingSpeed: settings.chop, fullSpeed: settings.chop * 3.4 });
  setVolume(settings.music / 100, settings.fx / 100);
  $('sens').value = settings.sens; $('sensout').value = `${settings.sens.toFixed(1)} 倍`;
  $('dash').value = settings.dash; $('dashout').value = `${settings.dash} 公分／秒`;
  $('chop').value = settings.chop; $('chopout').value = `${settings.chop} 公分／秒`;
  for (const k of ['music', 'fx']) { $(k).value = settings[k]; $(`${k}out`).value = settings[k] ? `${settings[k]}%` : '關'; }
  meterLabels();
}
function meterLabels() {
  const chef = G.mode === 'chef', limit = chef ? settings.chop : settings.dash;
  $('speedlabel').textContent = chef ? '手速' : '頭速';
  $('mark').style.left = '50%';
  $('marklabel').textContent = `過線就${chef ? '出刀' : '衝刺'}（${limit}）`;
}
function show(screen) {
  G.screen = screen;
  document.body.dataset.screen = screen;
  document.body.dataset.camera = G.camera ? 'on' : 'off';
}
function hint(text) { $('hint').textContent = text || $('hint').textContent; $('hint').classList.toggle('on', !!text); }

// ---- flow
function recordText() {
  const r = best[recordKey()];
  $('record').textContent = r == null ? '' : G.mode === 'tofu' ? `${HEAT[G.heat].name}最佳紀錄：剩下 ${r}%` : `${HEAT[G.heat].name}最佳紀錄：${r} 秒切光`;
}
function goTitle() {
  G.job++; tracker.close(); G.camera = false; G.run = null; G.result = null; G.lostAt = null; scene.clear(); hint('');
  $('count').textContent = ''; show('title'); recordText();
}
const TROUBLE = {
  denied: ['鏡頭沒有開', local ? 'Claude 裡面的瀏覽器不能用鏡頭，請改用 Chrome 開 http://localhost:5178。已經在用 Chrome 的話，按網址列的鏡頭圖示改成允許；還是不行，就到「系統設定 › 隱私權與安全性 › 攝影機」打開 Chrome。' : '到瀏覽器的網站設定，把這個網站的相機改成允許，再試一次。從 LINE 或 Facebook 點進來的話，請改用 Safari 或 Chrome 開。'],
  missing: ['找不到鏡頭', `接上鏡頭後再試一次，或回開始畫面改用${stand}。`],
  busy: ['鏡頭正被別的程式使用', '先關掉視訊會議之類的程式，再試一次。'],
  unsupported: ['這個網址不能開鏡頭', local ? '請用 Chrome 開啟 http://localhost:5178。' : '請改用 Safari 或 Chrome 開這個網址。從 LINE 或 Facebook 點進來的，通常不能用鏡頭。'],
  model: ['動作辨識沒有準備好', local ? '確認 vendor 資料夾還在，重新整理頁面再試一次。' : '第一次要連網路下載。確認網路後，重新整理再試一次。'],
  failed: ['鏡頭打不開', `重新整理頁面再試一次，或回開始畫面改用${stand}。`],
};
function guide(title, text, { bar = null, checks = [], skip = '' } = {}) {
  $('guidetitle').textContent = title; $('guidetext').textContent = text;
  $('guidebar').style.display = bar === null ? 'none' : ''; if (bar !== null) $('guidefill').style.width = `${bar * 100}%`;
  $('checks').replaceChildren(...checks.map(([id, label]) => Object.assign(document.createElement('li'), { id: `check-${id}`, textContent: label })));
  $('skip').textContent = skip; $('skip').style.display = skip ? '' : 'none';
}
async function begin(withCamera) {
  const job = ++G.job; wake();
  G.camera = withCamera; G.result = null; scene.clear(); meterLabels();
  if (!withCamera) { practice(); return; }
  G.camera = false; show('loading');
  guide('準備鏡頭', '瀏覽器會問能不能用鏡頭，請按允許。');
  try {
    await tracker.open(); if (job !== G.job) return;
    guide('準備動作辨識', '第一次大約要等幾秒。');
    await tracker.load(dual() ? 'hands' : G.mode === 'chef' ? 'hand' : 'face'); if (job !== G.job) return;
    G.camera = true; calibrate(); tracker.start();
  } catch (e) {
    if (job !== G.job) return;
    console.error(e); tracker.close(); G.camera = false; G.retry = true; show('loading');
    guide(...(TROUBLE[e.kind] || TROUBLE.failed), { skip: '再試一次' });
  }
}
function calibrate() {
  G.run = null; G.retry = false;
  G.calib = new Calibrator(G.mode === 'chef' ? { seconds: 1.4, spreadCm: 4, unitCm: PALM_CM } : { unitCm: FACE_CM });
  show('calibrate');
  if (dual()) guide('舉起兩隻手', '手掌朝鏡頭，兩手跟肩膀差不多寬，停在胸口前方不動。', { bar: 0 });
  else if (G.mode === 'chef') guide('舉起一隻手', prop + '手掌朝鏡頭，停在胸口前方不動。這裡會當成砧板正中間。', { bar: 0 });
  else guide('坐正，看鏡頭', prop + '停住不動約兩秒。這裡會當成砧板正中間。', { bar: 0 });
}
const CHECKS = {
  tofu: [['left', '往左移'], ['right', '往右移'], ['fast', '快速移一下']],
  chef: [['down', '往下直砍'], ['slant', '斜著劈'], ['level', '往旁邊橫切']],
  dual: [['lefthand', '左手揮一刀'], ['righthand', '右手揮一刀'], ['cross', '兩手同時切中']],
  mouse: [['left', '往左瞄'], ['right', '往右瞄'], ['fast', '快速往下揮']],
};
function practice() {
  G.done = new Set(); newRun(true); show('practice');
  const how = G.camera
    ? { tofu: '小幅傾身就好，不用離開椅子。移動夠快會衝刺，衝刺的瞬間刀砍不到你。遇到黃色的橫刀，只能靠衝刺躲。', chef: '手往哪揮，刀就往哪切，越快越重。直砍切得多，但要對準；橫切比較容易中，只片掉上面一層。', dual: '左手管藍線那把刀，右手管紅線那把。兩把刀幾乎同時切中就是十字斬，會多切掉一塊。' }
    : handheld ? { tofu: '手指按住畫面左右拖，豆腐就會跟著走；點別的地方，會朝那邊衝刺。遇到黃色的橫刀，只能靠衝刺躲。', chef: '手指點哪裡就瞄準哪裡，按住蓄力，放開就揮刀。' }
    : { tofu: '按左右方向鍵移動，加按 Shift 衝刺。用滑鼠也可以，按一下衝刺。遇到黃色的橫刀，只能靠衝刺躲。', chef: '滑鼠左右瞄準，按住蓄力，放開就揮刀。鍵盤用左右鍵和空白鍵。' };
  const kind = dual() ? 'dual' : G.mode;
  guide('先試一下', how[kind], { checks: CHECKS[kind === 'chef' && !G.camera ? 'mouse' : kind], skip: '直接開始' });
}
function tick(id) {
  const row = $(`check-${id}`);
  if (G.screen !== 'practice' || !row || G.done.has(id)) return;
  G.done.add(id); row.classList.add('ok'); play('check');
  if (G.done.size === 3) { const job = G.job; setTimeout(() => { if (job === G.job && G.screen === 'practice') countdown(true); }, 900); }
}
function newRun(forPractice) {
  const Run = G.mode === 'chef' ? ChefRun : TofuRun;
  G.run = new Run({ knives: G.knives, ...(forPractice ? { heat: 'low', seconds: Infinity } : { heat: G.heat }) });
  if (forPractice) G.run.nextAt = Infinity;
  G.result = null; if (!G.camera) { G.target = 0; G.aim = 0; }
}
function countdown(fresh) {
  if (G.camera) tracker.wake().catch(() => pause(true)); stayAwake();
  if (fresh) { newRun(false); scene.clear(); G.mouse = null; }
  G.lostAt = null; G.autoPaused = false; G.count = 3; G.countStep = 4; hint(''); show('count');
}
function pause(auto) {
  if (G.screen !== 'play' && G.screen !== 'count') return;
  G.autoPaused = !!auto; $('count').textContent = ''; hint('');
  $('pausetitle').textContent = auto ? (G.mode === 'chef' ? '看不到你的手' : '看不到你的臉') : '暫停中';
  $('pausetext').textContent = auto ? '回到鏡頭前就會自動繼續。' : '想調靈敏度可以現在調。';
  show('paused');
}
function finish() {
  const r = G.run, won = r.over === 'win', chef = G.mode === 'chef', left = Math.max(won && !chef ? 1 : 0, Math.round(r.left * 100));
  G.result = r.over; play(r.over);
  const job = G.job;
  setTimeout(() => {
    if (job !== G.job) return;
    const key = recordKey(), value = chef ? Math.round(r.t * 10) / 10 : left, old = best[key];
    const record = won && (old == null || (chef ? value < old : value > old));
    if (record) { best[key] = value; store.set('tofu.best2', best); }
    $('resulttitle').textContent = chef ? (won ? '上菜！' : '被豆腐撞暈了') : (won ? '撞暈主廚！' : '變成味噌湯了');
    $('resultbig').textContent = chef && won ? `${value} 秒` : `${left}%`;
    $('resulttext').textContent = (chef ? (won ? '豆腐切光了，客人很滿意。' : '豆腐還剩這麼多，就衝到你面前了。') : won ? '這是你走到終點時還剩下的份量。' : `走了 ${(r.progress * 3).toFixed(1)} 公尺，剩不到 10% 就下鍋了。`) + (record ? '新紀錄！' : '');
    const s = r.stats, unit = `${Math.round(s.topSpeed)} cm/s`;
    const rows = chef ? [['揮刀', s.swings], ['砍中', s.hits], ['最大一刀', `${Math.round(s.best * 100)}%`]] : [['閃過', `${s.dodged} 刀`], ['好險', `${s.near} 次`], ['衝刺', `${s.dashes} 次`]];
    if (dual()) rows[2] = ['十字斬', `${s.crosses} 次`]; else if (G.camera) rows[2] = [chef ? '最快手速' : '最快頭速', unit];
    $('stats').replaceChildren(...rows.map(([k, v]) => { const d = document.createElement('div'); d.append(Object.assign(document.createElement('dt'), { textContent: k }), Object.assign(document.createElement('dd'), { textContent: v })); return d; }));
    show('result'); $('again').focus({ preventScroll: true });
  }, won ? 1700 : 1100);
}

// ---- input
tracker.onSample = (s, now) => {
  const list = s?.hands || (s ? [s] : []);
  ['dot', 'dot2'].forEach((id, i) => { const p = list[i], d = $(id).style; d.display = p ? 'block' : 'none'; if (p) { d.left = `${(p.x / s.w) * 100}%`; d.top = `${(p.y / s.h) * 100}%`; } });
  if (G.screen === 'calibrate') {
    const c = G.calib.push(anchor(s)); $('guidefill').style.width = `${c.progress * 100}%`;
    if (c.result) { center({ ...c.result, labels: anchor(s)?.labels }); play('go'); practice(); }
    return;
  }
  if (s) {
    G.lostAt = null; hint('');
    if (G.screen === 'paused' && G.autoPaused) countdown(false);
  } else if (G.lostAt === null) G.lostAt = now;
  if (G.mode === 'chef') {
    const each = dual() ? two.split(list, now) : [s]; G.speed = G.force = 0;
    each.forEach((p, i) => {
      const h = hands[i], m = h.motion.push(p, now);
      h.x.sample(m.aim, m.aimV, now); if (p) h.seen = now;
      h.y.sample(now - h.seen < 0.3 ? m.drop : 0, 0, now); // a blink of motion blur must not lift the blade
      if (m.force >= G.force) { G.force = m.force; G.speed = m.speed; }
      if (m.swing) swing({ ...m.swing, hand: i });
      if (m.boost && live()) G.run.boost({ ...m.boost, hand: i });
    });
    if (s && dual() && G.screen === 'play') { const i = hands.findIndex((h) => now - h.seen > 1.2); if (i >= 0) hint(`看不到${i ? '右' : '左'}手`); }
  } else {
    const m = head.push(s); G.target = m.pos; G.speed = Math.abs(m.speed);
    if (s) sides(m.pos);
    if (m.dash) dash(m.dash);
  }
};
// The point that counts as the middle of the board: the hand, the head, or halfway between two hands.
function anchor(s) {
  if (!s || !dual()) return s;
  const [a, b] = s.hands; return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, size: (a.size + b.size) / 2, t: s.t, labels: (a.x < b.x ? [a, b] : [b, a]).map((p) => p.label) } : null;
}
function center(c) {
  if (G.mode !== 'chef') { head.calibrate(c); return; }
  two.calibrate(c); for (const { motion } of hands) { motion.rangeCm = dual() ? 27 : 20; motion.calibrate(c); }
}
function sides(p) { if (p < -0.45) tick('left'); if (p > 0.45) tick('right'); }
const live = () => G.run && !G.run.over && (G.screen === 'play' || G.screen === 'practice');
function dash(dir) { if (live() && G.mode === 'tofu') { G.run.dash(dir); tick('fast'); } }
function swing(s) { if (live() && G.mode === 'chef' && G.run.swing(s)) tick('fast'); }

// Keyboard and pointer stand-ins, only when the camera is off.
let hold = null, keyDashAt = 0;
const charge = () => (hold === null ? 0 : clamp((performance.now() - hold) / 700, 0, 1));
const release = () => { if (hold !== null) { const p = charge(); hold = null; swing({ aim: G.aim, power: 0.15 + p * 0.85, angle: 0, speed: 0 }); } };
addEventListener('keydown', (e) => {
  if (e.target.closest?.('dialog,button,input') && e.key !== 'Escape') return;
  if (e.key === 'Escape' || e.key === 'p') { if (G.screen === 'paused') countdown(false); else pause(false); return; }
  if (e.key === 'r' && G.camera) return recenter();
  if (e.key === 'm') return mute();
  if (G.camera || !live()) return;
  if (['ArrowLeft', 'ArrowRight', ' ', 'Shift'].includes(e.key)) e.preventDefault();
  keys.add(e.key);
  if (e.key === ' ' && G.mode === 'chef' && hold === null) hold = performance.now();
  const dir = keys.has('ArrowLeft') ? -1 : keys.has('ArrowRight') ? 1 : 0;
  if (keys.has('Shift') && !e.repeat) keyDash(dir || (G.target > 0 ? -1 : 1));
});
function keyDash(dir) {
  if (performance.now() - keyDashAt < 1100) return;
  keyDashAt = performance.now(); G.target = clamp(G.target + dir * 0.65, -1, 1); dash(dir);
}
addEventListener('keyup', (e) => { keys.delete(e.key); if (e.key === ' ' && G.mode === 'chef') release(); });
addEventListener('blur', () => { keys.clear(); hold = null; });
const toBoard = (e) => clamp((e.clientX - innerWidth / 2) / (Math.min(innerWidth * 0.42, innerHeight * 0.6) * 0.75), -1, 1);
$('stage').addEventListener('pointermove', (e) => { if (!G.camera && live()) { if (G.mode === 'chef') G.aim = toBoard(e); else G.target = toBoard(e); } });
$('stage').addEventListener('pointerdown', (e) => {
  if (G.camera || !live()) return;
  if (G.mode === 'chef') { G.aim = toBoard(e); hold = performance.now(); }
  else if (performance.now() - keyDashAt > 1100) { const t = toBoard(e); keyDashAt = performance.now(); G.target = t; dash(Math.sign(t * 0.8 - G.run.x) || 1); }
});
for (const up of ['pointerup', 'pointercancel']) addEventListener(up, () => { if (G.mode === 'chef') release(); });
let loud = null;
function mute() {
  if (settings.music || settings.fx) { loud = [settings.music, settings.fx]; settings.music = settings.fx = 0; } else [settings.music, settings.fx] = loud || [70, 80];
  applySettings(); store.set('tofu.settings', settings);
}
function recenter() {
  const c = anchor(tracker.last); if (!c) { hint(dual() ? '先舉起兩隻手' : '先回到鏡頭前'); return; }
  center(c);
}

// ---- loop
// How tense things are right now: drives the music, the light and the heartbeat.
function tension() {
  const r = G.run, chef = G.mode === 'chef';
  if (!r || !['play', 'paused', 'count'].includes(G.screen) || r.seconds === Infinity || r.stage < 0) return { level: 0, danger: 0, pulse: 0, step: 0 };
  const step = chef ? [1, 3, 4, 6, 7][r.stage] : r.stage;
  const danger = r.over ? 0 : chef ? clamp((r.progress - 0.62) / 0.33, 0, 1) : r.left < 0.42 ? clamp((0.52 - r.left) / 0.35, 0.3, 1) : 0;
  return { step, level: step / 7, danger, pulse: Math.exp(-5 * (((r.t - r.stageAt) / r.beat / 2) % 1)) };
}
function score() {
  const r = G.run;
  if (document.hidden) return null;
  if (['title', 'calibrate', 'practice', 'result'].includes(G.screen)) return { key: 'calm', t: G.time, start: 0, bpm: 92, level: 0, calm: true };
  if (G.screen !== 'play' || !r || r.over || r.stage < 0) return null;
  const k = tension();
  return { key: `${G.mode}${r.stage}`, t: r.t, start: r.stageAt, end: r.stageEnd, bpm: r.bpm, level: k.step, danger: k.danger };
}
function view() {
  const now = performance.now() / 1000;
  const knives = G.camera ? hands.slice(0, dual() ? 2 : 1).map((h) => ({ aim: h.x.out, drop: h.y.out, on: now - h.seen < 0.6 })) : [{ aim: G.aim, drop: 0, on: true }];
  const r = G.run, title = G.screen === 'title' || G.screen === 'loading';
  if (!r) return { screen: title ? 'title' : G.screen, mode: G.mode, time: G.time, t: 0, progress: G.mode === 'chef' ? 0.55 : 0.3, x: Math.sin(G.time * 0.9) * 0.18, vx: 0, poly: idleTofu, slashes: [], hands: [] };
  return { screen: G.screen, mode: G.mode, time: G.time, t: r.t, progress: r.seconds === Infinity ? (G.mode === 'chef' ? 0.6 : 0.25) : r.progress, x: r.x, vx: r.vx, poly: r.poly, slashes: r.slashes,
    dashing: r.t < r.dashUntil, ducking: !!r.ducking, result: G.result, hands: knives, ...tension() };
}
function events() {
  for (const e of G.run.events.splice(0)) {
    scene.react(e, view());
    if (e.type === 'stage') { if (G.screen === 'play') { play('stage'); $('stagename').textContent = `${e.name} ${e.index + 1}/${G.mode === 'chef' ? CHEF_STAGES.length : STAGES.length}`; scene.pop(0, 0.95, scene.tofuZ + 0.6, e.name, '#ffcc45'); } continue; }
    if (e.type === 'win' || e.type === 'lose') { if (G.screen === 'play') finish(); else newRun(true); continue; }
    play(e.type, e);
    if (e.type === 'strike' && e.slash.move !== undefined) { const d = Math.abs(e.slash.move); tick(d < 0.45 ? 'down' : d < 1.15 ? 'slant' : 'level'); tick(e.slash.hand ? 'righthand' : 'lefthand'); }
    if (e.type === 'cross') tick('cross');
  }
}
function step(dt) {
  const now = performance.now() / 1000; for (const h of hands) { h.x.step(dt, now); h.y.step(dt, now); }
  if (G.screen === 'count') {
    G.count -= dt * 1.35; const n = Math.ceil(G.count);
    if (n !== G.countStep) { G.countStep = n; if (n > 0) { $('count').textContent = n; play('tick'); } else { $('count').textContent = ''; play('go'); show('play'); } }
  }
  if (!live()) return;
  if (!G.camera) {
    const dir = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
    if (dir) { if (G.mode === 'chef') G.aim = clamp(G.aim + dir * dt * 1.8, -1, 1); else G.target = clamp(G.target + dir * dt * 2.6, -1, 1); }
    sides(G.mode === 'chef' ? G.aim : G.target);
  }
  // Small fixed steps keep the rules identical at any frame rate.
  for (let left = dt; left > 0 && G.run && !G.run.over; left -= 1 / 120) G.run.step(Math.min(left, 1 / 120), { target: G.target, speed: G.camera ? G.speed : 0, aim: G.aim });
  events();
}
function hud() {
  const r = G.run; if (!r || G.screen === 'practice') return;
  const chef = G.mode === 'chef', pct = Math.max(r.left > 0 ? 1 : 0, Math.round(r.left * 100));
  $('left').textContent = `${pct}%`; $('leftlabel').textContent = chef ? '切到剩 10% 以下' : '豆腐剩餘';
  $('roadfill').style.width = `${r.progress * 100}%`;
  $('distance').textContent = chef ? `豆腐離你 ${((1 - r.progress) * 3).toFixed(1)} 公尺` : `離主廚 ${((1 - r.progress) * 3).toFixed(1)} 公尺`;
  if (chef) $('distance').textContent += `，剩 ${Math.ceil(r.seconds - r.t)} 秒`;
}
function meter() {
  if (!G.camera) return;
  const limit = G.mode === 'chef' ? settings.chop : settings.dash;
  // The number is the true speed; the bar is how close that is to triggering (a level slash needs more).
  G.shown = Math.max(G.speed, (G.shown || 0) * 0.9); G.bar = Math.max(G.mode === 'chef' ? G.force : G.speed, (G.bar || 0) * 0.9);
  $('speed').textContent = Math.round(G.shown); $('speedfill').style.width = `${clamp(G.bar / limit / 2, 0, 1) * 100}%`;
  $('meter').classList.toggle('fast', G.bar >= limit);
}
function lost() {
  if (!G.camera || G.lostAt === null || G.screen !== 'play' || G.run.over) return;
  const gone = performance.now() / 1000 - G.lostAt, wait = G.mode === 'chef' ? 2.5 : 0.8;
  if (gone > wait) pause(true); else if (gone > wait * 0.45) hint(G.mode === 'chef' ? '把手舉回鏡頭前' : '回到鏡頭前');
}
let before = performance.now();
function loop(now) {
  const dt = Math.min(0.05, Math.max(0, (now - before) / 1000)); before = now;
  const frozen = G.screen === 'paused';
  if (!frozen) G.time += dt;
  step(dt); conduct(score()); hud(); meter(); lost();
  scene.draw(view(), frozen ? 0 : dt);
  requestAnimationFrame(loop);
}

// Nobody touches the screen while playing by camera, so ask the phone not to dim.
let lamp = null;
async function stayAwake() { try { if (!lamp || lamp.released) lamp = await navigator.wakeLock?.request('screen'); } catch { /* low battery, or not supported */ } }

// ---- the door and the offline copy (web version only)
function enter() {
  if (!local && !opened()) { show('gate'); return; }
  goTitle(); $('nocam').textContent = `不開鏡頭，用${stand}玩`;
  keepOffline(({ state, done }) => {
    const home = installed() || !handheld ? '' : /iPhone|iPad|Macintosh/.test(navigator.userAgent) ? '想當 App 用，就在 Safari 按「分享」，選「加入主畫面」，再連著網路打開一次。' : '想當 App 用，就從瀏覽器選單選「加到主畫面」。';
    $('offline').textContent = { saving: `正在存到這台裝置 ${Math.round((done || 0) * 100)}%，存好就能離線玩。`, ready: `已經存好，沒有網路也能玩。${home}`, failed: '離線版還沒存好。連上網路後，重新整理這一頁。', none: '' }[state];
  });
}
$('door').addEventListener('submit', async (e) => {
  e.preventDefault(); const b = e.submitter || $('door').querySelector('button'); b.disabled = true; $('wrong').textContent = '';
  try { if (await tryOpen($('word').value)) { $('word').value = ''; enter(); } else { $('wrong').textContent = '密碼不對，再試一次。'; $('word').select(); } } catch { $('wrong').textContent = '這個瀏覽器不支援，請改用 Safari 或 Chrome。'; }
  b.disabled = false;
});

// ---- wiring
$('video').addEventListener('resize', () => { const v = $('video'); document.body.classList.toggle('portrait', v.videoHeight > v.videoWidth); if (v.videoWidth) $('lens').style.aspectRatio = `${v.videoWidth} / ${v.videoHeight}`; });
$('setup').addEventListener('change', () => {
  G.mode = document.querySelector('[name=mode]:checked').value; G.heat = document.querySelector('[name=heat]:checked').value; G.knives = handheld ? 1 : +document.querySelector('[name=knives]:checked').value;
  $('setup').dataset.mode = G.mode; $('nocam').disabled = dual(); $('nocam').textContent = dual() ? '雙刀要開鏡頭才能玩' : `不開鏡頭，用${stand}玩`; recordText(); meterLabels();
});
$('setup').addEventListener('submit', (e) => { e.preventDefault(); begin(true); });
$('nocam').onclick = (e) => { e.currentTarget.blur(); begin(false); };
$('skip').onclick = (e) => { e.currentTarget.blur(); if (G.retry) begin(true); else countdown(true); };
$('back').onclick = $('quit').onclick = $('home').onclick = goTitle;
$('again').onclick = (e) => { e.currentTarget.blur(); wake(); countdown(true); };
$('resume').onclick = (e) => { e.currentTarget.blur(); countdown(false); };
$('pause').onclick = (e) => { e.currentTarget.blur(); pause(false); };
$('recenter').onclick = (e) => { e.currentTarget.blur(); recenter(); };
document.querySelectorAll('.open-settings').forEach((b) => { b.onclick = () => $('settings').showModal(); });
for (const id of ['sens', 'dash', 'chop', 'music', 'fx']) $(id).oninput = (e) => { settings[id] = +e.target.value; applySettings(); store.set('tofu.settings', settings); };
$('fx').onchange = () => play('strike', {});
addEventListener('pointerdown', wake); // browsers only allow sound after a click
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(false); });

document.body.classList.toggle('handheld', handheld); applySettings(); enter(); requestAnimationFrame(loop);
if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { G, scene, tracker, head, hand: hands[0].motion, hands, two, settings });
