// The few vectors that are needed. A place or a way is an array of three numbers.
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// a turn round an axis through a place, as three rows of a matrix (12 numbers)
export function turned(axis, angle, p) {
  const c = Math.cos(angle),
    s = Math.sin(angle),
    t = 1 - c,
    [x, y, z] = axis;
  const r = [
    c + t * x * x,
    t * x * y - s * z,
    t * x * z + s * y,
    t * x * y + s * z,
    c + t * y * y,
    t * y * z - s * x,
    t * x * z - s * y,
    t * y * z + s * x,
    c + t * z * z,
  ];
  const m = [];
  for (let i = 0; i < 3; i++) m.push(r[i * 3], r[i * 3 + 1], r[i * 3 + 2], p[i] - r[i * 3] * p[0] - r[i * 3 + 1] * p[1] - r[i * 3 + 2] * p[2]);
  return m;
}

// a camera, column by column: from the room to the screen, depth 0 to 1. high: tan of half the angle it sees upwards and downwards
export function perspective(eye, ahead, high, aspect, near = 0.05, far = 60) {
  const r = norm(cross(ahead, [0, 1, 0])),
    u = cross(r, ahead),
    wide = high * aspect,
    a = far / (far - near),
    m = [];
  for (let i = 0; i < 3; i++) m.push(r[i] / wide, u[i] / high, a * ahead[i], ahead[i]);
  m.push(-dot(r, eye) / wide, -dot(u, eye) / high, -a * dot(ahead, eye) - a * near, -dot(ahead, eye));
  return m;
}

// a camera that sees everything equally large, for shadows: `to` points towards the light, wide and deep are in metres
export function level(middle, to, wide, deep) {
  const f = norm(to).map((v) => -v),
    r = norm(cross(f, Math.abs(f[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0])),
    u = cross(r, f),
    m = [];
  for (let i = 0; i < 3; i++) m.push((r[i] * 2) / wide, (u[i] * 2) / wide, f[i] / deep, 0);
  m.push((-dot(r, middle) * 2) / wide, (-dot(u, middle) * 2) / wide, 0.5 - dot(f, middle) / deep, 1);
  return m;
}

// what a camera's matrix says about it: where it is, and its directions; right and up as long as the picture is one metre ahead
export function cameraOf(m) {
  const row = (k) => [m[k], m[4 + k], m[8 + k]],
    along = (k) => {
      const v = row(k),
        l2 = dot(v, v);
      return { way: v.map((x) => x / l2), off: -m[12 + k] };
    };
  const x = along(0),
    y = along(1),
    z = along(3);
  const eye = [0, 1, 2].map((i) => x.way[i] * x.off + y.way[i] * y.off + z.way[i] * z.off);
  return { eye, right: x.way, up: y.way, ahead: z.way };
}
