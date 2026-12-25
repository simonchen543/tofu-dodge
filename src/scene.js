// Draws everything on one 2D canvas with a small hand-made perspective.
import { clamp } from './motion.js';
import { FULL, TOFU_W, area, centroid, freshTofu } from './slice.js';

const INK = '#10282b', WALL = '#0f7470', WALL_LINE = '#1b8a84', SHADE = '#0a5450',
  COUNTER = '#0b4548', WOOD = '#f1cd8e', GRAIN = '#dfb271', WOOD_EDGE = '#b67a3a',
  TOFU = '#fffdf3', TOFU_TOP = '#ffffff', TOFU_SIDE = '#d9d0b4', RED = '#ef3f2a',
  BLUE = '#1f3f80', SKIN = '#eba877', YELLOW = '#ffcc45', PAPER = '#fff3d6', LEAF = '#4ba05a';
const LENGTH = 8, CHEF_Z = LENGTH + 3.8, END = LENGTH + 2.5, WALL_Z = CHEF_Z + 2.4, BOARD_X = 1.12, DEPTH = 0.4;
const FONT = '"Chiron GoRound TC","Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif';
const lerp = (a, b, k) => a + (b - a) * k;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Scene {
  constructor(canvas) {
    this.canvas = canvas; this.g = canvas.getContext('2d');
    this.pieces = []; this.crumbs = []; this.marks = []; this.pops = []; this.glows = [];
    this.shake = 0; this.cheer = 0; this.swings = [{ k: 0, move: 0 }, { k: 0, move: 0 }]; this.shift = 0; this.lean = 0; this.blink = 0;
    this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() {
    const r = Math.min(2, devicePixelRatio || 1);
    this.W = innerWidth; this.H = innerHeight;
    this.canvas.width = this.W * r; this.canvas.height = this.H * r;
    this.ratio = r;
  }
  clear() { this.pieces = []; this.crumbs = []; this.marks = []; this.pops = []; this.glows = []; this.shake = 0; this.cheer = 0; }

  // ---- projection
  frame(v, dt) {
    const { W, H } = this, wide = W > 900;
    this.shift += ((v.screen === 'title' && wide ? 0.17 : 0) - this.shift) * Math.min(1, dt * 5);
    const f = Math.min(W * 0.42, H * 0.6) * 2.6 / BOARD_X;
    this.f = f * (1 + (calm ? 0 : 0.025 * (v.level || 0))); this.hz = H * (wide ? 0.36 : 0.34);
    this.camY = (H * (wide ? 0.85 : 0.72) - this.hz) / (this.f / 2.6);
    this.shake *= Math.exp(-dt * 9);
    const sh = calm ? 0 : this.shake;
    this.cx = W * (0.5 + this.shift) + Math.sin(v.time * 71) * sh * 14;
    this.oy = Math.cos(v.time * 57) * sh * 10;
    const p = v.progress;
    this.tofuZ = v.mode === 'chef' ? lerp(LENGTH, 0.35, p) : LENGTH * p;
    this.camZ = v.mode === 'chef' ? -2.35 : this.tofuZ - 2.6;
    this.srcZ = v.mode === 'chef' ? -0.6 : CHEF_Z - 0.6;
  }
  P(x, y, z) {
    const s = this.f / Math.max(0.12, z - this.camZ);
    return [this.cx + x * s, this.hz + this.oy + (this.camY - y) * s, s];
  }
  path(pts, fill, stroke, lw = 2) {
    const g = this.g; g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
    g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke(); }
  }
  at(x, y, z, fn) {
    const [px, py, s] = this.P(x, y, z), g = this.g;
    g.save(); g.translate(px, py); g.scale(s, s); g.lineJoin = g.lineCap = 'round'; fn(g, s); g.restore();
  }

  // ---- events from the rules
  react(e, v) {
    const z = this.tofuZ;
    if (e.type === 'cut') {
      for (const p of e.lost) {
        const [cx, cy] = centroid(p), dir = (e.slash.flat > 0.5 ? Math.sign(e.slash.move) : Math.sign(cx - (e.slash.at - e.x))) || 1;
        this.pieces.push({ p: p.map(([x, y]) => [x - cx, y - cy]), x: e.x + cx, y: cy, z,
          vx: dir * (0.9 + Math.random() * 0.6), vy: 1.4, vz: v.mode === 'chef' ? 0.6 : -0.5, r: 0, vr: dir * 3, life: 1.6 });
      }
      for (let i = 0; i < 16; i++) this.crumbs.push({ x: e.x + (Math.random() - 0.5) * 0.3, y: 0.1 + Math.random() * 0.4, z,
        vx: (Math.random() - 0.5) * 3, vy: 1 + Math.random() * 2, life: 0.8, r: 0.012 + Math.random() * 0.022 });
      const lost = Math.round(e.lost.reduce((a, p) => a + area(p), 0) / FULL * 100);
      this.pop(e.x, 0.75, z, `少 ${Math.max(1, lost)}%`, v.mode === 'chef' ? YELLOW : RED);
      this.shake = Math.min(1, 0.45 + lost / 60); this.cheer = 1;
    }
    if (e.type === 'strike') {
      const foot = e.slash.seg ? e.slash.foot : e.slash.at; // where it bit into the board, if it did
      if (!e.slash.sweep && foot !== null) this.marks.push({ at: foot, z }); if (this.marks.length > 40) this.marks.shift();
      this.glows.push({ s: e.slash, z, life: 0.28 });
      this.shake = Math.max(this.shake, 0.22);
    }
    if (e.type === 'telegraph' && e.kind === 'sweep') this.pop(0, 1.0, z + 0.4, '橫掃！只能衝刺', YELLOW, 1.5);
    if (e.type === 'warn') this.pop(v.x, 0.72, z, e.left === 1 ? '衝！' : `${e.left}`, YELLOW, 0.55);
    if (e.type === 'near') this.pop(v.x, 0.75, z, '好險！', TOFU);
    if (e.type === 'phased') this.pop(v.x, 0.75, z, '衝刺閃過！', YELLOW);
    if (e.type === 'ducked') this.pop(e.x, 0.6, z, '蹲下閃過', TOFU, 0.8);
    if (e.type === 'miss') this.pop(e.slash.at, 0.4, z, '揮空', TOFU, 0.6);
    if (e.type === 'cross') { this.pop(e.x, 1.0, z, '十字斬！', YELLOW, 1.2); this.shake = 1; }
    if (e.type === 'swing') this.swings[e.hand] = { k: 1, move: e.move, slash: e.slash };
    if (e.type === 'win' || e.type === 'lose') this.shake = 1;
  }
  pop(x, y, z, text, color, life = 1) { this.pops.push({ x, y, z, text, color, life, full: life }); }

  // ---- one frame
  draw(v, dt) {
    this.frame(v, dt);
    const g = this.g; g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    this.wall(v);
    if (v.level) { g.fillStyle = `rgba(6,18,22,${0.42 * v.level})`; g.fillRect(0, 0, this.W, this.H); }
    if (v.mode === 'chef') this.guests(v); else this.chef(v);
    this.counter(); this.board(); this.props();
    this.warnings(v);
    if (v.poly?.length) this.tofu(v, dt);
    // Show the line across the tofu too, so it is clear how much would come off.
    if (v.mode !== 'chef') for (const s of v.slashes) {
      const k = clamp((v.t - s.from) / (s.hitAt - s.from), 0, 1);
      if (!s.done && !(s.ghost && v.t - s.from > 0.3)) this.rod(s, this.tofuZ - DEPTH / 2, 0.62, 0.008 + 0.014 * k, s.sweep ? '#e08a00' : s.track && !s.locked ? '#ff9a2e' : k > 0.74 ? '#b5170a' : RED, 0.35 + 0.5 * k);
    }
    this.debris(dt); this.waves(v); this.glow(dt);
    if (v.mode === 'chef' && v.screen !== 'title') v.hands.forEach((h, i) => this.myBlade(h, i, v.hands.length === 2 && i === 0 ? -1 : 1, dt));
    this.edges(v); this.popups(dt);
  }
  // The room closes in as things get worse, in time with the heartbeat.
  edges(v) {
    const k = clamp((v.level || 0) * 0.32 + (v.danger || 0) * (0.42 + (calm ? 0 : 0.22 * (v.pulse || 0))), 0, 0.85);
    if (k < 0.01) return;
    const g = this.g, { W, H } = this, r = g.createRadialGradient(W / 2, H * 0.55, Math.min(W, H) * 0.42, W / 2, H * 0.55, Math.hypot(W, H) * 0.58);
    const c = v.danger > 0 ? '110,8,4' : '4,16,20';
    r.addColorStop(0, `rgba(${c},0)`); r.addColorStop(1, `rgba(${c},${k})`); g.fillStyle = r; g.fillRect(0, 0, W, H);
  }

  wall(v) {
    const g = this.g, { W, H } = this, night = v.mode === 'chef';
    g.fillStyle = night ? '#0c3f4a' : WALL; g.fillRect(0, 0, W, H);
    this.at(0, 0, WALL_Z, (c, s) => {
      const half = Math.max(this.cx, W - this.cx) / s + 1, top = this.P(0, 0, WALL_Z)[1] / s + 1;
      if (!night) {
        c.strokeStyle = WALL_LINE; c.lineWidth = 0.035; c.beginPath();
        for (let y = 0.6; y > -top; y -= 0.55) { c.moveTo(-half, y); c.lineTo(half, y); }
        for (let x = -Math.ceil(half / 0.55) * 0.55; x < half; x += 0.55) { c.moveTo(x, 1); c.lineTo(x, -top); }
        c.stroke();
        for (const side of [-1, 1]) {
          c.fillStyle = INK; c.fillRect(side > 0 ? 2.9 : -11.9, -1.62, 9, 0.12);
          for (let i = 0; i < 6; i++) { c.save(); c.translate(side * (3.5 + i * 1.25), -1.62); [bowls, bottle, steamer][(i + (side > 0 ? 1 : 0)) % 3](c); c.restore(); }
        }
        const menu = ['皮蛋豆腐', '麻婆豆腐', '味噌湯', '油豆腐', '臭豆腐', '豆花'];
        menu.forEach((t, i) => {
          const x = (i - 2.5) * 0.92, y = -3.95;
          c.fillStyle = PAPER; c.fillRect(x - 0.28, y, 0.56, 1.75);
          c.fillStyle = RED; c.font = `900 0.36px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
          [...t].forEach((ch, k) => c.fillText(ch, x, y + 0.27 + k * 0.41));
        });
      } else {
        c.fillStyle = '#0a3340';
        [[-9, 3.4, 3], [-5.6, 2.3, 2.6], [-2.6, 3.1, 2.2], [0.1, 2.5, 2.7], [3.2, 3.6, 2.4], [6, 2.6, 3]].forEach(([x, h, w]) => c.fillRect(x, -h, w, h + 1));
        c.fillStyle = YELLOW;
        for (let i = 0; i < 34; i++) if ((i * 7) % 5 < 3) c.fillRect(-8.6 + (i % 17) * 1.02, -1.2 - ((i * 13) % 4) * 0.42, 0.2, 0.24);
        c.strokeStyle = INK; c.lineWidth = 0.05; c.beginPath(); c.moveTo(-10, -4.1); c.quadraticCurveTo(0, -2.9, 10, -4.1); c.stroke();
        for (let i = -4; i <= 4; i++) {
          c.save(); c.translate(i * 1.35, -3.5 - (i * i) * 0.022 + 0.05); c.rotate(calm ? 0 : Math.sin(v.time * 1.3 + i) * 0.05);
          c.fillStyle = RED; c.beginPath(); c.ellipse(0, 0.42, 0.36, 0.42, 0, 0, 7); c.fill();
          c.fillStyle = YELLOW; c.fillRect(-0.18, -0.03, 0.36, 0.08); c.fillRect(-0.18, 0.8, 0.36, 0.08);
          c.fillStyle = PAPER; c.font = `900 0.36px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('豆腐快閃現切'[(i + 10) % 6], 0, 0.44); c.restore();
        }
      }
    });
  }

  chef(v) {
    const t = v.time;
    let wind = 0, hit = 0, both = false;
    for (const s of v.slashes) {
      const left = s.hitAt - v.t, span = s.hitAt - s.from;
      if (left > 0.16) wind = Math.max(wind, clamp(1 - (left - 0.16) / Math.min(span, 0.9), 0, 1));
      else if (left > -0.2) hit = Math.max(hit, left > 0 ? 1 - left / 0.16 : 1);
    }
    both = v.slashes.filter((s) => s.hitAt > v.t - 0.2).length > 1;
    const dizzy = v.result === 'win', bob = calm ? 0 : Math.sin(t * 2.2) * 0.02;
    this.at(0, -0.3, CHEF_Z, (c) => {
      c.translate(0, bob); if (dizzy) c.rotate(0.16 + Math.sin(t * 3) * 0.05);
      const line = (pts, w, col) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p))); c.stroke(); };
      const shape = (fill, fn, lw = 0.05) => { c.beginPath(); fn(); c.closePath(); c.fillStyle = fill; c.fill(); if (lw) { c.strokeStyle = INK; c.lineWidth = lw; c.stroke(); } };
      const arm = (sd, active) => {
        const up = active ? wind : 0, dn = active ? hit : 0;
        const rest = [sd * 0.92, -0.62], high = [sd * 1.02, -2.55], low = [sd * 0.22, -0.72];
        let h = [lerp(rest[0], high[0], up), lerp(rest[1], high[1], up)], a = lerp(sd * 0.5, sd * -0.35, up);
        if (dn) { h = [lerp(high[0], low[0], dn), lerp(high[1], low[1], dn)]; a = lerp(sd * -0.35, sd * -2.4, dn); }
        const sh = [sd * 0.66, -1.42], el = [(sh[0] + h[0]) / 2 + sd * 0.3, (sh[1] + h[1]) / 2 + 0.12];
        line([sh, el, h], 0.36, INK); line([sh, el, h], 0.27, SKIN);
        c.save(); c.translate(...h); c.rotate(a); cleaver(c, 1); c.restore();
        shape(SKIN, () => c.arc(h[0], h[1], 0.17, 0, 7));
      };
      arm(-1, both); arm(1, true);
      shape(SKIN, () => { c.moveTo(-0.82, -1.3); c.quadraticCurveTo(-0.7, -1.66, -0.25, -1.68); c.lineTo(0.25, -1.68); c.quadraticCurveTo(0.7, -1.66, 0.82, -1.3); c.lineTo(0.7, -0.9); c.lineTo(-0.7, -0.9); });
      shape('#fbfbf6', () => { c.moveTo(-0.46, -1.66); c.quadraticCurveTo(0, -1.12, 0.46, -1.66); c.lineTo(0.6, -1.62); c.quadraticCurveTo(0.56, -1.2, 0.8, -1.02); c.lineTo(0.86, 0.4); c.lineTo(-0.86, 0.4); c.lineTo(-0.8, -1.02); c.quadraticCurveTo(-0.56, -1.2, -0.6, -1.62); });
      shape(BLUE, () => { c.moveTo(-0.5, -0.98); c.lineTo(0.5, -0.98); c.lineTo(0.88, -0.55); c.lineTo(0.9, 0.5); c.lineTo(-0.9, 0.5); c.lineTo(-0.88, -0.55); });
      c.fillStyle = PAPER; c.font = `900 0.34px ${FONT}`; c.textAlign = 'center'; c.fillText('豆腐', 0, -0.42);
      shape(SKIN, () => c.rect(-0.2, -1.86, 0.4, 0.26), 0);
      // head
      c.save(); c.translate(0, -2.18); if (wind > 0.1) c.translate(0, -0.05 * wind);
      shape(SKIN, () => c.ellipse(-0.46, 0.04, 0.1, 0.13, 0, 0, 7)); shape(SKIN, () => c.ellipse(0.46, 0.04, 0.1, 0.13, 0, 0, 7));
      shape(SKIN, () => c.ellipse(0, 0, 0.45, 0.5, 0, 0, 7));
      shape('#8b979a', () => { c.moveTo(-0.45, 0.06); c.quadraticCurveTo(-0.52, -0.3, -0.3, -0.42); c.lineTo(-0.36, -0.1); }, 0.03);
      shape('#8b979a', () => { c.moveTo(0.45, 0.06); c.quadraticCurveTo(0.52, -0.3, 0.3, -0.42); c.lineTo(0.36, -0.1); }, 0.03);
      shape('#fff', () => { c.moveTo(-0.47, -0.16); c.quadraticCurveTo(0, -0.34, 0.47, -0.16); c.lineTo(0.45, -0.32); c.quadraticCurveTo(0, -0.5, -0.45, -0.32); }, 0.035);
      c.fillStyle = RED; c.beginPath(); c.arc(0, -0.33, 0.065, 0, 7); c.fill();
      const frown = 0.05 + wind * 0.09;
      line([[-0.32, -0.12 - (dizzy ? 0.05 : 0)], [-0.08, -0.12 + frown]], 0.085, INK); line([[0.32, -0.12 - (dizzy ? 0.05 : 0)], [0.08, -0.12 + frown]], 0.085, INK);
      if (dizzy) for (const sx of [-0.18, 0.18]) { line([[sx - 0.06, 0], [sx + 0.06, 0.12]], 0.035, INK); line([[sx + 0.06, 0], [sx - 0.06, 0.12]], 0.035, INK); }
      else for (const sx of [-0.18, 0.18]) { c.fillStyle = '#fff'; c.beginPath(); c.ellipse(sx, 0.05, 0.085, 0.055 + wind * 0.02, 0, 0, 7); c.fill(); c.fillStyle = v.level > 0.7 ? RED : INK; c.beginPath(); c.arc(sx + clamp(v.x * 0.05, -0.04, 0.04), 0.06, 0.036, 0, 7); c.fill(); }
      shape('#6f7b7e', () => { c.moveTo(0, 0.17); c.quadraticCurveTo(-0.16, 0.14, -0.28, 0.3); c.quadraticCurveTo(-0.12, 0.28, 0, 0.25); c.quadraticCurveTo(0.12, 0.28, 0.28, 0.3); c.quadraticCurveTo(0.16, 0.14, 0, 0.17); }, 0.03);
      if (hit > 0 || dizzy) shape('#7a1c16', () => c.ellipse(0, 0.36, 0.1, 0.07, 0, 0, 7), 0.03); else line([[-0.09, 0.36], [0.09, 0.36]], 0.035, INK);
      if (dizzy) for (let i = 0; i < 3; i++) { const a = t * 3 + i * 2.1; c.fillStyle = YELLOW; star(c, Math.cos(a) * 0.6, -0.62 + Math.sin(a) * 0.12, 0.1); }
      c.restore();
    });
  }

  guests(v) {
    this.cheer = Math.max(0, this.cheer - 0.02);
    const who = [[-2.3, '#e9794a', '#3a2a22', 0], [-0.95, '#f3c14b', '#1d2a3a', 1], [0.55, '#e88fa2', '#5a3524', 2], [2.05, '#7fb8c9', '#2a2320', 0]];
    who.forEach(([x, shirt, hair, style], i) => {
      const up = calm ? 0 : Math.abs(Math.sin(v.time * 9 + i)) * this.cheer * 0.18 + Math.sin(v.time * 1.6 + i) * 0.015;
      this.at(x, -0.35 + up, END + 0.9, (c) => {
        const dot = (fill, fn, lw = 0.05) => { c.beginPath(); fn(); c.closePath(); c.fillStyle = fill; c.fill(); if (lw) { c.strokeStyle = INK; c.lineWidth = lw; c.stroke(); } };
        dot(shirt, () => { c.moveTo(-0.55, 0.5); c.quadraticCurveTo(-0.6, -0.72, 0, -0.76); c.quadraticCurveTo(0.6, -0.72, 0.55, 0.5); });
        if (style === 1) dot(hair, () => c.ellipse(0, -1.08, 0.46, 0.55, 0, 0, 7));
        dot(SKIN, () => c.ellipse(0, -1.08, 0.36, 0.4, 0, 0, 7));
        dot(hair, () => { c.moveTo(-0.37, -1.08); c.quadraticCurveTo(-0.42, -1.6, 0, -1.56); c.quadraticCurveTo(0.42, -1.6, 0.37, -1.08); c.quadraticCurveTo(0.1, -1.36, -0.37, -1.08); }, 0.04);
        if (style === 2) dot(hair, () => c.arc(0, -1.62, 0.17, 0, 7), 0.04);
        c.strokeStyle = INK; c.lineWidth = 0.045; c.beginPath(); c.arc(-0.14, -1.02, 0.055, Math.PI, 0); c.moveTo(0.195, -1.02); c.arc(0.14, -1.02, 0.055, 0, Math.PI, true); c.stroke();
        dot('#8c241b', () => c.arc(0, -0.92, 0.1 + this.cheer * 0.05, 0, Math.PI), 0.035);
        dot('#fff', () => { c.moveTo(-0.3, -0.45); c.lineTo(0.3, -0.45); c.quadraticCurveTo(0.26, -0.12, 0.1, -0.1); c.lineTo(-0.1, -0.1); c.quadraticCurveTo(-0.26, -0.12, -0.3, -0.45); });
        c.strokeStyle = BLUE; c.lineWidth = 0.05; c.beginPath(); c.moveTo(-0.27, -0.36); c.lineTo(0.27, -0.36); c.stroke();
        c.strokeStyle = WOOD_EDGE; c.lineWidth = 0.045; c.beginPath(); c.moveTo(0.1, -0.45); c.lineTo(0.42, -0.98); c.moveTo(0.2, -0.45); c.lineTo(0.54, -0.94); c.stroke();
      });
    });
  }

  counter() {
    const n = this.camZ + 0.35, far = END + 0.6, y = -0.28;
    this.path([this.P(-30, y, n), this.P(30, y, n), this.P(30, y, far), this.P(-30, y, far)], COUNTER);
    this.path([this.P(-30, y, far), this.P(30, y, far), this.P(30, y - 0.02, far - 0.12), this.P(-30, y - 0.02, far - 0.12)], '#5fb0ab');
  }
  board() {
    const n = this.camZ + 0.35, far = END, B = BOARD_X, y = -0.26;
    this.path([this.P(-B - 0.1, y, n), this.P(B + 0.22, y, n), this.P(B + 0.22, y, far), this.P(-B - 0.1, y, far)], 'rgba(4,32,34,.45)');
    for (const s of [-1, 1]) this.path([this.P(s * B, 0, n), this.P(s * B, 0, far), this.P(s * B, -0.2, far), this.P(s * B, -0.2, n)], WOOD_EDGE);
    this.path([this.P(-B, 0, n), this.P(B, 0, n), this.P(B, 0, far), this.P(-B, 0, far)], WOOD);
    const g = this.g; g.strokeStyle = GRAIN;
    [-0.92, -0.71, -0.44, -0.18, 0.12, 0.31, 0.58, 0.86].forEach((x, i) => {
      const a = this.P(x, 0, n), b = this.P(x + (i % 2 ? 0.03 : -0.03), 0, far);
      this.path([a, [a[0] + a[2] * 0.012, a[1]], [b[0] + b[2] * 0.012, b[1]], b], GRAIN);
    });
    // Ruler ticks: every tick is half a metre in the game.
    for (let i = 0; i <= 6; i++) {
      const z = (LENGTH * i) / 6; if (z < n) continue;
      const a = this.P(-B, 0, z), b = this.P(-B + 0.16, 0, z);
      g.strokeStyle = WOOD_EDGE; g.lineCap = 'butt'; g.lineWidth = Math.max(1, a[2] * 0.02); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    }
    for (const m of this.marks) {
      if (Math.abs(m.at) > B) continue;
      const z0 = Math.max(n, m.z - 0.45), z1 = m.z + 0.5; if (z1 < n) continue;
      const a = this.P(m.at, 0, z0), b = this.P(m.at, 0, z1), c = this.P(m.at, 0, (z0 + z1) / 2);
      this.path([a, [c[0] - c[2] * 0.014, c[1]], b, [c[0] + c[2] * 0.014, c[1]]], '#9a6230');
    }
  }
  props() {
    const kit = [steamer, bottle, bowls, scallion, bottle, bowls, chili], list = [];
    for (let i = 0; i < 12; i++) for (const s of [-1, 1]) list.push([s * (1.72 + ((i * 5 + (s > 0 ? 2 : 0)) % 3) * 0.34), i * 0.95 - 1.2, kit[(i * 3 + (s > 0 ? 2 : 0)) % kit.length]]);
    list.sort((a, b) => b[1] - a[1]);
    for (const [x, z, fn] of list) if (z - this.camZ > 0.9 && z < END + 0.3) this.at(x, -0.28, z, (c) => {
      c.fillStyle = 'rgba(4,28,30,.4)'; c.beginPath(); c.ellipse(0.06, 0, 0.3, 0.07, 0, 0, 7); c.fill(); fn(c);
    });
  }

  // A blade's path: a see-through sheet standing on the board.
  sheet(s, z0, z1, h, color, alpha) {
    const g = this.g, dx = Math.sin(s.angle) * h, dy = Math.cos(s.angle) * h;
    if (s.seg) { const [x0, y0, x1, y1] = s.seg; g.globalAlpha = alpha; this.path([this.P(x0, y0, z0), this.P(x0, y0, z1), this.P(x1, y1, z1), this.P(x1, y1, z0)], color); g.globalAlpha = 1; return; }
    if (s.sweep) { g.globalAlpha = alpha; this.path([this.P(-1.3, s.h, z0), this.P(1.3, s.h, z0), this.P(1.3, s.h, z1), this.P(-1.3, s.h, z1)], color); g.globalAlpha = 1; return; }
    const a = this.P(s.at, 0, z0), b = this.P(s.at, 0, z1), c = this.P(s.at + dx, dy, z1), d = this.P(s.at + dx, dy, z0);
    g.globalAlpha = alpha; this.path([a, b, c, d], color); g.globalAlpha = 1;
  }
  rod(s, z, h, w, color, alpha) {
    const g = this.g, q = s.seg, a = q ? this.P(q[0], q[1], z) : s.sweep ? this.P(-1.3, s.h, z) : this.P(s.at, 0, z), b = q ? this.P(q[2], q[3], z) : s.sweep ? this.P(1.3, s.h, z) : this.P(s.at + Math.sin(s.angle) * h, Math.cos(s.angle) * h, z);
    g.globalAlpha = alpha; g.strokeStyle = color; g.lineCap = 'round'; g.lineWidth = Math.max(1.5, a[2] * w);
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.globalAlpha = 1;
  }
  warnings(v) {
    const z = this.tofuZ;
    if (v.mode === 'chef') {
      if (v.screen !== 'title') v.hands.forEach((h, i) => { if (h.on) this.streak(h.aim * 0.95, -0.6, END - 0.1, 0.03, v.hands.length === 2 && i === 0 ? BLUE : '#c8341f', 0.75); });
      for (const s of v.slashes) if (!s.done) this.sheet(s, this.srcZ, z, 1.1, '#fff', 0.2);
      return;
    }
    for (const s of v.slashes) {
      if (s.done) continue;
      const k = clamp((v.t - s.from) / (s.hitAt - s.from), 0, 1);
      if (s.ghost && v.t - s.from > 0.3) continue;
      if (s.sweep) { this.sheet(s, z - 0.2, CHEF_Z - 1, 0, YELLOW, 0.18 + 0.3 * k); this.rod(s, z - DEPTH / 2, 0, 0.02 + 0.03 * k, YELLOW, 1); continue; }
      if (s.track && !s.locked) { this.streak(s.at, z - 1.4, END, 0.016, '#c26a00', 0.8); this.rod(s, z - DEPTH / 2, 1.35, 0.012, '#ff9a2e', 0.9); continue; }
      const col = k > 0.74 ? '#b5170a' : RED;
      this.sheet(s, z - 0.2, CHEF_Z - 1, 1.35, RED, 0.1 + 0.16 * k);
      this.streak(s.at, z - 1.4, END, 0.02 + 0.045 * k, col, 0.5 + 0.5 * k);
      this.rod(s, z - DEPTH / 2, 1.35, 0.012 + 0.022 * k, col, 0.45 + 0.55 * k);
    }
  }
  streak(x, z0, z1, w, color, alpha) {
    if (Math.abs(x) > BOARD_X) return;
    const a = this.P(x, 0, Math.max(z0, this.camZ + 0.4)), b = this.P(x, 0, z1), g = this.g;
    g.globalAlpha = alpha;
    this.path([[a[0] - a[2] * w, a[1]], [a[0] + a[2] * w, a[1]], [b[0] + b[2] * w, b[1]], [b[0] - b[2] * w, b[1]]], color);
    g.globalAlpha = 1;
  }
  waves(v) {
    for (const s of v.slashes) {
      if (s.done) continue;
      const span = v.mode === 'chef' ? s.hitAt - s.from : 0.2, q = 1 - (s.hitAt - v.t) / span;
      if (q < 0 || (s.ghost && q < 0.55)) continue;
      const z = lerp(this.srcZ, this.tofuZ, q), h = s.seg ? Math.hypot(s.seg[2] - s.seg[0], s.seg[3] - s.seg[1]) * 1.25 : s.sweep ? 2.7 : 1.5, big = 0.1 + (s.power ?? 0.5) * 0.12;
      const mid = s.seg ? [(s.seg[0] + s.seg[2]) / 2, (s.seg[1] + s.seg[3]) / 2] : s.sweep ? [0, s.h] : [s.at + Math.sin(s.angle) * 0.4, Math.cos(s.angle) * 0.4];
      this.at(mid[0], mid[1], z, (c) => {
        c.rotate(s.angle); c.beginPath(); c.moveTo(0, -h / 2); c.quadraticCurveTo(big * 2.4, 0, 0, h / 2); c.quadraticCurveTo(big * 0.6, 0, 0, -h / 2);
        c.fillStyle = '#fff'; c.fill(); c.strokeStyle = '#9fe6e0'; c.lineWidth = 0.03; c.stroke();
      });
    }
  }
  glow(dt) {
    for (const f of this.glows) { f.life -= dt; const k = clamp(f.life / 0.28, 0, 1); this.rod(f.s, f.z - DEPTH / 2, 1.7, 0.07 * k, '#fff', k); this.sheet(f.s, f.z - 0.5, f.z + 1.5, 1.4, '#fff', k * 0.3); }
    this.glows = this.glows.filter((f) => f.life > 0);
  }

  tofu(v, dt) {
    const g = this.g, z = this.tofuZ, zn = z - DEPTH / 2, zf = z + DEPTH / 2;
    this.lean += (clamp(v.vx * -0.07, -0.3, 0.3) - this.lean) * Math.min(1, dt * 14);
    const hop = v.result === 'win' && v.mode !== 'chef' ? 0.12 + Math.abs(Math.sin(v.time * 5)) * 0.12 : 0;
    const squash = calm ? 1 : 1 + Math.sin(v.time * 7) * 0.012;
    // Ducking: flatter and wider, like the soft thing it is.
    this.low = (this.low || 0) + ((v.ducking ? 1 : 0) - (this.low || 0)) * Math.min(1, dt * 26);
    const wide = 1 + this.low * 0.16, tall = squash * (1 - this.low * 0.38);
    const poly = v.poly.map(([x, y]) => [x * wide + v.x + this.lean * y, y * tall + hop]);
    const xs = poly.map((p) => p[0]), lo = Math.min(...xs), hi = Math.max(...xs);
    this.path([this.P(lo - 0.02, 0, zn - 0.04), this.P(hi + 0.1, 0, zn - 0.04), this.P(hi + 0.12, 0, zf), this.P(lo, 0, zf)], 'rgba(110,66,20,.38)');
    if (v.dashing) for (let i = 3; i > 0; i--) { g.globalAlpha = 0.16; this.path(poly.map(([x, y]) => this.P(x - v.vx * 0.028 * i, y, zn)), '#fff'); g.globalAlpha = 1; }
    const near = poly.map(([x, y]) => this.P(x, y, zn)), far = poly.map(([x, y]) => this.P(x, y, zf)), lw = Math.max(1.5, near[0][2] * 0.011);
    for (let i = 0; i < poly.length; i++) {
      const j = (i + 1) % poly.length, q = [near[i], near[j], far[j], far[i]];
      const turn = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
      if (turn < 0) continue; // faces away
      const up = Math.abs(poly[j][0] - poly[i][0]) > Math.abs(poly[j][1] - poly[i][1]);
      this.path(q, up ? TOFU_TOP : TOFU_SIDE, INK, lw);
    }
    this.path(near, TOFU, INK, lw);
    // face
    const size = Math.min(Math.sqrt(area(v.poly) / FULL), ((hi - lo) / TOFU_W) * 1.15), [fx, fy] = centroid(poly), [px, py, s] = this.P(fx, fy, zn);
    g.save(); g.beginPath(); near.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.clip();
    g.translate(px, py); g.scale(s * size, s * size); g.lineCap = 'round';
    const scared = v.slashes.some((q) => !q.done && q.hitAt - v.t < 0.5) || v.result === 'lose';
    g.fillStyle = '#f7b9a6'; for (const d of [-0.13, 0.13]) { g.beginPath(); g.ellipse(d, 0.05, 0.034, 0.02, 0, 0, 7); g.fill(); }
    g.strokeStyle = g.fillStyle = INK; g.lineWidth = 0.016;
    const wink = !calm && v.time % 3.4 < 0.12;
    for (const d of [-1, 1]) {
      const ex = d * 0.082; g.beginPath();
      if (v.dashing) { g.moveTo(ex - d * 0.026, -0.03); g.lineTo(ex + d * -0.0, -0.008); g.lineTo(ex + d * 0.03, -0.032); g.stroke(); }
      else if (wink) { g.moveTo(ex - 0.022, 0); g.lineTo(ex + 0.022, 0); g.stroke(); }
      else { g.ellipse(ex, 0, scared ? 0.027 : 0.02, scared ? 0.034 : 0.026, 0, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(ex + 0.007, -0.01, 0.007, 0, 7); g.fill(); g.fillStyle = INK; }
      if (scared) { g.beginPath(); g.moveTo(ex - d * 0.03, -0.068); g.lineTo(ex + d * 0.03, -0.05); g.stroke(); }
    }
    g.beginPath();
    if (scared) { g.ellipse(0, 0.07, 0.022, 0.03, 0, 0, 7); g.fill(); } else { g.arc(0, 0.035, 0.026, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke(); }
    g.restore();
  }
  debris(dt) {
    for (const p of this.pieces) {
      p.life -= dt; p.vy -= 7 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.r += p.vr * dt;
      if (p.y < 0.05 && Math.abs(p.x) < BOARD_X) { p.y = 0.05; p.vy = 0; p.vx *= 0.9; p.vr *= 0.8; }
      const c = Math.cos(p.r), s = Math.sin(p.r);
      this.g.globalAlpha = clamp(p.life / 0.4, 0, 1);
      this.path(p.p.map(([x, y]) => this.P(p.x + x * c - y * s, p.y + x * s + y * c, p.z - 0.2)), TOFU, INK, 2);
    }
    for (const c of this.crumbs) {
      c.life -= dt; c.vy -= 8 * dt; c.x += c.vx * dt; c.y = Math.max(0, c.y + c.vy * dt);
      const [x, y, s] = this.P(c.x, c.y, c.z - 0.25); this.g.globalAlpha = clamp(c.life / 0.3, 0, 1);
      this.g.fillStyle = TOFU; this.g.fillRect(x, y, c.r * s, c.r * s);
    }
    this.g.globalAlpha = 1;
    this.pieces = this.pieces.filter((p) => p.life > 0); this.crumbs = this.crumbs.filter((c) => c.life > 0);
  }
  // hand: {aim, drop, on}; flip is -1 for a knife held in the left hand.
  myBlade(hand, i, flip, dt) {
    const w = this.swings[i]; w.k = Math.max(0, w.k - dt * 3.4);
    const move = w.slash && !w.slash.done ? (w.move = w.slash.move) : w.move, level = Math.abs(Math.sin(move));
    // How far into the swing: follows the hand itself, or finishes the swing if the camera lost it.
    const swung = w.k > 0 ? Math.sin(Math.min(1, (1 - w.k) * 2.4) * Math.PI / 2) * (w.k > 0.35 ? 1 : w.k / 0.35) : 0, down = Math.max(swung * (1 - level * 0.7), hand.drop);
    const lean = lerp(lerp(0.12, -0.32, hand.drop) * flip, lerp(-0.32 * flip, 1.15 * Math.sign(move), level), swung);
    this.at(hand.aim * 0.8 + 0.1 * flip, lerp(0.2, 0.0, down), -0.6, (c) => {
      c.globalAlpha = hand.on ? 1 : 0.35; c.rotate(lean); c.scale(0.44 * flip, 0.44); c.rotate(-Math.PI / 2 + 0.12);
      cleaver(c, 1);
      c.fillStyle = SKIN; c.strokeStyle = INK; c.lineWidth = 0.035;
      c.beginPath(); c.roundRect(-0.34, -0.17, 0.4, 0.34, 0.13); c.fill(); c.stroke();
      for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(-0.22 + i * 0.1, -0.16); c.lineTo(-0.22 + i * 0.1, 0.02); c.stroke(); }
      c.beginPath(); c.moveTo(-0.32, -0.12); c.lineTo(-1.5, 0.35); c.lineTo(-1.4, 0.75); c.lineTo(-0.3, 0.14); c.fill(); c.stroke();
    });
  }
  popups(dt) {
    const g = this.g; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    for (const p of this.pops) {
      p.life -= dt * 1.1; const [x, y] = this.P(p.x, p.y + (p.full - p.life) * 0.35, p.z), px = clamp(this.W * 0.035, 22, 40);
      g.globalAlpha = clamp(p.life * 2.5, 0, 1); g.font = `900 ${px}px ${FONT}`; g.lineWidth = px * 0.26; g.strokeStyle = INK; g.strokeText(p.text, x, y);
      g.fillStyle = p.color; g.fillText(p.text, x, y); g.globalAlpha = 1;
    }
    this.pops = this.pops.filter((p) => p.life > 0);
  }
}

// ---- props, drawn in board units with the origin at their base
const ink = (c, w = 0.03) => { c.strokeStyle = INK; c.lineWidth = w; c.stroke(); };
function cleaver(c, k) {
  c.save(); c.scale(k, k);
  c.fillStyle = '#7a4524'; c.beginPath(); c.roundRect(-0.36, -0.07, 0.5, 0.14, 0.05); c.fill(); ink(c, 0.04);
  c.fillStyle = '#e6eeee'; c.beginPath(); c.roundRect(0.12, -0.13, 0.78, 0.46, 0.04); c.fill(); ink(c, 0.045);
  c.fillStyle = '#fff'; c.fillRect(0.15, 0.22, 0.72, 0.08);
  c.fillStyle = INK; c.beginPath(); c.arc(0.79, -0.03, 0.04, 0, 7); c.fill(); c.restore();
}
function bottle(c) {
  c.fillStyle = '#5b2b1c'; c.beginPath(); c.moveTo(-0.13, 0); c.lineTo(-0.13, -0.42); c.quadraticCurveTo(-0.12, -0.54, -0.05, -0.6); c.lineTo(-0.05, -0.76); c.lineTo(0.05, -0.76); c.lineTo(0.05, -0.6); c.quadraticCurveTo(0.12, -0.54, 0.13, -0.42); c.lineTo(0.13, 0); c.closePath(); c.fill(); ink(c);
  c.fillStyle = RED; c.fillRect(-0.06, -0.82, 0.12, 0.09); c.fillStyle = PAPER; c.fillRect(-0.12, -0.36, 0.24, 0.22);
  c.fillStyle = RED; c.font = `900 0.13px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('醬油', 0, -0.25, 0.22);
}
function bowls(c) {
  for (let i = 0; i < 3; i++) { const y = -i * 0.11; c.fillStyle = '#fff'; c.beginPath(); c.moveTo(-0.26, y - 0.18); c.quadraticCurveTo(-0.2, y, -0.09, y); c.lineTo(0.09, y); c.quadraticCurveTo(0.2, y, 0.26, y - 0.18); c.closePath(); c.fill(); ink(c); c.fillStyle = BLUE; c.fillRect(-0.24, y - 0.155, 0.48, 0.03); }
}
function steamer(c) {
  for (let i = 0; i < 2; i++) { const y = -i * 0.2; c.fillStyle = '#d9a35b'; c.beginPath(); c.roundRect(-0.32, y - 0.2, 0.64, 0.2, 0.03); c.fill(); ink(c); c.fillStyle = '#b67a3a'; c.fillRect(-0.31, y - 0.12, 0.62, 0.035); }
  c.fillStyle = '#eec07a'; c.beginPath(); c.moveTo(-0.33, -0.4); c.quadraticCurveTo(0, -0.62, 0.33, -0.4); c.closePath(); c.fill(); ink(c);
}
function scallion(c) {
  c.lineCap = 'round'; [-0.1, -0.03, 0.05, 0.11].forEach((x, i) => { c.strokeStyle = LEAF; c.lineWidth = 0.055; c.beginPath(); c.moveTo(x * 0.6, -0.25); c.lineTo(x * 2.4, -0.82 + (i % 2) * 0.1); c.stroke(); });
  c.fillStyle = '#c9d6d6'; c.beginPath(); c.rect(-0.15, -0.34, 0.3, 0.34); c.fill(); ink(c); c.fillStyle = RED; c.fillRect(-0.14, -0.24, 0.28, 0.12);
}
function chili(c) {
  c.fillStyle = '#c22f1d'; c.beginPath(); c.roundRect(-0.17, -0.36, 0.34, 0.36, 0.06); c.fill(); ink(c); c.fillStyle = YELLOW; c.beginPath(); c.roundRect(-0.18, -0.45, 0.36, 0.11, 0.03); c.fill(); ink(c);
}
function star(c, x, y, r) {
  c.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? r * 0.45 : r; c.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } c.closePath(); c.fill(); ink(c, 0.025);
}
export const idleTofu = freshTofu();
