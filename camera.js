// The eye of the visitor. It goes round whoever is at home and stays inside the rooms; from far away the home is seen from above, like a model.
import { add, clamp, cross, norm, perspective } from './house/math.js';

const HIGH = 0.38, // tangent of half the angle that the picture is high
  FIGURE = 1.75, // metres: somebody of this height is seen whole at the start
  FILLS = 0.7, // and this much of the picture is filled
  NEAREST = 0.55, // metres
  LEAVE = 6.5, // further away than this one is outside
  MODEL = [8, 30], // how far away outside
  ALONE = 4, // seconds after the last turn by hand until it looks for a good place by itself
  LOOKS = 28; // directions it tries

export class Camera {
  constructor() {
    Object.assign(this, {
      yaw: 0,
      pitch: 0.06,
      far: 3,
      now: 3,
      back: 3,
      at: [0, 1, 0],
      aside: 0,
      asideTo: 0,
      up: 0,
      upTo: 0,
      outside: false,
      alone: ALONE,
      best: null,
    });
    this.model = { yaw: 0.5, pitch: 0.95, far: 15 };
  }

  // a home: its rooms, and the doors between them
  enter(plan, aspect = 1) {
    this.rooms = plan.rooms.map((r) => r.box);
    this.gates = plan.openings
      .filter((o) => o.kind !== 'window')
      .map((o) => {
        const half = o.wide / 2 - 0.08,
          deep = o.thick / 2 + 0.2,
          [a, b] = o.along === 'x' ? [half, deep] : [deep, half];
        return { box: [o.at[0] - a, o.at[1] - b, o.at[0] + a, o.at[1] + b], top: o.top - 0.1 };
      });
    const all = [0, 1, 2, 3].map((k) => (k < 2 ? Math.min : Math.max)(...this.rooms.map((b) => b[k])));
    this.middle = [(all[0] + all[2]) / 2, 0.6, (all[1] + all[3]) / 2];
    this.size = Math.hypot(all[2] - all[0], all[3] - all[1]);
    this.boxes = plan.things
      .flatMap((t) => t.boxes || [])
      .map(([x, y, z, w, h, d, a]) => ({ x, y, z, w: w / 2 + 0.06, h: h / 2 + 0.06, d: d / 2 + 0.06, s: Math.sin(a), c: Math.cos(a) }));
    this.best = null;
    const [x, z, turn] = plan.start;
    this.at = [x, 0.95, z];
    this.whole = (h) => FIGURE / (2 * FILLS * h);
    this.far = this.now = this.back = this.whole(this.high(aspect));
    this.pitch = 0.06;
    this.yaw = turn + 0.45;
    this.yaw = this.choose(turn);
  }

  // may the eye be here?
  free([x, y, z]) {
    if (y < 0.12 || y > 2.4) return false;
    const inside = (b, m) => x > b[0] + m && x < b[2] - m && z > b[1] + m && z < b[3] - m;
    return this.rooms.some((b) => inside(b, 0.1)) || this.gates.some((g) => y < g.top && inside(g.box, 0));
  }

  // furniture is no wall, but nobody looks out of a cupboard
  within([x, y, z]) {
    return this.boxes.some((b) => {
      const p = x - b.x,
        q = z - b.z;
      return Math.abs(y - b.y) < b.h && Math.abs(p * b.c - q * b.s) < b.w && Math.abs(p * b.s + q * b.c) < b.d;
    });
  }

  // how far back it can go in this direction, up to `most`; 0: there is no good place at all
  reach(out, most, step = 0.05) {
    let far = 0;
    for (let t = step; t <= most + 1e-3; t += step) {
      const p = add(this.at, out, t);
      if (!this.free(p)) break;
      if (t >= NEAREST && !this.within(p)) far = t;
    }
    return far;
  }

  // the direction with the best view: far enough away, rather from the front, and not further round than needed
  choose(front) {
    let best = null,
      most = -9;
    for (let k = 0; k < LOOKS; k++) {
      const yaw = this.yaw + ((k - LOOKS / 2) / LOOKS) * 2 * Math.PI,
        far = this.reach(this.away({ yaw, pitch: this.pitch }), this.far, 0.15);
      const score =
        far / this.far +
        (front === null ? 0 : 0.5 * Math.cos(yaw - front - 0.5 * Math.sign(Math.sin(yaw - front)))) -
        0.35 * Math.abs(k / LOOKS - 0.5);
      if (score > most) [best, most] = [yaw, score];
    }
    return best;
  }

  // front: where the figure looks to, an angle, when it stays somewhere to do something; else null
  step(dt, at, front = null) {
    const soft = (k) => 1 - Math.exp(-dt * k);
    if (at) this.at = this.at.map((v, i) => v + (at[i] - v) * soft(5));
    this.alone += dt;
    this.since = (this.since || 0) + dt;
    if (this.alone > ALONE && this.since > 0.4 && !this.outside) {
      this.since = 0;
      const settled = front !== null && !this.stayed, // it has just begun to do something
        tight = this.reach(this.away(this), this.far, 0.15) < 0.5 * this.far;
      if (settled || tight) this.best = this.choose(front);
      this.stayed = front !== null;
    }
    if (this.best !== null) {
      this.yaw += (this.best - this.yaw) * soft(1.8);
      if (Math.abs(this.best - this.yaw) < 0.01) this.best = null;
    }
    this.now += (this.far - this.now) * soft(9);
    this.aside += (this.asideTo - this.aside) * soft(7);
    this.up += (this.upTo - this.up) * soft(7);
    const free = this.reach(this.away(this), this.now) || NEAREST;
    // quickly in front of a wall, slowly back again
    this.back += (free - this.back) * soft(free < this.back ? 18 : 4);
  }

  away({ yaw, pitch }) {
    return [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  }

  // a narrow picture, a phone held upright, sees more upwards and downwards instead of less to the sides
  high(aspect) {
    return (this.outside ? 0.3 : HIGH) * Math.max(1, 0.95 / aspect) ** (this.outside ? 1 : 0.45);
  }

  // everything about one picture. aside, up: the part of the picture that a sheet covers, so the figure stands in the middle of the rest
  view(aspect) {
    const high = this.high(aspect),
      out = this.away(this.outside ? this.model : this),
      far = this.outside ? (this.model.far * this.size) / 11.5 : this.back,
      ahead = out.map((v) => -v),
      right = norm(cross(ahead, [0, 1, 0])),
      above = cross(right, ahead);
    const look = add(add(this.outside ? this.middle : this.at, right, this.aside * high * aspect * far), above, -this.up * high * far),
      eye = add(look, out, far);
    return { eye, ahead, right, above, high, aspect, matrix: perspective(eye, ahead, high, aspect, this.outside ? 0.5 : 0.05) };
  }

  // the way into the picture at a point: x, y from -1 to 1, y upwards
  static ray(v, x, y) {
    return norm(add(add(v.ahead, v.right, x * v.high * v.aspect), v.above, y * v.high));
  }

  turn(dx, dy) {
    this.alone = 0;
    this.best = null;
    const o = this.outside ? this.model : this;
    o.yaw -= dx;
    o.pitch = this.outside ? clamp(o.pitch + dy, 0.35, 1.45) : clamp(o.pitch + dy, -0.5, 1.2);
  }

  closer(k) {
    if (this.outside) {
      this.model.far /= k;
      if (this.model.far < MODEL[0]) this.leave(false);
      this.model.far = clamp(this.model.far, MODEL[0], MODEL[1]);
    } else {
      this.far = Math.max(NEAREST, this.far / k);
      if (this.far > LEAVE) this.leave(true);
    }
  }

  leave(on) {
    if (on === this.outside) return;
    this.outside = on;
    if (on) Object.assign(this.model, { yaw: this.yaw, far: 15 });
    else {
      this.yaw = this.model.yaw;
      this.pitch = 0.12;
      this.far = 3.4;
      this.now = this.back = LEAVE;
    }
    this.left?.(on);
  }
}
