// The studio calls the other parts while it runs. Is nothing of theirs in the built site, and what does somebody see when a part cannot be reached,
// has another interface than this page knows, or when the browser has no WebGPU?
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
  copies = files(site).filter((f) => fs.statSync(f).size > 100 && theirs.has(sum(f)));
check('no file of another part lies in the site', !copies.length, copies.map((f) => `${path.relative(site, f)} is ${theirs.get(sum(f))}`).join(', '));

// ---- a part is gone ----
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, headless: true, args: ARGS });
  // opens the page with something changed, until this is true in it. first: done in the page before all else. -> what it says, and what it loaded
  const visit = async (changed, until, first = () => {}) => {
    const { address, server, sent } = await serve(site, changed),
      page = await (await browser.newContext({ viewport: { width: 1180, height: 820 } })).newPage();
    await page.addInitScript(first);
    await page.goto(address);
    const there = await page.waitForFunction(until, null, { timeout: 60000 }).then(
        () => true,
        () => false,
      ),
      says = await page.evaluate(() =>
        ['sorry', 'line'].map((id) => document.querySelector(`#${id}:not([hidden]):not(noscript *)`)?.innerText || '').join(' '),
      );
    await page.context().close();
    server.close();
    return [there, says.replace(/\s+/g, ' ').trim(), sent.files];
  };
  const sorry = () => !document.querySelector('main#sorry').hidden && !document.querySelector('main#sorry button').hidden, // one can try again
    open = () => document.documentElement.dataset.ready === 'home' && document.getElementById('line').className === 'wrong',
    lives = () => document.documentElement.dataset.ready === 'world';
  let there, says;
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
  const refused = () => !document.querySelector('main#sorry').hidden,
    gpu = (value) => `Object.defineProperty(Navigator.prototype, 'gpu', { get: () => (${value}) })`;
  let loaded;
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
