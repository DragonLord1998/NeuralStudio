// What the shaders need to know about a shape and what a file does not say: normals, how round it is, how thick, and how much of the room each point sees.
// mesh = { points (n x 3), faces (m x 3), normals? }, metres.

// Points in the same place count as one, so that no seam shows. Gives for every point the number of its place.
export function places(points) {
  const seen = new Map(),
    n = points.length / 3,
    to = new Uint32Array(n);
  let many = 0;
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(points[3 * i] * 1e5)},${Math.round(points[3 * i + 1] * 1e5)},${Math.round(points[3 * i + 2] * 1e5)}`;
    if (!seen.has(key)) seen.set(key, many++);
    to[i] = seen.get(key);
  }
  return { to, many };
}

// A function that works out the normals of the same faces again and again.
export function normalMaker({ points, faces }) {
  const { to, many } = places(points),
    sum = new Float32Array(3 * many);
  return (x, out = new Float32Array(x.length)) => {
    sum.fill(0);
    for (let f = 0; f < faces.length; f += 3) {
      const a = 3 * faces[f],
        b = 3 * faces[f + 1],
        c = 3 * faces[f + 2];
      const ux = x[b] - x[a],
        uy = x[b + 1] - x[a + 1],
        uz = x[b + 2] - x[a + 2],
        vx = x[c] - x[a],
        vy = x[c + 1] - x[a + 1],
        vz = x[c + 2] - x[a + 2];
      const nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx;
      for (let k = 0; k < 3; k++) {
        const o = 3 * to[faces[f + k]];
        sum[o] += nx;
        sum[o + 1] += ny;
        sum[o + 2] += nz;
      }
    }
    for (let i = 0; i < to.length; i++) {
      const o = 3 * to[i],
        l = 1 / (Math.hypot(sum[o], sum[o + 1], sum[o + 2]) || 1);
      out[3 * i] = sum[o] * l;
      out[3 * i + 1] = sum[o + 1] * l;
      out[3 * i + 2] = sum[o + 2] * l;
    }
    return out;
  };
}

// The pieces of a mesh that hang together, each as a list of points. from, to: only these faces.
export function piecesOf({ points, faces }, from = 0, to = faces.length / 3) {
  const { to: place, many } = places(points),
    up = Uint32Array.from({ length: many }, (_, i) => i);
  const top = (i) => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  for (let f = 3 * from; f < 3 * to; f += 3) for (let k = 1; k < 3; k++) up[top(place[faces[f + k]])] = top(place[faces[f]]);
  const pieces = new Map();
  for (const i of new Set(faces.subarray(3 * from, 3 * to))) {
    const t = top(place[i]);
    pieces.has(t) ? pieces.get(t).push(i) : pieces.set(t, [i]);
  }
  return [...pieces.values()];
}

// The faces in a grid of boxes, to find what a ray meets.
function grid({ points: x, faces }, cell) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < x.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], x[i]);
    hi[i % 3] = Math.max(hi[i % 3], x[i]);
  }
  const size = lo.map((l, a) => Math.max(1, Math.ceil((hi[a] - l) / cell) + 1)),
    starts = new Uint32Array(size[0] * size[1] * size[2] + 1);
  // Twice over all faces: first how many lie in each box, then which.
  const each = (put) => {
    for (let f = 0; f < faces.length; f += 3) {
      const from = [0, 0, 0],
        to = [0, 0, 0];
      for (let a = 0; a < 3; a++) {
        const p = x[3 * faces[f] + a],
          q = x[3 * faces[f + 1] + a],
          r = x[3 * faces[f + 2] + a];
        from[a] = Math.floor((Math.min(p, q, r) - lo[a]) / cell);
        to[a] = Math.floor((Math.max(p, q, r) - lo[a]) / cell);
      }
      for (let k = from[2]; k <= to[2]; k++)
        for (let j = from[1]; j <= to[1]; j++) for (let i = from[0]; i <= to[0]; i++) put(i + size[0] * (j + size[1] * k), f);
    }
  };
  each((box) => starts[box + 1]++);
  for (let i = 1; i < starts.length; i++) starts[i] += starts[i - 1];
  const list = new Uint32Array(starts.at(-1)),
    next = starts.slice();
  each((box, f) => (list[next[box]++] = f));
  const asked = new Uint32Array(faces.length / 3); // the last ray that met each face, as a face lies in several boxes
  let ray = 0;
  // how far it is from o along d (length 1) to the first face, at most `most`
  return (ox, oy, oz, dx, dy, dz, most) => {
    ray++;
    let i = Math.floor((ox - lo[0]) / cell),
      j = Math.floor((oy - lo[1]) / cell),
      k = Math.floor((oz - lo[2]) / cell);
    const si = dx > 0 ? 1 : -1,
      sj = dy > 0 ? 1 : -1,
      sk = dz > 0 ? 1 : -1;
    const step = (o, d, l, c, s) => (d ? (l + (c + (s > 0 ? 1 : 0)) * cell - o) / d : Infinity);
    let ti = step(ox, dx, lo[0], i, si),
      tj = step(oy, dy, lo[1], j, sj),
      tk = step(oz, dz, lo[2], k, sk),
      best = most;
    const wi = cell / Math.abs(dx || 1e-12),
      wj = cell / Math.abs(dy || 1e-12),
      wk = cell / Math.abs(dz || 1e-12);
    for (let gone = 0; gone < best;) {
      if (i >= 0 && j >= 0 && k >= 0 && i < size[0] && j < size[1] && k < size[2]) {
        const box = i + size[0] * (j + size[1] * k);
        for (let e = starts[box]; e < starts[box + 1]; e++) {
          const f = list[e];
          if (asked[f / 3] === ray) continue;
          asked[f / 3] = ray;
          const a = 3 * faces[f],
            b = 3 * faces[f + 1],
            c = 3 * faces[f + 2];
          const ex = x[b] - x[a],
            ey = x[b + 1] - x[a + 1],
            ez = x[b + 2] - x[a + 2],
            fx = x[c] - x[a],
            fy = x[c + 1] - x[a + 1],
            fz = x[c + 2] - x[a + 2];
          const px = dy * fz - dz * fy,
            py = dz * fx - dx * fz,
            pz = dx * fy - dy * fx,
            det = ex * px + ey * py + ez * pz;
          if (Math.abs(det) < 1e-14) continue;
          const tx = ox - x[a],
            ty = oy - x[a + 1],
            tz = oz - x[a + 2],
            u = (tx * px + ty * py + tz * pz) / det;
          if (u < 0 || u > 1) continue;
          const qx = ty * ez - tz * ey,
            qy = tz * ex - tx * ez,
            qz = tx * ey - ty * ex,
            v = (dx * qx + dy * qy + dz * qz) / det;
          if (v < 0 || u + v > 1) continue;
          const t = (fx * qx + fy * qy + fz * qz) / det;
          if (t > 1e-5 && t < best) best = t;
        }
      } else if (
        (i < 0 && si < 0) ||
        (j < 0 && sj < 0) ||
        (k < 0 && sk < 0) ||
        (i >= size[0] && si > 0) ||
        (j >= size[1] && sj > 0) ||
        (k >= size[2] && sk > 0)
      )
        break; // on its way out
      gone = Math.min(ti, tj, tk);
      if (ti <= tj && ti <= tk) {
        i += si;
        ti += wi;
      } else if (tj <= tk) {
        j += sj;
        tj += wj;
      } else {
        k += sk;
        tk += wk;
      }
    }
    return best;
  };
}

// Four numbers for every point: 1 / radius (per metre, 0 where it is flat or hollow), thickness (metres, at most 0.1), how open it is (0 to 1), 0.
// A second or so for a whole body, so keep the result: mesh.shape = shapeOf(mesh).
export function shapeOf(mesh, { rays = 14, reach = 0.12 } = {}) {
  const { points: x, faces } = mesh,
    normals = mesh.normals || normalMaker(mesh)(x),
    { to, many } = places(x),
    n = x.length / 3;
  const first = new Int32Array(many).fill(-1);
  for (let i = 0; i < n; i++) if (first[to[i]] < 0) first[to[i]] = i;
  const ends = new Set();
  for (let f = 0; f < faces.length; f += 3)
    for (let k = 0; k < 3; k++) {
      const a = to[faces[f + k]],
        b = to[faces[f + ((k + 1) % 3)]];
      if (a !== b) ends.add(Math.min(a, b) * many + Math.max(a, b));
    }
  const edges = [...ends].map((e) => [Math.floor(e / many), e % many]);
  const curve = new Float32Array(many),
    thick = new Float32Array(many),
    open = new Float32Array(many),
    count = new Float32Array(many);
  for (const [p, q] of edges) {
    const a = 3 * first[p],
      b = 3 * first[q];
    let up = 0,
      far = 0;
    for (let c = 0; c < 3; c++) {
      const d = x[b + c] - x[a + c];
      up += (normals[b + c] - normals[a + c]) * d;
      far += d * d;
    }
    const k = up / Math.max(far, 1e-12);
    curve[p] += k;
    curve[q] += k;
    count[p]++;
    count[q]++;
  }
  const meets = grid(mesh, 0.006),
    ways = [];
  for (let i = 0; i < rays; i++) {
    // evenly over the half ball, more where they count more
    const r = Math.sqrt((i + 0.5) / rays),
      t = i * 2.39996;
    ways.push([r * Math.cos(t), r * Math.sin(t), Math.sqrt(1 - r * r)]);
  }
  for (let p = 0; p < many; p++) {
    const o = 3 * first[p];
    if (o < 0 || !count[p]) continue; // no face has it
    curve[p] = Math.max(0, curve[p] / Math.max(count[p], 1));
    const n0 = normals[o],
      n1 = normals[o + 1],
      n2 = normals[o + 2],
      px = x[o],
      py = x[o + 1],
      pz = x[o + 2];
    thick[p] = meets(px - n0 * 2e-4, py - n1 * 2e-4, pz - n2 * 2e-4, -n0, -n1, -n2, 0.1);
    let ux = n1,
      uy = -n0,
      uz = 0;
    if (Math.abs(n2) > 0.9) [ux, uy, uz] = [0, n2, -n1];
    const l = 1 / Math.hypot(ux, uy, uz);
    ux *= l;
    uy *= l;
    uz *= l;
    const vx = n1 * uz - n2 * uy,
      vy = n2 * ux - n0 * uz,
      vz = n0 * uy - n1 * ux;
    for (const [a, b, c] of ways) {
      const d = meets(
        px + n0 * 8e-4,
        py + n1 * 8e-4,
        pz + n2 * 8e-4,
        a * ux + b * vx + c * n0,
        a * uy + b * vy + c * n1,
        a * uz + b * vz + c * n2,
        reach,
      );
      open[p] += Math.min(1, d / reach) / rays;
    }
  }
  // Single rays and single edges are coarse: the middle of the neighbours, a few times.
  const smooth = (v, rounds) => {
    for (let r = 0; r < rounds; r++) {
      const s = new Float32Array(many);
      for (const [p, q] of edges) {
        s[p] += v[q];
        s[q] += v[p];
      }
      for (let p = 0; p < many; p++) if (count[p]) v[p] = 0.5 * v[p] + (0.5 * s[p]) / count[p];
    }
  };
  smooth(curve, 2);
  // thin parts count: an ear stays an ear next to the head
  for (let p = 0; p < many; p++) thick[p] = Math.log(thick[p]);
  smooth(thick, 2);
  for (let p = 0; p < many; p++) thick[p] = Math.exp(thick[p]);
  smooth(open, 2);
  const out = new Float32Array(4 * n);
  for (let i = 0; i < n; i++) out.set([curve[to[i]], thick[to[i]], open[to[i]], 0], 4 * i);
  return out;
}
