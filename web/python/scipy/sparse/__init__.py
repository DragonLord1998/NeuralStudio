import numpy as np


class coo_matrix:
    """only what `connected_components` needs: which cells are filled"""

    def __init__(self, filled, shape):
        self.data, (self.row, self.col) = filled
        self.shape = shape
        self.row, self.col = np.asarray(self.row), np.asarray(self.col)


def diags(*_):
    """like splu in linalg.py: asked for by NeuralBody, not used here"""
    raise NotImplementedError("this part of SciPy is not in the browser")
