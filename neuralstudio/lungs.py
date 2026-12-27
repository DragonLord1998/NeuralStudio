"""How somebody breathes here. NeuralBody says how much air the work asks for, with a debt that is paid back afterwards; the engine lifts chest and
shoulders with each breath, and the page lets the skin above the lungs grow by the same air."""

import math

from neuralbody.breathing import Breath

USUAL = 1.70  # metres; NeuralBody's numbers for lungs are for somebody of this height
STANDING = 0.2  # what the engine calls the work of somebody who only stands: that costs next to nothing
HARD = 1.8  # times what is on top of it: a walk is then a fifth of the most somebody can do for minutes, jumping a third and more
FASTER = 0.4  # NeuralBody makes breaths deeper first and faster only in hard work. Here the same air goes into both from the start
DEEPEST = 3.2  # times a quiet breath; shoulders would go up to the ears
ASLEEP = 9.0  # breaths a minute
FOLLOWS = 3.0  # seconds


class Lungs:
    """takes the place of the numbers by which the engine breathes

    x         breaths a minute, and how deep they are: 1 is a quiet breath
    air       litres in the lungs now, on top of a quiet breath out
    much      how deep it is made to look, 1 as it is
    """

    def __init__(self, engine, height):
        self.soul, self.breath = engine.soul, Breath(float(engine.weight), height / USUAL)
        self.quiet = self.breath.rate, self.breath.depth
        self.x, self.work, self.much, self.asleep = [self.quiet[0], 1.0], 0.0, 1.0, False
        before = self.soul.breathe

        def breathe(dt, work):
            self.work = min(1.0, HARD * max(0.0, work - STANDING))
            before(dt, work)

        self.soul.breathe, self.soul.air = breathe, self

    @property
    def air(self):
        return self.soul.breath * self.quiet[1] * 1000

    def to(self, _, dt):
        """the engine asks for the next moment, and says what it would have done"""
        self.breath.step(self.work, dt)
        more = max(0.1, self.breath.rate * self.breath.depth / (self.quiet[0] * self.quiet[1]))
        rate, deep = self.quiet[0] * more**FASTER, more ** (1 - FASTER)
        if self.asleep:
            rate, deep = ASLEEP, 0.9 * more * self.quiet[0] / ASLEEP
        t = 1 - math.exp(-dt / FOLLOWS)
        self.x = [self.x[0] + t * (rate - self.x[0]), self.x[1] + t * (min(deep, DEEPEST) - self.x[1])]
        return self.x[0], self.x[1] * self.much
