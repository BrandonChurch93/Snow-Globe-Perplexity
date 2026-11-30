import { groundAt, heapAt, tree } from '../../../scene/layout'
import { trunkAxis, trunkSkin } from '../../../miniature/trunk'

/**
 * Where winter's snow meets the foot of its tree.
 *
 * The foot is the trunk's own skin (src/miniature/trunk.ts, `trunkSkin`): eight roots that go under 5.9 to 7.4 mm from the
 * axis, with hollows between them at 4.8 to 5.3. The snow reads that skin instead of a circle round the axis. Along a root
 * its top sinks, each root by its own measure, so that the root runs out and goes under at its own distance and height; in a
 * hollow between two roots it banks up against the wood, each hollow to its own height; right at the wood it creeps up a
 * little in places; round the whole foot it lies in a shallow well, as snow does round a real stem; and beside the wood it
 * carries a faint shade.
 *
 * One source for both readers: the model's snow (assets-src/village-winter/build.mjs, `snowAt` and `contact`) and the
 * collider (village.ts, `groundDistance`), so that the flakes land on the snow that is drawn.
 */
export const FOOT_SNOW = {
  /** The height on the wood at which the foot's plan is read: where the open snow would meet it. */
  levelMm: 0.3,
  steps: 720,
  /** Over this much of the turn the plan is evened out to tell a root (outside the even line) from a hollow (inside it). */
  evenDeg: 22,
  root: { fromMm: 0.05, fullMm: 0.6 },
  hollow: { fromMm: 0.05, fullMm: 0.55 },
  /** The bank in a hollow: its height at the wood, from hollow to hollow, and the distance over which it falls to 1/e. */
  bank: { lowMm: 0.45, highMm: 1.25, wideMm: 1.5 },
  /** Over this much of the turn the banks and the sinkings run into each other, so that a narrow hollow holds a low bank and no bank stands as a wedge between two roots. */
  softDeg: 6,
  /** The snow creeps up the wood in places, right at the line where they meet: how high, the size of a place, and the distance from the wood over which that is gone to 1/e. */
  creep: { highMm: 0.5, placeMm: 1.5, wideMm: 0.34 },
  /** Where the ground's own heap (src/scene/layout.ts, `heapAt`) already fills a hollow, the bank on top of it is this much lower at the heap's full height. */
  heap: { less: 0.8, fromMm: 0.15, fullMm: 1.4 },
  /** The sinking along a root, from root to root, and its width. */
  sink: { lowMm: 0.25, highMm: 0.75, wideMm: 2.2 },
  /** The well round the whole foot. */
  well: { deepMm: 0.2, wideMm: 3.4 },
  /** A wander of the top beside the wood, by the place and not by the turn, so that the line along a root's side is not drawn with a ruler. */
  ripple: { mm: 0.2, wideMm: 1.6 },
  /** Past this distance from the wood the snow is the open ground's, to the bit. */
  reachMm: 8,
  fadeMm: 3,
  /** The shade in the snow beside the wood: how dark at the wood, and the distance over which it lifts to 1/e. */
  shade: { dark: 0.3, wideMm: 0.75 },
  /** The steepest the top gets beside the wood, for the collider's distance. */
  slope: 3,
  /**
   * Small clumps on the backs of the roots, each by the turn its root runs out at, its height above the ground, its length
   * along the root, its width across it and its thickness in the middle, measured straight up from the bark. A clump thins
   * outward to a wandering rim and is gone where the bark turns upright. They are drawn only (the model's build); none is
   * thicker than half a millimetre, so the collider, whose cells are 1.4 mm, is as true without them.
   */
  clumps: [
    { deg: 354, upMm: 0.7, longMm: 1.5, wideMm: 0.55, tallMm: 0.4 },
    { deg: 24, upMm: 0.2, longMm: 1.3, wideMm: 0.5, tallMm: 0.34 },
    { deg: 87, upMm: 1.2, longMm: 0.9, wideMm: 0.5, tallMm: 0.32 },
    { deg: 120, upMm: 0.8, longMm: 1.4, wideMm: 0.55, tallMm: 0.4 },
    { deg: 171, upMm: 1.0, longMm: 1.4, wideMm: 0.55, tallMm: 0.38 },
    { deg: 216, upMm: 0.9, longMm: 1.2, wideMm: 0.5, tallMm: 0.36 },
    { deg: 267, upMm: 1.2, longMm: 1.2, wideMm: 0.5, tallMm: 0.36 },
    { deg: 312, upMm: 0.9, longMm: 1.1, wideMm: 0.5, tallMm: 0.34 }
  ],
  /** A clump lies in the shade of the wood it lies on, as the snow beside the wood does: its tone against open snow. */
  clumpTone: 0.86
} as const

const TAU = Math.PI * 2
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

interface Plan {
  x: number
  z: number
  edge: Float64Array
  rise: Float64Array
  wide: Float64Array
}

/** A table round the turn, evened with a bell of the given width in steps. */
function evened(table: Float64Array, sigma: number): Float64Array {
  const n = table.length
  const out = new Float64Array(n)
  const span = Math.ceil(3 * sigma)
  for (let i = 0; i < n; i++) {
    let sum = 0
    let weight = 0
    for (let k = -span; k <= span; k++) {
      const w = Math.exp(-(k * k) / (2 * sigma * sigma))
      sum += w * table[(i + k + n) % n]!
      weight += w
    }
    out[i] = sum / weight
  }
  return out
}

let plan: Plan | undefined

function read(): Plan {
  const F = FOOT_SNOW
  const n = F.steps
  const [ax, az] = trunkAxis(F.levelMm)
  const edge = new Float64Array(n)
  for (let i = 0; i < n; i++) edge[i] = trunkSkin((i / n) * TAU, F.levelMm)
  const even = evened(edge, (F.evenDeg / 360) * n)
  const rise = new Float64Array(n)
  const wide = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const phi = (i / n) * TAU
    const out = edge[i]! - even[i]!
    const root = smooth(F.root.fromMm, F.root.fullMm, out)
    const hollow = smooth(F.hollow.fromMm, F.hollow.fullMm, -out)
    const high = 0.5 + 0.25 * Math.sin(3 * phi + 1.1) + 0.25 * Math.sin(5 * phi + 4)
    const deep = 0.5 + 0.25 * Math.sin(4 * phi + 2.6) + 0.25 * Math.sin(7 * phi + 0.3)
    rise[i] = hollow * (F.bank.lowMm + (F.bank.highMm - F.bank.lowMm) * high) - root * (F.sink.lowMm + (F.sink.highMm - F.sink.lowMm) * deep)
    wide[i] = F.sink.wideMm + (F.bank.wideMm - F.sink.wideMm) * hollow
  }
  const soft = (F.softDeg / 360) * n
  return { x: tree.x + ax, z: tree.z + az, edge, rise: evened(rise, soft), wide: evened(wide, soft) }
}

/** How far a point of the ground is from the wood at the level the snow meets it, and what the snow does at that turn. */
function at(x: number, z: number): { gap: number; rise: number; wide: number } {
  const p = (plan ??= read())
  const dx = x - p.x
  const dz = z - p.z
  const n = FOOT_SNOW.steps
  const turn = ((Math.atan2(dz, dx) / TAU) * n + n) % n
  const i = Math.floor(turn) % n
  const j = (i + 1) % n
  const t = turn - Math.floor(turn)
  const mix = (table: Float64Array): number => table[i]! + (table[j]! - table[i]!) * t
  return { gap: Math.hypot(dx, dz) - mix(p.edge), rise: mix(p.rise), wide: mix(p.wide) }
}

/** How far a point of the ground is from the wood at the plan's level, mm; under zero inside the wood. */
export const footGap = (x: number, z: number): number => at(x, z).gap

/** What the foot adds to the snow's top at a point of the ground, mm: under zero along a root, over it in a hollow. */
export function footLift(x: number, z: number): number {
  const F = FOOT_SNOW
  const dx = x - tree.x
  const dz = z - tree.z
  if (dx * dx + dz * dz > (F.reachMm + 9) * (F.reachMm + 9)) return 0
  const a = at(x, z)
  if (a.gap >= F.reachMm) return 0
  const out = Math.max(a.gap, 0)
  const well = F.well.deepMm * Math.exp(-(out * out) / (F.well.wideMm * F.well.wideMm))
  const ripple = F.ripple.mm * Math.sin(2.3 * x + 1.7 * Math.sin(1.1 * z)) * Math.sin(2.9 * z + 1.3 * Math.sin(0.9 * x)) * Math.exp(-out / F.ripple.wideMm)
  const k = TAU / (2 * F.creep.placeMm)
  const lick = Math.sin(k * x + 1.9 * Math.sin(0.61 * k * z + 0.4)) * Math.sin(1.13 * k * z + 1.6 * Math.sin(0.53 * k * x + 2.1))
  const creep = F.creep.highMm * Math.max(0, lick) * Math.exp(-out / F.creep.wideMm)
  const bank = a.rise > 0 ? a.rise * (1 - F.heap.less * smooth(F.heap.fromMm, F.heap.fullMm, heapAt(x, z))) : a.rise
  return (bank * Math.exp(-out / a.wide) + creep - well + ripple) * (1 - smooth(F.reachMm - F.fadeMm, F.reachMm, a.gap))
}

/** How steep the foot can make the top at a point, for a distance that does not overshoot. */
export function footSlope(x: number, z: number): number {
  const F = FOOT_SNOW
  const dx = x - tree.x
  const dz = z - tree.z
  if (dx * dx + dz * dz > (F.reachMm + 9) * (F.reachMm + 9)) return 0
  const a = at(x, z)
  return a.gap >= F.reachMm ? 0 : F.slope * Math.exp(-Math.max(a.gap, 0) / F.sink.wideMm)
}

/** The gap between a point and the wood at the point's own height, mm: the skin is read there, not at the plan's level. */
export function woodGap(x: number, y: number, z: number): number {
  const h = Math.max(-2, Math.min(4, y - groundAt(x, z)))
  const [ax, az] = trunkAxis(h)
  const dx = x - tree.x - ax
  const dz = z - tree.z - az
  return Math.hypot(dx, dz) - trunkSkin(Math.atan2(dz, dx), h)
}

/** The place on the back of the root that runs out nearest a turn, at a height above the ground, and the turn it lies at. */
export function rootBack(deg: number, upMm: number): { at: [number, number, number]; phi: number } {
  let far = 0
  let phi = 0
  for (let d = -14; d <= 14; d += 0.5) {
    const a = ((deg + d) / 360) * TAU
    const r = trunkSkin(a, upMm)
    if (r > far) {
      far = r
      phi = a
    }
  }
  const [ax, az] = trunkAxis(upMm)
  const x = tree.x + ax + far * Math.cos(phi)
  const z = tree.z + az + far * Math.sin(phi)
  return { at: [x, groundAt(x, z) + upMm, z], phi }
}

/** The shade the wood throws into the snow beside it, as a factor on the snow's colour at a point of its top. */
export function footShade(x: number, y: number, z: number): number {
  const F = FOOT_SNOW
  const dx = x - tree.x
  const dz = z - tree.z
  if (dx * dx + dz * dz > 20 * 20) return 1
  return 1 - F.shade.dark * Math.exp(-Math.max(woodGap(x, y, z), 0) / F.shade.wideMm)
}
