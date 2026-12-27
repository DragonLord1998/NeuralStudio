// The graphics side of a home: its pictures, its points and its light on the card, and the order they are drawn in.
import { BALLS, DROPS, LAMPS, PANES, SMALLER, TAPS, homeShader } from './shaders.js';

const SHADOW = 1024; // width of the shadow picture
const BIG = 1024,
  SMALL = 512; // width of the surfaces

export async function createDrawing(device, { format, depth, samples }, { head, data, pictures }) {
  const queue = device.queue,
    B = GPUBufferUsage,
    X = GPUTextureUsage,
    V = GPUShaderStage.VERTEX,
    F = GPUShaderStage.FRAGMENT,
    made = []; // everything that has to be given back

  const compile = async (code, name) => {
    const m = device.createShaderModule({ code, label: name });
    for (const e of (await m.getCompilationInfo()).messages) {
      if (e.type === 'error') throw Error(`${name} shader, line ${e.lineNum}:${e.linePos} ${e.message}`);
    }
    return m;
  };
  const texture = (o) => {
    const t = device.createTexture(o);
    made.push(t);
    return t;
  };
  const buffer = (size, usage) => {
    const b = device.createBuffer({ size, usage: usage | B.COPY_DST });
    made.push(b);
    return b;
  };
  const filled = (a, usage) => {
    const b = buffer(Math.max(4, Math.ceil(a.byteLength / 4) * 4), usage),
      odd = a.byteLength % 4;
    if (!odd) queue.writeBuffer(b, 0, a);
    else {
      const c = new Uint8Array(a.byteLength + 4 - odd);
      c.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
      queue.writeBuffer(b, 0, c);
    }
    return b;
  };

  const code = homeShader({
    spread: head.spread,
    wide: head.wide,
    day: head.day,
    lamp: head.lamp,
    gamma: !format.endsWith('-srgb'),
    quilt: Math.max(
      0,
      head.materials.findIndex((m) => m.name === 'linen'),
    ),
  });
  const [module, smaller] = await Promise.all([compile(code, 'home'), compile(SMALLER, 'smaller pictures')]);

  // ---- pipelines ----
  const array = { viewDimension: '2d-array' };
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: V | F, buffer: {} },
      { binding: 1, visibility: V | F, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: V | F, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: F, sampler: {} },
      { binding: 4, visibility: F, sampler: {} },
      ...[5, 6, 7, 8, 13, 14].map((binding) => ({ binding, visibility: F, texture: array })),
      ...[9, 10].map((binding) => ({ binding, visibility: F, texture: {} })),
      { binding: 11, visibility: F, texture: { sampleType: 'depth' } },
      { binding: 12, visibility: F, sampler: { type: 'comparison' } },
    ],
  });
  const dye = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: F, buffer: {} }] });
  const plain = device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    dyed = device.createPipelineLayout({ bindGroupLayouts: [layout, dye] });
  const one = (shaderLocation, form, arrayStride) => ({ arrayStride, attributes: [{ shaderLocation, format: form, offset: 0 }] });
  const points = [
    one(0, 'uint16x4', 8),
    one(1, 'snorm8x4', 4),
    one(2, 'snorm16x2', 4),
    one(3, 'unorm8x4', 4),
    one(4, 'uint32', 4),
    one(5, 'unorm8x4', 4),
  ];
  const cloth = [
    {
      arrayStride: 32,
      attributes: [
        { shaderLocation: 0, format: 'float32x3', offset: 0 },
        { shaderLocation: 1, format: 'float32x3', offset: 12 },
        { shaderLocation: 2, format: 'float32x2', offset: 24 },
      ],
    },
  ];
  const over = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
  const pipe = (vs, fs, buffers, write, clear, lay = plain) =>
    device.createRenderPipelineAsync({
      layout: lay,
      vertex: { module, entryPoint: vs, buffers },
      fragment: { module, entryPoint: fs, targets: [{ format, ...(clear ? { blend: { color: over, alpha: over } } : {}) }] },
      primitive: { topology: 'triangle-list' },
      multisample: { count: samples },
      depthStencil: { format: depth, depthWriteEnabled: write, depthCompare: 'less-equal' },
    });
  const [solid, clear, sky, stream, drop, pool, quilt] = await Promise.all([
    pipe('thing', 'solid', points, true),
    pipe('thing', 'clearly', points, false, true),
    pipe('wide', 'outside', [], false),
    pipe('stream', 'water', [], false, true),
    pipe('drop', 'bead', [], false, true),
    pipe('pool', 'still', [], false, true),
    pipe('cover', 'quilt', cloth, true, false, dyed),
  ]);

  // ---- pictures ----
  const smooth = { magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' };
  const again = device.createSampler({ ...smooth, addressModeU: 'repeat', addressModeV: 'repeat', maxAnisotropy: 8 }),
    once = device.createSampler(smooth),
    nearer = device.createSampler({ compare: 'less-equal', magFilter: 'linear', minFilter: 'linear' });
  const halves = {};
  // pictures of one size on top of each other, each with its smaller copies
  const stack = async (list, size, form) => {
    const levels = 1 + Math.floor(Math.log2(Math.max(...size)));
    const t = texture({
      size: [...size, Math.max(1, list.length)],
      format: form,
      mipLevelCount: levels,
      usage: X.TEXTURE_BINDING | X.COPY_DST | X.RENDER_ATTACHMENT,
    });
    list.forEach((im, k) => {
      if (im) queue.copyExternalImageToTexture({ source: im }, { texture: t, origin: [0, 0, k] }, size);
    });
    const p = (halves[form] ||= await device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module: smaller, entryPoint: 'whole' },
      fragment: { module: smaller, entryPoint: 'half', targets: [{ format: form }] },
    }));
    const e = device.createCommandEncoder(),
      flat = (l, k) => t.createView({ dimension: '2d', baseMipLevel: l, mipLevelCount: 1, baseArrayLayer: k, arrayLayerCount: 1 });
    list.forEach((im, k) => {
      for (let l = 1; im && l < levels; l++) {
        const r = e.beginRenderPass({ colorAttachments: [{ view: flat(l, k), loadOp: 'clear', storeOp: 'store' }] });
        const entries = [
          { binding: 0, resource: flat(l - 1, k) },
          { binding: 1, resource: once },
        ];
        r.setPipeline(p);
        r.setBindGroup(0, device.createBindGroup({ layout: p.getBindGroupLayout(0), entries }));
        r.draw(3);
        r.end();
      }
    });
    queue.submit([e.finish()]);
    return t.createView({ dimension: '2d-array' });
  };
  const [w, h] = head.sheet;
  const sheet = (form, bytes) => {
    const t = texture({ size: [w, h], format: form, usage: X.TEXTURE_BINDING | X.COPY_DST });
    queue.writeTexture({ texture: t }, bytes, { bytesPerRow: w * 4 }, [w, h]);
    return t.createView();
  };
  const colour = 'rgba8unorm-srgb',
    first = (list, size) => (list[0] ? [list[0].width, list[0].height] : size);
  const table = new Float32Array(head.materials.length * 12);
  head.materials.forEach((m, k) => {
    const layer = m.layer < 0 ? null : head.layers[m.big ? 'big' : 'small'][m.layer];
    table.set([...m.tint, m.rough, m.size, m.metal, m.bump, m.sheen, m.layer, m.big, m.kind, layer && layer.rise ? 1 : 0], k * 12);
  });
  const map = texture({ size: [SHADOW, SHADOW], format: 'depth32float', usage: X.TEXTURE_BINDING | X.RENDER_ATTACHMENT }),
    mapView = map.createView();
  const U = new Float32Array(16 * 2 + 4 * (4 + 10 + TAPS * 2 + LAMPS * 2 + BALLS + PANES * 2)),
    uniform = buffer(U.byteLength, B.UNIFORM),
    places = buffer(Math.max(1, head.groups.length) * 80, B.STORAGE);
  const resources = [
    { buffer: uniform },
    { buffer: places },
    { buffer: filled(table, B.STORAGE) },
    again,
    once,
    await stack(pictures.big, [BIG, BIG], colour),
    await stack(pictures.small, [SMALL, SMALL], colour),
    await stack(pictures.bigRise, [BIG, BIG], 'r8unorm'),
    await stack(pictures.smallRise, [SMALL, SMALL], 'r8unorm'),
    sheet('rgb10a2unorm', data.sheet_day),
    sheet('rgba8unorm', data.sheet_lamp),
    mapView,
    nearer,
    await stack(pictures.views, first(pictures.views, [2, 2]), colour),
    await stack(pictures.shows, first(pictures.shows, [2, 2]), colour),
  ];
  const group = device.createBindGroup({ layout, entries: resources.map((resource, binding) => ({ binding, resource })) });
  const vertex = ['pos', 'nrm', 'uv', 'col', 'day', 'lamp'].map((k) => filled(data[k], B.VERTEX)),
    index = filled(data.tri, B.INDEX);

  // ---- blankets: their points when they have moved, and the light they lie in ----
  const covers = new Map(),
    dyeing = new Float32Array(28);
  const blanket = (c) => {
    if (!covers.has(c)) {
      const light = buffer(112, B.UNIFORM);
      covers.set(c, {
        light,
        points: buffer(c.points.byteLength, B.VERTEX),
        index: filled(c.index, B.INDEX),
        group: device.createBindGroup({ layout: dye, entries: [{ binding: 0, resource: { buffer: light } }] }),
      });
      c.dirty = true;
    }
    const o = covers.get(c);
    if (c.dirty) queue.writeBuffer(o.points, 0, c.mesh());
    dyeing.set([...c.light.flatMap((v) => [...v, 0]), ...c.tint, 0]);
    queue.writeBuffer(o.light, 0, dyeing);
  };

  let state = null;
  // the solid parts (0) or the clear ones (1) of everything that is shown
  const each = (r, tail) => {
    r.setBindGroup(0, group);
    vertex.forEach((b, i) => r.setVertexBuffer(i, b));
    r.setIndexBuffer(index, 'uint16');
    head.groups.forEach((g, k) => {
      const n = g[5 + tail];
      if (n && state.show[k]) r.drawIndexed(n, 1, g[4] + (tail ? g[5] : 0), g[3], k);
    });
  };

  return {
    shadowSize: SHADOW,

    // once a picture: what home.js has decided. c: the camera
    ready(c, s) {
      state = s;
      let at = 0;
      const put = (...v) => {
        U.set(v, at);
        at += v.length;
      };
      const all = (a, n) => {
        U.set(a, at);
        at += n;
      };
      put(...c.matrix);
      put(...s.shadow);
      put(...c.eye, s.exposure, ...c.right, s.time, ...c.up, s.day, ...c.ahead, s.model ? 1 : 0);
      put(...s.sun, s.dark, ...s.sky, 0, ...s.wall, s.open ? 1 : 0);
      put(...s.bath, ...s.half, ...s.high, ...s.shower, ...s.far, ...s.flow, ...s.owner);
      all(s.taps, TAPS * 4);
      all(s.wet, TAPS * 4);
      all(s.lamps, LAMPS * 4);
      all(s.bulbs, LAMPS * 4);
      all(s.balls, BALLS * 4);
      all(s.panes, PANES * 8);
      for (const b of s.covers) blanket(b);
      queue.writeBuffer(uniform, 0, U);
      queue.writeBuffer(places, 0, s.parts, 0, head.groups.length * 20);
    },

    // others are drawn into the shadow picture by functions of theirs
    shade(encoder, casters, matrix) {
      const r = encoder.beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: { view: mapView, depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1 },
      });
      for (const f of casters) f(r, { matrix, format: 'depth32float', size: SHADOW });
      r.end();
    },

    solid(r) {
      r.setPipeline(solid);
      each(r, 0);
      for (const c of state.covers) {
        const o = covers.get(c);
        r.setPipeline(quilt);
        r.setBindGroup(1, o.group);
        r.setVertexBuffer(0, o.points);
        r.setIndexBuffer(o.index, 'uint16');
        r.drawIndexed(c.index.length);
      }
      r.setPipeline(sky);
      r.draw(3);
    },

    clear(r) {
      r.setPipeline(clear);
      each(r, 1);
      if (state.bath[2] > state.high[0] - 0.02) {
        r.setPipeline(pool);
        r.draw(32 * 14 * 6);
      }
      if (state.bath[3] > 0.02 || state.flow.some((v) => v > 0.02)) {
        r.setPipeline(stream);
        r.draw(1200, TAPS);
        r.setPipeline(drop);
        r.draw(6, DROPS);
      }
    },

    destroy() {
      for (const m of made) m.destroy();
      made.length = 0;
    },
  };
}
