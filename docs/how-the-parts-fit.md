# How the parts fit together

NeuralStudio puts the six repos of the Neural series into one app. A small Python server moves the character; the page draws everything. Each part stays usable alone. This page says what the studio expects of each of them.

Metres, seconds, radians, y up, the common pose and the roles of [formats.md](https://github.com/DragonLord1998/NeuralCharacterEngine/blob/main/docs/formats.md). `n` points of the skin, `J` bones, in the order of the loaded `Character`.

## In Python, once a picture

```python
engine.step(dt)                                   # NeuralCharacterEngine
engine.turns, engine.places, engine.effort        # J x 3 x 3, J x 3, {role: 0..1}
body.step(engine.turns, engine.places, engine.effort, dt)   # NeuralBody
body.offset                                       # n x 3, metres, added to the points of the file before the bones move them
body.values                                       # {"blood": n, "sweat": n, "wet": n, "cold": n}
clothes.step(engine.turns, engine.places, dt, offset=body.offset)   # NeuralCloth
clothes.points, clothes.faces, clothes.parts      # in the room; parts: fabric, colour, from, to
```

- `Engine(character)`, `Body(character)`, `Clothes(character, [recipe, ...], device="cpu")`: made once.
- Movements come from NeuralMotion as `.motion.json` files and are played with `engine.play(motion, fade)`.
- `Flat(path)` of NeuralHome gives `boxes()` for `engine.boxes(...)`, `way(a, b)` for walking, and `uses` (which thing, what to do, where to stand, which movement).
- `body.wet(where, how_much)` lets water of the flat reach the skin.

## In the page

Plain ES modules, no bundler. The studio owns the one `GPUDevice`, canvas and camera, and opens the render pass. Every part that draws offers the same four functions:

```js
const part = await createHome(device, { format, depth: 'depth24plus', samples: 4, base: 'url of its files/' });
part.prepare(encoder, frame); // its own compute and shadow passes, before the picture
part.draw(pass, frame);       // into the open pass of the studio
part.destroy();
```

`frame = { time, dt, view, eye, width, height, light, casters }`: `view` is a column-major 4 x 4 matrix from the room to the screen with depth 0..1, `eye` the place of the camera, `light = { to: [x, y, z], colour: [r, g, b], around: [r, g, b] }` the main light and what comes from everywhere. `casters` is an optional list of functions `(pass) => void` that draw others into a shadow map.

- NeuralHome: `createHome`; also `home.pick(from, direction)`, `home.use(thing, action)`, `home.state`, `home.on(event, f)`, `home.lightAt(place)` -> `light`.
- NeuralShaders: `createCharacter(device, options, mesh)` with `mesh = { points, normals, uv, faces, bones, weights, parts }`; then `character.pose(matrices)` (J x 12, rows of 3 x 4, as `Character.matrices` gives them), `character.offset(n x 3)`, `character.values({ blood, sweat, wet, cold })` (a number or one for every point), `character.look({ tone, oil, ... })`; and `createFabric(device, options, mesh)` for clothes whose points arrive anew in every picture (`fabric.points(n x 3)`).
