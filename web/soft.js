// The page's side of what lies under the skin: soft_worker.js works out the skin for every moment of the world, and between two moments it is blended
// here like the bones in world.js. The picture is always a little more than a moment behind the world, so the skin is there in time.
import { handTo } from './parts.js';

const SOFTLY = 1.2; // seconds in which it comes, as somebody is in the picture already
const MOMENTS = 4; // that may wait for the worker; when it is too slow, the oldest one is left out

export class Soft {
  // name: whose; mesh: { points, normals, faces } as they are drawn; soft: 1 as NeuralBody has it, 2 twice as soft
  constructor(name, { points, normals, faces }, soft, on = {}) {
    Object.assign(this, { on, ready: false, busy: false, waiting: [], skins: [], spare: [], much: 0, normals });
    this.now = { by: new Float32Array(points.length), normals: new Float32Array(points.length) };
    this.worker = new Worker(new URL('./soft_worker.js', import.meta.url), { type: 'module' });
    handTo(this.worker, ['NeuralBody', 'NeuralShaders']);
    this.worker.onmessage = ({ data }) => this.hear(data);
    this.worker.onerror = (e) => (e.preventDefault?.(), this.hear({ t: 'none', text: e.message }));
    this.worker.postMessage({ t: 'start', name, mesh: { points, normals, faces }, soft });
  }

  hear(m) {
    if (m.t !== 'skin') {
      this.ready = m.t === 'ready';
      this.on[m.t]?.(m);
      return this.next();
    }
    this.busy = false;
    this.ms = m.ms;
    this.alone = m.alone;
    this.skins.push(m);
    if (this.skins.length > MOMENTS) this.spare.push(this.skins.shift());
    this.next();
  }

  firm(soft) {
    this.worker.postMessage({ t: 'firm', soft });
  }

  // a moment of the world. time: seconds, matrices: bones x 12 as the world counts them, air: litres in the lungs
  moment(time, matrices, air = 0) {
    if (time < this.last) ((this.waiting = []), (this.skins = [])); // another home: the world begins anew
    this.last = time;
    this.waiting.push({ time, matrices: matrices.slice(), air });
    if (this.waiting.length > MOMENTS) this.waiting.shift();
    this.next();
  }

  next() {
    if (!this.ready || this.busy || !this.waiting.length) return;
    const { by, normals } = this.spare.pop() || {},
      m = this.waiting.shift();
    this.busy = true;
    this.worker.postMessage({ t: 'moment', ...m, by, normals }, [m.matrices.buffer, ...(by ? [by.buffer, normals.buffer] : [])]);
  }

  // the skin at this time of the world, { by, normals }, or null as long as there is none. dt: seconds since the last picture
  at(time, dt) {
    const { skins, now, normals: home } = this;
    while (skins.length > 2 && skins[1].time <= time) this.spare.push(skins.shift());
    if (!skins.length) return null;
    this.much = Math.min(1, this.much + dt / SOFTLY);
    const [a, b = a] = skins,
      u = b.time > a.time ? Math.max(0, Math.min(1, (time - a.time) / (b.time - a.time))) : 1,
      much = this.much ** 2 * (3 - 2 * this.much),
      p = (1 - u) * much,
      q = u * much;
    for (let i = 0; i < home.length; i++) {
      now.by[i] = p * a.by[i] + q * b.by[i];
      now.normals[i] = (1 - much) * home[i] + p * a.normals[i] + q * b.normals[i];
    }
    return now;
  }

  end() {
    this.worker.terminate();
  }
}
