"""MuJoCo as NeuralCharacterEngine uses it, for Python in the browser: the same names and the same numbers as the module `mujoco` of pip,
worked out by the WebAssembly build of Google DeepMind (npm: @mujoco/mujoco). Only what the engine needs is here. Until NeuralCharacterEngine has it as its browser part.

Arrays of a model or a data are ordinary numpy arrays. Write into them (`d.qpos[:] = q`), do not replace them."""

import math

import numpy as np
from pyodide.ffi import to_js

__version__ = "4.2.0"
BRIDGE = None  # set by the page, see physics.js
GIVEN = ("qpos", "qvel", "qacc", "qfrc_applied", "xfrc_applied", "mocap_pos", "mocap_quat")
FOUND = ("qpos", "qvel", "qacc", "xpos", "xmat", "xipos", "cvel", "subtree_com", "qfrc_bias", "qfrc_passive", "ten_length")
TUNED = ("geom_size", "geom_rbound", "geom_aabb", "tendon_range")
WIDE = dict(xfrc_applied=6, mocap_pos=3, mocap_quat=4, xpos=3, xmat=9, xipos=3, cvel=6, subtree_com=3, geom_size=3, geom_aabb=6, tendon_range=2)


def address(a):
    return a.__array_interface__["data"][0]


def views(block, names, sizes):
    """{name: its part of the block}"""
    out, k = {}, 0
    for n, many in zip(names, sizes):
        v = block[k : k + many]
        out[n] = v.reshape(-1, WIDE[n]) if n in WIDE else v
        k += many
    return out


def pairs(names, sizes):
    return to_js([[n, s] for n, s in zip(names, sizes)])


class MjModel:
    @classmethod
    def from_xml_string(cls, words):
        self = cls()
        self.words = words
        self.connect()
        return self

    def connect(self):
        B = BRIDGE
        i = self.id = B.model(self.words)
        self.nq, self.nv, self.ngeom, self.nbody = (int(B.number(i, k)) for k in ("nq", "nv", "ngeom", "nbody"))
        for k in ("geom_contype", "geom_bodyid", "body_geomadr", "body_mocapid"):
            setattr(self, k, np.array(B.list(i, k).to_py(), int))
        self.qpos0 = np.array(B.list(i, "qpos0").to_py(), float)
        sizes = [len(B.list(i, k)) for k in TUNED]
        self.block = np.zeros(sum(sizes))
        B.tune(i, address(self.block), pairs(TUNED, sizes))
        self.__dict__.update(views(self.block, TUNED, sizes))

    def __getstate__(self):  # kept in a file: the words, and what was changed since
        return dict(words=self.words, block=self.block.copy())

    def __setstate__(self, s):
        self.words = s["words"]
        self.connect()
        self.block[:] = s["block"]


class Contact:
    def __init__(self, geom1, geom2, dist):
        self.geom1, self.geom2, self.dist = int(geom1), int(geom2), dist


class MjData:
    def __init__(self, model):
        self.model = model
        self.connect()

    def connect(self):
        B, m = BRIDGE, self.model
        i = self.id = B.data(m.id)
        given, found = ([int(B.size(i, k)) for k in names] for names in (GIVEN, FOUND))
        self.block = np.zeros(sum(found) + sum(given))
        # what is found comes first and is what the names mean; poses, speeds and accelerations are given from there too
        self.__dict__.update(views(self.block, FOUND, found))
        rest = views(self.block[sum(found) :], GIVEN[3:], given[3:])
        self.__dict__.update(rest)
        B.give(i, address(self.block), pairs(GIVEN[:3], given[:3]))
        B.more(i, address(self.block) + 8 * sum(found), pairs(GIVEN[3:], given[3:]))
        B.find(i, address(self.block), pairs(FOUND, found))

    def __getstate__(self):
        return dict(model=self.model, block=self.block.copy())

    def __setstate__(self, s):
        self.model = s["model"]
        self.connect()
        self.block[:] = s["block"]
        mj_forward(self.model, self)

    @property
    def contact(self):
        c = BRIDGE.contacts(self.id).to_py()
        return [Contact(*c[k : k + 3]) for k in range(0, len(c), 3)]

    @property
    def ncon(self):
        return len(BRIDGE.contacts(self.id)) // 3


class mjtObj:
    mjOBJ_BODY = 1


def set_mju_user_warning(tell):
    pass


def mj_name2id(m, kind, name):
    return int(BRIDGE.named(m.id, int(kind), name))


def mj_step(m, d):
    BRIDGE.step(d.id)


def mj_forward(m, d):
    BRIDGE.forward(d.id)


def mj_fwdPosition(m, d):
    BRIDGE.fwdPosition(d.id)


def mj_fwdVelocity(m, d):
    BRIDGE.fwdVelocity(d.id)


def mj_resetData(m, d):
    BRIDGE.resetData(d.id)


def mj_geomDistance(m, d, a, b, most, fromto=None):
    return BRIDGE.distance(d.id, int(a), int(b), most)


def _jac(kind, m, d, p, r, at, body):
    x, y, z = (float(v) for v in at)
    BRIDGE.jac(d.id, kind, 0 if p is None else address(p), 0 if r is None else address(r), x, y, z, int(body), m.nv)


def mj_jac(m, d, p, r, at, body):
    _jac(0, m, d, p, r, at, body)


def mj_jacDot(m, d, p, r, at, body):
    _jac(1, m, d, p, r, at, body)


def mj_jacBody(m, d, p, r, body):
    _jac(2, m, d, p, r, (0, 0, 0), body)


def mj_jacSubtreeCom(m, d, p, body):
    _jac(3, m, d, p, None, (0, 0, 0), body)


def mj_fullM(m, d, M):
    BRIDGE.masses(d.id, address(M), m.nv)


def mj_applyFT(m, d, force, torque, at, body, target):
    a = np.concatenate((np.ravel(force), np.ravel(torque), np.ravel(at), target)).astype(float)
    BRIDGE.applyFT(d.id, address(a), int(body), m.nv)
    target[:] = a[9:]


def mj_differentiatePos(m, v, dt, a, b):
    x = np.concatenate((a, b, np.zeros(m.nv)))
    BRIDGE.differ(m.id, address(x), float(dt), m.nq, m.nv)
    v[:] = x[2 * m.nq :]


def mju_mat2Quat(q, M):
    a, b, c, d, e, f, g, h, i = M.tolist()
    t = a + e + i
    if t > 0:
        w = 0.5 * math.sqrt(1 + t)
        k = 0.25 / w
        r = w, k * (h - f), k * (c - g), k * (d - b)
    elif a > e and a > i:
        x = 0.5 * math.sqrt(1 + a - e - i)
        k = 0.25 / x
        r = k * (h - f), x, k * (b + d), k * (c + g)
    elif e > i:
        y = 0.5 * math.sqrt(1 - a + e - i)
        k = 0.25 / y
        r = k * (c - g), k * (b + d), y, k * (f + h)
    else:
        z = 0.5 * math.sqrt(1 - a - e + i)
        k = 0.25 / z
        r = k * (d - b), k * (c + g), k * (f + h), z
    q[:] = r


def mju_quat2Mat(M, q):
    w, x, y, z = q.tolist()
    M[:] = (
        w * w + x * x - y * y - z * z, 2 * (x * y - w * z), 2 * (x * z + w * y),
        2 * (x * y + w * z), w * w - x * x + y * y - z * z, 2 * (y * z - w * x),
        2 * (x * z - w * y), 2 * (y * z + w * x), w * w - x * x - y * y + z * z,
    )  # fmt: skip
