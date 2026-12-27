// A blanket: cloth of its own, moved on this device. It lies on the mattress and on whoever is in the bed, and follows a hand or a finger.
import { dot } from './math.js';

const NX = 25,
  NZ = 25, // points that move
  FINE_X = 49,
  FINE_Z = 49, // points that are drawn
  THICK = 0.02;

export class Blanket {
  // t: the bed as the plan knows it; t.cover: colour of the blanket and height of the mattress
  constructor(t) {
    const [w, , d] = t.size,
      n = NX * NZ;
    Object.assign(this, {
      id: t.id,
      room: t.room,
      tint: t.cover.tint,
      at: t.at,
      c: Math.cos(t.turn),
      s: Math.sin(t.turn),
      w,
      d,
      top: t.cover.top,
      wide: w + 0.3,
      long: d - 0.52,
      mode: 'made',
      go: 1,
      held: null,
      awake: 90,
      dirty: true,
    });
    this.head = -d / 2 + 0.72; // its upper edge when the bed is made
    this.p = new Float32Array(n * 3);
    this.q = new Float32Array(n * 3);
    this.dx = this.wide / (NX - 1);
    this.dz = this.long / (NZ - 1);
    this.layer = new Uint8Array(n); // 1: it lies folded on itself
    for (let j = 0; j < NZ; j++) {
      for (let i = 0; i < NX; i++) this.p.set([(i / (NX - 1) - 0.5) * this.wide, this.top + 0.04, this.head + j * this.dz], (j * NX + i) * 3);
    }
    this.q.set(this.p);
    this.before = this.p.slice();
    this.still = 0;
    this.links = [];
    const link = (a, b, l, k) => this.links.push([a, b, l, k]);
    for (let j = 0; j < NZ; j++) {
      for (let i = 0; i < NX; i++) {
        const k = j * NX + i,
          { dx, dz } = this,
          e = Math.hypot(dx, dz);
        if (i + 1 < NX) link(k, k + 1, dx, 1);
        if (j + 1 < NZ) link(k, k + NX, dz, 1);
        if (i + 1 < NX && j + 1 < NZ) (link(k, k + NX + 1, e, 0.35), link(k + 1, k + NX, e, 0.35));
        if (i + 2 < NX) link(k, k + 2, dx * 2, 0.1);
        if (j + 2 < NZ) link(k, k + NX * 2, dz * 2, 0.1);
      }
    }
    this.la = Uint16Array.from(this.links, (l) => l[0] * 3);
    this.lb = Uint16Array.from(this.links, (l) => l[1] * 3);
    this.ll = Float32Array.from(this.links, (l) => l[2]);
    this.ls = Float32Array.from(this.links, (l) => l[3]);
    this.rods = [];
    this.index = Blanket.triangles();
    this.points = new Float32Array(FINE_X * FINE_Z * 2 * 8);
    this.fine = new Float32Array(FINE_X * FINE_Z * 3);
    for (let k = 0; k < 70; k++) this.step(1 / 60, null);
  }

  static triangles() {
    const n = FINE_X * FINE_Z,
      f = [],
      quad = (a, b, c, d) => f.push(a, b, c, c, b, d);
    for (let j = 0; j + 1 < FINE_Z; j++) {
      for (let i = 0; i + 1 < FINE_X; i++) {
        const k = j * FINE_X + i;
        quad(k, k + FINE_X, k + 1, k + FINE_X + 1);
        quad(n + k, n + k + 1, n + k + FINE_X, n + k + FINE_X + 1);
      }
    }
    const rim = [];
    for (let i = 0; i < FINE_X; i++) rim.push(i);
    for (let j = 1; j < FINE_Z; j++) rim.push(j * FINE_X + FINE_X - 1);
    for (let i = FINE_X - 2; i >= 0; i--) rim.push((FINE_Z - 1) * FINE_X + i);
    for (let j = FINE_Z - 2; j > 0; j--) rim.push(j * FINE_X);
    rim.forEach((a, k) => quad(a, rim[(k + 1) % rim.length], n + a, n + rim[(k + 1) % rim.length]));
    return new Uint16Array(f);
  }

  own(p) {
    const x = p[0] - this.at[0],
      z = p[2] - this.at[2];
    return [this.c * x - this.s * z, p[1], this.s * x + this.c * z];
  }

  world(p) {
    return [this.at[0] + this.c * p[0] + this.s * p[2], p[1], this.at[2] - this.s * p[0] + this.c * p[2]];
  }

  // made: as in the morning; open: folded back over its lower half; over: up to the chest of whoever lies there
  want(mode, seconds = 1.3) {
    if (mode === this.mode) return;
    Object.assign(this, { mode, go: 0, takes: seconds, awake: 240, still: 0, from: this.p.slice() });
  }

  // where every point of it should come to lie; `fold`: these lie on top of others
  goal(i, j) {
    const x = (i / (NX - 1) - 0.5) * this.wide,
      down = j * this.dz,
      side = Math.max(0, Math.abs(x) - this.w / 2 + 0.02),
      hang = side ? Math.min(side, 0.3) : 0,
      y = this.top + 0.025 - hang * 0.9,
      flat = side ? Math.sign(x) * (this.w / 2 - 0.02 + side * 0.25) : x;
    if (this.mode === 'made') return [flat, y, this.head + down, 0];
    if (this.mode === 'over') return [flat, y, Math.max(this.head - 0.1, Math.min(this.head + 0.16, this.chest ?? this.head)) + down, 0];
    const line = this.long * 0.46,
      z = down < line ? this.head + line + (line - down) * 0.96 : this.head + down;
    return [flat, y + (down < line ? 0.055 : 0), z, down < line ? 1 : 0];
  }

  // body: rods of whoever is near, or null (see person.js)
  step(dt, body) {
    this.touched(body);
    if (this.awake <= 0 && !this.held) return;
    this.awake--;
    this.still += dt;
    if (this.still > 5 && this.go >= 1 && !this.held) return void (this.awake = 0); // it lies: no need to work it out again and again
    const { p, q } = this,
      n = NX * NZ,
      h = dt / 2;
    if (this.go < 1) this.go = Math.min(1, this.go + dt / this.takes);
    let most = 0;
    for (let round = 0; round < 2; round++) {
      for (let k = 0; k < n * 3; k++) {
        const v = (p[k] - q[k]) * 0.95,
          x = p[k];
        p[k] += Math.max(-0.03, Math.min(0.03, v)) - (k % 3 === 1 ? 9.81 * h * h * 0.55 : 0);
        q[k] = x;
      }
      this.lead();
      for (let it = 0; it < 5; it++) {
        this.tie();
        this.meet();
      }
    }
    if (this.go < 1) this.awake = Math.max(this.awake, 60);
    if (this.awake % 30 === 0) {
      // still on its way?
      for (let k = 0; k < n * 3; k++) most = Math.max(most, Math.abs(p[k] - this.before[k]));
      if (most > 0.004) this.awake = Math.max(this.awake, 60);
      this.before.set(p);
    }
    this.dirty = true;
  }

  // when it is pulled somewhere its upper edge goes ahead, the rest comes after; a finger holds one point of it
  lead() {
    const { p, q } = this;
    if (this.go < 1) {
      for (let j = 0; j < NZ; j++) {
        const late = (0.35 * j) / (NZ - 1),
          u = Math.max(0, Math.min(1, (this.go - late) / 0.65)),
          t = u * u * (3 - 2 * u),
          firm = 0.3 - (0.18 * j) / (NZ - 1);
        for (let i = 0; i < NX; i++) {
          const o = (j * NX + i) * 3,
            g = this.goal(i, j),
            up = Math.sin(Math.PI * t) * 0.32 * (1 - j / NZ);
          this.layer[j * NX + i] = t > 0.5 ? g[3] : this.layer[j * NX + i];
          for (let k = 0; k < 3; k++) {
            const to = this.from[o + k] + (g[k] - this.from[o + k]) * t + (k === 1 ? up : 0),
              d = (to - p[o + k]) * firm;
            p[o + k] += d;
            q[o + k] += d * 0.9;
          }
        }
      }
    }
    if (this.held) {
      const { k, to } = this.held;
      for (let a = 0; a < 3; a++) p[k * 3 + a] += (to[a] - p[k * 3 + a]) * 0.5;
    }
  }

  // every thread back to its length
  tie() {
    const { p, la, lb, ll, ls } = this;
    for (let n = 0; n < la.length; n++) {
      const a = la[n],
        b = lb[n],
        l = ll[n],
        stiff = ls[n],
        x = p[b] - p[a],
        y = p[b + 1] - p[a + 1],
        z = p[b + 2] - p[a + 2],
        d = Math.sqrt(x * x + y * y + z * z) || 1e-6;
      if (stiff < 0.2 && d > l) continue; // it may fold, but not lie flat against itself
      const k = ((d - l) / d) * 0.5 * stiff;
      p[a] += x * k;
      p[a + 1] += y * k;
      p[a + 2] += z * k;
      p[b] -= x * k;
      p[b + 1] -= y * k;
      p[b + 2] -= z * k;
    }
  }

  touched(body) {
    let near = false;
    const rods = (body?.rods || []).map((l) => {
      const u = this.own(l),
        v = this.own(l.slice(3));
      if (Math.abs(u[0]) < this.w / 2 + 0.5 && Math.abs(u[2]) < this.d / 2 + 0.5) near = true;
      return [...u, ...v, l[6] + 0.022];
    });
    this.near = near;
    if (!near) return void ((this.rods = []), (this.chest = null));
    const chest = this.own(body.chest),
      moved = this.last ? Math.hypot(...chest.map((v, i) => v - this.last[i])) : 1;
    if (moved > 0.0015) Object.assign(this, { awake: Math.max(this.awake, 60), still: 0, last: chest });
    this.chest = chest[2] + 0.02;
    // every rod with the box round it, seen from above
    this.rods = Float64Array.from(
      rods.flatMap((l) => [...l, Math.min(l[0], l[3]) - l[6], Math.max(l[0], l[3]) + l[6], Math.min(l[2], l[5]) - l[6], Math.max(l[2], l[5]) + l[6]]),
    );
  }

  // nothing goes into the mattress, the floor or somebody
  meet() {
    const { p, q, top, rods } = this,
      a = this.w / 2 - 0.02,
      z0 = -this.d / 2 + 0.1,
      z1 = this.d / 2 - 0.02,
      n = NX * NZ;
    for (let k = 0; k < n; k++) {
      const o = k * 3;
      let x = p[o],
        y = p[o + 1],
        z = p[o + 2],
        touch = false,
        deep = 0;
      for (let m = 0; m < rods.length; m += 11) {
        if (x < rods[m + 7] || x > rods[m + 8] || z < rods[m + 9] || z > rods[m + 10]) continue;
        const ax = rods[m],
          ay = rods[m + 1],
          az = rods[m + 2],
          bx = rods[m + 3],
          by = rods[m + 4],
          bz = rods[m + 5],
          r = rods[m + 6];
        const ux = bx - ax,
          uy = by - ay,
          uz = bz - az,
          t = Math.max(0, Math.min(1, ((x - ax) * ux + (y - ay) * uy + (z - az) * uz) / (ux * ux + uy * uy + uz * uz + 1e-9)));
        const cx = ax + ux * t,
          cy = ay + uy * t,
          cz = az + uz * t,
          dx = x - cx,
          dy = y - cy,
          dz = z - cz,
          flat = dx * dx + dz * dz;
        if (cy > top - 0.06 && Math.abs(uy) < 0.32) {
          // what lies on the bed is under the blanket
          if (flat < r * r) {
            const high = cy + Math.sqrt(r * r - flat) + (this.layer[k] ? THICK * 1.6 : 0);
            if (y < high) ((y = high), (touch = true));
          }
        } else {
          const d2 = flat + dy * dy;
          if (d2 < r * r) {
            const d = Math.sqrt(d2) || 1e-6,
              s = r / d;
            x = cx + dx * s;
            y = cy + dy * s;
            z = cz + dz * s;
            touch = true;
          }
          if (flat < r * r * 1.5) deep = Math.max(deep, top - (cy - r));
        }
      }
      const inside = Math.min(a - Math.abs(x), z - z0, z1 - z),
        low = top + THICK * 0.5 + (this.layer[k] ? THICK * 1.7 : 0) - Math.min(0.16, Math.max(0, deep)) - Math.max(0, 0.05 - inside) ** 2 * 6;
      if (inside > 0 && y < low) {
        if (y > low - 0.14 || inside > 0.1) y = low;
        else if (inside === a - Math.abs(x)) x = Math.sign(x) * a;
        else z = inside === z1 - z ? z1 : z0;
        touch = true;
      }
      if (y < 0.02) ((y = 0.02), (touch = true));
      p[o] = x;
      p[o + 1] = y;
      p[o + 2] = z;
      if (touch) {
        // linen on linen does not slide far
        q[o] += (x - q[o]) * 0.35;
        q[o + 2] += (z - q[o + 2]) * 0.35;
        q[o + 1] += (y - q[o + 1]) * 0.5;
      }
    }
  }

  // twice as many points, on smooth curves through those that move
  smooth() {
    const { p, fine } = this,
      W = FINE_X * 3,
      curve = (a, b, c, d) => (9 * (b + c) - a - d) / 16;
    for (let j = 0; j < NZ; j++) {
      const from = j * NX * 3,
        to = 2 * j * W,
        at = (i, a) => p[from + Math.max(0, Math.min(NX - 1, i)) * 3 + a];
      for (let i = 0; i < NX; i++) {
        for (let a = 0; a < 3; a++) {
          fine[to + 6 * i + a] = at(i, a);
          if (i + 1 < NX) fine[to + 6 * i + 3 + a] = curve(at(i - 1, a), at(i, a), at(i + 1, a), at(i + 2, a));
        }
      }
    }
    for (let j = 0; j + 1 < NZ; j++) {
      const row = (k) => 2 * Math.max(0, Math.min(NZ - 1, k)) * W,
        [a, b, c, d] = [row(j - 1), row(j), row(j + 1), row(j + 2)],
        to = (2 * j + 1) * W;
      for (let k = 0; k < W; k++) fine[to + k] = curve(fine[a + k], fine[b + k], fine[c + k], fine[d + k]);
    }
    return fine;
  }

  // for the graphics card: both sides of it, with normals, in the coordinates of the home
  mesh() {
    const p = this.smooth(),
      { points: P, c, s } = this,
      n = FINE_X * FINE_Z,
      half = FINE_X - 1,
      tall = FINE_Z - 1;
    for (let j = 0; j < FINE_Z; j++) {
      for (let i = 0; i < FINE_X; i++) {
        const k = j * FINE_X + i,
          o = k * 3,
          l = i ? o - 3 : o,
          r = i < half ? o + 3 : o,
          u = j ? o - FINE_X * 3 : o,
          d = j < tall ? o + FINE_X * 3 : o;
        const ax = p[r] - p[l],
          ay = p[r + 1] - p[l + 1],
          az = p[r + 2] - p[l + 2],
          bx = p[d] - p[u],
          by = p[d + 1] - p[u + 1],
          bz = p[d + 2] - p[u + 2];
        let x = by * az - bz * ay,
          y = bz * ax - bx * az,
          z = bx * ay - by * ax;
        const len = Math.hypot(x, y, z) || 1;
        x /= len;
        y /= len;
        z /= len;
        // filled with down: thick in the middle of every square, thin along the seams and at the rim
        const U = (i * this.dx) / 2,
          V = (j * this.dz) / 2,
          e = Math.min(Math.abs(((U / 0.3 + 0.5) % 1) - 0.5), Math.abs(((V / 0.3 + 0.5) % 1) - 0.5)) * 2,
          puff = Math.sqrt(Math.min(1, e * 1.6)),
          rim = !i || !j || i === half || j === tall;
        const up = rim ? 0.003 : THICK * (0.45 + 0.85 * puff),
          down = rim ? 0.003 : THICK * 0.3,
          nx = c * x + s * z,
          nz = c * z - s * x,
          wx = this.at[0] + c * p[o] + s * p[o + 2],
          wz = this.at[2] - s * p[o] + c * p[o + 2];
        P.set([wx + nx * up, p[o + 1] + y * up, wz + nz * up, nx, y, nz, U, V], k * 8);
        P.set([wx - nx * down, p[o + 1] - y * down, wz - nz * down, -nx, -y, -nz, U, V], (n + k) * 8);
      }
    }
    this.dirty = false;
    return P;
  }

  // the place of it under a finger: the nearest point of the net, and how far it is
  hit(o, d) {
    const a = this.own(o),
      e = [this.c * d[0] - this.s * d[2], d[1], this.s * d[0] + this.c * d[2]],
      { p } = this;
    const long = dot(e, e);
    let best = null;
    for (let k = 0; k < NX * NZ; k++) {
      const v = [p[k * 3] - a[0], p[k * 3 + 1] - a[1], p[k * 3 + 2] - a[2]],
        t = dot(v, e) / long,
        off = Math.hypot(...v.map((x, i) => x - e[i] * t));
      if (t > 0 && off < Math.max(this.dx, this.dz) * 0.75 && (!best || t < best.far)) best = { k, far: t };
    }
    return best;
  }

  take(k) {
    this.held = { k, to: [...this.p.subarray(k * 3, k * 3 + 3)] };
    this.awake = 240;
    this.still = 0;
  }

  move(p) {
    if (this.held) ((this.held.to = this.own(p)), (this.held.to[1] = Math.max(0.03, this.held.to[1])));
  }

  drop() {
    this.held = null;
    this.awake = 240;
    this.still = 0;
  }
}
