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
from nce import living

from . import held, measure, people
from .day import PAUSE, Day
from .errand import Broken, Errand

FAR = 50.0  # metres: nothing in a home is further away
HARDEST = 900.0  # newtons
SLOWEST, FASTEST = 0.25, 3.0  # times the usual speed of a movement
ALONE = 6.0  # seconds after the last touch until somebody who lives here goes on with the day
SLEEPS = ("bed_sleep", "sleep_side", "sleep_restless")
READY = "../NeuralMotion/motions"  # seen from the studio; what was made to measure lies in the studio's own `moves`
DROWSY = 4.0  # seconds until somebody who lies there and is left alone falls asleep
STUMBLES, QUIET = 2.5, 0.3  # seconds, and metres a second
HANGS, SETTLED = 0.36, 0.6  # metres over the floor: whose hips or chest are still higher after so many seconds of falling hangs over something
SLIDES, DRAWN, LIFTED = 2.0, 1.0, 4.0  # seconds, m/s, m/s2: such a body is drawn off to the free side, and made lighter, or it would stick there
STUCK, KNEELS = 0.3, 0.12  # seconds: then something stands in the way on that side, and it goes to another; whose knees are so low only leans there
RESTS, SLOW, LOOSE = 0.2, 0.12, 3.0  # seconds, m/s, radians a second: so still is still enough to plan the way up, even if an arm still moves
FREE = 1.8  # metres of floor that somebody needs who is pushed
STANDS = 1.5  # seconds until it steps out of something it was pushed into
REACH = 2.2  # metres: furniture further away cannot be bumped into
SEES = 4.5  # metres: so close a visitor is looked at
EFFORT = 4  # how hard the joints work changes slowly: it is looked at in every so many moments


try:
    from .lungs import Lungs
except ImportError:  # NeuralBody is not there: then somebody breathes as the engine has it
    Lungs = None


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
        self.lungs = Lungs and Lungs(self.engine, float(self.c.height))
        self.day, self.live, self.wait, self.evening = Day(seed), False, 0.0, False
        self.errand = self.after = None
        self.lift, self.lowering, self.within = 0.0, None, None  # the floor under its feet; the use of the bath that it stands in
        self.time, self.dt, self.heard, self.told = 0.0, 1 / 30, [], None
        self.alone, self.stood, self.took = 0.0, 0.0, None
        self.lies, self.asleep = 0.0, False
        self.visitor, self.glance, self.meets = None, 0.0, True
        self.moments = 0
        self.stumbling = self.sliding = self.stuck = self.resting = 0.0
        self.shoved = ()  # the parts of a body that hangs over something, while it is drawn off
        self.parts = {}
        c = self.c
        self.arm = {j: s for s in "lr" for j in range(len(c.names)) if self.hangs_on(j, c.roles[f"forearm_{s}"])}
        self.engine.place(*home.start)
        known = {*index["ready"], *index["like"]}
        self.missing = {(u["thing"], u["do"]) for u in home.uses if u["clip"] not in known}  # nobody has made a movement for that yet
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
        u = self.flat.use(str(m.get("thing")), str(m.get("what")))
        if not u or (u["thing"], u["do"]) in self.missing:
            raise Wrong("that cannot be done here")
        self.alone = 0.0
        self.start(lambda: Errand(self, u))

    def do_walk(self, m):
        at = place(m, size=2)
        self.alone = 0.0
        near = self.flat.near(at)
        self.start(lambda: Errand(self, spot=(float(near[0]), float(near[1]))))

    def do_stop(self, m):
        self.alone = 0.0
        self.start(None)
        if not self.errand and not self.engine.busy:
            self.engine.play(None)

    def do_live(self, m):
        self.live = bool(m.get("on"))
        self.wait = 0.5
        if not self.live and self.errand and self.errand.long is not None:
            self.do_stop(m)

    def do_breathe(self, m):
        if self.lungs:
            self.lungs.much = number(m, "much", 0, 2)

    def do_day(self, m):
        self.evening = bool(m.get("evening"))

    def do_part(self, m):
        """a door, a tap or a lamp was moved in the page"""
        self.parts[str(m.get("thing"))[:40], str(m.get("part"))[:40]] = number(m, "to", -10, 10)

    def do_play(self, m):
        name = m.get("name")
        if name not in self.index["ready"] and name not in nce.moves.ALL:
            raise Wrong("there is no such movement")
        self.alone = 0.0
        want = dict(
            name=name,
            loop=bool(m.get("loop")),
            speed=number(m, "speed", SLOWEST, FASTEST, 1.0),
            blend=number(m, "blend", 0.1, 3.0, 0.8),
        )
        self.start(lambda: Play(self, want))

    def do_pace(self, m):
        """speed and blending of the movement that is playing now"""
        if isinstance(self.errand, Play):
            self.errand.want |= dict(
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
        self.alone = 0.0
        self.surround()
        self.engine.push(self.bone(m), place(m) - [0, self.lift, 0], way / np.linalg.norm(way) * force)

    def freest(self, ways):
        """the direction in which the most floor is free, as far as somebody needs it who falls; of several alike the first"""
        x, z, _ = self.engine.place_and_heading
        at = self.flat.near((x, z))

        def free(way):
            u = way[[0, 2]] / max(np.hypot(way[0], way[2]), 1e-6)
            return next((d for d in np.arange(FREE, 0, -0.1) if self.flat.roomy(at, at + d * u) > 0), 0.0)

        return max(ways, key=free)

    def do_touch(self, m):
        self.alone = 0.0
        self.engine.touch(self.bone(m), place(m) - [0, self.lift, 0])

    def do_take(self, m):
        """A hand is led, everything else is pulled. Whoever walks comes along by the nearer hand, wherever one takes hold of them, and forgets
        where they were going. A light pull at somebody who sits or does something ends nothing"""
        b, at, e = self.bone(m), place(m) - [0, self.lift, 0], self.engine
        self.alone = 0.0
        side, u = self.arm.get(b), self.errand and self.errand.sits and self.errand.use
        hands = {s: e.places[self.c.roles[f"hand_{s}"]] for s in "lr"}
        if not side and e.walker.on and not e.settling:
            side = min("lr", key=lambda s: np.linalg.norm(hands[s] - at))
        self.surround()
        if side and not e.busy and not self.within and not (u and u.get("lie")):
            self.drop()
            self.took = side, hands[side] - at
            e.lead(side, hands[side])
        else:
            self.took = None, None
            e.hold(b, at)

    def do_to(self, m):
        if self.took:
            at = place(m) - [0, self.lift, 0]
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
        self.drop()
        self.lift, self.lowering, self.within = 0.0, None, None
        self.engine.place(*self.flat.start)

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
        name, made = measure.file_name(w), self.index["made"]
        for who in (self.name, *made):
            if name in made.get(who, ()):
                yield f"moves/{who}/{name}"
                break
        clip = w["clip"] if w["clip"] in self.index["ready"] else self.index["like"].get(w["clip"])
        if clip:
            yield f"{READY}/{clip}.motion.json"

    def fetch_ahead(self, w):
        for file in self.candidates(w):
            self.want(file)
            break

    def load(self, w):
        for file in self.candidates(w):
            self.want(file)
            while file in self.asked:
                yield
            if m := self.files.get(file):
                if file.startswith(READY) and w.get("head") == "right":  # they all lie down with the head to the left
                    m = people.mirrored(m)
                return people.backwards(m) if file.startswith(READY) and w.get("reverse") else m
        return None

    # ---- errands ----
    def start(self, make):
        """the next thing to do; what goes on now comes to its end first"""
        self.wait = 0.0
        now = self.errand
        if now and now.sits and not self.engine.busy:
            now.leaving, self.after = True, make
            return
        same = isinstance(now, Play) and make is not None
        self.drop(quiet=same)
        self.after = make

    def drop(self, quiet=False):
        """breaks off what it does"""
        now, self.errand, self.after = self.errand, None, None
        if now:
            now.run.close()
            if not quiet:
                self.tell(t="doing", phase=None)

    def lift_to(self, y):
        self.lowering = y

    def go_on(self):
        """one moment of the errand"""
        if not self.errand and self.after and not self.engine.busy:
            make, self.after = self.after, None
            self.errand = make()
        if not self.errand:
            return
        try:
            next(self.errand.run)
            return
        except StopIteration:
            pass
        except Broken as why:
            if str(why):
                self.tell(t="note", text=str(why))
            self.engine.then = None
        self.errand = None
        self.wait = self.day.dice.uniform(*PAUSE)
        self.tell(t="doing", phase=None)

    def tidy(self):
        """After a push it may stand where nobody stands: in the bath, or half in a table. Then it comes out by itself"""
        e = self.engine
        x, z, _ = e.place_and_heading
        if self.within and (e.busy or not self.errand):
            t = self.flat.things[self.within["thing"]]
            c, s, dx, dz = math.cos(t["turn"]), math.sin(t["turn"]), x - t["at"][0], z - t["at"][2]
            out = abs(c * dx - s * dz) > t["size"][0] / 2 + 0.1 or abs(s * dx + c * dz) > t["size"][2] / 2 + 0.1
            self.lift_to(0.0 if out else self.within["step"]["y"])
            if out:  # it has fallen over the edge
                self.within = None
        if self.errand or self.after or self.took or e.busy or e.settling or e.walker.on or e.state != "standing":
            self.stood = 0.0
            return
        self.stood += self.dt
        if self.stood < STANDS:
            return
        near = self.flat.near((x, z))
        if self.within or math.hypot(near[0] - x, near[1] - z) > 0.12:
            if self.within:
                near = self.within["step"]["stand"]
            self.errand = Errand(self, spot=(float(near[0]), float(near[1])))

    def choose(self):
        """somebody who lives here and was left alone does what there is to do"""
        e = self.engine
        if not self.live or self.errand or self.after or e.busy or self.took or self.alone < ALONE:
            return
        self.wait -= self.dt
        if self.wait > 0:
            return
        x, z, _ = e.place_and_heading
        found = self.day.next(self.possible(), self.evening, self.flat.room_of((x, z)))
        if found:
            self.errand = Errand(self, found[0], long=found[1])
        self.wait = 2.0

    def possible(self):
        """nobody showers in clothes without being asked"""
        return [u for u in self.flat.uses if not u.get("step") and (u["thing"], u["do"]) not in self.missing]

    def around(self, at, without=()):
        return self.flat.boxes(at[:2], REACH, True, without)[:, :7] - [0, self.lift, 0, 0, 0, 0, 0]

    def surround(self):
        """what it could bump into from here"""
        x, z, _ = self.engine.place_and_heading
        without = (self.errand.use["thing"],) if self.errand and self.errand.use and self.errand.sits else ()
        self.engine.boxes(self.around((x, z), without))

    def gaze(self):
        """now and then it looks at the visitor, more often when it has nothing else to do"""
        self.glance -= self.dt
        if self.glance <= 0:
            busy = getattr(self.errand, "phase", None) not in ("go", None)
            self.meets = self.day.dice.random() < (0.25 if busy else 0.7)
            self.glance = self.day.dice.uniform(2, 6)
        x, z, _ = self.engine.place_and_heading
        near = self.visitor is not None and not self.asleep and math.hypot(self.visitor[0] - x, self.visitor[2] - z) < SEES
        self.engine.look(self.visitor if near and self.meets else None)

    def rest(self):
        """falls asleep in bed, and wakes when it gets up or is touched"""
        now = self.errand
        in_bed = getattr(now, "phase", None) == "loop" and now.use and now.use["clip"] in SLEEPS
        self.lies = self.lies + self.dt if in_bed else 0.0
        asleep = min(self.lies, self.alone) > DROWSY
        if asleep != self.asleep:
            self.asleep = asleep
            if self.lungs:
                self.lungs.asleep = asleep
            self.tell(t="asleep", on=asleep)

    def while_using(self, u):
        """what a thing does to whoever uses it"""

    # ---- a moment ----
    def step(self, dt):
        """dt: seconds, best 1/60 to 1/30"""
        e = self.engine
        self.dt = dt = min(max(float(dt), 1e-3), 0.05)
        self.time += dt
        self.alone += dt
        self.tidy()
        self.choose()
        self.go_on()
        if self.lowering is not None:
            self.lift += np.clip(self.lowering - self.lift, -0.4 * dt, 0.4 * dt)
            if abs(self.lift - self.lowering) < 1e-3:
                self.lift, self.lowering = self.lowering, None
        self.moments += 1
        self.stumble(dt)
        if (e.busy or e.state == "led") and self.moments % 8 == 0:
            self.surround()
        self.slide(dt)
        self.rest()
        self.gaze()
        e.step(dt)
        self.heard = e.events
        now = dict(state=e.state, movement=e.now.motion.name if e.now else None)
        if e.events or now != self.told:
            self.told = now
            self.tell(t="state", **now, events=[n for n, _ in e.events])
        if self.lungs and self.moments % 30 == 0:
            self.tell(t="breath", rate=round(self.lungs.x[0], 1), litres=round(self.lungs.x[1] * self.lungs.quiet[1] * 1000, 2))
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

    def slide(self, dt):
        """Until NeuralCharacterEngine has it: what can be bumped into goes along with somebody who is thrown through a room, as the engine looks
        for the closest fourteen boxes only when the push begins (nce/living.py, tumble). And nobody stays hanging over a pot, a table or an arm
        of a chair: they slide off to where the floor is free"""
        e, body = self.engine, self.engine.living
        if not body.on:
            self.sliding, self.stuck, self.shoved = 0.0, 0.0, ()
            return
        if self.moments % 4 == 0:
            body.B.surround(living.around(body.things, body.d.xpos[1]))
        if body.phase != living.FALL or body.t < SETTLED or body.grip:
            return
        P, hips, chest = body.d.xpos * e.rig.size, 1, living.PART["chest"] + 1
        v = body.d.qvel[:3] * e.rig.size
        knees = P[[k + 1 for k in living.KNEES]]
        if self.sliding > SLIDES or max(P[hips][1], P[chest][1] - 0.15) < HANGS or knees[:, 1].max() < KNEELS:
            for part in self.shoved:
                body.push(part, 0, None)
            self.shoved = ()
            still = np.linalg.norm(v) < SLOW and np.abs(body.d.qvel[6:]).max() < LOOSE and not body.hits
            self.resting = self.resting + dt if still else 0.0
            if self.resting > RESTS:
                body.calm = 1.0
            return
        self.sliding += dt
        self.stuck = self.stuck + dt if np.hypot(v[0], v[2]) < 0.2 else self.stuck // STUCK * STUCK
        body.t, self.resting, self.shoved = SETTLED, 0.0, (hips - 1, chest - 1)  # it is still falling
        # feet first: they hang on the side it came from. Or away from what the chest leans on, or to the closest free floor
        at = P[hips][[0, 2]]
        ways = [w for w in (knees.mean(0)[[0, 2]] - at, at - P[chest][[0, 2]], self.flat.near(at) - at) if np.hypot(*w) > 0.1]
        ways = [*ways, *(w[::-1] * [1, -1] for w in ways), *(w[::-1] * [-1, 1] for w in ways)] or [np.ones(2)]
        a = math.atan2(*ways[int(self.stuck / STUCK) % len(ways)])
        pull = 12 * (DRAWN * np.array([math.sin(a), 0.0, math.cos(a)]) - v)
        pull *= min(1.0, 9.0 / max(np.linalg.norm(pull), 1e-6))
        pull[1] = LIFTED
        for part in self.shoved:
            body.push(part, (0.0, 0.0, 0.0), pull * e.weight / 2 / e.body.force)

    def pose(self):
        """how the bones lie now: bones x 12 numbers that carry the points of the file into the room, and 12 more for what it holds"""
        e, holds = self.engine, self.errand.holds if self.errand else None
        M = np.array(e.matrices, np.float32)
        head = dict(t="pose", time=round(self.time, 4), air=round(self.lungs.air, 4) if self.lungs else 0.0)
        if holds:
            H = held.matrix(self.c, e.turns, e.places, holds, self.flat.things.get(holds))
            M = np.concatenate((M, H[None].astype(np.float32)))
            head["holds"] = holds
        M[:, 1, 3] += self.lift
        self.out.append((head, M.astype("<f4").tobytes()))

    # ---- what goes out ----
    def tell(self, **m):
        self.out.append((m, None))

    def part(self, thing, part, to, seconds=None):
        """a door, a lamp: moves in the page"""
        self.parts[thing, part] = to
        self.tell(t="part", thing=thing, part=part, to=to, seconds=seconds)

    def act(self, thing, what, phase):
        """whatever moves of a thing while it is used"""
        self.tell(t="act", thing=thing, what=what, phase=phase)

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

    use, sits, holds, long = None, False, None, None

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
        m = name if name not in w.index["ready"] else (yield from w.load(dict(clip=name)))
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
            if any(n == "done" for n, _ in w.heard):
                if not q["loop"]:
                    return
                e.play(m, fade=min(q["blend"], 0.6))
