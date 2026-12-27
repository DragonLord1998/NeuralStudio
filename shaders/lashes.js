// Lashes, and other fine hairs that are part of a mesh: each is a thin piece of its own, a tube or a sliver. Drawn as they are they look like fabric from
// nearby and flicker from afar. Here each piece becomes a line with a thickness, which the shader draws as a ribbon that is never thinner than a pixel.
import { piecesOf } from './mesh.js';

const PLACES = 7; // along each lash

// Which points form each piece, ring by ring from the root to the tip; null if the pieces are not thin, as with lashes painted on a card.
function ringsOf({ points: x, faces }, from, to) {
  const pieces = piecesOf({ points: x, faces }, from, to),
    near = new Map();
  if (!pieces.length || pieces.some((p) => p.length > 80)) return null;
  // Points in the same place hang together even if the file lists them twice.
  const same = new Map(),
    place = (i) => {
      const key = `${Math.round(x[3 * i] * 1e6)},${Math.round(x[3 * i + 1] * 1e6)},${Math.round(x[3 * i + 2] * 1e6)}`;
      if (!same.has(key)) same.set(key, i);
      return same.get(key);
    };
  for (let f = 3 * from; f < 3 * to; f += 3)
    for (let k = 0; k < 3; k++) {
      const a = place(faces[f + k]),
        b = place(faces[f + ((k + 1) % 3)]);
      near.has(a) ? near.get(a).add(b) : near.set(a, new Set([b]));
      near.has(b) ? near.get(b).add(a) : near.set(b, new Set([a]));
    }
  const far = (a, b) => Math.hypot(x[3 * a] - x[3 * b], x[3 * a + 1] - x[3 * b + 1], x[3 * a + 2] - x[3 * b + 2]);
  const furthest = (list, a) => list.reduce((best, b) => (far(a, b) > far(a, best) ? b : best), a);
  // Ring after ring, from one end: the points one edge further each time.
  const walk = (start) => {
    const seen = new Set([start]),
      rings = [[start]];
    for (;;) {
      const next = new Set();
      for (const a of rings.at(-1)) for (const b of near.get(a)) if (!seen.has(b)) next.add(b);
      if (!next.size) return rings;
      for (const b of next) seen.add(b);
      rings.push([...next]);
    }
  };
  const wide = (ring) => ring.reduce((most, a) => Math.max(most, far(a, furthest(ring, a))), 0);
  let thin = 0;
  const out = pieces.map((piece) => {
    const list = [...new Set(piece.map(place))],
      one = furthest(list, list[0]),
      other = furthest(list, one);
    // the tip is where it is finer
    const a = walk(one),
      b = walk(other),
      fine = (rings) => wide(rings[Math.min(1, rings.length - 1)]);
    const rings = (fine(a) <= fine(b) ? a : b).reverse(),
      most = Math.max(...rings.map(wide));
    if (far(one, other) > 5 * most) thin++;
    return rings;
  });
  return thin > 0.8 * pieces.length ? out : null;
}

/* What the pipeline of the lashes needs, or null: two corners at each place along each lash.
   at(x): the lines for the points x (n x 3) of the whole mesh, as (place, direction) for every corner
   like: for every corner, the point of the mesh whose bones it follows
   more: for every corner side (-1 or 1), thickness in metres, how far along (0 root, 1 tip), a number of its own */
export function lashesOf(mesh, from, to) {
  const lashes = ringsOf(mesh, from, to);
  if (!lashes) return null;
  const count = 2 * PLACES * lashes.length,
    like = new Uint32Array(count),
    more = new Float32Array(4 * count),
    faces = new Uint32Array(6 * (PLACES - 1) * lashes.length);
  const middles = (x, rings) =>
    rings.map((ring) => {
      const c = [0, 0, 0];
      for (const i of ring) for (let a = 0; a < 3; a++) c[a] += x[3 * i + a] / ring.length;
      return c;
    });
  // How far along the middle of each ring lies: 0 .. 1.
  const along = lashes.map((rings) => {
    const c = middles(mesh.points, rings),
      gone = [0];
    for (let r = 1; r < c.length; r++) gone.push(gone[r - 1] + Math.hypot(...c[r].map((v, a) => v - c[r - 1][a])));
    return gone.map((g) => g / (gone.at(-1) || 1));
  });
  const between = (list, u) => {
    let k = 0;
    while (k < list.length - 2 && list[k + 1] < u) k++;
    return [k, Math.min(1, Math.max(0, (u - list[k]) / (list[k + 1] - list[k] || 1)))];
  };
  lashes.forEach((rings, l) => {
    const c = middles(mesh.points, rings),
      thick = rings.map(
        (ring, r) => (1.65 * ring.reduce((s, i) => s + Math.hypot(...[0, 1, 2].map((a) => mesh.points[3 * i + a] - c[r][a])), 0)) / ring.length,
      ),
      own = ((l * 0.61803399) % 1) + 0;
    for (let p = 0; p < PLACES; p++) {
      const u = p / (PLACES - 1),
        [k, f] = between(along[l], u);
      for (let s = 0; s < 2; s++) {
        const v = 2 * (l * PLACES + p) + s;
        like[v] = rings[Math.min(rings.length - 1, Math.round(k + f))][0];
        more.set([2 * s - 1, thick[k] + ((thick[k + 1] ?? thick[k]) - thick[k]) * f, u, own], 4 * v);
      }
      if (p < PLACES - 1) {
        const v = 2 * (l * PLACES + p);
        faces.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], 6 * (l * (PLACES - 1) + p));
      }
    }
  });
  const at = (x, out = new Float32Array(6 * count)) => {
    lashes.forEach((rings, l) => {
      const c = middles(x, rings),
        last = c.length - 1;
      for (let p = 0; p < PLACES; p++) {
        const [k, f] = between(along[l], p / (PLACES - 1)),
          g = f * f;
        const line = [0, 1, 2].map((a) => {
          // a smooth curve through the middles
          const b = c[k][a],
            d = c[Math.min(k + 1, last)][a],
            m = (d - c[Math.max(k - 1, 0)][a]) / 2,
            n = (c[Math.min(k + 2, last)][a] - b) / 2;
          return [
            (2 * g * f - 3 * g + 1) * b + (g * f - 2 * g + f) * m + (3 * g - 2 * g * f) * d + (g * f - g) * n,
            (6 * g - 6 * f) * (b - d) + (3 * g - 4 * f + 1) * m + (3 * g - 2 * f) * n,
          ];
        });
        const v = [...line.map((c) => c[0]), ...line.map((c) => c[1])],
          o = 12 * (l * PLACES + p);
        out.set(v, o);
        out.set(v, o + 6);
      }
    });
    return out;
  };
  return { count, lashes: lashes.length, like, more, faces, at };
}
