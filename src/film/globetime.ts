import type { PlacedTake } from '../capture/globes'
import { config } from '../config'
import { makeShake, type GlobePose } from '../shake/table'
import type { Cut, CutGlobe, CutGlobes } from './cut'
import { globePoseAt, prerollSeconds, type ShakeEvent, type Timeline } from './timeline'

// Apart from the page that draws by them (capture/globes.ts), so that a rule of the cut reads the travel the stage draws.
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

export interface PosedGlobe {
  id: string
  at: readonly [number, number]
  /** Where the stage has the globe in a frame, at a share of its shutter's time. */
  pose: (frame: number, share: number) => GlobePose
}

/** The moments a rule reads a frame at: as its shutter opens, in its middle and as it closes. */
export const SHUTTER_READ = [0, 0.5, 1] as const

export function shotPoses(cut: Cut, shot: CutGlobes): PosedGlobe[] {
  const shutter = config.film.shutterDegrees / 360 / config.film.fps
  return shot.globes.map((g) => {
    const tl = shotTimeline(cut, shot, g)
    return { id: g.id, at: [g.xMm, g.zMm] as const, pose: (f: number, u: number): GlobePose => globePoseAt(tl, prerollSeconds + (f - shot.first) / cut.fps + u * shutter) }
  })
}
