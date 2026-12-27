// Do the eyes of the characters close, and does nothing change while they are open? Until NeuralShaders has eyelids.
//
//   node tests/lids.mjs
import path from 'node:path';
import { beside, bytes } from './near.mjs';
import { readCharacter } from '../../NeuralShaders/src/glb.js';

const { Lids, Blink } = await import('../web/lids.js');
let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok ' : 'NOT'} ${name}${more && `: ${more}`}`);
};

// ---- the eyes ----
for (const who of ['alex', 'sam']) {
  const mesh = readCharacter(bytes(path.join(beside, `NeuralCharacterEngine/examples/${who}.glb`))),
    lids = new Lids(mesh),
    still = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
    moved = (closed) => {
      const m = Float32Array.from({ length: 12 * lids.count }, (_, k) => still[k % 12]);
      lids.turn(m, closed);
      return mesh.points.map((_, i) => {
        const p = i - (i % 3);
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          const o = 12 * mesh.bones[(4 * p) / 3 + k] + 4 * (i % 3);
          sum += mesh.weights[(4 * p) / 3 + k] * (m[o] * mesh.points[p] + m[o + 1] * mesh.points[p + 1] + m[o + 2] * mesh.points[p + 2] + m[o + 3]);
        }
        return sum;
      });
    };
  // how much of the front of the eyeballs one sees from ahead: rays along the view against skin and eyes
  const seen = (closed) => {
    const x = moved(closed),
      [, ef, et] = mesh.parts.find(([name]) => name === 'eyes'),
      balls = new Set(mesh.faces.subarray(3 * ef, 3 * et)),
      ys = [...balls].map((i) => mesh.points[3 * i + 1]),
      mid = (Math.min(...ys) + Math.max(...ys)) / 2,
      cells = new Map();
    mesh.parts.forEach(([name, a, b]) => {
      if (name === 'lashes') return;
      for (let f = 3 * a; f < 3 * b; f += 3) {
        const [p, q, r] = [0, 1, 2].map((k) => [0, 1, 2].map((d) => (d < 2 ? 2000 : 1) * (x[3 * mesh.faces[f + k] + d] - (d === 1 ? mid : 0))));
        if (Math.abs(p[1]) > 40 || Math.abs(p[0]) > 120) continue;
        const area = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
        for (let j = Math.ceil(Math.min(p[1], q[1], r[1])); j <= Math.max(p[1], q[1], r[1]); j++)
          for (let i = Math.ceil(Math.min(p[0], q[0], r[0])); i <= Math.max(p[0], q[0], r[0]); i++) {
            const u = ((i - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (j - p[1])) / area,
              v = ((q[0] - p[0]) * (j - p[1]) - (i - p[0]) * (q[1] - p[1])) / area;
            if (!(u >= 0 && v >= 0 && u + v <= 1)) continue;
            const z = p[2] + u * (q[2] - p[2]) + v * (r[2] - p[2]),
              key = j * 1000 + i;
            if (!cells.has(key) || cells.get(key)[0] < z) cells.set(key, [z, name === 'eyes']);
          }
      }
    });
    return [...cells.values()].filter(([, eye]) => eye).length / 4; // square millimetres
  };
  const [open, shut] = [seen(0), seen(1)],
    far = Math.max(...moved(0).map((v, i) => Math.abs(v - mesh.points[i])));
  check(`${who}: new bones for the lids change nothing while the eyes are open`, far < 1e-6);
  check(
    `${who} can close both eyes`,
    open > 150 && shut < 0.03 * open,
    `${open.toFixed(0)} mm² of them are seen when open, ${shut.toFixed(1)} when closed`,
  );
}
const blink = new Blink(() => 0.5);
let times = 0,
  most = 0,
  before = 0;
for (let t = 0; t < 30; t += 1 / 60) {
  const now = blink.step(1 / 60, false);
  if (now > 0.5 && before <= 0.5) times++;
  before = now;
}
for (let t = 0; t < 3; t += 1 / 60) most = blink.step(1 / 60, true);
for (let t = 0; t < 1; t += 1 / 60) before = blink.step(1 / 60, false);
check('blinks, falls asleep and opens the eyes again', times >= 5 && times <= 12 && most === 1 && before === 0, `${times} times in 30 seconds`);
process.exit(bad ? 1 : 0);
