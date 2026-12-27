// Where one can walk, and the way from one place to another. The floor is a grid of cells, each free or not (`walk` in the plan).
// Places are [x, z]. The same rules as in python/neuralhome/flat.py.
const SHY = 0.3, // metres: closer to a wall than this, beyond the free edge, a way counts as longer
  SHYNESS = 1.5, // so many times longer right at the edge
  STEP = 0.025; // metres between two looks along a line

export class Ways {
  constructor(walk) {
    Object.assign(this, { cell: walk.cell, x0: walk.x0, z0: walk.z0, nx: walk.nx, nz: walk.nz });
    const bytes = Uint8Array.from(atob(walk.free), (c) => c.charCodeAt(0)),
      n = walk.nx * walk.nz;
    this.free = new Uint8Array(n);
    for (let i = 0; i < n; i++) this.free[i] = (bytes[i >> 3] >> (i & 7)) & 1;
    this.room = this.howFar();
  }

  // metres from every cell to the next blocked one
  howFar() {
    const { nx, nz, free, cell } = this,
      out = new Float32Array(nx * nz),
      most = Math.ceil((SHY + 2 * cell) / cell);
    for (let z = 0; z < nz; z++)
      for (let x = 0; x < nx; x++) {
        if (!free[z * nx + x]) continue;
        let best = most;
        for (let b = -most; b <= most; b++)
          for (let a = -most; a <= most; a++) {
            const inside = z + b >= 0 && z + b < nz && x + a >= 0 && x + a < nx;
            if (!inside || !free[(z + b) * nx + x + a]) best = Math.min(best, Math.hypot(a, b));
          }
        out[z * nx + x] = best * cell;
      }
    return out;
  }

  // the cell of a place, or -1
  at([x, z]) {
    const i = Math.floor((x - this.x0) / this.cell),
      k = Math.floor((z - this.z0) / this.cell);
    return i < 0 || k < 0 || i >= this.nx || k >= this.nz ? -1 : k * this.nx + i;
  }

  middle(k) {
    return [this.x0 + ((k % this.nx) + 0.5) * this.cell, this.z0 + (Math.floor(k / this.nx) + 0.5) * this.cell];
  }

  isFree(p) {
    const k = this.at(p);
    return k >= 0 && this.free[k] === 1;
  }

  // the free place closest to this one
  near(p) {
    if (this.isFree(p)) return [...p];
    const half = this.cell / 2 - 1e-3;
    let best = null,
      far = 1e9;
    for (let k = 0; k < this.free.length; k++) {
      if (!this.free[k]) continue;
      const c = this.middle(k).map((v, i) => v + Math.max(-half, Math.min(half, p[i] - v))),
        d = Math.hypot(c[0] - p[0], c[1] - p[1]);
      if (d < far) ((far = d), (best = c));
    }
    return best;
  }

  // the least room along a straight line; 0 if it leads through something
  roomy(a, b) {
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / STEP) + 1);
    let least = 1e9;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1),
        k = this.at([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      if (k < 0 || !this.free[k]) return 0;
      least = Math.min(least, this.room[k]);
    }
    return least;
  }

  seen(a, b) {
    return this.roomy(a, b) > 0;
  }

  // from a towards b, along walls and furniture
  slide(a, b) {
    const from = this.near(a);
    const asFar = (p, q) => {
      for (let t = 1; t > 0.05; t -= 1 / 12) {
        const r = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
        if (this.seen(p, r)) return r;
      }
      return p;
    };
    const first = asFar(from, b),
      ends = [first, asFar(first, [b[0], first[1]]), asFar(first, [first[0], b[1]])];
    const off = (e) => Math.hypot(e[0] - b[0], e[1] - b[1]);
    return ends.reduce((p, q) => (off(q) < off(p) - 1e-9 ? q : p));
  }

  // places to walk along, from a to b, or null; b itself may lie closer to furniture than one can walk
  way(a, b) {
    const first = this.near(a),
      last = this.near(b);
    if (this.seen(first, last)) return tidy([a, first, last, b]);
    const cells = this.cells(this.at(first), this.at(last));
    if (!cells) return null;
    const points = [first, ...cells.slice(1, -1).map((k) => this.middle(k)), last];
    return tidy([a, ...this.taut(points), b]);
  }

  // Dijkstra's shortest way over the cells; close to walls it counts longer
  cells(from, to) {
    const { nx, nz, free, room, cell } = this,
      n = nx * nz,
      far = new Float64Array(n).fill(Infinity),
      back = new Int32Array(n).fill(-1);
    const cost = (k) => 1 + SHYNESS * Math.max(0, Math.min(1, 1 - (room[k] - cell) / SHY));
    const heap = [[0, from]];
    far[from] = 0;
    while (heap.length) {
      const [d, k] = pop(heap);
      if (k === to) break;
      if (d > far[k]) continue;
      const x = k % nx,
        z = (k - x) / nx;
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          if ((!a && !b) || x + a < 0 || x + a >= nx || z + b < 0 || z + b >= nz) continue;
          const q = k + b * nx + a;
          if (!free[q] || (a && b && (!free[k + a] || !free[k + b * nx]))) continue; // not across the corner of something
          const e = d + ((cost(k) + cost(q)) / 2) * Math.hypot(a, b) * cell;
          if (e < far[q] - 1e-12) ((far[q] = e), (back[q] = k), push(heap, [e, q]));
        }
    }
    if (!Number.isFinite(far[to])) return null;
    const out = [to];
    while (out[out.length - 1] !== from) out.push(back[out[out.length - 1]]);
    return out.reverse();
  }

  // a string through these places, pulled tight, but not tighter to a wall than the places themselves
  taut(points) {
    const out = [points[0]],
      room = points.map((p) => this.room[this.at(p)]);
    let i = 0;
    while (i < points.length - 1) {
      let k = i + 1;
      for (let j = points.length - 1; j > i + 1; j--) {
        const least = Math.min(SHY, ...room.slice(i, j + 1));
        if (this.roomy(points[i], points[j]) >= least - 1e-6) {
          k = j;
          break;
        }
      }
      out.push(points[k]);
      i = k;
    }
    return out;
  }
}

function tidy(points) {
  const out = [points[0]];
  for (const p of points.slice(1)) if (Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 0.02) out.push(p);
  if (out.length === 1) out.push(points[points.length - 1]);
  out[out.length - 1] = points[points.length - 1];
  return out.map((p) => [...p]);
}

// the smallest first
function push(heap, v) {
  let i = heap.push(v) - 1;
  while (i && heap[(i - 1) >> 1][0] > v[0]) ((heap[i] = heap[(i - 1) >> 1]), (i = (i - 1) >> 1));
  heap[i] = v;
}
function pop(heap) {
  const top = heap[0],
    v = heap.pop();
  if (!heap.length) return top;
  let i = 0;
  for (;;) {
    let k = 2 * i + 1;
    if (k >= heap.length) break;
    if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++;
    if (heap[k][0] >= v[0]) break;
    heap[i] = heap[k];
    i = k;
  }
  heap[i] = v;
  return top;
}
