"""Movements made to measure: a seat is as high as it is, a tap where it is. They are worked out when the site is built (tools/movements.py)
and found again by their name, which says for whom, for what and from where."""

import hashlib
import math

TAKE = "lamp_touch"  # with this movement one takes something that stands about, and puts it back
LOW = 0.45  # metres: what lies lower is picked up


def seen_from(stand, place):
    """a place in the room as somebody sees it who stands there: metres to the left, up, ahead"""
    (x, z, a), (px, py, pz) = stand, place[:3]
    dx, dz = px - x, pz - z
    return [round(dx * math.cos(a) - dz * math.sin(a), 2), round(py, 2), round(dx * math.sin(a) + dz * math.cos(a), 2)]


def wanted(clip, stand, seat=None, touch=None, lie=False, **more):
    """what a movement has to fit. more: other options of its rule"""
    w = dict(clip=clip, **more)
    if seat:
        w["seat"] = seen_from(stand, seat)
        if lie:
            w["head"] = "left" if math.sin(seat[3] - stand[2]) > 0 else "right"
    if touch:
        w["touch"] = seen_from(stand, touch)
    return w


def of_use(u):
    """all the movements that a use of the home needs, one after the other: [(part of the errand, wanted), ...]"""
    out = []
    if s := u.get("step"):  # over the edge of the bath and back. The floor there is raised by the studio, so the step itself goes level
        out += [("over", wanted(s["clip"], s["stand"], up=0.0)), ("back", wanted(s["clip"], s["stand"], up=0.0, reverse=True))]
    if f := u.get("fetch"):
        at = u.get("touch") or [f[0] + 0.45 * math.sin(f[2]), 1.0, f[1] + 0.45 * math.cos(f[2])]
        out.append(("take", wanted("pick_up" if at[1] < LOW else TAKE, f, touch=at)))
    out.append(
        ("main", wanted(u["clip"], u["stand"], u.get("seat0") or u.get("seat"), None if u.get("fetch") else u.get("touch"), u.get("lie", False)))
    )
    return out


def file_name(w):
    """the same wish has the same name"""
    text = ";".join(f"{k}={w[k]}" for k in sorted(w))
    return f"{w['clip']}-{hashlib.sha1(text.encode()).hexdigest()[:8]}.motion.json"
