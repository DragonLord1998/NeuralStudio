// Is the flesh calm while somebody stands, does it swing when they are shaken, and does the breath show? With the files of a site that has been
// built, without a browser:
//
//   node tests/soft.mjs [folder of the site]
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const site = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '../site')),
  load = (file) => import(pathToFileURL(path.join(site, file)).href),
  whole = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length),
  { readCharacter } = await load('shaders/glb.js'),
  { Under } = await load('under.js');
let wrong = 0;
const check = (what, ok, more = '') => {
  console.log(ok ? 'ok ' : 'NOT', what + (more && `: ${more}`));
  wrong += !ok;
};
const mm = (v) => `${(1000 * v).toFixed(1)} mm`,
  far = (a, i, b = null) => Math.hypot(...[0, 1, 2].map((q) => a[3 * i + q] - (b ? b[3 * i + q] : 0))),
  most = (a, b, at) => at.reduce((m, i) => Math.max(m, far(a, i, b)), 0);

for (const who of ['alex', 'sam']) {
  const file = whole(gunzipSync(readFileSync(path.join(site, `people/${who}.soft.gz`)))),
    mesh = readCharacter(whole(readFileSync(path.join(site, `people/${who}.glb`)))),
    about = JSON.parse(readFileSync(path.join(site, `people/${who}.json`))),
    stand = Float32Array.from(about.stand.flat),
    raised = (y, bones = null) => stand.map((v, k) => (k % 12 === 7 && (!bones || bones.includes(Math.floor(k / 12))) ? v + y : v));
  // somebody stands, is shaken up and down like someone who hops, and stands again
  const shaken = (soft, alone) => {
    const u = new Under(file, mesh);
    u.firm(soft, alone);
    const go = (moments, y, rest = null) => {
      let past = null,
        out = { most: 0, step: 0 };
      for (let k = 0; k < moments; k++) {
        const { by, normals } = u.step(raised(y(k / 30)), 1 / 30, 0);
        out.most = Math.max(out.most, most(by, rest, u.moving));
        if (past && k > moments - 15) out.step = Math.max(out.step, most(by, past, u.moving));
        past = by;
        out = { ...out, by, normals };
      }
      return out;
    };
    const still = go(60, () => 0);
    return { u, still, hop: go(60, (t) => 0.05 * Math.sin(2 * Math.PI * 2 * t), still.by), after: go(90, () => 0) };
  };
  const { u, still, hop, after } = shaken(1, false);
  check(`${who} is calm while standing`, still.step < 1e-4, `${mm(still.step)} between two moments, hangs ${mm(still.most)} at most`);
  check(`${who} swings when shaken`, hop.most > 0.003 && hop.most < 0.1, `${mm(hop.most)} away from where it hangs`);
  check('and is calm again after three seconds', after.step < 3e-4 && most(after.by, still.by, u.moving) < 0.002, mm(after.step));
  const turns = new Set(u.at),
    rest = Array.from({ length: u.n }, (_, i) => i).filter((i) => !turns.has(i));
  check(
    'the rest of the body stays as it is in the file',
    rest.length > u.n / 3 && rest.every((i) => far(still.by, i) === 0 && far(still.normals, i, mesh.normals) === 0),
    `${rest.length} of ${u.n} points`,
  );
  check(
    'normals are as long as they should be',
    u.at.every((i) => Math.abs(far(still.normals, i) - 1) < 1e-4),
  );
  const [firm, soft, alone] = [shaken(0.5, false), shaken(2, false), shaken(1, true)];
  check(
    'softer flesh swings more, firmer flesh less',
    firm.hop.most < hop.most && hop.most < soft.hop.most,
    [firm, { hop }, soft].map((v) => mm(v.hop.most)).join(', '),
  );
  check('both are calm while standing', firm.still.step < 1e-4 && soft.still.step < 1e-4);
  check('so are the springs alone, for slow devices', alone.still.step < 1e-4 && alone.after.step < 3e-4, `swing ${mm(alone.hop.most)}`);

  // a foot that is set down 6 cm away within one moment must not make the leg quiver
  const shin = [about.roles.shin_l, about.roles.foot_l],
    before = u.step(stand, 1 / 30, 0).by;
  let quiver = 0;
  for (let k = 0; k < 20; k++) quiver = Math.max(quiver, most(u.step(raised(0.06, shin), 1 / 30, 0).by, before, u.moving));
  check('a jolt in a leg hardly shows', quiver < 0.012, mm(quiver));

  // skin that would fold over itself: faces that look the other way after a jump up and a hard landing
  for (const soft of [1, 2]) {
    u.firm(soft, false);
    const up = (x, f) => {
      const [a, b, c] = [0, 1, 2].map((q) => 3 * mesh.faces[f + q]),
        [e, g] = [b, c].map((o) => [0, 1, 2].map((q) => x[o + q] - x[a + q]));
      return [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]];
    };
    let folded = 0;
    for (let k = 0; k < 60; k++) {
      const { by } = u.step(raised(0.12 * Math.abs(Math.sin((Math.PI * k) / 15))), 1 / 30, 0),
        x = mesh.points.map((v, i) => v + by[i]);
      let many = 0;
      for (let f = 0; f < mesh.faces.length; f += 3) {
        const [now, home] = [up(x, f), up(mesh.points, f)];
        many += now[0] * home[0] + now[1] * home[1] + now[2] * home[2] < 0;
      }
      folded = Math.max(folded, many);
    }
    check(`skin does not fold in a jump, ${soft === 1 ? 'as it is' : 'twice as soft'}`, folded <= 5, `${folded} of ${mesh.faces.length / 3} faces`);
  }
  u.firm(1, false);
  for (let k = 0; k < 90; k++) u.step(stand, 1 / 30, 0);

  // the breath
  const out = u.step(stand, 1 / 30, 0).by.slice(),
    grown = [0.5, 1.5].map((air) => most(u.step(stand, 0, air).by, out, u.moving));
  check('half a litre of air can be seen', grown[0] > 0.004 && grown[0] < 0.013, mm(grown[0]));
  check('and more air better', grown[1] > 2 * grown[0], mm(grown[1]));
}
console.log(wrong ? `${wrong} wrong` : 'all right');
process.exit(wrong ? 1 : 0);
