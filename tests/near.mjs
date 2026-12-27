// For tests without a browser: Node.js fetches no files, so the parts that lie beside this folder are read from the disk.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const studio = path.resolve(import.meta.dirname, '..'),
  beside = path.dirname(studio),
  bytes = (file) => {
    const b = readFileSync(file);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  },
  json = (file) => JSON.parse(readFileSync(file, 'utf8'));

const online = globalThis.fetch;
globalThis.fetch = async (address, more) => {
  if (!String(address).startsWith('file:')) return online(address, more);
  try {
    return new Response(bytes(fileURLToPath(address)));
  } catch {
    return new Response(null, { status: 404 });
  }
};
