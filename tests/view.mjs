// What a visitor sees, without a browser: the eye finds a free place for everything that is done at home, a blanket opens, covers and opens again,
// and a loose cushion comes to lie under the head.
//
//     node tests/view.mjs [site]
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)),
  site = path.resolve(process.argv[2] || path.join(here, '..', 'site')),
  load = (f) => import(pathToFileURL(path.join(site, f)).href),
  { Camera, using } = await load('camera.js'),
  { Blanket } = await load('house/blanket.js'),
  { dress } = await load('bed.js'),
  { Cushions } = await load('cushion.js'),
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
} else check('a cushion lies under the head', false);
wait(null, head);
check('it stays while somebody lies on it', carried.size === 1);
wait(null, [0, 1.6, 0]);
check('and stands in its place again afterwards', carried.size === 0);
process.exit(bad ? 1 : 0);
