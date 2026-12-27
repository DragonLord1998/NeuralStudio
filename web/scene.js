// One picture after the other: the home, whoever is in it, and the size of the picture that this device can keep up with.
import { dress } from './bed.js';
import { Cushions, surfaces } from './cushion.js';
import { Camera } from './camera.js';
import { at, load } from './parts.js';

const { createHome } = await load('NeuralHome', 'home');

const SAMPLES = 4,
  DEPTH = 'depth24plus',
  MOST = { moving: 2.6e6, still: 6e6 }, // points of the picture, at most
  // The size of the picture for this device. Slow and quick: milliseconds of the graphics card for one picture. A still picture may take
  // longer, because edges are looked at then and nothing can jerk.
  PACE = { moving: { slow: 30, quick: 22, least: 0.5 }, still: { slow: 60, quick: 40, least: 0.6 } },
  STILL = 0.12, // metres a second: slower than this counts as standing still
  CALM = 0.35; // seconds of it until the picture is drawn in full

export class Scene {
  static async create(canvas) {
    if (!navigator.gpu) throw Error('no webgpu');
    const card = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!card) throw Error('no webgpu');
    const it = new Scene(),
      format = navigator.gpu.getPreferredCanvasFormat(),
      device = await card.requestDevice(),
      context = canvas.getContext('webgpu');
    device.addEventListener('uncapturederror', (e) => console.error(e.error.message));
    context.configure({ device, format, alphaMode: 'opaque' });
    return Object.assign(it, {
      canvas,
      device,
      context,
      format,
      camera: new Camera(),
      stays: null,
      spot: null,
      lies: null, // the use for which somebody lies down
      home: null,
      person: null,
      fit: new Fit(),
    });
  }

  get options() {
    return { format: this.format, depth: DEPTH, samples: SAMPLES };
  }

  async enter(name, progress) {
    const home = await createHome(this.device, { ...this.options, plan: name, base: at('NeuralHome', 'home/'), progress });
    this.home?.destroy();
    this.home = home;
    for (const b of home.blankets) dress(b);
    this.cushions = new Cushions(home);
    this.lies = null;
    this.furnish();
    this.light = null;
    this.camera.enter(home.plan, this.aspect);
    this.camera.leave(false);
    return home;
  }

  // What hair can lie on. Only when something has changed: each new list wakes the hair
  furnish() {
    const { home, person, cushions } = this;
    if (home && person) person.drawing.values({ boxes: [...surfaces(home.plan.things), ...cushions.boxes], floor: 0 });
  }

  // doors that stand open, as boxes: one cannot look through them
  leaves() {
    const { home } = this;
    return home.plan.things.flatMap((t) => {
      const leaf = t.kind === 'door' && t.parts.find((p) => p.id === 'leaf' && p.kind === 'hinge'),
        open = leaf && home.at(t.id, 'leaf');
      if (!leaf || open < 0.05) return [];
      const [px, , pz] = leaf.pivot,
        along = Math.abs(t.at[0] - px) > Math.abs(t.at[2] - pz) ? [Math.sign(t.at[0] - px), 0] : [0, Math.sign(t.at[2] - pz)],
        a = leaf.from + (leaf.to - leaf.from) * open,
        x = along[0] * Math.cos(a) + along[1] * Math.sin(a),
        z = along[1] * Math.cos(a) - along[0] * Math.sin(a),
        w = t.size[0] / 2;
      return [{ x: px + x * w, y: t.size[1] / 2, z: pz + z * w, w, h: t.size[1] / 2, d: 0.03, s: -z, c: x }];
    });
  }

  size() {
    const { canvas, device } = this,
      k = Math.min(devicePixelRatio || 1, 2),
      wide = canvas.clientWidth * k,
      high = canvas.clientHeight * k,
      less = Math.min(1, Math.sqrt(MOST[this.fit.mode] / Math.max(1, wide * high))) * this.fit.scale,
      w = Math.max(1, Math.round(wide * less)),
      h = Math.max(1, Math.round(high * less));
    if (this.colour && canvas.width === w && canvas.height === h) return;
    canvas.width = w;
    canvas.height = h;
    this.colour?.destroy();
    this.depth?.destroy();
    const make = (format) => device.createTexture({ size: [w, h], format, sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    this.colour = make(this.format);
    this.depth = make(DEPTH);
  }

  get aspect() {
    return this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
  }

  // light at the place of the figure; it changes softly when a lamp goes on or somebody walks away from it
  lightAt(p, dt) {
    const now = this.home.lightAt(p),
      k = this.light ? 1 - Math.exp(-dt * 6) : 1,
      old = this.light || now,
      mix = (a, b) => a.map((v, i) => v + (b[i] - v) * k),
      to = mix(old.to, now.to),
      l = Math.hypot(...to) || 1;
    return (this.light = { to: to.map((v) => v / l), colour: mix(old.colour, now.colour), around: mix(old.around, now.around) });
  }

  // does anything move that one would see: the eye, or somebody?
  moves(dt, view) {
    const { person } = this,
      now = [...view.eye, ...view.ahead.map((v) => v * 2)];
    if (person?.numbers) for (const role of ['head', 'hand_l', 'hand_r', 'foot_l', 'foot_r']) now.push(...(person.joint(role) || []));
    const was = this.was;
    this.was = now;
    if (!was || was.length !== now.length || dt <= 0) return true;
    let most = 0;
    for (let i = 0; i < now.length; i += 3) most = Math.max(most, Math.hypot(now[i] - was[i], now[i + 1] - was[i + 1], now[i + 2] - was[i + 2]));
    this.calm = most / dt > STILL ? 0 : (this.calm || 0) + dt;
    return this.calm < CALM;
  }

  draw(dt) {
    const { home, person, camera, device } = this;
    const there = person?.numbers && person.middle;
    camera.doors = this.leaves();
    const middle = there && (this.low ? person.trunk : there),
      points = () => (!this.low && this.spot) || person.sights();
    camera.step(dt, middle || null, there ? { stays: this.stays, front: person.front, low: this.low, points } : null);
    const v = (this.seen = camera.view(this.aspect));
    this.fit.mode = this.moves(dt, v) ? 'moving' : 'still';
    this.size();
    const encoder = device.createCommandEncoder(),
      time = performance.now() / 1000,
      cast = there && ((pass, { matrix }) => person.drawing.cast(pass, Float32Array.from(matrix)));
    home.outside = camera.outside ? camera.middle : null;
    const places = there ? person.places() : null;
    home.person(places);
    for (const b of home.blankets) b.look(places);
    const laid = places && this.cushions.step(dt, this.lies, Math.hypot(...places.head.map((v, i) => v - places.hips[i])), places.head, this.held);
    if (laid) this.furnish();
    const light = there && this.lightAt([there[0], Math.max(0.5, there[1] + 0.2), there[2]], dt);
    home.prepare(encoder, { dt, view: v.matrix, casters: cast ? [cast] : [], light });
    if (there)
      person.drawing.prepare(encoder, {
        time,
        dt,
        view: Float32Array.from(v.matrix),
        eye: v.eye,
        width: this.canvas.width,
        height: this.canvas.height,
        light,
      });
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.colour.createView(),
          resolveTarget: this.context.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'discard',
          clearValue: [0, 0, 0, 1],
        },
      ],
      depthStencilAttachment: { view: this.depth.createView(), depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1 },
    });
    home.drawSolid(pass);
    if (there) person.drawing.draw(pass);
    home.drawClear(pass);
    pass.end();
    device.queue.submit([encoder.finish()]);
    this.fit.measure(device, dt);
  }
}

// Fewer points when the graphics card cannot keep up, more again when it can; learned apart for moving and for still pictures. It waits longer
// each time a larger picture turned out too slow.
class Fit {
  constructor() {
    const fresh = () => ({ scale: 1, busy: 8, late: [], pictures: 0, wait: 0, rest: 6000 });
    Object.assign(this, { mode: 'moving', moving: fresh(), still: fresh(), pictures: 0, timing: false });
  }

  get scale() {
    return this[this.mode].scale;
  }

  measure(device, dt) {
    const m = this[this.mode],
      { slow, quick, least } = PACE[this.mode];
    if (!this.timing && this.pictures++ % 3 === 0) {
      this.timing = true;
      const t = performance.now();
      device.queue.onSubmittedWorkDone().then(
        () => {
          this.timing = false;
          const d = performance.now() - t;
          if (d < 250) m.busy += 0.3 * (d - m.busy);
        },
        () => (this.timing = false),
      );
    }
    m.late.push(dt > 0.024 && dt < 0.25 ? 1 : 0);
    if (m.late.length > 30) m.late.shift();
    if (++m.pictures < 18) return; // since the last change
    const now = performance.now(),
      missed = m.late.reduce((a, v) => a + v, 0),
      jerks = this.mode === 'moving' && missed > 5 && m.busy > 13,
      smooth = this.mode === 'still' || (m.late.length > 29 && missed < 2);
    let to = m.scale;
    if (jerks || m.busy > slow) {
      to = Math.max(least, m.scale * Math.max(0.7, Math.min(0.9, Math.sqrt((slow * 0.4) / m.busy))));
      m.wait = now + m.rest;
      m.rest = Math.min(40000, m.rest * 2);
    } else if (m.scale < 1 && smooth && m.busy < quick && now > m.wait) to = Math.min(1, m.scale * 1.1);
    if (to === m.scale) return;
    m.scale = to;
    m.pictures = 0;
    m.late = [];
  }
}
