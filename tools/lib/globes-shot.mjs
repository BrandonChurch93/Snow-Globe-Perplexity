import { loadConfig } from './paths.mjs'

// A `globes` shot as the cut's form writes it (cut/FORM.md of order 451), read as a layout of tools/globes.mjs: its
// camera by its nine numbers, given as that form gives a camera, on the shot itself or in its `takes`, and each globe's
// season, place and own shake. The camera of a frame is worked out as src/film/moves.ts of that order works it out for a
// take (the distance by ratio, the rest evenly, through a middle camera at half the way, eased, and carried on past both
// ends at the speed it has there); a frame is drawn with the camera of its own take, also at a time beside it. A moving
// take whose last camera the next take begins on is laid over one frame more, as that file lays it since ruling 474,
// and a take that the next one begins one frame further on from keeps its own frames (order 478): `framesOfWay`.
// What the shot does not say follows from it by the rules below (order 462): `shotRules`.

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

export const SHAKEN_APART_MM = 240
export const JOIN_GAP = 1e-3
export const JOINS = { atRest: 0.25, shaken: 0.6 }
const NOT_THE_SHOTS = ['lamps', 'softness', 'soften', 'even']
const under = (mm, limit) => {
  for (let k = 10; k <= 1e6; k *= 10) if (Math.round(mm * k) / k < limit) return Math.round(mm * k) / k
  return mm
}

/**
 * What a `globes` shot is drawn with beside what it says itself. It names its room, the season whose table, wall and
 * light all its globes stand in. Where a take moves, every globe takes the room's lamps. Where a globe is shaken, the
 * room's wide light is made one and the joins are the wider ones. A globe far out of focus is softened. Two globes that
 * move in one frame stand `SHAKEN_APART_MM` apart, axis to axis: a globe moves from the first frame of its shake, over
 * its landing and until it has settled, less than a beat later, and a shake begins on a whole beat, so two move in one
 * frame where the shake of the one begins on or before the landing of the other. `globes`: each with its `id`, its
 * place `at` and, where it is shaken, `shake` with the frame or beat it begins on (`first`) and the one it lands on
 * (`landing`).
 */
export function shotRules({ id, room, moves, globes }) {
  if (typeof room !== 'string' || !cfg.seasons.includes(room)) throw new Error(`${id}: a globes shot names its room, the season whose table, wall and light all its globes stand in, and this one names ${room === undefined ? 'none' : String(room)}`)
  const shaken = globes.filter((g) => g.shake)
  for (let a = 0; a < shaken.length; a++) {
    for (let b = a + 1; b < shaken.length; b++) {
      const [p, q] = [shaken[a], shaken[b]]
      const mm = Math.hypot(p.at[0] - q.at[0], p.at[1] - q.at[1])
      if (p.shake.first <= q.shake.landing && q.shake.first <= p.shake.landing && mm < SHAKEN_APART_MM)
        throw new Error(`${id}: globes ${p.id} and ${q.id} move in the same frames and stand ${under(mm, SHAKEN_APART_MM)} mm apart from axis to axis, nearer than the ${SHAKEN_APART_MM} mm that two globes moving at once keep`)
    }
  }
  return { room, lamps: moves ? 'room' : 'own', softness: shaken.length ? JOINS.shaken : JOINS.atRest, soften: 1, even: shaken.length ? 'yes' : 'no' }
}

/** What a run of tools/globes.mjs is drawn with: a switch of the command line, which is for a trial, before what the layout says or the rules of a shot give. */
export function drawnWith(args, layout) {
  const roomArg = args.room && args.room !== true ? String(args.room) : (layout.room ?? 'own')
  const room = roomArg === 'own' ? null : roomArg
  return {
    softness: Number(args.soft ?? layout.softness ?? JOINS.atRest),
    soften: Number(args.soften ?? layout.soften ?? 0),
    even: String(args.even ?? layout.even ?? (layout.globes.some((g) => g.take?.to) ? 'yes' : 'no')) === 'yes',
    room,
    lamps: room && String(args.lamps ?? layout.lamps ?? 'own') === 'room' ? 'room' : 'own',
  }
}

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

function rigsApart(a, b) {
  const [p, q] = [cameraOfRig(a), cameraOfRig(b)]
  const numbers = (c) => [...c.position, ...c.aim, c.fovDeg]
  const y = numbers(q)
  return Math.max(...numbers(p).map((v, i) => Math.abs(v - y[i])))
}

/**
 * The frames a take's way is laid over. A take that stands, the last take and a take that a cut follows keep their own:
 * from the first frame to the last. Where the next take begins exactly on this take's `to`, in the place of the lens,
 * the aim point and the field of view, the way is one frame longer and the take is on its `to` on that next take's
 * first frame. Within `JOIN_GAP` of it the same holds, unless the next take begins nearer to where this take's way,
 * laid over its own frames, is one frame past its last: that take is written the older way and keeps its own frames.
 */
function framesOfWay(leg, next) {
  const own = leg.last - leg.first
  if (leg.still || !next) return own
  const gap = rigsApart(leg.to, next.from)
  if (gap === 0) return own + 1
  if (gap > JOIN_GAP) return own
  const onward = rigAt(leg, own > 0 ? easeAt(leg.ease, (own + 1) / own) : 0)
  return rigsApart(onward, next.from) >= gap ? own + 1 : own
}

/**
 * The shot as a layout that moves. `doc` is a plan (its `cameras` and `shots`) or one shot by itself; `pick` names the
 * shot where a plan holds more than one `globes` shot. The answer's `cameraAt` takes a frame of the film at `film.fps`,
 * counted from the shot's first frame, whole or not. The shot names its `room`; a shot without one is refused, and so
 * is one that names its lamps, its joins, its softening or its wide light, which follow from it (`shotRules`). `music`
 * and `ambience` are not the picture's.
 */
export function shotLayout(doc, pick) {
  const shots = Array.isArray(doc.shots) ? doc.shots : [doc]
  const shot = shots.find((s) => s.kind === 'globes' && (!pick || s.id === pick))
  if (!shot) throw new Error(`no globes shot${pick ? ` named ${pick}` : ''} in the file`)
  const table = doc.cameras ?? {}
  for (const k of NOT_THE_SHOTS) if (k in shot) throw new Error(`${shot.id}: a globes shot has no field ${k}: the lamps, the wide light, the joins and the softening follow from the shot`)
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
  const ways = legs.map((l, k) => framesOfWay(l, legs[k + 1]))
  const rigOf = (filmFrame) => {
    const found = legs.findIndex((l) => Math.floor(filmFrame + 1e-6) <= l.last)
    const k = found < 0 ? legs.length - 1 : found
    return rigAt(legs[k], legs[k].still || ways[k] === 0 ? 0 : easeAt(legs[k].ease, (filmFrame - legs[k].first) / ways[k]))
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
  const moves = legs.some((l) => !l.still)
  const shakeOf = (g) => (g.shake ? { first: g.shake.beat, landing: g.shake.beat + cfg.film.beatsPerBar } : null)
  const rules = shotRules({ id: shot.id, room: shot.room, moves, globes: shot.globes.map((g) => ({ id: g.id, at: [g.xMm, g.zMm], shake: shakeOf(g) })) })
  return {
    layout: { id: shot.id, ...rules, globes, motion: { seconds } },
    rigAt: rigOf,
    cameraAt: (filmFrame) => cameraOfRig(rigOf(filmFrame)),
    moves,
    filmFrames,
  }
}
