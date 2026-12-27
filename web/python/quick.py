"""How the joints have to pull, worked out in JavaScript (web/sums.js): in Python that takes most of the time in the browser. `tests/engine.mjs` checks
that the character moves as before. Until NeuralCharacterEngine has it in its browser part."""

import mujoco
import numpy as np
from nce import body
from pyodide.ffi import to_js

js = lambda x: to_js(x, dict_converter=__import__("js").Object.fromEntries)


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


def install():
    from nce import living

    living.Balance = body.Balance = Balance
