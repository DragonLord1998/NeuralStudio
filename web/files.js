// Files of the studio, by their path in it, or of another part, by the whole address (parts.js).
const here = new URL('../', import.meta.url);

// Whoever is busy is asked again, three times at most
export const WAITS = [500, 1500, 4000]; // milliseconds
async function patiently(get) {
  for (const ms of WAITS)
    try {
      return await get();
    } catch {
      await new Promise((go) => setTimeout(go, ms));
    }
  return get();
}
// what the server says to an address, also that there is no such file (404); null if it stays busy (429, 5xx) or does not answer.
// The browser would take a file that it has for ten minutes without asking, and after a change old ones could meet new ones. So it asks whether each is
// still the same, and loads only what is not. A module cannot be asked for like this
export const answer = (address, how) =>
  patiently(async () => {
    const r = await fetch(address, { cache: 'no-cache', ...how });
    if (r.status === 429 || r.status >= 500) throw Error('busy');
    return r;
  }).catch(() => null);
// A module. Chromium and Firefox fetch one that did not come again with the next import(), also if it is one that this one needs
export async function module(address) {
  try {
    return await import(address);
  } catch (e) {
    if (!(e instanceof TypeError) || !(await answer(address))?.ok) throw e; // a mistake in it, or it is not there
    return patiently(() => import(address));
  }
}

// the bytes, or null if they are not to be had
export const file = async (path, priority = 'auto') => {
  const r = await answer(new URL(path, here), { priority });
  return r?.ok ? new Uint8Array(await r.arrayBuffer()) : null;
};
export const need = async (path, priority) => {
  const data = await file(path, priority);
  if (!data) throw Error(`${new URL(path, here).href.replace(new URL('../', here).href, '')} could not be loaded`); // with the name of the part in front
  return data;
};

// a file that is packed; a server that knows better may have unpacked it for the way
export async function unpacked(path, priority) {
  const data = new Blob([await need(path, priority)]),
    [a, b] = new Uint8Array(await data.slice(0, 2).arrayBuffer());
  if (a !== 0x1f || b !== 0x8b) return new Uint8Array(await data.arrayBuffer());
  return new Uint8Array(await new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
