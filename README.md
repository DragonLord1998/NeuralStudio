# NeuralStudio

One app that puts the whole Neural series together: a character that lives, breathes, dresses and is at home.

**Status: just started.** There is no code to run here yet. The list below is what is being built.

## What it will do

- [ ] Load the example character or your own
- [ ] Body: muscles, breathing, skin that reddens and sweats, soft tissue, each with a slider
- [ ] Clothes: put garments on, change fabric, colour and fit
- [ ] Movement: choose, blend and write movements; push the character, lead it by the hand, let it walk
- [ ] Home: let it live in the flat and use everything there
- [ ] Start with one command, on an ordinary computer; an NVIDIA card only makes the clothes faster

## The Neural series

Seven repos that fit together. Each one is meant to work alone, and all of them will share one character format and one motion format.

| Repo | What it does |
| --- | --- |
| [NeuralCharacterEngine](https://github.com/DragonLord1998/NeuralCharacterEngine) | Loads a character and moves it: balance, pushes, falls, getting up, blending, gaze, touch |
| [NeuralBody](https://github.com/DragonLord1998/NeuralBody) | Soft tissue, muscles, tendons, ribs and lungs, and how much blood and sweat reach the skin |
| [NeuralShaders](https://github.com/DragonLord1998/NeuralShaders) | How a character looks: skin, eyes, lips, nails, hair, sweat and wetness |
| [NeuralMotion](https://github.com/DragonLord1998/NeuralMotion) | Turns text into animations that are cleaned, looped and ready to blend |
| [NeuralCloth](https://github.com/DragonLord1998/NeuralCloth) | Cuts, sews and simulates clothes: fabrics, zips, buttons, belts, straps, elastic |
| [NeuralHome](https://github.com/DragonLord1998/NeuralHome) | A furnished flat where a character can use everything |
| **NeuralStudio** (you are here) | Puts all parts together in one app |

## Characters

The examples will use a free character that anyone may use and change. No other character data belongs in this repo.

## Will build on

the six other repos; [how the parts fit together](docs/how-the-parts-fit.md) describes what the studio expects of each of them.

## Licence

The code is under the [Apache License 2.0](LICENSE). Models, anatomy and movements made by others keep their own licences, which are named next to the files.
