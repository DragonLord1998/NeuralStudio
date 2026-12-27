"""Makes the movements that fit a character and a home: every seat, tap and door of its plan, with the rules of NeuralMotion.

    python tools/movements.py ../NeuralCharacterEngine/examples/alex.glb ../NeuralHome/home/flat.json build/moves/alex

One takes some ten seconds on an old laptop. Finished ones are kept, so a second run only makes what is new."""

import argparse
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
from neuralstudio import measure, people  # noqa: E402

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
    m.save(to)
    return f"{Path(to).name}: {time.process_time() - began:.0f} s"


def jobs(plan, folder):
    wishes = {}
    for t in plan["things"]:
        for u in t["uses"]:
            for _, w in measure.of_use(u):
                wishes[measure.file_name(w)] = w
    return [(w, str(folder / n)) for n, w in sorted(wishes.items()) if not (folder / n).exists()]


if __name__ == "__main__":
    a = argparse.ArgumentParser(description=__doc__)
    a.add_argument("character")
    a.add_argument("home", nargs="+")
    a.add_argument("folder", type=Path)
    a.add_argument("--processes", type=int, default=1)
    a.add_argument("--only", default="", help="only the movements of these things, with commas between them")
    a = a.parse_args()
    a.folder.mkdir(parents=True, exist_ok=True)
    todo = []
    for h in a.home:
        plan = json.loads(Path(h).read_text(encoding="utf-8"))
        if a.only:
            plan["things"] = [t for t in plan["things"] if t["id"] in a.only.split(",")]
        todo += [j for j in jobs(plan, a.folder) if j not in todo]
    print(f"{len(todo)} movements to make", flush=True)
    with mp.get_context("spawn").Pool(a.processes, begin, (a.character,)) as pool:
        for k, line in enumerate(pool.imap_unordered(make, todo), 1):
            print(f"{k}/{len(todo)} {line}", flush=True)
