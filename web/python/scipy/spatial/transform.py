import numpy as np


class Rotation:
    """many turns at once, kept as x, y, z, w"""

    def __init__(self, q, single):
        self.q, self.single = q, single

    @classmethod
    def from_quat(cls, q):
        q = np.asarray(q, float)
        many = q.reshape(-1, 4)
        return cls(many / np.linalg.norm(many, axis=1, keepdims=True), q.ndim == 1)

    @classmethod
    def from_matrix(cls, M):
        M = np.asarray(M, float)
        m = M.reshape(-1, 9)
        t = m[:, 0] + m[:, 4] + m[:, 8]
        a, b, c = m[:, 0], m[:, 4], m[:, 8]
        # four ways to work it out; the one with the largest first number is exact
        all4 = np.empty((4, len(m), 4))
        xy, xz, yz = m[:, 3] + m[:, 1], m[:, 6] + m[:, 2], m[:, 7] + m[:, 5]
        wx, wy, wz = m[:, 7] - m[:, 5], m[:, 2] - m[:, 6], m[:, 3] - m[:, 1]
        all4[0] = np.stack((1 - t + 2 * a, xy, xz, wx), 1)
        all4[1] = np.stack((xy, 1 - t + 2 * b, yz, wy), 1)
        all4[2] = np.stack((xz, yz, 1 - t + 2 * c, wz), 1)
        all4[3] = np.stack((wx, wy, wz, 1 + t), 1)
        q = all4[np.argmax(np.stack((a, b, c, t)), 0), np.arange(len(m))]
        return cls(q / np.linalg.norm(q, axis=1, keepdims=True), M.ndim == 2)

    @classmethod
    def from_rotvec(cls, v):
        v = np.asarray(v, float)
        r = v.reshape(-1, 3)
        a = np.linalg.norm(r, axis=1, keepdims=True)
        k = np.where(a > 1e-3, np.sin(a / 2) / np.maximum(a, 1e-300), 0.5 - a**2 / 48 + a**4 / 3840)
        return cls(np.concatenate((r * k, np.cos(a / 2)), 1), v.ndim == 1)

    def out(self, a):
        return a[0] if self.single else a

    def as_quat(self):
        return self.out(self.q.copy())

    def as_matrix(self):
        x, y, z, w = self.q.T
        rows = (x * x - y * y - z * z + w * w, 2 * (x * y - z * w), 2 * (x * z + y * w))
        rows += (2 * (x * y + z * w), y * y - x * x - z * z + w * w, 2 * (y * z - x * w))
        rows += (2 * (x * z - y * w), 2 * (y * z + x * w), z * z - x * x - y * y + w * w)
        return self.out(np.stack(rows, 1).reshape(-1, 3, 3))

    def as_rotvec(self):
        q = np.where(self.q[:, 3:] < 0, -self.q, self.q)
        s = np.linalg.norm(q[:, :3], axis=1, keepdims=True)
        a = 2 * np.arctan2(s, q[:, 3:])
        k = np.where(a > 1e-3, a / np.maximum(np.sin(a / 2), 1e-300), 2 + a**2 / 12 + 7 * a**4 / 2880)
        return self.out(q[:, :3] * k)
