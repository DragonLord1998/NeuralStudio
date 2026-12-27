"""What lies under the skin of a character, worked out beforehand for the page: how its soft parts hang and swing, and how chest and belly grow
with the breath. Both come from NeuralBody, which needs SciPy and seconds for this; web/under.js needs the file only."""

import json
import tempfile
from pathlib import Path

import numpy as np
from neuralbody.breathing import Chest
from neuralbody.tissue import SPRINGS, Tissue

APART = 0.020  # metres between the points of the soft layer: with 0.011 it looks hardly better and takes a page three times as long
PARTS = 3  # the skin over all depths of breath is a mixture of so many ways to move, within 0.13 mm
TRUNK, LEGS = 1.5, 0.5  # g: a jolt pulls at the flesh with so much at most; legs are firm, and stop with every step
STIRS = 1e-4  # metres: what the deepest breath moves less than that stays where it is


def pack(arrays):
    """a line of JSON that says where each array lies, {name: [kind, at, shape]}, then the arrays"""
    head, parts, at = {}, [], 0
    for name, v in arrays.items():
        v = np.asarray(v)
        kind = "b" if v.dtype == np.uint8 else "h" if v.dtype == np.int16 else "f" if v.dtype.kind == "f" else "i"
        data = v.astype({"b": "u1", "h": "<i2", "f": "<f4", "i": "<i4"}[kind]).tobytes()
        data += b"\0" * (-len(data) % 4)
        head[name] = [kind, at, list(v.shape)]
        parts.append(data)
        at += len(data)
    line = json.dumps(dict(arrays=head), separators=(",", ":")).encode()
    return line + b" " * (-(len(line) + 1) % 4) + b"\n" + b"".join(parts)


def tissue(c):
    """the file NeuralBody has for pages, and what a page needs to make the flesh softer or firmer than in it"""
    t = Tissue(c, apart=APART)
    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder) / "tissue"
        t.save(file)
        out = dict(tissue=np.frombuffer(file.read_bytes(), np.uint8))
    out["like"], out["own"] = t.net.static(t.hold)  # what every place is like, and how fast it swings
    legs = np.maximum(t.layer.region["thighs"], t.layer.region["calves"])
    out["bears"] = TRUNK + legs * (LEGS - TRUNK)
    names = ("tune1", "tune1_start", "tune2", "tune2_start")
    out |= {k: t.w[k] for k in (*names, "static", "start")}
    springs = np.load(SPRINGS)  # for a device that is too slow for the network
    return out | {f"alone_{k}": springs[k] for k in names}


def breath(c):
    """points of the file that move with the breath, and how, for the air in the lungs"""
    k = Chest(c)
    s = k.shape
    made = np.einsum("nk,nkab->nab", s.weights, c.made[s.bones])
    ways = np.einsum("nba,tnb->tna", made, k.table)[:, s.one]  # in the axes of the file, for its points
    at = np.flatnonzero(np.linalg.norm(ways, axis=2).max(0) > STIRS)
    u, much, v = np.linalg.svd(ways[:, at].reshape(len(ways), -1), full_matrices=False)
    v = v[:PARTS]
    most = np.abs(v).max(1, keepdims=True)
    return dict(
        air=k.steps * 1000, breath_at=at, breath=(u * much)[:, :PARTS] * most.T / 32767, breath_by=np.round(v / most * 32767).astype(np.int16)
    )


def file(c):
    """for a character as people.load gives it: its points are then in the order in which the page draws them"""
    return pack(tissue(c) | breath(c))
