// The scene that every part of the kit draws in: camera, one main light with shadows, a cool one from the front, one from behind, and light from everywhere.
// Replace it by your own: the other files only need aroundSoft, aroundMirror and, for finished pictures, finish.
export const room = /* wgsl */ `
struct Scene {
  view: mat4x4f, shadow: mat4x4f,
  eye: vec4f,                       // w: seconds
  sun: vec4f, sunColour: vec4f,     // towards the light; sun.w: width of the lit field in metres; sunColour.w: 1 when there is a shadow map
  fill: vec4f, fillColour: vec4f,   // fill.w: metres that a pixel covers one metre away
  back: vec4f, backColour: vec4f,
  around: vec4f,                    // w: 1 leaves the colour linear, 0 makes it ready for the screen
}
fn finish(colour: vec3f) -> vec3f {
  if (scene.around.w > 0.5) { return colour; }
  // Bright skin rolls off gently, as on film, mostly all three colours together, so that it stays the colour of skin.
  let most = max(colour.r, max(colour.g, colour.b)); let over = max(most - 0.6, 0.0); let each = max(colour - 0.6, vec3f(0));
  let c = mix(min(colour, vec3f(0.6)) + each / (1 + 2.2 * each), colour * (min(most, 0.6) + over / (1 + 2.2 * over)) / max(most, 1e-4), 0.6);
  return select(1.055 * pow(max(c, vec3f(1e-5)), vec3f(1 / 2.4)) - 0.055, 12.92 * c, c < vec3f(0.0031308));
}

// Light from everywhere: brighter and cooler from above, warmer from the floor; two wide, dim lamps give wet things something to mirror.
fn aroundSoft(n: vec3f) -> vec3f { return scene.around.rgb * mix(vec3f(0.62, 0.55, 0.50), vec3f(1.05, 1.10, 1.15), n.y * 0.5 + 0.5); }
fn lampIn(r: vec3f, to: vec3f, wide: f32, soft: f32) -> f32 { return smoothstep(cos(min(wide + soft, 3.1)), cos(max(wide - soft, 0.0)), dot(r, to)); }
fn aroundMirror(r: vec3f, rough: f32) -> vec3f {
  let soft = 0.05 + rough * 1.1; let less = 1 / (1 + 3 * rough);
  let up = smoothstep(-0.6 - rough, 0.7 + rough, r.y);
  return scene.around.rgb * (mix(vec3f(0.55, 0.49, 0.45), vec3f(0.95, 1.02, 1.08), up)
    + (lampIn(r, normalize(vec3f(0, 1, 0) + scene.sun.xyz * 0.3), 0.55, soft) * vec3f(3.0, 3.05, 3.1)
     + lampIn(r, scene.fill.xyz, 0.38, soft) * vec3f(2.2, 2.6, 3.0)
     + lampIn(r, scene.back.xyz, 0.42, soft) * vec3f(4.2, 4.4, 4.6)) * less);
}

// Shadows with a soft edge, as wide as a lamp and skin make it: a few millimetres, however near the camera is.
fn shadowAt(at: vec3f, pixel: vec2f, soft: f32) -> f32 {
  if (scene.sunColour.w < 0.5) { return 1.0; }
  let p = scene.shadow * vec4f(at, 1);
  if (any(abs(p.xy) > vec2f(0.985)) || p.z > 1) { return 1.0; }
  let uv = p.xy * vec2f(0.5, -0.5) + 0.5; let size = f32(textureDimensions(shadowMap).x);
  let reach = max(soft / scene.sun.w, 1.5 / size);
  let turn = 6.2832 * fract(52.9829 * fract(dot(pixel, vec2f(0.06711056, 0.00583715))));
  // Fully lit or fully dark all around, as most places are: five looks tell. Only the edge of a shadow gets more.
  var sum = textureSampleCompareLevel(shadowMap, nearer, uv, p.z);
  for (var i = 0; i < 4; i++) { sum += textureSampleCompareLevel(shadowMap, nearer, uv + reach * vec2f(f32(i & 1) * 2 - 1, f32(i >> 1) * 2 - 1), p.z); }
  if (sum < 0.001) { return 0.0; }
  if (sum > 4.999) { return 1.0; }
  sum = 0.0; var way = vec2f(cos(turn), sin(turn));
  for (var i = 0; i < 16; i++) {
    sum += textureSampleCompareLevel(shadowMap, nearer, uv + sqrt((f32(i) + 0.5) / 16) * reach * way, p.z);
    way = vec2f(-0.737368 * way.x - 0.675491 * way.y, 0.675491 * way.x - 0.737368 * way.y);   // on by the golden angle
  }
  return sum / 16;
}
// For skin: on the side away from the light, what counts is whether the light reaches the other side of the flesh.
fn shadowThrough(at: vec3f, n: vec3f, thick: f32, pixel: vec2f) -> f32 {
  let c = dot(n, scene.sun.xyz); let front = smoothstep(-0.12, 0.05, c); var sum = 0.0;
  if (front > 0) { sum += front * shadowAt(at + n * 0.0025, pixel, 0.0024); }
  if (front < 1 && thick < 0.05) { sum += (1 - front) * shadowAt(at - n * (thick + 0.004), pixel, 0.0024); }
  return sum;
}
`;

// The bindings the room needs, in group 0.
export const roomBindings = /* wgsl */ `
@group(0) @binding(0) var<uniform> scene: Scene;
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var nearer: sampler_comparison;
`;
