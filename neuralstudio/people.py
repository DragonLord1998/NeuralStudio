"""Movements: from bytes, the other way round, and the names of those that were made to measure."""

import hashlib
import tempfile
from pathlib import Path

import nce


def motion(data):
    """a .motion.json as bytes -> nce Motion"""
    with tempfile.TemporaryDirectory() as folder:
        p = Path(folder) / "a.motion.json"
        p.write_bytes(data)
        return nce.Motion.load(p)


def backwards(m):
    """the way back: a movement that begins where the other one ends (until `Motion` of NeuralCharacterEngine can do it, like `mirrored`)"""
    end = m.hips[-1] * [1, 0, 1]
    return nce.Motion(m.bones, m.turns[::-1], m.hips[::-1] - end, m.fps, m.loop, m.name + "_back", {}, dict(m.about))


def mirrored(m):
    """left and right changed over"""
    swap = {"l": "r", "r": "l"}
    about = {k: ([-v[0], *v[1:]] if k in ("seat", "travel") else v) for k, v in m.about.items() if k != "feet"}
    if "touch" in about:
        about["touch"] = [dict(t, hand=swap[t["hand"]], at=[-t["at"][0], *t["at"][1:]]) for t in about["touch"]]
    bones = [r[:-1] + swap[r[-1]] if r[-2:] in ("_l", "_r") else r for r in m.bones]
    return nce.Motion(bones, m.turns * [1, -1, -1, 1], m.hips * [-1, 1, 1], m.fps, m.loop, m.name + "_mirrored", dict(m.parts), about)


def file_name(w):
    """of the movement that was made for a wish of NeuralHome; the same wish has the same name"""
    text = ";".join(f"{k}={w[k]}" for k in sorted(w))
    return f"{w['clip']}-{hashlib.sha1(text.encode()).hexdigest()[:8]}.motion.json"
