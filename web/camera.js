// The eye of the visitor. It goes round whoever is at home and stays inside the rooms; from far away the home is seen from above, like a model.
import { load } from './parts.js';

const { add, clamp, cross, dot, norm, perspective } = await load('NeuralHome', 'math');

const HIGH = 0.38, // tangent of half the angle that the picture is high
  FIGURE = 1.75, // metres: somebody of this height is seen whole at the start
  FILLS = 0.7, // and this much of the picture is filled
  NEAREST = 0.55, // metres
  EDGE = 0.06, // metres it keeps away from furniture
  THICK = { plant: 0.6, curtain: 1 }, // how much of their width hides what is behind
  LEAVE = 6.5, // further away than this one is outside
  MODEL = [8, 30], // how far away outside
  ALONE = 4, // seconds after the last turn by hand until it looks for a good place by itself
  LEFT = 1.2, // and until it leaves a view by hand in which somebody is hidden
  LOOKS = 28, // directions it tries,
  QUICK = 16, // and when it has to be quick
  HEIGHTS = [0.06, 0.2, 0.38, 0.56], // and how steeply it looks down from there
  SHARES = [1, 0.8, 0.62], // and parts of the way back to the wall
  LYING = 0.45, // so steeply one looks best at somebody who lies
  HIDDEN = 1.2, // seconds that somebody may be hidden behind something until it looks for another place
  // Whoever falls, lies on the floor or gets up is looked at from above: the eye does not go down with them
  ABOVE = [1.4, 1.6, 1.2], // metres over the floor, the best first
  STEEPEST = 1.1, // radians
  LOST = 0.1, // seconds between two looks whether such a person is hidden
  SOON = 0.35, // seconds: it looks for a place for where somebody who falls will be then
  LET_GO = 0.6, // seconds after the last turn by hand until it does that
  // places of the picture, x and y from -1 to 1, where nothing should stand close to the eye
  FRONT = [-0.8, -0.35, 0.35, 0.8].flatMap((x) => [-0.8, -0.35, 0.2].map((y) => [x, y]));

// Whom one sees standing there: [place, how much it matters], head first, then the middle
export function standing([x, , z], front, up = 0) {
  const side = [0.12 * Math.cos(front), -0.12 * Math.sin(front)],
    at = (h, s = 0) => [x + side[0] * s, up + h, z + side[1] * s];
  return [
    [at(1.6), 3],
    [at(0.95), 3],
    [at(0.5, 1), 1],
    [at(0.5, -1), 1],
    [at(0.1, 1), 1],
    [at(0.1, -1), 1],
  ];
}

// The same for the place where somebody will be who uses a thing: use, see NeuralHome docs/format.md
export function using({ stand, seat0, seat = seat0, lie, step }) {
  if (!seat) return standing([stand[0], 0, stand[1]], stand[2], step?.y || 0);
  const [x, y, z, a] = seat,
    at = (ahead, up, side = 0) => [x + Math.sin(a) * ahead + Math.cos(a) * side, Math.max(0.08, up), z + Math.cos(a) * ahead - Math.sin(a) * side];
  if (lie)
    return [
      [at(0.62, y + 0.14), 3],
      [at(0, y + 0.12), 3],
      [at(-0.45, y + 0.1, 0.1), 1],
      [at(-0.45, y + 0.1, -0.1), 1],
      [at(-0.85, y + 0.1, 0.1), 1],
      [at(-0.85, y + 0.1, -0.1), 1],
    ];
  return [
    [at(0, y + 0.72), 3],
    [at(0, y + 0.15), 3],
    [at(0.45, y + 0.06, 0.1), 1],
    [at(0.45, y + 0.06, -0.1), 1],
    [at(0.5, y - 0.35, 0.1), 1],
    [at(0.5, y - 0.35, -0.1), 1],
  ];
}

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
      best: null, // { yaw, pitch }: where it goes by itself
      near: Infinity, // no further away than this, or something would be in between
      byHand: false, // the visitor has chosen this view; it is only left when it shows nobody any more, or something new begins
      room: null, // the space the eye has to stay in
      hidden: 0,
      low: false, // it looks at somebody on the floor,
      lost: 0,
      going: [0, 0, 0], // metres a second
      over: ABOVE[0], // from so high
      aspect: 1,
      doors: [],
    });
    this.model = { yaw: 0.5, pitch: 0.95, far: 15 };
  }

  // a home: its rooms, and the doors between them
  enter(plan, aspect = 1) {
    this.rooms = plan.rooms.map((r) => r.box);
    this.spaces = this.rooms.map((_, k) => k);
    for (const { kind, at, along } of plan.openings) {
      if (kind !== 'wide') continue; // a door shuts, and hides whoever is behind it
      const [a, b] = [-0.3, 0.3].map((d) => this.spaceAt(along === 'x' ? [at[0], 0, at[1] + d] : [at[0] + d, 0, at[1]]));
      this.spaces = this.spaces.map((s) => (s === b ? a : s));
    }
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
      // leaves and curtains stop nobody, but one cannot look through them
      .concat(
        plan.things
          .filter((t) => t.kind in THICK)
          .map(({ at: [x, y, z], size: [w, h, d], turn, kind }) => [x, y + h / 2, z, w * THICK[kind], h, d * THICK[kind], turn]),
      )
      .map(([x, y, z, w, h, d, a]) => ({ x, y, z, w: w / 2, h: h / 2, d: d / 2, s: Math.sin(a), c: Math.cos(a) }));
    this.doors = [];
    this.best = this.room = null;
    const [x, z, turn] = plan.start;
    this.at = [x, 0.95, z];
    this.whole = (h) => FIGURE / (2 * FILLS * h);
    this.far = this.now = this.back = this.whole(this.high(aspect));
    this.pitch = 0.06;
    this.near = Infinity;
    this.byHand = false;
    this.yaw = turn + 0.45;
    const best = this.choose(standing(this.at, turn), turn);
    Object.assign(this, { yaw: best.yaw, pitch: best.pitch });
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
      return Math.abs(y - b.y) < b.h + EDGE && Math.abs(p * b.c - q * b.s) < b.w + EDGE && Math.abs(p * b.s + q * b.c) < b.d + EDGE;
    });
  }

  // how far one sees from a place in this direction, up to `most`: until furniture, an open door or a wall is in the way
  sees(from, way, most, boxes) {
    let far = most;
    for (const b of boxes) {
      const p = from[0] - b.x,
        q = from[2] - b.z,
        o = [p * b.c - q * b.s, from[1] - b.y, p * b.s + q * b.c],
        w = [way[0] * b.c - way[2] * b.s, way[1], way[0] * b.s + way[2] * b.c],
        half = [b.w, b.h, b.d];
      let near = 0,
        end = far;
      for (let k = 0; k < 3 && near < end; k++) {
        const v = Math.abs(w[k]) < 1e-9 ? 1e-9 : w[k],
          a = (-half[k] - o[k]) / v,
          e = (half[k] - o[k]) / v;
        near = Math.max(near, Math.min(a, e));
        end = Math.min(end, Math.max(a, e));
      }
      if (near < end) far = near;
    }
    for (let t = 0.1; t < far; t += 0.1) if (!this.open(add(from, way, t))) return t;
    return far;
  }

  // is there air, and no wall?
  open([x, y, z]) {
    return (
      this.rooms.some((b) => x > b[0] && x < b[2] && z > b[1] && z < b[3]) ||
      this.gates.some(({ box: b, top }) => y < top && x > b[0] && x < b[2] && z > b[1] && z < b[3])
    );
  }

  // Which part of somebody is seen from there, 0 to 1. points: [place, how much it matters]
  shows(eye, points, boxes) {
    let seen = 0,
      all = 0;
    for (const [p, weight] of points) {
      const way = p.map((v, k) => v - eye[k]),
        far = Math.max(1e-6, Math.hypot(...way)),
        most = Math.max(0, far - 0.12); // what one leans on is no obstacle
      all += weight;
      if (
        this.sees(
          eye,
          way.map((v) => v / far),
          most,
          boxes,
        ) >= most
      )
        seen += weight;
    }
    return seen / all;
  }

  // the same number for places in one room, or in rooms without a door in between; -1: in a doorway
  spaceAt([x, , z]) {
    const k = this.rooms.findIndex((b) => x > b[0] && x < b[2] && z > b[1] && z < b[3]);
    return k < 0 ? k : this.spaces[k];
  }

  around(at) {
    return [...this.boxes, ...this.doors].filter((b) => Math.hypot(b.x - at[0], b.z - at[2]) < this.far + 1.2);
  }

  // how far back it can go in this direction, up to `most`; 0: there is no good place at all
  // `space`: it has to stay in there, and not go out through a door or onto the balcony
  reach(out, most, step = 0.05, at = this.at, space = null) {
    let far = 0,
      inside = false;
    for (let t = step; t <= most + 1e-3; t += step) {
      const p = add(at, out, t);
      if (!this.free(p)) break;
      if (space !== null) {
        const here = this.spaceAt(p);
        if (here !== space && (inside || here >= 0)) break;
        inside ||= here === space;
      }
      if (t >= NEAREST && !this.within(p)) far = t;
    }
    return far;
  }

  // Everything about one picture: the eye on this side of what it looks at, so far away. aside, up: the part of the picture that a sheet covers,
  // so the figure stands in the middle of the rest
  look(at, out, far, aside = this.asideTo, up = this.upTo) {
    const high = this.high(this.aspect),
      ahead = out.map((v) => -v),
      right = norm(cross(ahead, [0, 1, 0])),
      above = cross(right, ahead),
      to = add(add(at, right, aside * high * this.aspect * far), above, -up * high * far);
    return { eye: add(to, out, far), ahead, right, above, high, aspect: this.aspect };
  }

  // how much of what matters is not in the picture at all. The bar covers a little of it below
  outsideOf({ eye, ahead, right, above, high, aspect }, points) {
    let all = 0;
    for (const [p, weight] of points) {
      const way = p.map((c, i) => c - eye[i]),
        deep = Math.max(0.05, dot(way, ahead)) * high,
        y = dot(way, above) / deep;
      if (Math.abs(dot(way, right)) > 0.95 * deep * aspect || y > 0.95 || y < -0.8) all += weight;
    }
    return all;
  }

  // how steeply it looks down at a place when it is so high over the floor and so far away
  down(high, at, far) {
    return Math.asin(clamp((high - at[1]) / Math.max(far, NEAREST), 0, Math.sin(STEEPEST)));
  }

  // places for the eye all round somebody: back to the wall, and a part of the way
  *places(at, low) {
    const looks = low ? QUICK : LOOKS;
    for (const high of low ? ABOVE : HEIGHTS) {
      for (let k = 0; k < looks; k++) {
        const yaw = this.yaw + ((k - looks / 2) / looks) * 2 * Math.PI;
        if (low) {
          for (const share of SHARES) {
            const far = this.far * share,
              pitch = this.down(high, at, far),
              out = this.away({ yaw, pitch });
            if (this.reach(out, far, 0.15, at) > far - 0.16) yield { yaw, pitch, out, far, high };
          }
          continue;
        }
        const out = this.away({ yaw, pitch: high }),
          whole = this.reach(out, this.far, 0.15, at);
        for (const share of whole ? SHARES : []) {
          const far = whole * share;
          if (far >= NEAREST && (share === 1 || far >= 0.45 * this.far)) yield { yaw, pitch: high, out, far };
        }
      }
      if (low) yield null; // is there a good one already?
    }
  }

  // The best place for the eye: in the same room, with nothing between it and head, middle and feet, nothing large in the foreground; of
  // several such places the one that is close to where it is now, rather from the front.
  // low: the middle of somebody who falls, lies on the floor or gets up. Then the way there counts too, as nothing waits until the eye has arrived
  choose(points, front, low = null) {
    const at = low || points[1][0],
      space = this.spaceAt(at),
      boxes = this.around(at),
      lying = low || Math.abs(points[0][0][1] - points[1][0][1]) < 0.3,
      now = add(at, this.away(this), this.back),
      body = points[0][0].map((v, i) => v - points[1][0][i]);
    let best = { yaw: this.yaw, pitch: this.pitch, near: this.near, over: this.over },
      most = -1e9;
    for (const place of this.places(at, low)) {
      if (!place && best.all) break;
      if (!place) continue;
      const { yaw, pitch, out, far, high: over } = place,
        eye = add(at, out, far);
      if (this.within(eye)) continue;
      const up = (body[0] * Math.sin(yaw) + body[2] * Math.cos(yaw)) / (Math.hypot(body[0], body[2]) || 1), // from the feet one sees no face
        face = lying ? 2.5 * Math.min(0, up + 0.3) : front === null ? 0 : 0.9 * Math.cos(yaw - front - 0.5 * Math.sign(Math.sin(yaw - front))),
        steep = low ? 1.5 * Math.abs(over - ABOVE[0]) : lying ? 1.5 * Math.abs(pitch - LYING) : 1.2 * (pitch - HEIGHTS[0]);
      let score =
        (1.4 * far) / this.far -
        3 * Math.max(0, 0.6 - far / this.far) +
        face * (low ? 0.4 : 1) -
        steep -
        0.22 * Math.hypot(...eye.map((v, i) => v - now[i])) -
        (low ? 0.4 : 0.12) * Math.abs(yaw - this.yaw);
      if (space >= 0 && this.spaceAt(eye) !== space) score -= 4;
      const v = this.look(at, out, far),
        close = 0.65 * far;
      const missing = this.outsideOf(v, points);
      score -= (low ? 0.8 : 0.35) * missing;
      if (score + 6 < most) continue; // whatever is seen from there, it cannot win
      const seen = this.shows(v.eye, points, boxes);
      score += 6 * seen;
      if (score < most) continue;
      for (const [x, y] of FRONT) if (this.sees(v.eye, Camera.ray(v, x, y), close, boxes) < close) score -= 2.5 / FRONT.length;
      for (const t of low && score > most ? [0.35, 0.7] : []) {
        const half = this.away({ yaw: this.yaw + (yaw - this.yaw) * t, pitch: this.pitch + (pitch - this.pitch) * t });
        score -= 1.5 * (1 - this.shows(add(at, half, this.reach(half, far, 0.15, at) || NEAREST), points, boxes));
      }
      if (score > most) [best, most] = [{ yaw, pitch, near: far, over: over ?? this.over, all: seen > 0.99 && !missing }, score];
    }
    return best;
  }

  // at: the middle of whoever is there. figure: { points: what should be seen of it, see `shows`, front: where it looks to, an angle, and stays:
  // the name of what it does, when it stays somewhere to do something, else null; low: it falls, lies on the floor or gets up }
  step(dt, at, figure = null) {
    const soft = (k) => 1 - Math.exp(-dt * k);
    if (at) {
      const from = this.last || at;
      this.going = this.going.map((v, i) => v + ((at[i] - from[i]) / Math.max(dt, 1e-3) - v) * soft(12));
      this.last = at;
      this.at = this.at.map((v, i) => v + (at[i] - v) * soft(5));
    }
    this.alone += dt;
    this.since = (this.since || 0) + dt;
    if (figure && figure.stays !== this.stayed && figure.stays) this.byHand = false; // something new begins
    this.floor(dt, figure);
    // Whoever goes through a door is followed with the eyes first; then the eye comes along and stays in that room
    const space = this.spaceAt(this.at);
    if (space >= 0) {
      if (this.spaceAt(add(this.at, this.away(this), this.back)) === space) this.room = space;
      else if (this.room !== space) this.room = null;
    }
    if (figure && !this.low && this.alone > (this.byHand ? LEFT : ALONE) && this.since > 0.4 && !this.outside) {
      const { stays } = figure,
        points = figure.points(),
        eye = add(this.at, this.away(this), this.back),
        settled = !this.byHand && stays !== this.stayed && (stays || this.near < Infinity || this.pitch > HEIGHTS[1]);
      if (this.best === null) {
        const lost = this.shows(eye, points, this.around(this.at)) < 0.7 || (space >= 0 && this.spaceAt(eye) !== space);
        this.hidden = lost ? this.hidden + this.since : 0;
      }
      if (settled || this.hidden > HIDDEN) {
        this.best = this.choose(points, stays ? figure.front : null);
        this.near = stays ? this.best.near : Infinity; // on the way it may stay as far behind as there is room
        this.hidden = -HIDDEN; // time to get there
        this.byHand = false;
      }
      this.stayed = stays;
      this.since = 0;
    }
    if (this.low && this.alone > LET_GO) this.pitch += (this.down(this.over, this.at, this.back) - this.pitch) * soft(7);
    if (this.best) {
      this.yaw += (this.best.yaw - this.yaw) * soft(this.low ? 5 : 1.8);
      if (this.low) this.best.pitch = this.pitch;
      this.pitch += (this.best.pitch - this.pitch) * soft(1.8);
      if (Math.abs(this.best.yaw - this.yaw) + Math.abs(this.best.pitch - this.pitch) < 0.01) this.best = null;
    }
    this.now += (Math.min(this.far, this.near) - this.now) * soft(this.byHand || this.alone < 1 ? 9 : 2.5);
    this.aside += (this.asideTo - this.aside) * soft(7);
    this.up += (this.upTo - this.up) * soft(7);
    const free = this.reach(this.away(this), this.now, 0.05, this.at, this.room) || NEAREST;
    // quickly in front of a wall, slowly back again
    this.back += (free - this.back) * soft(free < this.back ? 18 : 4);
  }

  // Somebody falls, lies on the floor or gets up: the eye stays above them, and goes where it sees them well
  floor(dt, figure) {
    const low = !!figure?.low && !this.outside;
    if (low !== this.low) {
      this.low = low;
      this.near = Infinity;
      this.lost = LOST;
      if (low) Object.assign(this, { best: null, over: ABOVE[0] });
    }
    this.lost += dt;
    if (!low || this.alone < LET_GO || this.lost < LOST) return;
    this.lost = 0;
    const soon = (p) => [p[0] + SOON * this.going[0], p[1], p[2] + SOON * this.going[2]],
      points = figure.points(),
      at = soon(this.at),
      boxes = this.around(at),
      o = this.best ? { yaw: this.best.yaw, pitch: this.down(this.over, at, this.best.near) } : this,
      v = this.look(at, this.away(o), this.best ? this.best.near : this.back),
      // where they are now, and where that is on the floor: somebody who falls is there in a moment
      all = [...points, ...points.map(([p, weight]) => [soon([p[0], Math.min(p[1], 0.15), p[2]]), weight])],
      most = all.filter(([, weight]) => weight > 1);
    if (this.shows(v.eye, most, boxes) > 0.99 && !this.outsideOf(v, most.slice(0, most.length / 2))) return;
    this.best = this.choose(all, null, at);
    if (!this.best.all) this.lost = -4 * LOST; // there is nothing better for the moment
    this.near = this.best.near;
    this.over = this.best.over;
    this.byHand = false;
  }

  away({ yaw, pitch }) {
    return [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  }

  // a narrow picture, a phone held upright, sees more upwards and downwards instead of less to the sides
  high(aspect) {
    return (this.outside ? 0.3 : HIGH) * Math.max(1, 0.95 / aspect) ** (this.outside ? 1 : 0.45);
  }

  // the picture as it is now
  view(aspect) {
    this.aspect = aspect;
    const out = this.away(this.outside ? this.model : this),
      far = this.outside ? (this.model.far * this.size) / 11.5 : this.back,
      v = this.look(this.outside ? this.middle : this.at, out, far, this.aside, this.up);
    return { ...v, matrix: perspective(v.eye, v.ahead, v.high, aspect, this.outside ? 0.5 : 0.05) };
  }

  // the way into the picture at a point: x, y from -1 to 1, y upwards
  static ray(v, x, y) {
    return norm(add(add(v.ahead, v.right, x * v.high * v.aspect), v.above, y * v.high));
  }

  turn(dx, dy) {
    this.mine();
    const o = this.outside ? this.model : this;
    o.yaw -= dx;
    o.pitch = this.outside ? clamp(o.pitch + dy, 0.35, 1.45) : clamp(o.pitch + dy, -0.5, 1.2);
  }

  // from now on the visitor decides
  mine() {
    if (this.near < Infinity) this.far = this.now;
    Object.assign(this, { alone: 0, best: null, near: Infinity, byHand: true });
  }

  closer(k) {
    this.mine();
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
