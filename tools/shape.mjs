// How round, thick and open the skin of a character is at each point, worked out while the site is built: in the page it would take seconds
// before anybody can be seen.
//
//   node tools/shape.mjs <folder of NeuralShaders/src> <character.glb> <file to write>
//
// The file holds three numbers of 16 bits for each point, all from 0 to 1; web/person.js knows how much 1 is.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [shaders, character, to] = process.argv.slice(2),
  { readCharacter, shapeOf } = await import(pathToFileURL(path.resolve(shaders, 'index.js')).href),
  { SHAPE } = await import('../web/shape.js'),
  file = readFileSync(character),
  mesh = readCharacter(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));

// lashes are no body: they would cover the lids
const faces = Uint32Array.from(
    (mesh.parts || [['', 0, mesh.faces.length / 3]])
      .filter(([name]) => !/lash/i.test(name))
      .flatMap(([, a, b]) => [...mesh.faces.subarray(3 * a, 3 * b)]),
  ),
  shape = shapeOf({ points: mesh.points, faces, normals: mesh.normals }),
  out = new Uint16Array((3 * shape.length) / 4);
for (let i = 0; i < out.length; i++) {
  const k = i % 3;
  out[i] = Math.round(65535 * Math.min(1, Math.max(0, shape[4 * Math.floor(i / 3) + k] / SHAPE[k])));
}
writeFileSync(to, new Uint8Array(out.buffer));
