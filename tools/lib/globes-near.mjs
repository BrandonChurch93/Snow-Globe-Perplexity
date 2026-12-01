import { loadConfig } from './paths.mjs'
import { withSource } from './source.mjs'

// A trial is held to the cut's own rule for a globe before the lens (src/film/near.ts), asked of the source.

const cfg = loadConfig()

/** `frames` counts the film's frames the trial runs, null for a still: every one is read, also where the trial draws fewer. */
export function trialNear({ id, globes, frames, cameraAt }) {
  return withSource(['/src/film/near.ts', '/src/film/globetime.ts', '/src/film/timeline.ts'], (near, way, time) => {
    const shutter = cfg.film.shutterDegrees / 360
    const poses = globes.map((g) => {
      if (frames === null) {
        const tl = time.stillTimeline(g.season)
        const open = g.state === 'landed' ? shutter / cfg.film.fps : 0
        return (_, u) => time.globePoseAt(tl, time.stateSeconds(g.state ?? 'rest') + u * open)
      }
      const tl = way.takeTimeline(g.take ?? { from: g.season, holdSeconds: 1e6 })
      return (f, u) => time.globePoseAt(tl, time.prerollSeconds + (f + u * shutter) / cfg.film.fps)
    })
    return near.nearProblems(
      id,
      { first: 0, last: frames === null ? 0 : frames - 1, name: (f) => (frames === null ? 'its one picture' : `frame ${f} of its own`) },
      globes.map((g, k) => ({ id: g.id ?? `${k} (${g.season ?? g.take?.from})`, at: g.at, pose: poses[k] })),
      (f, u) => cameraAt(frames === null ? 0 : f + u * shutter),
    )
  })
}
