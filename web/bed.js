// How a blanket opens for somebody, and covers them. The blankets of NeuralHome fold back over the foot of the bed, just where the legs of
// whoever gets in come to lie, and lie on everybody who is above the mattress, even while they only climb in. Here a wide blanket is turned
// back to the far side, so the near half of the bed is free, and it touches somebody only while it covers them. Arms stay on top of it.
// Until NeuralHome has blankets that open to the side.
import { load } from './parts.js';

const { personOf } = await load('NeuralHome', 'person');

const WIDE = 1.3, // metres: on a narrower bed there is no room for it beside somebody, who then lies on top of it
  FREE = 0.02, // how far over the middle of the bed it is folded, away from whoever gets in
  ROUND = [0.028, 0.05], // radius of the fold when it lies, and how much more on the way
  STEEP = 1.1, // a blanket does not fall into the valley between two legs; it falls off so steeply
  CELLS = 36, // places at which its height over somebody is known, across the bed and along it
  ROOM = 0.012, // metres between somebody and the points of the blanket, more than NeuralHome leaves
  LEAST = 0.022, // metres above the mattress
  HOLD = 0.03, // so firmly it stays where it was put
  ARM = 0.09, // how thick an arm is, as a part of the way from the hips to the neck
  ARMS = ['_l', '_r'].flatMap((s) => [
    ['upper_arm' + s, 'forearm' + s],
    ['forearm' + s, 'hand' + s],
  ]);

// The way of a thread that lies on something: how far along the bed it has come after so many metres of its own length
function along(heights, size) {
  const out = new Float32Array(heights.length);
  for (let k = 1; k < heights.length; k++) out[k] = out[k - 1] + Math.hypot(size, heights[k] - heights[k - 1]);
  return out;
}
function after(way, size, length) {
  const n = way.length - 1;
  if (length >= way[n]) return n * size + length - way[n];
  let k = 0;
  while (way[k + 1] < length) k++;
  return (k + Math.max(0, length - way[k]) / (way[k + 1] - way[k])) * size;
}

export function dress(blanket) {
  const it = blanket,
    { want, step, lead, meet, touched } = it,
    nx = Math.round(it.wide / it.dx) + 1,
    nz = Math.round(it.long / it.dz) + 1,
    edge = it.wide / 2;
  let fold = null, // { side, a, b, z0, z1 }: where the fold is at the beginning and in the end, counted towards `side`, and the upper edge of the blanket
    aside = 0, // it lies folded over to the other side: 1 or -1 is where the free half is
    who = null, // { places, hips } in the coordinates of the bed
    arms = [],
    bump = null; // { rows, columns, high(x, z) }: how a blanket lies on whoever is there

  // the height of a blanket over the mattress, everywhere on the bed
  const lay = () => {
    const n = CELLS + 1,
      sx = it.w / CELLS,
      sz = it.d / CELLS,
      h = new Float32Array(n * n),
      floor = it.top + 0.025;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = i * sx - it.w / 2,
          z = j * sz - it.d / 2;
        for (let m = 0; m < it.rods.length; m += 11) {
          const [ax, ay, az, bx, by, bz, r] = it.rods.subarray(m, m + 7),
            ux = bx - ax,
            uz = bz - az,
            t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz + 1e-9))),
            flat = (x - ax - ux * t) ** 2 + (z - az - uz * t) ** 2;
          if (flat < r * r) h[j * n + i] = Math.max(h[j * n + i], ay + (by - ay) * t + Math.sqrt(r * r - flat) - floor);
        }
      }
    }
    // from the high places it goes down evenly, forwards and back through the table
    const fall = (k, from, long) => (h[k] = Math.max(h[k], h[from] - STEEP * long)),
      cross = Math.hypot(sx, sz);
    for (const way of [1, -1]) {
      for (let a = 0; a < n; a++) {
        for (let b = 0; b < n; b++) {
          const [j, i] = way > 0 ? [a, b] : [n - 1 - a, n - 1 - b],
            k = j * n + i,
            [left, up, right] = [i - way >= 0 && i - way < n, j - way >= 0 && j - way < n, i + way >= 0 && i + way < n];
          if (left) fall(k, k - way, sx);
          if (up) fall(k, k - way * n, sz);
          if (left && up) fall(k, k - way * n - way, cross);
          if (right && up) fall(k, k - way * n + way, cross);
        }
      }
    }
    const lines = (count, get) =>
        Array.from({ length: n }, (_, a) =>
          along(
            Array.from({ length: n }, (_, b) => get(a, b)),
            count,
          ),
        ),
      near = (v, size, half) => Math.max(0, Math.min(CELLS, (v + half) / size));
    return {
      sx,
      sz,
      rows: lines(sx, (j, i) => h[j * n + i]), // across the bed
      back: lines(sx, (j, i) => h[j * n + CELLS - i]), // the same from the other side
      columns: lines(sz, (i, j) => h[j * n + i]), // along it
      row: (z) => Math.round(near(z, sz, it.d / 2)),
      column: (x) => Math.round(near(x, sx, it.w / 2)),
      high(x, z) {
        const i = near(x, sx, it.w / 2),
          j = near(z, sz, it.d / 2),
          a = Math.min(CELLS - 1, Math.floor(i)),
          b = Math.min(CELLS - 1, Math.floor(j)),
          k = b * n + a,
          [u, v] = [i - a, j - b];
        return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + n] * (1 - u) + h[k + n + 1] * u) * v;
      },
    };
  };

  // Where a point of the blanket belongs: u across the bed, counted from the middle towards `side`, both in metres of the blanket's own length;
  // v along the bed, from its upper edge at z. It lies on whoever is there, so it does not reach as far as on the empty bed.
  const lies = (u, v, z, side) => {
    let x = u;
    if (bump) {
      x = after((side > 0 ? bump.rows : bump.back)[bump.row(z + v)], bump.sx, u + it.w / 2) - it.w / 2;
      const way = bump.columns[bump.column(x * side)],
        begin = way[bump.row(z)] + (z + it.d / 2 - bump.row(z) * bump.sz);
      v = after(way, bump.sz, begin + v) - it.d / 2 - z;
    }
    const over = Math.max(0, Math.abs(x) - it.w / 2 + 0.02), // hangs down beside the bed
      foot = Math.max(0, z + v - it.d / 2 + 0.02); // and at its foot
    return [
      side * (over ? Math.sign(x) * (it.w / 2 - 0.02 + over * 0.25) : x),
      it.top + 0.025 + (bump && !over ? bump.high(x * side, z + v) : 0) - Math.min(Math.max(over, foot), 0.3) * 0.9,
      foot ? it.d / 2 - 0.02 + foot * 0.25 : z + v,
    ];
  };

  // places: joints by their roles, or null
  it.look = (places) => {
    who = null;
    if (!places?.hips) return;
    const hips = it.own(places.hips);
    if (Math.abs(hips[0]) < it.w / 2 + 0.6 && Math.abs(hips[2]) < it.d / 2 + 0.4) who = { places, hips };
  };

  it.want = (mode, seconds = 1.3) => {
    if (mode === it.mode) return;
    const top = it.p[2],
      covers = mode === 'over' && who;
    if (mode === 'open' && who && !aside) {
      if (it.w < WIDE) return;
      const side = Math.sign(who.hips[0]) || 1;
      fold = { side, a: edge, b: -FREE, z0: top, z1: top };
      aside = side;
    } else if (aside && mode !== 'open') {
      const chest = who && it.own(who.places.chest || who.places.hips)[2] + 0.02;
      fold = { side: aside, a: -FREE, b: edge, z0: top, z1: covers ? Math.max(it.head - 0.1, Math.min(it.head + 0.16, chest)) : it.head };
      aside = 0;
    } else {
      if (covers && it.w < WIDE) return;
      fold = null;
    }
    want.call(it, mode, seconds);
  };

  // only somebody who lies under it is felt by it
  it.step = (dt, body) => {
    const under = who && (it.mode === 'over' || (it.go < 1 && it.mode === 'open')),
      rest = under && Object.fromEntries(Object.entries(who.places).filter(([r]) => !/^(head|upper_arm|forearm|hand)/.test(r)));
    arms = [];
    if (under) {
      const thick = ARM * Math.hypot(...who.places.hips.map((v, k) => v - (who.places.neck || who.places.head || who.places.chest)[k]));
      for (const [a, b] of ARMS) if (who.places[a] && who.places[b]) arms.push([it.own(who.places[a]), it.own(who.places[b]), thick]);
    }
    step.call(it, dt, body && under ? personOf(rest) : null);
  };

  // the cloth is drawn between its points, so toes need a little more room than the points do
  it.touched = (body) => {
    touched.call(it, body);
    for (let m = 0; m < it.rods.length; m += 11)
      for (const [k, more] of [
        [6, ROOM],
        [7, -ROOM],
        [8, ROOM],
        [9, -ROOM],
        [10, ROOM],
      ])
        it.rods[m + k] += more;
  };

  // Turned over like the page of a book: the fold goes across the bed, and what lies beyond it comes after. Later it stays as it was put.
  it.lead = () => {
    const covers = it.mode === 'over' && who && !it.held;
    if (!fold || (it.go >= 1 && !covers)) return lead.call(it);
    const { p, q, layer, go } = it,
      { side, a, b, z0, z1 } = fold,
      t = go * go * (3 - 2 * go),
      f = a + (b - a) * t,
      r = ROUND[0] + ROUND[1] * Math.sin(Math.PI * t),
      z = z0 + (z1 - z0) * t,
      firm = go < 1 ? 0.35 * Math.min(1, go * 5) : HOLD;
    if (!bump || it.awake % 8 === 0) bump = it.rods.length ? lay() : null;
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const u = (i / (nx - 1) - 0.5) * it.wide * side,
          s = go < 1 ? u - f : 0, // beyond the fold
          k = j * nx + i,
          o = 3 * k;
        let x = u,
          y = 0;
        if (s > Math.PI * r) ((x = f - s + Math.PI * r), (y = 2 * r));
        else if (s > 0) ((x = f + r * Math.sin(s / r)), (y = r * (1 - Math.cos(s / r))));
        const to = lies(x, j * it.dz, z, side);
        to[1] += y;
        layer[k] = s > (Math.PI / 2) * r ? 1 : 0;
        for (let c = 0; c < 3; c++) {
          const d = (to[c] - p[o + c]) * firm;
          p[o + c] += d;
          q[o + c] += d * 0.9;
        }
      }
    }
  };

  // arms lie on the blanket
  it.meet = () => {
    meet.call(it);
    const { p, q, top } = it;
    // thin cloth would shimmer through the sheet if it lay as low as NeuralHome lets it
    for (let o = 0; o < p.length; o += 3)
      if (Math.abs(p[o]) < it.w / 2 - 0.06 && Math.abs(p[o + 2]) < it.d / 2 - 0.08) p[o + 1] = Math.max(p[o + 1], top + LEAST);
    for (const [a, b, r] of arms) {
      const ux = b[0] - a[0],
        uy = b[1] - a[1],
        uz = b[2] - a[2],
        long = ux * ux + uz * uz + 1e-9;
      for (let o = 0; o < p.length; o += 3) {
        const t = Math.max(0, Math.min(1, ((p[o] - a[0]) * ux + (p[o + 2] - a[2]) * uz) / long)),
          dx = p[o] - a[0] - ux * t,
          dz = p[o + 2] - a[2] - uz * t,
          flat = dx * dx + dz * dz;
        if (flat > r * r) continue;
        const low = Math.max(top + LEAST, a[1] + uy * t - Math.sqrt(r * r - flat));
        if (p[o + 1] > low) ((q[o + 1] += (low - p[o + 1]) * 0.9), (p[o + 1] = low));
      }
    }
  };
  return it;
}
