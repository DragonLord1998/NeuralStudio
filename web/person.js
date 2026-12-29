// Somebody in the picture: a character of NeuralShaders, moved by the bones of the world, with the flesh of NeuralBody once that is there.
import { load } from './parts.js';

const { createCharacter, readCharacter } = await load('NeuralShaders', 'all');

export class Person {
  // file: a .glb; about: { bones: names in the order of the world, roles: { hips: 3, ... } }, from the world or from the engine's prepared file;
  // given: what else NeuralShaders has for it: shape, maps, pictures, the colour of its hair. Without the shape it is worked out here, which takes seconds
  static async create(device, options, file, about, given = {}) {
    const it = new Person();
    it.mesh = readCharacter(file, given);
    it.drawing = await createCharacter(device, options, it.mesh);
    it.know(about);
    it.values = { blood: 0, sweat: 0, wet: 0, cold: 0 };
    return it;
  }

  // the file and the world may count the bones in another order
  know({ bones, roles }) {
    Object.assign(this, { names: bones, roles, count: bones.length });
    this.drawing.order(bones);
  }

  // bones x 12, as the world counts them. The eyes are closed while it sleeps. time: of the world, for what lies under the skin
  pose(numbers, asleep = false, time = 0) {
    this.numbers = numbers;
    this.drawing.pose(numbers);
    this.drawing.eyes({ closed: asleep ? 1 : 0, blink: true });
    const skin = this.flesh?.at(time);
    if (!skin) return;
    this.drawing.offset((this.by = skin.offset), skin.normals);
    if (skin.values) this.drawing.values(skin.values);
  }

  // where bones begin, in the room: { hips: [x, y, z], ... }
  places(roles = this.roles) {
    return this.numbers ? this.drawing.places(roles) : {};
  }

  joint(role) {
    return this.places({ [role]: this.roles[role] })[role];
  }

  get middle() {
    const { hips: a, head: b = a } = this.places();
    return a && a.map((v, i) => v * 0.9 + b[i] * 0.1);
  }

  // where a ray meets the skin, or comes close to it: { at, far, bone (as the world counts) }, or null
  pick(eye, way, close) {
    return this.numbers ? this.drawing.pick(eye, way, close) : null;
  }

  show(values) {
    Object.assign(this.values, values);
    this.drawing.values(this.values);
  }

  destroy() {
    this.flesh?.end();
    this.clothes?.destroy();
    this.drawing.destroy();
  }
}
