"""The world without a browser: somebody at home walks to things, uses them, is pushed, is asked for something else, and is told nonsense.

    python -m unittest discover tests

Uses the ready movements of NeuralMotion; the site has the same ones made to measure. About a minute."""

import json
import math
import random
import sys
import tempfile
import unittest
from functools import lru_cache
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
from neuralstudio import parts  # noqa: E402

parts.python_parts()
import index as movements  # noqa: E402
from neuralhome import Flat  # noqa: E402

from neuralstudio import people  # noqa: E402
from neuralstudio.world import World  # noqa: E402

EXAMPLES = parts.BESIDE / "NeuralCharacterEngine/examples"
HOMES = parts.BESIDE / "NeuralHome/home"
folder = tempfile.TemporaryDirectory()
MOVES = Path(folder.name) / "moves"
INDEX = movements.write(MOVES)
kept = lru_cache(lambda who: (EXAMPLES / f"{who}.glb").read_bytes())
body = lru_cache(lambda who: people.prepared(people.load(kept(who))))


class Page:
    """does what the page does: brings files, and remembers the news"""

    def __init__(self, who="alex", home="flat", seed=1, brings=True):
        self.w = World(who, kept(who), Flat(HOMES / f"{home}.json"), INDEX, seed, body(who))
        self.news, self.time, self.brings = [], 0.0, brings
        self.go(0.2)

    def go(self, seconds, until=None):
        """time passes; True if `until` came true"""
        end = self.time + seconds
        while self.time < end:
            self.w.step(1 / 30)
            self.time += 1 / 30
            for head, data in self.w.news():
                if head["t"] == "want" and self.brings:
                    p = MOVES.parent / head["file"]
                    self.w.give(head["file"], p.read_bytes() if p.is_file() else None)
                elif head["t"] == "pose":
                    self.bones = np.frombuffer(data, "<f4").reshape(-1, 3, 4)
                    assert np.isfinite(self.bones).all()
                else:
                    self.news.append(head)
            if until and until(self):
                return True
        return False

    def all(self, t, **more):
        return [n for n in self.news if n["t"] == t and all(n.get(k) == v for k, v in more.items())]

    def phase(self, name):
        return lambda p: bool(p.w.errand) and p.w.errand.phase == name

    @property
    def place(self):
        return self.w.engine.place_and_heading

    @property
    def hips(self):
        w = self.w
        return w.engine.places[w.c.roles["hips"]] + [0, w.lift, 0]


class Uses(unittest.TestCase):
    def use(self, page, thing, what, long=70):
        page.news.clear()
        self.assertTrue(page.w.say(dict(do="use", thing=thing, what=what)))
        self.assertTrue(page.go(long, page.phase("loop")), f"{thing} {what}: never got there, {page.news[-4:]}")
        page.go(1.5)

    def leave(self, page):
        page.w.say(dict(do="stop"))
        self.assertTrue(page.go(25, lambda p: not p.w.errand and p.w.engine.state == "standing"), "does not get up again")

    def near(self, page, stand, far=0.12):
        x, z, _ = page.place
        self.assertLess(math.hypot(x - stand[0], z - stand[1]), far)

    def test_sits_and_gets_up(self):
        p = Page()
        self.use(p, "sofa", "sit")
        self.assertLess(p.hips[1], 0.75)
        self.assertLess(p.hips[0], -2.0)  # on the sofa, not before it
        self.leave(p)
        self.assertGreater(p.hips[1], 0.9)
        self.near(p, p.w.flat.use("sofa", "sit")["stand"])
        self.assertEqual([n["phase"] for n in p.all("act", thing="sofa")], ["in", "loop", "out"])

    def test_through_a_door_and_lies_down(self):
        p = Page()
        self.use(p, "bed", "lie")
        self.assertTrue(p.all("part", thing="door_bedroom", part="leaf", to=1.0))
        head = p.w.engine.places[p.w.c.roles["head"]]
        self.assertLess(abs(head[1] - p.hips[1]), 0.25)
        self.leave(p)

    def test_the_chair_goes_to_the_table(self):
        p = Page()
        u = p.w.flat.use("chair_nw", "sit")
        self.use(p, "chair_nw", "sit")
        p.go(1.2)
        self.assertLess(math.hypot(p.hips[0] - u["seat"][0], p.hips[2] - u["seat"][2]), 0.25)
        self.leave(p)
        self.near(p, u["stand"])

    def test_takes_a_book_along(self):
        p = Page()
        p.w.say(dict(do="use", thing="book_hall", what="read"))
        self.assertTrue(p.go(60, p.phase("loop")))
        self.assertEqual(p.w.errand.holds, "book_hall")
        at = p.bones[-1][:, 3] + p.bones[-1][:, :3] @ [0, 0.015, 0]
        hand = p.w.engine.places[p.w.c.roles["hand_r"]]
        self.assertLess(np.linalg.norm(at - hand), 0.16)
        self.assertEqual(len(p.bones), len(p.w.c.names) + 1)
        self.leave(p)
        self.assertEqual(len(p.bones), len(p.w.c.names))

    def test_steps_into_the_bath_and_out(self):
        p = Page()
        self.use(p, "bathtub", "shower")
        self.assertAlmostEqual(p.w.lift, 0.125, places=3)
        self.leave(p)
        self.assertAlmostEqual(p.w.lift, 0.0, places=3)
        self.near(p, (-1.9, -4.43), 0.3)

    def test_something_short_ends_by_itself(self):
        p = Page()
        p.w.say(dict(do="use", thing="door_bath", what="close"))
        self.assertTrue(p.go(60, lambda q: q.all("after")))
        self.assertTrue(p.all("act", phase="once"))

    def test_the_other_home_and_the_other_character(self):
        p = Page("sam", "cabin")
        self.use(p, "bed", "sit")
        self.assertLess(p.hips[1], 0.8)
        self.leave(p)


class Interrupted(unittest.TestCase):
    def test_something_else_is_asked_for(self):
        p = Page()
        p.w.say(dict(do="use", thing="sofa", what="sit"))
        self.assertTrue(p.go(40, p.phase("loop")))
        p.w.say(dict(do="use", thing="basin", what="wash"))
        self.assertTrue(p.go(60, lambda q: q.phase("loop")(q) and q.w.errand.use["thing"] == "basin"))
        acts = [(n["thing"], n["phase"]) for n in p.all("act")]
        self.assertLess(acts.index(("sofa", "out")), acts.index(("basin", "in")))

    def test_falls_while_washing(self):
        p = Page()
        p.w.say(dict(do="use", thing="basin", what="wash"))
        self.assertTrue(p.go(40, p.phase("loop")))
        chest = p.w.engine.places[p.w.c.roles["chest"]]
        p.w.say(dict(do="push", bone=int(p.w.c.roles["chest"]), at=chest.tolist(), way=[0.4, 0, 1], force=800))
        p.go(0.5)
        self.assertIsNone(p.w.errand)
        self.assertTrue(p.all("act", thing="basin", phase="out"), "the tap still runs")
        self.assertTrue(p.go(25, lambda q: q.w.engine.state == "standing" and not q.w.engine.settling))
        p.w.say(dict(do="walk", at=[1.0, 1.0]))
        self.assertTrue(p.go(40, lambda q: math.hypot(q.place[0] - 1, q.place[1] - 1) < 0.15))

    def test_changes_its_way(self):
        p = Page()
        p.w.say(dict(do="walk", at=[-1.4, -1.5]))
        p.go(1.5)
        p.w.say(dict(do="walk", at=[1.9, 1.0]))
        self.assertTrue(p.go(25, lambda q: math.hypot(q.place[0] - 1.9, q.place[1] - 1) < 0.15))

    def test_a_movement_that_does_not_come(self):
        p = Page(brings=False)
        p.w.say(dict(do="use", thing="sofa", what="sit"))
        p.go(12)  # it stands there and waits
        self.assertEqual(p.w.engine.state, "standing")
        for f in list(p.w.asked):
            p.w.give(f, None)
        p.go(0.2)
        for f in list(p.w.asked):
            p.w.give(f, b"no movement")
        p.go(0.5)
        self.assertTrue(p.all("note"))
        self.assertIsNone(p.w.errand)


class Alone(unittest.TestCase):
    def test_finds_something_to_do(self):
        p = Page(seed=4)
        p.w.say(dict(do="live", on=True))
        self.assertTrue(p.go(20, lambda q: q.w.errand is not None))
        self.assertTrue(p.go(60, lambda q: q.w.errand and q.w.errand.phase in ("loop", "once")))
        p.w.say(dict(do="live", on=False))
        self.assertTrue(p.go(40, lambda q: q.w.errand is None))

    def test_a_movement_on_the_spot(self):
        p = Page()
        p.w.say(dict(do="play", name="wave", loop=False))
        self.assertTrue(p.go(3, lambda q: q.w.engine.state == "playing"))
        self.assertTrue(p.go(20, lambda q: q.w.engine.state == "standing" and not q.w.errand))
        p.w.say(dict(do="play", name="squat", loop=True, speed=1.5, blend=0.3))
        p.go(12)
        self.assertEqual(p.w.engine.state, "playing")
        p.w.say(dict(do="stop"))
        self.assertTrue(p.go(6, lambda q: q.w.engine.state == "standing"))


class Messages(unittest.TestCase):
    def test_nonsense(self):
        p, dice = Page(), random.Random(5)
        before = p.place
        wrong = [
            "", "{", "[]", "7", "null", '{"do": 3}', '{"do": "__init__"}', '{"do": "step"}', '{"do": "use"}', b"\xff", None, 5,
            dict(do="use", thing="sofa", what="fly"), dict(do="walk", at=[1]), dict(do="walk", at=[float("nan"), 0]), dict(do="walk", at=["a", 0]),
            dict(do="walk", at=[1e9, 0]), dict(do="push", bone=999, at=[0, 1, 0], way=[1, 0, 0], force=9), dict(do="push", bone=0, at=[0, 1, 0], way=[0, 0, 0], force=9),
            dict(do="push", bone=True, at=[0, 1, 0], way=[1, 0, 0], force=9), dict(do="push", bone=0, at=[0, 1, 0], way=[1, 0, 0], force=float("inf")),
            dict(do="take", bone=-1, at=[0, 0, 0]), dict(do="play", name="../../secret"), dict(do="play", name=["wave"]), dict(do="play", name="wave", speed="fast"),
        ]  # fmt: skip
        for m in wrong:
            self.assertFalse(p.w.say(m), m)
        keys, values = (
            ["do", "at", "bone", "what", "thing", "name", "force", "way"],
            [None, 1, "x", [], [1, 2, 3], {}, True, -1, "stop", "to", "free"],
        )
        for _ in range(300):
            p.w.say({dice.choice(keys): dice.choice(values) for _ in range(4)})
        p.go(1.0)
        self.assertLess(math.hypot(p.place[0] - before[0], p.place[1] - before[1]), 0.05)
        self.assertTrue(all(len(n["text"]) <= 200 for n in p.all("wrong")))

    def test_a_push_is_never_too_hard(self):
        p = Page()
        p.w.say(dict(do="push", bone=int(p.w.c.roles["chest"]), at=[1.9, 1.3, 1.7], way=[1, 0, 0], force=1e12))
        p.go(20)
        self.assertLess(np.abs(p.hips).max(), 8)


class Prepared(unittest.TestCase):
    def test_begins_as_without_preparation(self):
        c = people.load(EXAMPLES / "alex.glb")
        out = []
        for e in (people.engine(c), people.engine(c, body("alex"))):
            e.place(0, 0, 0)
            e.push("chest", None, (300, 0, 120))
            for _ in range(45):
                e.step(1 / 30)
            out.append(np.array(e.places))
        np.testing.assert_allclose(*out, atol=1e-9)

    def test_every_use_has_a_movement(self):
        plans = [json.loads((HOMES / f"{h}.json").read_text(encoding="utf-8")) for h in ("flat", "cabin")]
        self.assertEqual(movements.holes(INDEX, plans), {})


if __name__ == "__main__":
    unittest.main()
