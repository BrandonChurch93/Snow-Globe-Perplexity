import * as THREE from 'three'
import { config } from '../config'
import { NEAR_MM } from '../scene/cameras'
import { sphereCentreHeightMm, sphereRadiusMm } from '../scene/framing'
import type { GlobePose } from '../shake/table'
import type { Cut } from './cut'
import { shotTimeline } from './globetime'
import { globePoseAt, prerollSeconds } from './timeline'

type V3 = readonly [number, number, number]

// A globe is laid into the picture by its offset over its depth before the lens, which has no value at the lens's plane.
// With 60 mm of room a ball's outline on the camera's axis is a tenth wider than the disc it is laid by, under half the narrowest join.
export const NEAR_ROOM_MM = 60
export const NEAREST_MM = NEAR_MM + NEAR_ROOM_MM

const SHUTTER = [0, 0.5, 1] as const

const BASE_RADIUS_MM = config.globe.baseDiameterMm / 2
const euler = new THREE.Euler()
const axis = new THREE.Vector3()

/** Mm before the lens's plane along the camera's axis, under 0 behind it: the ball, the base and their image in the table. */
export function leastDepthMm(eye: V3, aim: V3, at: readonly [number, number], g: GlobePose): number {
  const l = Math.hypot(aim[0] - eye[0], aim[1] - eye[1], aim[2] - eye[2])
  const f = [(aim[0] - eye[0]) / l, (aim[1] - eye[1]) / l, (aim[2] - eye[2]) / l] as const
  axis.set(0, 1, 0).applyEuler(euler.set(g.tiltX, g.twist ?? 0, g.tiltZ, 'XZY'))
  const foot = [at[0] + g.x, g.y, at[1] + g.z] as const
  const seen = (eyeY: number, fy: number): number => {
    const depth = (up: number): number => (foot[0] + axis.x * up - eye[0]) * f[0] + (foot[1] + axis.y * up - eyeY) * fy + (foot[2] + axis.z * up - eye[2]) * f[2]
    const along = axis.x * f[0] + axis.y * fy + axis.z * f[2]
    const rim = BASE_RADIUS_MM * Math.sqrt(Math.max(0, 1 - along * along))
    return Math.min(depth(sphereCentreHeightMm) - sphereRadiusMm, depth(0) - rim, depth(config.globe.baseHeightMm) - rim)
  }
  return Math.min(seen(eye[1], f[1]), seen(-eye[1], -f[1]))
}

export interface NearGlobe {
  id: string
  at: readonly [number, number]
  pose: (frame: number, share: number) => GlobePose
}

export interface NearFrames {
  first: number
  last: number
  name?: (frame: number) => string
}

const under = (mm: number): number => {
  for (let k = 1; k <= 6; k++) if (Number(mm.toFixed(k)) < NEAREST_MM) return Number(mm.toFixed(k))
  return mm
}

/** One line for each globe that is too near, read as each frame's shutter opens, in its middle and as it closes. */
export function nearProblems(shot: string, frames: NearFrames, globes: readonly NearGlobe[], camera: (frame: number, share: number) => { position: V3; aim: V3 }): string[] {
  const name = frames.name ?? ((f: number) => `frame ${f}`)
  const worst = globes.map(() => ({ depth: Infinity, frame: frames.first, from: -1 }))
  for (let f = frames.first; f <= frames.last; f++) {
    for (const u of SHUTTER) {
      const c = camera(f, u)
      globes.forEach((g, k) => {
        const w = worst[k]!
        const d = leastDepthMm(c.position, c.aim, g.at, g.pose(f, u))
        if (!(d >= NEAREST_MM) && w.from < 0) w.from = f
        if (Number.isNaN(w.depth) || d >= w.depth) return
        w.depth = d
        w.frame = f
      })
    }
  }
  const kept = `a globe of a picture of several globes, its ball, its base and their image in the table, stays ${NEAREST_MM} mm before that plane: the camera's near plane at ${NEAR_MM} mm and ${NEAR_ROOM_MM} mm of room`
  return globes.flatMap((g, k) => {
    const w = worst[k]!
    if (w.from < 0) return []
    const where = !Number.isFinite(w.depth) ? `has no depth before the lens's plane that is a number at ${name(w.from)}` : `${w.depth < 0 ? `reaches ${Number((-w.depth).toFixed(1))} mm behind the lens's plane` : `comes within ${under(w.depth)} mm of the lens's plane`} at ${name(w.frame)}`
    return [`${shot}: globe ${g.id} ${where}${Number.isFinite(w.depth) && w.from !== w.frame ? `, and is too near from ${name(w.from)}` : ''}; ${kept}`]
  })
}

export function cutNear(cut: Cut, cameraAt: (frame: number, sec: number) => { position: THREE.Vector3; aim: THREE.Vector3 }): string[] {
  const shutter = config.film.shutterDegrees / 360 / config.film.fps
  return cut.globes.flatMap((shot) => {
    const globes = shot.globes.map((g) => {
      const tl = shotTimeline(cut, shot, g)
      return { id: g.id, at: [g.xMm, g.zMm] as const, pose: (f: number, u: number): GlobePose => globePoseAt(tl, prerollSeconds + (f - shot.first) / cut.fps + u * shutter) }
    })
    return nearProblems(shot.shot, shot, globes, (f, u) => {
      const p = cameraAt(f, f / cut.fps + u * shutter)
      return { position: [p.position.x, p.position.y, p.position.z], aim: [p.aim.x, p.aim.y, p.aim.z] }
    })
  })
}
