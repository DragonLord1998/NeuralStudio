// Loose cushions stand where the head of somebody who lies down there would be. So one of them is laid flat under the head, and is put back
// when they have got up.
// Until NeuralHome has it.
const NEAR = 0.45, // metres from the head: this one is in the way
  LONG = 0.9, // seconds until it lies there
  LIFT = 0.1, // metres that it is lifted on the way
  FLAT = 0.7; // a cushion that lies is not as thick as one that stands

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  unit = (a) => a.map((v) => v / Math.hypot(...a)),
  mix = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);

// What hair lies on, as rows of x, y, z of the middle, width, height, depth, turn. The boxes of a plan are made for bodies, which sink in a little;
// hair lies on the cloth itself, and that is a little higher. A pillow is round: three steps, as wide and as high as the drawn ones.
const CLOTH = 0.008,
  PILLOW = 0.15, // metres: a box of a bed that is no higher than this is a pillow
  STUFFED = 0.065, // and so much of it is above the box
  STEPS = [
    [1, 0.73],
    [0.84, 0.84],
    [0.58, 0.96],
  ];
const higher = ([x, y, z, w, h, d, turn], more) => [x, y + more / 2, z, w, h + more, d, turn],
  round = ([x, y, z, w, h, d, turn]) => STEPS.map(([part, up]) => [x, y - (h * (1 - up)) / 2, z, w * part, h * up, d * part, turn]);
export const surfaces = (things) =>
  things.flatMap((t) => (t.boxes || []).flatMap((b) => (t.kind === 'bed' && b[4] <= PILLOW ? round(higher(b, STUFFED)) : [higher(b, CLOTH)])));

export class Cushions {
  constructor(home) {
    this.home = home;
    this.all = home.plan.things.filter((t) => t.kind === 'cushion' && t.on);
    this.laid = new Map(); // name: { head, ahead, u }
  }

  // use: what somebody lies down for, or null. long: from the hips to the head. head: where it is now. held: name of what is in a hand.
  // -> true when a cushion has come to lie somewhere, or stands again
  step(dt, use, long, head, held) {
    if (use?.lie && use.seat && !this.laid.size) {
      const [x, , z, a] = use.seat,
        ahead = [Math.sin(a), 0, Math.cos(a)],
        to = [x + ahead[0] * long, z + ahead[2] * long],
        near = (t) => Math.hypot(t.at[0] - to[0], t.at[2] - to[1]),
        [first] = this.all.filter((t) => near(t) < NEAR && t.id !== held).sort((p, q) => near(p) - near(q));
      if (first) this.laid.set(first.id, { to, ahead, u: 0 });
    }
    let changed = false;
    for (const [name, c] of this.laid) {
      const was = c.u,
        gone = !use && !(head && Math.hypot(head[0] - c.to[0], head[2] - c.to[1]) < NEAR);
      c.u = Math.max(0, Math.min(1, c.u + (use ? dt : gone ? -dt : 0) / LONG));
      if (name === held || (gone && !c.u)) {
        this.laid.delete(name);
        if (name !== held) this.home.carry(name, null);
      } else this.home.carry(name, this.matrix(this.home.things[name], c));
      changed ||= (was === 1) !== (c.u === 1);
    }
    return changed;
  }

  // those that lie somewhere, as rows of x, y, z of the middle, width, height, depth, turn: hair lies on them
  get boxes() {
    return [...this.laid]
      .filter(([, c]) => c.u === 1)
      .flatMap(([name, c]) => {
        const { at, size } = this.home.things[name],
          [x] = this.axes(this.home.things[name], c.ahead);
        return round([c.to[0], at[1] + (size[2] / 2) * FLAT, c.to[1], size[0], size[2] * FLAT, size[1], Math.atan2(-x[2], x[0])]);
      });
  }

  // how it lies: its width and its height, in the room. It tips over with as little turning as possible, its front upwards
  axes(t, ahead) {
    const up = [0, 1, 0],
      wide = [Math.cos(t.turn), 0, -Math.sin(t.turn)],
      side = cross(up, ahead),
      flat = [ahead, side, ahead.map((v) => -v), side.map((v) => -v)].sort((a, b) => dot(b, wide) - dot(a, wide))[0];
    return [flat, cross(up, flat), wide];
  }

  matrix(t, { to, ahead, u: part }) {
    const u = part * part * (3 - 2 * part),
      up = [0, 1, 0],
      [flat, back, wide] = this.axes(t, ahead),
      x = unit(mix(wide, flat, u)),
      rough = mix(up, back, u),
      y = unit(rough.map((v, i) => v - dot(rough, x) * x[i])),
      z = cross(x, y).map((v) => v * (1 + (FLAT - 1) * u)),
      half = t.size[1] / 2,
      lies = [to[0] - back[0] * half, t.at[1] + (t.size[2] / 2) * FLAT, to[1] - back[2] * half],
      at = mix(t.at, lies, u);
    at[1] += LIFT * Math.sin(Math.PI * u);
    return [0, 1, 2].flatMap((i) => [x[i], y[i], z[i], at[i]]);
  }
}
