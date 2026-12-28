// Fingers on the picture, in the sizes of a tablet and a phone: the browser gets touches as from its screen, two at once as well, and may do with
// them what it does with a finger, such as scrolling or making the page larger.
//
//   node tests/touch.js [folder of the site] [folder for pictures]
const path = require('node:path'),
  { chromium } = require(process.env.PLAYWRIGHT || 'playwright'),
  { ARGS, serve } = require('./server.js');

const site = path.resolve(process.argv[2] || path.join(__dirname, '..', 'site')),
  pictures = process.argv[3],
  SIZES = [
    [1180, 820],
    [820, 1180],
    [390, 844],
  ],
  LOW = [844, 340]; // a phone on its side, with the bar of its browser: only the panels

let good = 0,
  bad = 0;
const check = (name, ok, more = '') => {
  ok ? good++ : bad++;
  console.log(`${ok ? 'ok ' : 'NOT'} ${name}${more === '' ? '' : `  ${more}`}`);
};
const wait = (ms) => new Promise((f) => setTimeout(f, ms));

async function visit(browser, address, [width, height]) {
  const size = `${width} x ${height}`,
    context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }),
    page = await context.newPage(),
    wrong = [];
  page.on('pageerror', (e) => wrong.push(e.message));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/instance count of 0/.test(m.text()) && wrong.push(m.text()));
  const screen = await context.newCDPSession(page),
    say = (name, ok, more) => check(`${size}: ${name}`, ok, more),
    look = async (name) => pictures && (await page.screenshot({ path: path.join(pictures, `${width}-${name}.png`) })),
    line = () => page.evaluate(() => (document.getElementById('line').hidden ? '' : document.getElementById('line-text').textContent)),
    until = (f, arg, long = 30000) =>
      page.waitForFunction(f, arg, { timeout: long }).then(
        () => true,
        () => false,
      ),
    fingers = (type, points) => screen.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) }),
    tap = async ([x, y]) => {
      await fingers('touchStart', [[x, y]]);
      await wait(60);
      await fingers('touchEnd', []);
    },
    press = async (what) => {
      const b = await page.locator(what).first().boundingBox();
      await tap([b.x + b.width / 2, b.y + b.height / 2]);
    },
    // ways: for each finger from where to where
    slide = async (ways, { steps = 12, pause = 25, lift = true } = {}) => {
      const at = (k) => ways.map(([a, b]) => a.map((v, i) => v + ((b[i] - v) * k) / steps));
      await fingers('touchStart', at(0));
      for (let k = 1; k <= steps; k++) (await wait(pause), await fingers('touchMove', at(k)));
      if (lift) await fingers('touchEnd', []);
    },
    stands = () => until(() => studio.state === 'standing' && !studio.doing, null, 40000),
    // until the eye rests and no longer turns after somebody: a place that is measured while it does is somewhere else when the finger comes down
    rest = () =>
      page.evaluate(async () => {
        const picture = () => new Promise(requestAnimationFrame);
        for (let k = 0, from = []; k < 60; k++) {
          const { eye, ahead } = studio.scene.seen,
            now = [...eye, ...ahead];
          if (Math.hypot(...now.map((v, i) => v - from[i])) < 0.005) return;
          from = now;
          for (let n = 0; n < 10; n++) await picture();
        }
      }),
    whole = () => page.evaluate(() => [scrollX, scrollY, visualViewport.scale, document.documentElement.scrollWidth - innerWidth]);

  // ---- the start ----
  await page.goto(address);
  const ways = await page
    .waitForFunction(() => {
      const all = [...document.querySelectorAll('#places a')];
      if (!all.every((a) => a.querySelector('img')?.naturalWidth)) return null;
      const boxes = all.map((a) => a.getBoundingClientRect()),
        words = all.flatMap((a) => [...a.children].slice(1)).map((e) => e.getBoundingClientRect());
      return {
        fits: boxes.every((b) => b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight) && words.every((b) => b.bottom <= innerHeight),
        rows: new Set(boxes.map((b) => Math.round(b.top))).size,
        used: (boxes[2].bottom - boxes[0].top) / innerHeight,
      };
    }, null, { timeout: 20000 })
    .then((w) => w.jsonValue())
    .catch(() => null);
  say(
    'the start shows a picture of each part and fills the page',
    ways?.fits && ways.rows === (height > width ? 3 : 1) && ways.used > 0.55,
    ways ? `${ways.rows} rows, ${Math.round(100 * ways.used)} % of the height` : 'not all pictures came',
  );
  await look('places');

  await page.goto(`${address}#flat`);
  if (!(await until(() => document.documentElement.dataset.ready === 'world', null, 120000))) return say('it opens', false, await line());
  await page.evaluate(() => {
    studio.live(false);
    window.spot = (p) => {
      const v = studio.scene.seen,
        d = p.map((x, i) => x - v.eye[i]),
        dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0),
        z = dot(d, v.ahead);
      return [((dot(d, v.right) / z / v.high / v.aspect + 1) / 2) * innerWidth, ((1 - dot(d, v.above) / z / v.high) / 2) * innerHeight];
    };
    const met = (x, y) => {
      const { scene, touch } = studio;
      return scene.home.pick(scene.seen.eye, scene.camera.constructor.ray(scene.seen, ...touch.where({ clientX: x, clientY: y })));
    };
    // a free place of the picture beside the figure where good(hit, far, y) holds, and still does a little later: the eye may come along only then.
    // hit: of the home, far: metres to the figure along the floor
    window.place = async (good) => {
      for (let k = 0; k < 10; k++) {
        const p = free(good);
        await new Promise((f) => setTimeout(f, p ? 700 : 0));
        if (!p || met(...p.at)?.thing === p.hit.thing) return p;
      }
      return null;
    };
    const free = (good) => {
      const { scene, touch, person } = studio,
        me = person.joint('hips');
      for (let y = innerHeight * 0.88; y > 60; y -= 12)
        for (let x = 24; x < innerWidth - 24; x += 12) {
          if (document.elementFromPoint(x, y) !== scene.canvas) continue;
          const way = scene.camera.constructor.ray(scene.seen, ...touch.where({ clientX: x, clientY: y })),
            hit = scene.home.pick(scene.seen.eye, way);
          if (!hit || person.pick(scene.seen.eye, way, { beside: 0.05 })) continue;
          if (good(hit, Math.hypot(hit.at[0] - me[0], hit.at[2] - me[2]), y)) return { at: [x, y], hit: { thing: hit.thing, where: [...hit.at] } };
        }
      return null;
    };
  });
  await stands();
  await rest();
  await look('start');
  if (height < 420) return (await panels(), await context.close());
  const sight = await page.evaluate(() => {
    const at = ['head', 'foot_l', 'foot_r'].map((r) => spot(studio.person.joint(r))),
      b = document.getElementById('bar').getBoundingClientRect(),
      [right, low] = b.left > innerWidth / 2 ? [b.left, innerHeight] : [innerWidth, b.top];
    return [at.every(([x, y]) => x > 0 && x < right && y > 0 && y < low), at.map((p) => p.map(Math.round).join(',')).join(' ')];
  });
  say('head and feet are in the free part of the picture', ...sight);

  // ---- the view ----
  const eye = () => page.evaluate(() => ['yaw', 'pitch', 'now'].map((k) => studio.scene.camera[k])),
    wall = await page.evaluate(() => place((hit, far, y) => y < innerHeight * 0.45)),
    before = await eye();
  if (!wall) say('there is a place beside the figure', false);
  else {
    const [x, y] = wall.at,
      side = x < width / 2 ? 1 : -1;
    await slide([[wall.at, [x + side * width * 0.25, y + 60]]]);
    await wait(400);
    const turned = await eye(),
      [round, up] = [0, 1].map((i) => turned[i] - before[i]);
    say('one finger turns the view', Math.abs(round) > 0.2, `by ${round.toFixed(2)}, up or down ${up.toFixed(2)}`);
    const zoom = async (from, to) => {
      const [cx, cy] = [width * 0.45, height * 0.4],
        [, , far] = await eye();
      await slide([-1, 1].map((s) => [from, to].map((d) => [cx + s * d, cy])));
      await rest();
      return (await eye())[2] / far;
    };
    const near = await zoom(40, 110),
      away = await zoom(110, 40);
    say('two fingers come closer and go away again', near < 0.85 && away > 1.15, `${near.toFixed(2)} and ${away.toFixed(2)} times as far`);
    say('nobody was moved by that', await page.evaluate(() => studio.state === 'standing'));
  }
  const [sx, sy, scale, wide] = await whole();
  say('the page itself stays where it is', !sx && !sy && scale === 1 && wide <= 0, `scrolled ${sx},${sy}, ${scale} times as large, ${wide} too wide`);

  // ---- the floor and a thing ----
  const floor = await page.evaluate(() => place((hit, far) => hit.kind === 'room' && hit.at[1] < 0.05 && far > 0.7 && far < 2.5));
  if (floor) {
    await tap(floor.at);
    const there = await until(
      ([x, , z]) => Math.hypot(studio.person.joint('hips')[0] - x, studio.person.joint('hips')[2] - z) < 0.6,
      floor.hit.where,
      20000,
    );
    say('a tap on the floor: goes there', there, await line());
  } else say('floor to tap on is in sight', false);
  await stands();
  await rest();
  const thing = await page.evaluate(() =>
    place(
      (hit) =>
        hit.thing !== 'room' && hit.kind !== 'rug' && studio.home.things[hit.thing]?.uses.some((u) => !studio.missing.has(`${hit.thing} ${u.do}`)),
    ),
  );
  if (thing) {
    await tap(thing.at);
    const there = await until(() => !document.getElementById('choices').hidden, null, 4000);
    await wait(400);
    const [inside, low, names] = await page.evaluate(() => {
      const b = document.getElementById('choices').getBoundingClientRect(),
        bar = document.getElementById('bar').getBoundingClientRect(),
        all = [...document.querySelectorAll('#choices button')];
      return [
        b.left >= 0 &&
          b.top >= 0 &&
          b.right <= innerWidth &&
          b.bottom <= innerHeight &&
          (b.right <= bar.left || b.bottom <= bar.top || b.top >= bar.bottom),
        all.filter((e) => e.getBoundingClientRect().height < 43.5).length,
        `the finger met ${studio.touch.thing?.thing}, ${document.getElementById('choices-title').textContent}: ${all.map((e) => e.textContent).join(', ')}`,
      ];
    });
    say(`a tap on a thing (${thing.hit.thing}) offers what can be done`, there && inside && !low, `${names}; ${low} lower than a fingertip`);
    await look('choices');
    if (there) await press('#choices-list button:last-child');
    say('and one more tap begins it', await until(() => studio.doing || studio.state === 'walking', null, 8000), await line());
    await wait(1500);
    await look('does');
    await page.evaluate(() => studio.world.say({ do: 'stop' }));
    await stands();
  } else say('a thing to tap on is in sight', false);

  // ---- by the hand, and a push ----
  await page.evaluate(() => studio.world.say({ do: 'walk', at: [1.2, 0.6] })); // where there is room all round
  await until(() => Math.hypot(studio.person.joint('hips')[0] - 1.2, studio.person.joint('hips')[2] - 0.6) < 0.25, null, 25000);
  await stands();
  await page.evaluate(() => {
    const { camera } = studio.scene,
      { points, front } = camera.figure(false);
    camera.mine();
    Object.assign(camera, { far: 3, ...camera.choose(points(), front), near: Infinity });
  });
  await rest();
  const hand = await page.evaluate(() => spot(studio.person.joint('hand_l').map((v, i) => v + (studio.person.joint('index_1_l')[i] - v) * 0.6))),
    inwards = (x) => (x < width / 2 ? 1 : -1);
  await look('hand');
  await slide([[hand, [hand[0] + inwards(hand[0]) * Math.min(150, width * 0.3), hand[1] - 50]]], { steps: 20, pause: 50, lift: false });
  say('by the hand', await until(() => studio.state === 'led', null, 4000), `${await line()}, ${await page.evaluate(() => studio.state)}`);
  await look('led');
  await fingers('touchEnd', []);
  say('let go, it stands again', await stands());
  await rest();
  const chest = await page.evaluate(() => spot(studio.person.joint('chest')));
  await slide([[chest, [chest[0] + 170 * inwards(chest[0]), chest[1]]]], { steps: 6, pause: 12 });
  const pushed = await until(() => ['balancing', 'stepping', 'falling'].includes(studio.state), null, 4000);
  say('a swipe pushes', pushed, await page.evaluate(() => studio.state));
  say('and it finds its feet again', await until(() => studio.state === 'standing', null, 40000));

  await panels();
  await context.close();

  // ---- the five places ----
  async function panels() {
    const low = [],
      under = [];
    for (const name of ['character', 'body', 'clothes', 'movement', 'home']) {
      if (name === 'clothes' && (await until(() => studio.person?.clothes)))
        await page.evaluate(() => {
          // as if NeuralCloth had many
          const { wardrobe } = studio.person.clothes,
            { picture } = wardrobe,
            made = (i) => ({ id: `o${i}`, name: `Outfit ${i}`, group: i < 9 ? 'Dresses' : 'Tops and trousers', picture });
          window.own = [wardrobe.outfits, studio.set.wear];
          [wardrobe.outfits, studio.set.wear] = [Array.from({ length: 15 }, (_, i) => made(i)), 'o13'];
        });
      await press(`[data-sheet=${name}]`);
      const open = await until((n) => studio.shown === n && !document.getElementById('sheet').hidden, name, 4000);
      await wait(500);
      const seen = await page.evaluate(() => {
        const b = document.getElementById('sheet').getBoundingClientRect(),
          high = (e) => e.getBoundingClientRect().height;
        return {
          // the line, also with something long in it, beside the panel and what else lies on the picture
          under: ['hint', 'busy'].flatMap((kind) => {
            studio.status('On the way to the armchair in the living room', kind);
            const l = document.getElementById('line').getBoundingClientRect(),
              over = ['sheet', 'bar', 'back'].filter((id) => {
                const o = document.getElementById(id).getBoundingClientRect();
                return l.width && l.left < o.right && l.right > o.left && l.top < o.bottom && l.bottom > o.top;
              });
            return l.left < 0 || l.right > innerWidth ? [...over, 'edge'] : over;
          }),
          out: b.left < 0 || b.top < -0.5 || b.right > innerWidth + 0.5 || b.bottom > innerHeight + 0.5,
          low: [...document.querySelectorAll('#sheet :is(button, input[type=range], .toggle, .choice label, .picks label, .swatches label)')]
            .filter((e) => high(e) && high(e) < 43.5)
            .map(
              (e) =>
                `${e.tagName.toLowerCase()} "${(e.textContent || e.getAttribute('aria-label') || e.type).trim().slice(0, 20)}" ${Math.round(high(e))}`,
            ),
        };
      });
      if (!open || seen.out) say(`${name} opens and fits`, false);
      low.push(...seen.low.map((t) => `${name}: ${t}`));
      under.push(...seen.under.map((t) => `${name}: ${t}`));
      await page.evaluate(() => studio.status(''));
      await look(name);
      if (name === 'clothes') {
        const place = page.locator('#sheet-inside'),
          list = () =>
            place.evaluate((e) => {
              const all = [...e.querySelectorAll('.picks label')],
                { top, bottom } = e.getBoundingClientRect(),
                seen = (label) => {
                  const l = label.getBoundingClientRect();
                  return l.top > top - 1 && l.bottom < bottom + 1 && l.left > -1 && l.right < innerWidth + 1;
                },
                picked = all.findIndex((label) => label.control.checked);
              return {
                names: all.length,
                heads: [...e.querySelectorAll('.picks h3')].map((h) => h.textContent).join(),
                picked: all[picked]?.textContent,
                shown: seen(all[picked]),
                first: seen(all[0]),
                rail: e.querySelector('.tiles').scrollWidth > e.querySelector('.tiles').clientWidth + 1,
                longer: Math.max(...[e, e.querySelector('.tiles')].flatMap((x) => [x.scrollHeight - x.clientHeight, x.scrollWidth - x.clientWidth])),
              };
            }),
          far = await list(),
          b = await place.boundingBox(),
          x = b.x + b.width / 2;
        say('fifteen outfits stand in their groups', far.names === 16 && far.heads === 'Dresses,Tops and trousers', `${far.names - 1} in ${far.heads}`);
        say('the one that is worn is marked, and in sight', far.picked === 'Outfit 13' && far.shown, far.picked);
        say('on a phone they stand in one row, else one below the other', far.rail === width <= 700);
        for (let k = 0; k < 12 && !(await list()).first; k++) {
          const middle = b.y + b.height / 3,
            way = far.rail
              ? [
                  [b.x + 40, middle],
                  [b.x + b.width - 30, middle],
                ]
              : [
                  [x, b.y + 30],
                  [x, b.y + b.height - 20],
                ];
          await slide([way], { steps: 6 });
          await wait(400);
        }
        say(
          'a finger brings the first one into sight',
          (await list()).first,
          far.longer > 0 ? `${Math.round(far.longer)} points longer than the panel` : 'all fit',
        );
        await page.evaluate(() => ([studio.person.clothes.wardrobe.outfits, studio.set.wear] = window.own));
      }
      await press('#sheet-shut');
      if (!(await until(() => document.getElementById('sheet').hidden, null, 4000))) say(`${name} can be closed`, false);
    }
    say('all in the panels is as high as a fingertip, 44 points', !low.length, `${low.length}: ${[...new Set(low)].slice(0, 12).join(' | ')}`);
    say('the line stands where the picture is free, whatever is open', !under.length, under.join(', '));

    // ---- the figure beside or above a panel, and a finger that pushes it away ----
    await stands();
    await press('[data-sheet=clothes]');
    await wait(1500);
    await rest();
    const [free, where] = await page.evaluate(() => {
      const at = ['head', 'foot_l', 'foot_r'].map((r) => spot(studio.person.joint(r))),
        b = document.getElementById('sheet').getBoundingClientRect(),
        [right, low] = innerWidth > 700 ? [b.left, innerHeight] : [innerWidth, b.top];
      return [at.every(([x, y]) => x > 0 && x < right && y > 0 && y < low), at.map((p) => p.map(Math.round).join(',')).join(' ')];
    });
    say('head and feet stay in what an open panel leaves free', free, where);
    await look('beside');
    const head = await page.locator('#sheet header').boundingBox(),
      from = [head.x + head.width * 0.4, head.y + head.height / 2],
      push = async (far) => {
        await slide([[from, width > 700 ? [from[0] + far, from[1]] : [from[0], from[1] + far]]], { pause: 40 });
        await wait(400);
        return page.evaluate(() => [document.getElementById('sheet').hidden, document.getElementById('sheet').style.translate]);
      },
      short = await push(20),
      long = await push(130);
    say('a finger pushes a panel away, and a short push does nothing', !short[0] && !short[1] && long[0], JSON.stringify([short, long]));
    say('two quick taps have not made the page larger', (await whole())[2] === 1);
    say('no errors', !wrong.length, wrong.slice(0, 3).join(' | ').slice(0, 400));
  }
}

(async () => {
  const { address, server } = await serve(site),
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, headless: true, args: ARGS });
  for (const size of process.env.SIZES ? JSON.parse(process.env.SIZES) : [...SIZES, LOW])
    await visit(browser, address, size).catch((e) => check(`${size.join(' x ')}: went through`, false, e.message.slice(0, 300)));
  await browser.close();
  server.close();
  console.log(`${good} of ${good + bad} checks`);
  process.exit(bad ? 1 : 0);
})();
