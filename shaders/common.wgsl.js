// What every shader here shares: shine, chance, and small bumps that tilt the surface.
//
// Strength of light: a light of colour 1 makes a white, matt surface that faces it look 1.
export const common = /* wgsl */ `
const PI = 3.14159265;

struct Light { to: vec3f, colour: vec3f, shown: f32 }   // to: towards the light, length 1; shown: 0 in shadow .. 1

// ---- shine ----
// GGX. a: roughness squared; f0: what is thrown back straight on. Holds the cosine to the light, and the pi that this strength of light asks for: do not multiply again.
fn ggx(n: vec3f, v: vec3f, l: vec3f, a: f32, f0: f32) -> f32 {
  let h = normalize(v + l); let nl = clamp(dot(n, l), 0, 1); let nv = clamp(dot(n, v), 0.02, 1);
  let nh = clamp(dot(n, h), 0, 1); let vh = clamp(dot(v, h), 0, 1);
  let d = nh * nh * (a * a - 1) + 1;
  let see = 0.5 / max(mix(2 * nl * nv, nl + nv, a), 1e-4);
  return a * a / max(d * d, 1e-9) * see * (f0 + (1 - f0) * pow(1 - vh, 5)) * nl;
}
// How much of all the light around a surface throws back towards v, by Karis' fit ("Physically based shading on mobile", 2014).
fn mirrored(nv: f32, rough: f32, f0: f32) -> f32 {
  let r = rough * vec4f(-1, -0.0275, -0.572, 0.022) + vec4f(1, 0.0425, 1.04, -0.04);
  let a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  return clamp(f0 * (-1.04 * a + r.z) + 1.04 * a + r.w, 0, 1);
}

// ---- chance ----
fn chance3(p: vec3f) -> vec3f {
  var q = bitcast<vec3u>(vec3i(p)) * vec3u(1597334673u, 3812015801u, 2798796415u);
  q = (q.x ^ q.y ^ q.z) * vec3u(1597334673u, 3812015801u, 2798796415u);
  q = (q ^ (q >> vec3u(15u))) * vec3u(2246822519u, 3266489917u, 668265263u);
  return vec3f(q >> vec3u(8u)) / 16777216;
}
fn chance(p: vec2f) -> f32 { return chance3(vec3f(p, 7)).x; }
fn noise(p: vec2f) -> f32 {
  let i = floor(p); let f = p - i; let s = f * f * (3 - 2 * f);
  return mix(mix(chance(i), chance(i + vec2f(1, 0)), s.x), mix(chance(i + vec2f(0, 1)), chance(i + vec2f(1, 1)), s.x), s.y);
}
// The same, closed after so many steps of x.
fn noiseRound(p: vec2f, round: f32) -> f32 {
  let i = floor(p); let f = p - i; let s = f * f * (3 - 2 * f);
  let a = i.x - round * floor(i.x / round); let b = i.x + 1 - round * floor((i.x + 1) / round);
  return mix(mix(chance(vec2f(a, i.y)), chance(vec2f(b, i.y)), s.x), mix(chance(vec2f(a, i.y + 1)), chance(vec2f(b, i.y + 1)), s.x), s.y);
}

// ---- small bumps ----
// Tilts a surface by a height that rises by rise.x and rise.y metres from one pixel to the next. px, py: how the place moves with the pixel.
fn tilt(n: vec3f, px: vec3f, py: vec3f, rise: vec2f) -> vec3f {
  let a = cross(py, n); let b = cross(n, px); let whole = dot(px, a);
  if (abs(whole) < 1e-18) { return n; }
  var up = (rise.x * a + rise.y * b) / whole;
  up *= min(1.0, 1.2 / max(length(up), 1e-6));
  return normalize(n - up);
}
`;
