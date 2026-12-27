// Fabric for clothes: threads, a soft glow of fibres at the edge, and water, which makes cloth darker, smoother and heavier in colour. Needs common, aroundSoft, aroundMirror.
export const fabric = /* wgsl */ `
struct FabricSurface {
  normal: vec3f, toEye: vec3f, rest: vec3f, restNormal: vec3f, atX: vec3f, atY: vec3f, restX: vec3f, restY: vec3f,
  colour: vec3f, rough: f32, fuzz: f32,   // fuzz: 0 smooth .. 1 wool
  thread: f32,                            // metres between threads
  wet: f32, open: f32,
}
struct FabricReady { s: FabricSurface, n: vec3f, base: vec3f, rough: f32, f0: f32 }
fn fabricReady(given: FabricSurface) -> FabricReady {
  var r: FabricReady; var s = given; if (dot(s.normal, s.toEye) < 0) { s.normal = -s.normal; s.restNormal = -s.restNormal; }
  // A plain weave, laid on from the side that the cloth faces.
  let a = abs(s.restNormal); let foot = max(length(s.restX), length(s.restY)); let seen = 1 - smoothstep(0.25, 0.6, foot / s.thread);
  var u = vec3f(1, 0, 0); var w = vec3f(0, 1, 0);
  if (a.x > a.y && a.x > a.z) { u = vec3f(0, 0, 1); } else if (a.y > a.z) { w = vec3f(0, 0, 1); }
  let p = vec2f(dot(s.rest, u), dot(s.rest, w)) / s.thread; let i = floor(p); let f = p - i - 0.5; let over = (i32(i.x + i.y) & 1) == 0;
  let slope = select(vec2f(-1.6 * f.x, 0.5 * f.y), vec2f(0.5 * f.x, -1.6 * f.y), over) * seen * (1 - 0.6 * s.wet); let bump = u * slope.x + w * slope.y;
  r.n = tilt(s.normal, s.atX, s.atY, vec2f(dot(bump, s.restX), dot(bump, s.restY)));
  let gap = mix(1.0, 1 - 1.1 * max(abs(f.x) * abs(f.y) * 4 - 0.25, 0.0), seen);
  // Water fills the gaps between the fibres: light that wants to leave is thrown back into the cloth (closed film on an open body: 0.47).
  let back = 0.47 * s.wet; let colour = min(s.colour, vec3f(0.9));   // no cloth is whiter
  r.base = colour * gap * (1 - back) / (1 - back * colour);
  r.rough = mix(s.rough, 0.30, s.wet); r.f0 = mix(0.035, 0.02, s.wet); r.s = s; return r;
}
fn fabricLit(r: FabricReady, l: Light) -> vec3f {
  let s = r.s; let nl = clamp(dot(r.n, l.to), 0, 1); let nv = clamp(dot(r.n, s.toEye), 0, 1); let out = (1 - mirrored(nv, r.rough, r.f0)) * (1 - mirrored(nl, r.rough, r.f0));
  let much = 0.5 * s.fuzz * (1 - s.wet); let fuzz = (1 + much * pow(1 - nv, 3)) / (1 + 0.1 * much);   // more at the edge, and less elsewhere: 0.1 is its mean
  return l.colour * l.shown * (r.base * nl * out * fuzz + ggx(r.n, s.toEye, l.to, r.rough * r.rough, r.f0) * 0.8);
}
fn fabricAround(r: FabricReady) -> vec3f {
  let s = r.s; let nv = clamp(dot(r.n, s.toEye), 0, 1); let glance = 0.8 * mirrored(nv, r.rough, r.f0);
  return (r.base * aroundSoft(r.n) * (1 - glance) + glance * aroundMirror(reflect(-s.toEye, r.n), r.rough)) * s.open;
}
`;
