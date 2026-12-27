"""Left alone, somebody at home finds something to do: rests after work, washes hands after cooking, sleeps at night."""

import random

# what one does with a movement of this name: (what it is good for, how often by day, how often in the evening, seconds)
KINDS = dict(
    rest=(("sofa_sit", "sofa_look", "sofa_read", "sofa_phone", "chair_sit", "window_look", "rail_lean", "sofa_lie"), 3, 4, (18, 40)),
    watch=(("sofa_tv",), 1, 5, (25, 50)),
    chores=(("counter_wipe", "table_wipe", "low_wipe", "shelf_dust", "plant_water", "window_clean", "broom_sweep", "vacuum_clean"), 3, 0.5, (10, 20)),
    kitchen=(("fridge_open", "stove_cook", "board_chop", "kettle_tea", "sink_wash", "chair_eat", "chair_drink", "sofa_drink"), 3, 2, (10, 24)),
    wash=(("hands_wash", "teeth_brush", "hair_brush", "face_wash", "mirror_look"), 1.5, 2, (8, 16)),
    work=(("desk_type", "desk_study", "desk_write", "desk_think"), 3, 1, (20, 40)),
    fun=(("ukulele_play", "dance_groove", "dance_easy", "stretch", "yoga_tree"), 2, 1.5, (14, 26)),
    sleep=(("bed_sleep", "sleep_side"), 0.1, 2, (40, 70)),
)
THEN = dict(kitchen="wash", chores="wash", sleep="wash")  # what often comes next
PAUSE = (2.0, 6.0)  # seconds between two things


class Day:
    def __init__(self, seed=None):
        self.dice, self.last, self.kind = random.Random(seed), [], None
        self.wait = 1.0

    def next(self, uses, evening, near):
        """one of the uses and how long, or None. near: the room it is in; what is close by is a little more likely"""
        by = {}
        for u in uses:
            for kind, (clips, day, night, _) in KINDS.items():
                if u["clip"] in clips and (u["thing"], u["do"]) not in self.last:
                    by.setdefault(kind, []).append((u, night if evening else day))
        if not by:
            self.last = self.last[-1:]
            return None
        then = THEN.get(self.kind)
        if then in by and self.dice.random() < 0.6:
            kind = then
        else:
            kinds = [k for k in by if k != self.kind] or list(by)
            kind = self.dice.choices(kinds, [by[k][0][1] for k in kinds])[0]
        some = [u for u, _ in by[kind]]
        u = self.dice.choices(some, [2.0 if x["room"] == near else 1.0 for x in some])[0]
        self.kind = kind
        self.last = [*self.last[-7:], (u["thing"], u["do"])]
        return u, self.dice.uniform(*KINDS[kind][3])
