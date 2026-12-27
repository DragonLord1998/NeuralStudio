// Clothes whose points arrive anew in every picture, in the room.
//
//   const fabric = await createFabric(device, { format, depth, samples }, { points, faces, parts: [['cotton', '#335577', 0, 900]] });
//   fabric.points(positions); fabric.prepare(encoder, frame); fabric.draw(pass, frame);
import { DEPTH, Stage, colourOf, filled, sceneCode, shader } from './stage.js';
import { fabric } from './fabric.wgsl.js';
import { normalMaker } from './mesh.js';

// roughness, fuzz, metres between threads
const FABRICS = {
  cotton: [0.72, 0.4, 0.0007],
  linen: [0.7, 0.25, 0.0012],
  denim: [0.75, 0.3, 0.001],
  wool: [0.85, 1.0, 0.002],
  knit: [0.85, 0.9, 0.003],
  jersey: [0.75, 0.6, 0.0006],
  silk: [0.36, 0.05, 0.0003],
  satin: [0.32, 0.05, 0.0003],
  leather: [0.42, 0.0, 0.004],
};

export const fabricCode =
  sceneCode +
  fabric +
  /* wgsl */ `
struct Cloth { colour: vec4f, more: vec4f }
@group(1) @binding(0) var<uniform> cloth: Cloth;
struct Out { @builtin(position) clip: vec4f, @location(0) at: vec3f, @location(1) normal: vec3f, @location(2) home: vec3f, @location(3) homeNormal: vec3f, @location(4) wet: f32 }
@vertex fn body(@location(0) at: vec3f, @location(1) normal: vec3f, @location(2) home: vec3f, @location(3) homeNormal: vec3f, @location(4) wet: f32) -> Out {
  return Out(scene.view * vec4f(at, 1), at, normal, home, homeNormal, wet);
}
fn lamp(l: vec4f, colour: vec4f, shown: f32) -> Light { return Light(l.xyz, colour.rgb, shown); }
@fragment fn clothShown(i: Out) -> @location(0) vec4f {
  let r = fabricReady(FabricSurface(normalize(i.normal), normalize(scene.eye.xyz - i.at), i.home, normalize(i.homeNormal), dpdx(i.at), dpdy(i.at), dpdx(i.home), dpdy(i.home),
    cloth.colour.rgb, cloth.colour.w, cloth.more.x, cloth.more.y, clamp(i.wet, 0, 1), 1));
  let shown = shadowAt(i.at + r.s.normal * 0.004, i.clip.xy, 0.0024);
  return vec4f(finish(fabricAround(r) + fabricLit(r, lamp(scene.sun, scene.sunColour, shown)) + fabricLit(r, lamp(scene.fill, scene.fillColour, 1)) + fabricLit(r, lamp(scene.back, scene.backColour, 1))), 1);
}
`;
const castCode = /* wgsl */ `
@group(0) @binding(0) var<uniform> light: mat4x4f;
@vertex fn shadowed(@location(0) at: vec3f) -> @builtin(position) vec4f { return light * vec4f(at, 1); }`;

const pair = (a, b) => ({
  arrayStride: 24,
  attributes: [
    { shaderLocation: a, format: 'float32x3', offset: 0 },
    { shaderLocation: b, format: 'float32x3', offset: 12 },
  ],
});

// mesh: { points (n x 3) as cut and sewn, faces (m x 3), parts: [[fabric, colour, from, to]] }; colours are '#rrggbb' or linear [r, g, b]
export async function createFabric(device, options, mesh) {
  const { format, depth = 'depth24plus', samples = 4 } = options,
    n = mesh.points.length / 3,
    U = GPUBufferUsage;
  const stage = new Stage(device, options),
    faces = Uint32Array.from(mesh.faces),
    home = Float32Array.from(mesh.points),
    normals = normalMaker({ points: home, faces });
  const both = new Float32Array(6 * n),
    turned = new Float32Array(3 * n);
  const join = (x) => {
    normals(x, turned);
    for (let i = 0; i < n; i++)
      for (let a = 0; a < 3; a++) {
        both[6 * i + a] = x[3 * i + a];
        both[6 * i + 3 + a] = turned[3 * i + a];
      }
    return both;
  };
  const buffers = {
    at: filled(device, join(home), U.VERTEX),
    home: filled(device, both, U.VERTEX),
    wet: filled(device, new Float32Array(n), U.VERTEX),
    faces: filled(device, faces, U.INDEX),
  };
  const layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: {} }] });
  const parts = (mesh.parts?.length ? mesh.parts : [['cotton', [0.3, 0.32, 0.35], 0, faces.length / 3]]).map(([kind, colour, from, to]) => {
    const uniform = device.createBuffer({ size: 32, usage: U.UNIFORM | U.COPY_DST }),
      [rough, fuzz, thread] = FABRICS[String(kind).toLowerCase()] || FABRICS.cotton;
    return {
      uniform,
      from: 3 * from,
      count: 3 * (to - from),
      cloth: { colour: colour || [0.3, 0.32, 0.35], rough, fuzz, thread },
      group: device.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: uniform } }] }),
    };
  });
  const [code, castModule] = await Promise.all([shader(device, fabricCode, 'fabric'), shader(device, castCode, 'shadow of the fabric')]);
  const [pipe, castPipe] = await Promise.all([
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [stage.layout, layout] }),
      vertex: {
        module: code,
        entryPoint: 'body',
        buffers: [pair(0, 1), pair(2, 3), { arrayStride: 4, attributes: [{ shaderLocation: 4, format: 'float32', offset: 0 }] }],
      },
      fragment: { module: code, entryPoint: 'clothShown', targets: [{ format }] },
      multisample: { count: samples },
      depthStencil: { format: depth, depthWriteEnabled: true, depthCompare: 'less' },
    }),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [stage.castLayout] }),
      vertex: { module: castModule, entryPoint: 'shadowed', buffers: [{ ...pair(0, 1), attributes: pair(0, 1).attributes.slice(0, 1) }] },
      depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2 },
    }),
  ]);
  let middle, size;
  const measure = (x) => {
    const lo = [9e9, 9e9, 9e9],
      hi = [-9e9, -9e9, -9e9];
    for (let i = 0; i < x.length; i++) {
      lo[i % 3] = Math.min(lo[i % 3], x[i]);
      hi[i % 3] = Math.max(hi[i % 3], x[i]);
    }
    middle = lo.map((l, a) => (l + hi[a]) / 2);
    size = Math.hypot(...lo.map((l, a) => (hi[a] - l) / 2)) * 1.02 + 0.005;
  };
  const cloth = {
    points(x) {
      device.queue.writeBuffer(buffers.at, 0, join(x));
      measure(x);
    },
    // how wet, 0 to 1: a number, or one for every point
    values({ wet = 0 }) {
      device.queue.writeBuffer(buffers.wet, 0, typeof wet === 'number' ? new Float32Array(n).fill(wet) : Float32Array.from(wet));
    },
    // part: its number; given: { colour, rough, fuzz, thread }
    look(part, given = {}) {
      const p = parts[part],
        c = Object.assign(p.cloth, given);
      device.queue.writeBuffer(p.uniform, 0, new Float32Array([...colourOf(c.colour), c.rough, c.fuzz, c.thread, 0, 0]));
    },
    prepare(encoder, frame) {
      stage.prepare(encoder, frame, middle, size, cloth.cast);
    },
    cast(pass, matrix) {
      pass.setPipeline(castPipe);
      stage.castFrom(pass, matrix);
      pass.setVertexBuffer(0, buffers.at);
      pass.setIndexBuffer(buffers.faces, 'uint32');
      pass.drawIndexed(faces.length);
    },
    draw(pass) {
      pass.setPipeline(pipe);
      pass.setBindGroup(0, stage.group);
      [buffers.at, buffers.home, buffers.wet].forEach((b, i) => pass.setVertexBuffer(i, b));
      pass.setIndexBuffer(buffers.faces, 'uint32');
      for (const p of parts) {
        pass.setBindGroup(1, p.group);
        pass.drawIndexed(p.count, 1, p.from);
      }
    },
    destroy() {
      stage.destroy();
      for (const b of Object.values(buffers)) b.destroy();
      for (const p of parts) p.uniform.destroy();
    },
  };
  measure(home);
  parts.forEach((_, i) => cloth.look(i));
  return cloth;
}
