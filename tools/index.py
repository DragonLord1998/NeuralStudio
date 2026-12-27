"""The list of all movements for the page and the world: which there are, what they are called, and what was made to measure for whom.

python tools/index.py build/moves"""

import importlib
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from neuralstudio import parts  # noqa: E402

parts.python_parts()


# What NeuralMotion takes instead does not fit here: beside the bed one would hop on the floor, or sit down on nothing
FAR_OFF = {"bed_jump", "bed_bounce"}


def write(folder):
    """copies the ready movements of NeuralMotion into the folder and writes index.json"""
    library = importlib.import_module("neuralmotion.library")
    ready, to = {}, folder / "ready"
    to.mkdir(parents=True, exist_ok=True)
    for name, path in library.library().items():
        d = json.loads(Path(path).read_text(encoding="utf-8"))
        about = d["about"]
        needs = "seat" if "seat" in about else "touch" if "touch" in about else None
        ready[name] = dict(label=about.get("label", name), needs=needs, loop=bool(d["loop"]), seconds=round(d["frames"] / d["fps"], 1))
        shutil.copyfile(path, to / Path(path).name)
    made = {p.name: sorted(q.name for q in p.glob("*.motion.json")) for p in sorted(folder.iterdir()) if p.is_dir() and p.name != "ready"}
    if not ready:
        raise SystemExit("There are no ready movements in NeuralMotion/motions")
    index = dict(ready=ready, like={k: v for k, v in library.LIKE.items() if v in ready and k not in FAR_OFF}, made=made)
    (folder / "index.json").write_text(json.dumps(index, separators=(",", ":")), encoding="utf-8")
    return index


def holes(index, homes):
    """what the plans of these homes ask for and nobody can do: {name of the movement: a thing that needs it}"""
    from neuralstudio import measure

    known = {*index["ready"], *index["like"], *FAR_OFF}
    return {w["clip"]: t["name"] for h in homes for t in h["things"] for u in t["uses"] for _, w in measure.of_use(u) if w["clip"] not in known}


if __name__ == "__main__":
    i = write(Path(sys.argv[1]))
    print(f"{len(i['ready'])} ready, made: " + ", ".join(f"{k} {len(v)}" for k, v in i["made"].items()))
