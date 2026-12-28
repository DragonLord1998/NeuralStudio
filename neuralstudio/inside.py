"""What the worker in the browser calls (web/worker.js): one world at a time, with plain text and bytes going in and out."""

import json

from neuralhome import Flat

from .world import World, from_file

world = None


def begin(name, character, plan, index, kept):
    global world
    world = None  # if this one fails, there is none
    world = World(name, character.to_bytes(), from_file(plan.encode(), Flat), json.loads(index), kept=kept.to_bytes() if kept else None)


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
