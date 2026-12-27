// What lies under the skin of a character: soft parts that hang and swing (NeuralBody, js/tissue.js), and a chest and belly that grow with the breath.
// It gives the way every point of the file goes before the bones move it, and the normals that belong to it. tools/soft.py wrote the file for it.
import { Tissue } from './body/tissue.js';
import { places } from './shaders/mesh.js';

const WAY = 0.5, // of the way NeuralBody lets a place go: beyond that the skin of a large soft part creases in a jump
  EVENED = 20; // times the skin is evened out: the soft layer has a point every 20 mm, and between two of them skin must not fold over itself
const SOFTEST = 1.9; // times softer than the file, together with what a place is already: NeuralBody was trained up to 1.7

function read(buffer) {
  const bytes = new Uint8Array(buffer),
    end = bytes.indexOf(10) + 1,
    out = { shape: {} },
    kinds = { b: Uint8Array, h: Int16Array, f: Float32Array, i: Int32Array };
  for (const [name, [kind, at, shape]] of Object.entries(JSON.parse(new TextDecoder().decode(bytes.subarray(0, end))).arrays)) {
    const from = end + at,
      Kind = kinds[kind],
      size = shape.reduce((a, b) => a * b, 1);
    out[name] = new Kind(buffer.slice(from, from + size * Kind.BYTES_PER_ELEMENT));
    out.shape[name] = shape;
  }
  return out;
}

// a row of numbers times a table, and more numbers on top
function times(row, table, plus, out) {
  const n = out.length;
  for (let k = 0; k < n; k++) {
    let sum = plus[k];
    for (let i = 0; i < row.length; i++) sum += row[i] * table[i * n + k];
    out[k] = sum;
  }
  return out;
}

// Movements are not as smooth as flesh would have them: a foot that is set down stops within one moment, with many times its weight. What pulls at
// a place is limited to what flesh and suit let through (tools/soft.py says how much, less on the legs), and comes a little softened.
const EVENS = 0.5; // of the pull is still that of the last sixtieth of a second
class Flesh extends Tissue {
  constructor(file, bears) {
    super(file);
    this.bears = bears;
  }

  clear() {
    super.clear();
    this.felt = null;
  }

  load(axes, axes0, t, speeding) {
    const felt = (this.felt ||= new Float64Array(speeding.length));
    for (let i = 0; i < this.n; i++) {
      const o = 3 * i,
        most = 9.81 * this.bears[i],
        much = Math.hypot(speeding[o], speeding[o + 1], speeding[o + 2]),
        less = much > 1e-6 ? (most * Math.tanh(much / most)) / much : 1;
      for (let k = o; k < o + 3; k++) felt[k] = EVENS * felt[k] + (1 - EVENS) * less * speeding[k];
    }
    return super.load(axes, axes0, t, felt);
  }
}

export class Under {
  // file: people/<name>.soft; mesh: { points, normals, faces } as the page draws them
  constructor(file, mesh) {
    const d = (this.d = read(file));
    this.tissue = new Flesh(d.tissue.buffer, d.bears);
    this.n = mesh.points.length / 3;
    if (this.tissue.offset.length !== 3 * this.n) throw Error('the soft parts were made for another file');
    this.tissue.d.most.forEach((v, i, most) => (most[i] = WAY * v));
    this.own = this.tissue.d.hold.slice(); // what each place bears of its weight in the file
    this.network = this.tissue.network;
    this.mesh = mesh;
    this.stirs(mesh);
    this.soft = 1;
    this.alone = false;
  }

  // The points that can move at all, and the faces round them: the rest of the body keeps its normals.
  stirs({ points, faces, normals }) {
    const { d, tissue } = this,
      { one, lay_at } = tissue.d,
      { to, many } = places(points),
      moves = new Uint8Array(many);
    for (let i = 0; i < this.n; i++) if (lay_at[one[i] + 1] > lay_at[one[i]]) moves[to[i]] = 1;
    for (const i of d.breath_at) moves[to[i]] = 1;
    const touched = (marks) => {
      const out = new Uint8Array(many);
      for (let f = 0; f < faces.length; f += 3) {
        const c = [to[faces[f]], to[faces[f + 1]], to[faces[f + 2]]];
        if (c.some((k) => marks[k])) for (const k of c) out[k] = 1;
      }
      return out;
    };
    const turns = touched(moves); // whose normal can change
    this.faces = faces.filter((_, k) => ((f) => turns[to[faces[f]]] || turns[to[faces[f + 1]]] || turns[to[faces[f + 2]]])(k - (k % 3)));
    this.at = Uint32Array.from({ length: this.n }, (_, i) => i).filter((i) => turns[to[i]]);
    this.moving = this.at.filter((i) => moves[to[i]]);
    this.to = to;
    this.beside(moves);
    this.sum = new Float32Array(3 * many);
    this.x = Float32Array.from(points);
    this.flat = this.sums(this.x).slice(); // the normals of the file are smoother than those of its faces, so only what changes is added to them
    this.home = Float32Array.from(normals);
    this.by = new Float32Array(3 * this.n);
  }

  // the places that move, and which places lie round each of them
  beside(moves) {
    const { faces, to, moving } = this,
      number = new Map(),
      round = [];
    for (const i of moving) if (!number.has(to[i])) (number.set(to[i], round.length), round.push(new Set()));
    const still = round.length; // one more place stands for all that never move
    for (let k = 0; k < faces.length; k++) {
      const a = to[faces[k]],
        b = to[faces[k % 3 < 2 ? k + 1 : k - 2]];
      if (a === b) continue;
      if (moves[a]) round[number.get(a)].add(moves[b] ? number.get(b) : `still ${b}`);
      if (moves[b]) round[number.get(b)].add(moves[a] ? number.get(a) : `still ${a}`);
    }
    this.place = Uint32Array.from(moving, (i) => number.get(to[i]));
    this.round_at = new Uint32Array(still + 1);
    round.forEach((s, p) => (this.round_at[p + 1] = this.round_at[p] + s.size));
    this.round = Uint32Array.from(round.flatMap((s) => [...s].map((v) => (typeof v === 'string' ? still : v))));
    this.ways = [new Float32Array(3 * still + 3), new Float32Array(3 * still + 3)];
  }

  // every place goes a little more the way of those round it
  even(by) {
    const { moving, place, round, round_at } = this,
      many = round_at.length - 1;
    let [now, next] = this.ways;
    for (let k = 0; k < moving.length; k++) for (let q = 0; q < 3; q++) now[3 * place[k] + q] = by[3 * moving[k] + q];
    for (let times = 0; times < EVENED; times++) {
      for (let p = 0; p < many; p++) {
        let x = 0,
          y = 0,
          z = 0;
        const from = round_at[p],
          to = round_at[p + 1],
          much = 0.6 / (to - from);
        for (let k = from; k < to; k++) {
          const o = 3 * round[k];
          x += now[o];
          y += now[o + 1];
          z += now[o + 2];
        }
        next[3 * p] = 0.4 * now[3 * p] + much * x;
        next[3 * p + 1] = 0.4 * now[3 * p + 1] + much * y;
        next[3 * p + 2] = 0.4 * now[3 * p + 2] + much * z;
      }
      [now, next] = [next, now];
    }
    for (let k = 0; k < moving.length; k++) for (let q = 0; q < 3; q++) by[3 * moving[k] + q] = now[3 * place[k] + q];
  }

  // normals of the places that can turn, from the faces
  sums(x) {
    const { faces, to, sum, at } = this;
    sum.fill(0);
    for (let f = 0; f < faces.length; f += 3) {
      const a = 3 * faces[f],
        b = 3 * faces[f + 1],
        c = 3 * faces[f + 2],
        ux = x[b] - x[a],
        uy = x[b + 1] - x[a + 1],
        uz = x[b + 2] - x[a + 2],
        vx = x[c] - x[a],
        vy = x[c + 1] - x[a + 1],
        vz = x[c + 2] - x[a + 2],
        nx = uy * vz - uz * vy,
        ny = uz * vx - ux * vz,
        nz = ux * vy - uy * vx;
      for (let k = 0; k < 3; k++) {
        const o = 3 * to[faces[f + k]];
        sum[o] += nx;
        sum[o + 1] += ny;
        sum[o + 2] += nz;
      }
    }
    const out = (this.turned ||= new Float32Array(3 * this.n));
    for (let k = 0; k < at.length; k++) {
      const i = 3 * at[k],
        o = 3 * to[at[k]],
        l = 1 / (Math.hypot(sum[o], sum[o + 1], sum[o + 2]) || 1);
      out[i] = sum[o] * l;
      out[i + 1] = sum[o + 1] * l;
      out[i + 2] = sum[o + 2] * l;
    }
    return out;
  }

  /* How soft the flesh is: 1 as NeuralBody has it for this body, 2 twice as soft. alone: every place is a spring of its own, without the network,
     for a device that is too slow for it. NeuralBody writes springs for one firmness into its file; this is Tissue.tense() of its Python side. */
  firm(soft = this.soft, alone = this.alone) {
    const { d, tissue, own } = this,
      { a, b, c, size, still, known, hold } = tissue.d,
      tune = (k) => d[(alone ? 'alone_' : '') + k],
      row = new Float32Array(9),
      h = new Float32Array(tune('tune1_start').length),
      t = new Float32Array(6),
      G = 9.81,
      STEP = 1 / 60;
    this.soft = soft;
    this.alone = alone;
    tissue.network = this.network && !alone;
    for (let i = 0; i < tissue.n; i++) {
      // a place that hangs already is not made much softer: a suit would hold it
      const is = 1 / Math.max(1e-6, Math.hypot(own[3 * i], own[3 * i + 1], own[3 * i + 2])),
        softer = Math.min(soft, Math.max(1, SOFTEST / is)),
        more = -Math.log(softer);
      for (let k = 0; k < 9; k++) row[k] = d.like[9 * i + k];
      row[0] += more / 2;
      row[3] += more;
      times(row, tune('tune1'), tune('tune1_start'), h);
      for (let k = 0; k < h.length; k++) h[k] = Math.tanh(h[k]);
      times(h, tune('tune2'), tune('tune2_start'), t);
      let up = 0,
        down = 0;
      for (let q = 0; q < 3; q++) {
        const k = 3 * i + q,
          w = (d.own[i] / Math.sqrt(softer)) * Math.exp(1.2 * Math.tanh(t[q])),
          z = 0.32 * Math.exp(1.1 * Math.tanh(t[3 + q])),
          e = Math.exp(-z * w * STEP);
        a[k] = 2 * e * Math.cos(w * STEP * Math.sqrt(1 - z * z));
        b[k] = -e * e;
        c[k] = ((1 - a[k] - b[k]) * G) / (w * w);
        hold[k] = own[k] / softer;
        up += c[k];
        down += 1 - a[k] - b[k];
      }
      size[i] = up / down;
      if (this.network) {
        const width = d.start.length,
          to = known.subarray(width * i, width * (i + 1));
        times(row, d.static, d.start, to);
      }
    }
    if (tissue.network) {
      tissue.seen.fill(0);
      still.set(tissue.correct());
    }
    tissue.fix.fill(0);
  }

  // One moment. matrices: bones x 12, dt: seconds since the last one, air: litres in the lungs. -> { by, normals }: 3 numbers for each point
  step(matrices, dt, air, by = new Float32Array(3 * this.n), normals = new Float32Array(3 * this.n)) {
    const { moving, at, x, flat, home } = this,
      points = this.mesh.points;
    by.set(this.tissue.step(matrices, dt));
    this.even(by);
    this.breathe(air, by);
    for (let k = 0; k < moving.length; k++) for (let i = 3 * moving[k], e = i + 3; i < e; i++) x[i] = points[i] + by[i];
    const turned = this.sums(x);
    normals.set(home);
    for (let k = 0; k < at.length; k++) {
      const i = 3 * at[k],
        nx = home[i] + turned[i] - flat[i],
        ny = home[i + 1] + turned[i + 1] - flat[i + 1],
        nz = home[i + 2] + turned[i + 2] - flat[i + 2],
        l = 1 / (Math.hypot(nx, ny, nz) || 1);
      normals[i] = nx * l;
      normals[i + 1] = ny * l;
      normals[i + 2] = nz * l;
    }
    return { by, normals };
  }

  breathe(air, by) {
    const { d } = this,
      { breath_at: at, breath: much, breath_by: way } = d,
      parts = d.shape.breath[1],
      last = d.air.length - 1,
      t = Math.min(Math.max(air / d.air[1], 0), last - 1e-6),
      s = Math.floor(t),
      wide = 3 * at.length;
    for (let r = 0; r < parts; r++) {
      const v = much[parts * s + r] + (t - s) * (much[parts * (s + 1) + r] - much[parts * s + r]);
      for (let k = 0; k < at.length; k++) {
        const i = 3 * at[k],
          o = r * wide + 3 * k;
        by[i] += v * way[o];
        by[i + 1] += v * way[o + 1];
        by[i + 2] += v * way[o + 2];
      }
    }
  }
}
