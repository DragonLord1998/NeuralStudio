// The built site in a real browser, served as GitHub Pages does it: plain files, packed text, under /NeuralStudio/.
//
//   python tools/build_site.py && npm install playwright && npx playwright install chromium
//   node tests/page.js [folder of the site] [folder for pictures]
//
//   CHROMIUM  a browser of your own instead of the one Playwright brings
const fs = require('node:fs'),
  http = require('node:http'),
  path = require('node:path'),
  zlib = require('node:zlib'),
  { chromium } = require(process.env.PLAYWRIGHT || 'playwright');

const site = path.resolve(process.argv[2] || path.join(__dirname, '..', 'site')),
  pictures = process.argv[3],
  UNDER = '/NeuralStudio/',
  KINDS = {
    html: 'text/html',
    js: 'text/javascript',
    mjs: 'text/javascript',
    css: 'text/css',
    json: 'application/json',
    svg: 'image/svg+xml',
    webp: 'image/webp',
    wasm: 'application/wasm',
  };

const sent = { bytes: 0, files: [] };
const server = http.createServer((ask, answer) => {
  const name = decodeURIComponent(ask.url.split('?')[0]),
    file = path.join(site, name.slice(UNDER.length) || 'index.html');
  if (!name.startsWith(UNDER) || !file.startsWith(site) || !fs.existsSync(file) || fs.statSync(file).isDirectory())
    return answer.writeHead(404).end();
  const kind = KINDS[path.extname(file).slice(1)],
    text = kind && !kind.startsWith('image/webp'),
    data = text ? zlib.gzipSync(fs.readFileSync(file)) : fs.readFileSync(file);
  sent.bytes += data.length;
  sent.files.push(name);
  answer.writeHead(200, {
    'Content-Type': kind || 'application/octet-stream',
    'Cache-Control': 'max-age=600',
    ...(text ? { 'Content-Encoding': 'gzip' } : {}),
  });
  answer.end(data);
});

let good = 0,
  bad = 0;
const check = (name, ok, more = '') => {
  ok ? good++ : bad++;
  console.log(`${ok ? 'ok ' : 'NOT'} ${name}${more === '' ? '' : `  ${more}`}`);
};
const wait = (ms) => new Promise((f) => setTimeout(f, ms));

(async () => {
  await new Promise((f) => server.listen(0, '127.0.0.1', f));
  const address = `http://127.0.0.1:${server.address().port}${UNDER}`,
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM || undefined,
      headless: true,
      args: ['--headless=new', '--no-sandbox', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan'],
    }),
    context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, hasTouch: true }),
    page = await context.newPage(),
    wrong = [];
  const listen = (p) => {
    p.on('pageerror', (e) => wrong.push(e.message));
    p.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/instance count of 0/.test(m.text()) && wrong.push(m.text()));
  };
  listen(page);
  const look = async (name) => pictures && (await page.screenshot({ path: path.join(pictures, `${name}.png`) })),
    ready = (what, long) => page.waitForFunction((w) => [w, 'world'].includes(document.documentElement.dataset.ready), what, { timeout: long }),
    line = () => page.evaluate(() => (document.getElementById('line').hidden ? '' : document.getElementById('line-text').textContent)),
    until = (f, arg, long = 40000) =>
      page.waitForFunction(f, arg, { timeout: long }).then(
        () => true,
        () => false,
      );

  // ---- the first visit ----
  let began = Date.now();
  await page.goto(address);
  await ready('picture', 60000);
  check('the flat and the character are there', true, `${((Date.now() - began) / 1000).toFixed(1)} s`);
  check('meanwhile it says what is happening', /waking up/.test(await line()) || (await page.evaluate(() => studio.world.awake)), await line());
  await ready('world', 90000).catch(async (e) => {
    console.log('it says:', await line(), wrong);
    throw e;
  });
  check(
    'the world has begun',
    true,
    `${((Date.now() - began) / 1000).toFixed(1)} s, ${(sent.bytes / 1e6).toFixed(1)} MB in ${sent.files.length} files`,
  );
  check('it says what one can do', /by the hand/.test(await line()));
  await page.evaluate(() => {
    studio.live(false);
    window.spot = (p) => {
      // where a place of the room is on the screen
      const v = studio.scene.seen,
        d = p.map((x, i) => x - v.eye[i]),
        dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0),
        z = dot(d, v.ahead);
      return [((dot(d, v.right) / z / v.high / v.aspect + 1) / 2) * innerWidth, ((1 - dot(d, v.above) / z / v.high) / 2) * innerHeight];
    };
  });
  await wait(1200);
  await look('start');

  // ---- under the skin ----
  check('soft parts come by themselves', await until(() => studio.person.soft?.skins.length > 1, null, 20000));
  await wait(2500);
  const hangs = await page.evaluate(async () => {
    const { person } = studio,
      reach = () => person.by.reduce((m, v) => Math.max(m, Math.abs(v)), 0),
      seen = [];
    for (let k = 0; k < 20; k++) (seen.push(reach()), await new Promise(requestAnimationFrame));
    return { reach: 1000 * seen[0], quiver: 1000 * (Math.max(...seen) - Math.min(...seen)), ms: person.soft.ms };
  });
  check(
    'they hang a little and are calm while standing',
    hangs.reach > 5 && hangs.reach < 40 && hangs.quiver < 1,
    `${hangs.reach.toFixed(0)} mm, ${hangs.quiver.toFixed(2)} mm up and down, ${hangs.ms.toFixed(1)} ms in the worker`,
  );
  const figure = await page.evaluate(() => [studio.person.joint('head'), studio.person.joint('foot_l')].map(spot));
  check(
    'the whole figure is in the picture',
    figure.every(([x, y]) => x > 100 && x < 1266 && y > 40 && y < 990),
    figure.map((p) => p.map(Math.round)).join('  '),
  );

  // ---- the five places ----
  for (const name of ['character', 'body', 'clothes', 'movement', 'home']) {
    await page.click(`[data-sheet=${name}]`);
    const got = await page.evaluate(() => {
      const small = [...document.querySelectorAll('#sheet button, #sheet label, #sheet summary, #sheet input[type=range], #bar button')]
        .filter((e) => e.offsetParent && !e.closest('.slider label') && !e.matches('.slider label') && e.type !== 'file')
        .filter((e) => e.getBoundingClientRect().height < 43.5)
        .map((e) => e.textContent.trim().slice(0, 30));
      const nameless = [...document.querySelectorAll('#sheet input, #sheet button')].filter(
        (e) => !(e.labels?.length || e.getAttribute('aria-label') || e.textContent.trim() || e.hidden),
      );
      return { title: document.getElementById('sheet-title').textContent, small, nameless: nameless.length, focus: document.activeElement.id };
    });
    check(
      `${name}: opens, large enough for fingers, everything has a name`,
      got.title.toLowerCase() === name && !got.small.length && !got.nameless && got.focus === 'sheet-title',
      got.small.join(', '),
    );
    await wait(500);
    await look(`sheet-${name}`);
    if (name !== 'body') continue;
    check(
      'the breath can be read',
      await until(() => /^\d+ breaths a minute, \d\.\d litres each$/.test(document.getElementById('breaths').textContent)),
    );
    const reach = () => page.evaluate(() => 1000 * studio.person.by.reduce((m, v) => Math.max(m, Math.abs(v)), 0)),
      before = await reach();
    await page.getByLabel('Softness').fill('1');
    await wait(1500);
    const after = await reach();
    check('softer parts hang lower', after > before + 3, `${before.toFixed(0)}, then ${after.toFixed(0)} mm`);
    await page.getByLabel('Softness').fill('0.5');
  }
  await page.keyboard.press('Escape');
  check('Escape closes the sheet', await page.evaluate(() => document.getElementById('sheet').hidden));

  const twice = sent.files.filter((f, i) => sent.files.indexOf(f) !== i);
  check('nothing is loaded twice', !twice.length, [...new Set(twice)].join(' '));

  // ---- things are used ----
  await page.evaluate(() => studio.use('sofa', 'sit'));
  check('walks to the sofa', await until(() => studio.state === 'walking'), await line());
  check('sits', await until(() => studio.doing?.phase === 'loop'), await line());
  await wait(2500);
  check('on the sofa', await page.evaluate(() => studio.person.joint('hips')[1] < 0.75 && studio.person.joint('hips')[0] < -2));
  await look('sofa');
  await page.click('#line-stop');
  check('gets up when asked', await until(() => studio.state === 'standing' && !studio.doing, null, 20000));

  // ---- the floor, the hand, a push ----
  const { at, goal } = await page.evaluate(async () => {
    const { scene, touch, person } = studio;
    Object.assign(scene.camera, { pitch: 0.7, far: 4 });
    scene.camera.mine();
    await new Promise((f) => setTimeout(f, 1500));
    const me = person.joint('hips');
    for (let y = innerHeight * 0.85; y > 0; y -= 25)
      for (let x = innerWidth * 0.2; x < innerWidth * 0.85; x += 25) {
        const way = scene.camera.constructor.ray(scene.seen, ...touch.where({ clientX: x, clientY: y })),
          hit = scene.home.pick(scene.seen.eye, way),
          far = hit && Math.hypot(hit.at[0] - me[0], hit.at[2] - me[2]),
          free = document.elementFromPoint(x, y) === scene.canvas && !person.pick(scene.seen.eye, way);
        if (free && hit?.kind === 'room' && hit.at[1] < 0.05 && far > 1 && far < 2.5) return { at: [x, y], goal: hit.at };
      }
    return { at: [0, 0], goal: [0, 0, 0] };
  });
  await page.mouse.click(...at);
  check(
    'a tap on the floor: goes there',
    await until((g) => Math.hypot(studio.person.joint('hips')[0] - g[0], studio.person.joint('hips')[2] - g[2]) < 0.6, goal, 20000),
    await page.evaluate(() => `${studio.state}, ${studio.touch.thing?.thing} at ${studio.touch.thing?.at.map((v) => v.toFixed(2))}`),
  );
  await until(() => studio.state === 'standing' && !studio.doing, null, 15000);
  await page.evaluate(() => studio.world.say({ do: 'walk', at: [1.2, 0.6] })); // where there is room all round
  await until(() => Math.hypot(studio.person.joint('hips')[0] - 1.2, studio.person.joint('hips')[2] - 0.6) < 0.2, null, 20000);
  await until(() => studio.state === 'standing' && !studio.doing, null, 15000);
  await page.evaluate(() => {
    const { camera } = studio.scene;
    camera.mine();
    Object.assign(camera, { far: 3, ...camera.choose(studio.person.sights(), studio.person.front), near: Infinity });
  });
  await wait(1500);
  const hand = await page.evaluate(() => spot(studio.person.joint('hand_l').map((v, i) => v + (studio.person.joint('index_1_l')[i] - v) * 0.6)));
  await page.mouse.move(...hand);
  await page.mouse.down();
  for (let i = 1; i <= 20; i++) await (page.mouse.move(hand[0] + 7 * i, hand[1] - 3 * i), wait(50));
  check('by the hand', await until(() => studio.state === 'led', null, 4000), await line());
  await page.mouse.up();
  check('let go, it stands again', await until(() => studio.state === 'standing', null, 15000));
  const chest = await page.evaluate(() => spot(studio.person.joint('chest')));
  await page.mouse.move(...chest);
  await page.mouse.down();
  await page.mouse.move(chest[0] + 80, chest[1], { steps: 2 });
  await page.mouse.move(chest[0] + 190, chest[1], { steps: 2 });
  await page.mouse.up();
  check('a swipe pushes', await until(() => ['balancing', 'stepping', 'falling'].includes(studio.state), null, 4000));
  check('and it finds its feet again', await until(() => studio.state === 'standing', null, 40000));

  // somebody who walks is hard to hit: a press close beside is enough, and it comes along by the hand and forgets where it was going
  const ring = () => page.evaluate(() => getComputedStyle(studio.scene.canvas).outlineStyle);
  check('no frame round the picture after a press', (await ring()) === 'none');
  await page.evaluate(() => studio.use('basin', 'wash'));
  await until(() => studio.state === 'walking');
  await wait(900);
  const missed = await page.evaluate(() => {
    const { scene, touch, person } = studio,
      [x, y] = spot(person.joint('chest')),
      way = (a, b) => scene.camera.constructor.ray(scene.seen, ...touch.where({ clientX: a, clientY: b }));
    for (let far = 4; far < 200; far += 2)
      for (const side of [-1, 1]) if (!person.pick(scene.seen.eye, way(x + side * far, y))) return [x + side * (far + 5), y];
  });
  await page.mouse.move(...missed);
  await page.mouse.down();
  const got = await page.evaluate(() => !!studio.touch.grip);
  for (let i = 1; i <= 16; i++) await (page.mouse.move(missed[0] + 6 * i, missed[1] - 2 * i), wait(50));
  check('a press close beside somebody who walks', got && (await until(() => studio.state === 'led', null, 4000)), `${got} ${await line()}`);
  await page.mouse.up();
  await until(() => studio.state === 'standing', null, 15000);
  await wait(2500);
  check('it has forgotten where it was going', await page.evaluate(() => studio.state === 'standing' && !studio.doing));
  await page.keyboard.press('ArrowLeft');
  check('with the keys there is a frame', (await ring()) === 'solid');

  // ---- a fall ----
  // in every picture of it: are head and chest in sight, and how high is the eye?
  await page.evaluate(() => {
    const { camera } = studio.scene,
      view = camera.view.bind(camera);
    window.falls = [];
    camera.view = (...a) => {
      const seen = view(...a);
      if (studio.scene.low) {
        const most = ['head', 'chest'].map((role) => [studio.person.joint(role), 1]);
        falls.push([camera.shows(seen.eye, most, [...camera.boxes, ...camera.doors]) === 1 && !camera.outsideOf(seen, most), seen.eye[1]]);
      }
      return seen;
    };
  });
  await page.click('[data-sheet=movement]');
  await page.click('button:has-text("Hard")');
  check('the button in the sheet pushes too', await until(() => ['balancing', 'stepping', 'falling'].includes(studio.state), null, 4000));
  await page.keyboard.press('Escape');
  let floor = 0;
  if (await until(() => studio.state === 'lying', null, 6000)) {
    const down = Date.now();
    await wait(1500);
    const [x, y] = await page.evaluate(() => spot(studio.person.joint('hips')));
    check('whoever lies on the floor is in the picture', x > 60 && x < 1306 && y > 40 && y < 990, `${Math.round(x)},${Math.round(y)}`);
    await look('floor');
    await until(() => studio.state !== 'lying', null, 15000);
    floor = (Date.now() - down) / 1000;
  }
  check('up again', (await until(() => studio.state === 'standing', null, 40000)) && floor < 7, `${floor.toFixed(1)} s on the floor`);
  const [sight, first, low, many] = await page.evaluate(() => {
    const high = falls.map((f) => f[1]);
    return [falls.filter((f) => f[0]).length / falls.length, high[0], high.toSorted((a, b) => a - b)[Math.floor(high.length / 20)], high.length];
  });
  check(
    'head and chest were in sight, from above',
    !many || (sight > 0.9 && low > 1),
    `${(100 * sight).toFixed(0)} % of ${many} pictures, eye above ${low?.toFixed(2)} m, ${first?.toFixed(2)} m when it began`,
  );

  // ---- a thing, the light, a movement ----
  await page.evaluate(() => studio.choices({ thing: 'lamp_hall' in studio.home.things ? 'lamp_hall' : 'floor_lamp', part: 'light' }, 400, 500));
  check('a thing offers what can be done with it', await page.evaluate(() => document.querySelectorAll('#choices button').length > 0));
  await page.keyboard.press('Escape');
  await page.click('[data-sheet=home]');
  await page.click('label:has-text("Evening")');
  check(
    'evening: the page goes dark with the flat',
    await page.evaluate(() => document.documentElement.dataset.light === 'evening' && studio.home.state.day === 0),
  );
  await wait(2500);
  await look('evening');
  await page.click('[data-sheet=movement]');
  await page.fill('.search', 'wave');
  await page.click('[data-move=wave]');
  check('a movement from the list', await until(() => studio.state === 'playing', null, 8000), await line());
  await look('movement');
  await page.click('[data-sheet=movement]');

  // ---- other sizes ----
  for (const [w, h] of [
    [820, 1180],
    [390, 844],
    [844, 390],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await page.click('[data-sheet=character]');
    await wait(900);
    const out = await page.evaluate(() =>
      ['bar', 'sheet']
        .map((id) => document.getElementById(id).getBoundingClientRect())
        .every((b) => b.left >= 0 && b.top >= -0.5 && b.right <= innerWidth + 0.5 && b.bottom <= innerHeight + 0.5),
    );
    check(`${w} x ${h}: nothing sticks out`, out);
    await look(`${w}x${h}`);
    await page.click('[data-sheet=character]');
  }
  const speed = await page.evaluate(() => ({
    world: studio.cost,
    card: studio.scene.fit[studio.scene.fit.mode].busy,
    scale: studio.scene.fit.scale,
  }));
  console.log(
    `     one moment of the world ${speed.world.toFixed(1)} ms, a picture ${speed.card.toFixed(0)} ms at ${Math.round(speed.scale * 100)} % of its size`,
  );

  // ---- the next visit ----
  await until(() => navigator.serviceWorker.controller, null, 15000);
  await wait(4000);
  await page.close();
  sent.bytes = 0;
  sent.files = [];
  const again = await context.newPage();
  listen(again);
  began = Date.now();
  await again.goto(address);
  await again.waitForFunction(() => document.documentElement.dataset.ready === 'world', null, { timeout: 90000 });
  check(
    'the second visit loads almost nothing',
    sent.bytes < 1e6,
    `${((Date.now() - began) / 1000).toFixed(1)} s, ${(sent.bytes / 1e6).toFixed(2)} MB: ${sent.files.join(' ').slice(0, 300)}`,
  );
  await context.setOffline(true);
  await again.reload();
  check(
    'and it opens without a connection',
    await again
      .waitForFunction(() => document.documentElement.dataset.ready === 'world', null, { timeout: 90000 })
      .then(
        () => true,
        () => false,
      ),
  );
  check('no errors on the way', !wrong.length, wrong.join(' | ').slice(0, 600));
  await browser.close();
  server.close();
  console.log(`${good} of ${good + bad} checks`);
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
