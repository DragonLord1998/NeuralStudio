// Goosebumps, sweat and water. Everything sits on the body as it was made (rest place, metres), so that it goes along when the body moves. No maps, no unwrapping:
// domes stand on points of a tilted 3D lattice that lie close to the surface; drops run in upright columns of such a lattice.
export const moisture = /* wgsl */ `
struct Bumps { slope: vec3f, cover: f32 }   // slope: rise per metre along the surface; cover: 0 none .. 1

// Domes as if sprinkled on the surface. size: metres between them; wide: radius, as a share of that; high: height, as a share of the radius;
// grown 0..1: how many are there and how big they are. foot: metres a pixel covers; domes much smaller than that are left out.
fn domes(at: vec3f, normal: vec3f, size: f32, wide: f32, high: f32, grown: f32, foot: f32, seed: f32) -> Bumps {
  var out = Bumps(vec3f(0), 0);
  let seen = 1 - smoothstep(0.35, 1.1, foot / (wide * size));
  if (grown <= 0 || seen <= 0) { return out; }
  const LEAN = mat3x3f(0.539320, 0.784676, -0.305642, -0.386614, 0.553161, 0.737931, 0.748106, -0.279816, 0.601698);   // so that no flat side of a body lies along the lattice
  let q = LEAN * at / size; let n = LEAN * normal; let first = floor(q - 0.5);
  var slope = vec3f(0);
  for (var k = 0; k < 8; k++) {
    let cell = first + vec3f(f32(k & 1), f32((k >> 1) & 1), f32(k >> 2));
    let c = chance3(cell + seed);
    let to = cell + 0.5 + (c - 0.5) * 0.5 - q; let off = dot(to, n);
    let there = 1 - smoothstep(0.30, 0.52, abs(off));
    let when = c.x * 0.75; let r = wide * there * mix(0.45, 1.0, c.y * c.y) * smoothstep(when, when + 0.35, grown);
    if (r < 0.02) { continue; }
    let side = to - off * n; let d = length(side) / r;
    if (d >= 1) { continue; }
    let edge = 1 - smoothstep(0.82, 1.0, d);
    slope += side / r * 2 * high * mix(0.55, 1.0, edge) * seen;   // down from the middle
    out.cover = max(out.cover, edge * seen);
  }
  out.slope = slope * LEAN;   // back: the lattice was only turned
  return out;
}

// Drops that run down and leave a trail. down: where gravity points on the body as it was made, length 1.
fn runs(at: vec3f, normal: vec3f, down: vec3f, grown: f32, time: f32, foot: f32) -> Bumps {
  var out = Bumps(vec3f(0), 0);
  let seen = 1 - smoothstep(0.0009, 0.0030, foot);
  if (grown <= 0 || seen <= 0) { return out; }
  // The columns stand along the nearest of 26 directions: when a limb turns, drops stay where they are, fade, and begin anew, instead of sliding sideways.
  let big = max(abs(down.x), max(abs(down.y), abs(down.z))); let k = down / max(big, 1e-6);
  let far = smoothstep(vec3f(0), vec3f(0.08), abs(abs(k) - 0.5)); let steady = far.x * far.y * far.z;
  let axis = normalize(round(k));
  let u = normalize(cross(axis, select(vec3f(0, 0, 1), vec3f(1, 0, 0), abs(axis.x) < 0.6))); let w = cross(axis, u);
  let flat = vec2f(dot(normal, u), dot(normal, w)); let steep = length(flat);
  if (steep < 0.2 || steady <= 0) { return out; }
  const GAP = 0.017;   // metres between columns
  let n = flat / steep; let q = vec2f(dot(at, u), dot(at, w)) / GAP; let y = dot(at, axis); let first = floor(q - 0.5);
  for (var i = 0; i < 4; i++) {
    let cell = first + vec2f(f32(i & 1), f32(i >> 1));
    let c = chance3(vec3f(cell, dot(round(k), vec3f(1, 3, 9)) + 40)); let e = chance3(vec3f(cell, 77));
    if (c.x > grown * 1.1) { continue; }
    // It wanders a little: skin is not smooth.
    let bend = 0.16 * (noise(vec2f(y * 55, c.y * 91)) - 0.5) + 0.10 * (noise(vec2f(y * 160, c.z * 57)) - 0.5);
    let to = cell + 0.5 + (c.yz - 0.5) * 0.45 - q; let off = dot(to, n);
    let there = (1 - smoothstep(0.34, 0.54, abs(off))) * smoothstep(0.2, 0.5, steep) * steady;
    if (there <= 0) { continue; }
    let side = (dot(to, vec2f(-n.y, n.x)) + bend) * GAP;            // metres to the middle of the run
    // It sticks and slips: the way never goes back.
    let period = 0.07 + 0.08 * e.x; let pace = mix(0.004, 0.016, e.y); let beat = 0.9 + e.z;
    let gone = pace * (time + 0.85 / beat * sin(time * beat + 6.28 * e.x)) + e.z * period;
    let back = fract((gone - y) / period) * period;                  // metres above the head of the drop
    let before = period - back;                                      // metres below the head
    let r = (0.0011 + 0.0008 * e.y) * there;
    let along = select(-before / r, back / (2.4 * r), back < before);   // round below, drawn out above
    let d = length(vec2f(side / r, along));
    let sideways = (u * -n.y + w * n.x); let downhill = normalize(axis - normal * dot(axis, normal));
    if (d < 1) {
      out.slope += (sideways * side / r + downhill * along) * 1.1 * seen;
      out.cover = max(out.cover, (1 - smoothstep(0.8, 1.0, d)) * seen);
    }
    // The trail thins out behind it and breaks up.
    let left = 1 - smoothstep(0.25, 0.95, back / period); let broken = smoothstep(0.15, 0.6, left + 0.7 * (noise(vec2f(y * 900, c.x * 31)) - 0.5));
    let t = r * 0.5 * (0.5 + 0.5 * left) * broken; let s = abs(side) / max(t, 1e-6);
    if (s < 1) {
      out.slope += sideways * side / t * 0.5 * seen;
      out.cover = max(out.cover, (1 - smoothstep(0.6, 1.0, s)) * 0.85 * seen);
    }
  }
  return out;
}

struct Film {
  cover: f32,        // how much of the skin lies under water
  rough: f32,
  slope: vec3f,      // of beads and drops
  smoother: f32,     // how far the film fills the small bumps
  f0: f32,           // what it throws back straight on: water 0.02
}
// sweat: a sheen first, then beads, then drops that run. wet: a closed film, and drops on it.
fn film(at: vec3f, normal: vec3f, down: vec3f, sweat: f32, wet: f32, time: f32, foot: f32) -> Film {
  var out = Film(0, 0.3, vec3f(0), 0, 0.02);
  if (sweat + wet <= 0.001) { return out; }
  let sheen = 0.8 * smoothstep(0.0, 0.4, sweat);
  let beads = max(smoothstep(0.22, 0.95, sweat), 0.75 * smoothstep(0.35, 1.0, wet));
  let running = max(smoothstep(0.62, 1.0, sweat), smoothstep(0.55, 1.0, wet));
  let fine = domes(at, normal, 0.0030, 0.34, 0.50, beads, foot, 11);
  let large = domes(at, normal, 0.0085, 0.24, 0.55, beads * 0.85, foot, 29);
  let run = runs(at, normal, down, running, time, foot);
  let drops = max(run.cover, max(fine.cover, large.cover));
  // Beads too small to be drawn still shine, as a rougher film.
  let lost = smoothstep(0.0004, 0.0014, foot) * beads * 0.25;
  out.cover = clamp(max(max(sheen, 0.96 * smoothstep(0.0, 0.7, wet)) + lost, drops), 0, 1);
  out.slope = select(select(fine.slope, large.slope, large.cover > 0), run.slope, run.cover > 0);
  out.rough = mix(mix(mix(0.38, 0.25, sheen / 0.8), 0.13, smoothstep(0.0, 0.7, wet)), 0.15, drops);   // drops are smoother than that, but a lamp is wide
  out.rough = mix(out.rough, max(out.rough, 0.30), clamp(lost * 3, 0, 1));
  out.smoother = clamp(0.25 * sheen + 0.8 * wet + drops, 0, 1);
  return out;
}

// The colour of skin under water: light that wants to leave is thrown back by the film, and the skin takes its part again.
// A closed film on a rough, open body throws back 0.47; skin is already smooth and moist inside, so only a part of that is new. 0.2 was chosen by eye.
fn underWater(base: vec3f, cover: f32) -> vec3f { let back = 0.2 * cover; return base * (1 - back) / (1 - back * base); }
`;
