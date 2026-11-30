import { cameraById, config, type CameraGiven } from '../config'
import { lensById, poseById, poseOf, type Pose } from '../scene/cameras'
import { globeTopMm, sphereCentreHeightMm, sphereRadiusMm } from '../scene/framing'
import { centreHeightMm, groundY, innerRadiusMm, shapePoints, shapes } from '../scene/layout'
import { REST_POSE, makeShake, type GlobePose } from '../shake/table'
import type { CameraKey, Cut, RigNumbers, TakeCamera, TakeSpan } from './cut'
import { EASES, type Ease } from './shots'
import { barSeconds, beatSeconds, type ShotSpan } from './timeline'

export interface Rig {
  fovDeg: number
  distanceMm: number
  yawDeg: number
  pitchDeg: number
  aimHeightMm: number
  apertureMm: number
  focusShiftMm: number
  aimXMm?: number
  aimZMm?: number
}

export const MOVES = {
  wide: 'hero',
  close: 'macro',
  details: ['base', 'interior', 'low'],
  pullBars: 2,
  pullPower: 3.5,
  driftYawDeg: 2.6,
  driftPitchDeg: 0.5,
  backBeats: 1,
  detailStartBars: 0.75,
  detailTravel: 0.45,
  detailReach: { base: 0.6, interior: 1, low: 1 } as Record<string, number>,
  detailKeep: { base: ['foot', 'ridge'], interior: ['ground', 'ridge'], low: ['foot', 'dome'] } as Record<string, [keyof Room, keyof Room]>,
  detailRoom: { base: 0.06, interior: 0, low: 0 } as Record<string, number>,
  detailGrid: 0.05,
  sweepYawDeg: 1.6,
  settleBars: 1,
  closeHoldBars: 1,
  holdAimDropMm: 3.4,
  holdAimBars: 1,
  breathYawDeg: 0.18,
  breathPitchDeg: 0.07,
  breathYawSeconds: 7.3,
  breathPitchSeconds: 5.1,
  loopYawDeg: 1.2,
  loopPitchDeg: 0.3,
  loopCropMargin: 0.03,
}

const TAU = Math.PI * 2
const RAD = Math.PI / 180
const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v)
export const smoother = (v: number): number => {
  const u = clamp01(v)
  return u * u * u * (u * (u * 6 - 15) + 10)
}
export const pullCurve = (v: number, power: number): number => 1 - Math.pow(1 - clamp01(v), power)

export function rigOf(id: string): Rig {
  const c = cameraById(id)
  const lens = lensById(id)
  return {
    fovDeg: c.fovDeg,
    distanceMm: c.distanceMm,
    yawDeg: c.yawDeg,
    pitchDeg: c.pitchDeg,
    aimHeightMm: c.aimHeightMm,
    apertureMm: lens.apertureMm,
    focusShiftMm: lens.focusShiftMm,
    ...(c.aimXMm !== undefined ? { aimXMm: c.aimXMm } : {}),
    ...(c.aimZMm !== undefined ? { aimZMm: c.aimZMm } : {}),
  }
}

const offAxis = (a: Rig, b: Rig): boolean => a.aimXMm !== undefined || a.aimZMm !== undefined || b.aimXMm !== undefined || b.aimZMm !== undefined

export const poseOfRig = (r: Rig): Pose => poseOf(r, { apertureMm: r.apertureMm, focusShiftMm: r.focusShiftMm })

export function mixRig(a: Rig, b: Rig, w: number): Rig {
  if (w <= 0) return { ...a }
  if (w >= 1) return { ...b }
  const l = (x: number, y: number) => x + (y - x) * w
  return {
    fovDeg: l(a.fovDeg, b.fovDeg),
    distanceMm: a.distanceMm * Math.pow(b.distanceMm / a.distanceMm, w),
    yawDeg: l(a.yawDeg, b.yawDeg),
    pitchDeg: l(a.pitchDeg, b.pitchDeg),
    aimHeightMm: l(a.aimHeightMm, b.aimHeightMm),
    apertureMm: l(a.apertureMm, b.apertureMm),
    focusShiftMm: l(a.focusShiftMm, b.focusShiftMm),
    ...(offAxis(a, b) ? { aimXMm: l(a.aimXMm ?? 0, b.aimXMm ?? 0), aimZMm: l(a.aimZMm ?? 0, b.aimZMm ?? 0) } : {}),
  }
}

export type Role = 'open' | 'detail' | 'close' | 'shake' | 'plain' | 'takes' | 'globes'

export interface Move {
  span: ShotSpan
  role: Role
  camera: string
  start: number
  end: number
  from: number
  to: number
  back: number
}

const plans = new WeakMap<Cut, Move[]>()

export function barTime(cut: Cut, bars: number): number {
  const last = cut.lines.length - 1
  const x = Math.max(0, Math.min(last, bars))
  const i = Math.min(last - 1, Math.floor(x))
  return cut.lines[i]! + (x - i) * (cut.lines[i + 1]! - cut.lines[i]!)
}

export function movesOf(cut: Cut): Move[] {
  const had = plans.get(cut)
  if (had) return had
  const holds = cut.spans.filter((s) => s.shot.kind === 'hold')
  const beats = config.film.beatsPerBar
  let detail = 0
  const out = cut.spans.map((span, i): Move => {
    const start = cut.lines[span.firstBar]!
    const end = cut.lines[span.firstBar + span.bars]!
    const next = cut.spans[i + 1]
    const lastBar = end - cut.lines[span.firstBar + span.bars - 1]!
    const back = next && next.shot.kind === 'shake' ? end - (lastBar / beats) * MOVES.backBeats : end
    if (span.shot.kind === 'shake') return { span, role: 'shake', camera: MOVES.wide, start, end, from: start, to: end, back: end }
    if (span.shot.kind === 'globes') return { span, role: 'globes', camera: '', start, end, from: start, to: end, back: end }
    if (span.shot.takes) return { span, role: 'takes', camera: '', start, end, from: start, to: end, back: end }
    if (span === holds[0] && i === 0) return { span, role: 'open', camera: MOVES.close, start, end, from: start, to: Math.min(barTime(cut, span.firstBar + MOVES.pullBars), (start + back) / 2), back }
    if (span === holds.at(-1) && i === cut.spans.length - 1) {
      const settle = barTime(cut, span.firstBar + Math.min(MOVES.settleBars, span.bars / 4))
      return { span, role: 'close', camera: MOVES.close, start, end, from: settle, to: barTime(cut, span.firstBar + span.bars - Math.min(MOVES.closeHoldBars, span.bars / 4)), back: end }
    }
    if (!MOVES.details.length) return { span, role: 'plain', camera: MOVES.wide, start, end, from: start, to: back, back }
    const camera = MOVES.details[detail++ % MOVES.details.length]!
    return { span, role: 'detail', camera, start, end, from: barTime(cut, span.firstBar + Math.min(MOVES.detailStartBars, span.bars / 4)), to: back, back }
  })
  plans.set(cut, out)
  return out
}

export function moveAt(cut: Cut, t: number): Move {
  const all = movesOf(cut)
  for (const m of all) if (t < m.end) return m
  return all.at(-1)!
}

export function aimDropAt(move: Move, t: number, away: number): number {
  if (move.role === 'shake' || move.role === 'takes' || move.role === 'globes') return 0
  const from = move.role === 'open' ? move.to : move.start
  const room = move.back - from
  if (room <= 0) return 0
  const ramp = Math.min(((move.end - move.start) / move.span.bars) * MOVES.holdAimBars, room / 2)
  return MOVES.holdAimDropMm * (1 - clamp01(away)) * smoother((t - from) / ramp) * smoother((move.back - t) / ramp)
}

export function breathAt(cut: Cut, t: number): number {
  const end = cut.lines.at(-1)!
  const firstBar = cut.lines[1]! - cut.lines[0]!
  const lastBar = end - cut.lines.at(-2)!
  let env = smoother(t / firstBar) * smoother((end - 1 / cut.fps - t) / lastBar)
  for (const s of cut.shakes) {
    const beat = s.seconds / config.film.beatsPerBar
    if (t >= s.startSec && t < s.endSec) return 0
    env *= t < s.startSec ? smoother((s.startSec - t) / beat) : smoother((t - s.endSec) / (2 * beat))
  }
  return env
}

export const detailReach = (camera: string): number => clamp01(MOVES.detailReach[camera] ?? 1)
export const detailKeep = (camera: string): [keyof Room, keyof Room] => MOVES.detailKeep[camera] ?? ['foot', 'ridge']
export const detailRoom = (camera: string): number => MOVES.detailRoom[camera] ?? 0

const aims = new Map<string, number>()

/** How far a detail move that stops short lowers its aim at the nearest point, beyond the mix, so the two things it keeps, one low and one high, have the same room. Nothing for a move that goes the whole way. */
export function nearestAimDropMm(camera: string, reach = detailReach(camera)): number {
  const r = clamp01(reach)
  if (r >= 1) return 0
  const key = `${camera}:${r}`
  const had = aims.get(key)
  if (had !== undefined) return had
  const [under, over] = detailKeep(camera)
  const rig = mixRig(rigOf(MOVES.wide), rigOf(camera), r)
  rig.aimHeightMm -= MOVES.holdAimDropMm * (1 - r)
  let lo = -globeTopMm
  let hi = globeTopMm
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    const room = roomOf(poseOfRig({ ...rig, aimHeightMm: rig.aimHeightMm - mid }))
    if (room[under] < room[over]) lo = mid
    else hi = mid
  }
  const drop = Math.round(((lo + hi) / 2) * 100) / 100
  aims.set(key, drop)
  return drop
}

/** The camera of a detail move where it is nearest to its detail camera: `reach` of the way from the wide camera, with what is left of the hold's lowered aim. */
export function nearestRig(camera: string, reach = detailReach(camera)): Rig {
  const r = clamp01(reach)
  const rig = mixRig(rigOf(MOVES.wide), rigOf(camera), r)
  rig.aimHeightMm -= MOVES.holdAimDropMm * (1 - r) + nearestAimDropMm(camera, r)
  return rig
}

export interface Room {
  foot: number
  ground: number
  ridge: number
  dome: number
  side: number
}

const GROUND_R = Math.sqrt(Math.max(0, innerRadiusMm * innerRadiusMm - groundY * groundY))
const RIDGE = shapes.filter((s) => s.role === 'roof').flatMap(shapePoints)
const HOUSE = shapes.filter((s) => s.role === 'cottage' || s.role === 'roof' || s.role === 'trunk').flatMap(shapePoints)

/** The room left around what a detail move must keep, through the real pose, as shares of the frame's height: under the foot of the base, under the ground of the miniature, over the cottage's ridge and over the top of the glass.
 * `side` is the least room beside the cottage and the trunk, as a share of the frame's width at `aspect`. Under 0 is outside the frame. */
export function roomOf(pose: Pose, aspect = 16 / 9): Room {
  const ex = pose.position.x
  const ey = pose.position.y
  const ez = pose.position.z
  let fx = pose.aim.x - ex
  let fy = pose.aim.y - ey
  let fz = pose.aim.z - ez
  const fl = Math.hypot(fx, fy, fz)
  fx /= fl
  fy /= fl
  fz /= fl
  const rl = Math.hypot(fz, fx)
  const rx = -fz / rl
  const rz = fx / rl
  const ux = -rz * fy
  const uy = rz * fx - rx * fz
  const uz = rx * fy
  const k = Math.tan((pose.fovDeg * RAD) / 2)
  const seen = (x: number, y: number, z: number): [number, number] => {
    const wx = x - ex
    const wy = y - ey
    const wz = z - ez
    const depth = (wx * fx + wy * fy + wz * fz) * k
    return [(wx * rx + wz * rz) / depth, (wx * ux + wy * uy + wz * uz) / depth]
  }
  const half = config.globe.baseDiameterMm / 2
  let foot = -Infinity
  let ground = -Infinity
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU
    foot = Math.max(foot, -seen(Math.cos(a) * half, 0, Math.sin(a) * half)[1])
    ground = Math.max(ground, -seen(Math.cos(a) * GROUND_R, config.globe.islandLevelMm, Math.sin(a) * GROUND_R)[1])
  }
  let ridge = -Infinity
  for (const p of RIDGE) ridge = Math.max(ridge, seen(p[0], p[1] + centreHeightMm, p[2])[1])
  let side = 0
  for (const p of HOUSE) side = Math.max(side, Math.abs(seen(p[0], p[1] + centreHeightMm, p[2])[0]))
  const c = seen(0, sphereCentreHeightMm, 0)
  const depth = Math.hypot(ex, ey - sphereCentreHeightMm, ez)
  const dome = Math.tan(Math.atan(c[1] * k) + Math.asin(Math.min(1, sphereRadiusMm / depth))) / k
  return { foot: (1 - foot) / 2, ground: (1 - ground) / 2, ridge: (1 - ridge) / 2, dome: (1 - dome) / 2, side: (aspect - side) / (2 * aspect) }
}

/** The least room at the nearest point of a detail move, over the sweep and the breath that play on it. */
export function nearestRoom(camera: string, reach = detailReach(camera)): Room {
  const rig = nearestRig(camera, reach)
  const a = MOVES.detailTravel
  const yaw = MOVES.breathYawDeg + Math.abs(MOVES.sweepYawDeg * (2 * a - 1) * Math.sin(Math.PI * a))
  const out: Room = { foot: Infinity, ground: Infinity, ridge: Infinity, dome: Infinity, side: Infinity }
  for (const y of [-yaw, 0, yaw]) {
    for (const p of [-MOVES.breathPitchDeg, 0, MOVES.breathPitchDeg]) {
      const r = roomOf(poseOfRig({ ...rig, yawDeg: rig.yawDeg + y, pitchDeg: rig.pitchDeg + p }))
      out.foot = Math.min(out.foot, r.foot)
      out.ground = Math.min(out.ground, r.ground)
      out.ridge = Math.min(out.ridge, r.ridge)
      out.dome = Math.min(out.dome, r.dome)
      out.side = Math.min(out.side, r.side)
    }
  }
  return out
}

/** The largest share of the way to a detail camera, on the grid, that leaves its `detailRoom` around the two things the move keeps in the frame. */
export function largestReach(camera: string): number {
  const steps = Math.round(1 / MOVES.detailGrid)
  const [under, over] = detailKeep(camera)
  for (let i = steps; i > 0; i--) {
    const r = nearestRoom(camera, i / steps)
    if (r[under] >= detailRoom(camera) && r[over] >= detailRoom(camera)) return i / steps
  }
  return 0
}

export function moveRig(cut: Cut, move: Move, t: number): Rig {
  const wide = rigOf(MOVES.wide)
  let rig: Rig
  let away = 0
  if (move.role === 'open') {
    if (t < move.to) rig = mixRig(rigOf(move.camera), wide, pullCurve((t - move.from) / (move.to - move.from), MOVES.pullPower))
    else {
      const v = clamp01((t - move.to) / (move.back - move.to))
      const arc = Math.sin(Math.PI * v) ** 2
      rig = { ...wide, yawDeg: wide.yawDeg + MOVES.driftYawDeg * arc, pitchDeg: wide.pitchDeg + MOVES.driftPitchDeg * arc * Math.sin(TAU * v) }
    }
  } else if (move.role === 'detail') {
    const v = clamp01((t - move.from) / (move.to - move.from))
    const a = MOVES.detailTravel
    const near = v < a ? smoother(v / a) : v > 1 - a ? smoother((1 - v) / a) : 1
    away = detailReach(move.camera) * near
    rig = mixRig(wide, rigOf(move.camera), away)
    rig.aimHeightMm -= nearestAimDropMm(move.camera) * near
    rig.yawDeg += MOVES.sweepYawDeg * (2 * v - 1) * Math.sin(Math.PI * v)
  } else if (move.role === 'close') {
    away = smoother((t - move.from) / (move.to - move.from))
    rig = mixRig(wide, rigOf(move.camera), away)
  } else if (move.role === 'plain') {
    const v = clamp01((t - move.from) / (move.to - move.from))
    rig = { ...wide, yawDeg: wide.yawDeg + MOVES.driftYawDeg * Math.sin(Math.PI * v) ** 2 }
  } else rig = { ...wide }
  rig.aimHeightMm -= aimDropAt(move, t, away)
  const breath = breathAt(cut, t)
  if (breath > 0) {
    rig.yawDeg += breath * MOVES.breathYawDeg * Math.sin((TAU * t) / MOVES.breathYawSeconds + 1.3)
    rig.pitchDeg += breath * MOVES.breathPitchDeg * Math.sin((TAU * t) / MOVES.breathPitchSeconds + 0.4)
  }
  return rig
}

export function rigGiven(given: CameraGiven, table: Record<string, CameraGiven> = {}): Rig {
  if (typeof given === 'string') {
    const names = Object.keys(table)
    const k = names.indexOf(given)
    if (k < 0) return rigOf(given)
    return rigGiven(table[given]!, Object.fromEntries(names.slice(0, k).map((n) => [n, table[n]!])))
  }
  if ('camera' in given) {
    const { camera, ...fields } = given
    return { ...rigGiven(camera, table), ...fields }
  }
  return { ...given }
}

const EASE: Record<Ease, { at: (u: number) => number; d0: number; d1: number }> = {
  linear: { at: (u) => u, d0: 1, d1: 1 },
  in: { at: (u) => u * u, d0: 0, d1: 2 },
  out: { at: (u) => 1 - (1 - u) * (1 - u), d0: 2, d1: 0 },
  inOut: { at: (u) => u * u * u * (u * (u * 6 - 15) + 10), d0: 0, d1: 0 },
  pull: { at: (u) => 1 - Math.pow(1 - u, MOVES.pullPower), d0: MOVES.pullPower, d1: 0 },
}

export const easeOf = (name: string | undefined): Ease => ((EASES as readonly string[]).includes(name ?? '') ? (name as Ease) : 'linear')

/** Before 0 and past 1 the way is carried on at the speed it has at that end, so a frame's shutter stays on the path of its own take. */
export function easeAt(name: string | undefined, u: number): number {
  const e = EASE[easeOf(name)]
  return u <= 0 ? e.d0 * u : u >= 1 ? 1 + e.d1 * (u - 1) : e.at(u)
}

interface Leg {
  from: Rig
  via: Rig | null
  to: Rig
  ease: Ease
  still: boolean
}

const numbersOf = (r: Rig): RigNumbers => ({ fovDeg: r.fovDeg, distanceMm: r.distanceMm, yawDeg: r.yawDeg, pitchDeg: r.pitchDeg, aimHeightMm: r.aimHeightMm, aimXMm: r.aimXMm ?? 0, aimZMm: r.aimZMm ?? 0, apertureMm: r.apertureMm, focusShiftMm: r.focusShiftMm })

function legRig(leg: Leg, w: number): Rig {
  if (leg.still || w === 0) return { ...leg.from }
  if (w === 1) return { ...leg.to }
  const a = numbersOf(leg.from)
  const b = numbersOf(leg.to)
  const m = leg.via ? numbersOf(leg.via) : null
  const k0 = 2 * (w - 0.5) * (w - 1)
  const k1 = -4 * w * (w - 1)
  const k2 = 2 * w * (w - 0.5)
  const mix = (x: number, y: number, z: number | null): number => (z === null ? x + (y - x) * w : x * k0 + z * k1 + y * k2)
  return {
    fovDeg: mix(a.fovDeg, b.fovDeg, m && m.fovDeg),
    distanceMm: m ? Math.exp(mix(Math.log(a.distanceMm), Math.log(b.distanceMm), Math.log(m.distanceMm))) : a.distanceMm * Math.pow(b.distanceMm / a.distanceMm, w),
    yawDeg: mix(a.yawDeg, b.yawDeg, m && m.yawDeg),
    pitchDeg: mix(a.pitchDeg, b.pitchDeg, m && m.pitchDeg),
    aimHeightMm: mix(a.aimHeightMm, b.aimHeightMm, m && m.aimHeightMm),
    apertureMm: mix(a.apertureMm, b.apertureMm, m && m.apertureMm),
    focusShiftMm: mix(a.focusShiftMm, b.focusShiftMm, m && m.focusShiftMm),
    aimXMm: mix(a.aimXMm, b.aimXMm, m && m.aimXMm),
    aimZMm: mix(a.aimZMm, b.aimZMm, m && m.aimZMm),
  }
}

/** A cut is never changed once it is built, and its takes' ids are checked to be unique before this map and `ways` are asked. */
const legs = new WeakMap<Cut, Map<string, Leg | null>>()

function legOf(cut: Cut, take: TakeSpan): Leg | null {
  let all = legs.get(cut)
  if (!all) legs.set(cut, (all = new Map()))
  const had = all.get(take.id)
  if (had !== undefined) return had
  const g = take.given
  const rig = (c: CameraGiven): Rig => rigGiven(c, cut.cameras)
  let leg: Leg | null = null
  if (g) {
    if (g.camera !== undefined) {
      const r = rig(g.camera)
      leg = { from: r, via: null, to: r, ease: 'linear', still: true }
    } else if (g.from !== undefined && g.to !== undefined) leg = { from: rig(g.from), via: g.via !== undefined ? rig(g.via) : null, to: rig(g.to), ease: easeOf(g.ease), still: false }
    else throw new Error(`take ${take.id} gives neither one camera nor a first and a last camera`)
  } else if (take.kind === 'shake') {
    const r = rigOf(MOVES.wide)
    leg = { from: r, via: null, to: r, ease: 'linear', still: true }
  }
  all.set(take.id, leg)
  return leg
}

/** With one camera of its own in the shots the camera is read by the frame; without one the film is one path on its own time, as it always was. */
export const byFrame = (cut: Cut): boolean => cut.takes.some((t) => t.given !== null)

export function takeAt(cut: Cut, frame: number): TakeSpan {
  for (const t of cut.takes) if (frame <= t.last) return t
  return cut.takes.at(-1)!
}

/** A moving take whose `to` is the camera that the next take of its shot is given to begin on goes on over the join. Read from the two cameras as the plan gives them, never from a frame. */
export function joinsNext(cut: Cut, index: number): boolean {
  const take = cut.takes[index]
  const next = cut.takes[index + 1]
  if (!take || !next || next.shot !== take.shot) return false
  const leg = legOf(cut, take)
  if (!leg || leg.still) return false
  const on = legOf(cut, next)
  if (!on) return false
  const begins = poseOfRig(on.from)
  const gap = poseGap(poseOfRig(leg.to), begins)
  if (gap === 0) return true
  if (gap > JOIN_GAP) return false
  const span = take.last - take.first
  const onward = poseOfRig(legRig(leg, span > 0 ? easeAt(leg.ease, (span + 1) / span) : 0))
  return poseGap(onward, begins) >= gap
}

const ways = new WeakMap<Cut, Map<string, number>>()

/** The frames a take's way is laid over: to its last frame, and one frame more where it joins the next take, on whose first frame it is on its `to`. */
function wayOf(cut: Cut, take: TakeSpan): number {
  let all = ways.get(cut)
  if (!all) ways.set(cut, (all = new Map()))
  let way = all.get(take.id)
  if (way === undefined) all.set(take.id, (way = take.last - take.first + (joinsNext(cut, cut.takes.findIndex((t) => t.id === take.id)) ? 1 : 0)))
  return way
}

/** The camera of the frame's own take, also at a time beside the frame, so nothing a frame is drawn with reaches across a cut. */
export function frameRig(cut: Cut, frame: number, t: number = frame / cut.fps): Rig {
  if (!byFrame(cut)) return moveRig(cut, moveAt(cut, t), t)
  const take = takeAt(cut, frame)
  const leg = legOf(cut, take)
  if (!leg) return moveRig(cut, movesOf(cut).find((m) => m.span.shot.id === take.shot)!, t)
  if (leg.still) return { ...leg.from }
  const at = frame + (t - frame / cut.fps) * cut.fps
  const span = wayOf(cut, take)
  return legRig(leg, span > 0 ? easeAt(leg.ease, (at - take.first) / span) : 0)
}

export const framePose = (cut: Cut, frame: number, t: number = frame / cut.fps): Pose => poseOfRig(frameRig(cut, frame, t))

const frameOf = (cut: Cut, t: number): number => Math.max(0, Math.min(cut.frameCount - 1, Math.floor(t * cut.fps + 1e-6)))

export function filmRig(cut: Cut, t: number): { rig: Rig; move: Move } {
  const move = moveAt(cut, t)
  return { rig: byFrame(cut) ? frameRig(cut, frameOf(cut, t), t) : moveRig(cut, move, t), move }
}

export const filmPose = (cut: Cut, t: number): Pose => poseOfRig(filmRig(cut, t).rig)

/** How far the glass and the base reach from the middle of the frame, in half heights of the frame: to either side, up and down.
 * A centred square crop ends at 1 to the side, a centred 4:3 crop at 4/3. */
export function reachOf(pose: Pose, g: GlobePose): { side: number; top: number; foot: number } {
  const ex = pose.position.x
  const ey = pose.position.y
  const ez = pose.position.z
  let fx = pose.aim.x - ex
  let fy = pose.aim.y - ey
  let fz = pose.aim.z - ez
  const fl = Math.hypot(fx, fy, fz)
  fx /= fl
  fy /= fl
  fz /= fl
  const rl = Math.hypot(fz, fx)
  const rx = -fz / rl
  const rz = fx / rl
  const ux = -rz * fy
  const uy = rz * fx - rx * fz
  const uz = rx * fy
  const k = Math.tan((pose.fovDeg * RAD) / 2)
  const cz = Math.cos(g.tiltZ)
  const sz = Math.sin(g.tiltZ)
  const cx = Math.cos(g.tiltX)
  const sx = Math.sin(g.tiltX)
  const seen = (x: number, y: number, z: number): [number, number, number] => {
    const ax = x * cz - y * sz
    const ay = x * sz + y * cz
    const wx = ax + g.x - ex
    const wy = ay * cx - z * sx + g.y - ey
    const wz = ay * sx + z * cx + g.z - ez
    return [wx * rx + wz * rz, wx * ux + wy * uy + wz * uz, wx * fx + wy * fy + wz * fz]
  }
  const c = seen(0, sphereCentreHeightMm, 0)
  const round = (off: number, depth: number): number => Math.asin(Math.min(1, sphereRadiusMm / Math.hypot(off, depth)))
  let side = Math.tan(Math.abs(Math.atan2(c[0], c[2])) + round(c[0], c[2])) / k
  let top = Math.tan(Math.atan2(c[1], c[2]) + round(c[1], c[2])) / k
  let foot = Math.tan(round(c[1], c[2]) - Math.atan2(c[1], c[2])) / k
  const half = config.globe.baseDiameterMm / 2
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU
    for (const y of [0, config.globe.baseHeightMm]) {
      const b = seen(Math.cos(a) * half, y, Math.sin(a) * half)
      side = Math.max(side, Math.abs(b[0] / b[2]) / k)
      top = Math.max(top, b[1] / b[2] / k)
      foot = Math.max(foot, -b[1] / b[2] / k)
    }
  }
  return { side, top, foot }
}

let cardDistance: number | null = null

/** The card is cropped to a centred 4:3 or to a centred square, so the loop's camera is the config's camera moved back along its own axis,
 * by the least that keeps the glass and the base inside the square, and inside the frame, on every frame of the loop's shake.
 * It stands there for the whole loop: the first frame is the card's still. */
export function loopDistanceMm(): number {
  if (cardDistance !== null) return cardDistance
  const rig = rigOf(config.deliver.cardLoop.camera)
  const path = makeShake('loop')
  const fps = config.film.fps
  const shaken: GlobePose[] = []
  for (let i = 0; i < Math.round(barSeconds * fps); i++) shaken.push(path.poseAt(i / fps / beatSeconds))
  const drift = [-1, 1].flatMap((y) => [-1, 1].map((p) => [y * MOVES.loopYawDeg, p * MOVES.loopPitchDeg] as const))
  const most = (distanceMm: number): number => {
    const at = { ...rig, distanceMm }
    const locked = poseOfRig(at)
    let m = 0
    const add = (pose: Pose, g: GlobePose): void => {
      const r = reachOf(pose, g)
      m = Math.max(m, r.side, r.top, r.foot)
    }
    add(locked, REST_POSE)
    for (const g of shaken) add(locked, g)
    for (const [y, p] of drift) add(poseOfRig({ ...at, yawDeg: at.yawDeg + y, pitchDeg: at.pitchDeg + p }), REST_POSE)
    return m
  }
  const room = 1 - MOVES.loopCropMargin
  let d = rig.distanceMm
  for (let i = 0; i < 12; i++) {
    const m = most(d)
    if (m <= room) break
    d *= m / room
  }
  cardDistance = d
  return d
}

export function loopRig(t: number): Rig {
  const c = config.deliver.cardLoop
  const period = c.seconds
  const u = ((t % period) + period) % period
  const rig = rigOf(c.camera)
  rig.distanceMm = loopDistanceMm()
  const s0 = c.shakeStartSeconds
  const s1 = s0 + barSeconds
  const env = u < s0 ? smoother((s0 - u) / Math.min(beatSeconds, s0)) : u < s1 ? 0 : smoother((u - s1) / Math.min(2 * beatSeconds, period - s1))
  if (env > 0) {
    rig.yawDeg += env * MOVES.loopYawDeg * Math.sin((TAU * u) / period + 0.6)
    rig.pitchDeg += env * MOVES.loopPitchDeg * Math.sin((2 * TAU * u) / period + 1.9)
  }
  return rig
}

export const loopPose = (t: number): Pose => poseOfRig(loopRig(t))

export const cameraNumbers = (p: Pose): number[] => [p.position.x, p.position.y, p.position.z, p.aim.x, p.aim.y, p.aim.z, p.fovDeg]

/** What the cut list says of the loop's camera: how far it stands, its numbers on the first frame, and why it is not the config's as given. */
export function loopCamera(): { distanceMm: number; numbers: number[]; fit: string } {
  const given = rigOf(config.deliver.cardLoop.camera).distanceMm
  const stood = loopDistanceMm()
  return {
    distanceMm: Math.round(stood * 10) / 10,
    numbers: cameraNumbers(loopPose(0)).map((v) => Math.round(v * 1000) / 1000),
    fit: stood > given ? `moved back from ${Math.round(given * 10) / 10} mm along its own axis, so the glass and the base stay inside the centred square crop of the card through the shake` : 'as the config gives it',
  }
}

export interface ShotNote {
  shot: string
  kind: string
  role: Role
  lens: string
  move: string
  focus: string
  start: string
  end: string
  keys: { frame: number; what: string }[]
}

const n1 = (v: number): string => String(Math.round(v * 10) / 10)

const offWords = (r: Rig): string => ((r.aimXMm ?? 0) !== 0 || (r.aimZMm ?? 0) !== 0 ? ` and off it by ${n1(r.aimXMm ?? 0)} mm to the right and ${n1(r.aimZMm ?? 0)} mm to the front` : '')

function framing(r: Rig): string {
  const h = 2 * r.distanceMm * Math.tan((r.fovDeg * Math.PI) / 360)
  return `${n1(r.distanceMm)} mm from a point ${n1(r.aimHeightMm)} mm up the axis${offWords(r)}, yaw ${n1(r.yawDeg)}, pitch ${n1(r.pitchDeg)}, the frame ${n1(h)} mm tall there, the globe and base ${Math.round((globeTopMm / h) * 100)} percent of that height`
}

const lensWords = (r: Rig): string => `field of view ${n1(r.fovDeg)} degrees, aperture ${n1(r.apertureMm)} mm`
const focusWords = (r: Rig): string => `${n1(r.distanceMm + r.focusShiftMm)} mm from the lens, ${n1(Math.abs(r.focusShiftMm))} mm ${r.focusShiftMm > 0 ? 'behind' : 'in front of'} the aim point`

function takeKeyFrames(cut: Cut, t: TakeSpan): { frame: number; what: string }[] {
  const leg = legOf(cut, t)
  const keys = [{ frame: t.first, what: 'first frame' }]
  if (leg?.via && t.last - t.first > 1) {
    const way = wayOf(cut, t)
    let best = t.first
    for (let f = t.first; f <= t.last; f++) if (Math.abs(easeAt(leg.ease, (f - t.first) / way) - 0.5) < Math.abs(easeAt(leg.ease, (best - t.first) / way) - 0.5)) best = f
    keys.push({ frame: best, what: 'the middle camera' })
  }
  if (t.last > t.first) keys.push({ frame: t.last, what: 'last frame' })
  return keys
}

const takeWords = (cut: Cut, t: TakeSpan): string => {
  const leg = legOf(cut, t)
  const how = !leg || leg.still ? 'stands still' : `moves${leg.via ? ' through a middle camera' : ''}, ${leg.ease}`
  return `${t.id}, ${t.beats} ${t.beats === 1 ? 'beat' : 'beats'}, ${how}${t.shows ? `: ${t.shows}` : ''}`
}

function takesNote(cut: Cut, m: Move): ShotNote {
  const s = m.span
  const takes = cut.takes.filter((t) => t.shot === s.shot.id)
  const a = frameRig(cut, s.first)
  const b = frameRig(cut, s.last)
  const cutInto = `Cut into ${takes.length} ${takes.length === 1 ? 'take' : 'takes'}, each with a camera of its own, and a hard cut where the camera of one does not go on into the next.`
  const move = `${m.role === 'globes' ? `Several globes in one picture${takes.length === 1 ? ', one camera.' : `. ${cutInto}`}` : cutInto} ${takes.map((t) => takeWords(cut, t)).join('. ')}.`
  return {
    shot: s.shot.id,
    kind: s.shot.kind,
    role: m.role,
    lens: `${lensWords(a)} on the first frame; ${lensWords(b)} on the last`,
    move,
    focus: `${focusWords(a)}; on the last frame ${focusWords(b)}`,
    start: framing(a),
    end: framing(b),
    keys: takes.flatMap((t) => takeKeyFrames(cut, t).map((k) => ({ frame: k.frame, what: takes.length > 1 ? `take ${t.id}: ${k.what}` : k.what }))),
  }
}

export function shotNotes(cut: Cut): ShotNote[] {
  const fps = cut.fps
  const frame = (t: number) => Math.round(t * fps)
  const drop = `lowers its aim by up to ${n1(MOVES.holdAimDropMm)} mm`
  return movesOf(cut).map((m): ShotNote => {
    if (m.role === 'takes' || m.role === 'globes') return takesNote(cut, m)
    const s = m.span
    const a = frameRig(cut, s.first)
    const b = frameRig(cut, s.last)
    const given = s.shot.kind === 'shake' ? s.shot.camera : undefined
    const locked = given === undefined ? MOVES.wide : typeof given === 'string' ? given : 'the camera it was given'
    const keys: { frame: number; what: string }[] = [{ frame: s.first, what: 'first frame' }]
    let move = ''
    let lens = lensWords(a)
    let focus = focusWords(a)
    if (m.role === 'open') {
      keys.push({ frame: frame(config.film.hookSeconds), what: 'film.hookSeconds: the pull back is plain' })
      keys.push({ frame: frame(config.film.revealBySeconds), what: 'film.revealBySeconds: the edge of the glass is in frame' })
      keys.push({ frame: frame(m.to), what: `the ${MOVES.wide} camera reached` })
      keys.push({ frame: frame((m.to + m.back) / 2), what: 'the widest point of the drift' })
      keys.push({ frame: frame(m.back), what: `back at ${MOVES.wide}, ${MOVES.backBeats} beat before the shake` })
      move = `Starts on the ${m.camera} camera already moving and pulls back to ${MOVES.wide} over the first ${MOVES.pullBars} bars, fast at first and easing to nothing. Then an arc of ${n1(MOVES.driftYawDeg)} degrees to one side and back, which ${drop} and gives it back.`
      lens = `${lensWords(a)}, opening to ${n1(rigOf(MOVES.wide).apertureMm)} mm at ${MOVES.wide}`
      focus = `${focusWords(a)}; at ${MOVES.wide} ${focusWords(rigOf(MOVES.wide))}`
    } else if (m.role === 'detail') {
      const span = m.to - m.from
      const reach = detailReach(m.camera)
      const near = nearestRig(m.camera)
      const there = reach < 1 ? `the nearest point to ${m.camera}` : m.camera
      keys.push({ frame: frame(m.from), what: `the move toward ${m.camera} begins` })
      keys.push({ frame: frame(m.from + span * MOVES.detailTravel), what: reach < 1 ? `the nearest point to the ${m.camera} camera` : `the ${m.camera} camera reached` })
      keys.push({ frame: frame(m.from + span * (1 - MOVES.detailTravel)), what: `leaving ${there}` })
      keys.push({ frame: frame(m.back), what: `back at ${MOVES.wide}, ${MOVES.backBeats} beat before the shake` })
      const way = reach < 1 ? `one slow move toward the ${m.camera} camera and back, ${Math.round(reach * 100)} percent of the way, so the ${detailKeep(m.camera).some((k) => k === 'ridge' || k === 'ground') ? 'miniature' : 'globe'} stays in the frame` : `one slow move to the ${m.camera} camera and back`
      move = `Starts on ${MOVES.wide} and ${drop} as the globe settles, then ${way}, with a sweep of ${n1(MOVES.sweepYawDeg)} degrees across it so the camera never rests there.`
      lens = `${lensWords(a)} at ${MOVES.wide}; ${lensWords(near)} at ${there}`
      focus = `${focusWords(a)}; at ${there} ${focusWords(near)}`
    } else if (m.role === 'close') {
      keys.push({ frame: frame(m.from), what: `the push toward ${m.camera} begins` })
      keys.push({ frame: frame(m.to), what: `the ${m.camera} camera reached, held to the end` })
      move = `Starts on ${MOVES.wide} and ${drop} over the first bar, then one unbroken push from ${MOVES.wide} to the ${m.camera} camera, which is held for the last bar. The last frame is the camera of frame 0.`
      lens = `${lensWords(a)}, closing to ${n1(rigOf(m.camera).apertureMm)} mm at ${m.camera}`
      focus = `${focusWords(a)}; at ${m.camera} ${focusWords(rigOf(m.camera))}`
    } else if (m.role === 'shake') {
      keys.push({ frame: frame(m.end), what: 'the landing, the first frame of the next shot' })
      move = `Locked at ${locked} on every frame, with no ease in. Only the globe moves.`
      focus = `${focusWords(a)}: it stays where ${locked} holds it, on the glass, and does not follow the globe`
    } else {
      keys.push({ frame: frame(m.back), what: `back at ${MOVES.wide}` })
      move = `An arc of ${n1(MOVES.driftYawDeg)} degrees to one side and back.`
    }
    keys.push({ frame: s.last, what: 'last frame' })
    const seen = new Set<number>()
    return { shot: s.shot.id, kind: s.shot.kind, role: m.role, lens, move, focus, start: framing(a), end: framing(b), keys: keys.filter((k) => k.frame >= s.first && k.frame <= s.last + 1 && !seen.has(k.frame) && !!seen.add(k.frame)).sort((x, y) => x.frame - y.frame) }
  })
}

const keyOf = (cut: Cut, frame: number, shot: string, what: string, take?: string): CameraKey => {
  const pose = framePose(cut, frame)
  return { frame, shot, ...(take ? { take } : {}), what, camera: cameraNumbers(pose).map((v) => Math.round(v * 1000) / 1000), focusMm: Math.round(pose.focusMm * 10) / 10, apertureMm: Math.round(pose.apertureMm * 100) / 100 }
}

export function cameraKeys(cut: Cut): CameraKey[] {
  const out: CameraKey[] = []
  const notes = shotNotes(cut)
  if (byFrame(cut)) {
    for (const t of cut.takes) {
      if (legOf(cut, t)) for (const k of takeKeyFrames(cut, t)) out.push(keyOf(cut, k.frame, t.shot, k.what, t.id !== t.shot ? t.id : undefined))
      else for (const k of notes.find((n) => n.shot === t.shot)?.keys ?? []) if (k.frame >= t.first && k.frame <= t.last) out.push(keyOf(cut, k.frame, t.shot, k.what))
    }
    return out
  }
  for (const note of notes) {
    for (const k of note.keys) {
      if (k.frame > cut.frameCount - 1 || out.some((o) => o.frame === k.frame)) continue
      out.push(keyOf(cut, k.frame, note.shot, k.what))
    }
  }
  return out.sort((a, b) => a.frame - b.frame)
}

export function poseGap(a: Pose, b: Pose): number {
  const x = cameraNumbers(a)
  const y = cameraNumbers(b)
  return Math.max(...x.map((v, i) => Math.abs(v - y[i]!)))
}

/** Under this, in mm and degrees, the camera of one take goes on into the next and there is no cut between them. */
export const JOIN_GAP = 1e-3

/** A take that begins where the one before would be one frame on is joined to it, not cut. Between the one globe and several the picture always cuts. */
export function cutsIn(cut: Cut, index: number): boolean {
  const take = cut.takes[index]
  const before = cut.takes[index - 1]
  if (!take || !before) return false
  if ((take.kind === 'globes' || before.kind === 'globes') && take.shot !== before.shot) return true
  const first = framePose(cut, take.first)
  return Math.min(poseGap(framePose(cut, before.last), first), poseGap(framePose(cut, before.last, take.first / cut.fps), first)) > JOIN_GAP
}

export function takeCameras(cut: Cut): TakeCamera[] {
  const keys = cameraKeys(cut)
  return cut.takes.map((t, i): TakeCamera => {
    const leg = legOf(cut, t)
    return {
      id: t.id,
      cut: cutsIn(cut, i),
      ...(joinsNext(cut, i) ? { goesOnOverJoin: true as const } : {}),
      ease: leg && !leg.still ? leg.ease : null,
      cameras: leg && t.given ? { from: numbersOf(leg.from), ...(leg.via ? { via: numbersOf(leg.via) } : {}), to: numbersOf(leg.to) } : null,
      keys: keys.filter((k) => k.frame >= t.first && k.frame <= t.last),
    }
  })
}

/** What differs between two cameras by more than JOIN_GAP, each with how far: the lens too, which poseGap does not take. */
export function rigGaps(a: Rig, b: Rig): string[] {
  const x = cameraNumbers(poseOfRig(a))
  const y = cameraNumbers(poseOfRig(b))
  const gap = (from: number, to: number): number => Math.max(...x.slice(from, to).map((v, i) => Math.abs(v - y[from + i]!)))
  const all: [string, number, string][] = [
    ['the place of the lens', gap(0, 3), 'mm'],
    ['the aim point', gap(3, 6), 'mm'],
    ['the field of view', gap(6, 7), 'degrees'],
    ['the aperture', Math.abs(a.apertureMm - b.apertureMm), 'mm'],
    ['the focus shift', Math.abs(a.focusShiftMm - b.focusShiftMm), 'mm'],
  ]
  return all.filter(([, g]) => g > JOIN_GAP).map(([what, g, unit]) => `${what} differs by ${Number(g.toPrecision(3))} ${unit}`)
}

export function cutProblems(cut: Cut): string[] {
  const out: string[] = []
  const fps = cut.fps
  if (poseGap(framePose(cut, 0), poseById(MOVES.close)) > 1e-6) out.push(`frame 0 is not drawn from the ${MOVES.close} camera`)
  const reveal = Math.round(config.film.revealBySeconds * fps)
  const d = (i: number): number => frameRig(cut, i).distanceMm
  if (reveal > takeAt(cut, 0).last) out.push(`the first take is over before film.revealBySeconds (${config.film.revealBySeconds} s), so the pull back is cut before the edge of the glass is in the picture`)
  else {
    for (let i = 1; i <= reveal; i++) {
      if (d(i) > d(i - 1)) continue
      out.push(i === 1 ? 'the camera is not pulling back on frame 0' : `the pull back stops at frame ${i}, before film.revealBySeconds (${config.film.revealBySeconds} s)`)
      break
    }
    const hd = config.formats.hd
    if (!(reachOf(framePose(cut, reveal), REST_POSE).side * 1.15 < hd.width / hd.height)) out.push(`the edge of the glass is not in the picture at film.revealBySeconds (${config.film.revealBySeconds} s)`)
  }
  for (const t of cut.takes) {
    for (const f of [t.first, Math.round((t.first + t.last) / 2), t.last]) {
      const r = frameRig(cut, f)
      if (!(r.fovDeg > 0 && r.fovDeg < 180 && r.distanceMm > 0 && Math.abs(r.pitchDeg) < 90 && r.apertureMm >= 0)) {
        out.push(`take ${t.id} has a camera at frame ${f} that cannot be drawn: field of view ${n1(r.fovDeg)}, distance ${n1(r.distanceMm)} mm, pitch ${n1(r.pitchDeg)}`)
        break
      }
    }
    for (let f = t.first; f <= t.last; f++) {
      const r = frameRig(cut, f)
      if (r.distanceMm + r.focusShiftMm > 0) continue
      out.push(`take ${t.id} puts the focus at or behind the lens at frame ${f}: the distance (${n1(r.distanceMm)} mm) plus the focus shift (${n1(r.focusShiftMm)} mm) is not above zero`)
      break
    }
  }
  cut.takes.forEach((t, i) => {
    const before = cut.takes[i - 1]
    if (!before || before.kind !== 'shake' || t.kind === 'globes') return
    const off = rigGaps(frameRig(cut, before.last), frameRig(cut, t.first))
    if (off.length) out.push(`take ${t.id} begins on another camera than the one shake ${before.id} is locked on (${off.join(', ')}): the frame after a landing is drawn from the shake's camera, and a cut away comes on a later beat`)
  })
  return out
}
