// What somebody wears: NeuralCloth moves it, NeuralShaders draws it. Meanwhile the suit gives way to skin, all but what always stays covered.
import { load } from './parts.js';

const [{ openWardrobe }, { createFabric, createTailored }, cut] = await Promise.all([
  load('NeuralCloth', 'wardrobe'),
  load('NeuralShaders', 'all'),
  load('NeuralCloth', 'tailored').catch(() => null), // an older NeuralCloth has no tailored clothes yet
]);
const FEELS = 0.12; // seconds between two looks at how hard the clothes press
const WIDE = 1.1; // metres round the middle of the body that the clothes lie in

export class Clothes {
  // glb: the file that the person was made from; the wardrobe refuses another version of it
  static async open(scene, person, who, glb) {
    const wardrobe = await openWardrobe(scene.device, { character: who, glb });
    return Object.assign(new Clothes(), {
      scene,
      person,
      fabric: null,
      changing: 0,
      bare: 0, // whether the suit has given way
      tightness: {}, // percent, for each outfit that somebody has changed; above 0 tighter than it was cut, below 0 looser
      drawn: 0, // the same, as what is worn has it now
      wardrobe,
      // the same outfits cut from flat pieces and sewn, for those who have them; without them the clothes are drawn as they are simulated
      tailored: (createTailored && (await cut?.openTailored(wardrobe.shape).catch(() => null))) || null,
    });
  }

  get outfits() {
    return this.wardrobe.outfits;
  }

  has(id) {
    return this.outfits.some((o) => o.id === id);
  }

  get now() {
    return { bones: this.person.numbers.subarray(0, 12 * this.person.count), offset: this.person.by || null };
  }

  // how loose and how tight what is worn may be
  get limits() {
    const { loosest: min = -15, tightest: max = 30 } = this.outfits.find((o) => o.id === this.wardrobe.worn); // without them until NeuralCloth has both
    return { min, max };
  }

  get tight() {
    return this.tightness[this.wardrobe.worn] || 0;
  }

  set tight(percent) {
    this.tightness[this.wardrobe.worn] = percent;
  }

  // id of an outfit, or '' for the suit alone. What is worn stays on until the new one lies on the body. -> whether it has been put on
  async wear(id) {
    const { wardrobe, person, scene } = this;
    while (!person.numbers) await new Promise(requestAnimationFrame); // it has to stand somewhere
    let made = null;
    if (id) person.drawing.prepareBare?.(); // takes a moment, and nothing of it is drawn yet
    this.changing++;
    const draw = async ({ home, round, sliders, faces, parts, drawn, wet }) => {
      if (this.tailored?.has(id)) made = await createTailored(scene.device, scene.options, { base: { points: round, faces, parts, drawn, wet }, ...(await this.tailored.of(id)), keep: sliders });
      else made = await createFabric(scene.device, scene.options, { points: home, faces, parts, drawn, wet });
    };
    try {
      if (!id) wardrobe.off();
      else if (!(await wardrobe.wear(id, this.now, draw))) return (made?.destroy(), false);
    } catch (e) {
      made?.destroy();
      throw e;
    } finally {
      this.changing--;
    }
    this.fabric?.destroy();
    this.fabric = made;
    person.drawing.dents(wardrobe.dents);
    this.drawn = 0;
    return true;
  }

  // what stays covered under an outfit takes the colour of its skirt or trousers, so that it does not show when a waistband slides
  get beneath() {
    const c = this.wardrobe.clothes,
      part = c?.parts[c.lowest];
    return part ? { colour: part[1] } : null;
  }

  furnish(rows) {
    this.wardrobe.furnish(rows);
  }

  // before every picture, with a submit of its own
  step(dt) {
    const { device } = this.scene,
      encoder = device.createCommandEncoder();
    if (this.fabric && this.tight !== this.drawn) this.wardrobe.tighten((this.drawn = this.tight)); // once for a picture, however fast a finger moves
    this.wardrobe.step(encoder, this.now, dt);
    this.fabric?.move?.(encoder); // the fine fabric goes where the simulated one is
    device.queue.submit([encoder.finish()]);
    this.fabric?.around(this.person.middle, WIDE);
    // Asked anew for every picture, so whatever happens to the clothes, the whole suit is there when nobody wears them, or while something else is put on.
    // Clothes that are only being put right are worn
    const { worn, clothes, mending } = this.wardrobe,
      bare = +!!(this.fabric && worn && !this.changing && (mending || !clothes.state.lost));
    this.presses(dt, bare);
    if (bare !== this.bare) this.person.drawing.look({ bare: (this.bare = bare) });
  }

  // tight clothes press the flesh flat, loose ones leave it alone: NeuralCloth knows how hard, NeuralBody what that does. Either may be older and not know it
  presses(dt, worn) {
    const { wardrobe, person } = this;
    if (!person.flesh?.wears || !wardrobe.presses) return;
    wardrobe.gives?.(person.flesh.felt ?? null);
    if (!worn) {
      if (this.pressed) person.flesh.wears(null);
      this.pressed = false;
      return;
    }
    this.since = (this.since ?? 0) + dt;
    if (this.since < FEELS) return;
    this.since = 0;
    wardrobe.presses().then((much) => {
      if (!much || !this.bare) return;
      person.flesh?.wears(much);
      this.pressed = true;
    }, () => {}); // the graphics card has stopped: that is told elsewhere
  }

  destroy() {
    this.fabric?.destroy();
    this.wardrobe.destroy();
  }
}
