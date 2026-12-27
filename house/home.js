// A furnished home on the page: createHome loads it, draws it into a render pass that somebody else has opened, and lets its things be used.
// The plan (home/<name>.json) says where everything is, the mesh beside it (<name>.bin) how it looks. docs/interface.md lists the functions.
import { Blanket } from './blanket.js';
import { createDrawing } from './draw.js';
import { add, cameraOf, clamp, dist, dot, level, norm, sub, turned } from './math.js';
import { personOf } from './person.js';
import { nearest } from './pick.js';
import { BALLS, LAMPS, PANES, TAPS } from './shaders.js';
import { Ways } from './ways.js';

const STILL = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
  SOFT = ['bed', 'sofa', 'armchair', 'cushion'], // give way under somebody
  WINGED = ['window', 'curtain'], // both sides go together
  ONE_SWITCH = ['lamp', 'tv', 'switch', 'fan'], // touched anywhere, their switch is meant
  FAST = { switch: 16, tap: 9 }, // how quickly parts go to where they belong; everything else like something with weight
  bright = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;

export async function createHome(device, options = {}) {
  const { plan: name = 'flat', base = new URL('..', import.meta.url).href + 'home/' } = options,
    format = options.format || navigator.gpu.getPreferredCanvasFormat(),
    { depth = 'depth24plus', samples = 4, progress = () => {} } = options;
  let done = 0,
    all = 2;
  const get = async (file) => {
    const r = await fetch(new URL(file, new URL(base, document.baseURI)));
    if (!r.ok) throw Error(`${file} could not be loaded (${r.status})`);
    return r;
  };
  const counted = async (p) => {
    const v = await p;
    progress(++done, all);
    return v;
  };
  const plan = await counted(get(name + '.json').then((r) => r.json()));
  const raw = new Uint8Array(
    await counted(get(plan.mesh).then((r) => new Response(r.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())),
  );
  const long = new DataView(raw.buffer).getUint32(0, true),
    head = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + long))),
    types = { Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array },
    data = {};
  for (const [k, type, at, n] of head.arrays) data[k] = new types[type](raw.buffer, 4 + long + at, n);

  const picture = async (file) =>
    file && createImageBitmap(await (await get('surface/' + file)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const { big, small } = head.layers,
    lists = {
      big: big.map((l) => l.file),
      small: small.map((l) => l.file),
      bigRise: big.map((l) => l.rise),
      smallRise: small.map((l) => l.rise),
      ...head.pictures,
    };
  all += Object.values(lists).flat().filter(Boolean).length;
  const pictures = Object.fromEntries(
    await Promise.all(Object.entries(lists).map(async ([k, l]) => [k, await Promise.all(l.map((f) => (f ? counted(picture(f)) : null)))])),
  );
  const drawing = await createDrawing(device, { format, depth, samples }, { head, data, pictures });
  for (const im of Object.values(pictures).flat()) im?.close();
  return new Home(plan, head, data, drawing);
}

export class Home {
  constructor(plan, head, data, drawing) {
    Object.assign(this, { plan, head, data, drawing });
    this.things = Object.fromEntries(plan.things.map((t) => [t.id, t]));
    this.rooms = Object.fromEntries(plan.rooms.map((r) => [r.id, r]));
    this.ways = new Ways(plan.walk);
    this.time = 0;
    this.day = this.dayTo = 1; // 1 day, 0 evening
    this.outside = null; // [x, y, z]: the home is seen from outside, as a model, and this is its middle
    this.fan = 0;
    this.pupil = this.pupilTo = 1;
    this.level = plan.water.bath?.empty ?? 0; // height of the water in the bath
    this.listeners = {};
    this.carried = new Map();
    this.doing = [];
    this.later = [];
    this.parts = {};
    for (const t of plan.things) {
      for (const p of t.parts) this.parts[`${t.id}.${p.id}`] = { at: 0, to: 0, v: 0, slow: 1, plan: p, thing: t };
    }
    this.groups = head.groups.map((g, k) => ({
      k,
      room: g[0],
      thing: g[1],
      part: g[2],
      base: g[3],
      first: g[4],
      count: g[5] + g[6],
      lo: g.slice(7, 10),
      hi: g.slice(10, 13),
    }));
    this.blankets = plan.things.filter((t) => t.cover).map((t) => new Blanket(t));
    this.openings = plan.openings.filter((o) => o.kind !== 'window').map(openingBox);
    this.frame = this.emptyFrame();
    for (const [key, to] of Object.entries(plan.first || {})) this.set(...key.split('.'), to, { now: true });
  }

  emptyFrame() {
    const { taps = [], shower, bath } = this.plan.water,
      n = this.groups.length,
      F = {
        parts: new Float32Array(n * 20),
        show: new Uint8Array(n),
        lamps: new Float32Array(LAMPS * 4),
        bulbs: new Float32Array(LAMPS * 4),
        balls: new Float32Array(BALLS * 4),
        panes: new Float32Array(PANES * 8),
        taps: new Float32Array(TAPS * 4),
        wet: new Float32Array(TAPS * 4),
        flow: [0, 0, 0, 0],
        owner: [0, 0, 0, 0],
        shower: shower ? [...shower.at, shower.wide] : [0, 0, 0, 0],
        far: [1, 0, 0, 0],
        bath: bath ? [...bath.at, bath.empty, 0] : [0, 0, 0, 0],
        half: bath ? bath.half.flat() : [0, 0, 0, 0],
        high: bath ? [...bath.high, bath.tap, taps.length] : [9, 10, TAPS, taps.length],
        shadow: new Float32Array(16),
        sun: [0, 1, 0],
        dark: 0,
        sky: [1, 1, 1],
        wall: [0.2, 0.18, 0.16],
        covers: [],
      };
    this.head.lamps.forEach((l, k) => F.bulbs.set([...l.at, 0], k * 4));
    this.plan.windows.forEach((w, k) => F.panes.set([...w.at, w.high, ...w.half, 0], k * 8));
    taps.forEach((t, k) => {
      F.taps.set([...t.at, t.low], k * 4);
      F.owner[k] = Math.max(
        0,
        this.groups.findIndex((g) => g.thing === t.thing),
      );
    });
    return F;
  }

  // ---- news: 'part' { thing, part, to }, 'still' { thing, part, at }, 'use' { thing, do, phase }, 'day' { to } ----
  on(event, f) {
    (this.listeners[event] ||= new Set()).add(f);
    return () => this.listeners[event].delete(f);
  }

  tell(event, news) {
    for (const f of this.listeners[event] || []) f(news);
  }

  // ---- using things ----
  // how everything stands: 'thing.part' -> where it is or goes to, and `day` and `bath`; restore() takes the same
  get state() {
    const out = { day: this.dayTo, bath: this.level };
    for (const [k, p] of Object.entries(this.parts)) out[k] = p.to;
    return out;
  }

  restore(state) {
    for (const [k, v] of Object.entries(state)) {
      if (k === 'day') this.day = this.dayTo = v;
      else if (k === 'bath') this.level = v;
      else if (this.parts[k]) this.set(...k.split('.'), v, { now: true });
    }
  }

  // how far a part is at this moment
  at(thing, part) {
    return this.parts[`${thing}.${part}`]?.at || 0;
  }

  // one part goes to a place: 0 shut or off, 1 open or on; without `to` it goes the other way round
  set(thing, part, to, { now = false, seconds = 0 } = {}) {
    const p = this.parts[`${thing}.${part}`];
    if (!p) return false;
    p.to = to ?? (p.to > 0.5 ? 0 : 1);
    p.slow = seconds ? Math.max(0.25, seconds / 2.2) : 1;
    p.moving = !now;
    if (now) Object.assign(p, { at: p.to, v: 0 });
    if (p.plan.kind === 'blanket') this.blankets.find((b) => b.id === thing)?.want(['made', 'open', 'over'][Math.round(p.to)], seconds || 1.6);
    if (p.plan.back && p.to > 0.5) this.later.push({ when: this.time + p.plan.back, run: () => this.set(thing, part, 0) });
    this.tell('part', { thing, part, to: p.to });
    if (p.thing.lamps && part === 'light') for (const l of p.thing.lamps) this.set(l, 'light', p.to, { now });
    return true;
  }

  // use('fridge', 'door'): a part goes the other way round, or to `to`.  use('worktop_e', 'cook'): what somebody does there, with every part
  // that moves meanwhile; call stop() on what comes back to end it.  use('floor_lamp'): the part that is meant by touching it.
  use(thing, action, to) {
    const t = this.things[thing];
    if (!t) return null;
    const part = t.parts.find((p) => p.id === action) || (action === undefined ? t.parts[0] : null);
    if (part) {
      for (const [a, b] of to === undefined ? this.together(t, part) : [[thing, part.id]]) {
        const lit = t.lamps && part.id === 'light' && to === undefined;
        this.set(a, b, to ?? (lit ? +!t.lamps.some((l) => this.parts[l + '.light'].to > 0.5) : this.parts[`${thing}.${part.id}`].to > 0.5 ? 0 : 1));
      }
      return { thing, part: part.id, to: this.parts[`${thing}.${part.id}`].to };
    }
    return this.perform(thing, action);
  }

  // the same for what somebody does with a thing, also where a part has the same name (the shower)
  perform(thing, what) {
    const t = this.things[thing],
      use = t?.uses.find((u) => u.do === what);
    return use ? this.begin(t, use) : null;
  }

  // both wings of a window, both curtains of a room
  together(t, part) {
    if (!WINGED.includes(t.kind)) return [[t.id, part.id]];
    if (t.kind === 'window') return t.parts.map((p) => [t.id, p.id]).sort(([, a]) => (a === part.id ? 1 : -1));
    const all = this.plan.things.filter((q) => q.kind === 'curtain' && q.room === t.room).map((q) => [q.id, part.id]);
    return all.sort(([a]) => (a === t.id ? 1 : -1));
  }

  begin(t, use) {
    const phases = new Set((use.acts || []).map((a) => a[2])),
      doing = { thing: t.id, ...use, phase: null };
    const long = (phase) => Math.max(0, ...(use.acts || []).filter((a) => a[2] === phase).map((a) => a[4]));
    const go = (phase) => {
      doing.phase = phase;
      this.tell('use', { thing: t.id, do: use.do, phase });
      if (phase) this.phase(t.id, use.do, phase);
      else this.doing = this.doing.filter((d) => d !== doing);
    };
    const after = (seconds, run) => this.later.push({ when: this.time + seconds, run: () => this.doing.includes(doing) && run() });
    doing.stop = () => {
      if (!this.doing.includes(doing) || doing.phase === 'out') return;
      this.later = this.later.filter((l) => l.of !== doing);
      go('out');
      after(long('out'), () => go(null));
    };
    this.doing.push(doing);
    if (phases.has('once')) {
      go('once');
      after(long('once'), () => go(null));
    } else {
      go('in');
      after(long('in'), () => doing.phase === 'in' && go('loop'));
    }
    return doing;
  }

  // what moves in one phase of a use, for somebody who drives the phases: 'once', or 'in', 'loop' and 'out'
  phase(thing, what, phase) {
    const use = this.things[thing]?.uses.find((u) => u.do === what),
      of = this.doing.find((d) => d.thing === thing && d.do === what);
    for (const [a, b, when, from, end, to] of use?.acts || []) {
      if (when === phase) this.later.push({ of, when: this.time + from, run: () => this.set(a, b, to ?? undefined, { seconds: end - from }) });
    }
  }

  // day or evening; in the evening the lamps go on, by day only those stay on that were on at first
  evening(on, lamps = true) {
    this.dayTo = on ? 0 : 1;
    this.tell('day', { to: this.dayTo });
    if (!lamps) return;
    for (const r of this.plan.rooms) for (const l of r.lights) this.set(l, 'light', on ? 1 : (this.plan.first?.[l + '.light'] ?? 0));
  }

  // something is carried: name of a thing or of one of the small things that lie nowhere (carriable), and where it is now: 12 numbers, three
  // rows of a matrix from the thing's own frame (its foot at zero, its front to +z) to the room. Without a matrix it is put back.
  carry(name, matrix) {
    if (!matrix) return void this.carried.delete(name);
    const t = this.things[name];
    if (!t) return void this.carried.set(name, [...matrix]);
    const c = Math.cos(t.turn),
      s = Math.sin(t.turn),
      back = [c, 0, -s, 0, 1, 0, s, 0, c], // out of the room into the frame of the thing
      out = [];
    for (let i = 0; i < 3; i++) {
      const row = matrix.slice(i * 4, i * 4 + 3),
        q = [0, 1, 2].map((k) => row[0] * back[k] + row[1] * back[3 + k] + row[2] * back[6 + k]);
      out.push(...q, matrix[i * 4 + 3] - dot(q, t.at));
    }
    this.carried.set(name, out);
  }

  get carriable() {
    return [...new Set(this.groups.filter((g) => g.room === 'props').map((g) => g.thing))];
  }

  // who is there: places of the joints by their roles, or null. Cushions, blankets, water and shadows take notice
  person(places) {
    this.someone = personOf(places);
    this.frame.balls.fill(0);
    this.someone?.balls.slice(0, BALLS).forEach((b, k) => this.frame.balls.set(b, k * 4));
  }

  // ---- time ----
  step(dt) {
    this.time += dt;
    const due = this.later.filter((l) => l.when <= this.time);
    this.later = this.later.filter((l) => l.when > this.time);
    for (const l of due.sort((a, b) => a.when - b.when)) l.run();
    // everything goes to where it belongs like something with weight: quickly off, softly there
    for (const p of Object.values(this.parts)) {
      const w = (FAST[p.plan.kind] || 5.2) / p.slow,
        x = p.at - p.to,
        a = (p.v + w * x) * dt,
        e = Math.exp(-w * dt);
      if (Math.abs(x) < 1e-3 && Math.abs(p.v) < 1e-3) {
        Object.assign(p, { at: p.to, v: 0 });
        if (p.moving) ((p.moving = false), this.tell('still', { thing: p.thing.id, part: p.plan.id, at: p.at }));
        continue;
      }
      p.at = p.to + (x + a) * e;
      p.v = (p.v - w * a) * e;
    }
    this.day += (this.dayTo - this.day) * (1 - Math.exp(-dt * 1.8));
    for (const t of this.plan.things) if (t.kind === 'fan') this.fan += dt * 5 * this.at(t.id, 'spin');
    this.fill(dt);
  }

  // the bath fills in half a minute, and empties when nobody has been in it for a while
  fill(dt) {
    const { bath, taps } = this.plan.water;
    if (!bath) return;
    const tap = taps[bath.tap],
      runs = this.at(tap.thing, tap.part) > 0.5,
      inside = this.doing.filter((d) => d.thing === bath.thing),
      lies = inside.some((d) => d.lie && d.phase === 'loop');
    this.dry = runs || inside.length ? 0 : (this.dry || 0) + dt;
    const to = runs || lies ? bath.full : this.dry > 25 ? bath.empty : this.level,
      most = dt * (lies ? 0.03 : runs ? 0.011 : 0.03);
    this.level += clamp(to - this.level, -most, most);
    if (runs && this.level >= bath.full - 0.005) this.set(tap.thing, tap.part, 0);
  }

  // ---- where the parts are: three rows of a matrix each ----
  place(g) {
    const held = this.carried.get(g.thing);
    if (held) return held;
    const t = this.things[g.thing],
      p = this.parts[`${g.thing}.${g.part}`];
    if (t?.kind === 'chair') return this.drawnChair(t);
    if (!g.part || !p) return STILL;
    const q = p.plan,
      k = q.from + (q.to - q.from) * p.at;
    if (q.kind === 'hinge') return turned(q.axis, k, q.pivot);
    if (q.kind === 'slide' && t.kind === 'curtain') return pulled(t, q, k);
    if (q.kind === 'slide') return [1, 0, 0, q.axis[0] * k, 0, 1, 0, q.axis[1] * k, 0, 0, 1, q.axis[2] * k];
    if (g.part === 'spin') return turned([0, 1, 0], this.fan, q.pivot);
    return STILL;
  }

  // a chair is drawn from the table to where one sits down on it
  drawnChair(t) {
    const u = t.uses.find((v) => v.seat0),
      k = this.at(t.id, 'draw');
    if (!u || k < 1e-3) return STILL;
    return [1, 0, 0, (u.seat0[0] - u.seat[0]) * k, 0, 1, 0, 0, 0, 0, 1, (u.seat0[2] - u.seat[2]) * k];
  }

  // ---- which room, and what is seen ----
  roomOf(p) {
    const { rooms } = this.plan;
    return (rooms.find((r) => within(r.box, p)) || rooms.find((r) => within(r.box, p, 0.3)))?.id || rooms[0].id;
  }

  shown(g, camera) {
    if (this.carried.has(g.thing)) return true;
    if (g.room === 'props') return false;
    if (this.outside) return this.shownModel(g, camera.eye);
    const kind = this.things[g.thing]?.kind,
      veil = kind === 'curtain',
      near = veil ? 0.3 : 0.04; // something right in front of the eye
    if (g.thing !== 'room' && (veil || !g.part) && camera.eye.every((v, i) => v > g.lo[i] - near && v < g.hi[i] + near)) return false;
    // is any corner of its box in the picture? Parts that move get some room
    const pad = g.part || kind === 'chair' ? 1 : 0.1,
      { eye, right, up, ahead } = camera,
      rx = dot(right, right),
      uy = dot(up, up),
      out = [0, 0, 0, 0, 0];
    for (let k = 0; k < 8; k++) {
      const d = sub(
          [0, 1, 2].map((i) => (k & (1 << i) ? g.hi[i] + pad : g.lo[i] - pad)),
          eye,
        ),
        z = dot(d, ahead),
        x = dot(d, right) / rx,
        y = dot(d, up) / uy;
      out[0] += z < 0.02;
      out[1] += x > z;
      out[2] += x < -z;
      out[3] += y > z;
      out[4] += y < -z;
    }
    return out.every((n) => n < 8);
  }

  // as a model: what hangs on a wall between the eye and the rooms is left away, and so is what hangs from the ceiling
  shownModel(g, eye) {
    if (g.thing === 'room') return true;
    const mid = g.lo.map((v, i) => (v + g.hi[i]) / 2),
      box = this.rooms[g.room]?.box,
      kind = this.things[g.thing]?.kind;
    if (mid[1] > 2.1) return false;
    if (!box || ['door', 'slider', 'window', 'curtain'].includes(kind)) {
      const to = sub(mid, this.outside),
        from = sub(eye, this.outside);
      return to[0] * from[0] + to[2] * from[2] < 0;
    }
    const wall = 0.3;
    if ((eye[0] > box[2] && g.lo[0] > box[2] - wall) || (eye[0] < box[0] && g.hi[0] < box[0] + wall)) return false;
    return !((eye[2] > box[3] && g.lo[2] > box[3] - wall) || (eye[2] < box[1] && g.hi[2] < box[1] + wall));
  }

  // ---- light: worked out beforehand on a grid in the air, from six sides ----
  // how much daylight the curtains of a room let in
  shut(room) {
    const w = this.plan.windows[this.rooms[room]?.window],
      own = w && this.things[w.id]?.room,
      c = this.plan.things.filter((t) => t.kind === 'curtain' && t.room === own);
    return c.length ? 1 - (0.72 * c.reduce((a, t) => a + this.at(t.id, 'draw'), 0)) / c.length : 1;
  }

  // light from +x, -x, +y, -y, +z, -z at a place, each red, green, blue
  sixLights(p) {
    const { probe, lamps, day, lamp } = this.head,
      [nx, ny, nz] = probe.n,
      { probe_day, probe_lamp } = this.data,
      { sky, lamps: lit } = this.frame,
      L = lamps.length,
      room = this.roomOf(p),
      shut = this.shut(room),
      six = [0, 1, 2, 3, 4, 5].map(() => [0, 0, 0]);
    const at = p.map((v, i) => clamp((v - probe.at[i]) / probe.step[i], 0, probe.n[i] - 1.001)),
      k = at.map(Math.floor),
      f = at.map((v, i) => v - k[i]);
    let all = 0;
    const take = (q, w) => {
      const i = (q[0] * ny + q[1]) * nz + q[2];
      all += w;
      for (let s = 0; s < 6; s++) {
        for (let a = 0; a < 3; a++) {
          let v = (probe_day[(i * 6 + s) * 3 + a] / 255) ** 2 * day * sky[a] * shut;
          for (let l = 0; l < L; l++) v += (probe_lamp[(i * 6 + s) * L + l] / 255) ** 2 * lamp * lit[l * 4 + a];
          six[s][a] += w * v;
        }
      }
    };
    for (let c = 0; c < 8; c++) {
      const q = k.map((v, i) => Math.min(probe.n[i] - 1, v + ((c >> i) & 1))),
        w = f.reduce((a, v, i) => a * ((c >> i) & 1 ? v : 1 - v), 1),
        place = q.map((v, i) => probe.at[i] + v * probe.step[i]);
      // no light through walls, only through doorways
      if (w > 1e-4 && (this.roomOf(place) === room || this.openings.some((b) => within(b, place)))) take(q, w);
    }
    if (!all)
      take(
        at.map(Math.round).map((v, i) => Math.min(v, probe.n[i] - 1)),
        1,
      );
    return six.map((c) => c.map((v) => v / all));
  }

  // the same as one light and what comes from everywhere: { to, colour, around }. A surface that looks along n gets
  // around + colour * max(0, dot(n, to)); 1 is a well lit room
  lightAt(place) {
    const six = this.sixLights([place[0], Math.max(0.4, place[1]), place[2]]),
      e = this.exposure;
    const pull = [0, 1, 2].map((a) => bright(six[2 * a]) - bright(six[2 * a + 1])),
      to = Math.hypot(...pull) > 1e-5 ? norm(pull) : [0, 1, 0],
      share = to.reduce((a, v) => a + Math.abs(v), 0) / 6;
    const colour = [0, 1, 2].map((c) =>
        Math.max(
          0,
          to.reduce((q, v, a) => q + v * (six[2 * a][c] - six[2 * a + 1][c]), 0),
        ),
      ),
      around = [0, 1, 2].map((c) => Math.max(0, six.reduce((q, s) => q + s[c], 0) / 6 - colour[c] * share));
    return { to, colour: colour.map((v) => v * e), around: around.map((v) => v * e) };
  }

  // the eye opens a little in dark rooms and closes a little on the balcony
  get exposure() {
    return (0.95 - 0.15 * this.day) * this.pupil;
  }

  adapt(eye, dt) {
    if (this.outside) return void (this.pupil = this.frame.far[0] = 1);
    if ((this.adaptT = (this.adaptT || 0) - dt) < 0 || dt === 0) {
      this.adaptT = 0.25;
      const six = this.sixLights(eye);
      this.frame.wall = [0, 1, 2].map((a) => six.reduce((q, c) => q + c[a], 0) / 12);
      this.pupilTo = clamp((0.3 / Math.max(0.02, 2 * bright(this.frame.wall))) ** 0.45, 0.7, 1.7);
    }
    this.pupil += (this.pupilTo - this.pupil) * (dt === 0 ? 1 : 1 - Math.exp(-dt * 2.5));
    this.frame.far[0] = 1 / this.pupil;
  }

  // ---- once a picture, before the render pass: time goes on by frame.dt seconds, and everything is written to the card ----
  prepare(encoder, frame) {
    const dt = clamp(frame.dt ?? 1 / 60, 0, 0.1),
      camera = { matrix: frame.view, ...cameraOf(frame.view) },
      F = this.frame,
      d = this.day;
    this.camera = camera;
    this.step(dt);
    this.adapt(camera.eye, dt);
    Object.assign(F, {
      time: this.time % 3600,
      day: d,
      sky: [0.03 + 0.97 * d, 0.045 + 0.955 * d, 0.095 + 0.905 * d],
      model: !!this.outside,
      open: !this.outside && this.plan.rooms.some((r) => r.outdoor && within(r.box, camera.eye, 0.15)),
      exposure: this.exposure,
    });
    this.head.lamps.forEach((l, k) => {
      // the eye gets used to lamp light: half of its yellow is gone
      const grey = bright(l.colour),
        on = this.at(l.id, 'light');
      F.lamps.set(
        l.colour.map((v) => (grey + (v - grey) * 0.5) * on),
        k * 4,
      );
    });
    this.wet(F, dt);
    this.lie(F, dt, camera.eye);
    for (const g of this.groups) this.put(g, F, camera);
    this.shadows(encoder, frame, F, dt);
    this.drawing.ready(camera, F);
  }

  wet(F, dt) {
    const { taps = [], shower } = this.plan.water;
    taps.slice(0, TAPS).forEach((t, k) => {
      F.flow[k] = this.at(t.thing, t.part);
    });
    F.bath[2] = this.level;
    F.bath[3] = shower ? this.at(shower.thing, shower.part) : 0;
    if ((this.wetT = (this.wetT || 0) - dt) > 0) return;
    this.wetT = 0.4;
    taps.slice(0, TAPS).forEach((t, k) => {
      const six = this.sixLights([t.at[0], Math.max(0.75, t.at[1]), t.at[2]]);
      F.wet.set(
        [0, 1, 2].map((a) => six.reduce((q, c) => q + c[a], 0) / 6),
        k * 4,
      );
    });
  }

  lie(F, dt, eye) {
    const here = this.roomOf(eye);
    F.covers = this.blankets.filter((c) => this.outside || c.room === here || Math.hypot(eye[0] - c.at[0], eye[2] - c.at[2]) < 6);
    for (const c of this.blankets) {
      if (!F.covers.includes(c) && c.go >= 1) continue;
      c.step(Math.min(dt, 1 / 30), this.someone);
      if (c.light && (c.lightT = (c.lightT || 0) - dt) > 0) continue;
      c.lightT = 0.5;
      c.light = this.sixLights([c.at[0], c.top + 0.45, c.at[2]]);
    }
  }

  put(g, F, camera) {
    const show = this.shown(g, camera),
      at = g.k * 20,
      thing = this.things[g.thing],
      kind = thing?.kind;
    F.show[g.k] = show ? 1 : 0;
    if (!show) return;
    F.parts.set(this.place(g), at);
    const lamp = this.head.lamps.findIndex((l) => l.id === g.thing);
    let glow = lamp + 1;
    if (kind === 'tv') glow = this.at(g.thing, 'power') * (1 + this.at(g.thing, 'channel') * 0.999);
    else if (kind === 'laptop') glow = this.at(g.thing, 'lid');
    else if (kind === 'toilet') glow = this.at(g.thing, 'flush');
    else if (kind === 'worktop') glow = this.at(g.thing, 'hob');
    else if (kind === 'curtain' || kind === 'plant') glow = this.draught(g.room);
    const four = this.head.slots[g.room] || [0, 1, 2, 3],
      window = this.rooms[g.room]?.window ?? -1;
    F.parts.set(
      [
        glow,
        this.rooms[g.room]?.outdoor ? -1 : SOFT.includes(kind) ? 1 : 0,
        this.shut(g.room),
        four[0] + four[1] * LAMPS + four[2] * LAMPS ** 2 + four[3] * LAMPS ** 3,
      ],
      at + 12,
    );
    // where most of the room's light comes from: its window by day, its brightest lamp in the evening
    let best = -1,
      most = 0.05,
      from = this.plan.windows[window]?.at || [0, 2.2, 0];
    for (const l of four) if (F.lamps[l * 4 + 1] > most) ((most = F.lamps[l * 4 + 1]), (best = l));
    if ((this.day < 0.5 || window < 0) && best >= 0) from = F.bulbs.slice(best * 4, best * 4 + 3);
    F.parts.set([...from, window], at + 16);
  }

  // how much the air moves: open windows of the room
  draught(room) {
    let open = 0;
    for (const t of this.plan.things) {
      if (t.room !== room) continue;
      if (t.kind === 'window') open += t.parts.reduce((a, p) => a + this.at(t.id, p.id), 0);
      if (t.kind === 'slider') open += 1.4 * this.at(t.id, 'leaf');
    }
    return 0.1 + open * 0.5;
  }

  // what others throw their shadow with: casters are functions (pass, { matrix, format, size }) that draw them into the shadow picture
  shadows(encoder, frame, F, dt) {
    const casters = frame.casters || [];
    F.dark = casters.length ? 0.55 : 0;
    if (!casters.length) return;
    const middle = this.someone?.middle || [this.plan.start[0], 0.6, this.plan.start[1]],
      to = frame.light?.to || this.lightAt([middle[0], 1.2, middle[2]]).to,
      k = 1 - Math.exp(-dt * 4),
      old = this.sun || to;
    this.sun = norm(old.map((v, i) => v + (to[i] - v) * k));
    F.sun = this.sun;
    F.shadow = level([middle[0], 0.6, middle[2]], this.sun, 3, 6);
    this.drawing.shade(encoder, casters, F.shadow);
  }

  // ---- into the render pass. Glass and water have to come after everything solid: with somebody in the room call drawSolid, then draw
  // them, then drawClear; alone, draw does both ----
  draw(pass) {
    this.drawSolid(pass);
    this.drawClear(pass);
  }

  drawSolid(pass) {
    this.drawing.solid(pass);
  }

  drawClear(pass) {
    this.drawing.clear(pass);
  }

  // ---- touching things ----
  // what a ray meets, or null: { thing, name, kind, room, part, at, far }. thing 'room' is a wall, floor or ceiling; part is the part that is meant
  pick(from, way) {
    const w = norm(way),
      h = nearest(this.groups, this.frame.show, this.frame.parts, this.data, this.head.spread, from, w),
      c = this.blanketAt(from, w);
    if (c && (!h || c.far < h.far + 0.12)) {
      const t = this.things[c.blanket.id];
      return { thing: t.id, name: t.name, kind: t.kind, room: t.room, part: 'blanket', at: add(from, w, c.far), far: c.far };
    }
    if (!h) return null;
    const t = this.things[h.g.thing],
      room = h.g.thing === 'room' ? this.roomOf(h.at) : h.g.room;
    return {
      thing: h.g.thing,
      name: t?.name || '',
      kind: t?.kind || h.g.thing,
      room,
      part: t ? this.meant(t, h.g.part, h.at) : null,
      at: h.at,
      far: h.far,
    };
  }

  // which part a finger means: the one it hit, or the nearest switch or tap of the thing
  meant(t, part, p) {
    if (t.kind === 'chair') return t.parts[0]?.id || null;
    if (t.parts.some((q) => q.id === part)) return part;
    const near = t.parts.filter((q) => q.kind === 'switch' || q.kind === 'tap').sort((a, b) => dist(a.pivot, p) - dist(b.pivot, p))[0];
    return near && (ONE_SWITCH.includes(t.kind) || dist(near.pivot, p) < 0.22) ? near.id : null;
  }

  blanketAt(from, way) {
    let best = null;
    for (const c of this.frame.covers) {
      const h = c.hit(from, way);
      if (h && (!best || h.far < best.far)) best = { ...h, blanket: c };
    }
    return best;
  }

  // takes hold of a blanket where the ray meets it: move(from, way) pulls it along, drop() lets go. null if there is none
  grab(from, way) {
    const h = this.pick(from, way),
      c = h?.part === 'blanket' && this.blanketAt(from, norm(way));
    if (!c) return null;
    c.blanket.take(c.k);
    return { thing: c.blanket.id, move: (o, d) => c.blanket.move(add(o, norm(d), c.far)), drop: () => c.blanket.drop() };
  }

  destroy() {
    this.drawing.destroy();
    this.listeners = {};
  }
}

const within = (b, p, m = 0) => p[0] > b[0] - m && p[0] < b[2] + m && p[2] > b[1] - m && p[2] < b[3] + m;

// the floor of an opening in a wall, with a hand's breadth on both sides
function openingBox(o) {
  const a = o.wide / 2,
    b = o.thick / 2 + 0.1,
    [x, z] = o.along === 'x' ? [a, b] : [b, a];
  return [o.at[0] - x, o.at[1] - z, o.at[0] + x, o.at[1] + z];
}

// a curtain is pulled out from where it hangs at the side
function pulled(t, q, k) {
  const a = Math.abs(q.axis[0]) > 0.5 ? 0 : 2,
    s = 1 + k / t.size[0],
    m = [...STILL];
  m[a * 5] = s;
  m[a * 4 + 3] = q.pivot[a] * (1 - s);
  return m;
}
