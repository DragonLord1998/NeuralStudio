// A small tile of skin, 16 mm wide, made from numbers: a net of fine lines between small cells, and pores where some of them meet.
// Red, green: the slopes; blue: how far they spread, so that the shine widens when the lines are too small to be seen; alpha: blotches of all sizes.

export const TILE = 512;

export function skinTile() {
  const n = TILE,
    cells = 30,
    side = n / cells;
  let seed = 7;
  const chance = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const wrap = (v) => ((v % n) + n) % n;
  const px = [],
    py = [];
  for (let i = 0; i < cells * cells; i++) {
    px.push(((i % cells) + 0.15 + 0.7 * chance()) * side);
    py.push((Math.floor(i / cells) + 0.15 + 0.7 * chance()) * side);
  }
  const skin = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const cx = Math.floor(x / side),
        cy = Math.floor(y / side);
      let a = 1e9, // the nearest middle of a cell, and the next
        b = 1e9;
      for (let j = -1; j < 2; j++)
        for (let i = -1; i < 2; i++) {
          const k = ((cy + j + cells) % cells) * cells + ((cx + i + cells) % cells);
          let dx = Math.abs(px[k] - x),
            dy = Math.abs(py[k] - y);
          if (dx > n / 2) dx = n - dx;
          if (dy > n / 2) dy = n - dy;
          const d = Math.hypot(dx, dy);
          if (d < a) [a, b] = [d, a];
          else if (d < b) b = d;
        }
      skin[y * n + x] = -0.55 * Math.exp(-(((b - a) / 2.6) ** 2)) + 0.35 * (1 - (a / side) ** 2);
    }
  for (let i = 0; i < 420; i++) {
    const x0 = chance() * n,
      y0 = chance() * n,
      r = 3.2 + 3.4 * chance(),
      deep = 0.7 + 0.9 * chance(),
      long = 1 + 0.5 * chance(),
      turned = chance() * Math.PI;
    for (let y = -16; y <= 16; y++)
      for (let x = -16; x <= 16; x++) {
        const u = (x * Math.cos(turned) + y * Math.sin(turned)) / long,
          v = -x * Math.sin(turned) + y * Math.cos(turned);
        skin[wrap(Math.round(y0) + y) * n + wrap(Math.round(x0) + x)] -= deep * Math.exp(-(u * u + v * v) / (r * r));
      }
  }
  const blotch = new Float32Array(n * n),
    ease = (t) => t * t * (3 - 2 * t);
  for (let grid = 4, part = 1; grid <= 64; grid *= 2, part *= 0.62) {
    const g = Float32Array.from({ length: grid * grid }, () => chance() * 2 - 1);
    const at = (i, j) => g[(j % grid) * grid + (i % grid)];
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const u = (x / n) * grid,
          v = (y / n) * grid,
          i = Math.floor(u),
          j = Math.floor(v),
          a = ease(u - i),
          b = ease(v - j);
        blotch[y * n + x] += part * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
      }
  }
  const dot = 0.016 / n, // metres
    deep = 0.00005,
    within = (v) => Math.max(-1, Math.min(1, v));
  let now = new Float32Array(4 * n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const o = 4 * (y * n + x);
      now[o] = within((deep * (skin[y * n + wrap(x + 1)] - skin[y * n + wrap(x - 1)])) / 2 / dot);
      now[o + 1] = within((deep * (skin[wrap(y + 1) * n + x] - skin[wrap(y - 1) * n + x])) / 2 / dot);
      now[o + 2] = Math.min(1, now[o] ** 2 + now[o + 1] ** 2);
      now[o + 3] = within(blotch[y * n + x] * 0.8);
    }
  const levels = [];
  for (let size = n; ; size /= 2) {
    const bytes = new Uint8Array(4 * size * size);
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round(255 * (i % 4 === 2 ? now[i] : now[i] * 0.5 + 0.5));
    levels.push(bytes);
    if (size === 1) return levels;
    const h = size / 2,
      next = new Float32Array(4 * h * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < h; x++)
        for (let c = 0; c < 4; c++) {
          const o = 4 * (2 * y * size + 2 * x) + c;
          next[4 * (y * h + x) + c] = (now[o] + now[o + 4] + now[o + 4 * size] + now[o + 4 * size + 4]) / 4;
        }
    now = next;
  }
}

// The tile as a texture with all its levels.
export function skinTileTexture(device) {
  const levels = skinTile();
  const texture = device.createTexture({
    size: [TILE, TILE],
    mipLevelCount: levels.length,
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  levels.forEach((bytes, mipLevel) => {
    const w = TILE >> mipLevel;
    device.queue.writeTexture({ texture, mipLevel }, bytes, { bytesPerRow: 4 * w }, [w, w]);
  });
  return texture;
}
