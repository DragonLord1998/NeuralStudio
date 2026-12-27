"""Characters and their movements, from files or bytes, and what is worked out about them beforehand."""

import json
import pickle
import tempfile
from pathlib import Path

import mujoco
import nce
import nce.engine
import nce.rig
import numpy as np
from nce.gltf import Glb

TALL, WIDE = (1.40, 2.10), (0.85, 1.30)  # metres; how thick the flesh is, 1 is as in the file


def load(file):
    """a character from a path, or from the bytes of a .glb"""
    if not isinstance(file, (str, Path)):
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder) / "character.glb"
            p.write_bytes(bytes(file))
            return load(p)
    return once(nce.load(file), Glb(file).json)


def once(c, d):
    """Files share points between materials, and nce.load keeps a copy of all of them for each: that is three times the work for everybody.
    Afterwards the points are in the order in which the page reads them (NeuralShaders, src/glb.js)"""
    known, to, many, n = {}, [], 0, 0
    for node in d["nodes"]:
        if "mesh" not in node or "skin" not in node:
            continue
        for q in d["meshes"][node["mesh"]]["primitives"]:
            if q.get("mode", 4) != 4 or "JOINTS_0" not in q["attributes"]:
                continue
            key, size = json.dumps(q["attributes"], sort_keys=True), d["accessors"][q["attributes"]["POSITION"]]["count"]
            if key not in known:
                known[key], many = many, many + size
            to.append(np.arange(size) + known[key])
            n += size
    if n != len(c.file_points) or many == n:  # nothing is shared, or it was mended there
        return c
    to = np.concatenate(to)
    first = np.unique(to, return_index=True)[1]
    c.points, c.file_points, c.uv, c.bones, c.weights = (a[first] for a in (c.points, c.file_points, c.uv, c.bones, c.weights))
    c.faces = to[c.faces]
    return c


def standing(c, start):
    """bones x 12: how it stands at the start, as the world will show it first"""
    e = nce.Engine(c)
    e.place(*start)
    return np.asarray(e.matrices)


def prepared(c):
    """What the engine finds out about a body from its skin, for the file beside a character: that takes seconds in a browser"""
    rig = nce.rig.Rig(c)
    b = nce.engine.Body(rig)
    left = {"c", "v", "f", "main", "rig", "model", "data"}  # large, and quickly made again; what MuJoCo has made cannot be kept
    return pickle.dumps([{k: v for k, v in x.__dict__.items() if k not in left} for x in (rig, b)], 4)


def engine(c, kept=None):
    """an engine for this character; kept: what `prepared` gave for it"""
    if not kept:
        return nce.Engine(c)
    of_rig, of_body = pickle.loads(kept)

    def rig(c):
        r = Rig.__new__(Rig)
        r.__dict__.update(of_rig, c=c, v=c.points / of_rig["size"], f=c.faces, main=of_rig["own"][c.main()])
        return r

    def body(rig):
        b = Body.__new__(Body)
        b.__dict__.update(of_body, rig=rig)
        b.model = mujoco.MjModel.from_xml_string(b.words())
        b.data = mujoco.MjData(b.model)
        b.set(rig.stand, rig.base)
        b.part_legs()
        return b

    Rig, Body = nce.engine.Rig, nce.engine.Body
    nce.engine.Rig, nce.engine.Body = rig, body
    try:
        return nce.Engine(c)
    finally:
        nce.engine.Rig, nce.engine.Body = Rig, Body


def motion(data):
    """a .motion.json as bytes -> nce Motion"""
    with tempfile.TemporaryDirectory() as folder:
        p = Path(folder) / "a.motion.json"
        p.write_bytes(data)
        return nce.Motion.load(p)


def backwards(m):
    """the way back: a movement that begins where the other one ends"""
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
