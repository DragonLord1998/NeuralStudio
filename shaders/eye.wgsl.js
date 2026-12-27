// An eye on any ball: a white with fine veins, a clear bulge in front, and the iris a few millimetres behind it, so that it shifts and swells as one looks
// round it. A film of tears lies over everything. Needs common, aroundSoft and aroundMirror. The ball itself may be round: the bulge is worked out here.
export const eye = /* wgsl */ `
struct EyeSurface {
  toEye: vec3f, normal: vec3f,   // in the room, length 1
  place: vec3f,                  // from the middle of the ball to the point, in the eye's own axes (z: where it looks), length 1
  turn: mat3x3f,                 // from the eye's axes to the room
  iris: vec3f,                   // its colour, linear
  pupil: f32,                    // 0 narrow .. 1 wide; 0.4 indoors
  veins: f32,                    // 0 clear .. 1 tired, red
  tears: f32,                    // 0 dry .. 1 wet; 0.6 is usual
  open: f32,                     // how much of the room it sees; small under the lids
  ball: f32,                     // radius in metres, 0.012 in life; whatever it is, the iris keeps its size
}
struct EyeReady { s: EyeSurface, n: vec3f, white: vec3f, iris: vec3f, clear: f32, flat: vec2f, deep: f32, shine: f32, wide: f32 }   // wide: of the iris, as a share of the ball

// In metres: the iris is 5.9 mm wide from its middle, the bulge 7.8 mm round, and the iris lies 2.4 mm behind its front.
const IRIS = 0.0059; const BULGE = 0.0078; const BEHIND = 0.0024;
const LAMP = 0.14;   // radians from the middle of a lamp to its edge: an eye mirrors it as a disc, not as a point

fn eyeReady(s: EyeSurface) -> EyeReady {
  var r: EyeReady; r.s = s; let q = s.place; let out = length(q.xy);
  // From here on all lengths are shares of the ball's radius.
  let wide = clamp(IRIS / s.ball, 0.3, 0.5); let size = wide / IRIS; r.wide = wide;
  r.clear = smoothstep(wide * 1.10, wide * 0.90, out) * step(0, q.z);
  let bulge = normalize(q - vec3f(0, 0, 1 - BULGE * size)); let n = normalize(mix(q, bulge, r.clear));
  r.n = normalize(s.normal + s.turn * (n - q));
  // Through the clear front to the iris.
  let v = s.toEye * s.turn;
  let into = refract(-v, n, 1 / 1.336); let hit = q + into * max((q.z - 1 + BEHIND * size) / max(-into.z, 0.2), 0);
  r.flat = hit.xy / wide;
  let far = length(r.flat); let pupil = mix(0.22, 0.62, clamp(s.pupil, 0, 1)); let t = clamp((far - pupil) / (1 - pupil), 0, 1);
  let angle = atan2(r.flat.y, r.flat.x) / (2 * PI) + 0.5;
  let bent = angle + 0.012 * (noiseRound(vec2f(angle * 24, t * 4), 24) - 0.5);   // no thread runs quite straight
  let fibre = 0.42 * noiseRound(vec2f(bent * 70, t * 2.6), 70) + 0.33 * noiseRound(vec2f(bent * 160, t * 4.5 + 3), 160) + 0.25 * noiseRound(vec2f(angle * 30, t * 7 + 11), 30);
  let cloud = noiseRound(vec2f(angle * 9, t * 2.5 + 7), 9);
  var iris = s.iris * mix(0.40, 1.30, smoothstep(0.22, 0.80, fibre)) * mix(0.70, 1.15, cloud);
  iris *= 1 + 0.55 * smoothstep(0.18, 0.05, abs(t - 0.24));               // the ring round the pupil
  iris = mix(iris, iris * vec3f(1.15, 1.0, 0.85), smoothstep(0.45, 0.1, t));
  iris *= mix(1.0, 0.16, smoothstep(0.72, 1.0, t));                       // dark rim
  r.iris = iris * smoothstep(pupil - 0.02, pupil + 0.035, far); r.deep = t;
  // The white: a little yellow towards the corners, veins that thin out towards the iris.
  let round = q.xy * 9 + 1.4 * vec2f(noise(q.xy * 14), noise(q.yx * 14 + 5)); let net = abs(noise(round * vec2f(1.0, 2.6)) - 0.5) * 2; let finer = abs(noise(round * vec2f(2.6, 5.3) + 31) - 0.5) * 2;
  let vein = (smoothstep(0.10, 0.0, net) * 0.7 + smoothstep(0.09, 0.0, finer) * 0.4) * smoothstep(wide * 1.15, 0.95, out);
  r.white = mix(vec3f(0.60, 0.55, 0.51), vec3f(0.55, 0.42, 0.36), smoothstep(0.6, 1.0, out) * 0.6);
  r.white *= exp(-(vein * (0.25 + 1.6 * s.veins) + 0.22 * s.veins) * vec3f(0.10, 0.95, 0.85));
  r.shine = smoothstep(0.04, 0.30, s.open) * mix(0.5, 1.0, s.tears);
  return r;
}

fn eyeMix(r: EyeReady, white: vec3f, coloured: vec3f) -> vec3f { return mix(white, coloured, smoothstep(r.wide * 1.07, r.wide * 0.93, length(r.s.place.xy)) * step(0, r.s.place.z)); }

// The lids and their lashes take light away long before they cover the eye.
fn eyeUnderLid(open: f32) -> f32 { return mix(0.25, 1.0, smoothstep(0.08, 0.85, open)); }
fn eyeLit(r: EyeReady, l: Light) -> vec3f {
  let s = r.s; let to = l.to * s.turn; let glance = mirrored(clamp(dot(r.n, s.toEye), 0, 1), 0.1, 0.022);
  // Light goes deep into the white, so its edge is soft.
  let c = dot(s.normal, l.to); let w = vec3f(0.42, 0.30, 0.26); let lid = eyeUnderLid(s.open); let white = r.white * 0.5 * (c + sqrt(c * c + w * w)) * lid;
  // The front gathers light on the side of the iris away from the lamp.
  let gather = 0.55 + 0.75 * smoothstep(-0.8, 1.0, -dot(r.flat, to.xy) * 1.6) * r.deep;
  let coloured = r.iris * max(to.z, 0.0) * gather * lid;
  var colour = eyeMix(r, white, coloured) * (1 - glance);
  // The picture of the lamp in the tears: as bright as a lamp of this size must be to light a white wall as it does.
  let blur = mix(0.08, 0.02, s.tears); let disc = 1 - smoothstep(LAMP - blur, LAMP + blur, acos(clamp(dot(reflect(-s.toEye, r.n), l.to), -1, 1)));
  colour += disc / (LAMP * LAMP) * mirrored(clamp(dot(r.n, s.toEye), 0, 1), 0.05, 0.022) * r.shine;
  return colour * l.colour * l.shown;
}

fn eyeAround(r: EyeReady) -> vec3f {
  let s = r.s; let glance = mirrored(clamp(dot(r.n, s.toEye), 0, 1), 0.08, 0.022); let dim = eyeUnderLid(s.open);
  return eyeMix(r, r.white, r.iris) * aroundSoft(s.normal) * dim * (1 - glance) + aroundMirror(reflect(-s.toEye, r.n), 0.06) * glance * r.shine;
}
`;
