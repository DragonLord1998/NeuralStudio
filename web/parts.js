// The six other parts of the series, and where they are: beside this page. That is true online (github.io/NeuralHome/ beside github.io/NeuralStudio/)
// and on a computer where the folders lie side by side. Nothing of them is copied into the studio; each says in its browser.json what it offers.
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
  const r = await fetch(at(part, 'browser.json'), { cache: 'no-cache' }).catch(() => null);
  if (!r?.ok) throw Error(`${part} cannot be reached`);
  const list = await r.json();
  if (list.interface === KNOWN[part]) return list;
  const why = `${part} and this page do not fit together: it offers interface ${list.interface}, the page knows ${KNOWN[part]}`;
  throw Object.assign(Error(why), { advice: 'One of them has just been changed. Load the page again in ten minutes.' });
}

// a module of a part, by its name in browser.json
export async function load(part, name) {
  const { modules } = await about(part);
  if (!modules?.[name]) throw Error(`${part} has no module ${name}`);
  return import(at(part, modules[name]));
}
