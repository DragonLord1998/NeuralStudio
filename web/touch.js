// Fingers, mouse and keys on the picture. One finger on the figure: a tap touches, a drag pulls it or leads it by the hand, a flick pushes.
// One finger anywhere else turns the view, a tap there uses a thing or sends the figure to a place. Two fingers or the wheel come closer.
import { Camera } from './camera.js';
import { dot } from './house/math.js';

const STILL = 8, // pixels: less is a tap
  QUICK = 170, // milliseconds: a move that ends earlier is a push
  STRONG = 260, // newtons for a flick of one metre a second
  HARDEST = 750,
  BESIDE = { touch: 22, pen: 14, mouse: 10 }, // pixels: so far beside the figure still counts as on it, for a finger more than for a mouse
  ROUND = 12; // places round the finger that are tried

export class Touch {
  // on: { say(message), thing(hit, x, y), floor(place), away(), walks() }
  constructor(scene, on) {
    Object.assign(this, { scene, on, down: new Map(), grip: null, apart: 0 });
    const c = scene.canvas;
    c.addEventListener('pointerdown', (e) => this.begin(e));
    c.addEventListener('pointermove', (e) => this.move(e));
    c.addEventListener('pointerup', (e) => this.end(e));
    c.addEventListener('pointercancel', (e) => this.end(e));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => (e.preventDefault(), scene.camera.closer(Math.exp(-e.deltaY * (e.deltaMode ? 0.03 : 0.0012)))), {
      passive: false,
    });
    c.addEventListener('keydown', (e) => this.key(e));
  }

  where(e) {
    const b = this.scene.canvas.getBoundingClientRect();
    return [((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2];
  }

  // the place under a finger, as far into the picture as the grip was
  under(e) {
    const v = this.scene.seen,
      way = Camera.ray(v, ...this.where(e)),
      far = this.grip.deep / Math.max(0.2, dot(way, v.ahead));
    return v.eye.map((p, i) => p + way[i] * far);
  }

  begin(e) {
    const { scene, down } = this,
      v = scene.seen;
    if (!v || (e.button && e.pointerType === 'mouse')) return;
    scene.canvas.focus({ preventScroll: true });
    scene.canvas.setPointerCapture(e.pointerId);
    down.set(e.pointerId, { x: e.clientX, y: e.clientY, far: 0, time: performance.now() });
    this.on.away();
    if (down.size === 2) {
      this.let();
      const [a, b] = down.values();
      a.far = b.far = 99; // two fingers never tap
      this.apart = Math.hypot(a.x - b.x, a.y - b.y);
      return;
    }
    if (down.size > 1) return;
    this.thing = scene.home.pick(v.eye, Camera.ray(v, ...this.where(e)));
    const skin = scene.camera.outside || !scene.person ? null : this.meets(e);
    this.grip = skin && { ...skin, from: skin.at, taken: false };
    if (this.grip) this.timer = setTimeout(() => this.take(), QUICK);
  }

  // Where a finger meets the figure: under it, or else close beside it. If there is a thing under the finger that one can use, that is what is
  // meant, unless the figure walks: then it is hard to hit.
  meets(e) {
    const { scene } = this,
      { eye, ahead } = scene.seen,
      at = (dx, dy) => {
        const way = Camera.ray(scene.seen, ...this.where({ clientX: e.clientX + dx, clientY: e.clientY + dy })),
          skin = scene.person.pick(eye, way),
          thing = skin && scene.home.pick(eye, way);
        return skin && (!thing || skin.far < thing.far + 0.03) ? { ...skin, deep: skin.far * dot(way, ahead) } : null;
      },
      hit = at(0, 0),
      far = BESIDE[e.pointerType] || BESIDE.mouse,
      meant = this.thing && this.thing.thing !== 'room' && this.thing.kind !== 'rug';
    if (hit || (meant && !this.on.walks())) return hit;
    for (const part of [0.5, 1])
      for (let k = 0; k < ROUND; k++) {
        const a = (2 * Math.PI * k) / ROUND,
          near = at(Math.cos(a) * far * part, Math.sin(a) * far * part);
        if (near) return near;
      }
    return null;
  }

  take() {
    const g = this.grip;
    if (!g || g.taken || !g.moved) return;
    g.taken = true;
    this.on.say({ do: 'take', bone: g.bone, at: g.from });
    this.on.say({ do: 'to', at: g.now });
  }

  move(e) {
    const p = this.down.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x,
      dy = e.clientY - p.y;
    Object.assign(p, { x: e.clientX, y: e.clientY, far: p.far + Math.hypot(dx, dy) });
    if (this.down.size === 2) {
      const [a, b] = this.down.values(),
        now = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.apart > 0 && now > 0) this.scene.camera.closer(now / this.apart);
      this.apart = now;
      this.turn(dx / 2, dy / 2);
    } else if (this.grip) {
      const g = this.grip;
      g.now = this.under(e);
      if (p.far > STILL) g.moved = true;
      if (g.taken) this.on.say({ do: 'to', at: g.now });
      else if (g.moved && performance.now() - p.time > QUICK) this.take();
    } else if (p.far > STILL / 2) this.turn(dx, dy);
  }

  turn(dx, dy) {
    const k = 3.4 / Math.max(500, Math.min(this.scene.canvas.clientWidth, this.scene.canvas.clientHeight));
    this.scene.camera.turn(dx * k, dy * k);
  }

  let() {
    clearTimeout(this.timer);
    if (this.grip?.taken) this.on.say({ do: 'free' });
    this.grip = null;
  }

  end(e) {
    const p = this.down.get(e.pointerId);
    if (!p) return;
    this.down.delete(e.pointerId);
    const g = this.grip,
      long = (performance.now() - p.time) / 1000;
    if (e.type === 'pointerup' && g && !g.taken) {
      if (g.moved) {
        const by = g.now.map((v, i) => v - g.from[i]),
          pace = Math.hypot(...by) / Math.max(0.03, long);
        // towards the picture as well: who flicks sideways also pushes a little
        const way = by.map((v, i) => v + this.scene.seen.ahead[i] * 0.35 * Math.hypot(...by));
        this.on.say({ do: 'push', bone: g.bone, at: g.from, way, force: Math.min(HARDEST, STRONG * pace) });
      } else this.on.say({ do: 'touch', bone: g.bone, at: g.from });
    }
    const tapped = e.type === 'pointerup' && !g && p.far < STILL;
    this.let();
    if (!tapped || !this.thing) return;
    const { thing: hit } = this,
      floor = hit.at[1] < 0.05 && (hit.kind === 'room' || hit.kind === 'rug');
    if (floor) this.on.floor([hit.at[0], hit.at[2]]);
    else if (hit.thing !== 'room') this.on.thing(hit, e.clientX, e.clientY);
  }

  key(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const { camera } = this.scene,
      does = {
        ArrowLeft: () => camera.turn(0.12, 0),
        ArrowRight: () => camera.turn(-0.12, 0),
        ArrowUp: () => camera.turn(0, 0.08),
        ArrowDown: () => camera.turn(0, -0.08),
        '+': () => camera.closer(1.15),
        '=': () => camera.closer(1.15),
        '-': () => camera.closer(1 / 1.15),
      }[e.key];
    if (!does) return;
    does();
    e.preventDefault();
  }
}
