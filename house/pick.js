// What a ray meets: first the box of every part, then its triangles. A part may have been moved; the ray is moved back instead.
import { add, cross, dot, sub } from './math.js';

// a ray as the part sees it before it was moved; m: three rows of a matrix
function into(m, o, d) {
  const [a, b, c, , e, f, g, , h, i, j] = m,
    D = a * (f * j - g * i) - b * (e * j - g * h) + c * (e * i - f * h);
  const inv = [
    f * j - g * i,
    c * i - b * j,
    b * g - c * f,
    g * h - e * j,
    a * j - c * h,
    c * e - a * g,
    e * i - f * h,
    b * h - a * i,
    a * f - b * e,
  ].map((v) => v / D);
  const q = [o[0] - m[3], o[1] - m[7], o[2] - m[11]],
    by = (v) => [0, 3, 6].map((r) => inv[r] * v[0] + inv[r + 1] * v[1] + inv[r + 2] * v[2]);
  return [by(q), by(d)];
}

function meetsBox(o, d, lo, hi, most) {
  let a = 0,
    b = most;
  for (let i = 0; i < 3; i++) {
    const k = 1 / (d[i] || 1e-9),
      s = (lo[i] - 0.01 - o[i]) * k,
      t = (hi[i] + 0.01 - o[i]) * k;
    a = Math.max(a, Math.min(s, t));
    b = Math.min(b, Math.max(s, t));
  }
  return a <= b;
}

function meetsTriangles(g, o, d, most, { pos, tri }, spread) {
  const at = (i, a) => ((pos[(g.base + i) * 4 + a] / 65535) * 2 - 1) * spread;
  let best = most;
  for (let t = g.first; t < g.first + g.count; t += 3) {
    const i = tri[t],
      j = tri[t + 1],
      k = tri[t + 2],
      p = [at(i, 0), at(i, 1), at(i, 2)],
      u = [at(j, 0) - p[0], at(j, 1) - p[1], at(j, 2) - p[2]],
      v = [at(k, 0) - p[0], at(k, 1) - p[1], at(k, 2) - p[2]];
    const q = cross(d, v),
      e = dot(u, q);
    if (Math.abs(e) < 1e-12) continue;
    const w = sub(o, p),
      a = dot(w, q) / e;
    if (a < 0 || a > 1) continue;
    const r = cross(w, u),
      b = dot(d, r) / e;
    if (b < 0 || a + b > 1) continue;
    const far = dot(v, r) / e;
    if (far > 0.05 && far < best) best = far;
  }
  return best < most ? best : 0;
}

// groups: what is drawn; shown: which of it; parts: where each stands (20 numbers each, the first 12 its matrix)
export function nearest(groups, shown, parts, data, spread, from, way) {
  let best = null;
  for (const g of groups) {
    if (!shown[g.k]) continue;
    const [a, b] = into(parts.subarray(g.k * 20, g.k * 20 + 12), from, way);
    if (!meetsBox(a, b, g.lo, g.hi, best ? best.far : 1e9)) continue;
    const far = meetsTriangles(g, a, b, best ? best.far : 1e9, data, spread);
    if (far) best = { far, g, at: add(from, way, far) };
  }
  return best;
}
