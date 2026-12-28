// The studio calls the other parts while it runs. Is nothing of theirs in the built site, and what does somebody see when a part cannot be reached,
// has another interface than this page knows, when the server is busy for a moment, or when the browser has no WebGPU?
//
//   node tests/parts.js [folder of the site]
const crypto = require('node:crypto'),
  fs = require('node:fs'),
  path = require('node:path'),
  { chromium } = require(process.env.PLAYWRIGHT || 'playwright'),
  { ARGS, BESIDE, serve } = require('./server.js');

const site = path.resolve(process.argv[2] || path.join(__dirname, '..', 'site')),
  PARTS = ['NeuralCharacterEngine', 'NeuralHome', 'NeuralShaders', 'NeuralBody', 'NeuralMotion', 'NeuralCloth'];
let bad = 0;
const check = (name, ok, more = '') => {
  bad += !ok;
  console.log(`${ok ? 'ok ' : 'NOT'} ${name}${more && `  ${more}`}`);
};

// ---- nothing is copied ----
const files = (folder) =>
    fs
      .readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && f.name !== 'LICENSE' && !/[\\/](\.git|node_modules|__pycache__)([\\/]|$)/.test(f.parentPath + path.sep))
      .map((f) => path.join(f.parentPath, f.name)),
  sum = (file) => crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex'),
  theirs = new Map(PARTS.flatMap((p) => files(path.join(BESIDE, p)).map((f) => [sum(f), path.relative(BESIDE, f)]))),
  // Pyodide and Python lie in the site itself, so their licences have to as well; the engine has the same texts beside its own way to start them
  copies = files(site).filter((f) => fs.statSync(f).size > 100 && theirs.has(sum(f)) && !path.relative(site, f).startsWith('licences' + path.sep));
check('no file of another part lies in the site', !copies.length, copies.map((f) => `${path.relative(site, f)} is ${theirs.get(sum(f))}`).join(', '));

// ---- a part is gone ----
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, headless: true, args: ARGS });
  // opens the page with something changed, until this is true in it. first: done in the page before all else. busy: see server.js
  // -> whether it came true, what the page says, what it loaded, and how often it was opened
  const visit = async (changed, until, first = () => {}, busy = {}) => {
    const { address, server, sent } = await serve(site, changed, { ...busy }),
      page = await (await browser.newContext({ viewport: { width: 1180, height: 820 } })).newPage();
    let opened = 0;
    page.on('domcontentloaded', () => opened++);
    await page.addInitScript(first);
    await page.goto(`${address}#flat`);
    const there = await page.waitForFunction(until, null, { timeout: 100000 }).then(
        () => true,
        () => false,
      ),
      says = await page.evaluate(() =>
        ['sorry', 'line'].map((id) => document.querySelector(`#${id}:not([hidden]):not(noscript *)`)?.innerText || '').join(' '),
      );
    await page.context().close();
    server.close();
    return [there, says.replace(/\s+/g, ' ').trim(), sent.files, opened];
  };
  const sorry = () => !document.querySelector('main#sorry').hidden && !document.querySelector('main#sorry button').hidden, // one can try again
    open = () => document.documentElement.dataset.ready === 'home' && document.getElementById('line').className === 'wrong',
    asleep = () => /not wake up|not awake/.test(document.querySelector('#line.wrong')?.innerText) && !document.getElementById('line-stop').hidden,
    lives = () => document.documentElement.dataset.ready === 'world';
  let there, says, loaded, opened;
  for (const part of ['NeuralHome', 'NeuralShaders']) {
    [there, says] = await visit({ [`${part}/`]: null }, sorry);
    check(`without ${part} there is no picture, and it says so`, there && says.includes(`${part} cannot be reached`), says);
  }
  [there, says] = await visit({ 'NeuralHome/browser.json': '{"interface": 99}' }, sorry);
  check('with another NeuralHome than it knows it says so', there && /NeuralHome and this page do not fit/.test(says), says);
  [there, says] = await visit({ 'NeuralCharacterEngine/': null }, open);
  check('without NeuralCharacterEngine the flat is open, and it says so', there && says.includes('NeuralCharacterEngine'), says);
  for (const part of ['NeuralBody', 'NeuralMotion', 'NeuralCloth']) {
    [there, says] = await visit({ [`${part}/`]: null }, lives);
    check(`without ${part} somebody lives there all the same`, there, says);
  }
  // ---- a part is changed between two visits, which are less than ten minutes apart ----
  {
    const file = 'NeuralCharacterEngine/nce/living.py',
      changed = {},
      { address, server, sent } = await serve(site, changed),
      context = await browser.newContext({ serviceWorkers: 'block' }), // with it every file is asked for anew in any case (sw.js)
      again = async () => {
        sent.files = [];
        const page = await context.newPage();
        await page.goto(`${address}#flat`);
        const there = await page.waitForFunction(lives, null, { timeout: 100000 }).then(
          () => true,
          () => false,
        );
        await page.close();
        return [there, sent.files.filter((f) => f.endsWith('.py'))];
      },
      [, all] = await again();
    changed[file] = fs.readFileSync(path.join(BESIDE, file), 'utf8') + '# changed\n';
    [there, loaded] = await again();
    check(
      'Python that was changed since the last visit is new at once, and only that is loaded',
      there && all.includes(file) && loaded.join() === file,
      `${all.length} files, then ${loaded.join(' ') || 'none'}`,
    );
    await context.close();
    server.close();
  }
  // ---- the server is busy ----
  const nothing = () => {},
    twice = [
      ...['web/studio.js', 'web/scene.js', 'web/person.js', 'engine/python.zip', 'engine/pyodide/pyodide.mjs', 'engine/mujoco/mujoco.js'].map(
        (f) => `NeuralStudio/${f}`,
      ),
      ...PARTS.slice(0, 5).map((part) => `${part}/browser.json`),
      ...[
        'NeuralHome/python/neuralhome/flat.py',
        'NeuralCharacterEngine/examples/alex.glb',
        'NeuralShaders/shapes/alex.shape',
        'NeuralBody/js/flesh.js',
      ],
      ...['NeuralHome/src/home.js', 'NeuralHome/src/math.js', 'NeuralShaders/src/index.js', 'NeuralCharacterEngine/js/physics.js'],
    ];
  const whole = () => document.documentElement.dataset.ready === 'world' && studio.more; // also the soft parts, which come last
  [there, says, loaded, opened] = await visit({}, whole, nothing, Object.fromEntries(twice.map((f) => [f, 2])));
  check(
    `with ${twice.length} files that come at the third try somebody lives there`,
    there && opened === 1 && twice.every((f) => loaded.includes(f)),
    `${says} opened ${opened} times, never came: ${twice.filter((f) => !loaded.includes(f)).join(', ') || 'none'}`,
  );
  for (const first of ['style.css', 'web/start.js', 'web/controls.js']) {
    [there, says, loaded, opened] = await visit({}, lives, nothing, { [`NeuralStudio/${first}`]: 1 });
    check(`without ${first} at first the page loads itself anew, once`, there && opened === 2, `${says} opened ${opened} times`);
  }
  const worker = 'NeuralStudio/web/worker.js',
    once = ['NeuralStudio/style.css', 'NeuralStudio/web/start.js', worker, 'NeuralBody/js/flesh_worker.js'];
  [there, says, loaded, opened] = await visit({}, lives, nothing, { [worker]: 3 });
  check('a worker that comes at the fourth try only is started again, without a new page', there && opened === 1, `${says} opened ${opened} times`);
  [there, says, loaded, opened] = await visit({}, whole, nothing, Object.fromEntries(once.map((f) => [f, 1])));
  check('also after the page had to load itself anew, and the soft parts come too', there && opened === 2, `${says} opened ${opened} times`);
  [there, says] = await visit({}, asleep, nothing, { [worker]: 99 });
  check('if it never comes the line says so, and one can try again', there && says.includes('worker.js'), says);
  [there, says] = await visit({}, asleep, nothing, { 'NeuralStudio/engine/python.zip': Infinity });
  check('and the same if a file is never answered', there && says.includes('for a minute'), says);
  [there, says, loaded, opened] = await visit({}, sorry, nothing, { 'NeuralStudio/web/start.js': 99 });
  check('if start.js never comes it says so', there && opened === 2 && says.includes('could not be opened'), `${says} opened ${opened} times`);
  [there, says] = await visit({}, open, nothing, { 'NeuralCharacterEngine/examples/alex.glb': 99 });
  check('without alex.glb the flat is open, and it says so', there && says.includes('alex.glb'), says);

  const refused = () => !document.querySelector('main#sorry').hidden,
    gpu = (value) => `Object.defineProperty(Navigator.prototype, 'gpu', { get: () => (${value}) })`;
  [there, says, loaded] = await visit({}, refused, { content: gpu('undefined') });
  check(
    'without WebGPU it says which browsers have it, and loads no other part',
    there && /no WebGPU.*Safari/.test(says) && !loaded.some((f) => !f.startsWith('NeuralStudio/')),
    says,
  );
  [there, says] = await visit({}, refused, { content: gpu('{ requestAdapter: async () => null }') });
  check('without a graphics card it says that', there && says.includes('no graphics card'), says);
  await browser.close();
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
