// NeuralStudio: somebody lives here. This file knows what is set and what is happening; the picture is in scene.js, the world in world.js,
// fingers in touch.js, the sheets in sheets.js.
import { using } from './camera.js';
import { el } from './controls.js';
import { Person } from './person.js';
import { Scene } from './scene.js';
import { SHEETS } from './sheets.js';
import { Soft } from './soft.js';
import { Touch } from './touch.js';
import { World } from './world.js';

const $ = (id) => document.getElementById(id),
  NAMES = { alex: 'Alex', sam: 'Sam' },
  PUBLIC = /^[a-z]+$/,
  FLOOR = ['falling', 'lying', 'getting up'], // somebody is on the floor, or soon
  BODY = { falling: 'Falling', lying: 'Lying on the floor', 'getting up': 'Getting up', led: 'Coming along' };

const times = (soft) => 4 ** (soft - 0.5); // how many times softer

const kept = (() => {
  // what was chosen last time; without a memory everything starts anew
  try {
    return JSON.parse(localStorage.getItem('studio') || '{}');
  } catch {
    return {};
  }
})();

class Studio {
  constructor() {
    this.set = {
      who: 'alex',
      own: null,
      home: 'flat',
      light: 'day',
      live: true,
      iris: '#5b7f8c',
      hair: '',
      tone: null,
      blood: 0,
      sweat: 0,
      wet: 0,
      cold: 0,
      soft: 0.5,
      breath: 1,
      loop: true,
      speed: 1,
      blend: 0.8,
      search: '',
      known: false,
    };
    for (const k of ['who', 'home', 'light', 'live', 'iris', 'hair', 'soft', 'breath', 'loop', 'speed', 'blend', 'known'])
      if (typeof kept[k] === typeof this.set[k]) this.set[k] = kept[k];
    if (!(this.set.who in NAMES)) this.set.who = 'alex';
    if (!['flat', 'cabin'].includes(this.set.home)) this.set.home = 'flat';
    this.doing = null;
    this.moves = null;
    this.hint = false;
  }

  keep() {
    try {
      localStorage.setItem('studio', JSON.stringify({ ...this.set, own: null, who: this.set.who === 'own' ? 'alex' : this.set.who, search: '' }));
    } catch {
      // a private window
    }
  }

  get name() {
    return this.set.who === 'own' ? this.set.own.label : NAMES[this.set.who];
  }

  // ---- the start ----
  async open() {
    this.status('Opening the flat', 'busy');
    this.world = new World({
      start: ({ step }) => (this.waking = step),
      hello: (m) => this.hello(m),
      news: (n) => this.news(n),
      moment: ({ time, numbers, air }) => this.person?.soft?.moment(time, numbers.subarray(0, 12 * this.person.count), air),
      refused: (m) => this.refused(m),
      stopped: (m) => {
        console.error(m.whole || m.text || m);
        this.status(`${this.name} cannot move any more. Load the page again.`, 'wrong');
      },
      cost: ({ ms }) => (this.cost = ms),
      timing: ({ took, files }) => (Object.assign((this.took ||= {}), took), (this.files ||= files)),
      there: () => {},
    });
    this.scene = await Scene.create($('view'));
    this.scene.device.lost.then((l) => l.reason !== 'destroyed' && sorry('The graphics card has stopped', 'Load the page again to go on.', true));
    this.scene.camera.left = () => this.refresh();
    this.makeRoom();
    this.scene.camera.up = this.scene.camera.upTo;
    this.touch = new Touch(this.scene, {
      say: (m) => this.send(m),
      thing: (hit, x, y) => this.choices(hit, x, y),
      floor: (at) => (this.learnt(), this.world.say({ do: 'walk', at })),
      away: () => this.shut(),
      walks: () => this.state === 'walking',
    });
    let last = performance.now();
    const picture = (now) => {
      requestAnimationFrame(picture);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (this.home && !this.hold) this.draw(dt);
    };
    requestAnimationFrame(picture); // the home is there before anybody is in it
    await this.begin().catch((e) => {
      if (!this.home) throw e;
      console.error(e);
      this.status(`${this.name} could not be shown: ${e.message}. The ${this.set.home} is open all the same.`, 'wrong');
    });
  }

  // the home and whoever is at home, both at once; the world starts behind them
  async begin(file = null) {
    const { set, scene } = this,
      turn = (this.turn = (this.turn || 0) + 1),
      { home, who } = set;
    this.doing = null;
    this.asleep = false;
    this.moves = null;
    this.stand = null;
    this.world.clear();
    const person = file ? null : this.fetchPerson(who, home);
    person?.catch(() => {});
    // the picture comes first; only where there are processors to spare the world starts beside it
    const wake = () => this.world.start({ name: who, file, home }),
      spare = navigator.hardwareConcurrency > 4;
    if (spare) wake();
    if (this.home?.plan.name !== home || !this.home) {
      this.home = null;
      const made = await scene.enter(home, (n, all) => this.status(`Opening the ${home}, ${Math.round((100 * n) / all)} %`, 'busy'));
      if (turn !== this.turn) return;
      made.plan.name = home;
      this.home = made;
      made.on('part', ({ thing, part, to }) => this.moved(thing, part, to));
      this.daylight(set.light, true);
      $('view').classList.add('there');
    }
    if (!spare) wake();
    if (person) {
      const { file: data, about, shape } = await person;
      if (turn !== this.turn) return;
      await this.show(data, about, turn, shape);
      if (turn !== this.turn) return;
      if (!this.world.shown) {
        this.stand = Float32Array.from(about.stand[home]);
        this.person.soft?.moment(-1, this.stand); // before the first moment of the world
      }
    } else this.file = file;
    if (!this.world.awake) this.status(`${this.name} is waking up. Look around meanwhile.`, 'busy');
    else if (!this.doing) this.greet();
    this.refresh();
    this.ready();
  }

  // for whoever waits from outside: 'picture' when the home and somebody can be seen, 'world' when that somebody moves
  ready() {
    this.rest();
    document.documentElement.dataset.ready = this.here !== this.turn ? (this.home ? 'home' : '') : this.world.awake ? 'world' : 'picture';
  }

  // nobody lives on while nobody can see it: in a hidden page, or before the first picture of them
  rest() {
    this.world.rest(document.hidden || this.here !== this.turn);
  }

  async fetchPerson(who) {
    if (!PUBLIC.test(who)) throw Error('nobody of that name');
    const get = async (path) => {
      const r = await fetch(new URL(path, import.meta.url));
      if (!r.ok) throw Error(`${path} could not be loaded (${r.status})`);
      return r;
    };
    const data = (path) => get(path).then((r) => r.arrayBuffer()),
      about = get(`people/${who}.json`).then((r) => r.json()),
      shape = about.then((a) => (a.shape ? data(`people/${who}.shape`) : null));
    const [file, a, s] = await Promise.all([data(`people/${who}.glb`), about, shape]);
    return { file, about: a, shape: s };
  }

  async show(file, about, turn, shape) {
    const person = await Person.create(this.scene.device, this.scene.options, file, about, shape);
    if (turn !== this.turn) return person.destroy();
    this.person?.destroy();
    this.person = this.scene.person = person;
    this.here = turn;
    this.scene.furnish();
    const { set } = this;
    person.drawing.look({ iris: set.iris, ...(set.tone === null ? {} : { tone: set.tone }) });
    if (set.hair) this.dye(set.hair);
    this.feel({});
    if (set.who !== 'own') this.soften(person, set.who);
  }

  // Soft parts come a little after the picture: without them somebody can be seen just as well. What NeuralBody has to work out about a body
  // needs SciPy and is made with the site, so somebody from a file of one's own has none
  soften(person, who) {
    person.soft = new Soft(who, person.mesh, times(this.set.soft), {
      ready: ({ files }) => {
        this.more = files;
        if (this.world.awake) navigator.serviceWorker?.controller || this.store(); // else that follows when the world is there
        if (this.shown === 'body') this.refresh();
      },
      none: ({ text }) => (console.warn('without soft parts:', text), person.soft?.end(), (person.soft = null)),
    });
  }

  // 0 firm to 1 soft; in the middle as NeuralBody has it for this body
  flesh(soft) {
    this.set.soft = soft;
    this.person?.soft?.firm(times(soft));
    this.keep();
  }

  breathe(much) {
    this.set.breath = much;
    this.world.say({ do: 'breathe', much });
    this.keep();
  }

  async hello(m) {
    this.moves = m.moves;
    this.missing = new Set(m.missing.map(([thing, what]) => `${thing} ${what}`)); // uses without a movement
    const { file, turn } = this;
    if (file) {
      this.file = null;
      try {
        await this.show(file, m, turn);
      } catch (e) {
        return this.refused({ text: e.message });
      }
    } else this.person?.know({ bones: m.bones, roles: m.roles });
    this.world.say({ do: 'live', on: this.set.live });
    this.world.say({ do: 'day', evening: this.set.light === 'evening' });
    if (this.set.breath !== 1) this.world.say({ do: 'breathe', much: this.set.breath });
    this.eye = null; // it may not have heard yet where the visitor is
    this.ready();
    if (!this.doing && this.here === this.turn) this.greet();
    this.refresh();
    navigator.serviceWorker?.controller || this.store();
  }

  // the hint stays until somebody has done something here for the first time, and never comes back
  greet() {
    if (this.set.known) return this.status('');
    const tap = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
    this.status(`${tap} a thing, or take ${this.name} by the hand.`);
    this.hint = true;
  }

  learnt() {
    if (this.set.known) return;
    this.set.known = true;
    this.keep();
    if (this.hint) this.status('');
  }

  refused({ text }) {
    if (this.set.who !== 'own') return this.status(`${this.name} could not wake up: ${text}. Load the page again.`, 'wrong');
    this.status(`This file cannot be used: ${text}`, 'wrong');
    this.set.own = null;
    this.set.who = 'alex';
    this.file = null;
    setTimeout(() => this.change(), 3500);
  }

  // ---- a picture ----
  draw(dt) {
    const { world, person, home, scene } = this,
      now = world.pose(dt) || this.stand;
    if (now && person) {
      person.pose(now, dt, this.asleep, world.shown || 0);
      const n = 12 * person.count,
        holds = world.awake ? world.holds : null;
      if (this.held && this.held !== holds) home.carry(this.held, null);
      if (holds) home.carry(holds, Array.from(now.subarray(n, n + 12)));
      this.held = scene.held = holds;
    }
    scene.draw(dt);
    this.glance(dt);
  }

  // whoever is close is looked at
  glance(dt) {
    this.since = (this.since || 0) + dt;
    if (this.since < 0.5) return;
    this.since = 0;
    const { eye } = this.scene.seen,
      at = this.scene.camera.outside ? null : eye.map((v) => Math.round(v * 100) / 100),
      key = String(at);
    if (key === this.eye) return;
    this.eye = key;
    this.world.say({ do: 'look', at });
  }

  // ---- news of the world ----
  news(n) {
    const { home } = this;
    if (n.t === 'doing') {
      const was = this.doing?.name;
      this.doing = n.phase ? n : null;
      this.watch(n);
      if (was !== n.name) this.mark();
      this.report();
    } else if (n.t === 'act') home?.phase(n.thing, n.what, n.phase);
    else if (n.t === 'part') home?.set(n.thing, n.part, n.to, n.seconds ? { seconds: n.seconds } : {});
    else if (n.t === 'asleep') this.asleep = n.on;
    else if (n.t === 'breath') {
      this.breaths = n;
      $('breaths')?.put(n);
    } else if (n.t === 'note') this.status(`${n.text}.`, '', 5);
    else if (n.t === 'wrong') console.warn('the world did not accept something:', n.text);
    else if (n.t === 'state') {
      this.state = n.state;
      this.scene.low = FLOOR.includes(n.state);
      this.report();
    }
  }

  // the camera looks for a place from which one sees what is done here, and goes there while somebody still sits down
  watch({ phase, thing, what }) {
    const { scene } = this,
      use = thing && this.home?.things[thing]?.uses.find((u) => u.do === what);
    scene.stays = ['in', 'loop', 'once'].includes(phase) ? `${thing} ${what}` : null;
    scene.spot = use && (phase === 'in' || phase === 'once') ? using(use) : null;
    scene.lies = use?.lie && (phase === 'in' || phase === 'loop') ? use : null;
  }

  nameOf(thing) {
    return (thing && this.home?.things[thing]?.name) || '';
  }

  // one line that says what is happening
  report() {
    this.describe();
    this.told = !!this.doing || BODY[this.state] !== undefined;
  }

  describe() {
    const { doing: d, state } = this;
    const body = BODY[state];
    if (body) return this.status(body, '', 0, false);
    if (!d) return this.told ? this.status('') : null; // a hint that is there stays
    const thing = this.nameOf(d.thing).toLowerCase();
    if (d.phase === 'play') return this.status(this.moves?.find((m) => m.name === d.name)?.label || d.name, '', 0, true);
    if (d.phase === 'go') return this.status(thing ? `On the way to the ${thing}` : 'On the way', '', 0, true);
    if (d.phase === 'out') return this.status(d.label, '', 0, false);
    return this.status(d.label, '', 0, true);
  }

  // kind: '', 'busy' or 'wrong'; stop: with a button to end it; seconds: after that it goes away by itself
  status(text, kind = '', seconds = 0, stop = false) {
    clearTimeout(this.quiet);
    this.hint = false;
    $('line').hidden = !text;
    $('line').className = kind;
    if ($('line-text').textContent !== text) $('line-text').textContent = text;
    $('line-stop').hidden = !stop;
    if (seconds) this.quiet = setTimeout(() => this.status(''), seconds * 1000);
  }

  send(m) {
    if (!this.world.awake && ['take', 'push', 'touch'].includes(m.do)) return;
    if (['take', 'push'].includes(m.do)) this.learnt();
    this.world.say(m);
  }

  // a push without a swipe: away from the visitor or to one side, wherever the floor is free
  push(force) {
    const { person, scene } = this,
      [x, , z] = scene.seen.ahead,
      at = person?.joint('chest');
    if (at)
      this.send({
        do: 'push',
        bone: person.roles.chest,
        at,
        way: [
          [x, 0, z],
          [z, 0, -x],
          [-z, 0, x],
        ],
        force,
      });
  }

  // ---- what can be set ----
  // somebody else, or another home
  change() {
    this.begin(this.set.who === 'own' ? this.set.own.data : null).catch((e) => {
      console.error(e);
      this.status(`That could not be loaded: ${e.message}`, 'wrong');
    });
  }

  meet(who) {
    if (who === this.set.who) return;
    this.set.who = who;
    this.set.tone = null;
    this.keep();
    this.change();
  }

  async bring(file) {
    if (!/\.glb$/i.test(file.name)) return this.status('That is no .glb file.', 'wrong', 5);
    const data = await file.arrayBuffer();
    Object.assign(this.set, { own: { label: file.name.replace(/\.glb$/i, '').slice(0, 14) || 'Own', data }, who: 'own', tone: null });
    this.status(`Reading ${file.name}`, 'busy');
    this.change();
  }

  look(more) {
    Object.assign(this.set, more);
    this.person?.drawing.look(more);
    this.keep();
  }

  dye(colour) {
    this.set.hair = colour;
    const hair = this.person?.drawing.hair;
    if (hair) hair.look({ colour: colour || this.person.mesh.hair.colour || null });
    this.keep();
  }

  feel(more) {
    Object.assign(this.set, more);
    const { blood, sweat, wet, cold } = this.set;
    this.person?.show({ blood, sweat, wet, cold });
  }

  use(thing, what) {
    this.shut();
    this.learnt();
    this.world.say({ do: 'use', thing, what });
    if (!this.world.awake) this.status(`${this.name} does it as soon as everything is ready.`, 'busy');
  }

  play(m) {
    if (m.thing) return this.use(m.thing, m.what);
    const { loop, speed, blend } = this.set;
    this.world.say({ do: 'play', name: m.name, loop, speed, blend });
  }

  pace(more) {
    Object.assign(this.set, more);
    const { loop, speed, blend } = this.set;
    this.world.say({ do: 'pace', loop, speed, blend });
    this.keep();
  }

  live(on) {
    this.set.live = on;
    this.world.say({ do: 'live', on });
    this.keep();
  }

  daylight(v, first = false) {
    this.set.light = v;
    this.home?.evening(v === 'evening', !first || v === 'evening');
    document.documentElement.dataset.light = v;
    document.querySelector('meta[name=theme-color]').content = v === 'evening' ? '#1d2023' : '#f3f4f5';
    this.world.say({ do: 'day', evening: v === 'evening' });
    this.keep();
  }

  move(home) {
    if (home === this.set.home) return;
    this.set.home = home;
    this.keep();
    this.shut();
    this.change();
  }

  room() {
    return this.home.roomOf(this.person?.middle || [this.home.plan.start[0], 1, this.home.plan.start[1]]);
  }

  moved(thing, part, to) {
    this.world.say({ do: 'part', thing, part, to });
    document.querySelector(`[data-lamp="${thing}"]`)?.put(to > 0.5);
  }

  // ---- a thing was tapped ----
  choices(hit, x, y) {
    const t = this.home.things[hit.thing],
      part = hit.part && t.parts.find((p) => p.id === hit.part),
      rows = [];
    if (part && part.labels) {
      const on = this.home.at(t.id, part.id) > 0.5;
      rows.push([part.labels[on ? 1 : 0], () => (this.shut(), this.home.use(t.id, part.id))]);
    }
    for (const u of t.uses) if (!this.missing?.has(`${t.id} ${u.do}`)) rows.push([u.label, () => this.use(t.id, u.do)]);
    if (!rows.length) return this.status(t.name, '', 2.5);
    const box = $('choices');
    $('choices-title').textContent = part?.name || t.name;
    $('choices-list').replaceChildren(...rows.map(([text, onclick]) => el('button', { type: 'button', textContent: text, onclick })));
    box.hidden = false;
    const { offsetWidth: w, offsetHeight: h } = box,
      edge = 14,
      right = innerWidth > 700 ? innerWidth - 112 : innerWidth - edge,
      low = innerWidth > 700 ? innerHeight - edge : innerHeight - 78;
    box.style.left = `${Math.max(edge, Math.min(right - w, x + 14))}px`;
    box.style.top = `${Math.max(edge, Math.min(low - h, y - 30))}px`;
    box.style.transformOrigin = 'left top';
  }

  shut() {
    $('choices').hidden = true;
  }

  // ---- the sheets ----
  sheet(name) {
    this.shut();
    const same = this.shown === name;
    this.shown = same ? null : name;
    for (const b of document.querySelectorAll('#bar button')) b.setAttribute('aria-expanded', String(b.dataset.sheet === this.shown));
    $('sheet').hidden = !this.shown;
    document.documentElement.toggleAttribute('data-open', !!this.shown);
    this.fill();
    if (this.shown) $('sheet-title').focus({ preventScroll: true });
    this.makeRoom();
  }

  fill() {
    if (!this.shown) return;
    const [title, ...inside] = SHEETS[this.shown](this);
    $('sheet-title').textContent = title;
    $('sheet-inside').replaceChildren(...inside.filter(Boolean));
    $('sheet-inside').scrollTop = 0;
  }

  // something behind the open sheet has changed
  refresh() {
    if (!this.shown) return;
    const inside = $('sheet-inside'),
      at = inside.scrollTop;
    this.fill();
    inside.scrollTop = at;
  }

  mark() {
    for (const b of document.querySelectorAll('[data-move]')) b.setAttribute('aria-current', String(b.dataset.move === this.doing?.name));
  }

  // the figure stands in the middle of what the sheet leaves free
  makeRoom() {
    const { camera } = this.scene || {};
    if (!camera) return;
    const wide = innerWidth > 700;
    camera.asideTo = this.shown && wide ? Math.min(0.42, 440 / innerWidth) : 0;
    camera.upTo = wide ? 0.07 : this.shown ? 0.27 : 0.16; // above the bar and the line, or above a sheet from below
  }

  // ---- the next visit ----
  store() {
    const w = navigator.serviceWorker;
    if (!w || !window.isSecureContext) return;
    w.register(new URL('./sw.js', import.meta.url))
      .then(() => w.ready)
      .then((r) =>
        r.active.postMessage({
          keep: performance
            .getEntriesByType('resource')
            .map((e) => e.name)
            .concat(this.files || [], this.more || [], location.href.split(/[?#]/)[0]), // each worker has a list of its own
        }),
      )
      .catch((e) => console.warn('the next visit will load everything again:', e.message));
  }
}

function sorry(title, text, again = false) {
  const box = document.querySelector('main#sorry');
  box.querySelector('h1').textContent = title;
  box.querySelector('p').textContent = text;
  box.querySelector('button').hidden = !again;
  box.querySelector('button').onclick = () => location.reload();
  box.hidden = false;
  for (const id of ['bar', 'line', 'sheet', 'choices']) $(id).hidden = true;
}

const studio = (window.studio = new Studio());
document.documentElement.dataset.light = studio.set.light;
for (const b of document.querySelectorAll('#bar button')) b.onclick = () => studio.sheet(b.dataset.sheet);
$('sheet-shut').onclick = () => {
  const from = document.querySelector(`#bar [data-sheet="${studio.shown}"]`);
  studio.sheet(studio.shown);
  from?.focus();
};
$('line-stop').onclick = () => studio.world.say({ do: 'stop' });
addEventListener('keydown', () => (document.documentElement.dataset.keys = ''), true);
addEventListener('pointerdown', () => delete document.documentElement.dataset.keys, true);
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('choices').hidden) return (studio.shut(), $('view').focus());
  if (studio.shown) $('sheet-shut').click();
});
addEventListener('resize', () => (studio.shut(), studio.makeRoom()));
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  if (e.dataTransfer.files[0]) studio.bring(e.dataTransfer.files[0]);
});
document.addEventListener('visibilitychange', () => studio.world && studio.rest());

studio.open().catch((e) => {
  console.error(e);
  studio.world?.rest(true);
  if (e.message === 'no webgpu')
    sorry(
      'This browser cannot show the studio',
      'It needs WebGPU, which draws on the graphics card. Current versions of Chrome, Edge and Safari have it: on an iPad or iPhone from version 26 of the system on, on a Mac and on Windows in any browser that is up to date.',
    );
  else sorry('The studio could not be opened', `${e.message}. Check the connection and try again.`, true);
});
