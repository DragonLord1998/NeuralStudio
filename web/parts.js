// The six other parts of the series, and where they are: beside this page. That is true online (github.io/NeuralHome/ beside github.io/NeuralStudio/)
// and on a computer where the folders lie side by side. Nothing of them is copied into the studio; each says in its browser.json what it offers.
import { answer, module } from './files.js';

const KNOWN = { NeuralCharacterEngine: 1, NeuralHome: 1, NeuralShaders: 1, NeuralBody: 1, NeuralMotion: 1, NeuralCloth: 1 }, // the interface this page was written for
  BASE = new URL('../../', import.meta.url),
  lists = {};

export const at = (part, file) => new URL(`${part}/${file}`, BASE).href;

// what the part offers. It is asked anew with every visit, so nobody works with an old list
export function about(part) {
  return (lists[part] ||= ask(part).catch((e) => {
    delete lists[part]; // it may be there at the next try
    throw e;
  }));
}
async function ask(part) {
  const r = await answer(at(part, 'browser.json'), { cache: 'no-cache' });
  if (!r?.ok) throw Error(`${part} cannot be reached`);
  const list = await r.json();
  if (list.interface === KNOWN[part]) return list;
  const why = `${part} and this page do not fit together: it offers interface ${list.interface}, the page knows ${KNOWN[part]}`;
  throw Object.assign(Error(why), { advice: 'One of them has just been changed. Load the page again in ten minutes.' });
}

// The page asks for the lists and hands them to its workers, so all of them work with the same ones and nothing is asked for twice.
// In the page:
export function handTo(worker, parts) {
  for (const part of parts)
    about(part).then(
      (list) => worker.postMessage({ t: 'part', part, list }),
      ({ message, advice }) => worker.postMessage({ t: 'part', part, wrong: { message, advice } }),
    );
}
// and in the worker: first that they will come, then each as it comes. After a list that could not be had it asks by itself, if it tries again
const coming = {};
export function expect(parts) {
  for (const part of parts) {
    lists[part] = new Promise((yes, no) => (coming[part] = { yes, no }));
    lists[part].catch(() => delete lists[part]);
  }
}
export const handed = ({ part, list, wrong }) => (list ? coming[part].yes(list) : coming[part].no(Object.assign(Error(wrong.message), wrong)));

// a module of a part, by its name in browser.json
export async function load(part, name) {
  const { modules } = await about(part);
  if (!modules?.[name]) throw Error(`${part} has no module ${name}`);
  return module(at(part, modules[name])).catch((e) => {
    throw Error(`${part}/${modules[name]} could not be loaded`, { cause: e });
  });
}

// the Python of a part, as it is now: [[path, bytes], ...]
export async function python(part) {
  const { python: packages } = await about(part),
    all = Object.entries(packages).flatMap(([name, { at: folder, files }]) => files.map((f) => [`${name}/${f}`, `${folder}/${f}`]));
  return Promise.all(
    all.map(async ([path, file]) => {
      const r = await answer(at(part, file));
      if (!r?.ok) throw Error(`${part}/${file} could not be loaded`);
      return [path, new Uint8Array(await r.arrayBuffer())];
    }),
  );
}
