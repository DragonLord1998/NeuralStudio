"""Where a thing is that somebody holds: three rows of a matrix from the frame of the thing (its foot at zero, its front to +z) to the room."""

import numpy as np

UP = np.array([0.0, 1.0, 0.0])
GRIP = 0.075  # metres from the wrist to the middle of a closed hand, for somebody 1.7 m tall
THICK = 0.035  # from the bones of the palm to what lies in it
BOTH = ("cushion", "ukulele", "blanket")  # kinds of things that take two hands
PROPS = ("box", "shirt", "towel")  # and small things without a place of their own
STICKS = {"broom": (0.0, 0.93), "vacuum": (0.0, 0.93), "mop": (-0.8, 1.3)}  # where they touch the floor, and how far up a hand can be


def unit(v):
    return v / max(np.linalg.norm(v), 1e-9)


def hand(c, turns, places, s):
    """where a hand holds, where its fingers point, where its palm looks. In the common pose arms are level and palms look down"""
    j, out = c.roles[f"hand_{s}"], np.array([1.0 if s == "l" else -1.0, 0, 0])
    fingers, palm = turns[j] @ out, turns[j] @ -UP
    return places[j] + fingers * GRIP * c.height / 1.7, fingers, palm


def rows(X, Y, Z, at, grip):
    """axes of the thing in the room, and which point of the thing is where"""
    R = np.stack([X, Y, Z], 1)
    return np.concatenate([R, (np.asarray(at) - R @ np.asarray(grip, float))[:, None]], 1)


def matrix(c, turns, places, name, thing):
    """name: as the use calls it; thing: its row in the plan, or None for a small thing that is made for the hand"""
    right, left = hand(c, turns, places, "r"), hand(c, turns, places, "l")
    kind = thing["kind"] if thing else name
    high = thing["size"][1] if thing else 0.0
    if kind in STICKS:
        return stick(c, turns, right, left, *STICKS[kind], high or 1.0)
    if kind in (BOTH if thing else PROPS):
        X = unit(left[0] - right[0])
        Y = unit(UP - X * X[1])
        return rows(X, Y, np.cross(X, Y), (left[0] + right[0]) / 2, [0, high / 2, 0])
    p, fingers, palm = right
    if not thing:  # its fingers lie along -y, and the palm looks to +z
        return rows(np.cross(-fingers, palm), -fingers, palm, p, [0, 0, 0])
    a = np.arctan2(fingers[0], fingers[2])  # cups and books stay upright
    return rows(np.array([np.cos(a), 0, -np.sin(a)]), UP, np.array([np.sin(a), 0, np.cos(a)]), p + palm * THICK, [0, high / 2, 0])


def stick(c, turns, right, left, foot, reach, high):
    """it stands on the floor ahead, and the upper hand holds it"""
    top, low = (right, left) if right[0][1] > left[0][1] else (left, right)
    ahead = turns[c.roles["hips"]] @ [0, 0, 1.0]
    ahead = unit(ahead * [1, 0, 1])
    down = low[0] + ahead * 0.35
    down[1] = 0.0
    Y = unit(top[0] - down)
    Z = unit(ahead - Y * (ahead @ Y))
    if np.linalg.norm(top[0] - down) > reach * high:  # too short to reach the floor from there
        down = top[0] - Y * reach * high
    return rows(np.cross(Y, Z), Y, Z, down, [0, foot, 0])
