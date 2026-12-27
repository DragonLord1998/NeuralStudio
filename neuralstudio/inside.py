"""What the worker in the browser calls (web/worker.js): one world at a time, with plain text and bytes going in and out."""

import json
import tempfile
from pathlib import Path

from neuralhome import Flat

from .world import World

MOMENT = 0.028  # seconds of the thirtieth that a moment has; the rest is for the messages

world = None


def begin(name, character, plan, index, kept):
    global world
    world = None  # if this one fails, there is none
    world = World(name, character.to_bytes(), flat(plan), json.loads(index), kept=kept.to_bytes() if kept else None)
    world.spare = MOMENT


def flat(plan):
    with tempfile.TemporaryDirectory() as folder:
        p = Path(folder) / "plan.json"
        p.write_text(plan, encoding="utf-8")
        return Flat(p)


def say(text):
    if world:
        world.say(text)


def give(file, data):
    if world:
        world.give(file, None if data is None else data.to_bytes())


def step(dt):
    world.step(dt)


def news():
    """-> text with a list of heads, and all numbers behind each other; `size` says how many bytes belong to a head"""
    heads, data = [], []
    for head, numbers in world.news() if world else ():
        if numbers is not None:
            head = dict(head, size=len(numbers))
            data.append(numbers)
        heads.append(head)
    return json.dumps(heads, separators=(",", ":")), b"".join(data)
