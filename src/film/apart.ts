import * as THREE from 'three'
import { config } from '../config'
import { sphereCentreHeightMm, sphereRadiusMm } from '../scene/framing'
import type { GlobePose } from '../shake/table'
import type { Cut } from './cut'
import { SHUTTER_READ, shotPoses, type PosedGlobe } from './globetime'

// Each globe is drawn by itself and laid over the others by its depth, which holds only for bodies that stand apart.
// The engine gives what hangs from a base's rim 4 mm past its width (SPREAD.baseMarginMm), so 10 mm leaves two such bases 2 mm.
export const APART_MM = 10

const BASE_RADIUS_MM = config.globe.baseDiameterMm / 2
const BASE_HEIGHT_MM = config.globe.baseHeightMm

export interface Body {
  foot: THREE.Vector3
  top: THREE.Vector3
  ball: THREE.Vector3
}

const euler = new THREE.Euler()

export function bodyOf(at: readonly [number, number], g: GlobePose): Body {
  const axis = new THREE.Vector3(0, 1, 0).applyEuler(euler.set(g.tiltX, g.twist ?? 0, g.tiltZ, 'XZY'))
  const foot = new THREE.Vector3(at[0] + g.x, g.y, at[1] + g.z)
  return { foot, top: foot.clone().addScaledVector(axis, BASE_HEIGHT_MM), ball: foot.clone().addScaledVector(axis, sphereCentreHeightMm) }
}

const d1 = new THREE.Vector3()
const d2 = new THREE.Vector3()
const r = new THREE.Vector3()
const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v)

function axesApart(a: Body, b: Body): number {
  d1.subVectors(a.top, a.foot)
  d2.subVectors(b.top, b.foot)
  r.subVectors(a.foot, b.foot)
  const [aa, ee, bb, cc, ff] = [d1.dot(d1), d2.dot(d2), d1.dot(d2), d1.dot(r), d2.dot(r)]
  const span = aa * ee - bb * bb
  let s = span > 1e-9 ? clamp01((bb * ff - cc * ee) / span) : 0
  let t = (bb * s + ff) / ee
  if (t < 0 || t > 1) {
    t = clamp01(t)
    s = clamp01((bb * t - cc) / aa)
  }
  return r.addScaledVector(d1, s).addScaledVector(d2, -t).length()
}

function toBase(ball: THREE.Vector3, b: Body): number {
  d1.subVectors(b.top, b.foot).divideScalar(BASE_HEIGHT_MM)
  r.subVectors(ball, b.foot)
  const up = r.dot(d1)
  const out = Math.sqrt(Math.max(0, r.dot(r) - up * up))
  return Math.hypot(Math.max(0, out - BASE_RADIUS_MM), Math.max(0, -up, up - BASE_HEIGHT_MM))
}

export type Parts = 'ball to ball' | 'ball to base' | 'base to ball' | 'base to base'

// A base is taken as all within its radius of its axis, a little more than it is at its ends: the room said is never more than there is.
export function roomMm(a: Body, b: Body): { mm: number; parts: Parts } {
  const all: [number, Parts][] = [
    [a.ball.distanceTo(b.ball) - 2 * sphereRadiusMm, 'ball to ball'],
    [toBase(a.ball, b) - sphereRadiusMm, 'ball to base'],
    [toBase(b.ball, a) - sphereRadiusMm, 'base to ball'],
    [axesApart(a, b) - 2 * BASE_RADIUS_MM, 'base to base'],
  ]
  let least = all[0]!
  for (const one of all) if (!(one[0] >= least[0])) least = one
  return { mm: least[0], parts: least[1] }
}

export interface Gap {
  a: string
  b: string
  mm: number
  parts: Parts
  frame: number
  /** The first frame with less than the room two globes keep, -1 where there is none. */
  from: number
}

export function leastGaps(frames: { first: number; last: number }, globes: readonly PosedGlobe[]): Gap[] {
  const gaps: Gap[] = []
  for (let a = 0; a < globes.length; a++) for (let b = a + 1; b < globes.length; b++) gaps.push({ a: globes[a]!.id, b: globes[b]!.id, mm: Infinity, parts: 'ball to ball', frame: frames.first, from: -1 })
  for (let f = frames.first; f <= frames.last; f++) {
    for (const u of SHUTTER_READ) {
      const bodies = globes.map((g) => bodyOf(g.at, g.pose(f, u)))
      let k = 0
      for (let a = 0; a < globes.length; a++) {
        for (let b = a + 1; b < globes.length; b++) {
          const w = gaps[k++]!
          const now = roomMm(bodies[a]!, bodies[b]!)
          if (!(now.mm >= APART_MM) && w.from < 0) w.from = f
          if (Number.isNaN(w.mm) || now.mm >= w.mm) continue
          w.mm = now.mm
          w.parts = now.parts
          w.frame = f
        }
      }
    }
  }
  return gaps
}

const under = (mm: number): number => {
  for (let k = 1; k <= 6; k++) {
    const v = Number(mm.toFixed(k))
    if (v < APART_MM && v > 0) return v
  }
  return mm
}

export function apartProblems(shot: string, frames: { first: number; last: number }, globes: readonly PosedGlobe[]): string[] {
  const kept = `two globes of one picture keep ${APART_MM} mm of room between them, ball and base, at every frame, at rest and shaken`
  return leastGaps(frames, globes).flatMap((w) => {
    if (w.from < 0) return []
    if (!Number.isFinite(w.mm)) return [`${shot}: globes ${w.a} and ${w.b} have no room between them that is a number at frame ${w.from}; ${kept}`]
    const of = w.parts === 'ball to base' ? `the ball of ${w.a} to the base of ${w.b}` : w.parts === 'base to ball' ? `the base of ${w.a} to the ball of ${w.b}` : w.parts
    const inside = Number((-w.mm).toFixed(1))
    const how = w.mm > 0 ? `come within ${under(w.mm)} mm of one another` : inside > 0 ? `stand ${inside} mm inside one another` : 'touch'
    return [`${shot}: globes ${w.a} and ${w.b} ${how} at frame ${w.frame}, ${of}${w.from !== w.frame ? `, and are too near from frame ${w.from}` : ''}; ${kept}`]
  })
}

export const cutGaps = (cut: Cut): { shot: string; gaps: Gap[] }[] => cut.globes.map((shot) => ({ shot: shot.shot, gaps: leastGaps(shot, shotPoses(cut, shot)) }))

export const cutApart = (cut: Cut): string[] => cut.globes.flatMap((shot) => apartProblems(shot.shot, shot, shotPoses(cut, shot)))
