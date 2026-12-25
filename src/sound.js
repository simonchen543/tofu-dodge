// Music and effects, all synthesised here: no audio files, nothing to download.
// createEngine works on a live AudioContext or an OfflineAudioContext (used to test the mix).

const TAU = Math.PI * 2, hz = (m) => 440 * 2 ** ((m - 69) / 12);

function bake(ac, sec, fn) {
  const sr = ac.sampleRate, b = ac.createBuffer(1, Math.ceil(sec * sr), sr), d = b.getChannelData(0), st = {};
  for (let i = 0; i < d.length; i++) d[i] = fn(i / sr, st, 1 / sr);
  const fade = Math.min(d.length, 200); for (let i = 0; i < fade; i++) d[d.length - 1 - i] *= i / fade;
  return b;
}
const rnd = () => Math.random() * 2 - 1;
const low = (s, k, x, c) => (s[k] = (s[k] || 0) + c * (x - (s[k] || 0))); // one-pole low-pass
// Noise through a moving band-pass, for blades and air.
function swish(from, to, len, shape) {
  return (t, s, dt) => {
    const f = Math.min(0.9, 2 * Math.sin(Math.PI * Math.min(9000, from * (to / from) ** (t / len)) * dt));
    s.lo = (s.lo || 0) + f * (s.bd || 0); const hi = rnd() - s.lo - 0.35 * (s.bd || 0); s.bd = (s.bd || 0) + f * hi;
    return s.bd * shape(t / len);
  };
}
const DRUMS = {
  taiko: [0.9, (t, s) => Math.tanh(1.7 * (Math.sin(TAU * (47 * t + 2.6 * (1 - Math.exp(-22 * t)))) * Math.exp(-5.2 * t) + Math.sin(TAU * (138 * t + 1.1 * (1 - Math.exp(-40 * t)))) * Math.exp(-15 * t) * 0.75 + low(s, 'n', rnd(), 0.3) * Math.exp(-60 * t) * 1.2))],
  shime: [0.25, (t, s) => Math.sin(TAU * (225 * t + 0.9 * (1 - Math.exp(-60 * t)))) * Math.exp(-24 * t) * 0.6 + (rnd() - low(s, 'n', rnd(), 0.4)) * Math.exp(-48 * t) * 0.4],
  tick: [0.12, (t) => (Math.sin(TAU * 1180 * t) + 0.6 * Math.sin(TAU * 1830 * t)) * Math.exp(-62 * t) * 0.6],
  tock: [0.12, (t) => (Math.sin(TAU * 860 * t) + 0.6 * Math.sin(TAU * 1340 * t)) * Math.exp(-55 * t) * 0.6],
  shaker: [0.08, (t, s) => { const n = rnd(), h = n - low(s, 'n', n, 0.6); return h * Math.exp(-60 * t); }],
  heart: [0.4, (t) => Math.tanh(2 * Math.sin(TAU * (46 * t + 1.1 * (1 - Math.exp(-34 * t)))) * Math.exp(-13 * t))],
  gong: [3.2, (t) => [[92, 1], [147, 0.7], [151, 0.5], [211, 0.6], [268, 0.45], [337, 0.4], [451, 0.3], [589, 0.22], [733, 0.15]].reduce((a, [f, g], i) => a + g * Math.sin(TAU * f * (t + 0.004 * (1 - Math.exp(-6 * t)))) * Math.exp(-(0.9 + i * 0.32) * t), 0) * Math.min(1, t * 60) * 0.32],
  crash: [1.6, (t, s) => { const n = rnd(), h = n - low(s, 'n', n, 0.55); return h * Math.exp(-3.4 * t) * 0.6; }],
};
const FX = {
  // blade being drawn: a rising scrape and a thin ring
  shing: [0.55, (t, s, dt) => { s.f ??= swish(2600, 7400, 0.2, (k) => (k < 1 ? k * k * (1 - k) * 5 : 0)); s.i ??= {}; return s.f(t, s.i, dt) * 0.9 + [2793, 4186, 5610, 7040].reduce((a, f, i) => a + Math.sin(TAU * f * t) / (i + 1.6), 0) * Math.exp(-9 * t) * Math.min(1, t * 40) * 0.42; }],
  ghost: [0.8, (t) => (Math.sin(TAU * (1500 * t + 260 * t * t)) + Math.sin(TAU * (1512 * t + 262 * t * t))) * Math.exp(-5 * t) * Math.min(1, t * 14) * 0.25],
  chop: [0.4, (t, s) => Math.tanh(2.2 * (Math.sin(TAU * (58 * t + 2.4 * (1 - Math.exp(-34 * t)))) * Math.exp(-15 * t) + low(s, 'n', rnd(), 0.35) * Math.exp(-55 * t) * 1.3 + Math.sin(TAU * 540 * t) * Math.exp(-46 * t) * 0.5)) * 0.8 + Math.sin(TAU * 3300 * t) * Math.exp(-16 * t) * 0.07],
  squish: [0.35, (t, s) => low(s, 'n', rnd(), 0.12 + 0.1 * Math.sin(TAU * 26 * t)) * Math.exp(-11 * t) * (1.6 + Math.sin(TAU * 31 * t)) * 1.1],
  whoosh: [0.32, (t, s, dt) => { s.f ??= swish(420, 3600, 0.32, (k) => Math.sin(Math.PI * k) ** 1.6); s.i ??= {}; return s.f(t, s.i, dt) * 0.8; }],
  swing: [0.24, (t, s, dt) => { s.f ??= swish(3800, 500, 0.24, (k) => Math.sin(Math.PI * k ** 0.6)); s.i ??= {}; return s.f(t, s.i, dt) * 0.9; }],
  lock: [0.18, (t) => (Math.sin(TAU * 2350 * t) * Math.exp(-70 * t) + (t > 0.055 ? Math.sin(TAU * 3140 * t) * Math.exp(-45 * (t - 0.055)) : 0)) * 0.5],
  clank: [0.45, (t) => [610, 1433, 2270, 3391].reduce((a, f, i) => a + Math.sin(TAU * f * t) / (i + 1), 0) * Math.exp(-13 * t) * 0.35 + Math.sin(TAU * 130 * t) * Math.exp(-30 * t) * 0.6],
  near: [0.5, (t, s, dt) => { s.f ??= swish(5200, 900, 0.28, (k) => (k < 1 ? (1 - k) ** 1.5 : 0)); s.i ??= {}; return s.f(t, s.i, dt) * 0.45 + Math.sin(TAU * (1318 * t)) * Math.exp(-9 * t) * 0.16; }],
};
// Karplus-Strong string: the plucked lute that carries the tune.
function pluck(ac, midi) {
  const sr = ac.sampleRate, n = Math.max(2, Math.round(sr / hz(midi))), line = Float32Array.from({ length: n }, rnd), hold = Math.exp(-6.9 * n / (sr * 0.55));
  let i = 0, prev = 0;
  return bake(ac, 0.7, () => { const v = line[i], out = v; line[i] = (v * 0.55 + prev * 0.45) * hold ** 0.5; prev = v; i = (i + 1) % n; return out * 0.55; });
}

// ---- score. One bar is sixteen steps in a dark scale: D, E flat, G, A, B flat.
const BASS = [[0, 0, 0, 1, 0, 0, 5, 1], [0, 0, 0, 1, 0, 0, 5, 1], [5, 5, 5, 7, 5, 5, 8, 7], [7, 7, 8, 7, 5, 5, 1, 1]];
const TUNE = [
  [12, null, null, 13, null, null, 12, null, 8, null, 7, null, 5, null, null, null],
  [12, null, null, 13, null, null, 17, null, 19, null, 17, null, 13, null, 12, null],
  [17, null, 19, null, 20, null, 19, 17, null, 13, null, 12, null, 13, null, null],
  [19, null, 20, 19, null, 17, null, 13, 12, null, 8, null, 7, 8, 12, 13],
];
const TAIKO = [[0, 10], [0, 6, 10], [0, 6, 10, 12], [0, 3, 6, 10, 12], [0, 3, 6, 8, 11, 14], [0, 3, 6, 8, 10, 12, 14], [0, 2, 3, 6, 8, 10, 11, 14], [0, 2, 4, 6, 7, 8, 10, 12, 14, 15]];
const LIFT = [0, 0, 1, 1, 2, 3, 4, 6]; // the key climbs as the stages go by

export function createEngine(ac) {
  const gain = (v, to) => { const g = ac.createGain(); g.gain.value = v; g.connect(to); return g; };
  const limit = ac.createDynamicsCompressor(); Object.assign(limit.threshold, { value: -14 }); limit.ratio.value = 6; limit.attack.value = 0.003; limit.release.value = 0.18;
  const ceiling = ac.createWaveShaper(); ceiling.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(((i - 512) / 512) * 1.4) * 0.78); // never clips
  limit.connect(ceiling).connect(ac.destination);
  const master = gain(0.9, limit), music = gain(0.43, master), duck = gain(1, music), fx = gain(1.08, master); // = the default volumes
  const tone = ac.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 12000; tone.connect(duck);
  // a small tiled kitchen
  const room = ac.createConvolver(); { const len = Math.ceil(ac.sampleRate * 0.9), b = ac.createBuffer(2, len, ac.sampleRate); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let l = 0; for (let i = 0; i < len; i++) { l += 0.45 * (rnd() - l); d[i] = l * Math.exp((-6.5 * i) / len); } } room.buffer = b; }
  room.connect(gain(0.32, master)); const wetMusic = gain(0.22, room), wetFx = gain(0.3, room); tone.connect(wetMusic); 
  const bank = {}, strings = {};
  for (const [k, [s, f]] of Object.entries({ ...DRUMS, ...FX })) bank[k] = bake(ac, s, f);
  const string = (m) => (strings[m] ??= pluck(ac, m));

  function hit(buffer, at, vol, { rate = 1, pan = 0, bus = tone, wet = null } = {}) {
    const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = buffer; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g);
    let end = g;
    if (pan && ac.createStereoPanner) { end = ac.createStereoPanner(); end.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(end); }
    end.connect(bus); if (wet) end.connect(wet);
    s.start(Math.max(at, ac.currentTime));
  }
  function bass(at, midi, len, vol, bright) {
    const o = ac.createOscillator(), o2 = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain();
    o.type = 'sawtooth'; o2.type = 'square'; o.frequency.value = hz(midi); o2.frequency.value = hz(midi - 12); f.type = 'lowpass'; f.Q.value = 5;
    f.frequency.setValueAtTime(bright, at); f.frequency.exponentialRampToValueAtTime(110, at + len);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(f); o2.connect(f); f.connect(g).connect(tone); o.start(at); o2.start(at); o.stop(at + len); o2.stop(at + len);
  }
  // A low bed that opens up with danger. Started once and faded, never restarted.
  let bed = null;
  function drone(level, root) {
    if (!bed) {
      const g = gain(0, duck), f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 180; f.Q.value = 2; f.connect(g);
      const os = [0, 0.09, 7.02, 12.05].map((d, i) => { const o = ac.createOscillator(), a = gain([0.5, 0.5, 0.22, 0.16][i], f); o.type = 'sawtooth'; o.connect(a); o.start(); return [o, d]; });
      bed = { g, f, os, root: null };
    }
    const now = ac.currentTime;
    if (bed.root !== root) { bed.root = root; bed.os.forEach(([o, d]) => o.frequency.setTargetAtTime(hz(root + d), now, 0.08)); }
    bed.g.gain.setTargetAtTime(level * 0.055, now, 0.25); bed.f.frequency.setTargetAtTime(220 + level * 1500, now, 0.3);
  }
  function riser(at, len, vol) {
    const n = Math.max(0.2, len), s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = (bank.hiss ??= bake(ac, 2, rnd)); s.loop = true; f.type = 'bandpass'; f.Q.value = 1.4; f.frequency.setValueAtTime(400, at); f.frequency.exponentialRampToValueAtTime(5200, at + n);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + n * 0.96); g.gain.linearRampToValueAtTime(0.0001, at + n + 0.02);
    s.connect(f).connect(g).connect(tone); s.start(at); s.stop(at + n + 0.03);
  }

  // One sixteenth note. n counts from the start of the stage; left is how many remain in it.
  function sixteenth(at, n, { level, bpm, danger = 0, left = Infinity, calm = false }) {
    const s = n % 16, bar = Math.floor(n / 16) % 4, sd = 60 / bpm / 4, L = Math.max(0, Math.min(7, level));
    const root = 38 + LIFT[L], on = (list) => list.includes(s), swell = left <= 16;
    if (calm) { // title and practice: a kitchen clock and a few plucks
      if (s % 8 === 0) hit(bank.tick, at, 0.2); if (s % 8 === 4) hit(bank.tock, at, 0.2);
      if (s === 0) hit(bank.taiko, at, 0.4); if (s % 4 === 0) bass(at, 38 + BASS[bar][s / 2], sd * 3.4, 0.16, 420);
      const m = TUNE[bar][s]; if (m !== null && s % 2 === 0) hit(string(50 + m), at, 0.3, { wet: wetFx, pan: 0.15 });
      return;
    }
    if (on(TAIKO[L])) hit(bank.taiko, at, s === 0 ? 0.62 : 0.4, { rate: s === 0 ? 1 : 1.12 });
    if (L < 2 ? s % 4 === 0 : s % 2 === 0) hit(s % 4 === 0 ? bank.tick : bank.tock, at, 0.3 + (s % 4 === 0 ? 0.14 : 0) + L * 0.03, { pan: s % 4 === 0 ? -0.25 : 0.25 });
    if (L >= 1 && on(L >= 3 ? [4, 7, 12, 15] : [4, 12])) hit(bank.shime, at, 0.85, { pan: 0.2 });
    if (L >= 3) hit(bank.shaker, at, (s % 4 === 2 ? 0.5 : 0.24) + L * 0.05, { pan: -0.35 });
    if (L >= 4 && bar % 2 === 1 && s >= 12) hit(bank.shime, at, 0.25 + (s - 12) * 0.08, { rate: 1.25 });
    if (L === 0 ? s % 4 === 0 : s % 2 === 0) bass(at, root + BASS[bar][s >> 1], sd * (L === 0 ? 3 : 1.7), 0.17 - L * 0.006, 1100 + L * 450);
    const m = TUNE[bar][s];
    if (L >= 1 && m !== null) { hit(string(root + 24 + m), at, 0.95 + L * 0.08, { pan: 0.25, wet: wetFx }); if (L >= 4) hit(string(root + 36 + m), at, 0.55 + (L - 4) * 0.13, { pan: -0.3, wet: wetFx }); }
    if (L >= 6 && m === null) hit(string(root + 36 + (s % 4 < 2 ? 0 : 1)), at, 0.6, { pan: 0.45 }); // nervous tremolo
    if (swell) { // the last bar of every stage leans into the next
      const k = 1 - left / 16; hit(bank.shime, at, 0.12 + k * 0.5, { rate: 1 + k * 0.5 });
      if (left === 16) riser(at, sd * 16, 0.32);
    }
    if (danger > 0) { const h = L >= 5 ? s % 8 : s; if (h === 0) hit(bank.heart, at, 0.9 * danger); if (h === (L >= 5 ? 2 : 3)) hit(bank.heart, at, 0.6 * danger, { rate: 1.15 }); }
  }

  const dip = (depth, back) => { const now = ac.currentTime; duck.gain.cancelScheduledValues(now); duck.gain.setTargetAtTime(depth, now, 0.008); duck.gain.setTargetAtTime(1, now + 0.06, back); };
  const E = { bus: fx, wet: wetFx };
  const EFFECTS = {
    telegraph: (t, e) => { dip(0.62, 0.14); const pan = (e.at || 0) * 0.9; if (e.kind === 'sweep') return; if (e.kind === 'ghost') hit(bank.ghost, t, 1.3, { ...E, pan }); else for (let i = 0; i < Math.min(3, e.count || 1); i++) hit(bank.shing, t + i * 0.075, 0.72, { ...E, pan: pan + (i - ((e.count || 1) - 1) / 2) * 0.4, rate: 0.94 + i * 0.09 + (e.kind === 'track' ? 0.2 : 0) }); },
    lock: (t, e) => hit(bank.lock, t, 1.3, { ...E, pan: (e.at || 0) * 0.9 }),
    warn: (t, e) => { const k = 3 - e.left; hit(bank.taiko, t, 0.9, { ...E, rate: 1.5 + k * 0.28 }); hit(bank.lock, t, 0.55 + k * 0.15, { ...E, rate: 0.7 + k * 0.17 }); dip(0.45, 0.12); },
    strike: (t, e) => { const pan = e.slash?.sweep ? 0 : (e.slash?.at || 0) * 0.9; hit(bank.swing, t, 0.55, { ...E, pan, rate: 1.3 }); hit(bank.chop, t, 0.85, { ...E, pan, rate: 0.95 + Math.random() * 0.12 }); dip(0.55, 0.1); },
    cut: (t, e) => { hit(bank.squish, t, 1, { ...E, pan: (e.x || 0) * 0.8 }); hit(bank.crash, t, 0.35, E); dip(0.25, 0.22); },
    swing: (t, e) => hit(bank.swing, t, 0.6 + 0.4 * (e.power || 0), { ...E, pan: (e.at || 0) * 0.8, rate: 0.8 + 0.6 * (e.power || 0) }),
    cross: (t) => { hit(bank.gong, t, 0.7, { ...E, rate: 1.7 }); hit(bank.shing, t, 0.8, { ...E, pan: -0.6 }); hit(bank.shing, t + 0.05, 0.8, { ...E, pan: 0.6, rate: 1.12 }); },
    ducked: (t, e) => hit(bank.near, t, 0.9, { ...E, pan: (e.at || 0) * 0.8, rate: 0.8 }),
    miss: (t, e) => hit(bank.clank, t, 0.7, { ...E, pan: (e.at || 0) * 0.8 }),
    dash: (t, e) => hit(bank.whoosh, t, 0.8, { ...E, pan: (e.dir || 0) * 0.4 }),
    phased: (t) => { hit(string(74), t, 0.6, E); hit(string(81), t + 0.06, 0.6, E); },
    near: (t, e) => hit(bank.near, t, 1.2, { ...E, pan: (e.at || 0) * 0.8 }),
    check: (t) => { hit(string(74), t, 0.7, E); hit(string(79), t + 0.08, 0.7, E); },
    stage: (t) => { hit(bank.gong, t, 0.75, E); hit(bank.crash, t, 0.4, E); },
    tick: (t) => hit(bank.taiko, t, 0.9, { ...E, rate: 1.35 }),
    go: (t) => { hit(bank.taiko, t, 1, E); hit(bank.gong, t, 0.6, { ...E, rate: 1.3 }); },
    win: (t) => { hit(bank.gong, t, 0.9, { ...E, rate: 1.5 }); hit(bank.crash, t, 0.5, E); [62, 67, 69, 74, 69, 74, 79].forEach((m, i) => { hit(string(m), t + 0.1 + i * 0.105, 0.8, E); hit(string(m + 12), t + 0.1 + i * 0.105, 0.35, E); }); [0, 0.21, 0.42, 0.735].forEach((d) => hit(bank.taiko, t + d, 0.9, E)); },
    lose: (t) => { hit(bank.gong, t, 1, { ...E, rate: 0.62 }); [57, 56, 53, 50].forEach((m, i) => hit(string(m), t + 0.15 + i * 0.24, 0.8, E)); hit(bank.heart, t + 0.2, 0.9, E); hit(bank.heart, t + 1.1, 0.6, E); },
  };
  return {
    ac, sixteenth, drone, duck, tone, music, fx,
    effect(name, e = {}, at = ac.currentTime) { EFFECTS[name]?.(at, e); },
    volumes(m, f) { music.gain.setTargetAtTime(m * 0.62, ac.currentTime, 0.03); fx.gain.setTargetAtTime(f * 1.35, ac.currentTime, 0.03); },
  };
}

// ---- the live side
let engine = null, vol = { music: 0.7, fx: 0.8 }, song = { key: '', next: 0, offset: null };
export function wake() {
  if (!engine) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; engine = createEngine(new C({ latencyHint: 'interactive' })); engine.volumes(vol.music, vol.fx); }
  if (engine.ac.state !== 'running') engine.ac.resume().catch(() => {});
}
export function setVolume(m, f) { vol = { music: m, fx: f }; engine?.volumes(m, f); }
export function play(name, e) { if (engine?.ac.state === 'running') engine.effect(name, e); }

// Called every frame. t is the game's own clock, so the music pauses, resumes and speeds up with it.
// part: {key, t, start, bpm, end, level, danger, calm} or null for silence.
export function conduct(part) {
  if (!engine || engine.ac.state !== 'running') return;
  const { ac } = engine;
  if (!part) { if (song.key) { song.key = ''; engine.drone(0, 38); } return; }
  const sd = 60 / part.bpm / 4, raw = ac.currentTime - part.t;
  // Frames arrive unevenly; smooth the link between the two clocks so the beat does not.
  if (song.key !== part.key || song.offset === null || Math.abs(raw - song.offset) > 0.06) song.offset = raw; else song.offset += (raw - song.offset) * 0.08;
  if (song.key !== part.key) { song.key = part.key; song.next = Math.max(0, Math.ceil((part.t - part.start) / sd - 0.3)); }
  const total = part.end === undefined || part.end === Infinity ? Infinity : Math.round((part.end - part.start) / sd);
  engine.drone(part.calm ? 0.12 : Math.min(1, 0.2 + part.level * 0.07 + (part.danger || 0) * 0.35), 38 + LIFT[Math.max(0, Math.min(7, part.level))]);
  while (song.next < total && part.start + song.next * sd < part.t + 0.13) {
    const at = song.offset + part.start + song.next * sd;
    if (at > ac.currentTime - 0.03) engine.sixteenth(at, song.next, { ...part, left: total - song.next });
    song.next++;
  }
}
