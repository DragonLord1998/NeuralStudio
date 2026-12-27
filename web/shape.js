// The shape of the skin as tools/shape.mjs writes it: how round (per metre), how thick (metres) and how open (0 to 1) it is at each point.
export const SHAPE = [1000, 0.1, 1]; // what the largest number stands for

// -> four numbers for each point, as NeuralShaders wants them
export function shapeFrom(data) {
  const small = new Uint16Array(data),
    n = small.length / 3,
    out = new Float32Array(4 * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) out[4 * i + k] = (small[3 * i + k] / 65535) * SHAPE[k];
  return out;
}
