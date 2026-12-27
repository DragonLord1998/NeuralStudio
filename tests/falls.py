"""Throws Alex over 20 times, all over the flat, and writes down where the body was: tests/falls.json.gz. `node tests/view.mjs` plays that to the
eye and looks how much of it is seen. Only needed again when the engine falls differently.

    python tests/falls.py"""

import gzip
import json
from pathlib import Path

import numpy as np
from test_world import Page

ROLES = ("head", "chest", "hips", "thigh_l", "thigh_r", "shin_l", "shin_r", "foot_l", "foot_r")
MANY, EVERY = 20, 3  # falls; moments between two that are kept, of thirty a second


def fall(p, dice):
    """one push somewhere in the flat -> [[state, centimetres of all roles], ...], or None if nobody fell"""
    w, e, flat = p.w, p.w.engine, p.w.flat
    places = np.argwhere(flat.space > 0.25)
    z, x = places[dice.integers(len(places))]
    x, z = flat.corner + (np.array([x, z]) + 0.5) * flat.cell
    if flat.room_of((x, z)) is None:
        return None
    w.say(dict(do="place"))
    e.place(float(x), float(z), float(dice.uniform(-3, 3)))
    p.go(1)
    bones, rows = [w.c.roles[r] for r in ROLES], []
    a, chest = dice.uniform(0, 2 * np.pi), int(w.c.roles["chest"])

    def go(until):
        for k in range(900):
            if k % EVERY == 0:
                rows.append([e.state, np.round(100 * e.places[bones]).astype(int).ravel().tolist()])
            p.go(1 / 30)
            if until(k):
                return

    go(lambda k: k > 10)
    w.say(dict(do="push", bone=chest, at=e.places[chest].tolist(), way=[np.sin(a), 0.0, np.cos(a)], force=float(dice.choice([330, 750]))))
    go(lambda k: k > 15 and e.state == "standing" and not w.errand)
    return rows if any(state == "lying" for state, _ in rows) else None


if __name__ == "__main__":
    page, dice, falls = Page(), np.random.default_rng(5), []
    page.w.live = False
    while len(falls) < MANY:
        falls += [rows] if (rows := fall(page, dice)) else []
    data = json.dumps(dict(every=EVERY / 30, roles=ROLES, falls=falls), separators=(",", ":")).encode()
    Path(__file__).with_name("falls.json.gz").write_bytes(gzip.compress(data, 9, mtime=0))
