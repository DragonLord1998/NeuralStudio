# How the parts fit together

NeuralStudio calls the repos of the Neural series from one page. Everything runs in the browser: a worker holds the world, the page draws it. This page says what each part gives, what the studio does with it, and where two parts disagree and the studio stands between them. At the end is a list of all that is still done here and belongs to a part.

**The rule of the series: the studio only brings everything together.** What belongs to a part is made and mended in the repo of that part, with a test there: movement and balance in NeuralCharacterEngine, flesh and breath in NeuralBody, skin, hair and light in NeuralShaders, the movements in NeuralMotion, clothes in NeuralCloth, rooms and things in NeuralHome. Here are only the page, the camera, the panels, and what connects the parts. Where the studio has to work around something, the code says which repo has to mend it, and the workaround goes as soon as that is done.

Metres, seconds, radians, y up, the common pose and the roles of [formats.md](https://github.com/DragonLord1998/NeuralCharacterEngine/blob/main/docs/formats.md). `J`: bones, in the order of the engine.

```
 page                                      worker (Pyodide, MuJoCo)
 studio.js   what is set, what happens     worker.js      starts Python, thirty moments a second
 sheets.js   the five sheets               inside.py      text and bytes in and out
 touch.js    fingers and keys              world.py       one character at home
 swipe.js    a panel is pushed away
 scene.js    one picture: home, person     nce, neuralhome, neuralbody.blood
 person.js   the skin of the .glb
 clothes.js  what is worn over it
 world.js    messages, bones in between

                                           second worker, of NeuralBody
                                           flesh_worker.js   soft parts and breath under the skin
```

## The start

The start (`#start` in `index.html`) is three plain links: to two pages of their own, the character creator at `../NeuralCharacterEngine/creator/` and the cloth designer at `../NeuralCloth/designer/`, and to `#flat`. `#creator` and `#clothing` are rooms for looks and for the ready outfits that the start does not name. `PLACES` in `web/studio.js` says what each of them needs: its room (a home of NeuralHome; `studio` is the bright empty one), which sheets, and whether somebody finds something to do alone. Only the first one that is chosen opens anything; from then on the room changes and the rest stays loaded. At the start nothing is drawn and the world rests. The picture of each way lies in its part and is loaded from there (`creator/cover.webp`, `designer/cover.webp`, `docs/cover.webp` of NeuralHome); if one does not come, a drawing is there.

`programs.json` can put another address behind the first two. Online it is empty. `python -m neuralstudio --creator ADDRESS --clothing ADDRESS` answers with the addresses that can be reached at that moment, so nothing about them is ever written into a file of the site.

## Where the parts come from

Nothing of another repo is in this one or in the built site. Each part has an address beside the studio's, online as well as on a computer where the folders lie side by side, and a `browser.json` that says what it offers. `web/parts.js` is the only place that knows about it:

```js
import { at, load } from './parts.js';
const { createHome } = await load('NeuralHome', 'home'); // a module, by its name in browser.json
const plan = await fetch(at('NeuralHome', 'home/flat.json'));
```

- `browser.json` is asked for anew with every visit, and its `interface` is compared with the number the studio knows. If they differ, or a part is gone, the page says which one. Without NeuralShaders or NeuralCharacterEngine the flat can still be looked at, without NeuralBody there are no soft parts, without NeuralMotion no movements.
- **A part goes online first, the studio that was built for it about ten minutes later.** So a part has to work with the studio that is online as well as with the next one. It may add names, but takes one away only after the studio online has stopped using it. `docs/tested-with.txt` says with which commit of each part a studio was tested, and `python -m neuralstudio.parts` compares that with the folders beside.
- A server that is busy (429, 5xx) or does not answer is asked again after 0.5, 1.5 and 4 s (`answer` and `module` in `web/files.js`), also for a module: Chromium 161 and Firefox 162 fetch one that did not come again with the next `import()`; Safari has not been tried. The worker of the world is started again after the same times if it dies before its first word. Only the very first files cannot be asked for again; then the page loads itself anew, once (`anew` in `index.html`). If the world says nothing for a minute and no file comes for it, the line says so, with a button to try again. What a part loads by itself it asks for again by itself.
- A worker must not wait for a part at its top level: what is said to it meanwhile is lost. It loads parts inside a function (`web/worker.js`).
- `sw.js` keeps what was loaded for a visit without a connection. With one it asks for each file again, by its tag, so nobody gets an old part, unless the server is busy. Where it does not run (some private windows, a first visit), the page itself asks like this for everything it loads by `answer` in `web/files.js`. Only modules, and what a part loads by itself, the browser may take from its own store for ten minutes, as GitHub allows.
- The Python of the engine, of NeuralHome, of NeuralBody and of NeuralMotion is fetched as text when the page starts and put beside the studio's own; compiling it took about 2 s on a busy laptop with two cores. It has to lie there as `.py`: the engine compares its own files with the sum in `examples/<name>.prepared.json`, and works everything out anew when they differ. The start takes some seconds longer then.
- `<name>.prepared.json` of the engine also holds the names of the bones, their roles and the first pose. The page shows somebody with it before the world has begun, turned to where the plan of the home says (`standing` in `web/world.js`).
- What the build still makes, until the parts have it: Python with a kept memory (`engine/`) and the movements made to measure (`moves/`).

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
| `pose` | with bytes: J x 12 numbers (float32, three rows of 3 x 4 for each bone, from the points of the file to the room). If it `holds` something, 12 more: where that is, and `open` if it is a book that is read or a towel in use. `air`: litres in the lungs. In every third one also `values`: `blood`, `sweat`, `wet` and `cold` for 37 zones of the skin |
| `breath` | once a second: breaths a minute, litres, and heartbeats a minute |
| `state`, `doing` | what the engine is at, and what the errand is at: `go`, `in`, `loop`, `out`, `once`, `play` or nothing |
| `act`, `part` | a thing is used (`home.phase`), or one part of it moves (`home.set`) |
| `want` | a file is needed; `world.give(file, bytes)` brings it |
| `note`, `wrong` | something for people, something for programmers |

## NeuralHome, in the worker

`Resident(flat, engine, load, tell)` lives there: it walks round things and through doors, uses them, gets up again before anything else is done, and finds something to do when left alone (`docs/character.md` there). The world hands on what the page asks for, and brings the movements (`World.load`): one that was made to measure if there is one, else the ready one of that name. `Play` in `world.py` is an errand of the studio's own, for a movement out of the list.

## NeuralCharacterEngine, in the worker

`Engine(character)`, `step(dt)`, `play`, `walk`, `push`, `hold`, `pull`, `lead`, `let_go`, `look`, `touch`, `boxes`, `matrices`, `events`.

- In the browser the engine brings its own stand-ins for MuJoCo's Python package and for SciPy, and does its two slowest pieces in JavaScript (`docs/browser.md` there). The worker loads them like everything else of the engine.

### Pushes, and the way up again

A swipe over the figure is a `push`; how strong follows from the speed of the finger in pixels a second, by the clock of the finger (`web/touch.js`), as a slow page hears of it late. The sheet "Movement" has the same as three buttons.

An open panel covers a part of the picture. `makeRoom` in `web/studio.js` tells the eye of NeuralHome how much, at the side or from below (`asideTo`, `upTo`), and the eye turns and steps back until whoever is there fits into the rest. The line with what is happening stands in the rest too: under the figure beside a panel, and at the top of a phone, next to the way back.

- `push` takes one `way` or a list of them. The buttons send three, away from the eye and to both sides, and the world takes the one with the most free floor (`Resident.freest`), so that nobody is thrown into the sideboard when there is room beside it.
- The engine plans the way up by itself, in small pieces while somebody lies there: two seconds at least, 3.2 at most, after they have come to rest.
- Walls and furniture come to the engine as boxes, before every push and while somebody walks (`Resident.surround`). It keeps to what is near by itself, and whoever falls onto a sofa or a table slides down.
- Pushed against furniture somebody could step and be pushed back by it for half a minute. After 2.5 s of that the first quiet moment with both feet on the floor counts as balance (`World.stumble`), and the `Resident` leads out of whatever they stand in.

### A quick start

Python reads and compiles its library each time it starts: eight seconds on a slow laptop. `tools/freeze.mjs` does that once, when the site is built. It starts Pyodide, imports whatever the world needs, and keeps the memory in `engine/pyodide/start.bin.gz` (`_makeSnapshot` and `_loadSnapshot` of Pyodide, which are not part of its promises, so its version is fixed). The library then only holds what is not in that memory, and numpy and the world come compiled, in `engine/python.zip`. In the end a Python is started from these files, and somebody walks, sits, falls and gets up in it; if that fails, nothing is built.

`nce.load(glb, prepared=...)` takes what the engine has found out about a body beforehand.

## NeuralMotion

A seat has a height and a tap a place, so `python -m neuralmotion home` makes a movement for each character and each use of each home. `needs` of NeuralHome says from where the thing is seen. If the ready movement of NeuralMotion is no worse, the new one is left out, and a file with the ending `.why` says what was wrong; it is kept, so nobody tries again, but it is not in the site. In the page `neuralmotion.wishes` finds the file for a wish: the one that was made for it, else the ready movement of that name, turned round where it has to be. That one begins a little beside, so that it ends on the seat (NeuralHome does that).

## NeuralHome and NeuralShaders, in the page

Plain ES modules, no bundler. The studio owns the one `GPUDevice` and the canvas and opens the render pass:

```js
const { width, height } = screen.begin(dt, { eye, ahead, places }); // createScreen of NeuralShaders: as many points as the graphics card can keep up with
home.person({ hips: [x, y, z], head: [...], ... }); // cushions give way, a blanket lies on somebody
home.prepare(encoder, { dt, view, casters: [character.cast], light });
character.prepare(encoder, { time, dt, view, eye, width, height, light });
// in one pass, encoder.beginRenderPass(screen.pass(context.getCurrentTexture())), in this order:
home.drawSolid(pass);
character.draw(pass); // with its hair
home.drawClear(pass); // glass and water
screen.done(dt); // after the submit
```

- `character.cast` goes into the `casters` of the home as it is.
- `light = { to, colour, around }` comes from `home.lightOn(place, dt)`; `to` is a direction towards the light, not a place.
- `home.phase(thing, what, 'in' | 'loop' | 'out' | 'once')` moves what belongs to a use: the blanket opens and covers, a cushion comes under the head. The page calls it when the world says so.
- `Eye` of NeuralHome is the camera: `eye.watch(thing, what, phase)` with the same words, `eye.step(dt, low)` in every picture; `low` while the engine says that somebody falls, lies on the floor or gets up.
- What hair can lie on comes from `home.surfaces` and goes to `character.values({ boxes, floor })`, again whenever the home says `surfaces`.
- `character.eyes({ closed: 1 })` closes the eyes and `blink: true` lets them blink. The studio closes them for as long as somebody sleeps: the world says `asleep` after four seconds in bed without a touch, and breathes nine times a minute then.
- Being held counts more than an errand on its way: wherever one takes hold of somebody who walks, they come along by the nearer hand (`World.do_take`), and a press close beside them is enough (`character.pick` with `beside`).
- What is in a hand: `Held` of NeuralHome gets the bones after everything else has moved them, closes the fingers and says where the thing is (`World.pose`). The page hands that to `home.carry(name, matrix, open)`.
- Water: `home.water()` says what runs, what stands and what rubs, in the room; `flesh.moment({ water })` of NeuralBody works out how wet each point of the skin gets, and `character.values` shows it on skin, suit and hair.
- `readCharacter` counts the bones as the skin of the file lists them, the engine by their place in the file. `character.order(names)` settles it once; `pose`, `places` and `pick` then count as the engine does.

## NeuralBody, under the skin

`createFlesh` of NeuralBody makes a worker of its own, which lets soft parts hang and swing, muscles tighten and the skin grow with the breath. The studio gives it each moment of the world and the breath (`Studio.soften`, `Person.pose`) and hands what `flesh.at(time)` says to `character.offset`. How soft, how deep the breath, and what a slow device leaves out are settled there.

- Flesh follows the moments of the world, thirty a second, not the pictures. The picture is a little more than a moment behind the world, so the skin is there in time. What it can touch comes from NeuralHome: `scene.furnish` passes on `home.surfaces` and `home.walls`, and with every moment go `home.inHands`, with the place it has at that moment, and `arms`, true unless a visitor holds the character. A NeuralBody or NeuralHome from before that is met without an error, and then nothing is felt.
- `Life(engine)` of `neuralbody.blood` drives breath, heartbeat, colour and sweat from one number, how hard the engine says the joints work. Warmth and sweat go six times faster than in life (`blood.pace`), the heart and the breath do not. It takes the place of the engine's own breath (`engine.soul.breathe`). Ten times a second the world sends what `life.tell()` says, for 37 zones of the skin; the page adds what the sliders say (`Studio.added`), `flesh.moment` spreads it over the points, and `flesh.at` gives it back for `character.values`.
- Clothes (`web/clothes.js`): `openWardrobe` of NeuralCloth has the outfits (`id`, `name`; for the panel `group` and `colour`, and `picture` for the tiles of the panel, `loosest` and `tightest` for the slider that calls `tighten`) and moves the fabric, `createFabric` of NeuralShaders draws it. For every picture the wardrobe gets the bones and the same `offset` that the skin is drawn with, so clothes lie on the flesh as it is now. The old outfit stays on until the new one lies on the body; then the fabric and `character.dents` change together. `scene.js` gives skin and fabric each other's shadow (`casters`), and the furniture of the home to the wardrobe (`furnish`). The suit is part of the skin: without an outfit, while one is on its way and when one cannot be loaded, it is what one sees. While they are worn, also when the wardrobe is putting them right, `character.look({ bare: 1 })` of NeuralShaders lets the suit give way to skin, all but what always stays covered (bust, hips and seat; the file of the character says where); with the suit alone, while something is put on and after an error it is `bare: 0`. The studio asks before every picture. How that rest looks can be set in one place, `underwear` in `set` of `web/studio.js`, which is passed on as it is.

## Still done here, and whose it is

Each of these goes as soon as the part has it. The code says so in the same places.

| What the studio does | Where | Whose it is |
|---|---|---|
| An end to stepping against furniture | `World.stumble` | NeuralCharacterEngine |
| A movement on the spot, faster or slower, once or again and again | `Play` | NeuralCharacterEngine |
| A file for what only reads files | `from_file` | NeuralCharacterEngine (`Motion.load`), NeuralHome (`Flat`) |

What stays here, because it needs two parts at once: the direction of a push by the free floor, and starting Python from a kept memory.
