"""Makes the movements that fit a character and a home: every seat, tap and door of its plan, with the rules of NeuralMotion.

    python tools/movements.py ../NeuralCharacterEngine/examples/alex.glb ../NeuralHome/home/flat.json build/moves/alex

One takes about a quarter of a minute on an old laptop. Finished ones are kept, so a second run only makes what is new; with --minutes it
stops in time, and the next run goes on.

    python tools/movements.py key ../NeuralCharacterEngine/examples/*.glb

prints a word that is another one as soon as such movements would come out differently, for whoever keeps them."""

import argparse
import hashlib
import importlib
import inspect
import json
import multiprocessing as mp
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from neuralstudio import parts  # noqa: E402

parts.python_parts()
import nce  # noqa: E402
from neuralhome import needs  # noqa: E402
from neuralstudio import people  # noqa: E402

FPS = 30
body = None


def begin(path):
    global body
    from neuralmotion import rules
    from neuralmotion.body import Body

    rules.every()
    body = Body(nce.load(path))


def make(job):
    """one movement; if a rule cannot do it, the site takes the ready movement instead"""
    try:
        return made(*job)
    except Exception as why:  # whatever it is, the others are still worth making
        return f"{Path(job[1]).name}: FAILED, {type(why).__name__}: {why}"


def made(w, to):
    from neuralmotion import edit, rules

    ready = importlib.import_module("neuralmotion.library")
    began, w = time.process_time(), dict(w)
    clip, reverse, head = w.pop("clip"), w.pop("reverse", False), w.pop("head", "left")
    name = clip if clip in rules.MADE else ready.LIKE.get(clip)
    if name not in rules.MADE:
        return f"{clip}: there is no movement like it"
    knows = inspect.signature(rules.MADE[name][0]).parameters
    w = {k: v for k, v in w.items() if k in knows}
    if head == "right" and "seat" in w:  # the rules lie down with the head to the left
        w["seat"] = [-w["seat"][0], *w["seat"][1:]]
    m = rules.make(name, body, fps=FPS, **w)
    if head == "right":
        m = edit.mirror(m)
    if reverse:
        m = people.backwards(m)
    m.about["made for"] = clip
    half = Path(to).with_suffix(".half")  # whoever stops this never leaves a broken file
    m.save(half)
    half.replace(to)
    return f"{Path(to).name}: {time.process_time() - began:.0f} s"


def jobs(plan, folder):
    wishes = {}
    for t in plan["things"]:
        for u in t["uses"]:
            for _, w in needs(u):
                wishes[people.file_name(w)] = w
    # seats first: there a movement that does not fit is seen most
    order = sorted(wishes.items(), key=lambda i: ("seat" not in i[1], i[0]))
    return [(w, str(folder / n)) for n, w in order if not (folder / n).exists()]


def key(characters):
    """from the characters, the files of NeuralMotion that make movements, and which movement stands for which; not from its lists and texts"""
    from neuralmotion import rules
    from neuralmotion.body import Body  # noqa: F401

    rules.every()
    files = [m.__file__ for name, m in sorted(sys.modules.items()) if name.startswith("neuralmotion.") and name != "neuralmotion.library"]
    like = json.dumps(importlib.import_module("neuralmotion.library").LIKE, sort_keys=True)
    return hashlib.sha256(b"".join(Path(f).read_bytes() for f in [*files, *sorted(characters)]) + like.encode()).hexdigest()[:20]


if __name__ == "__main__":
    if sys.argv[1:2] == ["key"]:
        raise SystemExit(print(key(sys.argv[2:])))
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument("character")
    a.add_argument("home", nargs="+")
    a.add_argument("folder", type=Path)
    a.add_argument("--processes", type=int, default=1)
    a.add_argument("--only", default="", help="only the movements of these things, with commas between them")
    a.add_argument("--minutes", type=float, default=0, help="stop after this time, whatever is still missing")
    a = a.parse_args()
    a.folder.mkdir(parents=True, exist_ok=True)
    todo = []
    for h in a.home:
        plan = json.loads(Path(h).read_text(encoding="utf-8"))
        if a.only:
            plan["things"] = [t for t in plan["things"] if t["id"] in a.only.split(",")]
        todo += [j for j in jobs(plan, a.folder) if j not in todo]
    print(f"{len(todo)} movements to make", flush=True)
    end = time.monotonic() + 60 * a.minutes if a.minutes else float("inf")
    with mp.get_context("spawn").Pool(a.processes, begin, (a.character,)) as pool:
        lines = pool.imap_unordered(make, todo)
        for k in range(len(todo)):
            try:
                line = lines.next(None if end == float("inf") else max(0.01, end - time.monotonic()))
            except mp.TimeoutError:
                print(f"The time is over: {len(todo) - k} are left for the next run", flush=True)
                break
            print(f"{k + 1}/{len(todo)} {line}", flush=True)
