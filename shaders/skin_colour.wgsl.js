// Written by train/export.py: do not change by hand.
// The colour of skin, from what melanin and blood take out of white light. A fit to a random walk of light with measured coefficients, see train/optics.py.
export const skinColour = /* wgsl */ `
// melanin: 0 very light .. 1 very dark; blood: -1 pale .. 0 at rest .. 1 flushed. Linear red, green and blue.
fn skinColour(melanin: f32, blood: f32) -> vec3f {
  let m = exp2(5 * (clamp(melanin, 0, 1) - 1)); let b = clamp(blood, -1, 1);
  return exp(vec3f(-0.54584, -0.99621, -1.3061)
    + vec3f(-1.3594, -2.0269, -2.8995) * m
    + vec3f(0.4064, 0.78233, 1.221) * m * m
    + vec3f(-0.11647, -0.22085, -0.17655) * m * m * m
    + vec3f(-0.17649, -0.56412, -0.58067) * b
    + vec3f(-0.077771, -0.21729, -0.18833) * b * b
    + vec3f(-0.01786, -0.025037, -0.01648) * b * b * b
    + vec3f(0.069086, 0.26387, 0.51102) * m * b
    + vec3f(0.020411, 0.098354, 0.13969) * m * b * b
    + vec3f(-0.62127, -0.65691, -0.95116) * sqrt(m));
}
`;

// The same outside of the shaders.
const FIT = [
  [-0.54584, -0.99621, -1.3061],
  [-1.3594, -2.0269, -2.8995],
  [0.4064, 0.78233, 1.221],
  [-0.11647, -0.22085, -0.17655],
  [-0.17649, -0.56412, -0.58067],
  [-0.077771, -0.21729, -0.18833],
  [-0.01786, -0.025037, -0.01648],
  [0.069086, 0.26387, 0.51102],
  [0.020411, 0.098354, 0.13969],
  [-0.62127, -0.65691, -0.95116],
];
export function skinColourOf(melanin, blood) {
  const m = 2 ** (5 * (Math.min(1, Math.max(0, melanin)) - 1)),
    b = Math.min(1, Math.max(-1, blood)),
    of = [1, m, m * m, m ** 3, b, b * b, b ** 3, m * b, m * b * b, Math.sqrt(m)];
  return [0, 1, 2].map((c) => Math.exp(of.reduce((sum, v, i) => sum + v * FIT[i][c], 0)));
}
