"""Puts the whole studio together as a folder of plain files that any web server can serve, under any address.

    python tools/build_site.py                      everything, into site/
    python tools/build_site.py --moves build/moves  with the movements that tools/movements.py has made

The other repos of the series have to lie beside this one. Pyodide, NumPy and MuJoCo are fetched once, in the versions below, and compared
with their known sums; what is fetched stays in build/fetched."""

import argparse
import gzip
import hashlib
import io
import json
import shutil
import subprocess
import sys
import tarfile
import urllib.request
import zipfile
from base64 import b64encode
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools"))
from neuralstudio import parts  # noqa: E402

parts.python_parts()
import index as movements  # noqa: E402
import soft  # noqa: E402

BESIDE = parts.BESIDE
# name: (address, sum as the package registry or Pyodide's own list gives it)
FETCHED = {
    "pyodide.tgz": (
        "https://registry.npmjs.org/pyodide/-/pyodide-314.0.8.tgz",
        "sha512-74Wq1kXOC+CCEzAfxuRAO701nAcCMLjf8NrwvWpu8S41dVMXwXmLQ05dYB+F4e46AdnGo0oq7YHSVUpHsoarLQ==",
    ),
    "mujoco.tgz": (
        "https://registry.npmjs.org/@mujoco/mujoco/-/mujoco-4.2.0.tgz",
        "sha512-qNtsCHBSppTgkiOwdowduAUfDvF5witRrKwTle3HAT2NI1+tpjFdRc/VuWaZzplfSUDvZ1mmiPfj28xZk/Jy3A==",
    ),
    "numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl": (
        "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
        "sha256-opLB9dfYoiCM1elPxGdgTBMcq80vwU/tbu/eEh5/q98=",
    ),
}
PEOPLE = dict(alex=None, sam="MakeHuman")  # and with whose body data they were made
HOMES = ("flat", "cabin")
# of numpy and of Python's library only what the world could need; tools/freeze.mjs tries whether it lives without the rest
SPARE = (
    *("/tests/", "/_pyinstaller/", "/f2py/", "/distutils/", "/typing/", "/testing/", ".pyi", ".pxd", "/include/", "/doc/", "/conftest.py"),
    *("/numpy/fft/", "/numpy/polynomial/", "/numpy/core/", "/numpy/ctypeslib/", "/numpy/matlib.py", "/lapack_lite.", "/RECORD"),
)
SPARE_LIBRARY = (
    *("/_pyrepl/", "/unittest/", "/xmlrpc/", "/wsgiref/", "/multiprocessing/", "/xml/", "/html/", "/ensurepip/", "/venv/", "/sqlite3/", "/curses/"),
    *("/pdb.py", "/doctest.py", "/pydoc.py", "/imaplib.py", "/mailbox.py", "/ftplib.py", "/smtplib.py", "/poplib.py", "/pickletools.py"),
    *("/optparse.py", "/profile.py", "/cProfile.py", "/pstats.py", "/turtle.py", "/webbrowser.py", "/nturl2path.py"),
)
LETTERS = (
    "__init__",
    "aliases",
    "ascii",
    "latin_1",
    "idna",
    "punycode",
    "charmap",
    "cp437",
    "cp1252",
    "raw_unicode_escape",
    "unicode_escape",
    "utf_",
)


def fetched(name, folder):
    address, known = FETCHED[name]
    kind, wanted = known.split("-", 1)
    to = folder / name
    data = to.read_bytes() if to.is_file() else None
    if data is None:
        print("fetching", address, flush=True)
        with urllib.request.urlopen(address, timeout=120) as answer:
            data = answer.read()
    if b64encode(hashlib.new(kind, data).digest()).decode() != wanted:
        raise SystemExit(f"{name} is not the file it should be; nothing was built")
    folder.mkdir(parents=True, exist_ok=True)
    to.write_bytes(data)
    return data


def node(tool, *more):
    subprocess.run(["node", str(ROOT / "tools" / tool), *(str(m) for m in more)], check=True)


def from_tar(data, *names):
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        return [tar.extractfile("package/" + n).read() for n in names]


def packed(files):
    """{name: bytes} -> a zip, the same for the same files"""
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name in sorted(files):
            z.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), files[name], zipfile.ZIP_DEFLATED)
    return out.getvalue()


def lighter(box, spare):
    """a zip without what is spare"""

    def wanted(n):
        letters = n.startswith("encodings/") and not n.removeprefix("encodings/").startswith(LETTERS)
        return not letters and not n.endswith("/") and not any(s in "/" + n for s in spare)

    with zipfile.ZipFile(io.BytesIO(box)) as z:
        return packed({n: z.read(n) for n in z.namelist() if wanted(n)})


def python_files():
    """the world: the engine, the way finder, and the studio's own, with what stands in for MuJoCo and SciPy in the browser"""
    files = {}
    for folder, names in (
        (BESIDE / "NeuralCharacterEngine/nce", "nce"),
        (BESIDE / "NeuralHome/python/neuralhome", "neuralhome"),
        (ROOT / "neuralstudio", "neuralstudio"),
    ):
        for p in folder.glob("*.py"):
            if p.name not in ("demo.py", "parts.py", "__main__.py"):
                files[f"{names}/{p.name}"] = p.read_bytes()
    for name in ("__init__", "shape", "breathing"):  # of NeuralBody only how somebody breathes; the rest is worked out here or in the page
        files[f"neuralbody/{name}.py"] = (BESIDE / f"NeuralBody/neuralbody/{name}.py").read_bytes()
    for p in (ROOT / "web/python").rglob("*.py"):
        files[str(p.relative_to(ROOT / "web/python").as_posix())] = p.read_bytes()
    return files


def engine(to, folder):
    """Python and the physics, as they come; `frozen` makes them quick"""
    (to / "pyodide").mkdir(parents=True)
    (to / "mujoco").mkdir()
    box = fetched("pyodide.tgz", folder)
    start, code, wasm, library, lock = from_tar(box, "pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json")
    files = {
        "pyodide.mjs": start.replace(b"//# sourceMappingURL=pyodide.mjs.map", b""),
        "pyodide.asm.mjs": code,
        "pyodide.asm.wasm": wasm,
        "python_stdlib.zip": lighter(library, SPARE_LIBRARY),
        "pyodide-lock.json": json.dumps(dict(json.loads(lock), packages={})).encode(),
    }
    for n, data in files.items():
        (to / "pyodide" / n).write_bytes(data)
    code, wasm = from_tar(fetched("mujoco.tgz", folder), "mujoco.js", "mujoco.wasm")
    (to / "mujoco/mujoco.js").write_bytes(code)
    (to / "mujoco/mujoco.wasm").write_bytes(wasm)
    (to / "numpy.zip").write_bytes(lighter(fetched(next(n for n in FETCHED if n.startswith("numpy")), folder), SPARE))
    (to / "world.zip").write_bytes(packed(python_files()))


def people(to):
    """the characters, and how each of them stands at the start: they are on the page before the world has begun"""
    from neuralhome import Flat

    from neuralstudio import people

    to.mkdir()
    for name, made in PEOPLE.items():
        file = BESIDE / f"NeuralCharacterEngine/examples/{name}.glb"
        shutil.copyfile(file, to / file.name)
        c = people.load(file)
        (to / f"{name}.body").write_bytes(people.prepared(c))
        (to / f"{name}.soft.gz").write_bytes(gzip.compress(soft.file(c), 9, mtime=0))
        about = dict(bones=c.names, roles={k: int(v) for k, v in c.roles.items()}, stand={}, made=made)
        node("shape.mjs", BESIDE / "NeuralShaders/src", file, to / f"{name}.shape")
        for h in HOMES:
            about["stand"][h] = [round(float(v), 5) for v in people.standing(c, Flat(BESIDE / f"NeuralHome/home/{h}.json").start).ravel()]
        (to / f"{name}.json").write_text(json.dumps(about, separators=(",", ":")), encoding="utf-8")


def licences(to):
    to.mkdir()
    for repo in ("NeuralStudio", *parts.REPOS):
        shutil.copyfile((ROOT if repo == "NeuralStudio" else BESIDE / repo) / "LICENSE", to / f"{repo}.txt")
    for p in (ROOT / "docs/licences").glob("*.txt"):
        shutil.copyfile(p, to / p.name)
    shutil.copyfile(BESIDE / "NeuralHome/home/CREDITS.md", to / "NeuralHome-credits.md")


def build(site, moves, folder):
    if gone := parts.missing():
        raise SystemExit("These repos have to lie beside this one: " + ", ".join(gone))
    if not shutil.which("node"):
        raise SystemExit("Building the page needs Node.js (https://nodejs.org), version 20 or later")
    if site.exists() and any(site.iterdir()) and not (site / "files.json").is_file():
        raise SystemExit(f"{site} holds something else; it was left alone")
    old, site = site, site.with_name(site.name + ".new")  # the old one stays until the new one is complete
    shutil.rmtree(site, ignore_errors=True)
    shutil.copytree(ROOT / "web", site, ignore=shutil.ignore_patterns("python"))
    shutil.copytree(BESIDE / "NeuralShaders/src", site / "shaders")
    shutil.copytree(BESIDE / "NeuralBody/js", site / "body", ignore=shutil.ignore_patterns("*.json"))
    shutil.copytree(BESIDE / "NeuralHome/src", site / "house")
    shutil.copytree(BESIDE / "NeuralHome/home", site / "rooms", ignore=shutil.ignore_patterns("*.md"))
    engine(site / "engine", folder)
    people(site / "people")
    if moves:
        shutil.copytree(moves, site / "moves")
    index = movements.write(site / "moves")
    plans = [json.loads((BESIDE / f"NeuralHome/home/{h}.json").read_text(encoding="utf-8")) for h in HOMES]
    for clip, thing in movements.holes(index, plans).items():
        print(f"There is no movement {clip}; {thing} cannot be used that way")
    node("freeze.mjs", site)
    licences(site / "licences")
    (site / ".nojekyll").write_text("")
    # which files there are, and their sums: a second visit fetches only what has changed (sw.js)
    sums = {p.relative_to(site).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()[:12] for p in sorted(site.rglob("*")) if p.is_file()}
    for spare in ("sw.js", ".nojekyll"):
        sums.pop(spare, None)
    (site / "files.json").write_text(json.dumps(sums, indent=0), encoding="utf-8")
    worker = site / "sw.js"
    worker.write_text(worker.read_text(encoding="utf-8").replace("const FILES = {};", f"const FILES = {json.dumps(sums, separators=(',', ':'))};"))
    shutil.rmtree(old, ignore_errors=True)
    site.rename(old)
    return sum(p.stat().st_size for p in old.rglob("*") if p.is_file())


if __name__ == "__main__":
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--to", type=Path, default=ROOT / "site")
    a.add_argument("--moves", type=Path, help="the folder of tools/movements.py; without it the ready movements of NeuralMotion are used everywhere")
    a.add_argument("--fetched", type=Path, default=ROOT / "build/fetched")
    a = a.parse_args()
    size = build(a.to.resolve(), a.moves, a.fetched)
    print(f"{a.to}: {size / 1e6:.0f} MB")
