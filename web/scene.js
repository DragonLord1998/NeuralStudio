// One picture after the other: the home, and whoever is in it.
import { at, load } from './parts.js';

const [{ createHome }, { Eye }, { createScreen }] = await Promise.all([
  load('NeuralHome', 'home'),
  load('NeuralHome', 'eye'),
  load('NeuralShaders', 'screen'),
]);

const LOOKS = ['head', 'hand_l', 'hand_r', 'foot_l', 'foot_r']; // where one sees that somebody moves

export class Scene {
  static async create(canvas) {
    const card = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }), // start.js has seen that there is one
      it = new Scene(),
      format = navigator.gpu.getPreferredCanvasFormat(),
      device = await card.requestDevice(),
      context = canvas.getContext('webgpu');
    device.addEventListener('uncapturederror', (e) => console.error(e.error.message));
    context.configure({ device, format, alphaMode: 'opaque' });
    const options = { format, depth: 'depth24plus', samples: 4 };
    return Object.assign(it, {
      canvas,
      device,
      context,
      options, // for everything that is drawn
      screen: createScreen(device, canvas, options), // as many points as this device can keep up with
      camera: null, // the eye of the visitor; it comes with the first home
      low: false, // somebody falls, lies on the floor or gets up
      home: null,
      person: null,
    });
  }

  async enter(name, progress) {
    const home = await createHome(this.device, { ...this.options, plan: name, base: at('NeuralHome', 'home/'), progress });
    this.home?.destroy();
    this.home = home;
    home.on('surfaces', () => this.furnish());
    this.furnish();
    if (this.camera) this.camera.enter(home, this.aspect);
    else this.camera = new Eye(home, this.aspect);
    return home;
  }

  // What hair, clothes and flesh can lie on. Only when something has changed: each new list wakes the hair
  furnish() {
    const { home, person } = this;
    if (!home || !person) return;
    person.drawing.values({ boxes: home.surfaces, floor: 0 });
    person.clothes?.furnish(home.surfaces);
    // for ten minutes after a change a browser may still have a NeuralBody or a NeuralHome that cannot do this
    person.flesh?.furnish?.([...home.surfaces, ...(home.walls ?? [])], { floor: 0 });
  }

  get aspect() {
    return this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
  }

  draw(dt) {
    const { home, person, camera, device, screen } = this;
    const there = person?.numbers && person.middle;
    home.person(there ? person.places() : null);
    camera.step(dt, this.low);
    const v = (this.seen = camera.view(this.aspect));
    const { width, height } = screen.begin(dt, {
      eye: v.eye,
      ahead: v.ahead,
      places: there ? LOOKS.map((role) => person.joint(role)).filter(Boolean) : [],
    });
    if (there) person.clothes?.step(dt);
    const encoder = device.createCommandEncoder(),
      time = performance.now() / 1000,
      worn = there ? [person.drawing, person.clothes?.fabric].filter(Boolean) : []; // the skin, and what lies over it
    const light = there && home.lightOn([there[0], Math.max(0.5, there[1] + 0.2), there[2]], dt);
    home.prepare(encoder, { dt, view: v.matrix, casters: worn.map((w) => w.cast), light });
    for (const w of worn)
      w.prepare(encoder, {
        time,
        dt,
        view: Float32Array.from(v.matrix),
        eye: v.eye,
        width,
        height,
        light,
        casters: worn.filter((o) => o !== w).map((o) => o.cast),
      });
    const pass = encoder.beginRenderPass(screen.pass(this.context.getCurrentTexture()));
    home.drawSolid(pass);
    for (const w of worn) w.draw(pass);
    home.drawClear(pass);
    pass.end();
    device.queue.submit([encoder.finish()]);
    screen.done(dt);
  }
}
