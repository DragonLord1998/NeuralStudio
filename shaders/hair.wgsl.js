// Hair: strands as ribbons that turn to the eye, and what light does on them: a white band off the surface, a tinted one that went in and came out again a
// little further along, and light that shines through from behind. After S. Marschner et al., "Light scattering from human hair fibers" (2003), with
// B. Karis' cheap forms ("Physically based hair shading in Unreal", 2016). Colour from pigment: E. d'Eon et al., "An energy-conserving hair reflectance
// model" (2011), section 6.1. Needs common and aroundSoft.
export const hair = /* wgsl */ `
struct HairSurface {
  toEye: vec3f, along: vec3f,   // along: from root to tip, length 1
  out: vec3f,                   // away from the head, or whatever the hair lies on
  absorbs: vec3f,               // what a strand takes out of light: hairPigment(...) or hairDyed(...)
  rough: f32,                   // 0.2 smooth .. 0.6 dry
  wet: f32,                     // 0 to 1
  open: f32,                    // 1 at the outside of the hair, 0 deep inside
  chance: f32,                  // one number for each strand, 0 to 1
}
// Brown-black pigment 0 (white) .. 8 (black), and red-yellow 0 .. 4.
fn hairPigment(dark: f32, red: f32) -> vec3f { return dark * vec3f(0.419, 0.697, 1.37) + red * vec3f(0.187, 0.4, 1.05); }
// So that the matt part gets this colour (linear).
fn hairDyed(colour: vec3f) -> vec3f { let a = 0.5 * log(clamp(colour, vec3f(0.001), vec3f(0.95))); return a * a; }
// What is left of light after it went from strand to strand: the matt part of the colour. 2.0, and 2.9 for wet hair, were chosen by eye.
fn hairColour(s: HairSurface) -> vec3f { return exp(-sqrt(s.absorbs) * mix(2.0, 2.9, s.wet)) * (0.8 + 0.4 * s.chance); }

fn lobe(x: f32, wide: f32) -> f32 { return exp(-0.5 * x * x / (wide * wide)) / (wide * 2.5066); }
fn hairLit(s: HairSurface, l: Light) -> vec3f {
  let t = s.along; let v = s.toEye; let sinL = clamp(dot(t, l.to), -1, 1); let sinV = clamp(dot(t, v), -1, 1);
  let cosD = cos(0.5 * abs(asin(sinV) - asin(sinL)));
  let lp = l.to - sinL * t; let vp = v - sinV * t; let cosP = dot(lp, vp) / sqrt(max(dot(lp, lp) * dot(vp, vp), 1e-5)); let halfP = sqrt(clamp(0.5 + 0.5 * cosP, 0, 1));
  let lean = 0.035 + 0.05 * (s.chance - 0.5);           // the scales of a hair tilt the bands
  let wide = mix(s.rough, 0.16, 0.8 * s.wet) * mix(0.8, 1.2, s.chance); let b = wide * wide; let sum = sinL + sinV;
  let absorbs = s.absorbs * 0.25;
  let f = 0.047 + 0.953 * pow(1 - clamp(cosD * halfP, 0, 1), 5);
  // Off the surface.
  let white = lobe(sum + 2 * lean, max(b, 0.02)) * 0.25 * halfP * f * mix(1.0, 1.6, s.wet);
  // Straight through: seen against the light.
  let through = exp(-absorbs * 2.0 / max(cosD, 0.2)) * lobe(sum - lean, max(b * 0.5, 0.015)) * exp(-3.65 * cosP - 3.98) * (1 - f) * (1 - f);
  // In, off the far wall, and out.
  let twice = exp(-absorbs * 4.0 / max(cosD, 0.2)) * lobe(sum - 4 * lean, b * 2) * exp(17 * cosP - 16.78) * f * (1 - f) * (1 - f);
  let side = clamp((dot(s.out, l.to) + 0.35) / 1.35, 0, 1);
  let matt = hairColour(s) * sqrt(max(1 - sinL * sinL, 0.0)) * side * mix(0.9, 0.55, s.wet);
  return l.colour * l.shown * (PI * (vec3f(white) + twice) * sqrt(side) + PI * through * s.open + matt) * mix(0.35, 1.0, s.open);
}
fn hairAround(s: HairSurface) -> vec3f {
  let across = normalize(cross(s.along, s.toEye)); let front = cross(across, s.along); let n = normalize(front + s.out);
  let shine = 0.03 * mix(1.0, 2.4, s.wet) * aroundMirror(reflect(-s.toEye, n), 0.45);
  return (hairColour(s) * aroundSoft(n) * mix(0.9, 0.6, s.wet) + shine) * mix(0.18, 1.0, s.open);
}
`;

// Strands as ribbons. Needs common, and from the page: hairInfo (Strands), strands (all points of all strands, root first; w: how open the hair is there)
// and lead (for each strand the one its bunch gathers around when it is wet).
export const ribbons = /* wgsl */ `
struct Strands { count: u32, points: u32, parts: u32, wet: f32, middle: vec3f, width: f32, least: f32, soft: f32 }
//   parts: pieces drawn between two points; middle: of what the hair lies on; width: metres; least: what a pixel can still show, so that no line falls apart into dots; soft: 1 lets the edges of a strand fade out
struct Thread { at: vec3f, along: vec3f, side: f32, open: f32, chance: f32 }
fn strandPoint(s: u32, i: u32) -> vec4f {
  let own = strands[s * hairInfo.points + i]; let k = lead[s];
  if (hairInfo.wet <= 0 || k == s) { return own; }
  let u = f32(i) / f32(hairInfo.points - 1u); let to = strands[k * hairInfo.points + i];
  return vec4f(mix(own.xyz, to.xyz + (own.xyz - to.xyz) * 0.18, hairInfo.wet * smoothstep(0.02, 0.45, u)), own.w);
}
fn strandChance(n: u32) -> f32 { return chance3(vec3f(f32(n & 1023u), f32(n >> 10u), 5)).x; }
// corner: two for every place along the strand; towards: the direction to whoever looks, or the place if far is 0
fn thread(corner: u32, s: u32, towards: vec3f, far: f32) -> Thread {
  let last = hairInfo.points - 1u; let u = f32(corner / 2u) / f32(hairInfo.parts); let k = min(u32(u), last - 1u); let f = u - f32(k); let g = f * f;
  let a = strandPoint(s, max(k, 1u) - 1u).xyz; let b = strandPoint(s, k); let c = strandPoint(s, k + 1u); let d = strandPoint(s, min(k + 2u, last)).xyz;
  let m = (c.xyz - a) / 2; let n = (d - b.xyz) / 2; var o: Thread;   // a smooth curve through the points
  o.at = (2 * g * f - 3 * g + 1) * b.xyz + (g * f - 2 * g + f) * m + (3 * g - 2 * g * f) * c.xyz + (g * f - g) * n;
  o.along = normalize((6 * g - 6 * f) * (b.xyz - c.xyz) + (3 * g - 4 * f + 1) * m + (3 * g - 2 * f) * n + vec3f(0, 1e-9, 0));
  let look = select(normalize(towards - o.at), towards, far > 0);
  o.side = f32(corner & 1u) * 2 - 1; o.chance = strandChance(s); o.open = mix(b.w, c.w, f);
  let wide = max(hairInfo.least, hairInfo.width * (0.75 + 0.5 * strandChance(s + 90001u)) * (1 - 0.55 * smoothstep(0.55, 1.0, u / f32(last))));
  o.at += normalize(cross(o.along, look) + vec3f(1e-9)) * o.side * wide / 2;
  return o;
}
`;
