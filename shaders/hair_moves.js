// Runs the passes of hair_moves.wgsl.js: hair that swings, lies on the body, hangs heavily when it is wet and comes to rest.
import { filled, shader } from './stage.js';
import { hairMoves } from './hair_moves.wgsl.js';

const STEP = 1 / 120, // seconds; the same numbers as in the shader
  GRAVITY = 9.81,
  PASSED = 0.92,
  AIR = 0.9,
  CALM = 0.32;
const ABOVE = 0.0035, // metres between guides and skin, unless combed closer
  FREE = 0.025; // metres from the root in which the root alone holds a strand
const SOAKS = 1.2; // seconds that water takes to go through the hair
const EVERY = 4, // one guide in so many looks for skin in each picture
  TOGETHER = 16;

// Pieces of the surface that hair can reach, one and a half centimetres apart on the head, three elsewhere: { count, at, normal (count x 3), like (the point of the mesh whose bones each follows) }.
export function stopsOf({ points: x, normals: n }, { guides, guidePoints: K }, list) {
  const G = guides.length / 3 / K,
    root = [0, 1, 2].map((a) => Array.from({ length: G }, (_, g) => guides[3 * g * K + a]).reduce((s, v) => s + v / G, 0));
  let reach = 0;
  for (let i = 0; i < guides.length; i += 3)
    reach = Math.max(reach, Math.hypot(guides[i] - root[0], guides[i + 1] - root[1], guides[i + 2] - root[2]));
  const cells = new Map();
  for (const i of list) {
    const o = 3 * i;
    const far = Math.hypot(x[o] - root[0], x[o + 1] - root[1], x[o + 2] - root[2]);
    if (far > reach + 0.12) continue;
    const cell = far < 0.16 ? 0.016 : 0.03, // a face has smaller shapes than a back
      at = [0, 1, 2].map((a) => Math.floor(x[o + a] / cell)),
      side = [0, 1, 2].map((a) => (n[o + a] > 0 ? 1 : 0)), // the two sides of an ear stay two
      key = [cell, ...at, ...side].join(),
      off = Math.hypot(...at.map((c, a) => x[o + a] / cell - c - 0.5));
    if (!(cells.get(key)?.off <= off)) cells.set(key, { off, i });
  }
  const like = together(
      [...cells.values()].map((c) => c.i),
      x,
    ),
    pick = (v) => Float32Array.from(like.flatMap((i) => [v[3 * i], v[3 * i + 1], v[3 * i + 2]]));
  return { count: like.length, at: pick(x), normal: pick(n), like };
}

// The same points, so that every sixteen in the list lie close together, the first of them in the middle.
function together(list, x) {
  if (list.length > TOGETHER) {
    const wide = [0, 1, 2].map((a) => {
      const v = list.map((i) => x[3 * i + a]);
      return Math.max(...v) - Math.min(...v);
    });
    const a = wide.indexOf(Math.max(...wide)),
      half = Math.ceil(list.length / 2 / TOGETHER) * TOGETHER;
    list.sort((i, j) => x[3 * i + a] - x[3 * j + a]);
    return [...together(list.slice(0, half), x), ...together(list.slice(half), x)];
  }
  const middle = [0, 1, 2].map((a) => list.reduce((s, i) => s + x[3 * i + a] / list.length, 0)),
    off = (i) => Math.hypot(...middle.map((m, a) => x[3 * i + a] - m));
  return list.sort((i, j) => off(i) - off(j));
}

export class HairMoves {
  /* given: { count, points, at, guides, guidePoints, ledBy, share, stiffness, bone }, as createHair has it, and
       face: { at, apart }: the middle between the eyes and how far they are apart, in the pose of the mesh, looking along +z: hair keeps beside it
       open: for every point of every strand; stops: as stopsOf gives them, with bones and weights (count x 4 each); bones: a buffer with the matrices, if somebody
       else fills one. strands: where the points of the strands go. */
  static async create(device, given, strands) {
    const it = new HairMoves(),
      U = GPUBufferUsage,
      K = (it.K = given.guidePoints),
      G = (it.G = given.guides.length / 3 / K),
      stops = given.stops || { count: 0, at: [], normal: [], bones: [], weights: [] };
    Object.assign(it, { device, given, stops, bone: given.bone || 0, strands: given.count, along: given.points });
    // ---- the guides as they were combed ----
    const x = Float64Array.from(given.guides),
      n = G * K;
    Object.assign(it, { x, n, long: new Float64Array(n), reach: new Float64Array(n), way: new Float64Array(3 * n), gap: new Float64Array(n) });
    for (let i = 0; i < n; i++) {
      const p = i % K ? i - 1 : i,
        d = [0, 1, 2].map((a) => x[3 * (p + 1) + a] - x[3 * p + a]),
        l = Math.hypot(...d) || 1e-6;
      it.long[i] = i % K ? l : 0;
      it.reach[i] = i % K ? it.reach[i - 1] + l : 0;
      for (let a = 0; a < 3; a++) it.way[3 * i + a] = d[a] / l;
      it.gap[i] = it.reach[i] < FREE ? -1 : gapAt(x, i, stops);
    }
    const face = (it.face = given.face ? [...given.face.at, given.face.apart] : [0, 0, 0, 0]);
    // On which side of the face each guide hangs.
    it.side = Array.from({ length: G }, (_, g) => {
      let all = 0;
      for (let k = K >> 1; k < K; k++) all += x[3 * (g * K + k)] - face[0];
      return all < 0 ? -1 : 1;
    });
    it.rest = new Float32Array(16 * n);
    const strandRest = new Float32Array(4 * given.count * given.points);
    for (let i = 0; i < given.count * given.points; i++)
      strandRest.set([given.at[3 * i], given.at[3 * i + 1], given.at[3 * i + 2], given.open[i]], 4 * i);
    const ties = new Uint32Array(4 * given.count);
    for (let s = 0; s < given.count; s++) {
      const [a, b, c] = given.ledBy.subarray(3 * s, 3 * s + 3),
        [u, v, w] = Array.from(given.share.slice(3 * s, 3 * s + 3), (f) => Math.round(f * 65535));
      const main = u >= v && u >= w ? a : v >= w ? b : c;
      ties.set([a | (b << 16), c | ((it.side[main] + 1) << 16), u | (v << 16), w], 4 * s);
    }
    const stopRest = new ArrayBuffer(64 * Math.max(1, stops.count)),
      f = new Float32Array(stopRest),
      u = new Uint32Array(stopRest);
    for (let s = 0; s < stops.count; s++) {
      const [a, b, c, d] = stops.bones.slice(4 * s, 4 * s + 4),
        o = 16 * s;
      f.set(stops.at.slice(3 * s, 3 * s + 3), o);
      f.set(stops.normal.slice(3 * s, 3 * s + 3), o + 4);
      f.set(stops.weights.slice(4 * s, 4 * s + 4), o + 8);
      u[o + 3] = a | (b << 16);
      u[o + 7] = c | (d << 16);
      // skin stretches between bones, so a little more than it was at first
      if (s % TOGETHER === 0)
        for (let e = s; e < Math.min(s + TOGETHER, stops.count); e++)
          f[o + 12] = Math.max(f[o + 12], 0.005 + 1.25 * Math.hypot(...[0, 1, 2].map((k) => stops.at[3 * e + k] - stops.at[3 * s + k])));
    }
    it.stopRest = f;
    it.now = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
    it.before = it.now.slice();
    it.ownBones = !given.bones;
    const most = Math.max(0, it.bone, ...stops.bones) + 1;
    it.memory = [
      device.createBuffer({ size: 192, usage: U.UNIFORM | U.COPY_DST }),
      given.bones ||
        filled(
          device,
          Float32Array.from({ length: 12 * most }, (_, i) => (i % 12 === 0 || i % 12 === 5 || i % 12 === 10 ? 1 : 0)),
          U.STORAGE,
        ),
      filled(device, new Uint8Array(stopRest), U.STORAGE),
      device.createBuffer({ size: 32 * Math.max(1, stops.count), usage: U.STORAGE }),
      device.createBuffer({ size: 16 * n, usage: U.STORAGE }),
      device.createBuffer({ size: 32 * n, usage: U.STORAGE | U.COPY_SRC }),
      filled(device, it.rest, U.STORAGE),
      filled(device, strandRest, U.STORAGE),
      filled(device, ties, U.STORAGE),
      strands,
      device.createBuffer({ size: 16 * n, usage: U.STORAGE }),
      device.createBuffer({ size: 32 * G * given.points, usage: U.STORAGE }),
    ];
    const module = await shader(device, hairMoves(K), 'movement of the hair'),
      uses = {
        carry: [0, 1, 2, 3],
        search: [0, 3, 4, 5, 6],
        lean: [0, 3, 4, 5, 10],
        sway: [0, 5, 6, 10],
        bend: [0, 5, 6, 11],
        hang: [0, 7, 8, 9, 11],
      };
    it.passes = Object.fromEntries(
      await Promise.all(
        Object.entries(uses).map(async ([entryPoint, list]) => {
          const pipe = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } });
          const entries = list.map((binding) => ({ binding, resource: { buffer: it.memory[binding] } }));
          return [entryPoint, { pipe, group: device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries }) }];
        }),
      ),
    );
    Object.assign(it, { debt: 0, quiet: 0, turn: 0, first: true, hung: 0, wet: 0, soaked: 0, wind: [0, 0, 0], time: 0 });
    it.stiffen(given.stiffness ?? 0.3);
    return it;
  }

  // How firmly hair keeps its style: 0 hangs like silk, 1 hardly moves.
  stiffen(value) {
    if (value === this.stiffness) return;
    this.stiffness = value;
    const { G, K, x, reach, long, way, gap, rest } = this,
      usual = 3 + 170 * value * value;
    for (let g = 0; g < G; g++) {
      const short = Math.min(14, Math.max(1, (0.32 / reach[g * K + K - 1]) ** 2));
      let pull = 0; // what the points below hand on, along the next piece
      for (let k = K - 1; k >= 0; k--) {
        const i = g * K + k,
          o = 3 * i,
          last = k === K - 1;
        const spring = usual * short + 900 * Math.exp(-reach[i] / FREE),
          less = 1 / (1 + STEP * (2 * CALM * Math.sqrt(spring) + AIR) + STEP * STEP * spring);
        // Whatever would turn the piece above this point away from its style is cancelled.
        const f = [0, 1, 2].map((a) => (last ? 0 : pull * PASSED * way[o + 3 + a]) - (a === 1 ? GRAVITY : 0)),
          along = Math.max(0, f[0] * way[o] + f[1] * way[o + 1] + f[2] * way[o + 2]);
        const style = f.map((v, a) => along * way[o + a] - v),
          tug = [0, 1, 2].map((a) => (last ? 0 : STEP * pull * PASSED * way[o + 3 + a]));
        const a = k ? o : o + 3,
          b = last ? o : o + 3,
          lie = [0, 1, 2].map((c) => way[a + c] + way[b + c]),
          l = 1 / (Math.hypot(...lie) || 1);
        rest.set([x[o], x[o + 1], x[o + 2], long[i], ...lie.map((v) => v * l), spring, ...style, gap[i], ...tug, this.side[g]], 16 * i);
        pull = along * less;
      }
    }
    this.device.queue.writeBuffer(this.memory[6], 0, rest);
    this.quiet = 0;
  }

  // J x 12 numbers, as the character has them
  pose(matrices) {
    const last = (this.last ??= new Float32Array(matrices.length));
    let far = 0;
    for (let i = 0; i < last.length; i++) far = Math.max(far, Math.abs(matrices[i] - last[i]));
    if (far < 1e-5) return;
    last.set(matrices);
    this.quiet = 0;
    const was = this.now.slice();
    this.now.set(matrices.slice(12 * this.bone, 12 * this.bone + 12));
    // Suddenly somewhere else: begin again, combed.
    if (Math.hypot(this.now[3] - was[3], this.now[7] - was[7], this.now[11] - was[11]) > 0.4) this.first = true;
    if (this.ownBones) this.device.queue.writeBuffer(this.memory[1], 0, Float32Array.from(matrices.slice(0, this.memory[1].size / 4)));
  }
  // n x 3 metres for all points of the body, or null: flesh that moves by itself carries the hair on it
  offset(by) {
    const { count, at, like } = this.stops;
    if (!count) return;
    let most = 0; // since the last time that the hair took notice
    for (let s = 0; s < count; s++)
      for (let a = 0; a < 3; a++) most = Math.max(most, Math.abs(at[3 * s + a] + (by ? by[3 * like[s] + a] : 0) - this.stopRest[16 * s + a]));
    if (most < 0.0002) return;
    for (let s = 0; s < count; s++) for (let a = 0; a < 3; a++) this.stopRest[16 * s + a] = at[3 * s + a] + (by ? by[3 * like[s] + a] : 0);
    this.device.queue.writeBuffer(this.memory[2], 0, this.stopRest);
    this.quiet = 0;
  }
  values({ wet, wind }) {
    if (wet !== undefined) this.soaked = wet;
    if (wind) this.wind = wind;
  }

  // Goes on by dt seconds. strands: how many will be drawn. times: timestampWrites, to measure it.
  move(encoder, dt, strands, times) {
    const { device, passes, memory, G, K } = this;
    this.time += dt;
    this.debt = Math.min(this.debt + Math.max(0, dt), 0.06);
    let rounds = Math.floor(this.debt / STEP + 1e-6);
    this.debt -= rounds * STEP;
    if (this.first) {
      rounds = Math.max(rounds, 1);
      this.wet = this.soaked;
    }
    if (Math.abs(this.soaked - this.wet) > 0.002) {
      this.wet += (this.soaked - this.wet) * (1 - Math.exp(-dt / SOAKS));
      this.quiet = 0;
    }
    if (this.wind.some((v) => v)) this.quiet = 0;
    // Two seconds after the body has stopped the hair is brought to rest within two more, and then costs nothing.
    this.quiet += rounds * STEP;
    const moving = rounds > 0 && this.quiet < 4.2,
      more = strands > this.hung;
    if (!moving && !more) return false;
    const every = this.first ? 1 : EVERY,
      numbers = new ArrayBuffer(192),
      f = new Float32Array(numbers),
      u = new Uint32Array(numbers);
    f.set(this.now, 0);
    f.set(this.first ? this.now : this.before, 12);
    f.set([...this.wind, this.time, ...turnOf(this.now)], 24);
    u.set([G, this.stops.count, rounds, this.first ? 1 : 0, strands, this.along, this.turn++ % every, every], 32);
    f.set([this.wet, Math.min(1, Math.max(0, this.quiet / 2 - 1))], 40);
    f.set(this.face, 44);
    device.queue.writeBuffer(memory[0], 0, numbers);
    const pass = encoder.beginComputePass({ label: 'hair', timestampWrites: times });
    const run = (name, many) => {
      pass.setPipeline(passes[name].pipe);
      pass.setBindGroup(0, passes[name].group);
      pass.dispatchWorkgroups(Math.ceil(many));
    };
    if (moving) {
      if (this.stops.count) run('carry', this.stops.count / 64);
      run('search', (Math.ceil(G / every) * K) / 64);
      run('lean', (G * K) / 64);
      run('sway', G / 16);
      run('bend', (G * this.along) / 64);
      this.before.set(this.now);
      this.first = false;
    }
    run('hang', (strands * this.along) / 64);
    pass.end();
    this.hung = strands;
    return true;
  }

  destroy() {
    this.memory.forEach((b, k) => k !== 9 && (k !== 1 || this.ownBones) && b.destroy());
  }
}

// The turn (quaternion) in three rows of 3 x 4.
function turnOf([a, b, c, , d, e, f, , g, h, i]) {
  const all = [
    [h - f, c - g, d - b, 1 + a + e + i],
    [1 + a - e - i, b + d, c + g, h - f],
    [b + d, 1 - a + e - i, f + h, c - g],
    [c + g, f + h, 1 - a - e + i, d - b],
  ];
  const q = all.reduce((best, v, k) => (v[(k + 3) % 4] > best[1] ? [v, v[(k + 3) % 4]] : best), [null, -1])[0],
    l = Math.hypot(...q);
  return q.map((v) => v / l);
}

// How far above the skin a point was combed, at most ABOVE.
function gapAt(x, i, { count, at, normal }) {
  const near = [];
  for (let s = 0; s < count; s++) {
    const d = (x[3 * i] - at[3 * s]) ** 2 + (x[3 * i + 1] - at[3 * s + 1]) ** 2 + (x[3 * i + 2] - at[3 * s + 2]) ** 2;
    if (d < 0.034 ** 2) near.push([d, s]);
  }
  near.sort((a, b) => a[0] - b[0]);
  let all = 0,
    n = [0, 0, 0],
    far = 0;
  for (const [d, s] of near.slice(0, 4)) {
    const w = 1e-6 / (d + 4e-6) ** 2;
    all += w;
    for (let a = 0; a < 3; a++) {
      n[a] += w * normal[3 * s + a];
      far += w * at[3 * s + a] * normal[3 * s + a];
    }
  }
  const l = Math.hypot(...n);
  if (!all || l < 0.3 * all) return ABOVE;
  return Math.max(0, Math.min(ABOVE, (n[0] * x[3 * i] + n[1] * x[3 * i + 1] + n[2] * x[3 * i + 2] - far) / l));
}
