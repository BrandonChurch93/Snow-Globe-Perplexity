const TAU = Math.PI * 2

// One knot of the stem lies on the foot and stays there: its lower ring stands proud of the bark under it. `r` and `reach`
// are the knot's own measure in `trunkRidge` of src/miniature/trunk.ts, where its rings end at 1.4.
export const KNOT = { name: 'the knot at 252 degrees', phi: 4.4, h: 7, r: 1, reach: 1.4 }

export const underKnot = (phi, h) => Math.hypot((phi - KNOT.phi - TAU * Math.round((phi - KNOT.phi) / TAU)) * 3.3, (h - KNOT.h) * 0.8) / KNOT.r <= KNOT.reach

// How far a surface round the stem falls back toward the axis on the way down. `radius(phi, h, i, k)` is its distance from
// the axis in direction `i` of `around` at height `heights[k]`, the heights running from the top down. In each direction
// the fall is measured from the farthest the surface reached above, the crest. `passed` is the greatest fall whose crest
// `passes(phi, h)` names, `back` the greatest of all others, at `deg` degrees.
export function turnBack(radius, heights, around, passes = () => false) {
  const most = { back: 0, deg: 0, passed: 0 }
  for (let i = 0; i < around; i++) {
    const phi = (i / around) * TAU
    let far = -Infinity
    let crest = heights[0]
    for (let k = 0; k < heights.length; k++) {
      const r = radius(phi, heights[k], i, k)
      if (r > far) {
        far = r
        crest = heights[k]
      } else if (passes(phi, crest)) most.passed = Math.max(most.passed, far - r)
      else if (far - r > most.back) {
        most.back = far - r
        most.deg = (i / around) * 360
      }
    }
  }
  return most
}
