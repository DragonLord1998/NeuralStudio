// The built site in a real browser, served as GitHub Pages does it: plain files, packed text, under /NeuralStudio/, and the other parts beside it.
//
//   python tools/build_site.py && npm install playwright && npx playwright install chromium
//   node tests/page.js [folder of the site] [folder for pictures]
//
//   CHROMIUM  a browser of your own instead of the one Playwright brings
const fs = require('node:fs'),
  path = require('node:path'),
  { chromium } = require(process.env.PLAYWRIGHT || 'playwright'),
  { ARGS, serve } = require('./server.js');

const site = path.resolve(process.argv[2] || path.join(__dirname, '..', 'site')),
  pictures = process.argv[3];

let good = 0,
  bad = 0;
const check = (name, ok, more = '') => {
  ok ? good++ : bad++;
  console.log(`${ok ? 'ok ' : 'NOT'} ${name}${more === '' ? '' : `  ${more}`}`);
};
const wait = (ms) => new Promise((f) => setTimeout(f, ms));

(async () => {
  const { address, sent, server } = await serve(site, {}, { 'NeuralShaders/shapes/sam.shape': 3 }),
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM || undefined,
      headless: true,
      args: ARGS,
    }),
    context = await browser.newContext({ viewport: { width: 1366, height: 1024 }, hasTouch: true }),
    page = await context.newPage(),
    wrong = [];
  const listen = (p) => {
    p.on('pageerror', (e) => wrong.push(e.message));
    p.on(
      'console',
      (m) =>
        ['error', 'warning'].includes(m.type()) &&
        !/instance count of 0/.test(m.text()) &&
        !(m.location().url.endsWith('sam.shape') && /503/.test(m.text())) && // that is asked for, see above
        wrong.push(m.text()),
    );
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

  // ---- the start: three ways to go ----
  // a visitor of its own, so that the first visit below is one
  const guest = await browser.newContext({ viewport: { width: 1366, height: 1024 }, hasTouch: true }),
    front = await guest.newPage(),
    comes = (f, long = 60000) =>
      front.waitForFunction(f, null, { timeout: long }).then(
        () => true,
        () => false,
      );
  listen(front);
  await front.goto(address);
  const way = (name) => front.click(`#places a[href="#${name}"]`),
    is = () =>
      front.evaluate(() => ({
        start: getComputedStyle(document.getElementById('start')).display !== 'none',
        room: studio.home?.plan.name,
        lives: !studio.out && studio.lives,
        bar: [...document.querySelectorAll('#bar button')].filter((b) => b.offsetParent).map((b) => b.dataset.sheet).join(' '),
        sheet: studio.shown || null,
      }));
  check('it opens with three ways to go', (await front.locator('#places a:visible').count()) === 3 && !(await front.locator('#bar:visible').count()));
  check('and loads no home before one is chosen', !sent.files.some((f) => f.startsWith('NeuralHome/home/')));
  const creator = await front.evaluate(() => document.querySelector('#places a[data-way=creator]').href);
  const answer = await guest.request.get(creator);
  check('the character creator of NeuralCharacterEngine stands behind the first way', answer.ok() && /<title>Character creator/.test(await answer.text()), creator);
  await front.goto(`${address}#creator`);
  await comes(() => ['picture', 'world'].includes(document.documentElement.dataset.ready));
  let now = await is();
  check('the bright room for looks and softness is still at #creator', now.room === 'studio' && !now.lives && now.sheet === 'character' && !/home|clothes/.test(now.bar), JSON.stringify(now));
  await front.click('#back');
  now = await is();
  check('back at the start nothing is drawn', now.start && now.bar === '' && (await front.evaluate(() => studio.out)), JSON.stringify(now));
  const designer = await front.evaluate(() => document.querySelector('#places a[data-way=clothing]').href);
  const dressing = await guest.request.get(designer);
  check('the cloth designer of NeuralCloth stands behind the second way', dressing.ok() && /<title>Cloth designer/.test(await dressing.text()), designer);
  await front.goto(`${address}#clothing`);
  await comes(() => studio.person?.clothes);
  now = await is();
  check('the bright room with the list of clothes is still at #clothing', now.room === 'studio' && now.sheet === 'clothes' && !now.start, JSON.stringify(now));
  await front.goBack();
  check("the browser's own way back works too", (await comes(() => studio.out, 3000)) && (await is()).start);
  await way('flat');
  await comes(() => studio.home?.plan.name === 'flat' && studio.world.awake && studio.here === studio.turn);
  now = await is();
  check('and the flat has everything', now.room === 'flat' && now.lives && now.bar.split(' ').length === 5 && !now.sheet, JSON.stringify(now));
  await comes(() => studio.person?.clothes && studio.person.flesh); // what is still on its way would be counted below
  await guest.close();
  await wait(500);
  Object.assign(sent, { bytes: 0, files: [], same: 0 });

  // ---- the first visit ----
  let began = Date.now();
  await page.goto(`${address}#flat`);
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
  check('soft parts come by themselves', await until(() => studio.person.by, null, 20000));
  await wait(2500);
  const hangs = await page.evaluate(async () => {
    const { person, world } = studio,
      reach = () => person.by.reduce((m, v) => Math.max(m, Math.abs(v)), 0),
      seen = [];
    // long enough for a slow computer to leave the network out meanwhile: nobody may see that
    for (const end = performance.now() + 6000; performance.now() < end;)
      (seen.push([world.shown, 1000 * reach()]), await new Promise(requestAnimationFrame));
    // the most within a third of a second by the clock of the world, at every moment; a breath is slower. Always the next picture too, however late it comes
    const quiver = Math.max(
      ...seen.map(([t], k) => {
        const near = seen.filter(([u], n) => (n >= k && u <= t + 0.33) || n === k + 1).map(([, v]) => v);
        return Math.max(...near) - Math.min(...near);
      }),
    );
    return { reach: seen[0][1], quiver, ms: person.flesh.ms };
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
      await until(() => /^\d+ breaths a minute, \d\.\d litres each, \d+ heartbeats$/.test(document.getElementById('breaths').textContent)),
    );
    // While the breath is held: the skin goes up with the chest, by nearly as much as softer parts hang lower
    await page.getByLabel('Breath').fill('0');
    const hang = async (softness) => {
      await page.getByLabel('Softness').fill(softness);
      await wait(1500);
      return page.evaluate(() => 1000 * studio.person.by.reduce((m, v) => Math.max(m, Math.abs(v)), 0));
    };
    const [before, after] = [await hang('0.5'), await hang('1')];
    check('softer parts hang lower', after > before + 5, `${before.toFixed(1)}, then ${after.toFixed(1)} mm`);
    await page.getByLabel('Softness').fill('0.5');
    // read at once: a device that is too slow leaves muscles out a moment later
    const muscles = await page.getByLabel('Muscles').evaluate((slider) => {
      const told = ['2', '1'].map((v) => ((slider.value = v), slider.dispatchEvent(new Event('input')), studio.person.flesh.muscles));
      return [...told, studio.set.muscles];
    });
    check('the slider for the muscles reaches them', String(muscles) === '2,1,1', muscles.join(', '));
    await page.getByLabel('Breath').fill('1');
  }
  await page.keyboard.press('Escape');
  check('Escape closes the sheet', await page.evaluate(() => document.getElementById('sheet').hidden));

  check(
    'what was worked out beforehand is used',
    ['NeuralShaders/shapes/alex.shape', 'NeuralBody/flesh/alex.flesh', 'NeuralCharacterEngine/examples/alex.prepared.json'].every((f) =>
      sent.files.includes(f),
    ),
  );
  // Counted per thread, which are the page, the world and the flesh: they share no modules, so one that two of them use is loaded by both. All else
  // comes once. What a worker imports in its first lines is loaded in the name of the page and missing in its own list, so that is read from the files
  const imports = (file, seen = new Set()) => {
      if (seen.has(file)) return seen;
      seen.add(file);
      for (const [, next] of fs.readFileSync(path.join(site, file), 'utf8').matchAll(/^import .*from '(\..+)';$/gm))
        imports(path.posix.join(path.posix.dirname(file), next), seen);
      return seen;
    },
    lists = await page.evaluate(() => [performance.getEntriesByType('resource').map((e) => e.name), studio.files || [], studio.more || []]),
    threads = lists.map((names) => new Set(names.map((name) => name.replace(address.replace('NeuralStudio/', ''), ''))));
  imports('web/worker.js').forEach((f) => threads[1].add(`NeuralStudio/${f}`));
  const flesh = imports('../../NeuralBody/js/flesh.js'); // what the page itself takes of NeuralBody; the rest is only the worker's
  for (const f of threads[2]) if (f.endsWith('js') && !flesh.has(`../../${f}`)) threads[0].delete(f);
  const times = (f) => sent.files.filter((other) => other === f).length,
    users = (f) => threads.filter((files) => files.has(f)).length,
    twice = [...new Set(sent.files)].filter((f) => times(f) > (f.endsWith('js') ? Math.max(1, users(f)) : 1));
  check('no thread loads anything twice', !twice.length, twice.map((f) => `${f} ${times(f)} times for ${users(f)}`).join(', '));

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
    const { points, front } = camera.figure(false);
    Object.assign(camera, { far: 3, ...camera.choose(points(), front), near: Infinity });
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
  // As soon as they can be seen: behind a shelf nobody is taken hold of. The place is measured and pressed in one go, so the world does not go
  // on in between
  const pressed = await until(() => {
    const { scene, touch, person } = studio,
      { camera, seen } = scene,
      chest = person.joint('chest'),
      [x, y] = spot(chest),
      way = (a, b) => camera.constructor.ray(seen, ...touch.where({ clientX: a, clientY: b }));
    window.finger = (type, clientX, clientY) =>
      scene.canvas.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', clientX, clientY, buttons: 1, bubbles: true }));
    if (camera.shows(seen.eye, [[chest, 1]], [...camera.boxes, ...camera.doors]) < 1) return false;
    for (let far = 4; far < 200; far += 2)
      for (const side of [-1, 1]) {
        const edge = way(x + side * (far - 2), y), // the last of the skin; a door frame close to the eye can cover it while the chest is in sight
          skin = person.pick(seen.eye, edge);
        if (!skin || person.pick(seen.eye, way(x + side * far, y)) || scene.home.pick(seen.eye, edge)?.far < skin.far) continue;
        window.beside = [x + side * (far + 5), y];
        finger('pointerdown', ...beside);
        window.met = !!touch.grip;
        window.under = `${touch.thing?.thing}, ${touch.thing?.far.toFixed(2)} m away, the skin ${skin.far.toFixed(2)} m`;
        return true;
      }
    return false;
  });
  const [got, under] = pressed ? await page.evaluate(() => [met, under]) : [false, 'never in sight'];
  for (let i = 1; i <= 16; i++) await (page.evaluate((k) => finger('pointermove', beside[0] + 6 * k, beside[1] - 2 * k), i), wait(50));
  check(
    'a press close beside somebody who walks',
    got && (await until(() => studio.state === 'led', null, 4000)),
    `${got}, ${await line()}; under the finger ${under}`,
  );
  await page.evaluate(() => finger('pointerup', beside[0] + 96, beside[1] - 32));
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
        const places = ['head', 'chest'].map((role) => [studio.person.joint(role), 1]),
          hidden = camera.shows(seen.eye, places, [...camera.boxes, ...camera.doors]) < 1,
          why = hidden ? 'hidden' : camera.outsideOf(seen, places) ? 'outside the picture' : '';
        falls.push([
          !why,
          seen.eye[1],
          performance.now(),
          why && `${why} from ${seen.eye.map((v) => v.toFixed(2))} at ${places[0][0].map((v) => v.toFixed(2))}`,
        ]);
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
    // by the clock of the world, which goes slower than ours on a slow device
    const now = () => page.evaluate(() => studio.world.shown),
      down = await now();
    await wait(1500);
    const [x, y] = await page.evaluate(() => spot(studio.person.joint('hips')));
    check('whoever lies on the floor is in the picture', x > 60 && x < 1306 && y > 40 && y < 990, `${Math.round(x)},${Math.round(y)}`);
    await look('floor');
    await until(() => studio.state !== 'lying', null, 15000);
    floor = (await now()) - down;
  }
  check('up again', (await until(() => studio.state === 'standing', null, 40000)) && floor < 5, `${floor.toFixed(1)} s on the floor`);
  // the eye of NeuralHome promises: from above 0.9 m it does not go lower than that, once the first 0.4 s of a fall are over
  const [sight, first, low, many, why] = await page.evaluate(() => [
    falls.filter((f) => f[0]).length / falls.length,
    falls[0]?.[1],
    Math.min(...falls.filter((f) => f[2] > falls[0][2] + 400).map((f) => f[1])),
    falls.length,
    falls.filter((f, k) => f[3] && !falls[k - 1]?.[3]).map((f) => `${((f[2] - falls[0][2]) / 1000).toFixed(1)} s: ${f[3]}`), // whenever it is lost from sight
  ]);
  check(
    'head and chest were in sight, from above',
    !many || (sight > 0.9 && first > 0.9 && low > 0.9),
    `${(100 * sight).toFixed(0)} % of ${many} pictures, eye above ${low?.toFixed(2)} m, ${first?.toFixed(2)} m when it began. ${why.join('; ')}`,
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

  // ---- hands and water ----
  await page.evaluate(() => studio.use('cup_hall', 'drink'));
  const inHand = () => {
    const cup = studio.home.held.get('cup_hall')?.matrix,
      wrist = studio.person.joint('hand_r');
    return studio.doing?.phase === 'loop' && cup && Math.hypot(...wrist.map((v, i) => cup[4 * i + 3] - v)) < 0.2;
  };
  check('the cup is in the hand', await until(inHand, null, 60000), await line());
  await page.evaluate(() => {
    const { drawing } = studio.person,
      tell = drawing.values.bind(drawing);
    window.wet = 0; // the largest part of the skin so far that was drawn wet
    drawing.values = (v) => {
      if (v.wet?.length) window.wet = Math.max(window.wet, v.wet.filter((w) => w > 0.2).length / v.wet.length);
      tell(v);
    };
    studio.use('bathtub', 'shower');
  });
  const wet = await until(() => window.wet > 0.1, null, 90000);
  check('the shower wets the skin', wet, `${Math.round(100 * (await page.evaluate(() => window.wet)))} % of it, ${await line()}`);
  await look('shower');

  // ---- other sizes ----
  for (const [w, h] of [
    [820, 1180],
    [768, 1024],
    [390, 844],
    [320, 568],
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
    const [line, text, button, wide] = await page.evaluate(() => {
      studio.fail('Alex could not be shown: NeuralCharacterEngine/examples/alex.glb could not be loaded. The flat is open all the same');
      const out = ['line', 'line-text', 'line-stop'].map((id) => document.getElementById(id).getBoundingClientRect().toJSON());
      return [...out, document.getElementById('line-stop').scrollWidth];
    });
    await look(`${w}x${h}-line`);
    await page.evaluate(() => ((studio.trouble = ''), studio.status('')));
    check(
      `${w} x ${h}: a long message leaves the button whole`,
      line.left >= 0 &&
        line.right <= w &&
        text.right <= button.left &&
        button.right <= line.right &&
        button.height === 44 &&
        wide <= Math.ceil(button.width),
      `${Math.round(text.width)} + ${Math.round(button.width)} of ${w}, ${Math.round(line.height)} high`,
    );
  }
  const speed = await page.evaluate(() => ({
    world: studio.cost,
    card: studio.scene.screen.fit[studio.scene.screen.fit.mode].busy,
    scale: studio.scene.screen.fit.scale,
  }));
  console.log(
    `     one moment of the world ${speed.world.toFixed(1)} ms, a picture ${speed.card.toFixed(0)} ms at ${Math.round(speed.scale * 100)} % of its size`,
  );

  // ---- somebody else ----
  // Sam's shape comes at the fourth try only, so the world speaks of Sam while Alex is still in the picture. Errors are told at the end
  await page.click('[data-sheet=character]');
  await page.click('#sheet label:has-text("Sam")');
  const early = await until(() => studio.world.awake && studio.here !== studio.turn && studio.name === 'Sam', null, 30000);
  check(
    'Sam can come instead of Alex, also if the world is there first',
    early && (await until(() => studio.present && studio.world.awake, null, 30000)),
  );
  const choose = (name) => page.click(`#sheet label:has-text("${name}")`),
    there = (name) => until((name) => studio.name === name && studio.present && studio.world.awake && studio.state === 'standing', name, 30000),
    // whoever has just come stands there without a pose until the next picture
    still = () => page.evaluate(() => [studio.here === studio.turn, String(studio.person.numbers?.subarray(0, 12 * studio.person.count))]);
  for (const [thing, what, name] of [
    ['sofa', 'sit', 'Alex'],
    ['bed', 'side', 'Sam'],
  ]) {
    await page.evaluate(([thing, what]) => studio.use(thing, what), [thing, what]);
    await until(() => studio.doing?.phase === 'loop');
    await choose(name);
    const [here, was] = await still();
    await wait(100);
    const [came, is] = await still();
    check(`${name} can come while the other one is busy with the ${thing}, who keeps still until then`, (here || came || was === is) && (await there(name)));
  }
  // twice at once, and once more while the world of the first one is being made
  await choose('Alex');
  await choose('Sam');
  check('whoever is chosen last is there, also after two quick changes', (await there('Sam')) && (await until(() => studio.person.flesh)));
  await choose('Alex');
  await until(() => studio.waking === 'character');
  await choose('Sam');
  await until(() => studio.waking === 'character');
  await choose('Alex');
  check('and after two while the worlds are being made', (await there('Alex')) && (await until(() => studio.person.flesh)));
  await wait(1000);
  await look('changed');
  await page.click('[data-sheet=character]');

  // ---- the next visit ----
  await until(() => navigator.serviceWorker.controller, null, 15000);
  await wait(4000);
  await page.close();
  sent.bytes = 0;
  sent.files = [];
  const again = await context.newPage();
  listen(again);
  began = Date.now();
  await again.goto(`${address}#flat`);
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
  const soft = await again
    .waitForFunction(() => studio.person?.by, null, { timeout: 30000 })
    .then(
      () => true,
      () => false,
    );
  check('soft parts come without a connection too', soft);
  check('no errors on the way', !wrong.length, wrong.join(' | ').slice(0, 600));
  await browser.close();
  server.close();
  console.log(`${good} of ${good + bad} checks`);
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
