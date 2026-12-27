"""What a character does at home: it walks to a thing, uses it, and gets up again before it does anything else.

Every errand is a generator: each `yield` waits for the next moment of the world. That reads like a story, from top to bottom, and can be
broken off anywhere; the `finally` blocks then turn off the tap and put the broom down."""

import math

import numpy as np

from . import measure

AHEAD = 1.5  # metres: a door on the way opens when it is this close
LET = 1.6  # seconds until a door that opens is out of the way
FADE = 0.5  # seconds from standing into a movement
HURRY = 2.0  # so many times quicker a movement comes to the end of its round when somebody wants something else
HAND = 0.5  # so far into the movement of taking something the hand is at it
STEPS = (1.3, 2.7)  # seconds in which the floor rises while one steps over the edge of the bath
GLIDE = 1.0  # seconds in which a chair goes to the table and back


class Broken(Exception):
    """somebody or something came between: it fell, was held, or cannot get there"""


def level_turn(a):
    return (a + math.pi) % (2 * math.pi) - math.pi


def ease(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3 - 2 * t)


class Errand:
    """`world` gives: engine, flat, heard (names and details of what just happened), dt, tell(), load(), doors"""

    def __init__(self, world, use=None, spot=None, long=None):
        """use: one of the flat's uses; spot: only a place on the floor, (x, z) or (x, z, angle). long: seconds, None: until it is asked to stop"""
        self.w, self.use, self.spot, self.long = world, use, spot, long
        self.leaving = False  # somebody wants something else
        self.sits = False  # it cannot walk away at once
        self.phase, self.holds = None, None
        self.run = self.story()

    # ---- the story ----
    def story(self):
        w, u = self.w, self.use
        if u is None:
            yield from self.go(self.spot)
            return
        moves = dict(measure.of_use(u))
        for q in moves.values():
            w.fetch_ahead(q)  # while it walks there
        thing, name = u["thing"], u.get("holds")
        if "take" in moves:
            yield from self.go(u["fetch"])
            yield from self.once(moves["take"], u["fetch"], half=lambda: self.hold(name))
        try:
            if "over" in moves:
                stand, high = u["step"]["stand"], u["step"]["y"]
                yield from self.go(stand)
                yield from self.over(moves["over"], stand, 0.0, high)
                try:
                    yield from self.main(u, moves["main"])
                finally:
                    if w.engine.busy:
                        w.lift_to(0.0)
                a = stand[2]
                inside = [stand[0] + 0.65 * math.sin(a), stand[1] + 0.65 * math.cos(a), a]
                yield from self.over(moves["back"], inside, high, 0.0)
            else:
                yield from self.go(u["stand"])
                if name and "take" not in moves:  # it lies there, and is in the hand while it is used
                    self.hold(name)
                yield from self.main(u, moves["main"])
            if "take" in moves and not self.leaving:
                yield from self.go(u["fetch"])
                yield from self.once(moves["take"], u["fetch"], half=lambda: self.hold(None))
        finally:
            self.hold(None)
            w.tell(t="after", thing=thing)

    # ---- on the way ----
    def go(self, stand):
        """to a place on the floor, through doors that open in time"""
        w, e = self.w, self.w.engine
        self.say("go")
        tries = 0
        while True:
            x, z, a = e.place_and_heading
            to = [float(v) for v in stand[:2]]
            face = stand[2] if len(stand) > 2 else None
            if math.hypot(to[0] - x, to[1] - z) < 0.04 and (face is None or abs(level_turn(face - a)) < 0.12) and not e.busy:
                return
            way = w.flat.way((x, z), to)
            if way is None:
                raise Broken(f"There is no way to {self.name()}")
            doors = self.doors(way)
            yield from self.wait_up()
            e.boxes([])  # the way leads round everything already
            e.walk(way[1:] if len(way) > 1 else way, face)
            while True:
                yield
                for d in doors:
                    d()
                heard = dict(w.heard)
                if "arrived" in heard:
                    if heard["arrived"]["short"] < 0.2:
                        return
                    break
                if "interrupted" in heard or e.busy:
                    yield from self.wait_up()
                    break
                if e.state == "led":
                    raise Broken
            tries += 1
            if tries > 6:
                raise Broken(f"It does not get to {self.name()}")

    def wait_up(self):
        """until it stands on its own feet"""
        e = self.w.engine
        while e.busy or e.settling:
            yield

    def doors(self, way):
        """what lies across the way and can be opened: calls for every moment, each opens its door when it is close"""
        w, out = self.w, []

        def watch(thing, at):
            opened = [False]

            def look():
                x, z, _ = w.engine.place_and_heading
                if not opened[0] and math.hypot(x - at[0], z - at[1]) < AHEAD:
                    opened[0] = True
                    w.part(thing, "leaf", 1.0, 1.0)

            return look

        for t in w.flat.things.values():
            if any(p["id"] == "leaf" for p in t["parts"]):
                at = np.array([t["at"][0], t["at"][2]])
                for p, q in zip(way, way[1:]):
                    d = q - p
                    s = np.clip((at - p) @ d / max(d @ d, 1e-9), 0, 1)
                    if np.hypot(*(p + d * s - at)) < 0.6:
                        out.append(watch(t["id"], at))
                        break
        return out

    # ---- at the thing ----
    def play(self, wish, stand, fade=FADE):
        """a movement made to measure begins here"""
        w, e = self.w, self.w.engine
        m = yield from w.load(wish)
        if m is None:
            raise Broken(f"The movement for {self.name()} is not there")
        e.play(m, fade=fade)
        size, begun = e.rig.size, e.spot
        aim = (stand[0] / size, stand[1] / size, begun[2] + level_turn(stand[2] - begun[2]))
        self.home = lambda t: tuple(a + (b - a) * ease(t / 0.5) for a, b in zip(begun, aim))  # the last centimetres
        return m, e.now

    def watch(self, now, t):
        """one moment of a movement"""
        w, e = self.w, self.w.engine
        if t <= 0.6:
            e.spot = self.home(t)
        yield
        ended = e.now is now or now.leaving or any(name == "done" for name, _ in w.heard)
        if e.busy or not ended or e.walker.on:
            e.then = None  # it does not go on by itself with half a movement
            raise Broken

    def once(self, wish, stand, half=None):
        """a movement from its beginning to its end; `half` is called when the hand is there"""
        w, e = self.w, self.w.engine
        m, now = yield from self.play(wish, stand)
        t, long = 0.0, m.seconds
        while e.now is now:
            if half and now.t > HAND * long:
                half()
                half = None
            yield from self.watch(now, t)
            t += w.dt
        if half:
            half()

    def over(self, wish, stand, a, b):
        """over the edge of the bath: the floor there is higher"""
        w, e = self.w, self.w.engine
        self.sits = True
        _, now = yield from self.play(wish, stand, fade=0.3)
        t = 0.0
        while e.now is now:
            u = ease((now.t - STEPS[0]) / (STEPS[1] - STEPS[0]))
            w.lift = a + (b - a) * u
            yield from self.watch(now, t)
            t += w.dt
        w.lift = b
        self.sits = b > 0

    def main(self, u, wish):
        """in, round and round, out"""
        w, e = self.w, self.w.engine
        stand, thing, do = u["stand"], u["thing"], u["do"]
        high = self.sits
        e.boxes(w.around(stand, without=(thing,)))
        m, now = yield from self.play(wish, stand)
        plan = e.motion(m)
        assert plan is now
        parts, fps, t, spent = m.parts, m.fps, 0.0, 0.0
        if any(a[2] == "once" for a in u.get("acts", ())):
            w.act(thing, do, "once")
        if "loop" not in parts:
            self.say("once")
            while e.now is now:
                yield from self.watch(now, t)
                t += w.dt
            return
        a, b = (k / fps for k in parts["loop"])
        self.sits = True
        self.say("in")
        w.act(thing, do, "in")
        table = u["seat"] if u.get("seat0") and u.get("seat") else None
        out = False
        try:
            while now.t < a and not (now.leaving and self.leaving):
                yield from self.watch(now, t)
                t += w.dt
                if self.leaving and not u.get("seat") and now.t < 0.6:
                    now.leaving = True
            self.say("loop")
            w.act(thing, do, "loop")
            if table:
                yield from self.slide(now, stand, u["seat0"], table, 0.0, 1.0)
            while not self.leaving and (self.long is None or spent < self.long):
                w.while_using(u)
                yield from self.watch(now, 9.0)
                spent += w.dt
            self.say("out")
            w.act(thing, do, "out")
            out = True
            if table:
                yield from self.slide(now, stand, u["seat0"], table, 1.0, 0.0)
            e.play(None)
            while e.now is now:
                if now.t < b:  # nobody waits for the end of a long round
                    now.t = min(b, now.t + HURRY * w.dt)
                yield from self.watch(now, 9.0)
        finally:
            if not out:
                w.act(thing, do, "out")
            self.sits = high

    def slide(self, now, stand, seat0, seat, a, b):
        """the chair goes to the table with whoever sits on it: the feet stand as they stood to the seat"""
        w, e = self.w, self.w.engine
        size, t = e.rig.size, 0.0
        dx, dz, turn = stand[0] - seat0[0], stand[1] - seat0[2], level_turn(seat[3] - seat0[3])
        base = e.spot[2]
        begin = base if a == 0 else base - turn
        while t < GLIDE:
            t += w.dt
            u = a + (b - a) * ease(t / GLIDE)
            c, s = math.cos(turn * u), math.sin(turn * u)
            x = seat0[0] + (seat[0] - seat0[0]) * u + dx * c + dz * s
            z = seat0[2] + (seat[2] - seat0[2]) * u - dx * s + dz * c
            e.spot = (x / size, z / size, begin + turn * u)
            yield from self.watch(now, 9.0)

    # ---- for the page ----
    def hold(self, name):
        self.holds = name

    def name(self):
        u = self.use
        return "this place" if u is None else self.w.flat.things[u["thing"]]["name"].lower()

    def say(self, phase):
        self.phase = phase
        u = self.use
        self.w.tell(t="doing", phase=phase, thing=u and u["thing"], what=u and u["do"], label=u and u["label"])
