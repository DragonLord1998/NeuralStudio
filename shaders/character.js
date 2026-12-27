// A character on the graphics card: skin, eyes and what it wears, moved by its bones, with sweat, blood, water and cold for every point.
//
//   const character = await createCharacter(device, { format, depth, samples }, await loadCharacter('alex.glb'));
//   character.pose(matrices); character.values({ blood: 0.3, sweat }); character.look({ tone: 0.4 });
//   character.prepare(encoder, frame);  // before the picture: its shadow map
//   character.draw(pass, frame);        // into a pass that is open already
import { DEPTH, Stage, colourOf, filled, linear, sceneCode, shader } from './stage.js';
import { skinColour, skinColourOf } from './skin_colour.wgsl.js';
import { lightSpread } from './light_spread.wgsl.js';
import { moisture } from './moisture.wgsl.js';
import { skin } from './skin.wgsl.js';
import { eye } from './eye.wgsl.js';
import { hair as hairShades } from './hair.wgsl.js';
import { fabric } from './fabric.wgsl.js';
import { skinTileTexture } from './tile.js';
import { normalMaker, piecesOf, shapeOf } from './mesh.js';
import { lashesOf } from './lashes.js';
import { createHair } from './hair.js';
import { stopsOf } from './hair_moves.js';
import { thicknessOf } from './hair_shape.js';

export const characterCode =
  sceneCode +
  skinColour +
  lightSpread +
  moisture +
  /* wgsl */ `
struct Look { skin: vec4f, iris: vec4f, eyes: vec4f, scalp: vec4f }   // tone, oil, pores, learned; colour, pupil; veins, tears; what hair leaves of the colour of the skin it grows from
struct Part { colour: vec4f, more: vec4f, paint: vec4f }   // of fabric: colour, roughness; fuzz, metres between threads. paint: what the picture is multiplied with; 1 if there is one
@group(1) @binding(0) var<uniform> look: Look;
@group(1) @binding(1) var<storage, read> bones: array<vec4f>;   // three rows for each
@group(1) @binding(2) var grain: texture_2d<f32>;
@group(1) @binding(3) var grainSampler: sampler;
@group(1) @binding(4) var tintMap: texture_2d<f32>;             // of the skin, if there is one
@group(2) @binding(0) var<uniform> part: Part;
@group(2) @binding(1) var picture: texture_2d<f32>;             // of the colour of this part, or plain white
` +
  skin +
  eye +
  fabric +
  hairShades +
  /* wgsl */ `
struct In {
  @location(0) at: vec3f, @location(1) normal: vec3f, @location(2) home: vec3f, @location(3) homeNormal: vec3f, @location(4) k: vec4u, @location(5) w: vec4f,
  @location(6) shape: vec4f, @location(7) marks: vec4f, @location(8) values: vec4f, @location(9) uv: vec2f,
}
struct Out {
  @builtin(position) clip: vec4f, @location(0) at: vec3f, @location(1) normal: vec3f, @location(2) home: vec3f, @location(3) homeNormal: vec3f,
  @location(4) shape: vec4f, @location(5) marks: vec4f, @location(6) values: vec4f, @location(7) down: vec3f,
  @location(8) x: vec3f, @location(9) y: vec3f, @location(10) z: vec3f,   // the turn of an eye, by columns
  @location(11) uv: vec2f,
}
struct Rows { a: vec4f, b: vec4f, c: vec4f }
fn follow(k: vec4u, w: vec4f) -> Rows {
  var m = Rows(vec4f(0), vec4f(0), vec4f(0));
  for (var i = 0u; i < 4u; i++) { let j = 3u * k[i]; m.a += w[i] * bones[j]; m.b += w[i] * bones[j + 1u]; m.c += w[i] * bones[j + 2u]; }
  return m;
}
fn carried(m: Rows, p: vec4f) -> vec3f { return vec3f(dot(m.a, p), dot(m.b, p), dot(m.c, p)); }
@vertex fn body(i: In) -> Out {
  let m = follow(i.k, i.w); let p = carried(m, vec4f(i.at, 1));
  return Out(scene.view * vec4f(p, 1), p, carried(m, vec4f(i.normal, 0)), i.home, i.homeNormal, i.shape, i.marks, i.values, -m.b.xyz,
    vec3f(m.a.x, m.b.x, m.c.x), vec3f(m.a.y, m.b.y, m.c.y), vec3f(m.a.z, m.b.z, m.c.z), i.uv);
}

fn sunLight(shown: f32) -> Light { return Light(scene.sun.xyz, scene.sunColour.rgb, shown); }
fn fillLight(open: f32) -> Light { return Light(scene.fill.xyz, scene.fillColour.rgb, open); }
fn backLight(open: f32) -> Light { return Light(scene.back.xyz, scene.backColour.rgb, open); }

@fragment fn skinShown(i: Out) -> @location(0) vec4f {
  let n = normalize(i.normal);
  var s = skinAt(i.at, n, normalize(scene.eye.xyz - i.at), i.home, normalize(i.homeNormal));
  s.down = normalize(i.down); s.atX = dpdx(i.at); s.atY = dpdy(i.at); s.restX = dpdx(i.home); s.restY = dpdy(i.home);
  s.curve = i.shape.x; s.thick = i.shape.y; s.open = i.shape.z; s.lip = i.marks.x; s.nail = i.marks.y; s.moist = i.marks.z; s.nailUp = i.marks.w;
  s.melanin = look.skin.x; s.oil = look.skin.y; s.pores = look.skin.z; s.learned = look.skin.w; s.time = scene.eye.w;
  s.tint = 2 * textureSample(tintMap, grainSampler, i.uv).rgb * textureSample(picture, grainSampler, i.uv).rgb * part.paint.rgb; s.painted = part.paint.w;
  s.tint *= mix(vec3f(1), look.scalp.rgb, i.shape.w); s.oil *= 1 - i.shape.w;   // i.shape.w: how densely hair grows here
  s.blood = i.values.x; s.sweat = clamp(i.values.y, 0, 1); s.wet = clamp(i.values.z, 0, 1); s.cold = clamp(i.values.w, 0, 1);
  let r = skinReady(s);
  let c = skinAround(r) + skinLit(r, sunLight(shadowThrough(i.at, n, s.thick, i.clip.xy))) + skinLit(r, fillLight(s.open)) + skinLit(r, backLight(s.open));
  return vec4f(finish(c), 1);
}

@fragment fn eyeShown(i: Out) -> @location(0) vec4f {
  // The clear front does not sit where the eye looks, but a little further out: i.shape.w, an angle.
  let c = cos(i.shape.w); let d = sin(i.shape.w); let aside = mat3x3f(c, 0, -d, 0, 1, 0, d, 0, c);
  let turn = mat3x3f(normalize(i.x), normalize(i.y), normalize(i.z)) * aside; let place = normalize(i.home) * aside; let n = turn * place;
  let s = EyeSurface(normalize(scene.eye.xyz - i.at), n, place, turn, look.iris.rgb, look.iris.w, clamp(look.eyes.x + 0.3 * max(i.values.x, 0), 0, 1), max(look.eyes.y, i.values.z), i.shape.z, i.shape.x);
  let r = eyeReady(s); let shown = shadowAt(i.at + n * 0.002, i.clip.xy, 0.0024);
  return vec4f(finish(eyeAround(r) + eyeLit(r, sunLight(shown)) + eyeLit(r, fillLight(s.open))), 1);
}

@fragment fn clothShown(i: Out) -> @location(0) vec4f {
  let n = normalize(i.normal);
  let r = fabricReady(FabricSurface(n, normalize(scene.eye.xyz - i.at), i.home, normalize(i.homeNormal), dpdx(i.at), dpdy(i.at), dpdx(i.home), dpdy(i.home),
    part.colour.rgb * textureSample(picture, grainSampler, i.uv).rgb, part.colour.w, part.more.x, part.more.y, clamp(max(i.values.z, 0.8 * (i.values.y - 0.3)), 0, 1), i.shape.z));
  let shown = shadowAt(i.at + r.s.normal * 0.003, i.clip.xy, 0.0024);
  return vec4f(finish(fabricAround(r) + fabricLit(r, sunLight(shown)) + fabricLit(r, fillLight(i.shape.z)) + fabricLit(r, backLight(i.shape.z))), 1);
}

// Lashes: lines with a thickness, see lashes.js. Finer than a pixel they are drawn a pixel wide and let through what is behind them.
struct Lash { @builtin(position) clip: vec4f, @location(0) at: vec3f, @location(1) along: vec3f, @location(2) side: f32, @location(3) @interpolate(flat) chance: f32, @location(4) share: f32 }
@vertex fn lash(@location(0) at: vec3f, @location(1) along: vec3f, @location(4) k: vec4u, @location(5) w: vec4f, @location(6) more: vec4f) -> Lash {
  let m = follow(k, w); var p = carried(m, vec4f(at, 1)); let t = normalize(carried(m, vec4f(along, 0)) + vec3f(0, 1e-9, 0));
  let to = scene.eye.xyz - p; let pixel = length(to) * scene.fill.w; let wide = max(more.y, pixel);
  p += normalize(cross(t, to) + vec3f(1e-9)) * more.x * wide / 2;
  return Lash(scene.view * vec4f(p, 1), p, t, more.x, more.w, min(1, more.y / wide));
}
@fragment fn lashShown(i: Lash) -> @location(0) vec4f {
  let v = normalize(scene.eye.xyz - i.at); let t = normalize(i.along); let across = normalize(cross(t, v)); let front = cross(across, t);
  let s = HairSurface(v, t, normalize(front + 0.6 * across * i.side), hairDyed(part.colour.rgb), 0.5, 0, 1, i.chance);   // hardly any shine
  let c = hairAround(s) + hairLit(s, sunLight(shadowAt(i.at + scene.sun.xyz * 0.004, i.clip.xy, 0.0024))) + hairLit(s, fillLight(1));
  return vec4f(finish(c), i.share);
}
`;
const castCode = /* wgsl */ `
@group(0) @binding(0) var<uniform> light: mat4x4f;
@group(1) @binding(1) var<storage, read> bones: array<vec4f>;
@vertex fn shadowed(@location(0) at: vec3f, @location(4) k: vec4u, @location(5) w: vec4f) -> @builtin(position) vec4f {
  let p = vec4f(at, 1); var o = vec3f(0);
  for (var i = 0u; i < 4u; i++) { let j = 3u * k[i]; o += w[i] * vec3f(dot(bones[j], p), dot(bones[j + 1u], p), dot(bones[j + 2u], p)); }
  return light * vec4f(o, 1);
}`;

const attribute = (shaderLocation, format, offset = 0) => ({ shaderLocation, format, offset });
const AT = { arrayStride: 24, attributes: [attribute(0, 'float32x3'), attribute(1, 'float32x3', 12)] },
  HOME = { arrayStride: 24, attributes: [attribute(2, 'float32x3'), attribute(3, 'float32x3', 12)] },
  HANG = { arrayStride: 16, attributes: [attribute(4, 'uint16x4'), attribute(5, 'unorm16x4', 8)] },
  MORE = [6, 7, 8].map((l) => ({ arrayStride: 16, attributes: [attribute(l, 'float32x4')] })),
  UV = { arrayStride: 8, attributes: [attribute(9, 'float32x2')] };

// The middle between the eyes, and how far they are apart; undefined without two eyes.
function faceOf(eyeballs) {
  const [left, right] = [1, -1].map((side) => eyeballs.filter((b) => b[0] * side > 0));
  if (!left.length || !right.length) return undefined;
  const mean = (list) => [0, 1, 2].map((a) => list.reduce((s, b) => s + b[a] / list.length, 0)),
    [l, r] = [mean(left), mean(right)];
  return { at: l.map((v, a) => (v + r[a]) / 2), apart: Math.hypot(...l.map((v, a) => v - r[a])) };
}

// How densely hair grows around a point of the skin: 0 to 1.
function growthOf({ count, points, at }) {
  const cell = 0.008,
    cells = new Map(),
    key = (p) => p.map((v) => Math.floor(v / cell)).join();
  for (let s = 0; s < count; s++) {
    const o = 3 * s * points,
      root = [at[o], at[o + 1], at[o + 2]],
      k = key(root);
    cells.has(k) ? cells.get(k).push(root) : cells.set(k, [root]);
  }
  const enough = (12 * count) / 14000; // roots within 8 mm on a well covered head: some 40 of 14,000
  return (x, i) => {
    const p = [x[3 * i], x[3 * i + 1], x[3 * i + 2]];
    let n = 0;
    for (let c = 0; c < 27; c++)
      for (const r of cells.get(key([p[0] + ((c % 3) - 1) * cell, p[1] + ((((c / 3) | 0) % 3) - 1) * cell, p[2] + (((c / 9) | 0) - 1) * cell])) || [])
        if (Math.hypot(r[0] - p[0], r[1] - p[1], r[2] - p[2]) < cell) n++;
    return Math.min(1, n / enough);
  };
}

// What a part is made of, told by its name.
const kindOf = (name, only) =>
  /lash/i.test(name)
    ? 'lashes'
    : /brow/i.test(name)
      ? 'fabric'
      : /eye(?!lid)|cornea|iris|sclera/i.test(name)
        ? 'eyes'
        : only || /skin|body|face|head|arm|hand|leg|foot|ear|lip|nail/i.test(name)
          ? 'skin'
          : 'fabric';

// A picture on the graphics card: from an image (ImageBitmap, canvas), from { bytes, type } as a file holds it, or a GPUTexture as it is. Without one: `plain`, everywhere.
async function pictureTexture(device, given, plain) {
  if (given instanceof GPUTexture) return { texture: given, image: null };
  const T = GPUTextureUsage;
  if (!given) {
    const texture = device.createTexture({ size: [1, 1], format: 'rgba16float', usage: T.TEXTURE_BINDING | T.COPY_DST });
    device.queue.writeTexture({ texture }, new Uint16Array(4).fill(plain === 1 ? 0x3c00 : 0x3800), {}, [1, 1]); // 1 or 0.5 as half floats
    return { texture, own: true, image: null };
  }
  const image = given.bytes ? await createImageBitmap(new Blob([given.bytes], { type: given.type }), { colorSpaceConversion: 'none' }) : given;
  const levels = 1 + Math.floor(Math.log2(Math.max(image.width, image.height)));
  const texture = device.createTexture({
    size: [image.width, image.height],
    format: 'rgba8unorm-srgb',
    mipLevelCount: levels,
    usage: T.TEXTURE_BINDING | T.COPY_DST | T.RENDER_ATTACHMENT,
  });
  let source = image;
  for (let level = 0; level < levels; level++) {
    const size = [Math.max(1, image.width >> level), Math.max(1, image.height >> level)];
    if (level) source = await createImageBitmap(source, { resizeWidth: size[0], resizeHeight: size[1], resizeQuality: 'medium' });
    device.queue.copyExternalImageToTexture({ source }, { texture, mipLevel: level }, size);
  }
  return { texture, own: true, image };
}

// The mean colour (linear) that a picture gives the skin, without lips, nails and what is always wet.
function meanColour(image, { points: x, uv, faces }, marks, parts) {
  const size = 256,
    paper = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
  paper.drawImage(image, 0, 0, size, size);
  const { data } = paper.getImageData(0, 0, size, size),
    sum = [0, 0, 0];
  let all = 0;
  for (const p of parts)
    for (let f = p.from; f < p.from + p.count; f += 3) {
      const [a, b, c] = faces.subarray(f, f + 3);
      if ([a, b, c].some((i) => marks[4 * i] + marks[4 * i + 1] + marks[4 * i + 2] > 0.1)) continue;
      const e = [0, 1, 2].map((k) => x[3 * b + k] - x[3 * a + k]),
        g = [0, 1, 2].map((k) => x[3 * c + k] - x[3 * a + k]);
      const area = Math.hypot(e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]);
      const at = [0, 1].map((k) => Math.min(size - 1, Math.floor((((uv[2 * a + k] + uv[2 * b + k] + uv[2 * c + k]) / 3) % 1) * size)));
      const o = 4 * (Math.max(0, at[1]) * size + Math.max(0, at[0]));
      for (let k = 0; k < 3; k++) sum[k] += area * linear(data[o + k] / 255);
      all += area;
    }
  return sum.map((v) => v / (all || 1));
}
// The tone whose colour comes closest.
function toneOf(colour) {
  let best = 0,
    least = Infinity;
  for (let t = 0; t <= 1; t += 0.005) {
    const off = skinColourOf(t, 0).reduce((sum, v, k) => sum + Math.log(v / Math.max(colour[k], 1e-3)) ** 2, 0);
    if (off < least) [best, least] = [t, off];
  }
  return best;
}

const OUTWARD = 0.087; // five degrees, from where an eye looks to the middle of its iris
const LOOK = { tone: 0.35, oil: 0.35, pores: 1, learned: true, iris: [0.12, 0.17, 0.2], pupil: 0.4, veins: 0.1, tears: 0.6 };

/* mesh: { points (n x 3), normals, faces, bones (n x 4), weights (n x 4), parts: [[name, from, to]] } as loadCharacter gives it. All but points and faces may be missing.
   Also, if there are any:
     colours {name: [r, g, b]} and pictures {name: { bytes, type } or an image or a GPUTexture}, laid on by uv. A picture of skin shows as it is at rest; blood,
       cold, water and another tone change it as they change skin.
     shape (n x 4: roundness per metre, thickness in metres, openness, 0), else it is worked out here
     marks (n x 4: lip, nail, always moist, how far up the nail)
     hair, as createHair wants it: then the character makes it, moves it and draws it. character.hair is what createHair gives; options.hair = false: none.
   options.kinds: {name: 'skin' | 'eyes' | 'fabric' | 'lashes'} where the name does not tell.
   options.tint: a map for freckles, make-up and the like, on top of everything: an image, or a GPUTexture of your own. It is multiplied with the colour of the
     skin; middle grey in light (188 of 255 in an image) changes nothing.
   Lashes let through what is behind them, so draw the room before the character. */
export async function createCharacter(device, options, mesh) {
  const { format, depth = 'depth24plus', samples = 4, kinds = {} } = options,
    n = mesh.points.length / 3,
    stage = new Stage(device, options);
  const { VERTEX: V, FRAGMENT: F } = GPUShaderStage,
    U = GPUBufferUsage;
  const faces = Uint32Array.from(mesh.faces),
    home = Float32Array.from(mesh.points),
    remake = normalMaker({ points: home, faces }),
    homeNormals = mesh.normals?.length ? Float32Array.from(mesh.normals) : remake(home);
  const parts = (mesh.parts?.length ? mesh.parts : [['skin', 0, faces.length / 3]]).map(([name, from, to]) => ({
    name,
    from: 3 * from,
    count: 3 * (to - from),
    kind: kinds[name] || kindOf(name, !(mesh.parts?.length > 1)),
  }));
  for (const p of parts)
    if (p.kind === 'lashes') {
      p.lashes = lashesOf({ points: home, faces }, p.from / 3, (p.from + p.count) / 3);
      if (!p.lashes) p.kind = 'fabric'; // painted on a card, or whatever else
    }
  const solid = parts.filter((p) => p.kind !== 'lashes'),
    body = solid.length < parts.length ? Uint32Array.from(solid.flatMap((p) => Array.from(faces.subarray(p.from, p.from + p.count)))) : faces;
  const shape = Float32Array.from(mesh.shape || shapeOf({ points: home, faces: body, normals: homeNormals })),
    marks = Float32Array.from(mesh.marks || new Float32Array(4 * n)),
    uv = Float32Array.from(mesh.uv?.length ? mesh.uv : new Float32Array(2 * n));

  // ---- which bones, and an eye's own axes ----
  const hang = new Uint16Array(8 * n);
  let bonesUsed = 1;
  for (let i = 0; i < n; i++) {
    const w = mesh.weights ? Array.from(mesh.weights.slice(4 * i, 4 * i + 4)) : [1, 0, 0, 0],
      all = w.reduce((a, b) => a + b, 0) || 1;
    for (let k = 0; k < 4; k++) {
      const bone = mesh.bones ? mesh.bones[4 * i + k] : 0;
      hang[8 * i + k] = w[k] ? bone : 0;
      hang[8 * i + 4 + k] = Math.round((w[k] / all) * 65535);
      if (w[k]) bonesUsed = Math.max(bonesUsed, bone + 1);
    }
  }
  const still = new Float32Array(6 * n);
  const interleave = (x, y, out) => {
    for (let i = 0; i < n; i++)
      for (let a = 0; a < 3; a++) {
        out[6 * i + a] = x[3 * i + a];
        out[6 * i + 3 + a] = y[3 * i + a];
      }
    return out;
  };
  const homes = interleave(home, homeNormals, new Float32Array(6 * n));
  const eyeballs = [];
  for (const p of parts)
    if (p.kind === 'eyes') {
      // Each eyeball is a piece of its own. It looks along +z as it was made.
      for (const ball of piecesOf({ points: home, faces }, p.from / 3, (p.from + p.count) / 3)) {
        const lo = [0, 1, 2].map((a) => Math.min(...ball.map((i) => home[3 * i + a]))),
          hi = [0, 1, 2].map((a) => Math.max(...ball.map((i) => home[3 * i + a])));
        const middle = lo.map((l, a) => (a < 2 ? (l + hi[a]) / 2 : l + (hi[0] - lo[0]) / 2)); // the bulge in front does not count
        const radius = (hi[0] - lo[0]) / 2,
          aside = Math.abs(middle[0]) > radius / 2 ? Math.sign(middle[0]) * OUTWARD : 0;
        eyeballs.push(middle);
        for (const i of ball) {
          for (let a = 0; a < 3; a++) homes[6 * i + a] = home[3 * i + a] - middle[a];
          shape[4 * i] = radius; // an eye has no use for its roundness, so these two places are free
          shape[4 * i + 3] = aside;
        }
      }
    }

  // ---- hair ----
  // It lies on skin and clothes, and it shades the skin under it.
  const hair = options.hair === false ? null : mesh.hair,
    thickness = hair && thicknessOf(hair, 0.00015),
    scalp = [];
  if (hair) {
    bonesUsed = Math.max(bonesUsed, (hair.bone || 0) + 1);
    for (let i = 0; i < n; i++) {
      const over = thickness(home.subarray(3 * i, 3 * i + 3), homeNormals.subarray(3 * i, 3 * i + 3), 0.05);
      shape[4 * i + 2] *= Math.exp(-0.4 * over);
      if (over > 1) scalp.push(i);
    }
    const grows = growthOf(hair);
    for (const p of parts)
      if (p.kind === 'skin') for (const i of new Set(faces.subarray(p.from, p.from + p.count))) shape[4 * i + 3] = grows(home, i);
  }

  // ---- bounds: a ball around each bone's points, moved with it ----
  const balls = Array.from({ length: bonesUsed }, () => ({ lo: [9e9, 9e9, 9e9], hi: [-9e9, -9e9, -9e9] }));
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 4; k++)
      if (hang[8 * i + 4 + k] > 16000) {
        const b = balls[hang[8 * i + k]];
        for (let a = 0; a < 3; a++) {
          b.lo[a] = Math.min(b.lo[a], home[3 * i + a]);
          b.hi[a] = Math.max(b.hi[a], home[3 * i + a]);
        }
      }
  if (hair) {
    const b = balls[hair.bone || 0];
    for (let i = 0; i < hair.at.length; i++) {
      b.lo[i % 3] = Math.min(b.lo[i % 3], hair.at[i]);
      b.hi[i % 3] = Math.max(b.hi[i % 3], hair.at[i]);
    }
  }
  let middle = [0, 0, 0],
    size = 1;
  const measure = (m) => {
    const lo = [9e9, 9e9, 9e9],
      hi = [-9e9, -9e9, -9e9];
    balls.forEach((b, k) => {
      if (b.lo[0] > b.hi[0]) return;
      const c = b.lo.map((l, a) => (l + b.hi[a]) / 2),
        r = Math.hypot(...b.lo.map((l, a) => (b.hi[a] - l) / 2)),
        o = 12 * k;
      for (let a = 0; a < 3; a++) {
        const p = m[o + 4 * a] * c[0] + m[o + 4 * a + 1] * c[1] + m[o + 4 * a + 2] * c[2] + m[o + 4 * a + 3];
        lo[a] = Math.min(lo[a], p - r);
        hi[a] = Math.max(hi[a], p + r);
      }
    });
    middle = lo.map((l, a) => (l + hi[a]) / 2);
    size = Math.hypot(...lo.map((l, a) => (hi[a] - l) / 2)) * 1.02 + 0.005;
  };

  // ---- memory ----
  const now = interleave(home, homeNormals, still),
    values = new Float32Array(4 * n),
    look = { ...LOOK };
  const textures = [await pictureTexture(device, options.tint, 0.5), await pictureTexture(device, null, 1)],
    [tint, white] = textures;
  for (const p of parts) {
    if (p.kind === 'eyes') continue;
    p.picture = white;
    if (mesh.pictures?.[p.name] && mesh.uv?.length) textures.push((p.picture = await pictureTexture(device, mesh.pictures[p.name], 1)));
  }
  // A picture of skin says itself how dark it is: with that tone it shows as it is.
  const painted = parts.filter((p) => p.kind === 'skin' && p.picture !== white),
    readable = painted.filter((p) => p.picture.image);
  if (readable.length) {
    // one tone for all pictures, so that face and body stay as they were painted
    const means = readable.map((p) => meanColour(p.picture.image, { points: home, uv, faces }, marks, [p]));
    look.tone = toneOf([0, 1, 2].map((k) => means.reduce((sum, m) => sum + m[k] / means.length, 0)));
  }
  const plain = skinColourOf(look.tone, 0).map((v) => 1 / v);
  const buffers = {
    at: filled(device, now, U.VERTEX),
    home: filled(device, homes, U.VERTEX),
    hang: filled(device, hang, U.VERTEX),
    shape: filled(device, shape, U.VERTEX),
    marks: filled(device, marks, U.VERTEX),
    values: filled(device, values, U.VERTEX),
    uv: filled(device, uv, U.VERTEX),
    faces: filled(device, faces, U.INDEX),
    bones: device.createBuffer({ size: Math.max(bonesUsed, mesh.joints?.length || 0) * 48, usage: U.STORAGE | U.COPY_DST }),
    look: device.createBuffer({ size: 64, usage: U.UNIFORM | U.COPY_DST }),
  };
  const grain = skinTileTexture(device);
  const own = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: F, buffer: {} },
      { binding: 1, visibility: V, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: F, texture: {} },
      { binding: 3, visibility: F, sampler: {} },
      { binding: 4, visibility: F, texture: {} },
    ],
  });
  const partLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: F, buffer: {} },
      { binding: 1, visibility: F, texture: {} },
    ],
  });
  const group = device.createBindGroup({
    layout: own,
    entries: [
      { buffer: buffers.look },
      { buffer: buffers.bones },
      grain.createView(),
      device.createSampler({
        magFilter: 'linear',
        minFilter: 'linear',
        mipmapFilter: 'linear',
        maxAnisotropy: 2,
        addressModeU: 'repeat',
        addressModeV: 'repeat',
      }),
      tint.texture.createView(),
    ].map((resource, binding) => ({ binding, resource })),
  });
  for (const p of parts)
    if (p.picture) {
      p.uniform = device.createBuffer({ size: 48, usage: U.UNIFORM | U.COPY_DST });
      p.group = device.createBindGroup({
        layout: partLayout,
        entries: [
          { binding: 0, resource: { buffer: p.uniform } },
          { binding: 1, resource: p.picture.texture.createView() },
        ],
      });
      p.paint = painted.includes(p) ? [...plain, 1] : [1, 1, 1, 0];
      p.cloth = { colour: mesh.colours?.[p.name] || [0.3, 0.32, 0.35], rough: 0.7, fuzz: 0.4, thread: 0.0009 };
      if (p.lashes) {
        const { like, more, at, faces: own } = p.lashes,
          same = new Uint16Array(8 * like.length);
        like.forEach((i, v) => same.set(hang.subarray(8 * i, 8 * i + 8), 8 * v));
        p.line = at(home);
        p.memory = [filled(device, p.line, U.VERTEX), filled(device, same, U.VERTEX), filled(device, more, U.VERTEX), filled(device, own, U.INDEX)];
        p.count = own.length;
      }
    }

  // ---- pipelines ----
  const [code, castModule] = await Promise.all([shader(device, characterCode, 'character'), shader(device, castCode, 'shadow of the character')]);
  const over = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
  const pipeline = (entryPoint, groups, cullMode, vertex = 'body') =>
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: groups }),
      vertex: { module: code, entryPoint: vertex, buffers: vertex === 'body' ? [AT, HOME, HANG, ...MORE, UV] : [AT, HANG, MORE[0]] },
      fragment: { module: code, entryPoint, targets: [{ format, ...(vertex === 'body' ? {} : { blend: over }) }] },
      primitive: { cullMode },
      multisample: { count: samples },
      depthStencil: { format: depth, depthWriteEnabled: vertex === 'body', depthCompare: 'less' },
    });
  const [skinPipe, eyePipe, clothPipe, lashPipe, castPipe] = await Promise.all([
    pipeline('skinShown', [stage.layout, own, partLayout], 'back'),
    pipeline('eyeShown', [stage.layout, own], 'back'),
    pipeline('clothShown', [stage.layout, own, partLayout], 'none'),
    pipeline('lashShown', [stage.layout, own, partLayout], 'none', 'lash'),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [stage.castLayout, own] }),
      vertex: { module: castModule, entryPoint: 'shadowed', buffers: [{ ...AT, attributes: AT.attributes.slice(0, 1) }, HANG] },
      depthStencil: { format: DEPTH, depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2 },
    }),
  ]);
  const pipes = { skin: skinPipe, eyes: eyePipe, fabric: clothPipe };
  let strands = null;
  if (hair) {
    const stops =
      hair.guides &&
      stopsOf(
        { points: home, normals: homeNormals },
        hair,
        new Set(solid.filter((p) => p.kind !== 'eyes').flatMap((p) => Array.from(faces.subarray(p.from, p.from + p.count)))),
      );
    if (stops) {
      stops.bones = Uint32Array.from(stops.like.flatMap((i) => Array.from(hang.subarray(8 * i, 8 * i + 4))));
      stops.weights = Float32Array.from(stops.like.flatMap((i) => Array.from(hang.subarray(8 * i + 4, 8 * i + 8), (w) => w / 65535)));
    }
    strands = await createHair(device, { ...options, stage }, { thickness, face: faceOf(eyeballs), ...hair, stops, bones: buffers.bones });
  }

  let shade = null;
  const scalpColour = () => {
    if (!strands) return [1, 1, 1];
    shade = strands.shade;
    const skin = skinColourOf(look.tone, 0);
    return shade.map((v, k) => Math.min(1, (1.2 * v) / skin[k]));
  };
  const character = {
    parts: parts.map((p) => p.name),
    hair: strands,
    tone: look.tone, // of the skin at first; with a picture the one it was painted in
    // J x 12 numbers, for each bone three rows of 3 x 4: from the mesh as it was made to the room
    pose(matrices) {
      device.queue.writeBuffer(
        buffers.bones,
        0,
        Float32Array.from(matrices.subarray ? matrices.subarray(0, buffers.bones.size / 4) : matrices.slice(0, buffers.bones.size / 4)),
      );
      measure(matrices);
      strands?.pose(matrices);
    },
    // n x 3 metres, added before the bones move the points; null: none
    offset(by) {
      const x = by ? home.map((v, i) => v + by[i]) : home;
      device.queue.writeBuffer(buffers.at, 0, interleave(x, by ? remake(x) : homeNormals, now));
      for (const p of parts) if (p.lashes) device.queue.writeBuffer(p.memory[0], 0, p.lashes.at(x, p.line));
      strands?.moves?.offset(by);
    },
    // blood -1 to 1, sweat, wet, cold 0 to 1: a number, or one for every point. What is not named stays. hairWet: 0 to 1; without it hair is as wet as the scalp.
    // wind: metres per second, [x, y, z], for the hair
    values(given) {
      ['blood', 'sweat', 'wet', 'cold'].forEach((name, k) => {
        const v = given[name];
        if (v === undefined) return;
        for (let i = 0; i < n; i++) values[4 * i + k] = typeof v === 'number' ? v : v[i];
      });
      device.queue.writeBuffer(buffers.values, 0, values);
      const wet =
        given.hairWet ?? (typeof given.wet === 'object' ? scalp.reduce((sum, i) => sum + given.wet[i], 0) / (scalp.length || 1) : given.wet);
      strands?.values({ wet, wind: given.wind });
    },
    // tone 0 very light to 1 very dark, oil, pores, iris (colour), pupil, veins, tears; learned: spread light by the network;
    // fabric: { name of the part: { colour, rough, fuzz, thread } }
    look(given = {}) {
      Object.assign(look, given);
      device.queue.writeBuffer(
        buffers.look,
        0,
        new Float32Array([
          look.tone,
          look.oil,
          look.pores,
          look.learned ? 1 : 0,
          ...colourOf(look.iris),
          look.pupil,
          look.veins,
          look.tears,
          0,
          0,
          ...scalpColour(),
          0,
        ]),
      );
      for (const p of parts)
        if (p.cloth) {
          const c = Object.assign(p.cloth, given.fabric?.[p.name]);
          device.queue.writeBuffer(p.uniform, 0, new Float32Array([...colourOf(c.colour), c.rough, c.fuzz, c.thread, 0, 0, ...p.paint]));
        }
    },
    prepare(encoder, frame) {
      if (strands && strands.shade !== shade) character.look(); // it was dyed
      strands?.ready(encoder, frame, (2 * size) / 2048);
      stage.prepare(encoder, frame, middle, size, character.cast);
    },
    // draws its shape into a shadow map, its own or that of another part; matrix: from the room to that map
    cast(pass, matrix) {
      pass.setPipeline(castPipe);
      stage.castFrom(pass, matrix);
      pass.setBindGroup(1, group);
      pass.setVertexBuffer(0, buffers.at);
      pass.setVertexBuffer(1, buffers.hang);
      pass.setIndexBuffer(buffers.faces, 'uint32');
      for (const p of solid) pass.drawIndexed(p.count, 1, p.from);
      strands?.cast(pass, matrix);
    },
    draw(pass) {
      pass.setBindGroup(0, stage.group);
      pass.setBindGroup(1, group);
      [buffers.at, buffers.home, buffers.hang, buffers.shape, buffers.marks, buffers.values, buffers.uv].forEach((b, i) =>
        pass.setVertexBuffer(i, b),
      );
      pass.setIndexBuffer(buffers.faces, 'uint32');
      for (const p of solid) {
        pass.setPipeline(pipes[p.kind]);
        if (p.group) pass.setBindGroup(2, p.group);
        pass.drawIndexed(p.count, 1, p.from);
      }
      strands?.draw(pass);
      pass.setBindGroup(1, group);
      for (const p of parts)
        if (p.lashes) {
          pass.setPipeline(lashPipe);
          pass.setBindGroup(2, p.group);
          p.memory.slice(0, 3).forEach((b, i) => pass.setVertexBuffer(i, b));
          pass.setIndexBuffer(p.memory[3], 'uint32');
          pass.drawIndexed(p.count);
        }
    },
    destroy() {
      strands?.destroy();
      stage.destroy();
      grain.destroy();
      for (const t of textures) if (t.own) t.texture.destroy();
      for (const b of Object.values(buffers)) b.destroy();
      for (const p of parts) for (const b of [p.uniform, ...(p.memory || [])]) b?.destroy();
    },
  };
  character.look();
  const rest = new Float32Array((buffers.bones.size / 48) * 12);
  for (let i = 0; i < rest.length; i += 12) rest[i] = rest[i + 5] = rest[i + 10] = 1;
  character.pose(rest);
  return character;
}
