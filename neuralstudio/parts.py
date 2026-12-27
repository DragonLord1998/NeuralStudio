"""Finds the six other repos of the series: they lie beside this one, or their Python packages are installed."""

import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BESIDE = ROOT.parent  # the folder that holds this repo
MODULES = dict(nce="NeuralCharacterEngine", neuralbody="NeuralBody", neuralmotion="NeuralMotion", neuralhome="NeuralHome/python")
REPOS = ("NeuralCharacterEngine", "NeuralBody", "NeuralMotion", "NeuralHome", "NeuralShaders")


def missing():
    return [name for name in REPOS if not (BESIDE / name).is_dir()]


def python_parts():
    """makes the copies beside this repo known to Python where nothing is installed"""
    for module, repo in MODULES.items():
        if not importlib.util.find_spec(module):
            sys.path.append(str(BESIDE / repo))
