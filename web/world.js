// The page's side of the world: starts the worker, passes messages, and shows the bones between two moments, so that thirty moments a
// second look smooth at sixty pictures.
import { WAITS } from './files.js';
import { handTo } from './parts.js';

const LATE = 1.3 / 30; // seconds that the picture is behind the world: a little more than one moment
const NUMBERS = 12; // for each bone
const PATIENCE = 60000; // milliseconds without a word or a file, until nobody waits for the world any more

// bones x 12 of somebody in the middle of a room, facing +z -> the same at a place: [x, z, angle], as the start of a plan
export function standing(pose, [x, z, angle]) {
  const c = Math.cos(angle),
    s = Math.sin(angle),
    out = Float32Array.from(pose);
  for (let i = 0; i < out.length; i += 4) {
    if ((i / 4) % 3) continue;
    for (let k = 0; k < 4; k++) {
      const a = pose[i + k],
        b = pose[i + 8 + k];
      out[i + k] = c * a + s * b + (k === 3 ? x : 0);
      out[i + 8 + k] = c * b - s * a + (k === 3 ? z : 0);
    }
  }
  return out;
}

export class World {
  // on: { start(step), hello(m), news(m), moment(pose), refused(text), stopped(text), silent(), cost(ms), timing(took) }
  constructor(on) {
    Object.assign(this, { on, awake: false, poses: [], shown: null, waiting: [], turn: 0, holds: null });
    this.begin();
  }

  // If the file of the worker does not come, or one that it needs, it dies before its first word. Then another one is started a little later
  begin([wait, ...more] = WAITS) {
    const worker = (this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }));
    let there = false;
    handTo(worker, ['NeuralCharacterEngine', 'NeuralHome', 'NeuralBody', 'NeuralMotion']);
    worker.onmessage = ({ data }) => {
      there = true;
      this.hear(data);
    };
    worker.onerror = (e) => {
      e.preventDefault?.();
      if (there || e.message || !wait) this.hear({ t: 'stopped', text: e.message || 'web/worker.js could not be loaded' });
      else setTimeout(() => this.begin(more), wait);
    };
    if (this.resting) this.rest(true);
    if (this.wish) worker.postMessage(this.wish);
  }

  // Nothing waits for ever
  listen() {
    clearTimeout(this.patience);
    if (this.wish && !this.awake) this.patience = setTimeout(() => this.on.silent(), PATIENCE);
  }

  // somebody else, or another home: what the world still says about the old one does not count
  clear() {
    this.awake = false;
    this.wish = null;
    this.poses = [];
    this.shown = null;
    this.waiting = [];
    this.worker.postMessage({ t: 'still' });
  }

  start({ name, file = null, home }) {
    this.wish = { t: 'start', name, file, home, turn: ++this.turn };
    this.worker.postMessage(this.wish);
    this.listen();
  }

  // what somebody did. Before the world is there the last wish is kept
  say(m) {
    if (this.awake) this.worker.postMessage({ t: 'say', m });
    else if (['use', 'walk', 'play'].includes(m.do)) this.waiting = [...this.waiting.filter((w) => !['use', 'walk', 'play'].includes(w.do)), m];
    else if (['live', 'day', 'breathe'].includes(m.do)) this.waiting = [...this.waiting.filter((w) => w.do !== m.do), m];
  }

  rest(on) {
    this.resting = on;
    this.worker.postMessage({ t: 'rest', on });
  }

  hear(m) {
    if (m.turn && m.turn !== this.wish?.turn) return; // from a world that is over
    if (m.t === 'refused' || m.t === 'stopped') clearTimeout(this.patience);
    else this.listen();
    if (m.t !== 'news') return this.on[m.t]?.(m);
    for (const n of m.news) {
      if (n.t === 'pose') {
        this.poses.push({
          time: n.time,
          air: n.air || 0,
          values: n.values || null,
          helps: n.helps,
          holds: n.holds || null,
          open: n.open,
          numbers: new Float32Array(n.data),
        });
        if (this.poses.length > 6) this.poses.shift();
        this.on.moment(this.poses.at(-1));
      } else if (n.t === 'hello') {
        this.awake = true;
        this.on.hello(n);
        for (const w of this.waiting.splice(0)) this.say(w);
      } else this.on.news(n);
    }
  }

  // the bones as they are to be drawn now, bones x 12, or null. dt: seconds since the last picture
  pose(dt) {
    const { poses } = this,
      last = poses.at(-1);
    if (!last) return null;
    const goal = last.time - LATE;
    if (this.shown === null || Math.abs(goal - this.shown) > 0.4) this.shown = goal;
    // the clock of the picture goes a little faster or slower instead of jumping
    this.shown += dt * (1 + Math.max(-0.5, Math.min(0.5, (goal - this.shown) * 6)));
    const t = Math.min(this.shown, last.time);
    while (poses.length > 2 && poses[1].time <= t) poses.shift();
    const [a, b = a] = poses,
      u = b.time > a.time ? Math.max(0, Math.min(1, (t - a.time) / (b.time - a.time))) : 1,
      n = Math.min(a.numbers.length, b.numbers.length),
      out = b.numbers.slice();
    if (a.holds === b.holds) for (let i = 0; i < n; i++) out[i] = a.numbers[i] + (b.numbers[i] - a.numbers[i]) * u;
    Object.assign(this, { holds: b.holds, open: b.open });
    return out;
  }
}
export { NUMBERS };
