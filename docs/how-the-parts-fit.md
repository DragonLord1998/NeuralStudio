# How the parts fit together

NeuralStudio calls the repos of the Neural series from one page. Everything runs in the browser: a worker holds the world, the page draws it. This page says what each part gives, what the studio does with it, and where two parts disagree and the studio stands between them. At the end is a list of all that is still done here and belongs to a part.

**The rule of the series: the studio only brings everything together.** What belongs to a part is made and mended in the repo of that part, with a test there: movement and balance in NeuralCharacterEngine, flesh and breath in NeuralBody, skin, hair and light in NeuralShaders, the movements in NeuralMotion, clothes in NeuralCloth, rooms and things in NeuralHome. Here are only the page, the camera, the panels, and what connects the parts. Where the studio has to work around something, the code says which repo has to mend it, and the workaround goes as soon as that is done.

Metres, seconds, radians, y up, the common pose and the roles of [formats.md](https://github.com/DragonLord1998/NeuralCharacterEngine/blob/main/docs/formats.md). `J`: bones, in the order of the engine.

```
 page                                      worker (Pyodide, MuJoCo)
 studio.js   what is set, what happens     worker.js      starts Python, thirty moments a second
 sheets.js   the five sheets               inside.py      text and bytes in and out
 touch.js    fingers and keys              world.py       one character at home
 scene.js    one picture: home, person     errand.py      walk, use, get up again
 person.js   the skin of the .glb          day.py         what to do when left alone
 world.js    messages, bones in between    nce, neuralhome, neuralbody.breath

                                           second worker, of NeuralBody
                                           flesh_worker.js   soft parts and breath under the skin
```

## Where the parts come from

Nothing of another repo is in this one or in the built site. Each part has an address beside the studio's, online as well as on a computer where the folders lie side by side, and a `browser.json` that says what it offers. `web/parts.js` is the only place that knows about it:

```js
import { at, load } from './parts.js';
const { createHome } = await load('NeuralHome', 'home'); // a module, by its name in browser.json
const plan = await fetch(at('NeuralHome', 'home/flat.json'));
```

- `browser.json` is asked for anew with every visit, and its `interface` is compared with the number the studio knows. If they differ, or a part is gone, the page says which one. Without NeuralShaders or NeuralCharacterEngine the flat can still be looked at, without NeuralBody there are no soft parts, without NeuralMotion no movements.
- **A part goes online first, the studio that was built for it about ten minutes later.** So a part has to work with the studio that is online as well as with the next one. It may add names, but takes one away only after the studio online has stopped using it. `docs/tested-with.txt` says with which commit of each part a studio was tested, and `python -m neuralstudio.parts` compares that with the folders beside.
- A worker must not wait for a part at its top level: what is said to it meanwhile is lost. It loads parts inside a function (`web/worker.js`).
- `sw.js` keeps what was loaded for a visit without a connection. With one it asks for each file again, by its tag, so nobody gets an old part.
- The Python of the engine, of NeuralHome and of NeuralBody is fetched as text when the page starts and put beside the studio's own; compiling it took about 2 s on a busy laptop with two cores. It has to lie there as `.py`: the engine compares its own files with the sum in `examples/<name>.prepared.json`, and works everything out anew when they differ. The start takes some seconds longer then.
- `<name>.prepared.json` of the engine also holds the names of the bones, their roles and the first pose. The page shows somebody with it before the world has begun, turned to where the plan of the home says (`standing` in `web/world.js`).
- What the build still makes, until the parts have it: Python with a kept memory (`engine/`), what is worked out about the characters (`people/`), and the movements made to measure (`moves/`).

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
- In the browser the engine brings its own stand-ins for MuJoCo's Python package and for SciPy, and does its two slowest pieces in JavaScript (`docs/browser.md` there). The worker loads them like everything else of the engine.

### Pushes, and the way up again

A swipe over the figure is a `push`; how strong follows from the speed of the finger in pixels a second, by the clock of the finger (`web/touch.js`), as a slow page hears of it late. The sheet "Movement" has the same as three buttons.

- `push` takes one `way` or a list of them. The buttons send three, away from the eye and to both sides, and the world takes the one with the most free floor (`World.freest`), so that nobody is thrown into the sideboard when there is room beside it.
- The engine plans the way up by itself, in small pieces while somebody lies there: two seconds at least, 3.2 at most, after they have come to rest.
- Walls and furniture come to the engine as boxes, before every push and while somebody walks (`World.surround`). It keeps to what is near by itself, and whoever falls onto a sofa or a table slides down.
- Pushed against furniture somebody could step and be pushed back by it for half a minute. After 2.5 s of that the first quiet moment with both feet on the floor counts as balance (`World.stumble`), and `World.tidy` leads out of whatever they stand in.

### A quick start

Python reads and compiles its library each time it starts: eight seconds on a slow laptop. `tools/freeze.mjs` does that once, when the site is built. It starts Pyodide, imports whatever the world needs, and keeps the memory in `engine/pyodide/start.bin.gz` (`_makeSnapshot` and `_loadSnapshot` of Pyodide, which are not part of its promises, so its version is fixed). The library then only holds what is not in that memory, and numpy and the world come compiled, in `engine/python.zip`. In the end a Python is started from these files, and somebody walks, sits, falls and gets up in it; if that fails, nothing is built.

`nce.load(glb, prepared=...)` takes what the engine has found out about a body beforehand.

## NeuralMotion, when the site is built

A seat has a height and a tap a place, so `tools/movements.py` makes a movement for each character and each use of each home. `neuralstudio/measure.py` says from where the thing is seen and names the file. Where one is missing, the ready movement of that name is played: it begins a little beside, so that it ends on the seat (`Errand.fitting`), and is mirrored where the pillow lies on the right, because they all lie down with the head to the left.

`from neuralmotion import library` gives a function, not the module of that name; the tools import `neuralmotion.library` by its full name.

## NeuralHome and NeuralShaders, in the page

Plain ES modules, no bundler. The studio owns the one `GPUDevice`, canvas and camera, and opens the render pass:

```js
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
- `home.phase(thing, what, 'in' | 'loop' | 'out' | 'once')` moves what belongs to a use: the blanket opens and covers, a cushion comes under the head. The page calls it when the world says so.
- `Eye` of NeuralHome is the camera: `eye.watch(thing, what, phase)` with the same words, `eye.step(dt, low)` in every picture; `low` while the engine says that somebody falls, lies on the floor or gets up.
- What hair can lie on comes from `home.surfaces` and goes to `character.values({ boxes, floor })`, again whenever the home says `surfaces`.
- The cushions of the large bed belong to its mesh and cannot be moved, so whoever sleeps there lies 12 cm further down (`Errand.fitting`).
- The characters have no eyelids that could be moved, neither bones nor other shapes. `web/lids.js` finds the opening of each eye from the shape of the face, adds three bones for each eye and hangs the lids and lashes on them, before `createCharacter` sees the mesh. They turn round the eyeball until the rims meet, when somebody blinks and for as long as they sleep: the world says `asleep` after four seconds in bed without a touch, and breathes nine times a minute then. (`character.offset` would do it too, but it works out all normals anew, 20 ms each time, and they are rougher than those of the file.)
- Being held counts more than an errand on its way: wherever one takes hold of somebody who walks, they come along by the nearer hand (`World.do_take`), and a press close beside them is enough (`Touch.meets`).
- `home.carry(name, matrix)` shows what is held. `neuralstudio/held.py` works out the matrix from the hands.
- `readCharacter` counts the bones as the skin of the file lists them, the engine by their place in the file. `person.js` finds them by name.

## NeuralBody, under the skin

`createFlesh` of NeuralBody makes a worker of its own, which lets soft parts hang and swing and the skin grow with the breath. The studio gives it each moment of the world and the breath (`Studio.soften`, `Person.pose`) and hands what `flesh.at(time)` says to `character.offset`. How soft, how deep the breath, and what a slow device leaves out are settled there.

- Flesh follows the moments of the world, thirty a second, not the pictures. The picture is a little more than a moment behind the world, so the skin is there in time.
- `Lungs` of `neuralbody.breath` takes the place of the engine's own numbers (`engine.soul.air`), so chest, shoulders and skin breathe together. How hard somebody works is what the engine says of its joints.

## Still done here, and whose it is

Each of these goes as soon as the part has it. The code says so in the same places.

| What the studio does | Where | Whose it is |
|---|---|---|
| An end to stepping against furniture | `World.stumble` | NeuralCharacterEngine |
| A movement played backwards or mirrored | `people.backwards`, `people.mirrored` | NeuralCharacterEngine (`Motion`) |
| A movement whose place moves along, for a chair that is drawn to the table | `Errand.slide`, sets `engine.spot` | NeuralCharacterEngine |
| Boxes with eight numbers: the engine takes seven | `World.surround` | NeuralCharacterEngine |
| Rules and ready movements with the same name `library` | `tools/movements.py`, `tools/index.py` | NeuralMotion |
| Ready movements that begin beside the seat, or lie with the head to the wrong side | `Errand.fitting` | NeuralMotion |
| The arc of a door, and where to stand out of it | `measure.swings`, `measure.out_of_the_arc` | NeuralHome |
| Eyelids | `web/lids.js` | NeuralShaders |
| `casters` that take an ordinary array, and bones by their name | `web/scene.js`, `web/person.js` | NeuralShaders |
| What is worked out about a character beforehand: how round and thick the skin is | `tools/shape.mjs` | NeuralShaders |
| Movements made to measure, and the list of all movements | `tools/movements.py`, `tools/index.py`, `neuralstudio/measure.py` | NeuralMotion |

What stays here, because it needs two parts at once: the way round things (NeuralHome) that the engine walks along, doors that are opened on that way, movements made to measure for a seat, what a hand holds and where, the camera, the direction of a push by the free floor, blending skins between two moments in step with the bones, and starting Python from a kept memory.

## Not here yet

- **Muscles and blood.** `Body(character)`, `step(turns, places, effort, dt)` of NeuralBody, then `offset` and `values` (`blood`, `sweat`, `wet`, `cold`, one for each point) for `character.values`. Until then the sliders of the page set the same value everywhere.
- **NeuralCloth.** Cutting and sewing use NumPy and SciPy, the simulation PyTorch, which Pyodide does not have. A version for WebGPU is being written there.
