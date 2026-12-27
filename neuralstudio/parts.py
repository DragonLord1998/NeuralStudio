"""Finds the six other repos of the series: they lie beside this one, or their Python packages are installed.

python -m neuralstudio.parts    which commit of each part lies here, and with which one the studio was tested last"""

import importlib.util
import subprocess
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


def commit(folder):
    """the commit that a folder is at, with a + if something in it has been changed since; None if it is no repo of its own"""

    def git(*words):
        return subprocess.run(["git", "-C", str(folder), *words], capture_output=True, text=True, check=True).stdout.strip()

    try:
        if Path(git("rev-parse", "--show-toplevel")).resolve() != folder.resolve():
            return None
        return git("rev-parse", "HEAD")[:7] + ("+" if git("status", "--porcelain") else "")
    except (OSError, subprocess.CalledProcessError):
        return None


if __name__ == "__main__":
    print(f"{'NeuralStudio':22} {commit(ROOT) or 'no repo here'}")
    for line in (ROOT / "docs/tested-with.txt").read_text(encoding="utf-8").splitlines():
        name, tested = line.split()
        print(f"{name:22} {commit(BESIDE / name) or 'no repo here':13} tested with {tested}")
