// NeuralStudio: somebody lives here. This file knows what is set and what is happening; the picture is in scene.js, the world in world.js,
// fingers in touch.js, the sheets in sheets.js.
import { el, sorry } from './controls.js';
import { file, module, need } from './files.js';
import { about, at, load } from './parts.js';
import { Scene } from './scene.js';
import { SHEETS } from './sheets.js';
import { swipe } from './swipe.js';
import { Touch } from './touch.js';
import { World, standing } from './world.js';

const $ = (id) => document.getElementById(id),
  NAMES = { alex: 'Alex', sam: 'Sam' },
  PUBLIC = /^[a-z]+$/,
  PERSON = new URL('./person.js', import.meta.url).href,
  CLOTHES = new URL('./clothes.js', import.meta.url).href,
  FLOOR = ['falling', 'lying', 'getting up'], // somebody is on the floor, or soon
  // what the start offers: its room, the sheets it needs, the first of them open at once, and whether somebody finds something to do alone
  PLACES = {
    creator: { room: 'studio', sheets: ['character', 'body', 'movement'], open: true },
    clothing: { room: 'studio', sheets: ['clothes', 'character', 'movement'], open: true },
    flat: { room: null, sheets: ['character', 'body', 'clothes', 'movement', 'home'], lives: true },
  },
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
      wear: '', // an outfit over the suit
      underwear: null, // { colour, grow } as `look` of NeuralShaders takes it, for what stays covered under an outfit; null: the fabric of the suit
      tone: null,
      blood: 0,
      sweat: 0,
      wet: 0,
      cold: 0,
      soft: 0.5,
      muscles: 1, // as in life; up to 2
      breath: 1,
      loop: true,
      speed: 1,
      blend: 0.8,
      search: '',
      known: false,
    };
    for (const k of ['who', 'home', 'light', 'live', 'iris', 'hair', 'wear', 'soft', 'muscles', 'breath', 'loop', 'speed', 'blend', 'known'])
      if (typeof kept[k] === typeof this.set[k]) this.set[k] = kept[k];
    if (!(this.set.who in NAMES)) this.set.who = 'alex';
    if (!['flat', 'cabin'].includes(this.set.home)) this.set.home = 'flat';
    this.place = null; // one of PLACES, as soon as one is chosen
    this.doing = null;
    this.moves = null;
    this.hint = false;
  }

  // the room somebody is in now
  get where() {
    return PLACES[this.place].room || this.set.home;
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
  // One of the three things to do. The first one also opens everything behind it; later only the room changes. Without a name it is the start again:
  // nothing is drawn there, and whoever is in the room waits
  async go(place) {
    this.out = !(place in PLACES);
    if (this.shown) this.sheet(this.shown);
    this.shut();
    if (this.out) {
      delete document.documentElement.dataset.place;
      return this.rest();
    }
    const { sheets, open } = PLACES[place],
      before = this.place && this.where;
    this.place = document.documentElement.dataset.place = place;
    for (const b of document.querySelectorAll('#bar button')) {
      b.hidden = !sheets.includes(b.dataset.sheet);
      b.style.order = sheets.indexOf(b.dataset.sheet);
    }
    if (open && innerWidth > 700) this.sheet(sheets[0]);
    if (!before) return (this.opening = this.open());
    this.rest();
    await this.opening;
    if (before !== this.where) this.change();
    else this.world.say({ do: 'live', on: this.lives });
  }

  get lives() {
    return !!PLACES[this.place].lives && this.set.live;
  }

  async open() {
    this.status(`Opening the ${this.where}`, 'busy');
    this.world = new World({
      start: ({ step }) => (this.waking = step),
      hello: (m) => this.hello(m),
      news: (n) => this.news(n),
      moment: ({ time, numbers, air, values, helps, holds }) => {
        const { present: person, home } = this,
          bones = 12 * person?.count;
        person?.flesh?.moment({
          time,
          bones: numbers.subarray(0, bones),
          air,
          helps,
          values: values && this.added(values),
          water: home?.water(),
          arms: !this.touch.grip?.taken, // not while a visitor moves them
          // where it is at this moment; what `home` shows is a little behind
          holds: home?.inHands?.filter((it) => it.name === holds).map((it) => ({ ...it, matrix: numbers.subarray(bones, bones + 12) })),
        });
      },
      refused: (m) => this.refused(m),
      stopped: (m) => {
        console.error(m.whole || m.text);
        this.fail(this.world.awake ? `${this.name} cannot move any more` : `${this.name} could not wake up: ${m.text}`);
      },
      silent: () =>
        this.fail(
          `${this.name} is still not awake: ${this.waking === 'character' ? 'this device needs long for it' : 'a file has not come for a minute'}`,
        ),
      cost: ({ ms }) => (this.cost = ms),
      timing: ({ took, files }) => (Object.assign((this.took ||= {}), took), (this.files ||= files)),
      there: () => {},
    });
    this.scene = await Scene.create($('view'));
    this.scene.device.lost.then((l) => l.reason !== 'destroyed' && sorry('The graphics card has stopped', 'Load the page again to go on.', true));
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
      if (this.home && !this.hold && !this.out) this.draw(dt);
    };
    requestAnimationFrame(picture); // the home is there before anybody is in it
    await this.begin().catch((e) => {
      if (!this.home) throw e;
      console.error(e);
      this.ready();
      this.fail(`${this.name} could not be shown: ${e.message}. The ${this.where} is open all the same`);
    });
  }

  // the home and whoever is at home, both at once; the world starts behind them
  async begin(file = null) {
    const { set, scene } = this,
      turn = (this.turn = (this.turn || 0) + 1),
      { who } = set,
      home = this.where;
    this.doing = null;
    this.trouble = this.waking = '';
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
      if (!scene.camera.left) {
        // the first home, and with it the eye
        scene.camera.left = () => this.refresh();
        this.makeRoom();
        scene.camera.up = scene.camera.upTo;
      }
      if (turn !== this.turn) return;
      made.plan.name = home;
      this.home = made;
      made.on('part', ({ thing, part, to }) => this.moved(thing, part, to));
      this.daylight(set.light, true);
      $('view').classList.add('there');
    }
    if (!spare) wake();
    if (person) {
      const { file: data, about, given } = await person;
      if (turn !== this.turn) return;
      await this.show(data, about, turn, given);
      if (turn !== this.turn) return;
      if (!this.world.shown) {
        this.stand = standing(about.pose, this.home.plan.start);
      }
    } else this.file = file;
    if (this.trouble) this.fail(this.trouble);
    else if (!this.world.awake) this.status(`${this.name} is waking up. Look around meanwhile.`, 'busy');
    else if (!this.doing) this.greet();
    this.refresh();
    this.ready();
  }

  // While somebody else is coming, the one from before is still in the picture, but the world already speaks of the new one
  get present() {
    return this.here === this.turn ? this.person : null;
  }

  // for whoever waits from outside: 'picture' when the home and somebody can be seen, 'world' when that somebody moves
  ready() {
    this.rest();
    document.documentElement.dataset.ready = this.here !== this.turn ? (this.home ? 'home' : '') : this.world.awake ? 'world' : 'picture';
  }

  // nobody lives on while nobody can see it: in a hidden page, or before the first picture of them
  rest() {
    this.world?.rest(document.hidden || this.out || this.here !== this.turn);
  }

  async fetchPerson(who) {
    if (!PUBLIC.test(who)) throw Error('nobody of that name');
    module(PERSON).catch(() => {}); // it is needed soon; `show` tells if something is wrong with it
    const { filesOf } = await load('NeuralShaders', 'people'); // what somebody is made of is said there, for every page of the series
    const [{ file: data, given }, about] = await Promise.all([
      filesOf(who, need), // without all but the .glb somebody is drawn with less, and without the shape only after some seconds
      need(at('NeuralCharacterEngine', `examples/${who}.prepared.json`)).then((text) => JSON.parse(new TextDecoder().decode(text))),
    ]);
    return { file: data, about, given };
  }

  async show(file, about, turn, given) {
    const { Person } = await module(PERSON),
      person = await Person.create(this.scene.device, this.scene.options, file, about, given);
    if (turn !== this.turn) return person.destroy();
    this.person?.destroy();
    this.person = this.scene.person = person;
    this.here = turn;
    this.scene.furnish();
    const { set } = this;
    person.drawing.look({ iris: set.iris, tone: set.tone, hair: set.hair, underwear: set.underwear });
    this.feel({});
    if (set.who === 'own') return;
    this.soften(person, set.who);
    this.dress(person, set.who, file);
  }

  // Soft parts come a little after the picture: without them somebody can be seen just as well. NeuralBody has worked them out beforehand for Alex
  // and Sam, so somebody from a file of one's own has none
  async soften(person, who) {
    try {
      const { createFlesh } = await load('NeuralBody', 'flesh'),
        { points, normals, faces } = person.mesh,
        file = at('NeuralBody', `flesh/${who}.flesh`),
        flesh = await createFlesh({
          character: file,
          points,
          normals,
          faces,
          names: person.names,
          softness: times(this.set.soft),
          muscles: this.set.muscles,
        });
      if (this.person !== person) return flesh.end();
      person.flesh = flesh;
      this.scene.furnish();
      const { files } = await about('NeuralBody');
      this.more = [file, ...files.worker.map((f) => at('NeuralBody', f))]; // what its worker has loaded
      if (this.stand && !this.world.shown) flesh.moment({ time: -1, bones: this.stand }); // before the first moment of the world
      if (this.shown === 'body') this.refresh();
    } catch (e) {
      console.warn('without soft parts:', e.message);
    }
  }

  // Clothes come after the picture too. They are sewn for the bodies of Alex and Sam
  async dress(person, who, glb) {
    try {
      const { Clothes } = await module(CLOTHES),
        clothes = await Clothes.open(this.scene, person, who, glb);
      if (this.person !== person) return clothes.destroy();
      person.clothes = clothes;
      this.scene.furnish();
      if (this.shown === 'clothes') this.refresh();
      if (clothes.has(this.set.wear)) await this.wear(this.set.wear); // else the wish waits for somebody whom it was sewn for
    } catch (e) {
      console.warn('without clothes:', e.message);
    }
  }

  // id of an outfit, or '' for the suit alone
  async wear(id) {
    const { person, name } = this,
      { clothes } = person;
    this.set.wear = id;
    this.keep();
    if (id) this.status(`${name} is getting changed`, 'busy');
    try {
      if (!(await clothes.wear(id))) return;
      person.drawing.look({ underwear: this.set.underwear || clothes.beneath });
      this.status('');
      if (this.shown === 'clothes') this.refresh();
    } catch (e) {
      if (this.person !== person) return; // somebody else has come meanwhile
      console.error(e);
      this.set.wear = clothes.wardrobe.worn || '';
      this.status(`These clothes could not be put on: ${e.message}`, 'wrong', 6);
      this.refresh();
    }
  }

  // 0 firm to 1 soft; in the middle as NeuralBody has it for this body
  flesh(soft) {
    this.set.soft = soft;
    if (this.person?.flesh) this.person.flesh.softness = times(soft);
    this.keep();
  }

  // how far muscles show. The device may have no time for them; what is wished stays the same
  muscles(much) {
    this.set.muscles = much;
    if (this.person?.flesh) this.person.flesh.muscles = much;
    this.keep();
  }

  breathe(much) {
    this.set.breath = much;
    this.world.say({ do: 'breathe', much });
    this.keep();
  }

  async hello(m) {
    this.trouble = '';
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
    } else this.present?.know({ bones: m.bones, roles: m.roles });
    this.world.say({ do: 'live', on: this.lives });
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
    this.status(this.place === 'flat' ? `${tap} a thing, or take ${this.name} by the hand.` : `Drag beside ${this.name} to look round.`, 'hint');
    this.hint = true;
  }

  learnt() {
    if (this.set.known) return;
    this.set.known = true;
    this.keep();
    if (this.hint) this.status('');
  }

  refused({ text }) {
    if (this.set.who !== 'own') return this.fail(`${this.name} could not wake up: ${text}`);
    this.status(`This file cannot be used: ${text}`, 'wrong');
    this.set.own = null;
    this.set.who = 'alex';
    this.file = null;
    setTimeout(() => this.change(), 3500);
  }

  // Somebody cannot be there, or not move: that stays in the line, also if the home is ready only after it
  fail(text) {
    this.trouble = text;
    this.status(`${text}.`, 'wrong', 0, 'Try again');
  }

  // ---- a picture ----
  draw(dt) {
    const { world, present: person, home, scene } = this,
      now = world.pose(dt) || this.stand;
    if (now && person) {
      person.pose(now, this.asleep, world.shown || 0);
      const n = 12 * person.count,
        holds = world.awake ? world.holds : null;
      if (this.held && this.held !== holds) home.carry(this.held, null);
      if (holds) home.carry(holds, now.subarray(n, n + 12), world.open);
      this.held = holds;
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
      this.scene.camera?.watch(n.thing, n.what, n.phase);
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
    if (d.phase === 'play') return this.status(this.moves?.find((m) => m.name === d.name)?.label || d.name, '', 0, 'Stop');
    if (d.phase === 'go') return this.status(thing ? `On the way to the ${thing}` : 'On the way', '', 0, 'Stop');
    if (d.phase === 'out') return this.status(d.label, '', 0, false);
    return this.status(d.label, '', 0, 'Stop');
  }

  // kind: '', 'busy' or 'wrong'; stop: with a button to end it; seconds: after that it goes away by itself
  status(text, kind = '', seconds = 0, button = '') {
    clearTimeout(this.quiet);
    this.hint = false;
    $('line').hidden = !text;
    $('line').className = kind;
    if ($('line-text').textContent !== text) $('line-text').textContent = text;
    $('line-stop').hidden = !button;
    $('line-stop').textContent = button;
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

  feel(more) {
    Object.assign(this.set, more);
    const { blood, sweat, wet, cold } = this.set;
    if (!this.person?.flesh) this.person?.show({ blood, sweat, wet, cold }); // else it comes with the next moments
  }

  // what the sliders add to what the body does by itself, zone by zone
  added(values) {
    const sum = (k) => values[k].map((v) => Math.min(1, v + this.set[k]));
    return { blood: sum('blood'), sweat: sum('sweat'), wet: sum('wet'), cold: sum('cold') };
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
    const place = $('sheet-inside');
    place.replaceChildren(...inside.filter(Boolean));
    const picked = place.querySelector('.picks :checked')?.parentElement; // may lie far down in a long list
    place.scrollTop = picked ? picked.offsetTop - place.clientHeight / 2 : 0;
    const rail = picked?.closest('.tiles'); // on a phone they stand in one row
    if (rail) rail.scrollLeft = picked.offsetLeft - (rail.clientWidth - picked.clientWidth) / 2;
  }

  // something behind the open sheet has changed
  refresh() {
    if (!this.shown) return;
    const inside = $('sheet-inside'),
      at = inside.scrollTop,
      along = inside.querySelector('.tiles')?.scrollLeft,
      held = document.activeElement.closest('.picks');
    this.fill();
    inside.scrollTop = at;
    if (along !== undefined && inside.querySelector('.tiles')) inside.querySelector('.tiles').scrollLeft = along;
    if (held) inside.querySelector('.picks :checked')?.focus({ preventScroll: true });
    this.makeRoom(); // it may be higher now
  }

  mark() {
    for (const b of document.querySelectorAll('[data-move]')) b.setAttribute('aria-current', String(b.dataset.move === this.doing?.name));
  }

  // the figure stands in the middle of what the sheet leaves free
  makeRoom() {
    const { camera } = this.scene || {};
    if (!camera) return;
    const wide = innerWidth > 700,
      covered = 1 - $('sheet').offsetTop / innerHeight; // by a sheet from below, with the bar
    camera.asideTo = this.shown && wide ? Math.min(0.42, 440 / innerWidth) : 0;
    camera.upTo = wide ? 0.07 : this.shown ? covered - 0.1 : 0.16; // above the bar and the line, or above the sheet
  }

  // ---- the next visit ----
  store() {
    const w = navigator.serviceWorker;
    if (!w || !window.isSecureContext) return;
    w.register(new URL('../sw.js', import.meta.url))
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

const studio = (window.studio = new Studio());
document.documentElement.dataset.light = studio.set.light;
for (const b of document.querySelectorAll('#bar button')) b.onclick = () => studio.sheet(b.dataset.sheet);
$('sheet-shut').onclick = () => {
  const from = document.querySelector(`#bar [data-sheet="${studio.shown}"]`);
  studio.sheet(studio.shown);
  from?.focus();
};
swipe($('sheet'), document.querySelector('#sheet header'), () => innerWidth <= 700, () => $('sheet-shut').click());
$('line-stop').onclick = () => (studio.trouble ? location.reload() : studio.world.say({ do: 'stop' }));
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

// a program of one's own can stand behind one of the ways: { creator: address, clothing: address }, only from python -m neuralstudio
file(new URL('../programs.json', import.meta.url).href)
  .then((data) => {
    const programs = data ? JSON.parse(new TextDecoder().decode(data)) : {};
    for (const [name, address] of Object.entries(programs)) {
      const way = document.querySelector(`#places a[data-way="${name}"]`);
      if (way && /^https?:/.test(address)) way.href = address;
    }
  })
  .catch((e) => console.warn('without programs of your own:', e.message));

// the start is made of plain links, so the address says where somebody is, and the way back is the browser's own
const chosen = () => studio.go(location.hash.slice(1));
addEventListener('hashchange', chosen);
export const open = () =>
  chosen().catch((e) => {
    studio.world?.rest(true);
    throw e;
  });
