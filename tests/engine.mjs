// Does the engine move a character in WebAssembly as it does natively? What the page brings along instead of MuJoCo's Python package and SciPy,
// and what it does quicker (web/python, web/physics.js), is compared with the originals.
//
//   python tools/build_site.py && node tests/engine.mjs [folder of the site]
//
//   PYTHON  how Python is called (default: python3); it needs numpy, scipy and mujoco
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url)),
  site = path.resolve(process.argv[2] || path.join(here, '..', 'site')),
  character = path.join(site, 'people/sam.glb'),
  trial = path.join(here, 'trial.py'),
  folder = mkdtempSync(path.join(tmpdir(), 'studio-'));
let bad = 0;
try {
  cpSync(path.join(site, 'engine'), folder, { recursive: true });
  for (const f of ['pyodide/pyodide.asm.wasm', 'mujoco/mujoco.wasm'])
    if (!existsSync(path.join(folder, f))) writeFileSync(path.join(folder, f), gunzipSync(readFileSync(path.join(folder, `${f}.gz`))));
  writeFileSync(path.join(folder, 'mujoco/package.json'), '{"type":"module"}');
  const load = (f) => import(pathToFileURL(f).href),
    { loadPyodide } = await load(path.join(folder, 'pyodide/pyodide.mjs')),
    { bridge } = await load(path.join(here, '..', 'web/physics.js')),
    mujoco = await (await load(path.join(folder, 'mujoco/mujoco.js'))).default({ wasmBinary: readFileSync(path.join(folder, 'mujoco/mujoco.wasm')) }),
    p = await loadPyodide({ indexURL: path.join(folder, 'pyodide/') });
  await p.loadPackage('numpy', { messageCallback() {} });
  p.unpackArchive(new Uint8Array(readFileSync(path.join(folder, 'world.zip'))), 'zip', { extractDir: '/world' });
  p.FS.writeFile('/world/trial.py', readFileSync(trial));
  p.FS.writeFile('/c.glb', readFileSync(character));
  p.globals.set(
    'BRIDGE',
    bridge(mujoco, () => p._module.HEAPU8.buffer),
  );
  const began = process.cpuUsage().user,
    page = JSON.parse(
      p.runPython(
        `import sys, json; sys.path.insert(0, '/world')\nimport mujoco; mujoco.BRIDGE = BRIDGE\nimport quick; quick.install()\nimport trial\njson.dumps(trial.trial('/c.glb'))`,
      ),
    ),
    spent = (process.cpuUsage().user - began) / 1e6,
    native = JSON.parse(execFileSync(process.env.PYTHON || 'python3', [trial, character], { maxBuffer: 1e8 }));
  // Off balance the smallest rounding grows, as in the real world: there the way has to be alike, and the end the same.
  const most = { 'a push': 0.005, 'after it': 0.03, 'a fall': 0.1, 'on the floor and up': Infinity };
  for (const [name, [rows, state]] of Object.entries(native)) {
    const far = Math.max(...rows.flatMap((r, i) => r.map((v, k) => Math.abs(v - page[name][0][i][k])))),
      ok = far <= (most[name] ?? 1e-4) && page[name][1] === state;
    if (!ok) bad++;
    console.log(
      `${ok ? 'ok ' : 'NOT'} ${name.padEnd(20)} at most ${(far * 1000).toFixed(3)} mm apart, ${state}${state === page[name][1] ? '' : `, but ${page[name][1]} here`}`,
    );
  }
  console.log(`     ${spent.toFixed(1)} s of processor time in WebAssembly`);
} finally {
  rmSync(folder, { recursive: true, force: true });
}
process.exit(bad ? 1 : 0);
