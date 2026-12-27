// How a home is drawn. Its light was worked out beforehand (tools/bake.py): daylight and every lamp on its own, so that lamps can be switched
// and day can become evening. home.js decides what is shown and how doors, drawers, lamps and curtains stand.
export const LAMPS = 12,
  BALLS = 16,
  PANES = 8,
  TAPS = 4,
  SPRAY = 1200, // drops of the shower
  DROPS = SPRAY + 160; // and those that splash up under a tap

// spread: metres to both sides that a place can lie; wide: the same for places on a surface; day, lamp: the brightest light; gamma: does the
// picture want its colours ready for the screen; quilt: number of the material blankets are made of
export const homeShader = ({ spread, wide, day, lamp, gamma, quilt }) => /* wgsl */ `
struct Home {
  view: mat4x4f,                      // from the room to the screen, depth 0 to 1
  shadow: mat4x4f,                    // from the room to the shadow picture
  eye: vec4f, right: vec4f, up: vec4f, ahead: vec4f,   // right, up: as long as the picture is wide and high one metre ahead; w: exposure, seconds, 1 day .. 0 evening, 1 seen from outside
  sun: vec4f,                         // towards the light the shadows are thrown by; w: how strong they are
  sky: vec4f,                         // colour of the daylight
  wall: vec4f,                        // colour of a wall in the room of the eye
  bath: vec4f,                        // middle of the water (x, z), its height, how strongly the shower runs
  half: vec4f,                        // half the size of the water, down where it is low and up where it is high
  high: vec4f,                        // the two heights this belongs to, the tap that fills it, number of taps
  shower: vec4f,                      // where it comes out, half its width
  far: vec4f,                         // what lies outside: how much brighter it is shown than the rooms
  flow: vec4f,                        // how far the taps are on
  owner: vec4f,                       // the part each tap belongs to, for what the water mirrors
  taps: array<vec4f, ${TAPS}>,        // where water comes out, and how deep it falls
  wet: array<vec4f, ${TAPS}>,         // light beside the taps
  lamps: array<vec4f, ${LAMPS}>,      // colour, times how far it is on
  bulbs: array<vec4f, ${LAMPS}>,      // where they are
  balls: array<vec4f, ${BALLS}>,      // whoever is there, roughly: middle and radius
  panes: array<vec4f, ${PANES * 2}>,  // the windows: middle and half the height, then half the width as a way along the wall
}
struct Part { a: vec4f, b: vec4f, c: vec4f, x: vec4f, y: vec4f }   // x: glow, softness (below 0: outdoors), daylight let in, its four lamps; y: where its light comes from, window
struct Stuff { tint: vec3f, rough: f32, size: f32, metal: f32, bump: f32, sheen: f32, layer: f32, big: f32, kind: f32, rise: f32 }
@group(0) @binding(0) var<uniform> H: Home;
@group(0) @binding(1) var<storage, read> parts: array<Part>;
@group(0) @binding(2) var<storage, read> stuff: array<Stuff>;
@group(0) @binding(3) var again: sampler;
@group(0) @binding(4) var once: sampler;
@group(0) @binding(5) var bigs: texture_2d_array<f32>;
@group(0) @binding(6) var smalls: texture_2d_array<f32>;
@group(0) @binding(7) var bigRise: texture_2d_array<f32>;
@group(0) @binding(8) var smallRise: texture_2d_array<f32>;
@group(0) @binding(9) var sheetDay: texture_2d<f32>;
@group(0) @binding(10) var sheetLamp: texture_2d<f32>;
@group(0) @binding(11) var shade: texture_depth_2d;
@group(0) @binding(12) var nearer: sampler_comparison;
@group(0) @binding(13) var views: texture_2d_array<f32>;
@group(0) @binding(14) var shows: texture_2d_array<f32>;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) at: vec3f, @location(1) @interpolate(perspective, centroid) n: vec3f,
  @location(2) uv: vec2f, @location(3) @interpolate(perspective, centroid) colour: vec4f,
  @location(4) @interpolate(perspective, centroid) day: vec3f, @location(5) @interpolate(perspective, centroid) lamp: vec3f,
  @location(6) @interpolate(flat) what: u32, @location(7) @interpolate(flat) part: u32,
}

// the four lamps that matter in a room are four digits of one number
fn lampOf(four: f32, k: u32) -> u32 {
  var n = u32(four + 0.5);
  for (var i = 0u; i < k; i++) { n /= ${LAMPS}u; }
  return n % ${LAMPS}u;
}
fn lit(l: vec4f, four: f32) -> vec3f {
  let q = l * l * ${lamp.toFixed(3)};
  return q.x * H.lamps[lampOf(four, 0u)].rgb + q.y * H.lamps[lampOf(four, 1u)].rgb + q.z * H.lamps[lampOf(four, 2u)].rgb + q.w * H.lamps[lampOf(four, 3u)].rgb;
}
// how far mattress and cushions give way under somebody
fn dent(p: vec3f) -> f32 {
  var most = 0.0;
  for (var k = 0u; k < ${BALLS}u; k++) {
    let b = H.balls[k];
    if (b.w <= 0.0) { continue; }
    let d = length(p.xz - b.xz) / b.w;
    if (d < 2.4) { most = max(most, (p.y - (b.y - b.w) + 0.004) * exp(-d * d * 0.8)); }
  }
  return clamp(most, 0.0, 0.16);
}
@vertex fn thing(@builtin(instance_index) k: u32, @location(0) pos: vec4u, @location(1) normal: vec4f, @location(2) uv: vec2f,
                 @location(3) colour: vec4f, @location(4) day: u32, @location(5) lamp: vec4f) -> Out {
  let q = parts[k];
  let own = vec4f((vec3f(pos.xyz) / 65535.0 * 2.0 - 1.0) * ${spread.toFixed(3)}, 1.0);
  var p = vec3f(dot(q.a, own), dot(q.b, own), dot(q.c, own));
  var n = vec3f(dot(q.a.xyz, normal.xyz), dot(q.b.xyz, normal.xyz), dot(q.c.xyz, normal.xyz));
  let what = pos.w & 255u;
  if (stuff[what].kind == 10.0 && q.x.x > 0.0) {                          // curtains and leaves move in the draught
    let w = q.x.x * 0.06 * sin(p.x * 3.0 + p.z * 2.0 + H.right.w * 2.1) * clamp(2.4 - p.y, 0.0, 1.6);
    p += n * w;
  }
  let soft = colour.a * q.x.y;
  if (soft > 0.0) {
    let h = dent(p);
    if (h > 0.0005) {
      n = normalize(n + vec3f(dent(p + vec3f(0.02, 0, 0)) - h, 0.0, dent(p + vec3f(0, 0, 0.02)) - h) * 50.0 * soft * max(n.y, 0.0));
      p.y -= h * soft;
    }
  }
  var o: Out;
  o.clip = H.view * vec4f(p, 1.0);
  o.at = p; o.n = n; o.uv = uv * ${wide.toFixed(3)}; o.colour = colour;
  o.what = what | ((pos.w >> 8u) << 8u); o.part = k;
  if (normal.w > 0.5) {                                                   // walls and floors have a picture of their light
    o.day = vec3f(unpack2x16unorm(day), 0.0); o.what |= 0x80000000u;
    let behind = dot(normal.xyz, H.eye.xyz - p) < 0.0;                     // a wall seen from behind is not there,
    let front = q.x.y < 0.0 && H.ahead.w > 0.5 && abs(normal.y) < 0.5;     // nor the front of the house while one looks at the home as a model
    if (behind || front) { o.clip = vec4f(2.0, 2.0, 2.0, 1.0); }
  } else {
    let d = vec3f(f32(day & 1023u), f32((day >> 10u) & 1023u), f32((day >> 20u) & 1023u)) / 1023.0;
    o.day = d * d * ${day.toFixed(3)};
    o.lamp = lit(lamp, q.x.w);
  }
  return o;
}

fn tone(x: vec3f) -> vec3f {
  let c = x * H.eye.w;
  return pow(clamp(c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)), vec3f(${gamma ? '1.0 / 2.2' : '1.0'}));
}
// the shadow of whoever is there, and the dark where they touch something
fn under(p: vec3f, n: vec3f) -> f32 {
  var full = 1.0;
  if (H.sun.w > 0.0) {
    let q = H.shadow * vec4f(p + n * 0.006, 1.0);
    let c = vec3f(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5, q.z - 0.0014);
    if (all(c > vec3f(0.01)) && all(c < vec3f(0.99))) {
      var sum = 0.0;
      for (var i = 0; i < 12; i++) {
        let a = f32(i) * 2.39996; let r = sqrt((f32(i) + 0.5) / 12.0) * 0.011;
        sum += textureSampleCompareLevel(shade, nearer, c.xy + r * vec2f(cos(a), sin(a)), c.z);
      }
      full = 1.0 - H.sun.w * (1.0 - sum / 12.0) * clamp(dot(n, H.sun.xyz) * 2.0, 0.0, 1.0);
    }
  }
  var close = 1.0;
  for (var k = 0u; k < ${BALLS}u; k++) {
    let b = H.balls[k];
    if (b.w <= 0.0) { continue; }
    let v = b.xyz - p; let d2 = dot(v, v);
    if (d2 > b.w * b.w * 14.0) { continue; }
    let d = sqrt(d2);
    close *= 1.0 - 0.75 * clamp(dot(n, v) / d * 0.6 + 0.4, 0.0, 1.0) * max(min(b.w * b.w / d2, 1.0) - 0.0714, 0.0) * 1.077;
  }
  return full * mix(1.0, close, 0.8);
}
// what lies outside: a picture for the day and one for the evening
fn view(d: vec3f) -> vec3f {
  let turn = atan2(d.x, d.z) / 3.1415927 + 0.64;                          // once there and once back is the whole round, so nothing ends anywhere
  let there = 1.0 - abs(1.0 - fract(turn * 0.5) * 2.0);
  let v = 0.418 - atan2(d.y, length(d.xz)) / 1.77;
  let at = vec2f(there, clamp(v, 0.004, 0.996)); let soft = clamp(max(v - 0.996, 0.004 - v) * 150.0, 0.0, 9.0);   // further down it is only green
  return mix(textureSampleLevel(views, once, at, 1, soft).rgb * 0.8, textureSampleLevel(views, once, at, 0, soft).rgb * 1.5, H.up.w) * H.far.x;
}
// what a shining surface shows: the window, the lamps, and the light of the room
fn mirrored(p: vec3f, r: vec3f, rough: f32, near: vec3f, q: Part) -> vec3f {
  var c = near * (0.55 + 0.35 * r.y);
  if (q.y.w >= 0.0) {
    let k = u32(q.y.w + 0.5) * 2u;
    let mid = H.panes[k].xyz; let along = H.panes[k + 1u].xyz; let wide = length(along);
    let out = normalize(cross(along, vec3f(0.0, 1.0, 0.0)));
    let t = dot(mid - p, out) / dot(r, out);
    if (t > 0.0) {
      let h = p + r * t - mid; let soft = 0.02 + rough * t * 0.9;
      let x = abs(dot(h, along) / wide) - wide; let y = abs(h.y) - H.panes[k].w;
      let on = smoothstep(soft, -soft, x) * smoothstep(soft, -soft, y) * q.x.z;
      if (on > 0.001) { c += on * mix(H.sky.rgb * 1.9, view(r) * 1.4, clamp(1.0 - rough * 5.0, 0.0, 1.0)); }
    }
  }
  for (var i = 0u; i < 4u; i++) {
    let l = lampOf(q.x.w, i); let v = H.bulbs[l].xyz - p; let far = length(v);
    let off = acos(clamp(dot(v / far, r), -1.0, 1.0)); let wide = 0.10 / far + rough * rough * 0.8;
    c += H.lamps[l].rgb * exp(-off * off / (wide * wide)) * 0.012 / (wide * wide + 0.002) / (far * far + 0.6);
  }
  return c;
}
fn picture(m: Stuff, uv: vec2f, dx: vec2f, dy: vec2f) -> vec3f {
  if (m.big > 0.5) { return textureSampleGrad(bigs, again, uv, i32(m.layer), dx, dy).rgb; }
  return textureSampleGrad(smalls, again, uv, i32(m.layer), dx, dy).rgb;
}
fn rise(m: Stuff, uv: vec2f, dx: vec2f, dy: vec2f) -> f32 {
  if (m.big > 0.5) { return textureSampleGrad(bigRise, again, uv, i32(m.layer), dx, dy).r; }
  return textureSampleGrad(smallRise, again, uv, i32(m.layer), dx, dy).r;
}
struct Look { colour: vec3f, clear: f32 }
fn look(i: Out) -> Look {
  let m = stuff[i.what & 255u]; let q = parts[i.part];
  let v = normalize(H.eye.xyz - i.at);
  var n = normalize(i.n);
  if (dot(n, v) < 0.0) { n = -n; }
  let step = select(1.0, m.size, m.size > 0.0);
  let uv = i.uv / step; let dx = dpdx(uv); let dy = dpdy(uv);
  let px = dpdx(i.at); let py = dpdy(i.at);
  var base = i.colour.rgb * i.colour.rgb * (i.colour.rgb * 0.305 + 0.682) + i.colour.rgb * 0.0125;
  base *= pow(m.tint, vec3f(2.2));
  if (m.layer >= 0.0) { base *= picture(m, uv, dx, dy); }
  var bent = n;
  if (m.rise > 0.5 && length(px) < 0.006) {
    let fade = 1.0 - smoothstep(0.003, 0.006, length(px));
    let h = rise(m, uv, dx, dy);
    let tall = m.bump * 0.0016 * min(step, 1.0) * fade;
    let hx = (rise(m, uv + dx, dx, dy) - h) * tall; let hy = (rise(m, uv + dy, dx, dy) - h) * tall;
    let a = cross(py, n); let b = cross(n, px); let det = dot(px, a);
    if (abs(det) > 1e-14) { bent = normalize(abs(det) * n - sign(det) * (hx * a + hy * b)); }
  }
  // light that arrives here
  var day = i.day; var lamp = i.lamp;
  if (i.what >= 0x80000000u) {
    let d = textureSampleLevel(sheetDay, once, i.day.xy, 0.0).rgb;
    day = d * d * ${day.toFixed(3)};
    lamp = lit(textureSampleLevel(sheetLamp, once, i.day.xy, 0.0), q.x.w);
  }
  let to = normalize(q.y.xyz - i.at);
  let dark = under(i.at, n);
  var light = (day * H.sky.rgb * q.x.z + lamp) * dark;
  light *= clamp(1.0 + 1.3 * (dot(bent, to) - dot(n, to)), 0.35, 1.7);
  let nv = clamp(dot(bent, v), 0.02, 1.0);
  let kind = u32(m.kind + 0.5);
  var o = Look(vec3f(0.0), 1.0);
  if (kind == 1u) {                                                       // glass
    let f = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
    o.colour = mirrored(i.at, reflect(-v, n), 0.03, light, q) * f * 1.4 + base * light * 0.03;
    o.clear = 0.05 + f;
    return o;
  }
  if (kind == 3u || kind == 4u) {                                         // screens
    let shine = mirrored(i.at, reflect(-v, n), 0.12, light, q) * (0.04 + 0.6 * pow(1.0 - nv, 5.0));
    if (q.x.x > 0.0) {
      let a = textureSampleLevel(shows, once, i.uv, 0, 0.0).rgb; let b = textureSampleLevel(shows, once, i.uv, 1, 0.0).rgb;
      let glow = select(mix(a, b, clamp(q.x.x - 1.0, 0.0, 1.0)) * 1.5, vec3f(0.80, 0.86, 0.95), kind == 4u);
      o.colour = glow * min(q.x.x, 1.0) + shine;
    } else { o.colour = vec3f(0.006) + shine; }
    return o;
  }
  if (kind == 5u || kind == 6u) {                                         // shades and bulbs glow while their lamp is on
    let l = H.lamps[u32(max(q.x.x - 1.0, 0.0) + 0.5)].rgb * select(0.0, 1.0, q.x.x > 0.5);
    let through = select(1.1, 5.0, kind == 6u);
    o.colour = base * light + base * l * through * (0.65 + 0.35 * nv);
    return o;
  }
  if (kind == 8u) {                                                       // the water of the toilet turns while it is flushed
    let c = i.at.xz; let t = H.right.w; let go = q.x.x;
    let w = vec2f(sin(c.x * 60.0 + t * 1.3) + go * 4.0 * sin(c.y * 90.0 + t * 26.0), cos(c.y * 55.0 - t * 1.1) + go * 4.0 * cos(c.x * 90.0 - t * 24.0)) * 0.03;
    let m2 = normalize(n + vec3f(w.x, 0.0, w.y)); let f2 = 0.03 + 0.97 * pow(1.0 - clamp(dot(m2, v), 0.0, 1.0), 5.0);
    o.colour = mirrored(i.at, reflect(-v, m2), 0.02, light, q) * f2 + light * vec3f(0.5, 0.62, 0.64) * (0.12 + 0.4 * go * abs(w.x) * 8.0);
    o.clear = 0.22 + f2 + 0.3 * go;
    return o;
  }
  if (kind == 7u) { o.colour = base * light + vec3f(1.9, 0.16, 0.03) * q.x.x; return o; }     // a hot plate
  // everything else
  let r = reflect(-v, bent);
  let f0 = mix(vec3f(0.04), base, m.metal);
  let f = f0 + (max(vec3f(1.0 - m.rough), f0) - f0) * pow(1.0 - nv, 5.0);
  let blunt = m.rough * m.rough;
  if (m.metal < 0.5) { o.colour = base * light * (1.0 - f); }
  if (m.rough < 0.8 || m.metal > 0.5) { o.colour += mirrored(i.at, r, blunt, light, q) * f * dark; }
  if (kind == 2u) { o.colour = mirrored(i.at, r, 0.0, light * 0.9, q) * 0.9; }
  if (m.sheen > 0.0) { o.colour += (base * 0.6 + 0.02) * light * m.sheen * pow(1.0 - nv, 3.0) * 1.6; }
  if (kind == 10u) { o.colour += base * day * H.sky.rgb * q.x.z * 0.25; }
  return o;
}
@fragment fn solid(i: Out) -> @location(0) vec4f { return vec4f(tone(look(i).colour), 1.0); }
@fragment fn clearly(i: Out) -> @location(0) vec4f {
  let l = look(i);
  return vec4f(tone(l.colour) * min(l.clear * 1.2, 1.0), l.clear * 0.6);
}
struct Far { @builtin(position) clip: vec4f, @location(0) uv: vec2f }
@vertex fn wide(@builtin(vertex_index) i: u32) -> Far {
  let p = vec2f(f32(i & 1u), f32(i >> 1u)) * 4.0 - 1.0;
  return Far(vec4f(p, 1.0, 1.0), p);
}
@fragment fn outside(i: Far) -> @location(0) vec4f {
  let d = normalize(H.ahead.xyz + H.right.xyz * i.uv.x + H.up.xyz * i.uv.y);
  if (H.ahead.w > 0.5) {                                                  // the home as a model on a table
    let c = mix(vec3f(0.878, 0.894, 0.914), vec3f(0.945, 0.951, 0.958), smoothstep(0.0, 1.0, clamp((0.75 - i.uv.y) / 1.45, 0.0, 1.0)));
    return vec4f(pow(mix(vec3f(0.10, 0.12, 0.16), c, 0.25 + 0.75 * H.up.w), vec3f(${gamma ? '1.0' : '2.2'})), 1.0);
  }
  if (H.wall.w > 0.5) { return vec4f(tone(view(d)), 1.0); }
  // indoors the sky is only where there is a window; a gap as wide as a hair between two walls is as dark as the wall
  for (var k = 0u; k < ${PANES * 2}u; k += 2u) {
    let along = H.panes[k + 1u].xyz; let wide = length(along);
    if (wide < 0.01) { continue; }
    let out = normalize(cross(along, vec3f(0.0, 1.0, 0.0)));
    let t = dot(H.panes[k].xyz - H.eye.xyz, out) / dot(d, out);
    let h = H.eye.xyz + d * t - H.panes[k].xyz;
    if (t > 0.0 && abs(dot(h, along) / wide) < wide + 0.12 && abs(h.y) < H.panes[k].w + 0.12) { return vec4f(tone(view(d)), 1.0); }
  }
  return vec4f(tone(H.wall.rgb), 1.0);
}

// ---- water: drawn out of nothing but time. Streams from the taps, the shower drop by drop, the bath as it fills ----
struct Wet { @builtin(position) clip: vec4f, @location(0) at: vec3f, @location(1) n: vec3f, @location(2) @interpolate(flat) k: u32, @location(3) fade: f32 }
fn away() -> Wet { return Wet(vec4f(2.0, 2.0, 2.0, 1.0), vec3f(0.0), vec3f(0.0, 1.0, 0.0), 0u, 0.0); }
fn chance(i: f32, s: f32) -> f32 { return fract(sin(i * 12.9898 + s * 78.233) * 43758.5453); }
fn filler() -> u32 { return u32(H.high.z + 0.5); }
fn depth(k: u32) -> f32 { return select(H.taps[k].w, max(H.taps[k].w, H.bath.z), k == filler()); }
@vertex fn stream(@builtin(vertex_index) v: u32, @builtin(instance_index) k: u32) -> Wet {
  let on = H.flow[k];
  if (on < 0.02) { return away(); }
  let c = array<vec2u, 6>(vec2u(0, 0), vec2u(1, 0), vec2u(0, 1), vec2u(0, 1), vec2u(1, 0), vec2u(1, 1))[v % 6u];
  let q = vec2u(v / 6u % 10u, v / 60u) + c;
  let a = f32(q.x) * 0.62831853; let s = f32(q.y) / 20.0;
  let top = H.taps[k].xyz; let low = mix(top.y, depth(k), min(on * 3.0, 1.0));
  let y = mix(top.y, low, s); let speed = sqrt(0.8 + 19.62 * (top.y - y));
  let r = 0.0082 * sqrt(on * 0.9 / speed) * (1.0 + 0.16 * s * sin(y * 95.0 + H.right.w * 41.0 + a * 2.0) + 0.7 * smoothstep(0.93, 1.0, s));
  let n = vec3f(cos(a), 0.0, sin(a));
  let p = vec3f(top.x, y, top.z) + n * r;
  return Wet(H.view * vec4f(p, 1.0), p, n, k, 1.0);
}
// how far a drop falls before it meets something: the water, the floor of the bath, or somebody
fn stop(x: vec2f, low: f32) -> f32 {
  var y = low;
  for (var i = 0u; i < ${BALLS}u; i++) {
    let b = H.balls[i]; let d = distance(x, b.xz);
    if (d < b.w) { y = max(y, b.y + sqrt(b.w * b.w - d * d) + 0.012); }
  }
  return y;
}
@vertex fn drop(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Wet {
  let f = f32(i); var p: vec3f; var way: vec3f; var thick = 0.0011; var k = filler(); var fade = 0.75;
  if (i < ${SPRAY}u) {                                                    // the shower
    if (H.bath.w < 0.02 || chance(f, 9.0) > H.bath.w) { return away(); }
    let a = chance(f, 1.0) * 6.2831853; let r = sqrt(chance(f, 2.0)) * H.shower.w;
    let t = fract(H.right.w * 1.7 + chance(f, 3.0)) * 0.588; let out = vec2f(cos(a), sin(a)) * r;
    let x = H.shower.xz + out * (1.0 + 0.5 * t);
    let low = stop(x, depth(k)); let high = H.shower.y - low;
    let hit = (sqrt(2.6 * 2.6 + 19.62 * high) - 2.6) / 9.81; let after = t - hit;
    if (after < 0.0) {
      p = vec3f(x.x, H.shower.y - 2.6 * t - 4.905 * t * t, x.y);
      way = vec3f(out.x * 0.5, -(2.6 + 9.81 * t), out.y * 0.5) * 0.0085;
    } else {
      if (after > 0.13) { return away(); }
      let b = chance(f, 5.0) * 6.2831853; let u = 0.25 + 0.5 * chance(f, 6.0);
      p = vec3f(x.x + cos(b) * u * after, low + (0.55 + 0.5 * chance(f, 7.0)) * after - 4.905 * after * after, x.y + sin(b) * u * after);
      way = vec3f(cos(b) * u, 0.7 - 9.81 * after, sin(b) * u) * 0.004; thick = 0.0013; fade = 0.6 * (1.0 - after / 0.13);
    }
  } else {                                                                // what splashes up under a tap
    k = (i - ${SPRAY}u) % ${TAPS}u;
    let on = H.flow[k];
    if (on < 0.05) { return away(); }
    let t = fract(H.right.w * 3.1 + chance(f, 1.0)) * 0.17; let b = chance(f, 2.0) * 6.2831853 + floor(H.right.w * 3.1 + chance(f, 1.0)) * 2.4; let u = 0.15 + 0.35 * chance(f, 4.0);
    p = vec3f(H.taps[k].x + cos(b) * u * t, depth(k) + 0.004 + (0.5 + 0.5 * chance(f, 3.0)) * t - 4.905 * t * t, H.taps[k].z + sin(b) * u * t);
    way = vec3f(cos(b) * u, 0.7 - 9.81 * t, sin(b) * u) * 0.004; fade = 0.7 * on;
  }
  let c = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1))[v];
  let look = normalize(H.eye.xyz - p);
  let side = normalize(cross(way, look));
  p += way * c.y + side * c.x * thick;
  return Wet(H.view * vec4f(p, 1.0), p, normalize(side * c.x * 0.7 + look), k, fade);
}
fn ripple(x: vec2f) -> f32 {
  let t = H.right.w; let k = filler();
  var h = 0.0006 * (sin(x.x * 21.0 + t * 1.7) + sin(x.y * 27.0 - t * 2.1 + x.x * 9.0) + sin((x.x + x.y) * 34.0 + t * 2.9) * 0.6);
  let d = distance(x, H.taps[k].xz); h += H.flow[k] * 0.0022 * sin(d * 85.0 - t * 17.0) * exp(-d * 5.0);
  h += H.bath.w * 0.0011 * (sin(x.x * 130.0 + t * 23.0) * sin(x.y * 117.0 - t * 19.0) + sin(x.x * 71.0 - t * 15.0) * sin(x.y * 83.0 + t * 21.0));
  for (var i = 0u; i < ${BALLS}u; i++) {
    let b = H.balls[i]; let e = distance(x, b.xz) - b.w;
    if (b.w > 0.0 && abs(b.y - H.bath.z) < b.w && e < 0.5) { h += 0.0011 * sin(e * 52.0 - t * 5.0) * exp(-max(e, 0.0) * 7.0); }
  }
  return h;
}
@vertex fn pool(@builtin(vertex_index) v: u32) -> Wet {
  let c = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1))[v % 6u];
  let q = (vec2f(f32(v / 6u % 32u), f32(v / 192u)) + c) / vec2f(32.0, 14.0) * 2.0 - 1.0;
  let k = clamp((H.bath.z - H.high.x) / (H.high.y - H.high.x), 0.0, 1.0);
  let half = mix(H.half.xy, H.half.zw, k);
  let p = vec3f(H.bath.x + q.x * half.x, H.bath.z, H.bath.y + q.y * half.y);
  return Wet(H.view * vec4f(p + vec3f(0.0, ripple(p.xz), 0.0), 1.0), p, vec3f(q.x * half.x, 0.0, q.y * half.y), filler(), k);
}
fn shining(p: vec3f, n: vec3f, k: u32) -> vec4f {
  let q = parts[u32(H.owner[k] + 0.5)]; let near = H.wet[k].rgb;
  let v = normalize(H.eye.xyz - p);
  let f = 0.03 + 0.97 * pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 5.0);
  return vec4f(mirrored(p, reflect(-v, n), 0.02, near, q), f);
}
@fragment fn water(i: Wet) -> @location(0) vec4f {
  let s = shining(i.at, normalize(i.n), i.k); let a = (0.16 + 0.75 * s.w) * i.fade;
  return vec4f(tone(s.rgb * (0.5 + s.w) + H.wet[i.k].rgb * 0.35) * a, a * 0.75);
}
// a drop is a small lens: the light behind it gathers in its middle, its rim shows the dark room
@fragment fn bead(i: Wet) -> @location(0) vec4f {
  let s = shining(i.at, normalize(i.n), i.k); let mid = abs(dot(normalize(i.n), normalize(H.eye.xyz - i.at)));
  let core = smoothstep(0.86, 0.99, mid); let a = i.fade * mix(0.30, 0.72, core);
  return vec4f(tone(mix(H.wet[i.k].rgb * 0.45, H.wet[i.k].rgb * 2.6 + s.rgb * 0.6, core)) * a, a);
}
@fragment fn still(i: Wet) -> @location(0) vec4f {
  let half = mix(H.half.xy, H.half.zw, i.fade); let d = abs(i.n.xz) - half + 0.11;
  if (length(max(d, vec2f(0.0))) > 0.11) { discard; }
  let x = i.at.xz; let e = 0.004; let h = ripple(x);
  let n = normalize(vec3f(h - ripple(x + vec2f(e, 0.0)), e, h - ripple(x + vec2f(0.0, e))));
  let s = shining(i.at, n, i.k); let deep = clamp((H.bath.z - H.high.x + 0.04) * 1.6, 0.0, 0.5); let a = clamp(deep + s.w, 0.0, 1.0);
  return vec4f(tone(mix(H.wet[i.k].rgb * vec3f(0.42, 0.60, 0.62) * (1.0 + 26.0 * (n.x + n.z) * 0.12), s.rgb, s.w)) * a, a);
}

// ---- blankets: points moved by this device, light from six sides ----
struct Cover { six: array<vec4f, 6>, tint: vec4f }
@group(1) @binding(0) var<uniform> K: Cover;
struct Fold { @builtin(position) clip: vec4f, @location(0) at: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f }
@vertex fn cover(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f) -> Fold { return Fold(H.view * vec4f(p, 1.0), p, n, uv); }
@fragment fn quilt(i: Fold) -> @location(0) vec4f {
  var n = normalize(i.n); let v = normalize(H.eye.xyz - i.at);
  if (dot(n, v) < 0.0) { n = -n; }
  let m = stuff[${quilt}]; let px = dpdx(i.uv); let py = dpdy(i.uv); let s = m.size;
  let cloth = picture(m, i.uv / s, px / s, py / s);
  // sewn into squares, puffy in between
  let c = fract(i.uv / 0.30) - 0.5; let edge = 0.5 - max(abs(c.x), abs(c.y));
  let ax = dpdx(i.at); let ay = dpdy(i.at); let det = px.x * py.y - py.x * px.y;
  var side = vec3f(0.0); var along = vec3f(0.0);
  if (abs(det) > 1e-12) { side = (ax * py.y - ay * px.y) / det; along = (ay * px.x - ax * py.x) / det; }
  n = normalize(n + (side * sign(c.x) * smoothstep(0.34, 0.5, abs(c.x)) + along * sign(c.y) * smoothstep(0.34, 0.5, abs(c.y))) * 0.42);
  let q = n * n; let a = vec3u(select(0u, 1u, n.x < 0.0), select(2u, 3u, n.y < 0.0), select(4u, 5u, n.z < 0.0));
  let light = (K.six[a.x].rgb * q.x + K.six[a.y].rgb * q.y + K.six[a.z].rgb * q.z) * mix(0.62, 1.0, smoothstep(0.0, 0.05, edge));
  let base = K.tint.rgb * mix(vec3f(1.0), cloth / max(dot(cloth, vec3f(0.333)), 0.05), 0.35) * (0.75 + 0.25 * dot(cloth, vec3f(0.333)) / 0.6);
  let nv = clamp(dot(n, v), 0.0, 1.0);
  return vec4f(tone(base * light * under(i.at, n) + light * 0.05 * pow(1.0 - nv, 3.0)), 1.0);
}
`;

// a picture half as wide and high
export const SMALLER = /* wgsl */ `
@group(0) @binding(0) var large: texture_2d<f32>;
@group(0) @binding(1) var evenly: sampler;
struct Out { @builtin(position) at: vec4f, @location(0) uv: vec2f }
@vertex fn whole(@builtin(vertex_index) i: u32) -> Out {
  let c = vec2f(f32(i & 1u) * 2, f32(i >> 1u) * 2);
  return Out(vec4f(c * vec2f(2, -2) + vec2f(-1, 1), 0, 1), c);
}
@fragment fn half(i: Out) -> @location(0) vec4f { return textureSample(large, evenly, i.uv); }`;
