// Makes Python start quickly in the page. Python from the box compiles two hundred files before it says a word, and then numpy and the world:
// a quarter of a minute on a slow device. Here all of that is done once, while the site is built:
//
//   start.bin   the memory of a Python that has just started, with the parts of its library that the world needs
//   python.zip  numpy and the studio's own part of the world as compiled files, without what nobody uses
//
//   node tools/freeze.mjs <folder of the site>
//
// At the end the frozen Python is started, and somebody has to walk, fall and get up in it: a build that does not work is no build.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { bridge } from '../../NeuralCharacterEngine/js/physics.js';

const site = path.resolve(process.argv[2]),
  engine = path.join(site, 'engine'),
  python = path.join(engine, 'pyodide'),
  bytes = (...p) => new Uint8Array(readFileSync(path.join(...p))),
  beside = path.resolve(import.meta.dirname, '../..'), // the other parts
  { loadPyodide } = await import(pathToFileURL(path.join(python, 'pyodide.mjs')).href),
  indexURL = python + path.sep;
const own = [homedir(), site, process.cwd(), process.argv[1]];
process.argv = ['node', 'studio']; // Python remembers how it was called, and what is frozen is for everybody to see

const mujoco = await (
  await import(pathToFileURL(path.join(engine, 'mujoco/mujoco.js')).href)
).default({ wasmBinary: bytes(engine, 'mujoco/mujoco.wasm') });

// somebody is at home for a while, so that everything the world uses has been used
const LIVE = `
def live():
    import json, sys
    import mujoco
    mujoco.BRIDGE = BRIDGE
    from nce import browser
    browser.install()
    from neuralstudio import inside
    class Bytes:
        def __init__(self, b): self.b = b
        def to_bytes(self): return self.b
    seen = set()
    def go(moments, until=None):
        for _ in range(moments):
            inside.step(1 / 30)
            for h in json.loads(inside.news()[0]):
                if h["t"] == "want":
                    inside.give(h["file"], Bytes(bytes(FILE(h["file"]).to_py())))
                if h["t"] == "state":
                    seen.add(h["state"])
            if until and until(): return
    inside.begin("alex", Bytes(bytes(FILE("../NeuralCharacterEngine/examples/alex.glb").to_py())), TEXT("../NeuralHome/home/flat.json"), TEXT("moves/index.json"), Bytes(bytes(FILE("../NeuralCharacterEngine/examples/alex.prepared.json").to_py())))
    go(5)
    inside.say(json.dumps(dict(do="play", name="wave", loop=False)))
    go(40)
    inside.say(json.dumps(dict(do="use", thing="sofa", what="sit")))
    go(45)
    chest = inside.world.c.roles["chest"]
    at = [float(v) for v in inside.world.engine.places[chest]]
    inside.say(json.dumps(dict(do="push", bone=chest, at=at, way=[0.9, 0, 0.4], force=750)))
    go(400, lambda: "getting up" in seen and inside.world.engine.state == "standing")
    if not {"walking", "falling", "lying", "getting up"} <= seen:
        raise SystemExit(f"the frozen world does not live as it should: {sorted(seen)}")
live()
`;
const live = (p) => {
  // the other parts, as the page fetches them
  for (const part of ['NeuralCharacterEngine', 'NeuralHome', 'NeuralBody', 'NeuralMotion'])
    for (const [name, { at, files }] of Object.entries(JSON.parse(readFileSync(path.join(beside, part, 'browser.json'))).python)) {
      for (const f of files) {
        p.FS.mkdirTree(path.posix.dirname(`/parts/${name}/${f}`));
        p.FS.writeFile(`/parts/${name}/${f}`, bytes(beside, part, at, f));
      }
    }
  p.runPython("import sys; sys.path.append('/parts')");
  p.globals.set(
    'BRIDGE',
    bridge(mujoco, () => p._module.HEAPU8.buffer),
  );
  const at = (f) => (f.startsWith('../') ? path.join(beside, f.slice(3)) : path.join(site, f));
  p.globals.set('FILE', (f) => bytes(at(f)));
  p.globals.set('TEXT', (f) => readFileSync(at(f), 'utf8'));
  p.runPython(LIVE);
};

// ---- once from the sources: what is used, and everything compiled ----
let p = await loadPyodide({ indexURL });
const PACKAGES = p.runPython('import site; site.getsitepackages()[0]');
for (const name of ['numpy.zip', 'world.zip']) p.unpackArchive(bytes(engine, name), 'zip', { extractDir: PACKAGES });
live(p);
const used = p.runPython(`
import sys
"\\n".join(sorted(n for n, m in list(sys.modules.items()) if ".zip/" in str(getattr(m, "__file__", ""))))`);
const packed = p.runPython(`
import importlib.util, io, zipfile
from importlib._bootstrap_external import _code_to_hash_pyc
from pathlib import Path
top, out = Path("${PACKAGES}"), io.BytesIO()
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for f in sorted(top.rglob("*")):
        name = f.relative_to(top).as_posix()
        if f.is_dir() or "__pycache__" in name or name.endswith(".pyi"):
            continue
        data = f.read_bytes()
        if name.endswith(".py"):  # numpy without its texts: they are a third of it
            code = compile(data, name, "exec", dont_inherit=True, optimize=2 if name.startswith("numpy/") else 0)
            name, data = name + "c", bytes(_code_to_hash_pyc(code, importlib.util.source_hash(data), False))
        z.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), data, zipfile.ZIP_DEFLATED)
out.getvalue()`);
writeFileSync(path.join(engine, 'python.zip'), packed.toJs());
for (const name of ['numpy.zip', 'world.zip']) rmSync(path.join(engine, name));

// ---- a Python that has just started ----
p = await loadPyodide({ indexURL, _makeSnapshot: true, env: { PYTHONOPTIMIZE: '2' } });
p.runPython(`
import importlib, sys
for name in """${used}""".split():
    try:
        importlib.import_module(name)
    except ImportError:
        pass  # a part of numpy that looks like the library
import gc, zipimport
sys.path_importer_cache.clear()  # the box of the library becomes smaller, see below
zipimport._zip_directory_cache.clear()
gc.collect()`);
{
  // What has been given back is still full of old text; zeros pack better. The memory must not grow: a new Python starts with this much
  const words = new Int32Array(p._module.HEAPU8.buffer);
  let top = words.length;
  while (!words[top - 1]) top--;
  p.globals.set('ROOM', 4 * (words.length - top) - (1 << 20));
  p.runPython(`
for size in (1 << 20, 1 << 18, 1 << 16, 1 << 14, 1 << 12, 1 << 10):
    held = [bytes(size) for _ in range(max(0, ROOM) // (size + 64))]
    del held
del ROOM, size`);
}
const start = p.makeMemorySnapshot(),
  text = Buffer.from(start.buffer);
for (const o of own)
  if (o.length > '/root'.length && text.includes(o)) throw Error('a path of this computer is in the frozen Python; nothing was built');
writeFileSync(path.join(python, 'start.bin.gz'), gzipSync(start, { level: 9 }));

// what is in the frozen memory needs no file any more
const smaller = p.runPython(`
import io, zipfile
frozen = {n.replace(".", "/") + e for n in """${used}""".split() for e in (".py", "/__init__.py")}
out = io.BytesIO()
with zipfile.ZipFile("/lib/python314.zip") as a, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as b:
    for n in a.namelist():
        if n not in frozen:
            b.writestr(zipfile.ZipInfo(n, (2026, 1, 1, 0, 0, 0)), a.read(n), zipfile.ZIP_DEFLATED)
out.getvalue()`);
writeFileSync(path.join(python, 'python_stdlib.zip'), smaller.toJs());

// ---- and does it live? ----
p = await loadPyodide({ indexURL, _loadSnapshot: start.slice() });
p.unpackArchive(bytes(engine, 'python.zip'), 'zip', { extractDir: PACKAGES });
live(p);
console.log(`Python starts from ${(start.length / 1e6).toFixed(0)} MB of memory, ${used.split('\n').length} parts of its library are in it`);
process.exit(0);
