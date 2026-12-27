// What a visitor sees, without a browser: the eye finds a free place for everything that is done at home, a blanket opens, covers and opens again,
// a loose cushion comes to lie under the head, and eyes close.
//
//     node tests/view.mjs [site]
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url)),
  site = path.resolve(process.argv[2] || path.join(here, '..', 'site')),
  load = (f) => import(pathToFileURL(path.join(site, f)).href),
  { Camera, standing, using } = await load('camera.js'),
  { Person } = await load('person.js'),
  { Blanket } = await load('house/blanket.js'),
  { dress } = await load('bed.js'),
  { Cushions, surfaces } = await load('cushion.js'),
  { personOf } = await load('house/person.js'),
  homes = Object.fromEntries(['flat', 'cabin'].map((h) => [h, JSON.parse(readFileSync(path.join(site, `rooms/${h}.json`)))]));
let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok ' : 'NOT'} ${name}${more && `: ${more}`}`);
};

// ---- the eye ----
for (const [home, aspect, name] of [
  ['flat', 1366 / 1024, 'in the flat, wide'],
  ['flat', 390 / 844, 'in the flat, on a phone'],
  ['cabin', 1366 / 1024, 'in the cabin'],
]) {
  const plan = homes[home],
    poor = [];
  let many = 0;
  for (const t of plan.things) {
    for (const u of t.uses) {
      for (const turn of [0.6, 3.5]) {
        const c = new Camera();
        c.enter(plan, aspect);
        c.aspect = aspect;
        c.at = [u.stand[0], 0.95, u.stand[1]];
        c.yaw = u.stand[2] + turn;
        c.back = c.reach(c.away(c), c.far);
        const points = using(u),
          best = c.choose(points, u.stand[2]),
          at = points[1][0],
          out = c.away(best),
          eye = at.map((v, k) => v + out[k] * c.reach(out, best.near, 0.05, at));
        many++;
        // a doorway belongs to no room
        if (c.shows(eye, points, c.around(at)) < 0.75 || (c.spaceAt(at) >= 0 && c.spaceAt(eye) !== c.spaceAt(at))) poor.push(`${t.id} ${u.do}`);
      }
    }
  }
  // the inside of a bath hides legs from everywhere
  const others = poor.filter((p) => !p.startsWith('bathtub'));
  check(
    `${name}: sees whoever does something, from the same room`,
    others.length <= 0.01 * many,
    `${many - poor.length} of ${many}; ${[...new Set(poor)]}`,
  );
}

// ---- somebody who is thrown over ----
// tests/falls.py wrote down where the body is in twenty falls. The eye plays along from any side, as a visitor may stand anywhere
{
  const { every, roles, falls } = JSON.parse(gunzipSync(readFileSync(path.join(here, 'falls.json.gz')))),
    DOWN = ['falling', 'lying', 'getting up'];
  for (const [aspect, name] of [
    [1180 / 820, 'wide'],
    [820 / 1180, 'upright'],
    [390 / 844, 'on a phone'],
  ]) {
    let pictures = 0,
      seen = 0,
      longest = 0;
    const heights = [];
    for (const [n, rows] of falls.entries()) {
      const c = new Camera(),
        at = (row) => Object.fromEntries(roles.map((r, k) => [r, row[1].slice(3 * k, 3 * k + 3).map((v) => v / 100)])),
        step = (p, state) => {
          const low = DOWN.includes(state),
            person = Object.assign(Object.create(Person.prototype), { joint: (r) => p[r] }),
            t = performance.now();
          c.step(1 / 30, low ? person.trunk : person.middle, { stays: null, front: person.front, low, points: () => person.sights() });
          longest = Math.max(longest, performance.now() - t);
          return low && c.view(aspect);
        };
      c.enter(homes.flat, aspect);
      c.up = c.upTo = 0.07;
      const first = at(rows[0]);
      c.at = [...first.hips];
      c.yaw = 2.4 * n;
      Object.assign(c, c.choose(Object.assign(Object.create(Person.prototype), { joint: (r) => first[r] }).sights(), null), { near: Infinity });
      for (let k = 0; k < 150; k++) step(first, 'standing');
      for (let time = 0; time < every * (rows.length - 1); time += 1 / 30) {
        const k = Math.floor(time / every),
          t = time / every - k,
          [a, b] = [at(rows[k]), at(rows[k + 1])],
          p = Object.fromEntries(roles.map((r) => [r, a[r].map((v, i) => v + t * (b[r][i] - v))])),
          v = step(p, rows[k][0]);
        if (!v) continue;
        const most = [p.head, p.chest].map((q) => [q, 1]);
        pictures++;
        if (rows[k][0] !== 'falling') heights.push(v.eye[1]); // before that it is on its way up
        if (c.shows(v.eye, most, [...c.boxes, ...c.doors]) === 1 && !c.outsideOf(v, most)) seen++;
      }
    }
    heights.sort((a, b) => a - b);
    const [low, high] = [0.05, 0.95].map((q) => heights[Math.floor(q * heights.length)]);
    check(
      `thrown over, ${name}: head and chest are in view`,
      seen >= 0.95 * pictures,
      `${((100 * seen) / pictures).toFixed(1)} % of ${pictures} pictures in ${falls.length} falls`,
    );
    check(
      `thrown over, ${name}: the eye stays above`,
      low > 1 && high < 1.65,
      `${low.toFixed(2)} to ${high.toFixed(2)} m; the longest look ${longest.toFixed(0)} ms`,
    );
  }
}

// ---- the eye on the way: from the balcony door through the hall into the bedroom, while a finger turns the view all the time, or not at all ----
for (const [turning, name] of [
  [0, 'comes along through a door'],
  [0.02, 'a finger that turns the view does not lead it out of the room'],
]) {
  const plan = homes.flat,
    c = new Camera();
  c.enter(plan, 1366 / 1024);
  c.aspect = 1366 / 1024;
  const path = [
    [0.5, 1.6],
    [1.6, 0.2],
    [-1.6, -0.8],
    [-3.6, -0.8],
    [-4.6, -0.6],
  ];
  c.at = [path[0][0], 0.95, path[0][1]];
  let apart = 0,
    longest = 0,
    outside = 0;
  const run = (x, z, front, seconds) => {
    for (let t = 0; t < seconds; t += 1 / 30) {
      if (turning) c.turn(turning, 0);
      c.step(1 / 30, [x(t / seconds), 0.95, z(t / seconds)], {
        stays: null,
        front,
        points: () => standing([x(t / seconds), 0, z(t / seconds)], front),
      });
      const eye = c.at.map((v, k) => v + c.away(c)[k] * c.back),
        there = c.spaceAt(eye);
      if (there === c.spaceAt([1, 0, 3.3])) outside++;
      apart = c.spaceAt(c.at) >= 0 && there !== c.spaceAt(c.at) ? apart + 1 / 30 : 0;
      longest = Math.max(longest, apart);
    }
  };
  if (turning)
    run(
      () => path[0][0],
      () => path[0][1],
      0,
      12,
    ); // once all the way round
  for (let k = 1; k < path.length; k++) {
    const [[ax, az], [bx, bz]] = [path[k - 1], path[k]];
    run(
      (u) => ax + (bx - ax) * u,
      (u) => az + (bz - az) * u,
      Math.atan2(bx - ax, bz - az),
      Math.hypot(bx - ax, bz - az) / 1.2,
    );
  }
  const [x, z] = path.at(-1);
  run(
    () => x,
    () => z,
    0,
    6,
  );
  check(name, !outside && (turning > 0 || longest < 4), `${(outside / 30).toFixed(1)} s on the balcony, ${longest.toFixed(1)} s in another room`);
}

// ---- the blanket ----
const bed = homes.flat.things.find((t) => t.id === 'bed'),
  use = bed.uses.find((u) => u.do === 'lie'),
  [x, y, z, a] = use.seat;
const lying = (up = 0) => {
  const p = (ahead, side, high = 0.1) => [x + Math.sin(a) * ahead + Math.cos(a) * side, y + high + up, z + Math.cos(a) * ahead - Math.sin(a) * side],
    both = (role, ahead, side, high) => ({ [`${role}_l`]: p(ahead, side, high), [`${role}_r`]: p(ahead, -side, high) });
  return {
    ...{ hips: p(0, 0), spine: p(0.12, 0), chest: p(0.3, 0), neck: p(0.5, 0), head: p(0.6, 0, 0.12) },
    ...both('upper_arm', 0.42, 0.17),
    ...both('forearm', 0.18, 0.27, 0.06),
    ...both('hand', 0.0, 0.14, 0.27),
    ...both('thigh', -0.05, 0.09),
    ...both('shin', -0.45, 0.1, 0.07),
    ...both('foot', -0.83, 0.1, 0.05),
    ...both('toes', -0.9, 0.12, 0.17),
  };
};
const b = dress(new Blanket(bed));
const passes = (seconds, places) => {
  for (let t = 0; t < seconds; t += 1 / 30) {
    b.look(places);
    b.step(1 / 30, places && personOf(places));
  }
};
const points = () => Array.from({ length: b.p.length / 3 }, (_, k) => b.p.slice(3 * k, 3 * k + 3)),
  at = (p) => b.own(p),
  high = ([px, , pz]) => Math.max(...points().map((q) => (Math.hypot(q[0] - px, q[2] - pz) < 0.06 ? q[1] : -1))); // the blanket there, in the bed's own measure
const sitting = lying(0.45); // still above it
b.look(sitting);
b.want('open', 1.2);
passes(3, sitting);
const near = Math.sign(at(use.seat)[0]);
check(
  'the blanket opens, and the half of the bed is free',
  points().every((q) => q[0] * near < 0.12),
  `it reaches to ${Math.max(...points().map((q) => q[0] * near)).toFixed(2)} m`,
);
check(
  'it lies flat meanwhile',
  Math.max(...points().map((q) => q[1])) < b.top + 0.16,
  `${(Math.max(...points().map((q) => q[1])) - b.top).toFixed(2)} m high`,
);
const there = lying();
b.look(there);
b.want('over', 1.8);
passes(6, there);
const over = (role) => high(at(there[role])) - there[role][1];
check(
  'it covers belly and legs',
  ['hips', 'thigh_l', 'thigh_r', 'shin_l', 'shin_r', 'foot_l', 'foot_r'].every((r) => over(r) > 0.03),
);
const edge = Math.min(...points().map((q) => q[2]));
check('head and shoulders are free', edge > at(there.neck)[2] + 0.05, `it ends ${(edge - at(there.neck)[2]).toFixed(2)} m below the neck`);
check(
  'hands lie on it',
  ['hand_l', 'hand_r'].every((r) => over(r) < 0.01),
  ['hand_l', 'hand_r'].map((r) => over(r).toFixed(3)).join(' '),
);
b.want('open', 1.2);
passes(1.2, there);
check(
  'it opens again before the legs move',
  points().every((q) => q[0] * near < 0.2),
);

// ---- a loose cushion ----
const things = Object.fromEntries(homes.flat.things.map((t) => [t.id, t])),
  carried = new Map(),
  cushions = new Cushions({ plan: homes.flat, things, carry: (name, m) => (m ? carried.set(name, m) : carried.delete(name)) }),
  rest = things.sofa.uses.find((u) => u.do === 'lie'),
  long = 0.44,
  head = [rest.seat[0] + Math.sin(rest.seat[3]) * long, rest.seat[1] + 0.15, rest.seat[2] + Math.cos(rest.seat[3]) * long],
  wait = (use, where) => {
    for (let t = 0; t < 2; t += 1 / 30) cushions.step(1 / 30, use, long, where, null);
  };
wait(rest, [0, 1.6, 0]);
const [[name, m] = []] = carried;
if (m) {
  const size = things[name].size,
    place = (p) => [0, 1, 2].map((i) => m[4 * i] * p[0] + m[4 * i + 1] * p[1] + m[4 * i + 2] * p[2] + m[4 * i + 3]),
    middle = place([0, size[1] / 2, 0]),
    top = place([0, size[1] / 2, size[2] / 2])[1];
  check(
    'a cushion lies under the head',
    Math.hypot(middle[0] - head[0], middle[2] - head[2]) < 0.02 && top < head[1] + 0.02 && top > rest.seat[1],
    `${name}, its top ${(head[1] - top).toFixed(2)} m below the middle of the head`,
  );
  const [bx, by, bz, , bh] = cushions.boxes.at(-1);
  check('and hair can lie on it', Math.hypot(bx - middle[0], by - middle[1], bz - middle[2]) < 0.01 && Math.abs(by + bh / 2 - top) < 0.01);
} else check('a cushion lies under the head', false);
wait(null, head);
check('it stays while somebody lies on it', carried.size === 1);
wait(null, [0, 1.6, 0]);
check('and stands in its place again afterwards', carried.size === 0);

// a pillow is higher than its box, and round
const pillow = surfaces([bed]).filter((b) => b[2] > 1),
  tops = pillow.slice(-3).map((b) => b[1] + b[4] / 2);
check(
  'hair lies on the pillow that is drawn, not on its box',
  tops.every((v, i) => v > (i ? tops[i - 1] : 0.64)) && tops[2] < 0.7,
  tops.map((v) => v.toFixed(3)).join(' '),
);

// ---- the eyes ----
const { readCharacter } = await load('shaders/glb.js'),
  { Lids, Blink } = await load('lids.js');
for (const who of ['alex', 'sam']) {
  const file = readFileSync(path.join(site, `people/${who}.glb`)),
    mesh = readCharacter(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)),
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
