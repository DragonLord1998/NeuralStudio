import numpy as np


def connected_components(graph, directed=True):
    """how many groups hang together, and the group of every point"""
    own, a, b = np.arange(graph.shape[0]), graph.row, graph.col
    while True:  # everybody takes the smallest number among the neighbours, and then the number of that one
        new = own.copy()
        np.minimum.at(new, a, own[b])
        np.minimum.at(new, b, own[a])
        new = new[new]
        if (new == own).all():
            break
        own = new
    first, group = np.unique(own, return_inverse=True)
    return len(first), group.ravel().astype(np.int32)
