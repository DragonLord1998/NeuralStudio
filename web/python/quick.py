"""The same engine, quicker: Python in the browser is about five times slower than usual, and a few functions of NeuralCharacterEngine take
most of the time. Here they are done in JavaScript, or for many bones at once, or less often. `tests/engine.mjs` checks that the character
moves as before. Until NeuralCharacterEngine has them, or is as quick by itself."""

import mujoco
import numpy as np
from nce import body, engine, limbs, motion, soul
from nce.rig import ARMS, CHEST, HEAD, HIPS, LEGS, NECK, SIDE, SPINE
from pyodide.ffi import to_js

js = lambda x: to_js(x, dict_converter=__import__("js").Object.fromEntries)
EFFORT = 4  # how hard the joints work in a movement is worked out in every so many pictures


# ---- how the joints pull ----
class Balance(body.Balance):
    def __init__(self, b):
        super().__init__(b)
        n, joints = self.n, len(body.PARTS) - 1
        self.out = np.zeros(4 * joints + 6)
        self.at_out, self.joints = mujoco.address(self.out), joints
        self.id = mujoco.BRIDGE.balance(
            self.d.id,
            js(
                dict(
                    feet=[k + 1 for k in body.FEET],
                    soles=[s.tolist() for s in b.brim],
                    total=b.total,
                    most=b.most.tolist(),
                    tired=body.TIRED,
                    rub=self.RUB,
                )
            ),
        )
        self.wide = n + 2

    def follow(self, what, at, part):
        n = self.n
        o = np.empty(3 * n + 3)
        mujoco.BRIDGE.follow(self.d.id, what, mujoco.address(o), *at.tolist(), part + 1, n)
        return o[: 3 * n].reshape(3, n), o[3 * n :]

    def point(self, part, at):
        return self.follow(0, at, part)

    def turn(self, part):
        return self.follow(1, self.d.xpos[part + 1], part)

    def solve(self, wishes, feet):
        n, rows = self.n, sum(len(w[0]) for w in wishes)
        block = np.empty(rows * self.wide + n)
        t, k = block[: rows * self.wide].reshape(rows, self.wide), 0
        for w, J, a in wishes:
            m = len(w)
            t[k : k + m, :n], t[k : k + m, n], t[k : k + m, n + 1] = J, w, a
            k += m
        block[rows * self.wide :] = self.given
        if self.last is None:  # somebody has begun anew
            mujoco.BRIDGE.forget(self.id)
        mujoco.BRIDGE.solve(self.id, mujoco.address(block), rows, self.at_out, n, float(feet[0]), float(feet[1]))
        q, self.last = self.joints, True
        self.effort = self.out[3 * q : 4 * q].copy()
        self.force[:] = self.out[4 * q :].reshape(2, 3)
        return self.out[: 3 * q].copy()


# ---- from one movement into another ----
def figure(rig):
    """the bones as limbs.js wants them"""
    if not hasattr(rig, "limbs_id"):
        n = len(rig.names)
        rig.limbs_id = mujoco.BRIDGE.limbs(
            js(
                dict(
                    up=[int(j) for j in rig.up],
                    rest=rig.rest.tolist(),
                    axes={str(j): a.ravel().tolist() for j, a in rig.axes.items()},
                    legs=[list(l) for l in LEGS],
                    arms=[list(a) for a in ARMS],
                    kids=[[int(k) for k in rig.kids(j)] for j in range(n)],
                    **{k: getattr(rig, k).tolist() for k in ("thigh", "shin", "upper", "fore", "arm")},
                    bends=[bool(b) for b in rig.bends],
                    **dict(HIPS=HIPS, SPINE=SPINE, CHEST=CHEST, NECK=NECK, HEAD=HEAD),
                )
            )
        )
    return rig.limbs_id


def mix(self, A, B, u):
    if u >= 1:
        return B
    if not hasattr(self, "id"):
        self.id, self.own = mujoco.BRIDGE.fade(), figure(self.rig)
    (R0, h0), (R1, h1), m = A, B, 9 * len(A[0])
    v = np.concatenate((R0.ravel(), h0, R1.ravel(), h1))
    mujoco.BRIDGE.mix(self.own, self.id, mujoco.address(v), float(u))
    return v[:m].reshape(-1, 3, 3), v[m : m + 3]


# ---- small things ----
def hands(self, R, dt, calm):
    """all fingers at once"""
    if not hasattr(self, "all_fingers"):
        lines = [(s, f, line, w, ("index", "middle", "ring", "little", "thumb").index(f)) for (s, f), (line, w) in self.fingers.items()]
        self.all_fingers = [w for *_, w, _ in lines]
        self.finger_bones = np.array([j for _, _, line, *_ in lines for j in line], int)
        self.finger_of = np.array([i for i, l in enumerate(lines) for _ in l[2]], int)
        bent = [np.cumsum((0.55, 0.8, 0.65) if f != "thumb" else (0.4, 0.5, 0.5))[: len(line)] for _, f, line, *_ in lines]
        self.finger_bend = np.concatenate(bent) if bent else np.zeros(0)
        self.finger_much = np.array([-SIDE[s] * (0.75 + 0.16 * n) * (0.35 if f == "thumb" else 1.0) for s, f, _, _, n in lines])
    if not self.all_fingers:
        return
    wander = np.array([w.step(dt) for w in self.all_fingers])
    a = (soul.CURL * (0.35 + 0.65 * calm) * self.finger_much * (1 + 0.30 * wander))[self.finger_of] * self.finger_bend
    c, s, M = np.cos(a)[:, None], np.sin(a)[:, None], R[self.finger_bones]
    R[self.finger_bones] = np.stack((M[:, :, 0] * c + M[:, :, 1] * s, M[:, :, 1] * c - M[:, :, 0] * s, M[:, :, 2]), 2)


class Work(body.Work):
    """how hard the joints work changes slowly: worked out now and then"""

    def see(self, R, hips, dt):
        self.wait = getattr(self, "wait", 0.0) + dt
        self.count = getattr(self, "count", -1) + 1
        if self.q is None or self.count % EFFORT == 0:
            wait, self.wait = self.wait, 0.0
            return super().see(R, hips, wait)
        return self.pull

    def forget(self):
        super().forget()
        self.count, self.wait = -1, 0.0


def on(self, c, t):
    """Motion.on without a loop over the bones"""
    key = id(c)
    if getattr(self, "own_key", None) != key:
        own = {c.roles[r]: k for k, r in enumerate(self.bones) if r in c.roles}
        row = np.zeros(len(c.parent), int)
        for j, p in enumerate(c.parent):
            row[j] = own[j] if j in own else row[p] if p >= 0 else len(self.bones)
        self.own_key, self.row = key, row
    q, h = self.at(t)
    return motion.matrices(np.concatenate((q, [[0.0, 0.0, 0.0, 1.0]])))[self.row], h * c.tall


class Playing(engine.Playing):
    """the first look at a movement, all of its pictures together: how low the skin comes in each"""

    def __init__(self, rig, m):
        self.rig, self.motion, self.t, self.leaving = rig, m, 0.0, False
        self.stay = m.parts.get("loop")
        feet = np.flatnonzero(np.isin(rig.main, [j for l in LEGS for j in rig.kids(l[2])]))
        some = np.r_[feet[:: max(1, len(feet) // 300)], np.arange(0, len(rig.v), max(1, len(rig.v) // 500))]
        n, c = len(m.hips), rig.c
        on(m, c, 0.0)
        R = motion.matrices(np.concatenate((m.turns, np.tile([0.0, 0.0, 0.0, 1.0], (n, 1, 1))), 1))
        h = m.hips * c.tall / rig.size
        low = lowest(rig, R, m.row, h, some)
        still = low - np.percentile(low, 20)
        up = np.maximum(0.0, -still)
        near = [
            np.roll(up, k) if m.loop else np.r_[np.repeat(up[0], max(k, 0)), up, np.repeat(up[-1], max(-k, 0))][max(-k, 0) :][:n]
            for k in (-2, -1, 0, 1, 2)
        ]
        self.lift = np.sum([a * w for a, w in zip(near, (0.1, 0.2, 0.4, 0.2, 0.1))], 0) - np.percentile(low, 20)


def lowest(rig, R, row, h, some):
    """the lowest of some points of the skin in every picture. Only heights are wanted: the second row of every turn is enough"""
    c = rig.c
    own = np.where(rig.real >= 0, rig.real, 0)
    U = R[:, row[own], 1]  # pictures x bones of the rig x 3
    for j in np.flatnonzero(rig.real < 0):
        U[:, j] = U[:, rig.up[j]]
    P = h[:, 1:2] + np.einsum("tkb,kb->tk", U[:, np.maximum(rig.up, 0)], rig.seg) @ rig.line.T  # how high the bones begin
    Q = (P[:, rig.own] + np.einsum("tjb,jb->tj", U[:, rig.own], rig.far)) * rig.size  # of every bone of the character
    x, b, w = c.file_points[some], c.bones[some], c.weights[some]
    # the turn and place that carry a point of the file: as Character.matrices makes them, only their second row
    A = c.matrices(np.tile(np.eye(3), (len(c.parent), 1, 1)), np.zeros((len(c.parent), 3)))
    p = np.einsum("jab,nb->nja", A[..., :3], x)[np.arange(len(x))[:, None], b] + A[b, :, 3]  # seen from its bone, in the axes of the room
    V = U[:, rig.own]
    y = sum(w[:, k] * (np.einsum("tnb,nb->tn", V[:, b[:, k]], p[:, k]) + Q[:, b[:, k]]) for k in range(b.shape[1]))
    return y.min(1) / rig.size


def install():
    from nce import living

    living.Balance = body.Balance = Balance
    engine.Work = body.Work = Work
    limbs.Fade.mix = mix
    soul.Soul.hands = hands
    motion.Motion.on = on
    engine.Playing = Playing
