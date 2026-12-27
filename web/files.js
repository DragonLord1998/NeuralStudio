// Files of the page, for its workers.
const here = new URL('.', import.meta.url);

// the bytes, or null if there is no such file
export const file = async (path, priority = 'auto') => {
  const r = await fetch(new URL(path, here), { priority });
  return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
};
export const need = async (path, priority) => {
  const data = await file(path, priority);
  if (!data) throw Error(`${path} could not be loaded`);
  return data;
};

// a file that is packed; a server that knows better may have unpacked it for the way
export async function unpacked(path, priority) {
  const data = new Blob([await need(path, priority)]),
    [a, b] = new Uint8Array(await data.slice(0, 2).arrayBuffer());
  if (a !== 0x1f || b !== 0x8b) return new Uint8Array(await data.arrayBuffer());
  return new Uint8Array(await new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
