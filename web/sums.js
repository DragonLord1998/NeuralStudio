// Sums that numpy does too slowly in the browser: how the joints have to pull, and nearest points.
// Until NeuralCharacterEngine has them.

// the lower half L of H = L Lt, in place; n x n numbers, row by row
function halve(H, n) {
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let s = H[i * n + j];
      for (let k = 0; k < j; k++) s -= H[i * n + k] * H[j * n + k];
      if (i === j) {
        if (!(s > 0)) return false;
        H[i * n + i] = Math.sqrt(s);
      } else H[i * n + j] = s / H[j * n + j];
    }
  return true;
}
const down = (L, n, b) => {
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i * n + k] * b[k];
    b[i] = s / L[i * n + i];
  }
  return b;
};
const up = (L, n, b) => {
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let k = i + 1; k < n; k++) s -= L[k * n + i] * b[k];
    b[i] = s / L[i * n + i];
  }
  return b;
};

// the f >= 0 with the least f S f / 2 - r f: first a guess which of them press, then corrected until it fits (nce/body.py: positive)
export function positive(S, r, start, rounds = 60) {
  const n = r.length;
  let on = Array.from({ length: n }, (_, i) => (start && start.length === n ? start[i] > 1e-9 : true));
  const f = new Float64Array(n),
    most = 1 + Math.max(...Array.from(r, Math.abs));
  for (let k = 0; k < rounds; k++) {
    f.fill(0);
    const i = [];
    for (let a = 0; a < n; a++) if (on[a]) i.push(a);
    const m = i.length;
    if (m) {
      const H = new Float64Array(m * m),
        b = new Float64Array(m);
      for (let a = 0; a < m; a++) {
        b[a] = r[i[a]];
        for (let c = 0; c < m; c++) H[a * m + c] = S[i[a] * n + i[c]];
      }
      halve(H, m);
      up(H, m, down(H, m, b)).forEach((v, a) => (f[i[a]] = v));
    }
    let last = -1;
    const bad = [],
      more = [];
    for (let a = 0; a < n; a++) {
      let g = r[a];
      for (let c = 0; c < n; c++) g -= S[a * n + c] * f[c];
      bad.push(f[a] < -1e-9);
      more.push(!on[a] && g > 1e-7 * most);
      if (bad[a] || more[a]) last = a;
    }
    if (last < 0) return f;
    if (k < 12) on = on.map((v, a) => (v && !bad[a]) || more[a]);
    else on[last] = !on[last]; // one after the other, so that it cannot go round in circles
  }
  return f.map((v) => Math.max(v, 0));
}

// All wishes about how the body moves, weighed against each other (nce/body.py: Balance.solve).
// J: rows x n, how each wish depends on the joints; w: how heavy it is; a: what it should give; M: n x n masses; h: n; C: edges of the
// feet that stand, each n numbers; soft: how much each edge gives; total: kg. -> { pull: n - 6, f }
export function weigh(J, w, a, n, M, h, C, soft, total, last) {
  const H = new Float64Array(n * n),
    g = new Float64Array(n),
    rows = w.length,
    at = [];
  for (let r = 0; r < rows; r++) {
    at.length = 0;
    const o = r * n;
    for (let i = 0; i < n; i++) if (J[o + i] !== 0) at.push(i);
    for (let i = 0; i < at.length; i++) {
      const v = w[r] * J[o + at[i]],
        to = at[i] * n;
      g[at[i]] += v * a[r];
      for (let k = 0; k <= i; k++) H[to + at[k]] += v * J[o + at[k]];
    }
  }
  const heavy = 60 * 60,
    scale = 1 / total; // the trunk has no joint to the world: only the floor moves it as a whole
  for (let i = 0; i < n; i++) H[i * n + i] += 1e-4;
  for (let r = 0; r < 6; r++)
    for (let i = 0; i < n; i++) {
      const v = heavy * M[r * n + i] * scale;
      g[i] -= v * h[r] * scale;
      for (let k = 0; k <= i; k++) H[i * n + k] += v * M[r * n + k] * scale;
    }
  halve(H, n);
  const m = C.length;
  let f = null,
    x;
  if (m) {
    const U = C.map((c) => {
      const b = new Float64Array(n);
      for (let r = 0; r < 6; r++) for (let i = 0; i < n; i++) b[i] += heavy * M[r * n + i] * scale * c[r] * scale;
      return down(H, n, b);
    });
    const y = down(H, n, g),
      S = new Float64Array(m * m),
      r = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      for (let q = 0; q < 6; q++) r[i] += heavy * C[i][q] * scale * h[q] * scale;
      for (let k = 0; k < n; k++) r[i] += U[i][k] * y[k];
      for (let j = 0; j <= i; j++) {
        let s = 0;
        for (let q = 0; q < 6; q++) s += heavy * C[i][q] * C[j][q] * scale * scale;
        for (let k = 0; k < n; k++) s -= U[i][k] * U[j][k];
        S[i * m + j] = S[j * m + i] = s;
      }
      S[i * m + i] += soft[i] * heavy;
    }
    f = positive(S, r, last);
    for (let i = 0; i < m; i++) for (let k = 0; k < n; k++) y[k] += U[i][k] * f[i];
    x = up(H, n, y);
  } else x = up(H, n, down(H, n, g));
  const pull = new Float64Array(n - 6);
  for (let i = 6; i < n; i++) {
    let s = h[i];
    for (let k = 0; k < n; k++) s += M[i * n + k] * x[k];
    for (let e = 0; e < m; e++) s -= C[e][i] * f[e];
    pull[i - 6] = s;
  }
  return { pull, f };
}

// The k nearest of the points a (n x dim) for every point of b (m x dim). A grid over the first three numbers of each
export function nearest(a, b, n, m, dim, k, far, which) {
  const lo = [0, 1, 2].map((q) => a[q]),
    hi = [...lo];
  for (let i = 0; i < n; i++)
    for (let q = 0; q < 3; q++) {
      const v = a[i * dim + q];
      if (v < lo[q]) lo[q] = v;
      if (v > hi[q]) hi[q] = v;
    }
  const wide = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9),
    cell = wide / Math.min(120, Math.max(1, Math.sqrt(n / 4))),
    N = lo.map((v, q) => Math.floor((hi[q] - v) / cell) + 1),
    at = (i, q, p) => Math.min(N[q] - 1, Math.max(0, Math.floor((p[i * dim + q] - lo[q]) / cell))),
    start = new Int32Array(N[0] * N[1] * N[2] + 1),
    own = new Int32Array(n);
  for (let i = 0; i < n; i++) start[(own[i] = (at(i, 0, a) * N[1] + at(i, 1, a)) * N[2] + at(i, 2, a)) + 1]++;
  for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
  const next = start.slice(),
    list = new Int32Array(n);
  for (let i = 0; i < n; i++) list[next[own[i]]++] = i;
  const D = new Float64Array(k),
    I = new Int32Array(k),
    most = Math.max(...N);
  for (let j = 0; j < m; j++) {
    D.fill(Infinity);
    const c = [at(j, 0, b), at(j, 1, b), at(j, 2, b)];
    for (let r = 0; r <= most; r++) {
      const from = c.map((v) => Math.max(0, v - r)),
        to = c.map((v, q) => Math.min(N[q] - 1, v + r));
      for (let x = from[0]; x <= to[0]; x++)
        for (let y = from[1]; y <= to[1]; y++) {
          const edge = Math.abs(x - c[0]) === r || Math.abs(y - c[1]) === r;
          for (let z = from[2]; z <= to[2]; z++) {
            if (!edge && Math.abs(z - c[2]) !== r) continue;
            const o = (x * N[1] + y) * N[2] + z;
            for (let q = start[o]; q < start[o + 1]; q++) {
              const i = list[q];
              let s = 0;
              for (let e = 0; e < dim; e++) {
                const v = a[i * dim + e] - b[j * dim + e];
                s += v * v;
              }
              if (s >= D[k - 1]) continue;
              let p = k - 1;
              while (p > 0 && D[p - 1] > s) ((D[p] = D[p - 1]), (I[p] = I[p - 1]), p--);
              D[p] = s;
              I[p] = i;
            }
          }
        }
      // nothing beyond this ring can be closer than its border
      let border = Infinity;
      for (let q = 0; q < 3; q++) {
        const p = b[j * dim + q] - lo[q];
        if (c[q] - r > 0) border = Math.min(border, p - (c[q] - r) * cell);
        if (c[q] + r < N[q] - 1) border = Math.min(border, (c[q] + r + 1) * cell - p);
      }
      if (border === Infinity || (border > 0 && D[k - 1] <= border * border)) break;
    }
    for (let q = 0; q < k; q++) ((far[j * k + q] = Math.sqrt(D[q])), (which[j * k + q] = I[q]));
  }
}
