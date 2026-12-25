// Pure geometry: tofu is a convex polygon in the x/y plane, every slash is a line through it.

export const TOFU_W = 0.42;
export const TOFU_H = 0.5;
export const freshTofu = () => [
  [-TOFU_W / 2, 0], [TOFU_W / 2, 0], [TOFU_W / 2, TOFU_H], [-TOFU_W / 2, TOFU_H],
];

export function area(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
}
export const FULL = area(freshTofu());

export function centroid(p) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length];
    const c = x1 * y2 - x2 * y1;
    a += c; cx += (x1 + x2) * c; cy += (y1 + y2) * c;
  }
  return Math.abs(a) < 1e-9 ? [p[0]?.[0] ?? 0, p[0]?.[1] ?? 0] : [cx / (3 * a), cy / (3 * a)];
}

// Signed distance from a line crossing the board at x = at, tilted by angle from vertical.
// Positive is the right-hand side. h lifts the line's foot off the board (level sweeps use it).
export const side = (line, x, y) =>
  (x - line.at) * Math.cos(line.angle) - (y - (line.h || 0)) * Math.sin(line.angle);

function clip(p, f) {
  const out = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    const fa = f(a), fb = f(b);
    if (fa >= 0) out.push(a);
    if ((fa > 0 && fb < 0) || (fa < 0 && fb > 0)) {
      const k = fa / (fa - fb);
      out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]);
    }
  }
  return out.length >= 3 ? out : [];
}

// Gap between the tofu (standing at x) and the line. Zero or less means it is hit.
export function clearance(poly, x, line, kerf = 0) {
  let lo = Infinity, hi = -Infinity, l = Infinity, r = -Infinity;
  for (const [px, py] of poly) {
    const d = side(line, px + x, py);
    lo = Math.min(lo, d); hi = Math.max(hi, d); l = Math.min(l, px + x); r = Math.max(r, px + x);
  }
  const gap = Math.max(lo, -hi) - kerf / 2;
  return line.reach ? Math.max(gap, l - line.reach[1], line.reach[0] - r) : gap; // slashes with an end can fall short
}

// Cuts the tofu standing at x. The bigger half stays; kerf is a band lost to a heavy blade.
export function cut(poly, x, line, kerf = 0) {
  if (clearance(poly, x, line, kerf) >= -1e-6) return { kept: poly, lost: [], touched: false };
  const h = kerf / 2;
  const d = ([px, py]) => side(line, px + x, py);
  const right = clip(poly, (p) => d(p) - h);
  const left = clip(poly, (p) => -d(p) - h);
  const ar = right.length ? area(right) : 0, al = left.length ? area(left) : 0;
  const [kept, other] = ar >= al ? [right, left] : [left, right];
  const lost = other.length ? [other] : [];
  if (h > 0) {
    const band = clip(clip(poly, (p) => d(p) + h), (p) => h - d(p));
    if (band.length) lost.push(band);
  }
  return { kept: settle(kept), lost, touched: true };
}

// If the bottom was cut away the rest drops back onto the board.
export function settle(p) {
  if (!p.length) return p;
  const low = Math.min(...p.map((q) => q[1]));
  return low > 1e-6 ? p.map(([x, y]) => [x, y - low]) : p;
}
