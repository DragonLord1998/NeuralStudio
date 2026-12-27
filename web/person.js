// Somebody in the picture: the skin of a .glb with the parts of NeuralShaders, moved by the bones of the world.
import { Blink, Lids } from './lids.js';
import { load } from './parts.js';
import { shapeFrom } from './shape.js';

const { createCharacter, makeHumanMarks, readCharacter } = await load('NeuralShaders', 'all');

export class Person {
  // about: { bones: names in the order of the world, roles: { hips: 3, ... }, made }, from the world or from people/<name>.json
  // shape: what tools/shape.mjs wrote, or null; then it is worked out here, which takes seconds
  static async create(device, options, file, about, shape = null) {
    const it = new Person(),
      mesh = readCharacter(file);
    if (!mesh.marks && about.made === 'MakeHuman') mesh.marks = makeHumanMarks(mesh); // lips and nails, found by its layout
    if (shape) mesh.shape = shapeFrom(shape);
    it.lids = new Lids(mesh);
    it.blink = new Blink();
    it.closed = 0;
    it.mesh = mesh;
    it.drawing = await createCharacter(device, options, mesh);
    it.know(about);
    it.values = { blood: 0, sweat: 0, wet: 0, cold: 0 };
    return it;
  }

  // the file and the world may count the bones in another order
  know({ bones, roles }) {
    this.roles = roles;
    const at = new Map(bones.map((name, j) => [name, j]));
    const { lids } = this;
    this.from = this.mesh.joints.map((name, k) => at.get(name) ?? (lids.able && k >= lids.first ? at.get(this.mesh.joints[lids.head]) : k)); // of each bone of the file: which one of the world
    this.same = this.from.every((j, k) => j === k);
    this.count = bones.length;
    const own = new Map(this.mesh.joints.map((name, k) => [name, k]));
    this.home = bones.map((name) => {
      const k = own.get(name);
      return k === undefined ? null : this.mesh.places.subarray(3 * k, 3 * k + 3);
    });
  }

  // bones x 12, as the world counts them. dt: seconds since the last picture; the eyes are closed while it sleeps, and now and then for a moment.
  // time: of the world, for what lies under the skin
  pose(numbers, dt = 0, asleep = false, time = 0) {
    this.numbers = numbers;
    let m = numbers.subarray(0, 12 * this.count);
    if (!this.same) {
      m = new Float32Array(12 * this.from.length);
      this.from.forEach((j, k) => m.set(numbers.subarray(12 * j, 12 * j + 12), 12 * k));
    }
    if (this.lids.able) this.lids.turn(m, (this.closed = this.blink.step(dt, asleep)));
    this.own = m;
    this.skin = null;
    this.drawing.pose(m);
    const skin = this.soft?.at(time, dt);
    if (skin) this.drawing.offset((this.by = skin.by), skin.normals);
  }

  // where a bone begins, in the room
  joint(role) {
    const j = this.roles[role],
      p = this.home[j],
      m = this.numbers;
    if (!p || !m) return null;
    return [0, 1, 2].map((a) => m[12 * j + 4 * a] * p[0] + m[12 * j + 4 * a + 1] * p[1] + m[12 * j + 4 * a + 2] * p[2] + m[12 * j + 4 * a + 3]);
  }

  places() {
    return Object.fromEntries(Object.keys(this.roles).flatMap((r) => ((p) => (p ? [[r, p]] : []))(this.joint(r))));
  }

  get middle() {
    const a = this.joint('hips'),
      b = this.joint('head') || a;
    return a && a.map((v, i) => v * 0.9 + b[i] * 0.1);
  }

  // the same for somebody on the floor, whose head is as far from the hips as the feet are
  get trunk() {
    const a = this.joint('hips'),
      b = this.joint('head') || a;
    return a && a.map((v, i) => (v + b[i]) / 2);
  }

  // what one wants to see of it, for the camera: [place, how much it matters], the head first and then the middle
  sights() {
    const wish = { head: 3, hips: 3, chest: 2, shin_l: 1, shin_r: 1, foot_l: 1, foot_r: 1 };
    return Object.entries(wish).flatMap(([role, weight]) => ((p) => (p ? [[p, weight]] : []))(this.joint(role)));
  }

  // where it looks to, as an angle: across the line between the hips
  get front() {
    const l = this.joint('thigh_l'),
      r = this.joint('thigh_r');
    return l && r ? Math.atan2(-(l[2] - r[2]), l[0] - r[0]) : null;
  }

  // the skin as it is now; only worked out when somebody touches it
  points() {
    if (this.skin) return this.skin;
    const { points, bones, weights } = this.mesh,
      { own: m, by } = this,
      x = by ? points.map((v, i) => v + by[i]) : points,
      out = new Float32Array(x.length);
    for (let i = 0; i < x.length; i += 3)
      for (let k = 0; k < 4; k++) {
        const w = weights[(i / 3) * 4 + k];
        if (!w) continue;
        const o = 12 * bones[(i / 3) * 4 + k];
        for (let a = 0; a < 3; a++)
          out[i + a] += w * (m[o + 4 * a] * x[i] + m[o + 4 * a + 1] * x[i + 1] + m[o + 4 * a + 2] * x[i + 2] + m[o + 4 * a + 3]);
      }
    return (this.skin = out);
  }

  // where a ray meets the skin: { at, far, bone (as the world counts) }, or null
  pick(eye, way) {
    if (!this.own) return null;
    const x = this.points(),
      { faces, bones, weights } = this.mesh;
    let far = 1e9,
      hit = -1;
    for (let f = 0; f < faces.length; f += 3) {
      const a = 3 * faces[f],
        b = 3 * faces[f + 1],
        c = 3 * faces[f + 2];
      const e1x = x[b] - x[a],
        e1y = x[b + 1] - x[a + 1],
        e1z = x[b + 2] - x[a + 2],
        e2x = x[c] - x[a],
        e2y = x[c + 1] - x[a + 1],
        e2z = x[c + 2] - x[a + 2];
      const px = way[1] * e2z - way[2] * e2y,
        py = way[2] * e2x - way[0] * e2z,
        pz = way[0] * e2y - way[1] * e2x,
        det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const tx = eye[0] - x[a],
        ty = eye[1] - x[a + 1],
        tz = eye[2] - x[a + 2],
        u = (tx * px + ty * py + tz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y,
        qy = tz * e1x - tx * e1z,
        qz = tx * e1y - ty * e1x,
        v = (way[0] * qx + way[1] * qy + way[2] * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) / det;
      if (t > 0.01 && t < far) [far, hit] = [t, faces[f]];
    }
    if (hit < 0) return null;
    let best = 0;
    for (let k = 1; k < 4; k++) if (weights[4 * hit + k] > weights[4 * hit + best]) best = k;
    return { at: eye.map((v, i) => v + way[i] * far), far, bone: this.from[bones[4 * hit + best]] };
  }

  show(values) {
    Object.assign(this.values, values);
    this.drawing.values(this.values);
  }

  destroy() {
    this.soft?.end();
    this.drawing.destroy();
  }
}
