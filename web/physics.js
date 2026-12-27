// MuJoCo for Python in the browser. Both are WebAssembly, but each has a memory of its own, so nothing can be shared: the arrays of the
// Python module (python/mujoco.py) are copied over before a call and back after it. That is a few thousand numbers, about a microsecond.
// Until NeuralCharacterEngine has it as its browser part.

import { Limbs } from './limbs.js';
import { nearest, weigh } from './sums.js';

const ALL = (o, names) => names.map((n) => o[n]);

export function bridge(mujoco, memory) {
  // memory() -> the ArrayBuffer Python works in; it is another one after it has grown
  let seen = null,
    views = new Map();
  const at = (address, n) => {
    const now = memory();
    if (now !== seen) ((seen = now), views.clear());
    const key = address * 4096 + (n % 4096);
    let v = views.get(key);
    if (!v || v.length !== n) views.set(key, (v = new Float64Array(now, address, n)));
    return v;
  };
  const buffers = new Map();
  const buffer = (n, k = 0) => {
    const key = n * 4 + k;
    if (!buffers.has(key)) buffers.set(key, new mujoco.DoubleBuffer(n));
    return buffers.get(key);
  };
  const models = [],
    datas = [],
    balances = [],
    rigs = [],
    fades = [];
  // arrays of a model or data, one behind the other in Python's memory
  const copyIn = (o, block) => {
    let a = block.at;
    for (const [name, n] of block.names) {
      o[name].set(at(a, n));
      a += 8 * n;
    }
  };
  const copyOut = (o, block) => {
    let a = block.at;
    for (const [name, n] of block.names) {
      at(a, n).set(o[name]);
      a += 8 * n;
    }
  };
  const run = (name, changesModel) => (i) => {
    const d = datas[i],
      m = models[d.model];
    if (changesModel) copyIn(m.o, m.tuned);
    copyIn(d.o, d.given);
    copyIn(d.o, d.applied);
    mujoco[name](m.o, d.o);
    copyOut(d.o, d.found);
  };
  return {
    model(xml) {
      const o = mujoco.MjModel.from_xml_string(xml);
      if (!o) throw new Error('MuJoCo cannot read this model');
      return models.push({ o }) - 1;
    },
    data: (model) => datas.push({ o: new mujoco.MjData(models[model].o), model }) - 1,
    free(i) {
      datas[i].o.delete();
      datas[i] = null;
    },
    freeModel(i) {
      models[i].o.delete();
      models[i] = null;
    },
    number: (i, name) => models[i].o[name],
    list: (i, name) => Array.from(models[i].o[name]),
    size: (i, name) => datas[i].o[name].length,
    // which arrays of a model Python may change, which of a data it gives and which it finds after a call: [[name, how many numbers], ...]
    tune: (i, address, names) => copyOut(models[i].o, (models[i].tuned = { at: address, names })),
    give: (i, address, names) => (datas[i].given = { at: address, names }),
    more: (i, address, names) => (datas[i].applied = { at: address, names }),
    find: (i, address, names) => copyOut(datas[i].o, (datas[i].found = { at: address, names })),
    step: run('mj_step', true),
    forward: run('mj_forward', true),
    fwdPosition: run('mj_fwdPosition', false),
    fwdVelocity: run('mj_fwdVelocity', false),
    resetData: (i) => {
      const d = datas[i];
      mujoco.mj_resetData(models[d.model].o, d.o);
      copyOut(d.o, d.applied);
      copyOut(d.o, d.found);
    },
    named: (i, kind, name) => mujoco.mj_name2id(models[i].o, kind, name),
    distance(i, a, b, most) {
      const d = datas[i],
        m = models[d.model];
      copyIn(m.o, m.tuned);
      return mujoco.mj_geomDistance(m.o, d.o, a, b, most, null);
    },
    // jacobians: addresses of 3 x nv numbers for places and turns, 0 where they are not wanted
    jac(i, kind, p, r, x, y, z, body, nv) {
      const d = datas[i],
        m = models[d.model].o,
        a = p ? buffer(3 * nv) : null,
        b = r ? buffer(3 * nv, 1) : null;
      if (kind === 0) mujoco.mj_jac(m, d.o, a, b, [x, y, z], body);
      else if (kind === 1) mujoco.mj_jacDot(m, d.o, a, b, [x, y, z], body);
      else if (kind === 2) mujoco.mj_jacBody(m, d.o, a, b, body);
      else mujoco.mj_jacSubtreeCom(m, d.o, a, body);
      if (p) at(p, 3 * nv).set(a.GetView());
      if (r) at(r, 3 * nv).set(b.GetView());
    },
    masses(i, to, nv) {
      const d = datas[i],
        a = buffer(nv * nv);
      mujoco.mj_fullM(models[d.model].o, d.o, a);
      at(to, nv * nv).set(a.GetView());
    },
    applyFT(i, address, body, nv) {
      // address: force, torque and place, then the nv numbers they are added to
      const d = datas[i],
        q = buffer(nv, 2),
        v = at(address, 9 + nv);
      q.GetView().set(v.subarray(9));
      mujoco.mj_applyFT(models[d.model].o, d.o, v.slice(0, 3), v.slice(3, 6), v.slice(6, 9), body, q);
      v.set(q.GetView(), 9);
    },
    differ(i, address, dt, nq, nv) {
      // address: two poses, then their difference
      const v = at(address, 2 * nq + nv),
        q = buffer(nv, 3);
      mujoco.mj_differentiatePos(models[i].o, q, dt, v.slice(0, nq), v.slice(nq, 2 * nq));
      v.set(q.GetView(), 2 * nq);
    },
    // how a point of a part (what: 0) or its turn (1) goes with the joints, 3 x nv, and what of its acceleration comes from the speed alone
    follow(i, what, to, x, y, z, body, nv) {
      const d = datas[i],
        m = models[d.model].o,
        a = buffer(3 * nv),
        b = buffer(3 * nv, 1),
        v = at(to, 3 * nv + 3),
        q = d.o.qvel;
      mujoco.mj_jac(m, d.o, what ? null : a, what ? a : null, [x, y, z], body);
      mujoco.mj_jacDot(m, d.o, what ? null : b, what ? b : null, [x, y, z], body);
      v.set(a.GetView());
      const dot = b.GetView();
      for (let r = 0; r < 3; r++) {
        let s = 0;
        for (let k = 0; k < nv; k++) s += dot[r * nv + k] * q[k];
        v[3 * nv + r] = s;
      }
    },
    // what does not change of a body: its feet (part, six places under it), total: kg, most: Nm of every joint, tired: radians a second
    balance: (i, { feet, soles, total, most, tired, rub }) => {
      const l = Math.hypot(rub, 1);
      balances.push({
        i,
        feet,
        soles,
        total,
        most,
        tired,
        last: null,
        edges: [
          [rub, 1, 0],
          [-rub, 1, 0],
          [0, 1, rub],
          [0, 1, -rub],
        ].map((e) => e.map((v) => v / l)),
      });
      return balances.length - 1;
    },
    // rows of wishes at `address`: nv + 2 numbers each: jacobian, weight, goal; then what hands give the body. To `to`: the pull of every
    // joint, how hard each works, the push of both feet
    solve(which, address, rows, to, nv, left, right) {
      const B = balances[which],
        d = datas[B.i],
        m = models[d.model].o,
        masses = buffer(nv * nv),
        block = at(address, rows * (nv + 2) + nv),
        J = new Float64Array(rows * nv),
        w = new Float64Array(rows),
        a = new Float64Array(rows),
        h = new Float64Array(nv),
        given = rows * (nv + 2),
        stand = [left, right],
        C = [],
        soft = [];
      for (let r = 0; r < rows; r++) {
        const o = r * (nv + 2);
        J.set(block.subarray(o, o + nv), r * nv);
        w[r] = block[o + nv];
        a[r] = block[o + nv + 1];
      }
      const bias = d.o.qfrc_bias,
        passive = d.o.qfrc_passive;
      for (let k = 0; k < nv; k++) h[k] = bias[k] - passive[k] - block[given + k];
      mujoco.mj_fullM(m, d.o, masses);
      const M = masses.GetView().slice();
      for (const s of [0, 1]) {
        if (!(stand[s] > 0)) continue;
        const p = buffer(3 * nv),
          t = buffer(3 * nv, 1);
        mujoco.mj_jacBody(m, d.o, p, t, B.feet[s]);
        const P = p.GetView(),
          T = t.GetView(),
          X = d.o.xmat.subarray(9 * B.feet[s], 9 * B.feet[s] + 9);
        for (const q of B.soles[s]) {
          const x = [0, 1, 2].map((r) => X[3 * r] * q[0] + X[3 * r + 1] * q[1] + X[3 * r + 2] * q[2]);
          for (const e of B.edges) {
            const c = new Float64Array(nv);
            // the speed of the place: of the foot, and its turn crossed with the way there
            for (let k = 0; k < nv; k++) {
              const [u, v, n] = [T[k], T[nv + k], T[2 * nv + k]];
              c[k] = e[0] * (P[k] + v * x[2] - n * x[1]) + e[1] * (P[nv + k] + n * x[0] - u * x[2]) + e[2] * (P[2 * nv + k] + u * x[1] - v * x[0]);
            }
            C.push(c);
            soft.push(2e-7 / stand[s] ** 2);
          }
        }
      }
      const { pull, f } = weigh(J, w, a, nv, M, h, C, soft, B.total, B.last);
      if (f) B.last = f;
      const joints = B.most.length,
        out = at(to, 4 * joints + 6),
        speed = d.o.qvel;
      out.fill(0);
      for (let k = 0; k < joints; k++) {
        const t = [pull[3 * k], pull[3 * k + 1], pull[3 * k + 2]],
          size = Math.hypot(...t),
          less = Math.min(1, B.most[k] / Math.max(size, 1e-9)),
          v = [speed[6 + 3 * k], speed[7 + 3 * k], speed[8 + 3 * k]],
          fast = Math.hypot(...v);
        out[3 * joints + k] = size / B.most[k];
        for (let q = 0; q < 3; q++) t[q] *= less;
        if (fast > B.tired) {
          // a muscle that shortens this fast has no strength left; braking it still can
          const n = v.map((x) => x / fast),
            on = Math.max(0, t[0] * n[0] + t[1] * n[1] + t[2] * n[2]) * Math.min(1, fast / B.tired - 1);
          for (let q = 0; q < 3; q++) t[q] -= n[q] * on;
        }
        out.set(t, 3 * k);
      }
      let e = 0;
      for (const s of [0, 1])
        if (stand[s] > 0)
          for (let q = 0; q < B.soles[s].length; q++)
            for (const edge of B.edges) {
              for (let r = 0; r < 3; r++) out[4 * joints + 3 * s + r] += f[e] * edge[r];
              e++;
            }
    },
    forget: (which) => (balances[which].last = null),
    limbs: (rig) => rigs.push(new Limbs(rig)) - 1,
    fade: () => fades.push({ first: -1, steps: false, sign: null }) - 1,
    // address: both poses, 9 n + 3 numbers each; the new one takes the place of the first
    mix(rig, fade, address, u) {
      const L = rigs[rig],
        n = L.n,
        v = at(address, 2 * (9 * n + 3)),
        turns = (o) => Array.from({ length: n }, (_, j) => Array.from(v.subarray(o + 9 * j, o + 9 * j + 9))),
        second = 9 * n + 3;
      const [R, h] = L.mix(turns(0), Array.from(v.subarray(9 * n, second)), turns(second), Array.from(v.subarray(second + 9 * n)), u, fades[fade]);
      R.forEach((A, j) => v.set(A, 9 * j));
      v.set(h, 9 * n);
    },
    nearest: (a, b, far, which, n, m, dim, k) => nearest(at(a, n * dim), at(b, m * dim), n, m, dim, k, at(far, m * k), at(which, m * k)),
    contacts(i) {
      const all = datas[i].o.contact,
        out = [];
      for (let k = 0; k < all.size(); k++) {
        const c = all.get(k);
        out.push(...ALL(c, ['geom1', 'geom2', 'dist']));
        c.delete();
      }
      all.delete();
      return out;
    },
  };
}
