"""One character does a few things, always the same; the numbers are printed as JSON. tests/engine.mjs runs this natively and in the
WebAssembly that the page uses, and compares the two.

    python tests/trial.py ../NeuralCharacterEngine/examples/sam.glb"""

import json
import sys
from pathlib import Path


def trial(path):
    """{name: [[x, y, z of the hips, of the head and of the left hand] for some moments, state at the end]}"""
    import nce

    c = nce.load(path)
    e, out = nce.Engine(c), {}
    look = [c.roles[r] for r in ("hips", "head", "hand_l")]

    def run(name, moments):
        rows = []
        for k in range(moments):
            e.step(1 / 60)
            if k % 10 == 9:
                rows.append([round(float(v), 6) for v in e.places[look].ravel()])
        out[name] = [rows, e.state]

    run("standing", 60)
    e.play("wave")
    run("a movement", 120)
    e.walk((1.2, 0.8), 1.0)
    run("walking", 180)
    e.place(0, 0, 0)
    run("standing again", 30)
    e.push("chest", None, (0, 0, 180))
    run("a push", 30)
    run("after it", 150)
    e.push("chest", None, (700, 0, 300))
    run("a fall", 60)
    run("on the floor and up", 600)
    return out


if __name__ == "__main__":
    ROOT = Path(__file__).resolve().parents[1]
    sys.path.insert(0, str(ROOT))
    from neuralstudio import parts

    parts.python_parts()
    print(json.dumps(trial(sys.argv[1])))
