# NeuralStudio

One app that puts the whole Neural series together: a character that lives, breathes, dresses and is at home.

**[Open the studio](https://dragonlord1998.github.io/NeuralStudio/)**: it runs in the browser alone. Nothing is installed, and nothing leaves the device. The controls are made for fingers as well as for a mouse; the character creator also runs well on a real iPhone, the flat and a real iPad have not been tried yet.

It needs WebGPU. Chrome and Edge have it on computers and Android, Safari on a Mac from version 26 on, Firefox on Windows, and on an iPad or iPhone every browser from system version 26 on. In any other browser the page says so.

[![The start page with its three ways, then Alex dances in the flat in a sundress, evening comes, the lamp goes on, and Alex sits down on the sofa](docs/demo.gif)](https://dragonlord1998.github.io/NeuralStudio/)

![Alex in a dress in the living room by day, beside the open choice of clothes](docs/clothes.webp)

![Sam cooks in the evening; the page is dark with the flat](docs/evening.webp)

It opens with three ways to go, and the button at the top left leads back:

- **Character creator:** the one of [NeuralCharacterEngine](https://github.com/DragonLord1998/NeuralCharacterEngine/tree/main/creator): 46 sliders for body and face, sizes in cm, poses, softness, skin, eyes and hair of Alex.
- **Cloth designer:** the one of [NeuralCloth](https://github.com/DragonLord1998/NeuralCloth/tree/main/designer): clothes for Alex, with fabric, colour, pattern and fit of every piece, poses, wind and water.
- **Flat:** they live at home and use everything.

Start, flat, creator and designer each have layouts for iPhone and iPad, upright and on the side: on an iPhone the panels come from below and a finger pushes them down again, on an iPad they stand beside the figure, which stays in view from head to foot either way. The first two are pages of their own. `#flat` leads straight to the flat. Two bright rooms of this page are still there for Alex, Sam or a file of your own: `#creator` for skin, softness, muscles, breath and sweat, `#clothing` for the ready outfits. In the flat:

- Tap a thing and choose what to do with it. Alex walks there, opens the doors on the way, and does it.
- Tap the floor, and Alex goes there.
- Take Alex by the hand and lead the way. Drag anywhere else to pull. A quick swipe pushes: a light one makes Alex take a step, a strong one ends on the floor.
- Drag beside the figure to look round. Two fingers or the wheel come closer; far away the flat becomes a model.
- "Live here" under Home: left alone, Alex finds something to do.

**Where it stands (29 December 2026):** works, [online](https://dragonlord1998.github.io/NeuralStudio/). It opens with three ways to go: the character creator, the cloth designer, and the flat, where Alex or Sam lives, uses everything and wears one of 31 outfits, Sam one of 28. What is done, in progress and next: [Roadmap.md](Roadmap.md).

## Run it on your own computer

```
git clone https://github.com/DragonLord1998/NeuralStudio && cd NeuralStudio
for part in NeuralCharacterEngine NeuralBody NeuralShaders NeuralMotion NeuralCloth NeuralHome; do git clone https://github.com/DragonLord1998/$part ../$part; done
pip install numpy scipy mujoco && python -m neuralstudio
```

Building needs [Node.js](https://nodejs.org) as well. The first start puts the page together in `site/`, and loads the other parts from the folders beside this one. It then uses the ready movements of NeuralMotion. For movements that fit every seat and tap exactly, run this before `python -m neuralstudio --build`; each of the 160 takes about a quarter of a minute:

```
export PYTHONPATH=../NeuralMotion:../NeuralCharacterEngine:../NeuralHome/python
python -m neuralmotion home alex ../NeuralHome/home/flat.json ../NeuralHome/home/cabin.json build/moves/alex
```

**Programs of your own at the start.** If you have an editor for characters or a program for clothes yourself, the start can open it in place of the studio's own:

```
python -m neuralstudio --creator http://localhost:8770/ --clothing http://localhost:8765/studio/
```

Each is offered as long as it answers. The addresses stay on this computer; the page online always has the studio's own.

## Completed

- [x] Two free characters, Alex and Sam, or your own `.glb` with a skeleton; tone of the skin, colour of eyes and hair
- [x] Movement: a list of 120 to search, with speed and blending; walking, being led, pushed and pulled, falling and getting up again
- [x] Home: a flat and a cabin, by day and in the evening, with 166 things to do
- [x] It lives in the flat by itself, blinks, and closes its eyes when it sleeps
- [x] Soft parts hang and swing, softer or firmer as you like; chest and belly grow with every breath, which gets faster and deeper with effort. For Alex and Sam; a file of your own only breathes with chest and shoulders
- [x] Online as a page, with one command on your own computer, and without a connection from the second visit on
- [x] Whoever works hard breathes faster and the heart beats faster. Alex and Sam also get red, sweat after a minute or two (six times sooner than in life), and calm down again. Redness, sweat, water and cold can be added by hand
- [x] What they use lies in the hand, with the fingers closed round it: a cup, a book that is open while they read, the broom in both hands
- [x] The shower, the taps and the bath wet skin, hair and suit, a towel dries them, and the bath rises when somebody gets in
- [x] Muscles tighten under the skin where a movement needs them, as long as the device has time for it; a slider shows more or less of them
- [x] Clothes over the suit, sewn for Alex and Sam: what NeuralCloth lists for each of them can be put on and taken off: a dress, a shirt dress, a wrap dress, a jumpsuit, T-shirt and trousers, shirt and skirt, jeans, jumpers, a tank top, a suit, jackets, a trench coat and more, and for Sam also hoodie and shorts. They fall and fold on the graphics card, and get wet. While they are on, the suit gives way to skin, all but bust, hips and seat, which always stay covered. A slider makes them tighter or looser, as far as each outfit is good for; necklines, straps and belts stay as they were sewn
- [x] Layouts for iPhone and iPad at the start and in the flat: a picture of each part at the start, the clothes as pictures to tap, panels that a finger pushes away, and a figure that stays in view beside or above them
- [x] 15 more outfits: jeans, jumpers, skirts, a tank top, a sports top, a corset top, and six with a jacket, coat or waistcoat over other clothes
- [x] Arms that hang loosely and swing while walking, and come up ahead for balance in a squat, past the chest and not through it

## Planned

In progress:

- [ ] Skirts and dresses that stay down while somebody sits
- [x] Alex's outfits drawn as they were cut from flat pieces and sewn, with pockets, stitches and buttons, carried by the simulated fabric of NeuralCloth; and the Indian collection: saree, lehenga choli, anarkali, kurta. Without them, as for Sam, the simulated fabric itself is drawn
- [x] Clothes press on the chest of Alex, and it gives way and comes back
- [x] Three pieces cut close to the waist: ribbed jumper, fitted shirt, satin blouse
- [ ] Tight clothes that press into the rest of the soft tissue, and into Sam's

Next:

- [ ] Clothes from the cloth designer and figures from the character creator in the flat
- [ ] Tests on a real iPad and in Firefox

The full list, brought up to date with every change: [Roadmap.md](Roadmap.md).

## How it is made

A worker beside the page runs Python in WebAssembly ([Pyodide](https://pyodide.org)) with the engine of the series and [MuJoCo](https://mujoco.org). The page draws with WebGPU and shows what the worker tells it. [docs/how-the-parts-fit.md](docs/how-the-parts-fit.md) describes all of it. `.github/workflows/pages.yml` puts it online.

The studio holds nothing of the other parts. The page loads them while it runs, each from its own address beside this one (`web/parts.js`), so whatever is mended in a part is in the studio at the next visit. What Alex and Sam are made of, from the file of the body to the 4K skin and the colour of the hair, is said in one place for all pages of the series, `src/people.js` of NeuralShaders, so whoever is changed there is changed here as well. If a part cannot be reached, or has just been changed so that the two do not fit, the page says which one, and what does not need it goes on.

## Measured

On a laptop with two cores and Intel UHD 620 graphics, in Chromium, while other work was running on it:

| | |
| --- | --- |
| First visit | about 33 MB, 3 of them the skin of Alex; later visits load only what has changed |
| From opening the page (files from the same computer) until Alex moves | 5 s, and 10 to 14 s when the processor was busy with other work |
| A picture of 1366 x 1024 points | 33 ms of the graphics card, so about 30 pictures a second at rest |
| The same with 956 x 717 points, chosen by itself while something moves | 22 ms, 44 pictures a second while walking; 26 ms, 37 while dancing; 33 ms, 30 close to the face |
| Clothes, a page of 1180 x 820 points of which it draws 50 to 60 %: pictures a second standing, walking | 60, 60 in the suit alone; 55 to 60, 29 to 38 in the dress |
| Soft parts and breath, for each moment, in a worker of their own | 6 to 7 ms; pictures a second stay the same within 3 % |
| One moment of the world (30 a second) while standing, while walking | 3 to 5 ms, 7 to 13 ms |
| ... while balancing after a push (Node.js, the same files) | 42 ms, so it goes slower than real time there |
| On the floor after a hard push, until getting up begins | 2.4 to 5 s |
| The engine in WebAssembly against the native one, 20 seconds with a push, a fall and getting up | never more than 0.6 mm apart |

## Tests

```
python -m unittest discover tests       # the world without a browser: uses, falls, interruptions, nonsense; and a build whose servers refuse
npm install playwright && npx playwright install chromium
node tests/page.js                      # the built site in a browser
node tests/touch.js                     # one finger and two, on a tablet and a phone, and what stays in view beside an open panel
node tests/clothes.js                   # every outfit, on somebody who walks, sits, jumps, falls, sleeps and gets wet
node tests/parts.js                     # nothing of the other parts is in the site, and what the page does when one of them or WebGPU is missing, or the server is busy
```

As every part is loaded live, the first question when something looks wrong is which commit of it is there. `python -m neuralstudio.parts` prints that for the folders beside this one, together with the commits the studio was tested with last ([docs/tested-with.txt](docs/tested-with.txt)).

## Still open

- A figure made in the character creator cannot be taken into the cloth designer or the flat yet: there Alex and Sam have the size they were made with.
- Tried by us on Linux only: in Chromium with a mouse and simulated fingers, and in Firefox 162, where WebGPU has to be switched on by hand. The character creator has been tried on a real iPhone; the rest, and a real iPad, not yet.
- In Safari Alex did not load for a visitor: "color target pixel format ... is incompatible with shader output data type". Since NeuralShaders b2f9ea4 has mended that, the same visitor sees Alex.
- The first visit is a large download. The flat and Alex can be seen before all of it is there.
- When Alex is pushed around, a slow processor cannot keep up; then everything goes a little slower instead of jerking.
- The hoodie is only for Sam: a hood does not know about hair yet, and Alex's would come through it.
- On a small graphics card the dress makes walking jerky: around 30 pictures a second, and one in ten takes more than 80 ms.
- While somebody lies on the floor or gets up, clothes can be bunched up. Once they stand, everything goes back to where it sat well.
- Soft parts give way to arms, seats, beds and what is carried, and the character's own hands. Clothes press only into the chest of Alex, not below the waist and not into Sam yet.
- A hand can still pass through the body or a thing in some movements.
- The suit is part of the characters. It gives way while clothes are on, and nothing takes it off without them. A dark strip of what always stays covered can show at the armholes of the dress, with Alex while walking and sitting, with Sam also while standing.
- Skirts and knee-length dresses slide up while somebody sits, more so when they are tight. From the front the plain suit then shows between the thighs, mostly on Alex.

## The Neural series

Seven repos that fit together. Each one is meant to work alone, and all of them will share one character format and one motion format.

| Repo | What it does | Demo |
| --- | --- | --- |
| [NeuralCharacterEngine](https://github.com/DragonLord1998/NeuralCharacterEngine) | Loads a character and moves it: balance, pushes, falls, getting up, blending, gaze, touch | [open](https://dragonlord1998.github.io/NeuralCharacterEngine/) |
| [NeuralBody](https://github.com/DragonLord1998/NeuralBody) | Soft tissue, muscles, tendons, ribs and lungs, and how much blood and sweat reach the skin | [open](https://dragonlord1998.github.io/NeuralBody/) |
| [NeuralShaders](https://github.com/DragonLord1998/NeuralShaders) | How a character looks: skin, eyes, lips, nails, hair, sweat and wetness | [open](https://dragonlord1998.github.io/NeuralShaders/) |
| [NeuralMotion](https://github.com/DragonLord1998/NeuralMotion) | Turns text into animations that are cleaned, looped and ready to blend | [open](https://dragonlord1998.github.io/NeuralMotion/) |
| [NeuralCloth](https://github.com/DragonLord1998/NeuralCloth) | Cuts, sews and simulates clothes: fabrics, zips, buttons, belts, straps, elastic | [open](https://dragonlord1998.github.io/NeuralCloth/) |
| [NeuralHome](https://github.com/DragonLord1998/NeuralHome) | A furnished flat where a character can use everything | [open](https://dragonlord1998.github.io/NeuralHome/) |
| **NeuralStudio** (you are here) | Puts all parts together in one app | [open](https://dragonlord1998.github.io/NeuralStudio/) |

## Characters

Neither lies in this repo; the page takes them from [NeuralCharacterEngine](https://github.com/DragonLord1998/NeuralCharacterEngine):

- **Alex** by DragonLord1998, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The head is a changed version of the head of [GNM](https://github.com/google/GNM) by Google (Apache License 2.0), and the skin picture was made with the help of an image generator.
- **Sam**, made with [MakeHuman](http://www.makehumancommunity.org), [CC0](https://creativecommons.org/publicdomain/zero/1.0/).

## Licence

The code is under the [Apache License 2.0](LICENSE). The built site also holds, each under its own licence ([docs/licences](docs/licences)):

| | Version | Licence |
| --- | --- | --- |
| [Pyodide](https://pyodide.org), Python for the browser | 314.0.8 | [Mozilla Public License 2.0](docs/licences/Pyodide.txt); [source](https://github.com/pyodide/pyodide) |
| [Python](https://python.org), within Pyodide | 3.14.2 | [PSF License](docs/licences/Python.txt) |
| [NumPy](https://numpy.org) | 2.4.6 | [BSD](docs/licences/NumPy.txt) |
| [MuJoCo](https://mujoco.org) by Google DeepMind | 4.2.0 | [Apache License 2.0](docs/licences/MuJoCo.txt) |
| Surfaces and pictures of the flat | | see the [credits of NeuralHome](https://github.com/DragonLord1998/NeuralHome/blob/main/home/CREDITS.md) |

The tools and tests also use [SciPy](https://scipy.org) (BSD) and [Playwright](https://playwright.dev) (Apache 2.0). Movements made by the rules of NeuralMotion are free of any conditions (CC0).
