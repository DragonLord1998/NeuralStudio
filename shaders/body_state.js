// Sweat, water, blood and cold over time, for characters that have no body model to tell them. One set of numbers, or one for each point.
//
//   const state = new SkinState(n);  state.heat = 1;  state.step(dt);  character.values(state);
//
// Times are those of a story, not of a laboratory: a wet body dries in minutes here; state.pace makes it faster or slower.

const toward = (now, goal, dt, seconds) => now + (goal - now) * (1 - Math.exp(-dt / seconds));

export class SkinState {
  // zones: how much each point flushes and sweats, 0 to 1; without it all points do alike
  constructor(points = 1, zones = null) {
    this.points = points;
    this.zones = zones;
    for (const name of ['blood', 'sweat', 'wet', 'cold', 'pressed', 'flush']) this[name] = new Float32Array(points);
    this.heat = 0; // 0 at rest .. 1 hard work: blood comes to the skin within seconds, sweat follows within a minute
    this.chill = 0; // 0 to 1: goosebumps, and blood leaves the skin
    this.wind = 0; // 0 still air .. 1 a breeze: dries three times as fast
    this.pace = 1;
  }

  // Water on the skin: a number for all, or one for every point.
  pour(amount) {
    for (let i = 0; i < this.points; i++) this.wet[i] = Math.min(1, this.wet[i] + (typeof amount === 'number' ? amount : amount[i]));
  }

  // Where something presses, 0 to 1. When it lets go, blood comes back within about two seconds, as in a finger that was pressed.
  press(amount) {
    for (let i = 0; i < this.points; i++) this.pressed[i] = Math.max(this.pressed[i], typeof amount === 'number' ? amount : amount[i]);
  }

  step(dt) {
    dt *= this.pace;
    const dry = (dt / 240) * (1 + 2 * this.wind) * (1 + this.heat);
    for (let i = 0; i < this.points; i++) {
      const zone = this.zones ? this.zones[i] : 1;
      this.pressed[i] = toward(this.pressed[i], 0, dt, 0.7);
      this.flush[i] = toward(this.flush[i], zone * this.heat * 0.9 - 0.5 * this.chill, dt, 12);
      // the paleness of pressed skin comes at once, everything else slowly
      this.blood[i] = Math.max(-1, Math.min(1, this.flush[i] * (1 - this.pressed[i]) - this.pressed[i]));
      const wanted = Math.max(0, this.heat - 0.25) * 1.33 * (0.4 + 0.6 * zone);
      this.sweat[i] = wanted > this.sweat[i] ? toward(this.sweat[i], wanted, dt, 45) : Math.max(wanted, this.sweat[i] - dry);
      this.wet[i] = Math.max(0, this.wet[i] - dry);
      this.cold[i] = toward(this.cold[i], this.chill, dt, 3);
    }
  }
}
