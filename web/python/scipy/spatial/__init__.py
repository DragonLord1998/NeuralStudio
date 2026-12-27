import numpy as np


class cKDTree:
    """nearest points, found with a grid"""

    def __init__(self, data):
        self.data = np.asarray(data, float)

    def query(self, x, k=1):
        import mujoco

        x = np.asarray(x, float)
        one, q = k == 1, x.reshape(-1, self.data.shape[1])
        k = min(k, len(self.data))
        d, i = np.empty((len(q), k)), np.empty((len(q), k))
        a, b = np.ascontiguousarray(self.data), np.ascontiguousarray(q)
        mujoco.BRIDGE.nearest(*(mujoco.address(v) for v in (a, b, d, i)), len(a), len(b), a.shape[1], k)
        i = i.astype(np.int64)
        if one:
            return d[:, 0].reshape(x.shape[:-1])[()], i[:, 0].reshape(x.shape[:-1])[()]
        return d.reshape(*x.shape[:-1], k), i.reshape(*x.shape[:-1], k)
