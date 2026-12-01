import { groundAt, heapAt, tree } from '../../../scene/layout'
import { trunkAxis, trunkSkin } from '../../../miniature/trunk'

// One source for both readers: the model's snow (assets-src/village-winter/build.mjs, `snowAt` and `contact`) and the
// collider (village.ts, `groundDistance`), so that the flakes land on the snow that is drawn.
export const FOOT_SNOW = {
  levelMm: 0.3,
  steps: 720,
  evenDeg: 22,
  root: { fromMm: 0.05, fullMm: 0.6 },
  hollow: { fromMm: 0.05, fullMm: 0.55 },
  bank: { lowMm: 0.45, highMm: 1.25, wideMm: 1.5 },
  /** Over this much of the turn the banks and the sinkings run into each other, so that a narrow hollow holds a low bank and no bank stands as a wedge between two roots. */
  softDeg: 6,
  /** Laid by name: where two roots run out side by side, the fold between them is too shallow for the even line to tell it from a root. */
  folds: [
    { deg: 18, highMm: 0.61, alongDeg: 14.7 },
    { deg: 2, highMm: 0.4, alongDeg: 3 }
  ],
  /** A bank over the end of the root that runs out toward the lamp. No creep on it: no wood stands in the snow there. */
  end: { deg: 172, highMm: 1.6, alongDeg: 10, wideMm: 1.8 },
  creep: { highMm: 0.5, placeMm: 1.5, wideMm: 0.34 },
  heap: { less: 0.8, fromMm: 0.15, fullMm: 1.4 },
  sink: { lowMm: 0.25, highMm: 0.75, wideMm: 2.2 },
  well: { deepMm: 0.2, wideMm: 3.4 },
  ripple: { mm: 0.2, wideMm: 1.6 },
  reachMm: 8,
  fadeMm: 3,
  shade: { dark: 0.3, wideMm: 0.75 },
  slope: 3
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
  cap: Float64Array
}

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
  const risen = evened(rise, soft)
  const widened = evened(wide, soft)
  const bell = (i: number, by: { deg: number; alongDeg: number }): number => {
    const off = ((((i / n) * 360 - by.deg) % 360) + 540) % 360 - 180
    return Math.exp(-(off * off) / (by.alongDeg * by.alongDeg))
  }
  const cap = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    for (const fold of F.folds) {
      risen[i] = risen[i]! + fold.highMm * bell(i, fold)
      widened[i] = widened[i]! + (F.bank.wideMm - widened[i]!) * bell(i, fold)
    }
    cap[i] = F.end.highMm * bell(i, F.end)
  }
  return { x: tree.x + ax, z: tree.z + az, edge, rise: risen, wide: widened, cap }
}

function at(x: number, z: number): { gap: number; rise: number; wide: number; cap: number } {
  const p = (plan ??= read())
  const dx = x - p.x
  const dz = z - p.z
  const n = FOOT_SNOW.steps
  const turn = ((Math.atan2(dz, dx) / TAU) * n + n) % n
  const i = Math.floor(turn) % n
  const j = (i + 1) % n
  const t = turn - Math.floor(turn)
  const mix = (table: Float64Array): number => table[i]! + (table[j]! - table[i]!) * t
  return { gap: Math.hypot(dx, dz) - mix(p.edge), rise: mix(p.rise), wide: mix(p.wide), cap: mix(p.cap) }
}

export const footGap = (x: number, z: number): number => at(x, z).gap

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
  const creep = F.creep.highMm * Math.max(0, lick) * Math.exp(-out / F.creep.wideMm) * (1 - a.cap / F.end.highMm)
  const cap = a.cap * Math.exp(-(out * out) / (F.end.wideMm * F.end.wideMm))
  const bank = a.rise > 0 ? a.rise * (1 - F.heap.less * smooth(F.heap.fromMm, F.heap.fullMm, heapAt(x, z))) : a.rise
  return (bank * Math.exp(-out / a.wide) + cap + creep - well + ripple) * (1 - smooth(F.reachMm - F.fadeMm, F.reachMm, a.gap))
}

export function footSlope(x: number, z: number): number {
  const F = FOOT_SNOW
  const dx = x - tree.x
  const dz = z - tree.z
  if (dx * dx + dz * dz > (F.reachMm + 9) * (F.reachMm + 9)) return 0
  const a = at(x, z)
  return a.gap >= F.reachMm ? 0 : F.slope * Math.exp(-Math.max(a.gap, 0) / F.sink.wideMm)
}

export function woodGap(x: number, y: number, z: number): number {
  const h = Math.max(-2, Math.min(4, y - groundAt(x, z)))
  const [ax, az] = trunkAxis(h)
  const dx = x - tree.x - ax
  const dz = z - tree.z - az
  return Math.hypot(dx, dz) - trunkSkin(Math.atan2(dz, dx), h)
}

export function footShade(x: number, y: number, z: number): number {
  const F = FOOT_SNOW
  const dx = x - tree.x
  const dz = z - tree.z
  if (dx * dx + dz * dz > 20 * 20) return 1
  return 1 - F.shade.dark * Math.exp(-Math.max(woodGap(x, y, z), 0) / F.shade.wideMm)
}
