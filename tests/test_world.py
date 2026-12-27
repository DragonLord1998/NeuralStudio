"""The world without a browser: somebody at home walks to things, uses them, is pushed, is asked for something else, and is told nonsense.

    python -m unittest discover tests

Uses the ready movements of NeuralMotion; the site has the same ones made to measure. About a minute."""

import json
import math
import pickle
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
with tempfile.TemporaryDirectory() as folder:
    INDEX = movements.write(Path(folder))
kept = lru_cache(lambda who: (EXAMPLES / f"{who}.glb").read_bytes())
body = lru_cache(lambda who: people.prepared(people.load(kept(who))))


def inside(flat, p):
    """how deep a place is in the deepest piece of furniture, in metres; less than 0: outside of all"""
    deep = -9.0
    for x, y, z, w, h, d, a, _ in flat.boxes(walls=False):
        c, s, u, v = math.cos(a), math.sin(a), p[0] - x, p[2] - z
        deep = max(deep, min(w / 2 - abs(c * u - s * v), d / 2 - abs(s * u + c * v), h / 2 - abs(p[1] - y)))
    return deep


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
                    p = parts.ROOT / head["file"]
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


class Doors(unittest.TestCase):
    """a leaf that swings never goes through whoever is there"""

    def room(self, p, door, seconds, until=None):
        """time passes; gives the least distance between the middle of the body and the leaf, which moves as the page moves it"""
        t = p.w.flat.things[door]
        leaf = next(q for q in t["parts"] if q["id"] == "leaf")
        px, _, pz = leaf["pivot"]
        dx, dz = (np.sign(np.round(v, 1)) for v in (t["at"][0] - px, t["at"][2] - pz))
        dx, dz = (dx, 0) if abs(t["at"][0] - px) > abs(t["at"][2] - pz) else (0, dz)
        self.at, least, seen = getattr(self, "at", 0.0), 9.0, len(p.news)
        end, speed = self.at, 0.0
        for _ in range(round(seconds * 30)):
            done = p.go(1 / 30, until)
            for n in p.news[seen:]:
                if n["t"] == "part" and n["thing"] == door:
                    end, speed = n["to"], abs(n["to"] - self.at) / n["seconds"]
            seen = len(p.news)
            self.at += np.clip(end - self.at, -speed / 30, speed / 30)
            a = leaf["to"] * self.at
            way = t["size"][0] * np.array([dx * math.cos(a) + dz * math.sin(a), dz * math.cos(a) - dx * math.sin(a)])
            d = np.array(p.place[:2]) - [px, pz]
            least = min(least, np.linalg.norm(d - way * np.clip(d @ way / (way @ way), 0, 1)))
            if done:
                break
        return least

    def test_steps_aside(self):
        """the front door opens inwards, over the place where one takes its handle"""
        p = Page()
        for what, end in (("open", 1.0), ("close", 0.0)):
            p.w.say({"do": "use", "thing": "door_front", "what": what})
            begun = p.time
            self.assertGreater(self.room(p, "door_front", 60, lambda p: not p.w.errand and p.time > begun + 1), 0.2)
            self.assertIsNone(p.w.errand)
            self.assertEqual(p.w.parts["door_front", "leaf"], end)
        self.assertFalse(p.all("note"))

    def test_waits_for_a_door_that_opens_towards_it(self):
        """out of the bathroom: that door swings in"""
        for x in (-1.3, -2.2):
            p, self.at = Page(), 0.0
            p.w.engine.place(x, -3.1, 1.57)
            p.w.say({"do": "walk", "at": [-0.2, -3.1]})
            self.assertGreater(self.room(p, "door_bath", 20, lambda p: p.place[0] > -0.4), 0.2)
            self.assertGreater(p.place[0], -0.41)


class Pushes(unittest.TestCase):
    """a light push is caught with a step, a strong one ends on the floor, and nobody lies there for long"""

    def push(self, p, way, force, bone="chest"):
        j = int(p.w.c.roles[bone])
        p.w.say(dict(do="push", bone=j, at=(p.w.engine.places[j] + [0, p.w.lift, 0]).tolist(), way=way, force=force))
        seen, end = {}, p.time + 25
        while p.time < end and not (p.w.engine.state == "standing" and seen and not p.w.errand):
            p.go(1 / 30)
            state = "sliding" if p.w.shoved else p.w.engine.state
            seen[state] = seen.get(state, 0) + 1 / 30
        self.assertTrue(p.go(15, lambda q: q.w.engine.state == "standing" and not q.w.errand and q.w.stood > 1.6), "stands in the way")
        return seen

    def test_light_and_strong(self):
        for who in ("alex", "sam"):
            with self.subTest(who):
                p = Page(who)
                p.w.live = False
                p.go(1)
                seen = self.push(p, [0.2, 0, 1], 200)
                self.assertTrue({"stepping", "balancing"} & set(seen))
                self.assertNotIn("falling", seen)
                strong = [self.push(p, way, 800) for way in ([0, 0, -1], [1, 0, 0.2], [0, 0, 1], [-1, 0, 0])]
                falls = [seen["lying"] for seen in strong if "lying" in seen]
                self.assertGreaterEqual(len(falls), 2)
                self.assertLess(max(falls), 4.5)  # coming to rest, and the engine's own 2.0 to 3.2 s for the way up
                self.assertLess(max(seen.get("sliding", 0) for seen in strong), 2.1)

    def test_beside_furniture(self):
        """leaning against a thing nobody stumbles for half a minute, and they find their feet without a jerk"""
        way, at = [0.02852057432678691, -0.0021390313982203903, 0.2646062913766632], [1.7009377306175038, 1.252092018414228, 1.636810709003366]
        for wait in (4.0, 4.1, 4.3):  # each of them took 18 seconds and more; to the last digit, as the smallest difference grows
            p = Page()
            p.w.live = False
            p.go(wait)
            p.w.say(dict(do="push", bone=int(p.w.c.roles["chest"]), at=at, way=way, force=157.45835904195008))
            fastest, before, began = 0.0, p.w.engine.places.copy(), p.time
            while p.time < began + 20 and not (p.time > began + 1 and p.w.engine.state == "standing"):
                p.go(1 / 30)
                now = p.w.engine.places.copy()
                if p.w.stumbling == 0 and p.time > began + 1:
                    fastest = max(fastest, float(np.linalg.norm(now - before, axis=1).max()) * 30)
                before = now
            self.assertLess(p.time - began, 9)
            self.assertLess(fastest, 3.0)  # metres a second

    def thrown(self, p, thing, side, force=750):
        """from a metre beside a thing against it. -> where head, chest, hips and knees lie at the end, or None if nobody fell"""
        w, e, t = p.w, p.w.engine, p.w.flat.things[thing]
        middle = np.array([t["at"][0], t["at"][2]])
        x, z = p.w.flat.near(middle + side)
        side = np.array([x, z]) - middle
        w.say(dict(do="place"))
        e.place(float(x), float(z), math.atan2(-side[0], -side[1]))
        p.go(1)
        chest = int(w.c.roles["chest"])
        w.say(dict(do="push", bone=chest, at=e.places[chest].tolist(), way=[-side[0], 0, -side[1]], force=force))
        if not p.go(8, lambda q: q.w.engine.state == "lying"):
            return None
        p.go(12, lambda q: q.w.engine.state == "getting up")
        lies = e.up.lies
        P = e.rig.joints(*lies) * e.rig.size
        return {r: P[e.rig.own[w.c.roles[r]]] for r in ("head", "chest", "hips", "shin_l", "shin_r")}

    def test_nobody_hangs_over_things_or_lies_in_them(self):
        p = Page()
        p.w.live = False
        against = [("plant_big", (-1.0, -0.4)), ("plant_balcony", (-1.0, 0.0)), ("armchair", (0.8, 0.7)), ("coffee_table", (0.9, 0.8))]
        against += [("worktop_n", (0.0, 1.7)), ("bedside_n", (0.7, 0.0)), ("tv_board", (-1.2, -0.8)), ("dining_table", (-1.7, 0.0))]
        hang = []
        for thing, side in against:
            P = self.thrown(p, thing, np.array(side))
            if P is None:
                continue
            for r in ("head", "chest", "hips"):
                self.assertLess(inside(p.w.flat, P[r]), 0.05, f"{r} in {thing}")
            if P["hips"][1] > 0.4 and max(P["shin_l"][1], P["shin_r"][1]) > 0.15:
                hang.append(thing)
        self.assertLessEqual(len(hang), 1, hang)

    def test_a_push_goes_where_the_floor_is_free(self):
        p = Page()
        for x, z in ((1.9, 1.7), (0.2, 1.2), (-1.8, -1.2)):
            p.w.engine.place(x, z, 0.0)
            for a in np.arange(8) * np.pi / 4:
                ways = [np.array([np.sin(b), 0, np.cos(b)]) for b in (a, a + np.pi / 2, a - np.pi / 2)]
                room = [next(d for d in np.arange(1.8, -0.1, -0.1) if d <= 0 or p.w.flat.roomy((x, z), (x, z) + d * w[[0, 2]]) > 0) for w in ways]
                self.assertEqual(p.w.freest(ways).tolist(), ways[int(np.argmax(room))].tolist())
        p.w.say(dict(do="push", bone=int(p.w.c.roles["chest"]), at=[0, 1.2, 0], way=[[0, 0, 1], [1, 0, 0]], force=100))
        self.assertFalse(p.all("wrong"))
        p.w.say(dict(do="push", bone=int(p.w.c.roles["chest"]), at=[0, 1.2, 0], way=[[0, 0, 1], "x"], force=100))
        p.go(0.1)
        self.assertTrue(p.all("wrong"))


class Breath(unittest.TestCase):
    def test_faster_and_deeper_after_effort_and_calm_again(self):
        p = Page()
        w = p.w
        w.live = False
        p.go(5)
        calm = list(w.lungs.x)
        self.assertIn(round(calm[0]), range(9, 18))  # a minute
        w.say(dict(do="play", name="jump", loop=True))
        p.go(45)
        tired = list(w.lungs.x)
        self.assertGreater(tired[0], 1.35 * calm[0])
        self.assertGreater(tired[1], 1.6 * calm[1])
        w.say(dict(do="stop"))
        p.go(100)
        self.assertLess(w.lungs.x[0], 1.25 * calm[0])
        told = p.all("breath")
        self.assertGreater(max(n["rate"] for n in told), 1.35 * calm[0])
        self.assertTrue(all(0.3 < n["litres"] < 2 for n in told))

    def test_goes_in_and_out_and_as_much_as_asked(self):
        p = Page()
        w = p.w
        w.live = False

        def most(seconds):
            air = [w.lungs.air for _ in range(int(seconds * 30)) if p.go(1 / 30) is not None]
            self.assertGreaterEqual(min(air), 0)
            self.assertLess(max(abs(a - b) for a, b in zip(air, air[1:])), 0.08)  # litres in a thirtieth of a second
            return max(air)

        usual = most(12)
        self.assertTrue(0.3 < usual < 0.8, usual)
        w.say(dict(do="breathe", much=2))
        self.assertGreater(most(12), 1.5 * usual)
        w.say(dict(do="breathe", much=0))
        p.go(0.2)
        self.assertEqual(most(3), 0)


class Bed(unittest.TestCase):
    """the ready movements lie down with the head to the left, and were made for a bed that stands a little differently"""

    def lies(self, what):
        p = Page()
        u = p.w.flat.use("bed", what)
        p.w.say({"do": "use", "thing": "bed", "what": what})
        self.assertTrue(p.go(60, p.phase("loop")))
        p.go(1)
        roles, places = p.w.c.roles, p.w.engine.places
        x, _, z, a = u["seat"]
        head, hips = places[roles["head"]], places[roles["hips"]]
        self.assertLess(math.hypot(hips[0] - x, hips[2] - z), 0.2)
        up = head - hips
        self.assertGreater((up[0] * math.sin(a) + up[2] * math.cos(a)) / np.linalg.norm(up), 0.9)  # towards the pillow

    def test_from_this_side(self):
        self.lies("lie")

    def test_from_the_other_side(self):
        self.lies("lie_far")

    def test_falls_asleep_and_wakes_when_touched(self):
        p = Page()
        w, head = p.w, int(p.w.c.roles["head"])
        w.say(dict(do="look", at=[-3.5, 1.5, 0.5]))
        w.say(dict(do="use", thing="bed", what="lie"))
        self.assertTrue(p.go(60, p.phase("loop")))
        self.assertFalse(w.asleep)
        self.assertTrue(p.go(6, lambda q: q.w.asleep))

        def breaths(seconds):
            n, was = 0, w.engine.soul.phase
            for _ in range(int(seconds * 30)):
                p.go(1 / 30)
                n, was = n + (w.engine.soul.phase < was - 0.5), w.engine.soul.phase
            return n * 60 / seconds

        self.assertIn(round(breaths(40)), range(6, 12))  # in a minute
        w.say(dict(do="touch", bone=head, at=w.engine.places[head].tolist()))
        p.go(0.2)
        self.assertFalse(w.asleep)
        self.assertEqual([n["on"] for n in p.all("asleep")], [True, False])
        self.assertTrue(p.go(8, lambda q: q.w.asleep))
        w.say(dict(do="stop"))
        self.assertTrue(p.go(1, lambda q: not q.w.asleep))


class Held(unittest.TestCase):
    """hands that take hold of it"""

    def take(self, p, role, way=(0.0, 0.0, 0.0), seconds=0.0):
        w = p.w
        j = int(w.c.roles[role])
        at = w.engine.places[j] + [0, w.lift, 0]
        w.say(dict(do="take", bone=j, at=at.tolist()))
        for k in range(int(seconds * 30)):
            w.say(dict(do="to", at=(at + np.multiply(way, min(1, k / 30))).tolist()))
            p.go(1 / 30)

    def test_being_taken_counts_more_than_the_way_to_the_sofa(self):
        for role in ("hand_l", "chest", "thigh_r"):  # by the hand, wherever one takes hold
            with self.subTest(role):
                p = Page()
                p.w.say(dict(do="use", thing="sofa", what="sit"))
                self.assertTrue(p.go(5, lambda q: q.w.engine.state == "walking"))
                p.go(0.5)
                self.take(p, role, (0.5, 0, 0), 2)
                self.assertIsNone(p.w.errand)
                self.assertEqual(p.w.engine.state, "led")
                p.w.say(dict(do="free"))
                self.assertTrue(p.go(20, lambda q: q.w.engine.state == "standing" and not q.w.engine.busy))
                p.go(3)
                self.assertFalse(p.all("doing", phase="in"), "it went on to the sofa")

    def test_a_push_in_the_bath(self):
        p = Page()
        p.w.say(dict(do="use", thing="bathtub", what="shower"))
        self.assertTrue(p.go(60, p.phase("loop")))
        chest = int(p.w.c.roles["chest"])
        p.w.say(dict(do="push", bone=chest, at=p.w.engine.places[chest].tolist(), way=[1, 0, 0.2], force=260))
        out = lambda q: q.w.engine.state == "standing" and not q.w.errand and not q.w.within and q.w.lift == 0  # noqa: E731
        self.assertTrue(p.go(60, lambda q: out(q) and q.time > 5))
        p.go(3)
        near = p.w.flat.near(p.place[:2])
        self.assertLess(math.hypot(near[0] - p.place[0], near[1] - p.place[1]), 0.13, "it stands in something")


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

    def test_what_another_engine_made_is_left_out(self):
        old = pickle.dumps([people.made_by() + 1, "nothing of this", "fits any more"])
        self.assertEqual(len(people.engine(people.load(EXAMPLES / "sam.glb"), old).places), len(people.load(EXAMPLES / "sam.glb").names))

    def test_every_use_has_a_movement(self):
        plans = [json.loads((HOMES / f"{h}.json").read_text(encoding="utf-8")) for h in ("flat", "cabin")]
        self.assertEqual(movements.holes(INDEX, plans), {})


if __name__ == "__main__":
    unittest.main()
