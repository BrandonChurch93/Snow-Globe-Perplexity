import * as THREE from 'three'
import { config } from '../config'
import type { Moment } from '../core/stage'
import { globePoseAt, prerollSeconds, stateSeconds, stillTimeline, type ShakeEvent, type Timeline } from '../film/timeline'
import type { Pose } from '../scene/cameras'
import { setGlobePlace, setRoomKit } from '../scene/place'
import { kitOf } from '../seasons'
import { makeShake, type GlobePose } from '../shake/table'

/**
 * One globe of a picture that holds several (order 450, a trial). The stage draws one globe on its own axis, so each
 * globe of such a picture is drawn by itself: the camera of the whole picture is moved against the globe's place on the
 * table without being turned, and the room is moved with it (src/scene/place.ts). The pictures are laid together by the
 * tool (tools/globes.mjs). Nothing here is reached by a still, a film frame or a loop frame of one globe.
 */

/** The one camera of the whole picture, in the room's millimetres: where it stands, where it looks, its lens. */
export interface PlacedCamera {
  position: [number, number, number]
  aim: [number, number, number]
  fovDeg: number
  focusMm: number
  apertureMm: number
}

export interface PlacedStill {
  season: string
  state: string
  /** The globe's place on the table, mm: across, and toward the hero camera. */
  at: [number, number]
  camera: PlacedCamera
  tier: string
  /** The grain's and the shader's count: one number for every globe of one picture. */
  salt?: number
  /** The season whose room (wall, table tint, mirrored lights) every globe of the picture stands in; without it each stands in its own. */
  room?: string
  /** With a room: `room` has its lamps too; `own`, and left out, each globe has its own season's lamps on the room's wall. */
  lamps?: 'own' | 'room'
}

/**
 * A globe's own small timeline: it rests in `from` (shaken into it and left `states.restSeconds`, as a film begins), and
 * `holdSeconds` later it is shaken into `to` over one bar. With no `to` it rests on. `shake` names the path, as a film's
 * shot does; a globe that names none has the path of its own change.
 */
export interface PlacedTake {
  from: string
  to?: string
  holdSeconds: number
  shake?: string
}

export interface PlacedFrame {
  take: PlacedTake
  /** The frame of the take at `film.fps`, counted from the take's start. */
  frame: number
  at: [number, number]
  camera: PlacedCamera
  /** The camera as the shutter closes, where it moves; the camera stands still without it. */
  cameraEnd?: PlacedCamera
  tier: string
  salt?: number
  room?: string
  lamps?: 'own' | 'room'
}

export interface PlacedShots {
  still(spec: PlacedStill): Promise<void>
  frame(spec: PlacedFrame): Promise<{ season: string; beat: number | null; sinceLanding: number; globe: { heightMm: number; tiltDeg: number[] } }>
}

type At = (t: number, seed: number) => Promise<Moment>

export interface PlacedDeps {
  ready: Promise<void>
  along(tl: Timeline): At
  picture(at: At, timeSec: number, shutterSec: number, pose: (t: number) => Pose, samples: number, salt: number, travel?: unknown): Promise<void>
  shot(tier: string, from: number, globe: (sec: number) => GlobePose, pose: (sec: number) => Pose): { samples: number; travelPx: number; travel?: unknown }
  shutter: number
  setTier(tier: string): void
}

const DEG = 180 / Math.PI

function poseOf(c: PlacedCamera, at: [number, number]): Pose {
  return {
    position: new THREE.Vector3(c.position[0] - at[0], c.position[1], c.position[2] - at[1]),
    aim: new THREE.Vector3(c.aim[0] - at[0], c.aim[1], c.aim[2] - at[1]),
    fovDeg: c.fovDeg,
    focusMm: c.focusMm,
    apertureMm: c.apertureMm,
  }
}

function mix(a: Pose, b: Pose, t: number): Pose {
  return {
    position: a.position.clone().lerp(b.position, t),
    aim: a.aim.clone().lerp(b.aim, t),
    fovDeg: a.fovDeg + (b.fovDeg - a.fovDeg) * t,
    focusMm: a.focusMm + (b.focusMm - a.focusMm) * t,
    apertureMm: a.apertureMm + (b.apertureMm - a.apertureMm) * t,
  }
}

const takes = new Map<string, Timeline>()

export function takeTimeline(take: PlacedTake): Timeline {
  const id = `globes-${take.from}-${take.to ?? 'rest'}-${Math.round(take.holdSeconds * 1000)}-${take.shake ?? 'own'}`
  let tl = takes.get(id)
  if (!tl) {
    const events: ShakeEvent[] = [{ id: 'preroll', startSec: 0, from: take.from, to: take.from, path: makeShake('preroll') }]
    if (take.to) events.push({ id, startSec: prerollSeconds + take.holdSeconds, from: take.from, to: take.to, path: makeShake(take.shake ?? `globes-${take.from}-${take.to}`) })
    takes.set(id, (tl = { id, startSeason: take.from, events }))
  }
  return tl
}

export function placedShots(deps: PlacedDeps): PlacedShots {
  const stills = new Map<string, Timeline>()
  const stillTl = (season: string): Timeline => {
    let t = stills.get(season)
    if (!t) stills.set(season, (t = stillTimeline(season)))
    return t
  }
  const season = (name: string): void => {
    if (!config.seasons.includes(name)) throw new Error(`no such season: ${name}`)
  }
  /** The picture with the room moved for the globe's place, and the room back where it stands whatever became of the picture. */
  const placed = async (at: [number, number], room: string | undefined, lamps: string | undefined, draw: () => Promise<void>): Promise<void> => {
    if (room !== undefined) season(room)
    setGlobePlace(at[0], at[1])
    setRoomKit(room === undefined ? null : kitOf(room), lamps === 'room')
    try {
      await draw()
    } finally {
      setGlobePlace(0, 0)
      setRoomKit(null)
    }
  }
  return {
    async still(spec) {
      await deps.ready
      season(spec.season)
      deps.setTier(spec.tier)
      const pose = poseOf(spec.camera, spec.at)
      const tl = stillTl(spec.season)
      const t = stateSeconds(spec.state)
      const f = deps.shot(spec.tier, t, (sec) => globePoseAt(tl, sec), () => pose)
      await placed(spec.at, spec.room, spec.lamps, () => deps.picture(deps.along(tl), t, spec.state === 'landed' ? deps.shutter : 0, () => pose, f.samples, spec.salt ?? 0))
    },
    async frame(spec) {
      await deps.ready
      season(spec.take.from)
      if (spec.take.to) season(spec.take.to)
      deps.setTier(spec.tier)
      const tl = takeTimeline(spec.take)
      const t = prerollSeconds + spec.frame / config.film.fps
      const open = poseOf(spec.camera, spec.at)
      const close = spec.cameraEnd ? poseOf(spec.cameraEnd, spec.at) : null
      const pose = (sec: number): Pose => (close ? mix(open, close, Math.min(1, Math.max(0, (sec - t) / deps.shutter))) : open)
      const globe = (sec: number): GlobePose => globePoseAt(tl, sec)
      const f = deps.shot(spec.tier, t, globe, pose)
      let seen: Moment | null = null
      const along = deps.along(tl)
      const at: At = async (sec, seed) => {
        const m = await along(sec, seed)
        seen ??= m
        return m
      }
      await placed(spec.at, spec.room, spec.lamps, () => deps.picture(at, t, deps.shutter, pose, f.samples, spec.salt ?? spec.frame + 1, f.travel))
      const m = seen as Moment | null
      const g = globe(t)
      return { season: m?.season ?? spec.take.from, beat: m?.beat ?? null, sinceLanding: m?.sinceLanding ?? 0, globe: { heightMm: g.y, tiltDeg: [g.tiltX * DEG, g.tiltZ * DEG] } }
    },
  }
}
