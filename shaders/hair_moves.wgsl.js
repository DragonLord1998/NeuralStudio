// Hair that moves, in six small compute passes. A few hundred guides are simulated, thousands of strands hang on them.
//
// A guide is a chain of points that cannot stretch, held at the scalp. It swings under its own weight, lies on the skin and keeps the style it was combed
// into: standing still, every force on it cancels, so it rests exactly as it was made.
export const hairMoves = (guidePoints) => /* wgsl */ `
const K = ${guidePoints}u;       // points of a guide
const STEP = 1.0 / 120;          // seconds
const GRAVITY = vec3f(0, -9.81, 0);
const PASSED = 0.92;             // how much of its pull each point hands on towards the root
const AIR = 0.9;                 // 1/s: how fast still air calms a strand
const CALM = 0.32;               // part of the damping at which it would not swing back
const NEAR = 0.034;              // metres in which a point looks for skin
const TOGETHER = 16u;            // pieces of skin that lie next to each other in the list, the first in their middle
const NONE = 0xffffffffu;

struct Swing {
  now: array<vec4f, 3>, before: array<vec4f, 3>,   // the bone that carries the hair, in this picture and the last one: three rows
  wind: vec4f,                                     // metres per second; w: seconds, for gusts
  turned: vec4f,                                   // the turn of that bone (quaternion)
  guides: u32, stops: u32, rounds: u32, first: u32,           // first: 1 begins anew, as combed
  strands: u32, along: u32, turn: u32, every: u32,            // along: points of a strand; one in "every" guides looks for skin, this time those of "turn"
  wet: f32, tight: f32,                                       // tight: 1 holds everything where it is
  face: vec4f,                                                // the middle between the eyes, as the mesh was made, and how far the eyes are apart; 0: no face
}
struct Point { at: vec4f, speed: vec4f }
struct Rest { at: vec3f, long: f32, lie: vec3f, spring: f32, style: vec3f, gap: f32, tug: vec3f, side: f32 }
//   long: to the point before; lie: direction of the strand; style: the push that holds the combed shape; gap: to the skin, less than 0: the root alone holds it
//   tug: the speed a resting point has from the pull below it; side: of the face, -1 or 1
struct Stop { at: vec3f, a: u32, normal: vec3f, b: u32, w: vec4f, reach: f32 }   // a piece of skin; a and b: its four bones; reach: to the furthest of those that lie together
struct Frame { at: vec4f, turn: vec4f }                       // where a place along a guide takes whatever hangs on it: turn, then add at

@group(0) @binding(0) var<uniform> swing: Swing;
@group(0) @binding(1) var<storage, read> bones: array<vec4f>;
@group(0) @binding(2) var<storage, read> stopRest: array<Stop>;
@group(0) @binding(3) var<storage, read_write> stopNow: array<vec4f>;    // place (w: reach) and normal of each
@group(0) @binding(4) var<storage, read_write> near: array<vec4u>;       // the four pieces of skin next to each point
@group(0) @binding(5) var<storage, read_write> guides: array<Point>;
@group(0) @binding(6) var<storage, read> rest: array<Rest>;
@group(0) @binding(7) var<storage, read> strandRest: array<vec4f>;
@group(0) @binding(8) var<storage, read> ties: array<vec4u>;             // for each strand its three guides and how much each counts (two times 16 bits)
@group(0) @binding(9) var<storage, read_write> strands: array<vec4f>;
@group(0) @binding(10) var<storage, read_write> planes: array<vec4f>;    // the skin at each point: which way is out, and how far out it lies
@group(0) @binding(11) var<storage, read_write> frames: array<Frame>;    // for each guide as many as a strand has points

fn carried(m: array<vec4f, 3>, p: vec4f) -> vec3f { return vec3f(dot(m[0], p), dot(m[1], p), dot(m[2], p)); }
// Hair falls beside a face, not over it. The zone in front of a face: half as wide as this at a height above the eyes, narrower towards hairline and chin.
fn faceWide(high: f32) -> f32 { let h = high / swing.face.w; return 0.92 * swing.face.w * smoothstep(-2.7, -1.1, h) * (1 - smoothstep(0.35, 0.85, h)); }
// How far something at p has to go to its own side. It may reach as deep into the zone as it was combed.
fn besideFace(p: vec3f, combed: vec3f, side: f32) -> f32 {
  let m = swing.now; let back = -0.5 * swing.face.w;
  if (back >= 0) { return 0.0; }
  let q = p - vec3f(m[0].w, m[1].w, m[2].w); let l = m[0].xyz * q.x + m[1].xyz * q.y + m[2].xyz * q.z - swing.face.xyz;
  if (l.z < back) { return 0.0; }
  let own = combed - swing.face.xyz; let into = select(0.0, max(faceWide(own.y) - side * own.x, 0), own.z >= back);
  return max(faceWide(l.y) - into - side * l.x, 0);
}
fn faceSide(side: f32) -> vec3f { return side * vec3f(swing.now[0].x, swing.now[1].x, swing.now[2].x); }
fn turnedBy(q: vec4f, v: vec3f) -> vec3f { return v + 2 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }

// 1. The skin goes where the bones have it.
@compute @workgroup_size(64) fn carry(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= swing.stops) { return; }
  let s = stopRest[id.x]; let k = vec4u(s.a & 65535, s.a >> 16, s.b & 65535, s.b >> 16); var at = vec3f(0); var n = vec3f(0);
  for (var i = 0; i < 4; i++) {
    if (s.w[i] <= 0) { continue; }
    let m = array(bones[3 * k[i]], bones[3 * k[i] + 1], bones[3 * k[i] + 2]);
    at += s.w[i] * carried(m, vec4f(s.at, 1)); n += s.w[i] * carried(m, vec4f(s.normal, 0));
  }
  stopNow[2 * id.x] = vec4f(at, s.reach); stopNow[2 * id.x + 1] = vec4f(normalize(n), 0);
}

// 2. Which pieces of skin are next to each point. This changes slowly, so only some of the guides look each time.
@compute @workgroup_size(64) fn search(@builtin(global_invocation_id) id: vec3u) {
  let g = id.x / K * swing.every + swing.turn;
  if (g >= swing.guides) { return; }
  let i = g * K + id.x % K; var who = vec4u(NONE); var far = vec4f(NEAR * NEAR);
  if (rest[i].gap >= 0) {
    let p = guides[i].at.xyz;
    for (var c = 0u; c < swing.stops; c += TOGETHER) {
      let first = stopNow[2 * c]; let e = p - first.xyz; let far1 = first.w + NEAR;
      if (dot(e, e) > far1 * far1) { continue; }
      for (var s = c; s < min(c + TOGETHER, swing.stops); s++) {
        let d = p - stopNow[2 * s].xyz; let r = dot(d, d);
        if (r >= far.w) { continue; }
        if (r < far.x) { far = vec4f(r, far.xyz); who = vec4u(s, who.xyz); }
        else if (r < far.y) { far = vec4f(far.x, r, far.yz); who = vec4u(who.x, s, who.yz); }
        else if (r < far.z) { far = vec4f(far.xy, r, far.z); who = vec4u(who.xy, s, who.z); }
        else { far.w = r; who.w = s; }
      }
    }
  }
  near[i] = who;
}

// 3. That skin as a plane. 0 where there is none, or no telling which way is out.
@compute @workgroup_size(64) fn lean(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= swing.guides * K) { return; }
  let who = near[i]; var plane = vec4f(0);
  if (who.x != NONE) {
    let p = guides[i].at.xyz; var all = 0.0; var n = vec3f(0); var far = 0.0;
    for (var k = 0; k < 4; k++) {
      if (who[k] == NONE) { break; }
      let at = stopNow[2 * who[k]].xyz; let out = stopNow[2 * who[k] + 1].xyz; let d = p - at; let r = dot(d, d) + 4e-6; let w = 1e-6 / (r * r);
      all += w; n += w * out; far += w * dot(at, out);
    }
    let l = length(n);
    if (l > 0.3 * all) { plane = vec4f(n, far) / l; }
  }
  planes[i] = plane;
}
fn quick(t: f32) -> f32 { return sin(t) + 0.6 * sin(2.3 * t + 1) + 0.4 * sin(5.1 * t + 2); }

// 4. The guides swing.
@compute @workgroup_size(16) fn sway(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= swing.guides) { return; }
  let g = id.x * K; let per = 1 / max(f32(swing.rounds) * STEP, STEP); let h = STEP; let first = swing.first == 1;
  if (first) {
    for (var i = g; i < g + K; i++) { guides[i] = Point(vec4f(carried(swing.now, vec4f(rest[i].at, 1)), 1), vec4f(carried(swing.now, vec4f(rest[i].tug, 0)), 0)); }
  }
  // Water weighs hair down: the style gives way, and it clings to the skin.
  let style = 1 - 0.65 * swing.wet; let hold = 1 - 0.6 * swing.wet; let cling = 1 - 0.7 * swing.wet;
  let blows = dot(swing.wind.xyz, swing.wind.xyz) > 0;
  for (var r = 1u; r <= swing.rounds; r++) {
    let t = f32(r) / f32(swing.rounds); var above = vec3f(0); var speedAbove = vec3f(0);
    for (var k = 0u; k < K; k++) {
      let i = g + k; let own = rest[i]; let end = carried(swing.now, vec4f(own.at, 1)); var begin = end;
      if (!first) { begin = carried(swing.before, vec4f(own.at, 1)); }
      let goal = mix(begin, end, t);
      if (k < 2) { guides[i] = Point(vec4f(goal, 1), vec4f(0)); above = goal; continue; }   // the head holds these
      let along = (end - begin) * per; let was = guides[i].at.xyz;
      let s = own.spring * hold; let c = 2 * CALM * sqrt(s); let less = 1 / (1 + h * (c + AIR) + h * h * s);
      var push = carried(swing.now, vec4f(own.style, 0)) * style + GRAVITY;
      if (blows) {
        // Gusts, a little later for each strand further on; the outer end catches more of it.
        let place = dot(was, vec3f(4, 3, 5)); let gust = 0.75 + 0.3 * quick(swing.wind.w * 1.7 - place); let u = f32(k) / f32(K - 1);
        push += swing.wind.xyz * gust * 2.2 * u * (1 - 0.7 * swing.wet) + vec3f(0.6, 0.35, -0.5) * length(swing.wind.xyz) * u * quick(swing.wind.w * 6.1 + place * 3 + f32(id.x)) * 0.6;
      }
      let free = was + h * less * (guides[i].speed.xyz + h * (push + s * (goal - was) + c * along));
      // Put back to its length from the point above, and out of the skin.
      var d = normalize(free - above + vec3f(0, -1e-7, 0)) * own.long; let plane = planes[i]; var touch = false;
      if (dot(plane.xyz, plane.xyz) > 0) {
        for (var again = 0; again < 2; again++) {
          let deep = own.gap * cling - (dot(plane.xyz, above + d) - plane.w);
          if (deep <= 0 || deep > 0.03) { break; }          // that deep it is some other side of the body
          d = normalize(d + min(deep, 0.01) * plane.xyz) * own.long; touch = true;
        }
      }
      let aside = min(besideFace(above + d, own.at, own.side), 0.01); let out = faceSide(own.side);
      if (aside > 0) { d = normalize(d + aside * out) * own.long; }
      let at = mix(above + d, was, swing.tight); var speed = (at - was) / h;
      if (touch) {   // skin does not throw hair back, and slows it a little
        let past = speed - along; speed = along + 0.85 * (past - max(dot(past, plane.xyz), 0) * plane.xyz);
      }
      if (aside > 0) { speed -= max(dot(speed - along, out), 0) * out; }
      if (k > 2) { guides[i - 1].speed = vec4f(speedAbove - PASSED * (at - free) / h, 0); }
      guides[i] = Point(vec4f(at, 1), vec4f(speed, 0)); above = at; speedAbove = speed;
    }
  }
}

// 5. What each place along a guide does to the hair that hangs on it: the least turn from where the head would have the strand to where it lies.
fn ways(g: u32, k: u32) -> vec3f { let a = max(k, 1u) - 1; let b = min(k + 1, K - 1); return normalize(guides[g + b].at.xyz - guides[g + a].at.xyz + vec3f(0, 1e-9, 0)); }
@compute @workgroup_size(64) fn bend(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; let who = i / swing.along;
  if (who >= swing.guides) { return; }
  let g = who * K; let u = f32(i % swing.along) / f32(swing.along - 1) * f32(K - 1); let k = min(u32(u), K - 2); let f = u - f32(k);
  let is = normalize(mix(ways(g, k), ways(g, k + 1), f)); let was = normalize(turnedBy(swing.turned, mix(rest[g + k].lie, rest[g + k + 1].lie, f)));
  let p = normalize(vec4f(cross(was, is), max(1 + dot(was, is), 1e-3))); let q = swing.turned;
  let both = vec4f(p.w * q.xyz + q.w * p.xyz + cross(p.xyz, q.xyz), p.w * q.w - dot(p.xyz, q.xyz));
  frames[i] = Frame(vec4f(mix(guides[g + k].at.xyz, guides[g + k + 1].at.xyz, f) - turnedBy(both, mix(rest[g + k].at, rest[g + k + 1].at, f)), 1), both);
}

// 6. Every strand follows its three guides, each at the same part of its length.
@compute @workgroup_size(64) fn hang(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; let s = i / swing.along;
  if (s >= swing.strands) { return; }
  let own = strandRest[i]; let tie = ties[s]; let k = i % swing.along;
  let who = vec3u(tie.x & 65535, tie.x >> 16, tie.y & 65535); let side = f32(tie.y >> 16) - 1; let share = vec3f(f32(tie.z & 65535), f32(tie.z >> 16), f32(tie.w)) / 65535; var at = vec3f(0);
  for (var j = 0; j < 3; j++) { let f = frames[who[j] * swing.along + k]; at += share[j] * (f.at.xyz + turnedBy(f.turn, own.xyz)); }
  at += max(besideFace(at, own.xyz, side) - 0.005 * fract(f32(s) * 0.618), 0) * faceSide(side);   // not all of them in one line
  strands[i] = vec4f(at, own.w);
}
`;
