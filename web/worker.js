// The world beside the page: Python (Pyodide) with the engine, and MuJoCo. It runs in a worker of its own, so the picture never waits for it.
// In come { t: 'start', name, file, home }, { t: 'say', m }, { t: 'still' } (that world is over) and { t: 'rest', on }. Out go the news of neuralstudio/world.py, and how far the start has come.
import { bridge } from './physics.js';

const RATE = 1000 / 30, // milliseconds between two moments
  LONGEST = 0.05; // seconds; if the device cannot keep up, the world goes slower instead of jumping
const here = new URL('.', import.meta.url);

const file = async (path, priority = 'auto') => {
  const r = await fetch(new URL(path, here), { priority });
  return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
};
const need = async (path, priority) => {
  const data = await file(path, priority);
  if (!data) throw Error(`${path} could not be loaded`);
  return data;
};

// a file that is packed; a server that knows better may have unpacked it for the way
async function unpacked(path, priority) {
  const data = new Blob([await need(path, priority)]),
    [a, b] = new Uint8Array(await data.slice(0, 2).arrayBuffer());
  if (a !== 0x1f || b !== 0x8b) return new Uint8Array(await data.arrayBuffer());
  return new Uint8Array(await new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

let python = null, // functions of neuralstudio/inside.py
  resting = false,
  running = false,
  turn = 0; // counts the worlds: what was meant for an old one is dropped
const tell = (t, more) => postMessage({ t, ...more });

// These files come while the page still puts the flat together; what costs time to compute waits until somebody asks for the world.
const early = {
  code: need('engine/python.zip', 'low'),
  memory: unpacked('engine/pyodide/start.bin.gz', 'low'),
  library: import('./engine/pyodide/pyodide.mjs'),
  physics: import('./engine/mujoco/mujoco.js'),
  wasm: need('engine/pyodide/pyodide.asm.wasm', 'low'), // only so that the browser has it
};
for (const x of Object.values(early)) x.catch(() => {}); // told when it is waited for

async function begin() {
  const began = performance.now(),
    took = {},
    lap = (name) => (took[name] = Math.round(performance.now() - began));
  tell('start', { step: 'python' });
  const again = (name, get) => early[name].catch(get), // a second try, if the first one found no connection
    physics = again('physics', () => import('./engine/mujoco/mujoco.js')).then((m) => m.default());
  physics.catch(() => {});
  const { loadPyodide } = await early.library,
    memory = await again('memory', () => unpacked('engine/pyodide/start.bin.gz'));
  lap('loaded');
  const p = await loadPyodide({ indexURL: new URL('engine/pyodide/', here).href, _loadSnapshot: memory });
  lap('python');
  const mujoco = await physics;
  lap('mujoco');
  tell('start', { step: 'engine' });
  p.unpackArchive(await again('code', () => need('engine/python.zip')), 'zip', { extractDir: p.runPython('import site; site.getsitepackages()[0]') });
  p.globals.set(
    'BRIDGE',
    bridge(mujoco, () => p._module.HEAPU8.buffer),
  );
  python = p.runPython(`
import mujoco
mujoco.BRIDGE = BRIDGE
import quick
quick.install()
from neuralstudio import inside
inside`);
  lap('engine');
  tell('timing', { took, files: performance.getEntriesByType('resource').map((e) => e.name) });
}
let ready = null;

const index = {};
const plans = {};
const text = async (path) => new TextDecoder().decode(await need(path));

async function start({ name, file: own, home }) {
  const mine = ++turn;
  await (ready ||= begin());
  const [character, plan, list, kept] = await Promise.all([
    own ? new Uint8Array(own) : need(`people/${name}.glb`),
    (plans[home] ||= text(`rooms/${home}.json`)),
    (index.text ||= text('moves/index.json')),
    own ? null : file(`people/${name}.body`),
  ]);
  if (mine !== turn) return;
  tell('start', { step: 'character' });
  const began = performance.now();
  python.begin(name, character, plan, list, kept);
  running = true;
  tell('timing', { took: { character: Math.round(performance.now() - began) } });
  send(mine);
  clearTimeout(timer);
  last = performance.now();
  timer = setTimeout(tick, 0);
}

// the news of the world, as one message; numbers are handed over, not copied
function send(mine) {
  const got = python.news(),
    [heads, data] = got.toJs();
  got.destroy();
  const news = JSON.parse(heads),
    out = [];
  let at = 0;
  for (const h of news) {
    if (h.t === 'want') bring(h.file, mine);
    else if (h.size) {
      out.push({ ...h, data: data.slice(at, at + h.size).buffer });
      at += h.size;
    } else out.push(h);
  }
  if (out.length)
    postMessage(
      { t: 'news', news: out },
      out.flatMap((h) => (h.data ? [h.data] : [])),
    );
}
async function bring(name, mine) {
  const data = await file(name).catch(() => null);
  if (mine === turn) python.give(name, data);
}

let timer = 0,
  last = 0;
const costs = [];
function tick() {
  if (resting || !running) return;
  const now = performance.now(),
    dt = Math.min((now - last) / 1000, LONGEST);
  last = now;
  try {
    python.step(dt);
    send(turn);
  } catch (e) {
    running = false;
    tell('stopped', { text: String(e.message || e) });
    return;
  }
  const cost = performance.now() - now;
  costs.push(cost);
  if (costs.length >= 60) tell('cost', { ms: costs.splice(0).sort((a, b) => a - b)[30] });
  timer = setTimeout(tick, Math.max(0, RATE - cost));
}

onmessage = async ({ data: m }) => {
  try {
    if (m.t === 'start') await start(m);
    else if (m.t === 'still') (turn++, (running = false));
    else if (m.t === 'say') python?.say(JSON.stringify(m.m));
    else if (m.t === 'rest') {
      resting = m.on;
      clearTimeout(timer);
      last = performance.now();
      if (!resting) tick();
    }
  } catch (e) {
    if (m.t === 'start' && !python) ready = null; // it may be tried again
    const lines = String(e.message || e)
      .trim()
      .split('\n');
    tell(m.t === 'start' ? 'refused' : 'stopped', { text: lines.at(-1).replace(/^\w*(Error|Exception): /, ''), whole: lines.join('\n') });
  }
};
tell('there');
