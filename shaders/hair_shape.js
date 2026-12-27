// How thick hair lies. The hair as it was made is laid out in a grid of small boxes; whoever wants to know how dark it is somewhere asks how much of it is in the way.
const CELL = 0.008; // metres

// hair: { count, points, at }; wide: metres, of one strand. Gives a function (place, direction) -> how many strands lie one behind the other on the way out, on average.
export function thicknessOf({ count, points, at }, wide) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < at.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], at[i]);
    hi[i % 3] = Math.max(hi[i % 3], at[i]);
  }
  const size = lo.map((l, a) => Math.floor((hi[a] - l) / CELL) + 1),
    boxes = new Float32Array(size[0] * size[1] * size[2]);
  const box = (x, y, z) => {
    const i = Math.floor((x - lo[0]) / CELL),
      j = Math.floor((y - lo[1]) / CELL),
      k = Math.floor((z - lo[2]) / CELL);
    return i < 0 || j < 0 || k < 0 || i >= size[0] || j >= size[1] || k >= size[2] ? -1 : i + size[0] * (j + size[1] * k);
  };
  for (let s = 0; s < count; s++)
    for (let p = 1; p < points; p++) {
      const b = 3 * (s * points + p),
        a = b - 3,
        d = [at[b] - at[a], at[b + 1] - at[a + 1], at[b + 2] - at[a + 2]],
        long = Math.hypot(...d),
        many = Math.ceil(long / CELL);
      for (let k = 0; k < many; k++) {
        const f = (k + 0.5) / many;
        boxes[box(at[a] + d[0] * f, at[a + 1] + d[1] * f, at[a + 2] + d[2] * f)] += long / many;
      }
    }
  const each = (wide * CELL) / CELL ** 3; // from metres of hair in a box to strands crossed on the way through it
  return ([x, y, z], [dx, dy, dz], reach = 0.08) => {
    let sum = 0;
    for (let gone = CELL * 0.75; gone < reach; gone += CELL) {
      const b = box(x + dx * gone, y + dy * gone, z + dz * gone);
      if (b >= 0) sum += boxes[b];
    }
    return sum * each;
  };
}

// For every point of every strand how open it is, 1 at the outside .. 0 deep inside. middle: of the head; below it hair hangs around an upright line.
export function opennessOf(hair, middle, thickness) {
  const { count, points, at } = hair,
    open = new Float32Array(count * points);
  for (let i = 0; i < open.length; i++) {
    const p = [at[3 * i], at[3 * i + 1], at[3 * i + 2]],
      out = [p[0] - middle[0], Math.max(0, p[1] - middle[1]), p[2] - middle[2]],
      l = 1 / (Math.hypot(...out) || 1);
    open[i] = Math.exp(
      -0.3 *
        thickness(
          p,
          out.map((v) => v * l),
        ),
    );
  }
  return open;
}
