// Going over from one movement into another, worked out in JavaScript: the same steps and the same numbers as `Fade.mix` and `Moment` of
// NeuralCharacterEngine (nce/limbs.py), which take five times as long in Python in the browser. tests/engine.mjs compares both.
// A turn is nine numbers, row by row.
// Until NeuralCharacterEngine has it as its browser part.

const UP = [0, 1, 0],
  AHEAD = [0, 0, 1],
  ONE = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const long = (a) => Math.sqrt(dot(a, a));
const unit = (a) => {
  const l = long(a);
  return l > 1e-7 ? [a[0] / l, a[1] / l, a[2] / l] : AHEAD;
};
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
const clip = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (t) => (t > 0 && t < 1 ? t * t * t * (10 + t * (6 * t - 15)) : t >= 1 ? 1 : 0);
const turn = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];
const back = (M, v) => [M[0] * v[0] + M[3] * v[1] + M[6] * v[2], M[1] * v[0] + M[4] * v[1] + M[7] * v[2], M[2] * v[0] + M[5] * v[1] + M[8] * v[2]];
const mul = (A, B) => {
  const o = new Array(9);
  for (let i = 0; i < 9; i += 3) for (let k = 0; k < 3; k++) o[i + k] = A[i] * B[k] + A[i + 1] * B[3 + k] + A[i + 2] * B[6 + k];
  return o;
};
const flip = (A) => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
const columns = (a, b, c) => [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
const column = (M, k) => [M[k], M[3 + k], M[6 + k]];

function rot(v) {
  const a = long(v);
  if (a < 1e-9) return ONE;
  const x = v[0] / a,
    y = v[1] / a,
    z = v[2] / a,
    c = Math.cos(a),
    s = Math.sin(a),
    k = 1 - c;
  return [
    c + k * x * x,
    k * x * y - s * z,
    k * x * z + s * y,
    k * x * y + s * z,
    c + k * y * y,
    k * y * z - s * x,
    k * x * z - s * y,
    k * y * z + s * x,
    c + k * z * z,
  ];
}

// x, y, z, w, with the sign that scipy gives it
function quat(M) {
  const t = M[0] + M[4] + M[8],
    d = [M[0], M[4], M[8], t];
  let c = 0;
  for (let i = 1; i < 4; i++) if (d[i] > d[c]) c = i;
  const q = [0, 0, 0, 0];
  if (c < 3) {
    const j = (c + 1) % 3,
      k = (j + 1) % 3;
    q[c] = 1 - t + 2 * M[4 * c];
    q[j] = M[3 * j + c] + M[3 * c + j];
    q[k] = M[3 * k + c] + M[3 * c + k];
    q[3] = M[3 * k + j] - M[3 * j + k];
  } else {
    q[0] = M[7] - M[5];
    q[1] = M[2] - M[6];
    q[2] = M[3] - M[1];
    q[3] = 1 + t;
  }
  const l = Math.hypot(...q);
  return q.map((v) => v / l);
}

function matrix(q) {
  const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]),
    x = q[0] / l,
    y = q[1] / l,
    z = q[2] / l,
    w = q[3] / l;
  return [
    1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
    2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
    2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y),
  ]; // prettier-ignore
}

const four = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

function between(A, B, t) {
  const a = quat(A);
  let b = quat(B);
  if (four(a, b) < 0) b = b.map((v) => -v);
  return matrix(mix(a, b, t));
}

function turnOf(M) {
  const v = [0.5 * (M[7] - M[5]), 0.5 * (M[2] - M[6]), 0.5 * (M[3] - M[1])],
    c = 0.5 * (M[0] + M[4] + M[8] - 1);
  if (c < -0.99) {
    let q = quat(M);
    if (q[3] < 0) q = q.map((x) => -x);
    const s = Math.hypot(q[0], q[1], q[2]),
      a = 2 * Math.atan2(s, q[3]);
    return s > 1e-9 ? [(q[0] / s) * a, (q[1] / s) * a, (q[2] / s) * a] : [0, 0, 0];
  }
  const s = long(v);
  if (!(s > 1e-9)) return v;
  const k = Math.atan2(s, c) / s;
  return [v[0] * k, v[1] * k, v[2] * k];
}

function twistOf(M, axis) {
  const v = [M[7] - M[5], M[2] - M[6], M[3] - M[1]],
    c = 1 + M[0] + M[4] + M[8];
  if (c < 0.02) {
    const q = quat(M),
      a = 2 * Math.atan2(dot(q, axis), q[3]) + Math.PI;
    return a - 2 * Math.PI * Math.floor(a / (2 * Math.PI)) - Math.PI;
  }
  return 2 * Math.atan2(dot(v, axis), c);
}

export class Limbs {
  // rig: { up, rest, axes: {bone: turn}, legs, arms, kids: {bone: [...]}, thigh, shin, upper, fore, arm, bends, HIPS, SPINE, CHEST, NECK, HEAD }
  constructor(rig) {
    this.r = rig;
    this.n = rig.up.length;
    this.joints_ = [...rig.legs.map((l) => l.slice(0, 3)), ...rig.arms.map((a) => a.slice(1))];
  }
  places(R, hips) {
    const { up, rest } = this.r,
      P = [hips];
    for (let j = 1; j < this.n; j++) P.push(add(P[up[j]], turn(R[up[j]], sub(rest[j], rest[up[j]]))));
    return P;
  }
  moment(R, hips) {
    const r = this.r,
      P = this.places(R, hips),
      poles = this.joints_.map(([a, b, c]) => {
        const n = unit(sub(P[c], P[a]));
        let k = sub(P[b], P[a]);
        k = add(k, n, -dot(k, n));
        return long(k) > 0.015 ? unit(k) : unit(cross(turn(R[a], column(r.axes[a], 1)), n));
      }),
      ends = [r.legs[0][2], r.legs[1][2], r.arms[0][3], r.arms[1][3]],
      m = {
        turns: [r.HIPS, r.SPINE, r.CHEST, r.NECK, r.HEAD, ...ends].map((j) => R[j]),
        places: [r.HIPS, ...ends].map((j) => P[j]),
        poles,
        toes: r.legs.map((l) => -turnOf(mul(flip(R[l[2]]), R[l[3]]))[0]),
        twist: new Array(8).fill(0),
        shrug: [
          [0, 0, 0],
          [0, 0, 0],
        ],
      };
    let plain = this.pose(m);
    m.shrug = r.arms.map((a) => turnOf(mul(flip(plain[a[0]]), R[a[0]])));
    plain = this.pose(m);
    m.twist = this.joints_.flatMap((l) => l.slice(0, 2)).map((j) => twistOf(mul(flip(plain[j]), R[j]), column(r.axes[j], 0)));
    return m;
  }
  pose(m) {
    const r = this.r,
      { up, rest } = r,
      R = new Array(this.n),
      P = [];
    [r.HIPS, r.SPINE, r.CHEST, r.NECK].forEach((j, i) => (R[j] = m.turns[i]));
    for (const j of r.kids[r.HEAD]) R[j] = m.turns[4];
    P[r.HIPS] = m.places[0];
    const on = (j) => add(P[up[j]], turn(R[up[j]], sub(rest[j], rest[up[j]])));
    for (const j of [r.SPINE, r.CHEST, r.NECK, r.HEAD]) P[j] = on(j);
    for (let s = 0; s < 2; s++) {
      const [h, , a, t] = r.legs[s],
        side = s ? -1 : 1;
      P[h] = on(h);
      this.limb(m, R, P[h], s);
      R[a] = m.turns[5 + s];
      const toes = r.bends[s] ? mul(R[a], rot([-m.toes[s], 0, 0])) : R[a];
      for (const j of r.kids[t]) R[j] = toes;
      const [c, u, , w] = r.arms[s];
      P[c] = on(c);
      const C = m.turns[2],
        reach = sub(back(C, sub(m.places[3 + s], P[c])), sub(rest[u], rest[c])),
        lift = 0.35 * clip(reach[1] / r.arm[s] + 0.2, 0, 1),
        ahead = 0.35 * clip(reach[2] / r.arm[s], -0.5, 1);
      R[c] = mul(mul(C, rot([0, -side * ahead, side * lift])), rot(m.shrug[s]));
      P[u] = on(u);
      this.limb(m, R, P[u], 2 + s);
      for (const j of r.kids[w]) R[j] = m.turns[7 + s];
    }
    return R;
  }
  limb(m, R, S, k) {
    const r = this.r,
      [first, second] = this.joints_[k],
      a = k < 2 ? r.thigh[k] : r.upper[k - 2],
      b = k < 2 ? r.shin[k] : r.fore[k - 2],
      d = sub(m.places[1 + k], S),
      pole = m.poles[k],
      D = clip(long(d), 0.08 * (a + b), 0.9999 * (a + b)),
      u = unit(d),
      x = (a * a - b * b + D * D) / (2 * D),
      y = Math.sqrt(Math.max(a * a - x * x, 0)),
      E = add(add(S, u, x), unit(add(pole, u, -dot(pole, u))), y),
      X = add(S, u, D),
      n = unit(cross(d, pole));
    [
      [first, unit(sub(E, S)), m.twist[2 * k]],
      [second, unit(sub(X, E)), m.twist[2 * k + 1]],
    ].forEach(([j, v, twist]) => {
      R[j] = mul(columns(v, n, cross(v, n)), flip(r.axes[j]));
      if (twist) R[j] = mul(R[j], rot(column(r.axes[j], 0).map((q) => q * twist)));
    });
  }
  frame(m, R, k) {
    // of a leg as a whole
    const P = this.places(R, m.places[0]),
      [a, , c] = this.joints_[k],
      u = unit(sub(P[c], P[a])),
      n = unit(cross(u, m.poles[k]));
    return columns(u, n, cross(u, n));
  }
  // R0, h0 and R1, h1: both poses; keep: what is chosen once for the whole way, {first, steps, sign}
  mix(R0, h0, R1, h1, u, keep) {
    const r = this.r,
      a = this.moment(R0, h0),
      b = this.moment(R1, h1),
      far = [0, 1].map((s) => Math.hypot(b.places[1 + s][0] - a.places[1 + s][0], b.places[1 + s][2] - a.places[1 + s][2]));
    if (keep.first < 0) {
      keep.first = far[1] > far[0] ? 1 : 0;
      keep.steps = far[0] > 0.03 && far[1] > 0.03;
    }
    const m = ease(u),
      now = [m, m];
    if (keep.steps) ((now[keep.first] = ease(Math.min(1, u / 0.55))), (now[1 - keep.first] = ease(Math.max(0, (u - 0.45) / 0.55))));
    const R = R0.map((A, j) => between(A, R1[j], m));
    for (const arm of r.arms)
      for (const j of r.kids[arm[0]]) {
        const p = r.up[j];
        R[j] = mul(R[p], between(mul(flip(R0[p]), R0[j]), mul(flip(R1[p]), R1[j]), m));
      }
    const h = mix(h0, h1, m),
      A = this.pose(a),
      B = this.pose(b),
      legs = [0, 1].map((s) => [quat(this.frame(a, A, s)), quat(this.frame(b, B, s))]);
    if (!keep.sign) keep.sign = legs.map(([p, q]) => Math.sign(four(p, q)));
    r.legs.forEach((l, s) => {
      const v = now[s],
        F = matrix(legs[s][0].map((q, i) => q * (1 - v) + legs[s][1][i] * keep.sign[s] * v)),
        foot = between(R0[l[2]], R1[l[2]], v),
        place = add(
          mix(a.places[1 + s], b.places[1 + s], v),
          UP,
          Math.min(0.07, 0.3 * far[s] * (far[s] > 0.02 ? 1 : 0)) * Math.sin(Math.PI * v) ** 2,
        ),
        pole = [-F[2], -F[5], -F[8]],
        leg = { places: [h, place, place], poles: [pole, pole], twist: mix(a.twist, b.twist, v) };
      this.limb(leg, R, add(h, turn(R[r.HIPS], sub(r.rest[l[0]], r.rest[r.HIPS]))), s);
      R[l[2]] = foot;
      const toes = a.toes[s] * (1 - v) + b.toes[s] * v,
        T = r.bends[s] ? mul(foot, rot([-toes, 0, 0])) : foot;
      for (const j of r.kids[l[3]]) R[j] = T;
    });
    return [R, h];
  }
}
