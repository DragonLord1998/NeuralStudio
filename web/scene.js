// One picture after the other: the home, whoever is in it, and the size of the picture that this device can keep up with.
import { createHome } from './house/home.js';
import { Camera } from './camera.js';

const SAMPLES = 4,
  DEPTH = 'depth24plus',
  MOST = 2.6e6, // points of the picture, at most
  LEAST = 0.5; // of the size it could have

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
    return Object.assign(it, { canvas, device, context, format, camera: new Camera(), stays: false, home: null, person: null, fit: new Fit() });
  }

  get options() {
    return { format: this.format, depth: DEPTH, samples: SAMPLES };
  }

  async enter(name, progress) {
    const home = await createHome(this.device, { ...this.options, plan: name, base: new URL('./rooms/', import.meta.url).href, progress });
    this.home?.destroy();
    this.home = home;
    this.light = null;
    this.camera.enter(home.plan);
    this.camera.leave(false);
    return home;
  }

  size() {
    const { canvas, device } = this,
      k = Math.min(devicePixelRatio || 1, 2),
      wide = canvas.clientWidth * k,
      high = canvas.clientHeight * k,
      less = Math.min(1, Math.sqrt(MOST / Math.max(1, wide * high))) * this.fit.scale,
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

  draw(dt) {
    const { home, person, camera, device } = this;
    this.size();
    const there = person?.numbers && person.middle;
    camera.step(dt, there || null, there && this.stays ? person.front : null);
    const v = (this.seen = camera.view(this.aspect)),
      encoder = device.createCommandEncoder(),
      time = performance.now() / 1000,
      cast = there && ((pass, { matrix }) => person.drawing.cast(pass, Float32Array.from(matrix)));
    home.outside = camera.outside ? camera.middle : null;
    home.person(there ? person.places() : null);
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

// Fewer points when the graphics card cannot keep up, more again when it can. It waits longer each time a larger picture turned out too slow.
class Fit {
  constructor() {
    Object.assign(this, { scale: 1, busy: 8, late: [], pictures: 0, changed: 0, wait: 0, rest: 6000, timing: false });
  }

  measure(device, dt) {
    this.pictures++;
    if (!this.timing && this.pictures % 3 === 0) {
      this.timing = true;
      const t = performance.now();
      device.queue.onSubmittedWorkDone().then(
        () => {
          this.timing = false;
          const d = performance.now() - t;
          if (d < 250) this.busy += 0.3 * (d - this.busy);
        },
        () => (this.timing = false),
      );
    }
    this.late.push(dt > 0.024 && dt < 0.25 ? 1 : 0);
    if (this.late.length > 30) this.late.shift();
    if (this.pictures - this.changed < 18) return;
    const now = performance.now(),
      missed = this.late.reduce((a, v) => a + v, 0);
    let to = this.scale;
    if ((missed > 5 && this.busy > 13) || this.busy > 30) {
      to = Math.max(LEAST, this.scale * Math.max(0.7, Math.min(0.9, Math.sqrt(12 / this.busy))));
      this.wait = now + this.rest;
      this.rest = Math.min(40000, this.rest * 2);
    } else if (this.scale < 1 && this.late.length > 29 && missed < 2 && this.busy < 22 && now > this.wait) to = Math.min(1, this.scale * 1.1);
    if (to === this.scale) return;
    this.scale = to;
    this.changed = this.pictures;
    this.late = [];
  }
}
