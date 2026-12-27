// Eyelids, for characters whose face has none that can be moved. The shape of the face says where each eye is open; to close it, the rims turn
// round the middle of the eyeball until they meet, and the skin above follows. Three bones for each eye do that: the upper lid, the upper lid half
// way, so that skin which hangs between it and the head does not cut through the ball, and the lower lid. They cost nothing while drawing.
// Until NeuralShaders has eyelids that close.
import { load } from './parts.js';

const { piecesOf } = await load('NeuralShaders', 'mesh');

const STEP = Math.PI / 90, // of the map of what covers an eye: two degrees
  SIDE = 40, // steps to each side,
  HIGH = 35, // and upwards and downwards
  ABOVE = 0.6, // radians over the upper rim that still move with it,
  BELOW = 0.35, // and under the lower one
  MEET = 0.14, // so much of the way is done by the lower lid
  OVER = 0.05, // radians that the upper one comes to lie over it
  FREE = 0.0004, // metres between the ball and a lid
  BEHIND = 0.0003, // skin that is not further from the ball than this belongs to the socket behind it
  LID = 0.0055, // up to here from the ball it is all lid, and none any more at twice of it
  FACE = 0.045, // metres round the middle of an eye
  LEAST = 0.12; // radians: an eye that is less open has no lids to close

const [SHUT, STAY, OPEN] = [0.08, 0.04, 0.16], // seconds of a blink
  BETWEEN = [2, 8], // seconds from one to the next
  DROP = 2.2, // seconds until the eyes of somebody who falls asleep are closed,
  WAKE = 0.7; // and open again

const smooth = (t) => ((t = Math.max(0, Math.min(1, t))), t * t * (3 - 2 * t));
// parts of a mesh are [name, first face, face after the last one]
const pointsOf = (mesh, parts) => [...new Set(parts.flatMap(([, from, to]) => [...mesh.faces.subarray(3 * from, 3 * to)]))];

// each lash as a list of points
function lashesOf(mesh, [, from, to]) {
  const faces = mesh.faces.subarray(3 * from, 3 * to),
    own = [...new Set(faces)],
    at = new Map(own.map((i, k) => [i, k])),
    points = Float32Array.from({ length: 3 * own.length }, (_, k) => mesh.points[3 * own[(k / 3) | 0] + (k % 3)]);
  return piecesOf({ points, faces: faces.map((i) => at.get(i)) }).map((piece) => piece.map((k) => own[k]));
}

export class Lids {
  // adds the bones to the mesh, so it has to come before anything is made of that
  constructor(mesh) {
    this.eyes = []; // { c: middle of the eyeball, up: radians the upper lid turns, low: and the lower one, grow: how much larger they get }
    this.first = mesh.joints.length; // the number of the first new bone
    const x = mesh.points,
      balls = pointsOf(
        mesh,
        mesh.parts.filter(([name]) => /^(?!.*(lid|lash|brow)).*eye/i.test(name)),
      ),
      lashes = mesh.parts.filter(([name]) => /lash/i.test(name)).flatMap((p) => lashesOf(mesh, p)),
      skin = mesh.parts.filter(([name]) => !/eye(?!lid)|lash|cornea|iris|sclera|hair|brow/i.test(name));
    if (!balls.length) return;
    this.weights = Float32Array.from(mesh.weights);
    this.bones = Uint16Array.from(mesh.bones);
    const across = balls.reduce((s, i) => s + x[3 * i], 0) / balls.length;
    for (const side of [1, -1]) {
      const own = balls.filter((i) => (x[3 * i] - across) * side > 0);
      if (own.length < 8) return;
      const c = [0, 1, 2].map((k) => (Math.min(...own.map((i) => x[3 * i + k])) + Math.max(...own.map((i) => x[3 * i + k]))) / 2),
        far = own.map((i) => Math.hypot(...c.map((v, k) => x[3 * i + k] - v))).sort((a, b) => a - b),
        ball = far[far.length >> 1];
      if (!this.eye(mesh, skin, lashes, c, ball)) return void (this.eyes = []); // one eye alone is not closed
    }
    const { eyes, first } = this;
    Object.assign(mesh, {
      weights: this.weights,
      bones: this.bones,
      joints: [...mesh.joints, ...eyes.flatMap((_, k) => ['half', 'upper', 'lower'].map((lid) => `lid_${lid}_${k}`))],
      places: Float32Array.from([...mesh.places, ...eyes.flatMap(({ c }) => [...c, ...c, ...c])]),
      up: mesh.up && [...mesh.up, ...eyes.flatMap(() => [this.head, this.head, this.head])],
    });
    this.count = first + 3 * eyes.length;
  }

  get able() {
    return this.eyes.length > 0;
  }

  eye(mesh, skin, lashes, c, ball) {
    const { points: x, faces } = mesh,
      wide = 2 * SIDE + 1,
      tall = 2 * HIGH + 1,
      cover = new Float32Array(wide * tall); // how far the skin is from the middle of the eye in each direction
    const from = (i) => {
      const p = [x[3 * i] - c[0], x[3 * i + 1] - c[1], x[3 * i + 2] - c[2]],
        r = Math.hypot(...p);
      return { i, x: p[0], r, s: Math.asin(Math.max(-1, Math.min(1, p[0] / (r || 1)))), a: Math.atan2(p[1], p[2]), front: p[2] > 0.1 * r };
    };
    const away = (i) => Math.abs(x[3 * i] - c[0]) > FACE || Math.abs(x[3 * i + 1] - c[1]) > FACE || Math.abs(x[3 * i + 2] - c[2]) > FACE;
    const near = new Map(),
      at = (i) => (near.has(i) ? near.get(i) : (near.set(i, from(i)), near.get(i)));
    for (const [, first, last] of skin)
      for (let f = 3 * first; f < 3 * last; f += 3) {
        if (away(faces[f]) || away(faces[f + 1]) || away(faces[f + 2])) continue;
        const t = [at(faces[f]), at(faces[f + 1]), at(faces[f + 2])];
        if (t.some((p) => !p.front || p.r > FACE)) continue;
        // drawn into the map like a triangle of a picture
        const u = t.map((p) => p.s / STEP + SIDE),
          v = t.map((p) => p.a / STEP + HIGH),
          area = (u[1] - u[0]) * (v[2] - v[0]) - (u[2] - u[0]) * (v[1] - v[0]);
        if (Math.abs(area) < 1e-9) continue;
        for (let j = Math.max(0, Math.ceil(Math.min(...v))); j <= Math.min(tall - 1, Math.max(...v)); j++)
          for (let k = Math.max(0, Math.ceil(Math.min(...u))); k <= Math.min(wide - 1, Math.max(...u)); k++) {
            const q = ((k - u[0]) * (v[2] - v[0]) - (u[2] - u[0]) * (j - v[0])) / area,
              w = ((u[1] - u[0]) * (j - v[0]) - (k - u[0]) * (v[1] - v[0])) / area;
            if (q < -1e-6 || w < -1e-6 || q + w > 1 + 1e-6) continue;
            const r = t[0].r + q * (t[1].r - t[0].r) + w * (t[2].r - t[0].r);
            cover[j * wide + k] = Math.max(cover[j * wide + k], r);
          }
      }
    // the opening: in each column the longest piece in which the ball is in front of the skin
    const gaps = Array.from({ length: wide }, (_, k) => {
      let best = null,
        begin = -1;
      for (let j = 0; j <= tall; j++) {
        const open = j < tall && cover[j * wide + k] < ball + BEHIND;
        if (open && begin < 0) begin = j;
        if (open || begin < 0) continue;
        if (begin > 0 && j < tall && (!best || j - begin > best[1] - best[0])) best = [begin, j];
        begin = -1;
      }
      return best && best.map((j) => (j - 0.5 - HIGH) * STEP);
    });
    // only the piece round the middle belongs to the eye
    let [l, r] = [SIDE, SIDE];
    if (!gaps[SIDE]) return false;
    while (l > 0 && gaps[l - 1]) l--;
    while (r < wide - 1 && gaps[r + 1]) r++;
    const raw = (k) => {
        if (k >= l && k <= r) return gaps[k];
        const edge = gaps[k < l ? l : r],
          mid = (edge[0] + edge[1]) / 2;
        return [mid, mid];
      },
      even = Array.from({ length: wide }, (_, k) => [0, 1].map((e) => [-2, -1, 0, 1, 2].reduce((s, d) => s + raw(k + d)[e] / 5, 0))),
      rims = (s) => {
        const k = Math.max(0, Math.min(wide - 1.001, s / STEP + SIDE)),
          i = Math.floor(k);
        return [0, 1].map((e) => even[i][e] + (even[i + 1][e] - even[i][e]) * (k - i));
      };
    if (even[SIDE][1] - even[SIDE][0] < LEAST) return false;

    // how far each point turns: above 0 downwards with the upper lid, below 0 upwards with the lower one
    const turn = (p) => {
      const [low, up] = rims(p.s),
        gap = up - low,
        meet = low + MEET * gap;
      if (gap < 0.02 || !p.front || p.r > FACE) return 0;
      const upper = p.a >= (low + up) / 2,
        // brow and nose stay where they are
        much = smooth(1 - (upper ? (p.a - up) / ABOVE : (low - p.a) / BELOW)) * smooth(1 - (p.r - ball - LID) / LID);
      return (upper ? up - meet + OVER : low - meet) * much;
    };
    const turned = [];
    for (const p of near.values()) if (p.r > ball + BEHIND) turned.push([[p], turn(p)]); // the socket stays where it is, under the lids
    for (const piece of lashes) {
      if (away(piece[0])) continue;
      const all = piece.map(from),
        root = all.reduce((a, b) => (b.r < a.r ? b : a));
      turned.push([all, turn(root)]);
    }
    const most = Math.max(...turned.map(([, a]) => a)),
      least = Math.min(...turned.map(([, a]) => a)),
      bone = this.first + 3 * this.eyes.length,
      close = Math.min(...turned.filter(([, a]) => a > 0.2 * most).map(([[p]]) => p.r));
    for (const [points, a] of turned) {
      const t = a > 0 ? a / most : a / least;
      for (const { i } of points) {
        if (a > 0)
          this.hang(
            i,
            t < 0.5
              ? [[bone, 2 * t]]
              : [
                  [bone, 2 - 2 * t],
                  [bone + 1, 2 * t - 1],
                ],
          );
        else if (a < 0) this.hang(i, [[bone + 2, t]]);
      }
    }
    // a point between two bones comes a little closer to the ball than on either of them
    this.eyes.push({ c, up: most, low: -least, grow: Math.max(1, (ball + FREE) / (close * Math.cos(most / 4))) });
    return true;
  }

  // a point follows these bones, and with what is left of it the ones it had
  hang(i, more) {
    const { bones, weights } = this,
      had = [0, 1, 2, 3].map((k) => [bones[4 * i + k], weights[4 * i + k]]).sort((a, b) => b[1] - a[1]),
      kept = had.slice(0, 4 - more.length),
      left = 1 - more.reduce((s, [, w]) => s + w, 0),
      sum = kept.reduce((s, [, w]) => s + w, 0) || 1;
    this.head ??= had[0][0];
    [...more, ...kept.map(([b, w]) => [b, (w / sum) * left])].forEach(([b, w], k) => ((bones[4 * i + k] = b), (weights[4 * i + k] = w)));
  }

  // matrices: 12 numbers for each bone, with room for the lids behind those of the file. closed: 0 open to 1
  turn(matrices, closed) {
    const h = 12 * this.head;
    this.eyes.forEach(({ c, up, low, grow }, k) =>
      [up / 2, up, -low].forEach((angle, lid) => {
        const g = 1 + (grow - 1) * closed,
          cos = g * Math.cos(angle * closed),
          sin = g * Math.sin(angle * closed),
          o = 12 * (this.first + 3 * k + lid);
        for (let q = 0; q < 12; q += 4) {
          const [x, y, z, w] = matrices.subarray(h + q, h + q + 4),
            ny = y * cos + z * sin, // first round the middle of the eye, from side to side, and then like the head
            nz = z * cos - y * sin;
          matrices.set([x, ny, nz, w + y * c[1] + z * c[2] - ny * c[1] - nz * c[2]], o + q);
        }
      }),
    );
  }
}

// When somebody blinks, and how far their eyes are closed now
export class Blink {
  constructor(dice = Math.random) {
    Object.assign(this, { dice, closed: 0, wait: 2, since: 9 });
  }

  // -> 0 open to 1 closed
  step(dt, asleep) {
    if (asleep) {
      this.closed = Math.min(1, this.closed + dt / DROP);
      this.since = 9;
      this.wait = BETWEEN[0];
      return smooth(this.closed);
    }
    if (this.closed > 0 && this.since > SHUT + STAY + OPEN) {
      this.closed = Math.max(0, this.closed - dt / WAKE); // awake again
      return smooth(this.closed);
    }
    this.closed = 0;
    this.wait -= dt;
    this.since += dt;
    if (this.wait < 0) {
      this.wait = BETWEEN[0] + (BETWEEN[1] - BETWEEN[0]) * this.dice() ** 2;
      this.since = 0;
    }
    const t = this.since;
    return t < SHUT ? smooth(t / SHUT) : t < SHUT + STAY ? 1 : smooth(1 - (t - SHUT - STAY) / OPEN);
  }
}
