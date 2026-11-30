import * as THREE from 'three'
import { config, tierEvenFromPx, tierMotion, tierSamples } from '../config'
import type { Moment } from '../core/stage'
import type { Cut, CutGlobe, CutGlobes } from '../film/cut'
import { framePose } from '../film/moves'
import { framesamples } from '../film/motion'
import { globePoseAt, prerollSeconds, stateSeconds, stillTimeline, type ShakeEvent, type Timeline } from '../film/timeline'
import type { Pose } from '../scene/cameras'
import { setGlobePlace, setRoomKit } from '../scene/place'
import { setOutline } from '../particles/draw/outline'
import { kitOf } from '../seasons'
import { makeShake, type GlobePose } from '../shake/table'

/**
 * One globe of a picture that holds several (order 450, a trial). The stage draws one globe on its own axis, so each
 * globe of such a picture is drawn by itself: the camera of the whole picture is moved against the globe's place on the
 * table without being turned, and the room is moved with it (src/scene/place.ts). The pictures are laid together by the
 * tools (tools/globes.mjs for a trial, tools/lib/globes-film.mjs for a frame of the film that lies in a `globes` shot).
 * Nothing here is reached by a still, a film frame or a loop frame of one globe.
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

/** A globe of a `globes` shot of the film: its place, and where it is shaken the frames of the film it is lifted on and lands on. */
export interface PlacedGlobe {
  id: string
  season: string
  at: [number, number]
  shake: { to: string; first: number; landing: number } | null
}

/** The `globes` shot a frame of the film lies in, as the tool that lays its globes together takes it. */
export interface PlacedShot {
  shot: string
  first: number
  last: number
  room: string
  /** Whether a take of the shot moves its camera. */
  moves: boolean
  globes: PlacedGlobe[]
  /** The one camera of the frame as its shutter opens. */
  camera: PlacedCamera
}

/** One globe of a frame of the film: the globe by its place in the shot's list. The room and its lamps are the tool's to say (tools/lib/globes-shot.mjs). */
export interface PlacedFilm {
  frame: number
  globe: number
  tier: string
  room?: string
  lamps?: 'own' | 'room'
}

export interface PlacedState {
  season: string
  beat: number | null
  sinceLanding: number
  globe: { heightMm: number; tiltDeg: number[] }
}

export interface PlacedShots {
  still(spec: PlacedStill): Promise<void>
  frame(spec: PlacedFrame): Promise<PlacedState>
  shot(frame: number): PlacedShot | null
  /** The count of a frame of the film that lies in a `globes` shot, by the tier's rule from the largest travel of its globes, or null for a frame of one globe. Every globe of the frame is drawn with it. */
  samples(frame: number, tier: string): { samples: number; travelPx: number; even: boolean } | null
  film(spec: PlacedFilm): Promise<PlacedState>
}

type At = (t: number, seed: number) => Promise<Moment>

export interface PlacedDeps {
  ready: Promise<void>
  along(tl: Timeline): At
  picture(at: At, timeSec: number, shutterSec: number, pose: (t: number) => Pose, samples: number, salt: number, travel?: unknown): Promise<void>
  shot(tier: string, from: number, globe: (sec: number) => GlobePose, pose: (sec: number) => Pose, probe?: (sec: number) => Pose): { samples: number; travelPx: number; travel?: unknown }
  probe(cut: Cut, frame: number, sec: number): Pose
  travelPx(from: number, globe: (sec: number) => GlobePose, pose: (sec: number) => Pose): number
  shutter: number
  setTier(tier: string): void
  cut(): Cut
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

/**
 * A globe's own timeline in a `globes` shot of the film: at the shot's first frame it rests in its season as a film
 * begins, and where it is shaken it is lifted on the frame the cut names and lands on the one it names. Its name says all
 * of it, because the moments of a simulation are kept by the name.
 */
export function shotTimeline(cut: Cut, shot: CutGlobes, g: CutGlobe): Timeline {
  const hold = g.shake ? g.shake.first - shot.first : 0
  const frames = g.shake ? g.shake.landing - g.shake.first : 0
  const id = g.shake ? `globes-shot-${g.season}-${g.shake.to}-${hold}-${frames}-at-${cut.fps}` : `globes-shot-${g.season}-rest`
  let tl = takes.get(id)
  if (!tl) {
    const events: ShakeEvent[] = [{ id: 'preroll', startSec: 0, from: g.season, to: g.season, path: makeShake('preroll') }]
    if (g.shake) events.push({ id, startSec: prerollSeconds + hold / cut.fps, from: g.season, to: g.shake.to, path: makeShake(`globes-${g.season}-${g.shake.to}`), seconds: frames / cut.fps })
    takes.set(id, (tl = { id, startSeason: g.season, events }))
  }
  return tl
}

const shotAt = (cut: Cut, frame: number): CutGlobes | null => cut.globes.find((g) => frame >= g.first && frame <= g.last) ?? null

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
  /** The picture with the room moved for the globe's place, and the room back where it stands whatever became of the picture. A ball of such a picture is small on it, so the sheets of its storm end at its outline (particles/draw/outline.ts). */
  const placed = async (at: [number, number], room: string | undefined, lamps: string | undefined, draw: () => Promise<void>): Promise<void> => {
    if (room !== undefined) season(room)
    setGlobePlace(at[0], at[1])
    setRoomKit(room === undefined ? null : kitOf(room), lamps === 'room')
    setOutline(true)
    try {
      await draw()
    } finally {
      setGlobePlace(0, 0)
      setRoomKit(null)
      setOutline(false)
    }
  }
  /**
   * One globe of a frame of the film: its own timeline, the time of the frame in it, and the frame's own take at any time of its shutter, as a frame of one globe has it (film/moves.ts, `framePose`), moved against the globe's place.
   * `probe` is the camera for the pace and the spread alone, which ask a little before their frame, as a frame of one globe has it (showcase.ts, `probePose`): before the first frame of a take that the take before goes on into, the camera of the take before.
   */
  const own = (cut: Cut, shot: CutGlobes, g: CutGlobe, frame: number) => {
    const tl = shotTimeline(cut, shot, g)
    const t = prerollSeconds + (frame - shot.first) / cut.fps
    const place: [number, number] = [g.xMm, g.zMm]
    const moved = (p: Pose): Pose => {
      p.position.x -= place[0]
      p.position.z -= place[1]
      p.aim.x -= place[0]
      p.aim.z -= place[1]
      return p
    }
    const filmTime = (sec: number): number => frame / cut.fps + (sec - t)
    const pose = (sec: number): Pose => moved(framePose(cut, frame, filmTime(sec)))
    const probe = (sec: number): Pose => moved(deps.probe(cut, frame, filmTime(sec)))
    return { tl, t, place, pose, probe, globe: (sec: number): GlobePose => globePoseAt(tl, sec) }
  }
  const count = (cut: Cut, shot: CutGlobes, frame: number, tier: string) => {
    const travelPx = Math.max(...shot.globes.map((g) => ((o) => deps.travelPx(o.t, o.globe, o.pose))(own(cut, shot, g, frame))))
    const even = tierEvenFromPx(tier)
    return { samples: framesamples(tierSamples(tier), tierMotion(tier), () => travelPx), travelPx, even: even !== undefined && travelPx >= even }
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
    shot(frame) {
      const cut = deps.cut()
      const shot = shotAt(cut, frame)
      if (!shot) return null
      const p = framePose(cut, frame)
      return {
        shot: shot.shot,
        first: shot.first,
        last: shot.last,
        room: shot.room,
        moves: cut.takes.some((t) => t.shot === shot.shot && t.given !== null && t.given.camera === undefined),
        globes: shot.globes.map((g) => ({ id: g.id, season: g.season, at: [g.xMm, g.zMm], shake: g.shake ? { to: g.shake.to, first: g.shake.first, landing: g.shake.landing } : null })),
        camera: { position: [p.position.x, p.position.y, p.position.z], aim: [p.aim.x, p.aim.y, p.aim.z], fovDeg: p.fovDeg, focusMm: p.focusMm, apertureMm: p.apertureMm },
      }
    },
    samples(frame, tier) {
      const cut = deps.cut()
      const shot = shotAt(cut, frame)
      return shot ? count(cut, shot, frame, tier) : null
    },
    async film(spec) {
      await deps.ready
      const cut = deps.cut()
      const shot = shotAt(cut, spec.frame)
      if (!shot) throw new Error(`frame ${spec.frame} lies in no globes shot`)
      const g = shot.globes[spec.globe]
      if (!g) throw new Error(`the globes shot ${shot.shot} holds ${shot.globes.length} globes, and globe ${spec.globe} is asked`)
      deps.setTier(spec.tier)
      const { tl, t, place, pose, probe, globe } = own(cut, shot, g, spec.frame)
      const f = deps.shot(spec.tier, t, globe, pose, probe)
      let seen: Moment | null = null
      const along = deps.along(tl)
      const at: At = async (sec, seed) => {
        const m = await along(sec, seed)
        seen ??= m
        return m
      }
      await placed(place, spec.room, spec.lamps, () => deps.picture(at, t, deps.shutter, pose, count(cut, shot, spec.frame, spec.tier).samples, spec.frame + 1, f.travel))
      const m = seen as Moment | null
      const now = globe(t)
      return { season: m?.season ?? g.season, beat: m?.beat ?? null, sinceLanding: m?.sinceLanding ?? 0, globe: { heightMm: now.y, tiltDeg: [now.tiltX * DEG, now.tiltZ * DEG] } }
    },
  }
}
