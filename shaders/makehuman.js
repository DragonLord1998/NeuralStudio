// Bodies made from the MakeHuman base mesh all share one unwrapping, whatever they look like. So the lips can be found by it.
// Returns marks for createCharacter: mesh.marks = makeHumanMarks(mesh). Nails are not marked.
export function makeHumanMarks({ uv }) {
  const n = uv.length / 2,
    marks = new Float32Array(4 * n);
  for (let i = 0; i < n; i++) {
    const s = Math.abs(uv[2 * i + 1] - 0.5168) / 0.0218, // across: 0 in the middle, 1 at the corner of the mouth
      d = uv[2 * i] - 0.9095; // along the face, downwards; 0 where the lips meet
    if (s >= 1) continue;
    const wide = d < 0 ? 0.0142 * (1 - s * s) ** 0.7 : 0.0165 * (1 - s * s) ** 0.6;
    marks[4 * i] = Math.max(0, Math.min(1, (1.12 - Math.abs(d) / wide) / 0.24));
  }
  return marks;
}
