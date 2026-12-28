"""Puts the page together with what still has to be made for it: Python and the physics, the movements made to measure, and what is worked out about
the characters. All else is loaded from the other parts while the page runs (web/parts.js), and no file of theirs may lie in the site.

    python tools/build_site.py                      everything, into site/
    python tools/build_site.py --moves build/moves  with the movements that python -m neuralmotion home has made

The other repos of the series have to lie beside this one. Pyodide, NumPy and MuJoCo are fetched once, in the versions below, and compared
with their known sums; what is fetched stays in build/fetched."""

import argparse
import hashlib
import http.client
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.request
import zipfile
from base64 import b64encode
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from neuralstudio import parts  # noqa: E402

parts.python_parts()
from neuralmotion import homes  # noqa: E402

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
WAITS = 3, 10, 30  # seconds, before a server that refused or did not answer is asked again
HOMES, WHO = ("flat", "cabin"), ("alex", "sam")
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


def asked(address):
    """what lies there. A busy server refuses now and then, also with 403, and that is no reason to build nothing"""
    for wait in (*WAITS, None):
        print("fetching", address, flush=True)
        try:
            with urllib.request.urlopen(address, timeout=120) as answer:
                return answer.read()
        except (OSError, http.client.HTTPException) as e:  # OSError: also every answer that is an error
            code, why = getattr(e, "code", None), str(getattr(e, "reason", None) or e or "no answer")
        if wait is None or not (code is None or code in (403, 429) or code >= 500):
            raise SystemExit(f"{address} could not be fetched ({code or 'no answer'}: {why}); nothing was built")
        print(f"{code or 'no answer'}: {why}. Once more in {wait} s", flush=True)
        time.sleep(wait)


def fetched(name, folder):
    address, known = FETCHED[name]
    kind, wanted = known.split("-", 1)
    to = folder / name
    data = to.read_bytes() if to.is_file() else None
    if data is None:
        data = asked(address)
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
    """the studio's own part of the world. The page fetches the other parts itself"""
    return {f"neuralstudio/{p.name}": p.read_bytes() for p in (ROOT / "neuralstudio").glob("*.py") if p.name not in ("parts.py", "__main__.py")}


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


def licences(to):
    """of the studio and of what was fetched; the other parts bring their own"""
    shutil.copytree(ROOT / "docs/licences", to)
    shutil.copyfile(ROOT / "LICENSE", to / "NeuralStudio.txt")


def tell(who, folder, plans):
    """how many movements were made to measure for somebody, and whether some are still to come"""
    names = {homes.file_name(wish) for plan in plans for _, wish in homes.wishes(plan)}
    made, out = (sum((folder / n).with_suffix(end).is_file() for n in names) for end in (".json", ".why"))
    missing = len(names) - made - out
    print(f"Movements for {who}: {made} made, {out} left out because the ready one is no worse, {missing} missing")
    if missing and "GITHUB_ACTIONS" in os.environ:  # then it stands in the summary of the run
        print(f"::warning::{missing} movements for {who} are missing; the ready ones are used until a later build has made them")


def build(site, moves, folder):
    if gone := parts.missing():
        raise SystemExit("These repos have to lie beside this one: " + ", ".join(gone))
    if not shutil.which("node"):
        raise SystemExit("Building the page needs Node.js (https://nodejs.org), version 20 or later")
    if site.exists() and any(site.iterdir()) and not (site / "web/parts.js").is_file():
        raise SystemExit(f"{site} holds something else; it was left alone")
    old, site = site, site.with_name(site.name + ".new")  # the old one stays until the new one is complete
    shutil.rmtree(site, ignore_errors=True)
    shutil.copytree(ROOT / "web", site / "web")
    for name in ("index.html", "style.css", "icon.svg", "sw.js"):
        shutil.copyfile(ROOT / name, site / name)
    engine(site / "engine", folder)
    if moves:
        shutil.copytree(moves, site / "moves", ignore=shutil.ignore_patterns("*.why", "*.half"))
    index = homes.write(site / "moves")
    plans = [json.loads((BESIDE / f"NeuralHome/home/{h}.json").read_text(encoding="utf-8")) for h in HOMES]
    for clip, thing in homes.holes(index, plans).items():
        print(f"There is no movement {clip}; {thing} cannot be used that way")
    for who in WHO if moves else ():
        tell(who, moves / who, plans)
    node("freeze.mjs", site)
    licences(site / "licences")
    (site / ".nojekyll").write_text("")
    (site / "programs.json").write_text("{}\n")  # online the studio has its own; python -m neuralstudio can name others
    shutil.rmtree(old, ignore_errors=True)
    site.rename(old)
    return sum(p.stat().st_size for p in old.rglob("*") if p.is_file())


if __name__ == "__main__":
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("--to", type=Path, default=ROOT / "site")
    a.add_argument(
        "--moves", type=Path, help="the folder with the movements made to measure; without it the ready movements of NeuralMotion are used everywhere"
    )
    a.add_argument("--fetched", type=Path, default=ROOT / "build/fetched")
    a.add_argument("--key", action="store_true", help="only say a word that changes with the addresses and sums of what is fetched")
    a = a.parse_args()
    if a.key:
        print(hashlib.sha256(json.dumps(FETCHED, sort_keys=True).encode()).hexdigest()[:16])
    else:
        size = build(a.to.resolve(), a.moves, a.fetched)
        print(f"{a.to}: {size / 1e6:.0f} MB")
