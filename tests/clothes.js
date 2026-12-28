// What somebody wears, in a real browser: each outfit is put on over the suit, and stays where it belongs while they walk, sit, jump and fall.
//
//   node tests/clothes.js [folder of the site] [folder for pictures] [who] [which outfits, else all: dress,shirt_skirt]
const path = require('node:path'),
  { chromium } = require(process.env.PLAYWRIGHT || 'playwright'),
  { ARGS, serve } = require('./server.js');

const site = path.resolve(process.argv[2] || path.join(__dirname, '..', 'site')),
  pictures = process.argv[3],
  who = process.argv[4] || 'alex',
  only = process.argv[5]?.split(',');

const SLID = 0.2, // metres, the length of a hand
  DRAWN = 0.03,
  SOON = 2; // seconds after which clothes sit right again when somebody stands
let bad = 0;
const check = (name, ok, more = '') => {
  bad += ok ? 0 : 1;
  console.log(`${ok ? 'ok ' : 'NOT'} ${name}${more === '' ? '' : `  ${more}`}`);
};
const wait = (ms) => new Promise((f) => setTimeout(f, ms));

(async () => {
  const { address, server } = await serve(site),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, headless: true, args: ARGS }),
    page = await (await browser.newContext({ viewport: { width: 1366, height: 1024 } })).newPage(),
    wrong = [],
    until = (f, arg, timeout = 40000) =>
      page.waitForFunction(f, arg, { timeout }).then(
        () => true,
        () => false,
      ),
    look = async (name) => pictures && (await page.screenshot({ path: path.join(pictures, `clothes-${who}-${name}.png`) })),
    // from in front, where a dress shows what is wrong with it
    face = async (name) => {
      await page.evaluate(() => {
        const { camera } = studio.scene,
          { points, front } = camera.figure(false);
        camera.mine();
        Object.assign(camera, { far: 3, ...camera.choose(points(), front), near: Infinity });
      });
      await wait(1500);
      await look(name);
    };
  page.on('pageerror', (e) => wrong.push(e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/instance count of 0/.test(m.text()) && wrong.push(m.text()));
  await page.addInitScript((who) => localStorage.setItem('studio', JSON.stringify({ who, live: false })), who);
  await page.goto(`${address}#flat`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'world', null, { timeout: 90000 });

  // Of everybody who comes into the picture: has the suit given way, and do they wear something then? Asked after every picture
  await page.evaluate(() => {
    const { scene } = studio,
      draw = scene.draw,
      note = (person) => {
        const look = person?.drawing.look;
        if (!look) return;
        person.bare = person.turns = 0; // turns: how often it has gone or come back
        person.drawing.look = (given) => {
          if (given?.bare !== undefined) ((person.bare = given.bare), person.turns++);
          return look(given);
        };
      };
    let who = scene.person;
    note(who);
    Object.defineProperty(scene, 'person', { get: () => who, set: (person) => note((who = person)) });
    window.seen = { bare: 0, wrongly: [] }; // pictures
    scene.draw = function (dt) {
      draw.call(this, dt);
      if (!who?.bare) return;
      const { fabric, wardrobe } = who.clothes || {};
      seen.bare++;
      if (!fabric || !wardrobe.worn || (wardrobe.clothes.state.lost && !wardrobe.mending)) seen.wrongly.push(studio.state);
    };
  });
  const covered = async (when) => {
    const bare = await page.evaluate(() => studio.person.bare);
    check(`${when}: the whole suit is drawn`, bare === 0, `bare ${bare}`);
  };

  // pictures a second for some seconds, and at how much of its size
  const pace = (seconds) =>
    page.evaluate(
      (s) =>
        new Promise((done) => {
          let n = 0;
          const began = performance.now(),
            next = () => {
              n++;
              const t = (performance.now() - began) / 1000;
              t < s ? requestAnimationFrame(next) : done({ rate: Math.round(n / t), size: Math.round(100 * studio.scene.screen.fit.scale) });
            };
          requestAnimationFrame(next);
        }),
      seconds,
    );
  // Where the fabric is now, as the graphics card has it. slid: how far threads are from the skin they lay on when they were put on, all but one in
  // twenty; that shows clothes that came off, wherever they hang. drawn: how much longer than cut a piece of thread is at most
  const fabric = (first) =>
    page.evaluate(async (first) => {
      const { person } = studio,
        { wardrobe } = person.clothes,
        { clothes } = wardrobe,
        // the skin first: until the fabric has come back from the graphics card, somebody who walks is somewhere else
        skin = person.drawing.points().slice(),
        d = new Float32Array((await clothes.shown()).buffer),
        many = d.length / 6,
        far = (k, q) => Math.hypot(d[6 * k] - skin[3 * q], d[6 * k + 1] - skin[3 * q + 1], d[6 * k + 2] - skin[3 * q + 2]);
      if (first)
        window.lies = Array.from({ length: many }, (_, k) => {
          let best = 0;
          for (let q = 0; q < skin.length / 3; q++) if (far(k, q) < far(k, best)) best = q;
          return best;
        });
      const slid = lies.map((q, k) => far(k, q)).sort((a, b) => a - b),
        long = (at, step, a, b) => Math.hypot(...[0, 1, 2].map((i) => at[step * a + i] - at[step * b + i]));
      let drawn = 0;
      clothes.faces.forEach((a, k, all) => {
        const b = all[k % 3 === 2 ? k - 2 : k + 1];
        drawn = Math.max(drawn, long(d, 6, a, b) - long(clothes.home, 3, a, b));
      });
      return {
        many,
        slid: slid[Math.floor(0.95 * many)],
        most: slid.at(-1),
        drawn,
        broken: !d.every(Number.isFinite),
        lost: clothes.state.lost,
        mends: wardrobe.mending,
        off: clothes.state.off,
      };
    }, first);
  const right = (f) => !f.broken && !f.lost && f.slid < SLID && f.drawn < DRAWN,
    how = (f) =>
      `${f.many} points, ${(100 * f.slid).toFixed(0)} cm from their place, at most ${(100 * f.most).toFixed(0)}; drawn out by ${(100 * f.drawn).toFixed(1)} cm; off ${f.off.toFixed(2)}${f.lost ? ', lost' : ''}${f.mends ? ', being put right' : ''}`;
  const fits = async (when, first = false) => {
    const f = await fabric(first);
    check(`${when}: the clothes are where they belong`, right(f), how(f));
  };
  // the same for somebody who has just come to stand: how long it takes until they are there
  const settles = async (when) => {
    const began = Date.now(),
      since = () => (Date.now() - began) / 1000;
    let f = await fabric();
    while (!right(f) && since() < 15) (await wait(200), (f = await fabric()));
    const took = since();
    check(
      `${when}: the clothes are soon where they belong`,
      right(f) && took < SOON,
      `${right(f) ? 'after' : 'not even after'} ${took.toFixed(1)} s, ${how(f)}`,
    );
  };

  // without this a picture could show something else than its name says
  const reached = async (state, f) => (await until(f)) || check(`${state} was reached`, false);
  // They jump again and again until they are stopped
  const jumps = async (when, picture) => {
    await page.evaluate(() => studio.play({ name: 'jump' }));
    await reached('jumping', () => studio.doing?.name === 'jump' && studio.state === 'playing');
    await wait(2000);
    await fits(`${when}, jumping`);
    await look(picture);
    await page.evaluate(() => studio.world.say({ do: 'stop' }));
    await reached('standing', () => studio.state === 'standing');
  };

  await page.click('[data-sheet=clothes]');
  check('there are clothes to choose from', await until(() => document.querySelectorAll('#sheet .picks input').length > 1, null, 60000));
  const outfits = (await page.evaluate(() => studio.person.clothes.outfits)).filter(({ id }) => !only || only.includes(id)),
    choose = (name) => page.getByRole('radio', { name, exact: true }).check(),
    stands = () => reached('standing', () => studio.state === 'standing' && !studio.doing),
    // does something with a thing of the home until it is in the middle of it
    does = async (thing, what) => {
      await page.evaluate(([thing, what]) => studio.use(thing, what), [thing, what]);
      await reached(`${what} on ${thing}`, () => studio.doing?.phase === 'loop');
      await wait(2500);
    },
    stops = async () => {
      await page.evaluate(() => studio.world.say({ do: 'stop' }));
      await stands();
    };

  await covered('before anything is put on');

  // ---- every outfit, wherever they go ----
  for (const { id, name } of outfits) {
    if (await page.evaluate(() => studio.shown !== 'clothes')) await page.click('[data-sheet=clothes]');
    const before = await pace(3),
      began = Date.now();
    await choose(name);
    await covered(`${name}, while it is put on`);
    const on = await until((id) => studio.person.clothes.wardrobe.worn === id && studio.person.clothes.fabric, id, 60000);
    check(`${name}: put on`, on, `${((Date.now() - began) / 1000).toFixed(1)} s`);
    if (!on) continue;
    await wait(1500);
    await fits(name, true);
    check(`${name}: the suit gives way`, await until(() => studio.person.bare === 1, null, 5000));
    const turns = await page.evaluate(() => studio.person.turns);
    // ---- tight and loose ----
    const tightness = page.getByRole('slider', { name: 'Tightness' }),
      word = page.locator('#sheet .slider button'),
      girth = {};
    for (const [end, how] of [
      ['max', 'tighter'],
      ['min', 'looser'],
      [null, 'As cut'],
    ]) {
      if (end) await tightness.fill(await tightness.getAttribute(end));
      else await word.click();
      const said = await word.textContent();
      await wait(1500);
      girth[how] = await page.evaluate(async () => {
        // the mean way from the axis of the body to the fabric, between hips and chest
        const { person } = studio,
          d = new Float32Array((await person.clothes.wardrobe.clothes.shown()).buffer),
          [low, high] = ['hips', 'chest'].map((role) => person.joint(role)),
          round = [];
        for (let k = 0; k < d.length; k += 6) {
          const t = (d[k + 1] - low[1]) / (high[1] - low[1]);
          if (t > 0 && t < 1) round.push(Math.hypot(d[k] - low[0] - t * (high[0] - low[0]), d[k + 2] - low[2] - t * (high[2] - low[2])));
        }
        return (1000 * round.reduce((a, b) => a + b)) / round.length;
      });
      await look(`${id}-${how.replace(' ', '-').toLowerCase()}`);
      check(
        `${name}, ${how}: the slider says so, and it is still on`,
        said.includes(how) && (await page.evaluate(() => studio.person.bare)) === 1,
        said,
      );
    }
    check(
      `${name}: tight lies closer than loose`,
      girth.tighter < girth['As cut'] && girth['As cut'] < girth.looser,
      Object.entries(girth)
        .map(([how, mm]) => `${how} ${mm.toFixed(0)} mm`)
        .join(', '),
    );
    await face(id);
    const after = await pace(3);
    check(
      `${name}: the page stays quick enough`,
      after.rate >= Math.min(20, 0.8 * before.rate), // the machine may be busy with other work
      `${before.rate} pictures a second at ${before.size} %, now ${after.rate} at ${after.size} %`,
    );
    await page.keyboard.press('Escape');
    await jumps(name, `${id}-jumps`);
    await settles(`${name}, after the jumps`);
    await face(`${id}-jumped`);
    await does('sofa', 'sit');
    await fits(`${name}, on the sofa`);
    await look(`${id}-sits`);
    await stops();
    await page.click('[data-sheet=movement]');
    await page.click('button:has-text("Hard")');
    await page.keyboard.press('Escape');
    await reached('lying', () => studio.state === 'lying');
    await fits(`${name}, on the floor`);
    await look(`${id}-falls`);
    await stands();
    await settles(`${name}, up again`);
    await face(`${id}-up`);
    await does('bed', 'side');
    await fits(`${name}, in bed`);
    await look(`${id}-bed`);
    await stops();
    await settles(`${name}, out of bed`);
    const { bare, more } = await page.evaluate((turns) => ({ bare: studio.person.bare, more: studio.person.turns - turns }), turns);
    check(`${name}, jumping, sitting, falling and lying down: the suit never comes back`, bare === 1 && !more, `${more} times`);
    await page.evaluate(() => studio.world.say({ do: 'walk', at: [1.2, 0.6] })); // where there is room for the next one
    await until(() => Math.hypot(studio.person.joint('hips')[0] - 1.2, studio.person.joint('hips')[2] - 0.6) < 0.3);
    await stands();
  }

  // ---- wet ----
  await page.evaluate(() => {
    const { drawing } = studio.person,
      tell = drawing.values.bind(drawing);
    window.wet = 0; // the part of the skin that is drawn wet
    drawing.values = (v) => {
      if (v.wet?.length) window.wet = v.wet.filter((w) => w > 0.2).length / v.wet.length;
      tell(v);
    };
  });
  for (const what of ['shower', 'bathe']) {
    await does('bathtub', what);
    const wet = await until(() => window.wet > 0.1, null, 30000);
    check(`${what}: the skin gets wet under clothes too`, wet, `${Math.round(100 * (await page.evaluate(() => window.wet)))} % of it`);
    await look(`wet-${what}`);
    await stops();
  }
  for (const { id, name } of outfits) {
    await page.evaluate((id) => studio.wear(id), id);
    if (!(await until((id) => studio.person.clothes.wardrobe.worn === id, id, 60000))) continue;
    await wait(2500);
    await face(`dry-${id}`);
    await page.evaluate(() => studio.person.clothes.wardrobe.clothes.soak(1));
    await wait(1000);
    await face(`wet-${id}`); // darker, and nothing shows through
  }
  // ---- somebody else, and back ----
  const last = outfits.at(-1).id,
    change = async (to) => {
      await page.evaluate(() => (window.was = studio.person));
      await page.click('[data-sheet=character]');
      await page.click(`#sheet label:has-text("${to}")`);
      const there = await until(() => studio.person !== was && studio.person?.clothes, null, 90000);
      await page.keyboard.press('Escape');
      return there;
    },
    [me, other] = who === 'alex' ? ['Alex', 'Sam'] : ['Sam', 'Alex'];
  await change(other);
  const theirs = await page.evaluate((id) => studio.person.clothes.has(id), last),
    kept = await until((id) => (studio.person.clothes.wardrobe.worn || '') === id, theirs ? last : '', 60000);
  check(`${other} wears the same, or the suit if it was not sewn for them`, kept, theirs ? last : 'the suit');
  await change(me);
  check(`and ${me} has it on again`, await until((id) => studio.person.clothes.wardrobe.worn === id, last, 60000), last);

  await page.click('[data-sheet=clothes]');
  await page.click('#sheet label:has-text("Suit only")');
  check('down to the suit, and no further', await until(() => !studio.person.clothes.fabric && !studio.person.clothes.wardrobe.worn));
  await wait(500);
  await covered('with the suit only');
  await look('suit');
  check('nothing went wrong meanwhile', !wrong.length, wrong.slice(0, 5).join(' | '));

  // ---- something that cannot be put on ----
  for (const worn of ['', last]) {
    await page.evaluate((id) => studio.wear(id), worn);
    await page.evaluate(async () => {
      const { wardrobe } = studio.person.clothes,
        { wear } = wardrobe;
      wardrobe.wear = async () => {
        throw Error('a test');
      };
      await studio.wear(wardrobe.outfits[0].id);
      wardrobe.wear = wear;
    });
    await wait(500);
    if (worn)
      check('after an error the old outfit is still on', await until((id) => studio.set.wear === id && studio.person.bare === 1, worn, 20000));
    else await covered('after an error with nothing on');
  }
  const seen = await page.evaluate(() => window.seen);
  check(
    'in no picture the suit had given way without clothes',
    seen.bare > 0 && !seen.wrongly.length,
    `${seen.bare} pictures, ${seen.wrongly.length} wrong ${[...new Set(seen.wrongly)].join(' ')}`,
  );
  await browser.close();
  server.close();
  process.exit(bad ? 1 : 0);
})();
