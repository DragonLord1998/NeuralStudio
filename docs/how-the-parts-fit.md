# How the parts fit together

NeuralStudio puts the repos of the Neural series into one page. Everything runs in the browser: a worker holds the world, the page draws it. This page says what each part gives, what the studio does with it, and where two parts disagree and the studio stands between them.

**The rule of the series: the studio only brings everything together.** What belongs to a part is made and mended in the repo of that part, with a test there: movement and balance in NeuralCharacterEngine, flesh and breath in NeuralBody, skin, hair and light in NeuralShaders, the movements in NeuralMotion, clothes in NeuralCloth, rooms and things in NeuralHome. Here are only the page, the camera, the panels, and what connects the parts. Where the studio has to work around something, the code says which repo has to mend it, and the workaround goes as soon as that is done.

Metres, seconds, radians, y up, the common pose and the roles of [formats.md](https://github.com/DragonLord1998/NeuralCharacterEngine/blob/main/docs/formats.md). `J`: bones, in the order of the engine.

```
 page                                      worker (Pyodide, MuJoCo)
 studio.js   what is set, what happens     worker.js      starts Python, thirty moments a second
 sheets.js   the five sheets               inside.py      text and bytes in and out
 touch.js    fingers and keys              world.py       one character at home
 scene.js    one picture: home, person     errand.py      walk, use, get up again
 person.js   the skin of the .glb          day.py         what to do when left alone
 world.js    messages, bones in between    lungs.py       how fast and deep it breathes
 soft.js     skins in between              nce, neuralhome, neuralbody.breathing

                                           second worker
                                           soft_worker.js, under.js   soft parts and breath under the skin
```

## The world

`neuralstudio/world.py` knows no network and no browser, so it can be tested alone:

```python
world = World("alex", glb_bytes, Flat("flat.json"), index)
world.say({"do": "use", "thing": "sofa", "what": "sit"})
world.step(1 / 30)
for head, data in world.news(): ...
```

Messages to it are dicts with `do`: `use`, `walk`, `play`, `pace`, `stop`, `live`, `breathe`, `day`, `part`, `push`, `take`, `to`, `free`, `touch`, `look`, `place`. Whatever is wrong with one, nothing happens but a `wrong` in the news.

News are pairs of a dict with `t` and bytes or `None`:

| `t` | |
|---|---|
| `hello` | names of the bones, roles, height, weight, movements |
| `pose` | with bytes: J x 12 numbers (float32, three rows of 3 x 4 for each bone, from the points of the file to the room). If it `holds` something, 12 more: where that is. `air`: litres in the lungs |
| `breath` | once a second: breaths a minute, and litres |
| `state`, `doing` | what the engine is at, and what the errand is at: `go`, `in`, `loop`, `out`, `once`, `play` or nothing |
| `act`, `part` | a thing is used (`home.phase`), or one part of it moves (`home.set`) |
| `want` | a file is needed; `world.give(file, bytes)` brings it |
| `note`, `wrong` | something for people, something for programmers |

## NeuralCharacterEngine, in the worker

`Engine(character)`, `step(dt)`, `play`, `walk`, `push`, `hold`, `pull`, `lead`, `let_go`, `look`, `touch`, `boxes`, `matrices`, `events`.

- `boxes` takes seven numbers a row. `Flat.boxes()` gives eight, the last is a rounding that the engine does not know; the studio leaves it out.
- `engine.walk` goes in straight lines and stops at a box. The way round things comes from `Flat.way`, and along such a way the studio gives no boxes at all.
- `Flat.way` takes every door as open, so somebody has to open it: the errand does, 1.5 m ahead. One that swings towards whoever comes opens sooner, and whoever stands in its arc steps back first (`measure.swings`, `Errand.make_room`). The front door is used from inside its arc: with the hand on it, it only moves a little, and the rest of the way when nobody is in between.
- While sitting down on a chair that is then drawn to the table the studio moves `engine.spot` together with the chair. The engine has no function for that.
- MuJoCo's Python package does not run in Pyodide. `web/python/mujoco.py` and `web/physics.js` offer the functions that the engine uses and pass them on to `@mujoco/mujoco`. The two WebAssembly modules have separate memories, so arrays are copied before and after each call.
- `web/python/scipy` holds the five functions of SciPy that the engine needs, and two names that NeuralBody asks for when it is loaded; the package itself is a download of 14 MB. `web/python/quick.py` replaces a few slow functions. `tests/engine.mjs` compares all three with the originals.

### Pushes, and the way up again

A swipe over the figure is a `push`; how strong follows from the speed of the finger in pixels a second, by the clock of the finger (`web/touch.js`), as a slow page hears of it late. The sheet "Movement" has the same as three buttons.

- Whoever lies on the floor waits until the engine has planned the way up: six looks a moment, a thousand looks for a difficult one, seven seconds. `World.find_a_way_up` lets it think for as long as the moment lasts, and after 0.7 seconds of that the best way so far is taken. `quick.py` keeps the poses of a route while it is planned, and looks at all things around at once: one moment among furniture took up to 1.9 s before.
- Pushed against furniture somebody could step and be pushed back by it for half a minute. After 2.5 s of that the first quiet moment with both feet on the floor counts as balance (`World.stumble`), and `World.tidy` leads out of whatever they stand in.

### A quick start

Python reads and compiles its library each time it starts: eight seconds on a slow laptop. `tools/freeze.mjs` does that once, when the site is built. It starts Pyodide, imports whatever the world needs, and keeps the memory in `engine/pyodide/start.bin.gz` (`_makeSnapshot` and `_loadSnapshot` of Pyodide, which are not part of its promises, so its version is fixed). The library then only holds what is not in that memory, and numpy and the world come compiled, in `engine/python.zip`. In the end a Python is started from these files, and somebody walks, sits, falls and gets up in it; if that fails, nothing is built.

`people.prepared` keeps what the engine finds out about a body from its skin, in `people/<name>.body`.

## NeuralMotion, when the site is built

A seat has a height and a tap a place, so `tools/movements.py` makes a movement for each character and each use of each home. `neuralstudio/measure.py` says from where the thing is seen and names the file. Where one is missing, the ready movement of that name is played: it begins a little beside, so that it ends on the seat (`Errand.fitting`), and is mirrored where the pillow lies on the right, because they all lie down with the head to the left.

`from neuralmotion import library` gives a function, not the module of that name; the tools import `neuralmotion.library` by its full name.

## NeuralHome and NeuralShaders, in the page

Plain ES modules, no bundler. The studio owns the one `GPUDevice`, canvas and camera, and opens the render pass:

```js
home.outside = seenFromAbove ? middle : null;
home.person({ hips: [x, y, z], head: [...], ... }); // cushions give way, a blanket lies on somebody
home.prepare(encoder, { dt, view, casters: [(pass, { matrix }) => character.cast(pass, Float32Array.from(matrix))], light });
character.prepare(encoder, { time, dt, view, eye, width, height, light });
// in one pass, in this order:
home.drawSolid(pass);
character.draw(pass); // with its hair
home.drawClear(pass); // glass and water
```

- The two do not agree about `casters`. NeuralHome calls `(pass, { matrix, format, size })` with an ordinary array, NeuralShaders calls `(pass, matrix)` and wants a `Float32Array`. The studio translates.
- `light = { to, colour, around }` comes from `home.lightAt(place)`; `to` is a direction towards the light, not a place.
- `home.phase(thing, what, 'in' | 'loop' | 'out' | 'once')` moves what belongs to a use. The page calls it when the world says so.
- A blanket of NeuralHome folds back over the foot of the bed, where the legs of whoever gets in come to lie, and it lies on everybody who is above the mattress, also while they climb in. `web/bed.js` turns it back to the far side instead, covers somebody up to the chest once they lie, and leaves their arms on top. On a narrow bed one lies on the blanket.
- The characters have no eyelids that could be moved, neither bones nor other shapes. `web/lids.js` finds the opening of each eye from the shape of the face, adds three bones for each eye and hangs the lids and lashes on them, before `createCharacter` sees the mesh. They turn round the eyeball until the rims meet, when somebody blinks and for as long as they sleep: the world says `asleep` after four seconds in bed without a touch, and breathes nine times a minute then. (`character.offset` would do it too, but it works out all normals anew, 20 ms each time, and they are rougher than those of the file.)
- Hair lies on furniture: `Scene.furnish` gives `character.values({ boxes, floor })` the boxes of the plan (`surfaces` raises them to the cloth that is drawn; a pillow is up to 6 cm higher than its box) and the cushion under a head, once for each home and character, and again when the cushion has moved.
- Loose cushions stand on the sofa where the head of somebody who lies there would be; `web/cushion.js` lays one flat under it for that time. The cushions of the large bed belong to its mesh and cannot be moved, so whoever sleeps there lies 12 cm further down (`Errand.fitting`).
- `camera.js` looks for a place in the same room from which nothing stands before head, middle and feet. It knows the boxes of the plan and doors that stand open, not the leaves of plants or what somebody holds. Whoever turns the view by hand keeps it until something new begins or nobody is seen in it any more. On the way and while a finger turns it, the eye stays in the room of whoever it follows; through a door it comes a moment later.
- Being held counts more than an errand on its way: wherever one takes hold of somebody who walks, they come along by the nearer hand (`World.do_take`), and a press close beside them is enough (`Touch.meets`).
- `home.carry(name, matrix)` shows what is held. `neuralstudio/held.py` works out the matrix from the hands.
- `readCharacter` counts the bones as the skin of the file lists them, the engine by their place in the file. `person.js` finds them by name.

## NeuralBody, under the skin

What NeuralBody has to find out about a body needs SciPy and seconds, so `tools/soft.py` does it while the site is built. `people/<name>.soft.gz` holds the file of `Tissue.save` (points 20 mm apart), the ways in which the skin moves with the breath, and what is needed to make flesh softer or firmer. `web/under.js` runs `js/tissue.js` with it in a worker of its own and gives the offset and the normals for `character.offset(by, normals)`; only the fifth of the points that can move is worked out anew.

- Flesh follows the moments of the world, thirty a second, not the pictures: bones that are blended between two moments go in straight lines with corners, and each corner would be a jolt. `web/soft.js` blends two skins the way `web/world.js` blends two poses. The picture is a little more than a moment behind the world, so the skin is there in time.
- `js/tissue.js` has one firmness, the one of its file. `Under.firm` is `Tissue.tense` of the Python side: other numbers for each spring, from the same small network. No place gets more than 1.9 times softer than NeuralBody's table; it was trained up to 1.7.
- Movements are less smooth than flesh would have them. A foot that is set down stops within one moment, and one of the ready movements has a jolt of 87 g in a leg. What pulls at a place is limited to 1.5 g, on the legs to 0.5 g.
- A device that needs more than 18 ms for a moment gets the springs without the network.
- `neuralstudio/lungs.py` asks `Breath` of NeuralBody how fast and deep somebody breathes, keeps the depth below 3.2 quiet breaths (shoulders would go up to the ears) and slows it down in sleep. It takes the place of the engine's own numbers (`engine.soul.air`), so chest, shoulders and skin breathe together. How hard somebody works is what the engine says of its joints.

## Not here yet

- **Muscles and blood.** `Body(character)`, `step(turns, places, effort, dt)` of NeuralBody, then `offset` and `values` (`blood`, `sweat`, `wet`, `cold`, one for each point) for `character.values`. Until then the sliders of the page set the same value everywhere.
- **NeuralCloth.** Cutting and sewing use NumPy and SciPy, the simulation PyTorch, which Pyodide does not have. A version for WebGPU is being written there.
