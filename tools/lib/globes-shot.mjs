import { loadConfig } from './paths.mjs'

// A `globes` shot as the cut's form writes it (cut/FORM.md of order 451), read as a layout of tools/globes.mjs: its
// camera by its nine numbers, given as that form gives a camera, on the shot itself or in its `takes`, and each globe's
// season, place and own shake. The camera of a frame is worked out as src/film/moves.ts of that order works it out for a
// take (the distance by ratio, the rest evenly, through a middle camera at half the way, eased, and carried on past both
// ends at the speed it has there); a frame is drawn with the camera of its own take, also at a time beside it.

const cfg = loadConfig()
const RAD = Math.PI / 180
const NUMBERS = ['fovDeg', 'distanceMm', 'yawDeg', 'pitchDeg', 'aimHeightMm', 'aimXMm', 'aimZMm', 'apertureMm', 'focusShiftMm']
const NEEDED = ['fovDeg', 'distanceMm', 'yawDeg', 'pitchDeg', 'aimHeightMm', 'apertureMm', 'focusShiftMm']
const PULL_POWER = 3.5
const EASE = {
  linear: { at: (u) => u, d0: 1, d1: 1 },
  in: { at: (u) => u * u, d0: 0, d1: 2 },
  out: { at: (u) => 1 - (1 - u) * (1 - u), d0: 2, d1: 0 },
  inOut: { at: (u) => u * u * u * (u * (u * 6 - 15) + 10), d0: 0, d1: 0 },
  pull: { at: (u) => 1 - Math.pow(1 - u, PULL_POWER), d0: PULL_POWER, d1: 0 },
}

export const beatSeconds = 60 / cfg.film.defaultBpm
export const barSeconds = cfg.film.beatsPerBar * beatSeconds

function given(camera, table) {
  if (typeof camera === 'string') {
    const names = Object.keys(table)
    const k = names.indexOf(camera)
    if (k >= 0) return given(table[camera], Object.fromEntries(names.slice(0, k).map((n) => [n, table[n]])))
    if (!cfg.cameras[camera]) throw new Error(`no such camera: ${camera}`)
    return { ...cfg.cameras[camera] }
  }
  if ('camera' in camera) {
    const { camera: name, ...fields } = camera
    return { ...given(name, table), ...fields }
  }
  return { ...camera }
}

/** A camera of the form as its nine numbers. On this branch a tool cannot read the lens of a camera of the config, so the two numbers of the lens are asked for. */
export function rigGiven(camera, table = {}) {
  const rig = given(camera, table)
  for (const k of Object.keys(rig)) if (!NUMBERS.includes(k)) throw new Error(`a camera has a field that is not a camera's: ${k}`)
  for (const k of NEEDED) if (typeof rig[k] !== 'number') throw new Error(`a camera of the shot lacks ${k}: ${JSON.stringify(camera)}`)
  return { ...rig, aimXMm: rig.aimXMm ?? 0, aimZMm: rig.aimZMm ?? 0 }
}

export function easeAt(name, u) {
  const e = EASE[name ?? 'linear']
  if (!e) throw new Error(`no such easing: ${name}`)
  return u <= 0 ? e.d0 * u : u >= 1 ? 1 + e.d1 * (u - 1) : e.at(u)
}

function rigAt(leg, w) {
  if (leg.still || w === 0) return leg.from
  if (w === 1) return leg.to
  const a = leg.from
  const b = leg.to
  const m = leg.via
  const k0 = 2 * (w - 0.5) * (w - 1)
  const k1 = -4 * w * (w - 1)
  const k2 = 2 * w * (w - 0.5)
  const mix = (x, y, z) => (z === null ? x + (y - x) * w : x * k0 + z * k1 + y * k2)
  const rig = {}
  for (const k of NUMBERS) rig[k] = mix(a[k], b[k], m ? m[k] : null)
  rig.distanceMm = m ? Math.exp(mix(Math.log(a.distanceMm), Math.log(b.distanceMm), Math.log(m.distanceMm))) : a.distanceMm * Math.pow(b.distanceMm / a.distanceMm, w)
  return rig
}

/** The nine numbers as the camera the page takes: where it stands, where it looks, its lens. */
export function cameraOfRig(r) {
  const yaw = r.yawDeg * RAD
  const pitch = r.pitchDeg * RAD
  const aim = [r.aimXMm, r.aimHeightMm, r.aimZMm]
  return {
    position: [aim[0] + Math.sin(yaw) * Math.cos(pitch) * r.distanceMm, aim[1] + Math.sin(pitch) * r.distanceMm, aim[2] + Math.cos(yaw) * Math.cos(pitch) * r.distanceMm],
    aim,
    fovDeg: r.fovDeg,
    focusMm: r.distanceMm + r.focusShiftMm,
    apertureMm: r.apertureMm,
  }
}

/**
 * The shot as a layout that moves. `doc` is a plan (its `cameras` and `shots`) or one shot by itself; `pick` names the
 * shot where a plan holds more than one `globes` shot. The answer's `cameraAt` takes a frame of the film at `film.fps`,
 * counted from the shot's first frame, whole or not. `room` and `lamps` are not of the form: a shot that carries them
 * names the season whose room the globes stand in (tools/globes.mjs). `music` and `ambience` are not the picture's.
 */
export function shotLayout(doc, pick) {
  const shots = Array.isArray(doc.shots) ? doc.shots : [doc]
  const shot = shots.find((s) => s.kind === 'globes' && (!pick || s.id === pick))
  if (!shot) throw new Error(`no globes shot${pick ? ` named ${pick}` : ''} in the file`)
  const table = doc.cameras ?? {}
  if (!Number.isInteger(shot.bars) || shot.bars < 1) throw new Error(`${shot.id}: bars is a whole number, 1 or more`)
  if (!Array.isArray(shot.globes) || shot.globes.length < 2) throw new Error(`${shot.id}: a globes shot has two or more globes`)
  const seconds = shot.bars * barSeconds
  const filmFrames = Math.round(seconds * cfg.film.fps)
  const next = (season) => cfg.seasons[(cfg.seasons.indexOf(season) + 1) % cfg.seasons.length]
  const beats = shot.bars * cfg.film.beatsPerBar
  const own = shot.camera !== undefined || shot.from !== undefined
  if (Array.isArray(shot.takes) === own) throw new Error(`${shot.id}: a globes shot gives takes or a camera of its own, one of the two`)
  const given = own ? [{ ...shot, beats }] : shot.takes
  if (given.some((t) => !Number.isInteger(t.beats) || t.beats < 1) || given.reduce((n, t) => n + t.beats, 0) !== beats) throw new Error(`${shot.id}: its takes are whole beats that add up to its bars`)
  let first = 0
  const legs = given.map((t) => {
    const frames = Math.round(t.beats * beatSeconds * cfg.film.fps)
    const leg =
      t.camera !== undefined
        ? { still: true, from: rigGiven(t.camera, table), to: null, via: null, ease: 'linear' }
        : { still: false, from: rigGiven(t.from, table), to: rigGiven(t.to, table), via: t.via !== undefined ? rigGiven(t.via, table) : null, ease: t.ease ?? 'linear' }
    first += frames
    return { ...leg, first: first - frames, last: first - 1 }
  })
  const rigOf = (filmFrame) => {
    const leg = legs.find((l) => Math.floor(filmFrame + 1e-6) <= l.last) ?? legs.at(-1)
    return rigAt(leg, leg.still || leg.last === leg.first ? 0 : easeAt(leg.ease, (filmFrame - leg.first) / (leg.last - leg.first)))
  }
  const globes = shot.globes.map((g) => {
    if (!cfg.seasons.includes(g.season)) throw new Error(`${shot.id}, globe ${g.id}: no such season: ${g.season}`)
    const take = { from: g.season, holdSeconds: 1e6 }
    if (g.shake) {
      if (!Number.isInteger(g.shake.beat) || g.shake.beat < 0 || g.shake.beat + cfg.film.beatsPerBar > beats) throw new Error(`${shot.id}, globe ${g.id}: its shake does not land inside the shot`)
      take.to = g.shake.to ?? next(g.season)
      take.holdSeconds = g.shake.beat * beatSeconds
    }
    return { id: g.id, season: g.season, at: [g.xMm, g.zMm], take }
  })
  return {
    layout: { id: shot.id, ...(shot.room ? { room: shot.room } : {}), ...(shot.lamps ? { lamps: shot.lamps } : {}), globes, motion: { seconds } },
    rigAt: rigOf,
    cameraAt: (filmFrame) => cameraOfRig(rigOf(filmFrame)),
    moves: legs.some((l) => !l.still),
    filmFrames,
  }
}
