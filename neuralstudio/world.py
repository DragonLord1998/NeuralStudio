"""The world of one page: a character at home, moved by the engine, with errands and a life of its own.

There is no network and no thread in here. Whoever runs it, a worker in the browser (web/worker.js) or a test, does three things:

    world = World("alex", character_bytes, plan, index)
    world.say({"do": "use", "thing": "sofa", "what": "sit"})     what somebody did in the page
    world.step(1 / 30)                                           a moment passes
    for head, data in world.news(): ...                          what the page has to know: a dict, and numbers as bytes or None

Files such as movements are asked for with {"t": "want", "file": ...}; `world.give(file, bytes or None)` brings them."""

import json
import math

import nce
import numpy as np
from neuralhome import LATER, Broken, Resident

from . import held, people

FAR = 50.0  # metres: nothing in a home is further away
HARDEST = 900.0  # newtons
SLOWEST, FASTEST = 0.25, 3.0  # times the usual speed of a movement
READY = "../NeuralMotion/motions"  # seen from the studio; what was made to measure lies in the studio's own `moves`
STUMBLES, QUIET = 2.5, 0.3  # seconds, and metres a second
FREE = 1.8  # metres of floor that somebody needs who is pushed
SEES = 4.5  # metres: so close a visitor is looked at
HURRY = 6  # so many times faster than in life do they get warm and sweat: nobody watches somebody jump for eight minutes
LOOKS = 3  # colour and sweat are told in every so many moments
EFFORT = 4  # how hard the joints work changes slowly: it is looked at in every so many moments


try:
    from neuralbody.blood import Life
except ImportError:  # NeuralBody is not there: then somebody breathes as the engine has it
    Life = None


class Wrong(ValueError):
    """the page asked for something that cannot be"""


def number(m, key, low, high, usual=None):
    v = m.get(key, usual)
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise Wrong(f"{key} is no number")
    return min(high, max(low, float(v)))


def place(m, key="at", size=3):
    v = m.get(key)
    if not isinstance(v, (list, tuple)) or len(v) != size:
        raise Wrong(f"{key} is no place")
    if any(isinstance(x, bool) or not isinstance(x, (int, float)) or not math.isfinite(x) or abs(x) > FAR for x in v):
        raise Wrong(f"{key} is no place in the room")
    return np.array(v, float)


class World:
    def __init__(self, name, character, home, index, seed=None, kept=None):
        """name: under which made movements lie (`moves/<name>/`); character: a .glb as bytes, or an nce Character; home: a neuralhome.Flat;
        index: moves/index.json as a dict; kept: the engine's prepared file for this character, if there is one: then it begins sooner"""
        self.name, self.index, self.flat = name, index, home
        self.c = nce.load(character, prepared=kept or False) if isinstance(character, (bytes, bytearray, memoryview)) else character
        self.out, self.files, self.asked = [], {}, set()
        self.engine = nce.Engine(self.c, effort_every=EFFORT)
        self.life = Life and Life(self.engine)
        if self.life:
            self.life.blood.pace = HURRY
        self.time, self.dt, self.told, self.took = 0.0, 1 / 30, None, None
        self.visitor, self.glance, self.meets = None, 0.0, True
        self.moments = 0
        self.stumbling = 0.0
        self.parts = {}
        c = self.c
        self.arm = {j: s for s in "lr" for j in range(len(c.names)) if self.hangs_on(j, c.roles[f"forearm_{s}"])}
        self.engine.place(*home.start)
        known = {*index["ready"], *index["like"]}
        self.missing = {(u["thing"], u["do"]) for u in home.uses if u["clip"] not in known}  # nobody has made a movement for that yet
        self.who = Resident(home, self.engine, self.load, self.tell, self.missing, seed)
        self.tell(
            t="hello",
            missing=sorted(self.missing),
            name=name,
            height=round(float(c.height), 3),
            weight=round(float(self.engine.weight), 1),
            bones=list(c.names),
            roles={k: int(v) for k, v in c.roles.items()},
            hands=sorted(self.arm),
            moves=self.movements(),
        )
        self.pose()

    def hangs_on(self, j, k):
        while j >= 0:
            if j == k:
                return True
            j = self.c.parent[j]
        return False

    # ---- what comes in ----
    def say(self, m):
        """a message of the page. Whatever is wrong with it, nothing happens but a message back"""
        try:
            if isinstance(m, str):
                m = json.loads(m)
            what = m.get("do") if isinstance(m, dict) else None
            do = getattr(self, f"do_{what}", None) if isinstance(what, str) and what.isidentifier() else None
            if do is None:
                raise Wrong("nothing of that name can be done")
            do(m)
            return True
        except (Wrong, ValueError, KeyError, TypeError, OverflowError, RecursionError) as why:
            self.tell(t="wrong", text=str(why)[:200])
            return False

    def do_use(self, m):
        self.who.use(str(m.get("thing")), str(m.get("what")))

    def do_walk(self, m):
        self.who.walk(place(m, size=2))

    def do_stop(self, m):
        self.who.stop()

    def do_live(self, m):
        self.who.live(bool(m.get("on")))

    def do_breathe(self, m):
        if self.life:
            self.life.much = number(m, "much", 0, 2)

    def do_day(self, m):
        self.who.evening = bool(m.get("evening"))

    def do_part(self, m):
        """a door, a tap or a lamp was moved in the page"""
        self.who.parts[str(m.get("thing"))[:40], str(m.get("part"))[:40]] = number(m, "to", -10, 10)

    def do_play(self, m):
        name = m.get("name")
        if name not in self.index["ready"] and name not in nce.moves.ALL:
            raise Wrong("there is no such movement")
        self.who.touched()
        want = dict(
            name=name,
            loop=bool(m.get("loop")),
            speed=number(m, "speed", SLOWEST, FASTEST, 1.0),
            blend=number(m, "blend", 0.1, 3.0, 0.8),
        )
        self.who.start(lambda: Play(self, want))

    def do_pace(self, m):
        """speed and blending of the movement that is playing now"""
        if isinstance(self.who.errand, Play):
            self.who.errand.want |= dict(
                speed=number(m, "speed", SLOWEST, FASTEST, 1.0), blend=number(m, "blend", 0.1, 3.0, 0.8), loop=bool(m.get("loop"))
            )

    def bone(self, m):
        b = m.get("bone")
        if isinstance(b, bool) or not isinstance(b, int) or not 0 <= b < len(self.c.names):
            raise Wrong("there is no such bone")
        return b

    def do_push(self, m):
        """way: a direction, or a list of them: then it goes where the floor is free"""
        ways = m.get("way")
        many = isinstance(ways, list) and ways and isinstance(ways[0], list)
        way = self.freest([place(dict(way=w), "way") for w in ways[:8]]) if many else place(m, "way")
        force = number(m, "force", 0, HARDEST)
        if np.linalg.norm(way) < 1e-6:
            raise Wrong("a push needs a direction")
        self.who.touched()
        self.who.surround()
        self.engine.push(self.bone(m), place(m) - [0, self.who.lift, 0], way / np.linalg.norm(way) * force)

    def freest(self, ways):
        """the direction in which the most floor is free, as far as somebody needs it who falls; of several alike the first"""
        x, z, _ = self.engine.place_and_heading
        at = self.flat.near((x, z))

        def free(way):
            u = way[[0, 2]] / max(np.hypot(way[0], way[2]), 1e-6)
            return next((d for d in np.arange(FREE, 0, -0.1) if self.flat.roomy(at, at + d * u) > 0), 0.0)

        return max(ways, key=free)

    def do_touch(self, m):
        self.who.touched()
        self.engine.touch(self.bone(m), place(m) - [0, self.who.lift, 0])

    def do_take(self, m):
        """A hand is led, everything else is pulled. Whoever walks comes along by the nearer hand, wherever one takes hold of them, and forgets
        where they were going. A light pull at somebody who sits or does something ends nothing"""
        b, at, e = self.bone(m), place(m) - [0, self.who.lift, 0], self.engine
        self.who.touched()
        side, u = self.arm.get(b), self.who.errand and self.who.errand.sits and self.who.errand.use
        hands = {s: e.places[self.c.roles[f"hand_{s}"]] for s in "lr"}
        if not side and e.walker.on and not e.settling:
            side = min("lr", key=lambda s: np.linalg.norm(hands[s] - at))
        self.who.surround()
        if side and not e.busy and not self.who.within and not (u and u.get("lie")):
            self.who.drop()
            self.took = side, hands[side] - at
            e.lead(side, hands[side])
        else:
            self.took = None, None
            e.hold(b, at)

    def do_to(self, m):
        if self.took:
            at = place(m) - [0, self.who.lift, 0]
            side, away = self.took
            if side:
                self.engine.lead(side, at + away)
            else:
                self.engine.pull(at)

    def do_free(self, m):
        if self.took:
            self.took = None
            self.engine.let_go()

    def do_look(self, m):
        """where the visitor is, or None: too far away to be seen"""
        self.visitor = None if m.get("at") is None else place(m)

    def do_place(self, m):
        """to the beginning, when something is stuck"""
        self.who.begin()

    # ---- files ----
    def want(self, file):
        if file not in self.files and file not in self.asked:
            self.asked.add(file)
            self.tell(t="want", file=file)

    def give(self, file, data):
        """a file that was asked for, or None: there is none"""
        self.asked.discard(file)
        m = None
        if data is not None:
            try:
                m = people.motion(bytes(data))
            except (ValueError, KeyError, TypeError) as why:
                self.tell(t="wrong", text=f"{file}: {why}")
        self.files[file] = m

    def candidates(self, w):
        """where a movement may lie, the best one first"""
        name, made = people.file_name(w), self.index["made"]
        for who in (self.name, *made):
            if name in made.get(who, ()):
                yield f"moves/{who}/{name}"
                break
        clip = w["clip"] if w["clip"] in self.index["ready"] else self.index["like"].get(w["clip"])
        if clip:
            yield f"{READY}/{clip}.motion.json"

    def load(self, w):
        for file in self.candidates(w):
            self.want(file)
            if file in self.asked:
                return LATER
            if m := self.files.get(file):
                if file.startswith(READY) and w.get("head") == "right":  # they all lie down with the head to the left
                    m = people.mirrored(m)
                return people.backwards(m) if file.startswith(READY) and w.get("reverse") else m
        return None

    def gaze(self):
        """now and then it looks at the visitor, more often when it has nothing else to do"""
        self.glance -= self.dt
        if self.glance <= 0:
            busy = getattr(self.who.errand, "phase", None) not in ("go", None)
            self.meets = self.who.day.dice.random() < (0.25 if busy else 0.7)
            self.glance = self.who.day.dice.uniform(2, 6)
        x, z, _ = self.engine.place_and_heading
        near = self.visitor is not None and not self.who.asleep and math.hypot(self.visitor[0] - x, self.visitor[2] - z) < SEES
        self.engine.look(self.visitor if near and self.meets else None)

    # ---- a moment ----
    def step(self, dt):
        """dt: seconds, best 1/60 to 1/30"""
        e = self.engine
        self.dt = dt = min(max(float(dt), 1e-3), 0.05)
        self.time += dt
        self.moments += 1
        self.who.held = bool(self.took)
        self.who.step(dt)
        if self.life:
            self.life.asleep = self.who.asleep
        self.stumble(dt)
        self.gaze()
        e.step(dt)
        now = dict(state=e.state, movement=e.now.motion.name if e.now else None)
        if e.events or now != self.told:
            self.told = now
            self.tell(t="state", **now, events=[n for n, _ in e.events])
        if self.life and self.moments % 30 == 0:
            self.tell(t="breath", rate=round(self.life.pace[0], 1), litres=round(self.life.pace[1], 2), beat=round(self.life.blood.beat))
        self.pose()

    def stumble(self, dt):
        """Until NeuralCharacterEngine has it: pushed against furniture, somebody can step and be pushed back by it for half a minute. After a while
        the first quiet moment with both feet on the floor is good enough: from there the engine puts the feet side by side as after any push, and
        `tidy` leads out of the furniture"""
        body = self.engine.living
        if not body.on or body.grip or self.engine.state not in ("balancing", "stepping"):
            self.stumbling = 0.0
            return
        self.stumbling += dt
        if self.stumbling > STUMBLES and self.engine.state == "balancing" and np.linalg.norm(body.d.qvel[:3]) < QUIET:
            body.rests = dt

    def pose(self):
        """how the bones lie now: bones x 12 numbers that carry the points of the file into the room, and 12 more for what it holds"""
        e, holds = self.engine, self.who.errand.holds if self.who.errand else None
        M = np.array(e.matrices, np.float32)
        head = dict(t="pose", time=round(self.time, 4))
        if self.life and self.moments % LOOKS == 0:
            head |= self.life.tell()  # breath, and colour and sweat of the skin
        elif self.life:
            head["air"] = round(self.life.litres, 4)
        if holds:
            H = held.matrix(self.c, e.turns, e.places, holds, self.flat.things.get(holds))
            M = np.concatenate((M, H[None].astype(np.float32)))
            head["holds"] = holds
        M[:, 1, 3] += self.who.lift
        self.out.append((head, M.astype("<f4").tobytes()))

    # ---- what goes out ----
    def tell(self, **m):
        self.out.append((m, None))

    def news(self):
        out, self.out = self.out, []
        return out

    def movements(self):
        """for the list in the page: name, label, and the use of this home it belongs to, if it needs a seat or something to touch"""
        by = {}
        for u in self.flat.uses:
            by.setdefault(u["clip"], u)
        rows = []
        for name, q in self.index["ready"].items():
            u = by.get(name)
            if q["needs"] and not u:
                continue  # nobody sits down on nothing
            rows.append(dict(name=name, label=q["label"], **({} if not q["needs"] else dict(thing=u["thing"], what=u["do"]))))
        rows += [dict(name=k, label=v) for k, v in nce.moves.ALL.items() if k not in self.index["ready"] and k != "idle"]
        return sorted(rows, key=lambda r: r["label"])


class Play:
    """a movement on the spot, once or again and again"""

    use, sits, holds, long, phase, quiet = None, False, None, None, None, True

    def __init__(self, world, want):
        self.w, self.want, self.leaving = world, want, False
        self.run = self.story()

    def story(self):
        w, e, q = self.w, self.w.engine, self.want
        name = q["name"]
        while e.busy or e.settling:
            yield
        if e.walker.on:
            x, z, a = e.place_and_heading
            e.walk((x, z), a)
            while e.walker.on:
                yield
        m = name if name not in w.index["ready"] else (yield from w.who.movement(dict(clip=name)))
        if m is None:
            raise Broken("This movement could not be loaded")
        w.tell(t="doing", phase="play", name=name)
        e.play(m, fade=q["blend"])
        usual = e.motion(m)
        while True:
            now = e.now or usual
            self.sits = bool(now.stay)
            speed = q["speed"]
            if e.now is usual and speed != 1.0:  # the engine lets it go on by dt; here it goes a little further, or back
                now.t = max(0.0, now.t + (speed - 1) * w.dt)
            yield
            if e.busy or e.walker.on:
                e.then = None
                raise Broken
            if self.leaving:
                self.sits = False
                e.play(None, fade=q["blend"])
                while usual.stay and e.now is usual:
                    yield
                return
            if any(n == "done" for n, _ in e.events):
                if not q["loop"]:
                    return
                e.play(m, fade=min(q["blend"], 0.6))
