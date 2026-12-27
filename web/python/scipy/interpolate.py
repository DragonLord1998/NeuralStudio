import numpy as np


class PchipInterpolator:
    """a curve through points that never swings beyond them (Fritsch and Carlson 1980, ends after Moler)"""

    def __init__(self, x, y, axis=0):
        x, y = np.asarray(x, float), np.asarray(y, float)
        self.x, self.y, n = x, y, len(x)
        h = np.diff(x).reshape(-1, *[1] * (y.ndim - 1))
        d = np.diff(y, axis=0) / h
        self.h, self.s = h, d
        if n == 2:
            self.d = np.concatenate((d, d))
            return
        w1, w2 = 2 * h[1:] + h[:-1], h[1:] + 2 * h[:-1]
        flat = (np.sign(d[1:]) * np.sign(d[:-1])) <= 0
        with np.errstate(divide="ignore", invalid="ignore"):
            inner = (w1 + w2) / (w1 / d[:-1] + w2 / d[1:])
        inner = np.where(flat, 0.0, inner)

        def end(h0, h1, d0, d1):
            e = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1)
            e = np.where(np.sign(e) != np.sign(d0), 0.0, e)
            return np.where((np.sign(d0) != np.sign(d1)) & (np.abs(e) > 3 * np.abs(d0)), 3 * d0, e)

        self.d = np.concatenate((end(h[:1], h[1:2], d[:1], d[1:2]), inner, end(h[-1:], h[-2:-1], d[-1:], d[-2:-1])))

    def __call__(self, t):
        t = np.asarray(t, float)
        q = t.ravel()
        k = np.clip(np.searchsorted(self.x, q, side="right") - 1, 0, len(self.x) - 2)
        wide = (-1, *[1] * (self.y.ndim - 1))
        h = self.h[k]
        u = (q - self.x[k]).reshape(wide)
        c = (3 * self.s[k] - 2 * self.d[k] - self.d[k + 1]) / h
        b = (self.d[k] - 2 * self.s[k] + self.d[k + 1]) / (h * h)
        return (self.y[k] + u * (self.d[k] + u * (c + u * b))).reshape(*t.shape, *self.y.shape[1:])
