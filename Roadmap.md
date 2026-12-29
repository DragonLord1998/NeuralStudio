# Roadmap of NeuralStudio

**Status on 29 December 2026:** works, [online](https://dragonlord1998.github.io/NeuralStudio/). It opens with three ways to go: the character creator, the cloth designer, and the flat, where Alex or Sam lives, uses everything and wears one of 18 outfits, Sam one of 19.

This list is brought up to date whenever something of it goes online. "Done" means: tested and online.

## Done

- [x] A start with three ways to go: character creator, clothing and flat. Clothing has a bright room of its own, so nobody has to wait for the flat
- [x] The character creator is a page of NeuralCharacterEngine: 46 sliders for body and face, sizes in cm, poses, softness, skin, eyes and hair
- [x] The cloth designer is a page of NeuralCloth: outfits for Alex with fabric, colour, pattern and fit of every piece, poses, wind and water; on fast devices NeDO with DAT moves the clothes there, with sleeves too
- [x] Character creator and cloth designer have layouts of their own for iPhone and iPad
- [x] So have the start, with a picture of each part, and the flat: panels from below on an iPhone and at the side on an iPad, which a finger pushes away, and a figure that stays in view from head to foot
- [x] On your own computer, programs of your own can stand behind the character creator and the clothing
- [x] The page loads the six other parts while it runs; nothing of them is copied
- [x] Tap a thing and it is used; a swipe pushes, and whoever falls gets up again; a hand can be taken
- [x] Breath, heartbeat, muscles and soft tissue, with sliders
- [x] Clothes over the suit: the dress
- [x] Old files no longer meet new ones after an update
- [x] Alex appears in Safari (seen by a visitor on 28 December 2026)
- [x] With a dress on, the suit gives way to skin, all but bust, hips and seat, which always stay covered
- [x] The fuller Alex
- [x] A pillow is shaken in both hands, and a coat comes off its hook to be looked at
- [x] A list of clothes in groups, with a picture of each outfit on whoever is there, made for fingers
- [x] A slider for how tight clothes are, with limits of its own for each outfit; straps and necklines stay where they are
- [x] T-shirt with trousers, shirt with skirt, and for Sam hoodie with shorts
- [x] Three more in the list: shirt dress, wrap dress and jumpsuit
- [x] Nine more outfits of two pieces: shirt and jeans, tank top with mini skirt or joggers, sports top and leggings, corset top and leather skirt, jumper with pencil skirt or chinos, T-shirt and shorts, shirt and pleated skirt
- [x] After a fall, a jump or sitting, clothes go back to where they sat well
- [x] A server that refuses a file once no longer stops the build of the page
- [x] Hems hang still after a fall or after getting out of bed, also on a slow device (NeuralCloth)
- [x] Furniture, arms and carried things are passed on to the soft tissue, which gives way to them; a hugged cushion gives way to the arms
- [x] Arms that hang loosely and swing while walking, and come up ahead for balance in a squat, past the chest and not through it (NeuralCharacterEngine, NeuralMotion)

## In progress

- [ ] Nothing of what always stays covered shows at the armholes of the dress
- [ ] Skirts and dresses that stay down while somebody sits
- [ ] Tight clothes press into soft tissue as they do in people: a small network for that is being prepared

## Next

- [ ] Jackets, a trench coat and a waistcoat over other clothes, once they come through every movement in NeuralCloth
- [ ] Clothes from the cloth designer in the flat, and garments of your own
- [ ] Figures from the character creator in the clothing and in the flat
- [ ] Tests on a real iPad and phone, and in Firefox

What is known not to work well yet stands in the [README](README.md).

## The whole series

| Repo | Status |
| --- | --- |
| [NeuralCharacterEngine](https://github.com/DragonLord1998/NeuralCharacterEngine/blob/main/Roadmap.md) | works, online: balance, steps, falls and getting up. Whoever fell beside a wall now moves away from it while getting up. It has a character creator for Alex, which runs on an iPhone. The ankles are being worked on. |
| [NeuralMotion](https://github.com/DragonLord1998/NeuralMotion/blob/main/Roadmap.md) | works, online: 128 ready movements, and movements made to measure for a body and a place. |
| [NeuralCloth](https://github.com/DragonLord1998/NeuralCloth/blob/main/Roadmap.md) | works, online: a cloth designer in the browser, and 18 outfits for Alex and 19 for Sam, which find back to their place after falls, jumps and sitting, and a slider that makes them tighter or looser. New in Python: small folds for tight fabric. On fast devices the cloth designer lets NeDO with DAT move the clothes, with sleeves too. New: what is caught in a pose is put on anew in that pose, so a top and what is worn below it do not cross any more. |
| [NeuralHome](https://github.com/DragonLord1998/NeuralHome/blob/main/Roadmap.md) | works, online: a furnished flat with a cushion that gives way to the arms round it, a small cabin, and a bright room to look at somebody. |
| [NeuralBody](https://github.com/DragonLord1998/NeuralBody/blob/main/Roadmap.md) | works, online: soft tissue that gives way to arms, furniture and carried things and is carried by clothes in a run, muscles, breath, heartbeat, blushing and sweat on a web page. |
| [NeuralShaders](https://github.com/DragonLord1998/NeuralShaders/blob/main/Roadmap.md) | works, online: skin, eyes, lips, nails, hair, sweat, wetness and fabric in WebGPU, now with prints, and with skin instead of the suit under clothes. |
| [NeuralStudio](https://github.com/DragonLord1998/NeuralStudio/blob/main/Roadmap.md) | works, online. It opens with three ways to go: the character creator, the cloth designer, and the flat, where Alex or Sam lives, uses everything and wears one of 18 outfits, Sam one of 19. |
