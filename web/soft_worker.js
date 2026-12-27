// What lies under the skin (under.js), in a worker of its own: it takes several milliseconds for each moment, and the page has to draw meanwhile.
// In come { t: 'start', name, mesh, soft }, { t: 'firm', soft } and { t: 'moment', time, matrices, air, by, normals }, the last two to be used again.
// Out go { t: 'ready', files }, { t: 'none', text } and { t: 'skin', time, by, normals, ms }.
import { unpacked } from './files.js';
import { expect, handed } from './parts.js';

const SLOW = 18, // milliseconds for a moment, of the 33 there are; above that the network is left out
  SEEN = 60; // moments that are looked at for this
let under = null,
  last = null,
  costs = [];

expect(['NeuralBody', 'NeuralShaders']);
async function start({ name, mesh, soft }) {
  const { Under } = await import('./under.js'), // not above: what is said to a worker that still waits for a part is lost
    file = await unpacked(`people/${name}.soft.gz`, 'low');
  under = new Under(file.buffer, mesh);
  if (soft !== 1) under.firm(soft);
  postMessage({ t: 'ready', files: performance.getEntriesByType('resource').map((e) => e.name) });
}

onmessage = ({ data: m }) => {
  if (m.t === 'part') return handed(m);
  if (m.t === 'start') return void start(m).catch((e) => postMessage({ t: 'none', text: e.message }));
  if (!under) return;
  if (m.t === 'firm') return under.firm(m.soft);
  if (m.time < last) (under.tissue.clear(), (last = null)); // another home: the world begins anew
  const began = performance.now(),
    dt = last === null ? 1 / 30 : m.time - last,
    { by, normals } = under.step(m.matrices, dt, m.air, m.by, m.normals),
    ms = performance.now() - began;
  last = m.time;
  postMessage({ t: 'skin', time: m.time, by, normals, ms, alone: under.alone }, [by.buffer, normals.buffer]);
  costs.push(ms);
  if (costs.length < SEEN) return;
  if (costs.sort((a, b) => a - b)[SEEN >> 1] > SLOW && !under.alone) under.firm(under.soft, true);
  costs = [];
};
