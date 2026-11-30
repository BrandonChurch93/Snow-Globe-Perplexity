import { config, shots, type CameraGiven, type Shot, type TakeCameras } from '../config'
import { hashText } from '../core/rng'
import { loopPlan } from './judged'
import { openingPlan, previewFrame, typingSchedule } from './opening'
import { barSeconds, type Grid, type ShotSpan } from './timeline'

export interface AudioMap {
  version: number
  file: string
  sha256: string
  seconds: number
  method: 'tracked' | 'grid'
  bpm: number
  beatsPerBar: number
  beats: number[]
  barLines: number[]
  bars: number
  sections: { start: number; end: number; loudness: number }[]
  loudestSectionStart: number
  checks?: unknown
}

export interface CutShake {
  shot: string
  from: string
  to: string
  first: number
  liftEnd: number
  strokesEnd: number
  landing: number
  swap: { first: number; last: number }
  startSec: number
  endSec: number
  seconds: number
}

export interface CutSection {
  season: string
  first: number
  last: number
  from: number
  to: number
  bars: number
  /** Only on the section of a `globes` shot, whose `season` is the word globes. */
  shot?: string
}

/** A shot list that is not the config's own: a trial, or a film's plan before it is the config's (cut/FORM.md). */
export interface Plan {
  id: string
  cameras?: Record<string, CameraGiven>
  shots: Shot[]
}

/**
 * One take of the film: a run of frames with a camera path of its own. A hold that is given takes has one for each;
 * a hold that is given none is one take that moves as the film always moved it (`move`); a shake and a `globes` shot are one take each.
 */
export interface TakeSpan {
  id: string
  shot: string
  kind: 'move' | 'take' | 'shake' | 'globes'
  first: number
  last: number
  startSec: number
  endSec: number
  /** The beat line it starts on, counted from 0 at the film's first frame, and its length in beats. */
  firstBeat: number
  beats: number
  given: TakeCameras | null
  shows: string
}

/** One globe of a `globes` shot with its own small timeline, in frames of the film. */
export interface CutGlobe {
  id: string
  season: string
  xMm: number
  zMm: number
  shake: { to: string; first: number; liftEnd: number; strokesEnd: number; landing: number; swap: { first: number; last: number } } | null
}

export interface CutGlobes {
  shot: string
  first: number
  last: number
  globes: CutGlobe[]
}

export interface Cut extends Grid {
  id: string
  /** The id of the plan the shots came from; empty for the config's own shots. */
  plan: string
  source: 'default-grid' | 'audio-map'
  bpm: number
  seconds: number
  lines: number[]
  shakes: CutShake[]
  sections: CutSection[]
  takes: TakeSpan[]
  globes: CutGlobes[]
  cameras: Record<string, CameraGiven>
  musicFade: { from: number; to: number } | null
  notes: string[]
}

export interface Cue {
  cue: string
  frame: number
  at: number
  optional?: boolean
  class?: string
  file?: string
  /** Only on a cue of a globe's own shake inside a `globes` shot: the globe's id. */
  globe?: string
}

export interface Bed {
  cue: string
  from: number
  to: number
  fadeIn: number
  fadeOut: number
}

const MIN_BARS = 3
const SNAP_BARS = 2
const round = (v: number, places = 4): number => Math.round(v * 10 ** places) / 10 ** places

export function groupsOf(list: Shot[] = shots): Shot[][] {
  const out: Shot[][] = []
  for (const s of list) {
    if (s.kind !== 'shake' || out.length === 0) out.push([s])
    else out.at(-1)!.push(s)
  }
  return out
}

const barsOf = (group: Shot[]): number => group.reduce((n, s) => n + s.bars, 0)

function median(values: number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

function nearest(lines: number[], t: number): number {
  let best = 0
  for (let i = 1; i < lines.length; i++) if (Math.abs(lines[i]! - t) < Math.abs(lines[best]! - t)) best = i
  return best
}

function hold(bounds: number[], total: number): number[] {
  const b = [...bounds]
  const n = b.length
  for (let k = 0; k < n; k++) b[k] = Math.max(b[k]!, (k ? b[k - 1]! : 0) + MIN_BARS)
  for (let k = n - 1; k >= 0; k--) b[k] = Math.min(b[k]!, (k < n - 1 ? b[k + 1]! : total) - MIN_BARS)
  return b
}

interface Fit {
  frames: number[]
  runs: number[]
  fade: boolean
  notes: string[]
}

function fitMap(map: AudioMap, fps: number, groups: Shot[][], exact = false): Fit | null {
  const notes: string[] = []
  const gaps: number[] = []
  const sorted = [...map.barLines].sort((a, b) => a - b)
  for (let i = 1; i < sorted.length; i++) gaps.push(sorted[i]! - sorted[i - 1]!)
  const typical = median(gaps) || (map.beatsPerBar * 60) / map.bpm
  let inner = sorted.filter((t) => t > 1e-6 && t < map.seconds - 1e-6)
  if (inner.length && inner[0]! < typical / 2) {
    notes.push(`the pickup of ${round(inner[0]!, 3)} s belongs to the first bar`)
    inner = inner.slice(1)
  }
  const max = config.film.maxSeconds
  let times: number[]
  let fade = false
  if (map.seconds > max) {
    times = [0, ...inner.filter((t) => t <= max)]
    fade = true
    notes.push(`the music is ${round(map.seconds, 2)} s, longer than film.maxSeconds: the film ends on the bar line at ${round(times.at(-1)!, 3)} s and the sound fades over the last bar`)
  } else {
    if (inner.length && map.seconds - inner.at(-1)! < typical / 2) inner = inner.slice(0, -1)
    times = [0, ...inner, map.seconds]
    if (map.seconds < config.film.minSeconds) notes.push(`the music is ${round(map.seconds, 2)} s, shorter than film.minSeconds: the film is as long as the music`)
  }
  const frames: number[] = []
  for (const t of times) {
    const f = Math.round(t * fps)
    if (!frames.length || f > frames.at(-1)!) frames.push(f)
  }
  const total = frames.length - 1
  if (exact) {
    const need = groups.reduce((n, g) => n + barsOf(g), 0)
    if (total < need) return null
    notes.push('the shots are cut into takes, so every shot keeps its own bars on the bar lines of the music as they come')
    if (total > need) {
      fade = true
      notes.push(`the shots are ${need} bars and the music has ${total}: the film ends on the bar line at ${round(frames[need]! / fps, 3)} s and the sound fades over the last bar`)
    }
    return { frames: frames.slice(0, need + 1), runs: groups.map(barsOf), fade, notes }
  }
  if (total < MIN_BARS * groups.length) return null
  const lines = frames.map((f) => f / fps)
  const want = groups.length - 1
  const starts = map.sections.map((s) => nearest(lines, s.start)).filter((b, i, all) => b > 0 && b < total && all.indexOf(b) === i)
  let bounds: number[]
  const own = map.sections.length === groups.length ? map.sections.slice(1).map((s) => nearest(lines, s.start)) : []
  const usable = own.length === want && own.every((b, k) => b - (k ? own[k - 1]! : 0) >= MIN_BARS) && total - own[want - 1]! >= MIN_BARS
  if (usable) {
    bounds = own
    notes.push(`the map's ${groups.length} sections are used as they are`)
  } else {
    const all = groups.reduce((n, g) => n + barsOf(g), 0)
    let sum = 0
    bounds = hold(
      groups.slice(0, want).map((g) => Math.round(((sum += barsOf(g)) / all) * total)),
      total,
    )
    let moved = 0
    for (let k = 0; k < want; k++) {
      const lo = (k ? bounds[k - 1]! : 0) + MIN_BARS
      const hi = (k < want - 1 ? bounds[k + 1]! : total) - MIN_BARS
      const near = starts.filter((b) => Math.abs(b - bounds[k]!) <= SNAP_BARS && b >= lo && b <= hi).sort((a, b) => Math.abs(a - bounds[k]!) - Math.abs(b - bounds[k]!) || a - b)[0]
      if (near !== undefined && near !== bounds[k]) {
        bounds[k] = near
        moved++
      }
    }
    notes.push(`the map gives ${map.sections.length} sections, so the ${total} bars are split in the default grid's proportions${moved ? `, ${moved} of the boundaries moved to a section boundary of the map` : ''}`)
  }
  const edges = [0, ...bounds, total]
  return { frames, runs: groups.map((_, k) => edges[k + 1]! - edges[k]!), fade, notes }
}

const pathOf = (t: TakeCameras): TakeCameras => ({
  ...(t.camera !== undefined ? { camera: t.camera } : {}),
  ...(t.from !== undefined ? { from: t.from } : {}),
  ...(t.via !== undefined ? { via: t.via } : {}),
  ...(t.to !== undefined ? { to: t.to } : {}),
  ...(t.ease !== undefined ? { ease: t.ease } : {}),
})

/** Whether a shot list is cut into takes or holds a `globes` shot: then every shot keeps its own bars, and the camera is read by the frame. */
export const hasTakes = (list: Shot[]): boolean => list.some((s) => s.kind === 'globes' || (s.kind === 'hold' && s.takes !== undefined))

export function buildCut(map: AudioMap | null = null, fps: number = config.film.fps, plan: Plan | null = null): Cut {
  const list = plan ? plan.shots : shots
  const groups = groupsOf(list)
  const exact = hasTakes(list)
  const notes: string[] = []
  let fit: Fit | null = null
  if (map) {
    fit = fitMap(map, fps, groups, exact)
    if (!fit) notes.push('the music has too few bars for the shots, so the default grid is kept')
  }
  const total = list.reduce((n, s) => n + s.bars, 0)
  const frames = fit ? fit.frames : Array.from({ length: total + 1 }, (_, b) => Math.round(b * barSeconds * fps))
  const runs = fit ? fit.runs : groups.map(barsOf)
  if (fit) notes.push(...fit.notes)
  const lines = frames.map((f) => f / fps)
  const beats = config.film.beatsPerBar
  const beatFrame = (bar: number, beat: number): number => {
    const b = bar + Math.floor(beat / beats)
    const k = beat - Math.floor(beat / beats) * beats
    return k === 0 ? frames[b]! : Math.round((lines[b]! + (k / beats) * (lines[b + 1]! - lines[b]!)) * fps)
  }
  const shaken = (first: number, landing: number) => {
    const perBeat = (landing - first) / beats
    const s = config.shake
    return {
      first,
      liftEnd: first + Math.round(s.liftBeats * perBeat),
      strokesEnd: first + Math.round((s.liftBeats + s.strokeBeats) * perBeat),
      landing,
      swap: { first: first + Math.round(s.swapWindow.fromBeat * perBeat), last: first + Math.round(s.swapWindow.toBeat * perBeat) - 1 },
    }
  }
  const spans: ShotSpan[] = []
  const shakes: CutShake[] = []
  const sections: CutSection[] = []
  const takes: TakeSpan[] = []
  const globes: CutGlobes[] = []
  let bar = 0
  groups.forEach((group, g) => {
    const run = runs[g]!
    const fixed = group.filter((s) => s.kind !== 'hold').reduce((n, s) => n + s.bars, 0)
    const first = bar
    for (const shot of group) {
      const bars = shot.kind === 'hold' ? run - fixed : shot.bars
      const span: ShotSpan = { shot, first: frames[bar]!, last: frames[bar + bars]! - 1, startSec: lines[bar]!, seconds: lines[bar + bars]! - lines[bar]!, bars, firstBar: bar }
      spans.push(span)
      const take = (id: string, kind: TakeSpan['kind'], from: number, n: number, given: TakeCameras | null, shows: string): void => {
        const a = beatFrame(bar, from)
        const b = beatFrame(bar, from + n)
        takes.push({ id, shot: shot.id, kind, first: a, last: b - 1, startSec: a / fps, endSec: b / fps, firstBeat: bar * beats + from, beats: n, given, shows })
      }
      if (shot.kind === 'shake') {
        const perBeat = (span.seconds / beats) * fps
        const s = config.shake
        shakes.push({
          shot: shot.id,
          from: shot.from,
          to: shot.to,
          first: span.first,
          liftEnd: span.first + Math.round(s.liftBeats * perBeat),
          strokesEnd: span.first + Math.round((s.liftBeats + s.strokeBeats) * perBeat),
          landing: span.last + 1,
          swap: { first: span.first + Math.round(s.swapWindow.fromBeat * perBeat), last: span.first + Math.round(s.swapWindow.toBeat * perBeat) - 1 },
          startSec: span.startSec,
          endSec: lines[bar + bars]!,
          seconds: span.seconds,
        })
        take(shot.id, 'shake', 0, bars * beats, shot.camera !== undefined ? { camera: shot.camera } : null, '')
      } else if (shot.kind === 'globes') {
        take(shot.id, 'globes', 0, bars * beats, pathOf(shot), shot.shows)
        globes.push({
          shot: shot.id,
          first: span.first,
          last: span.last,
          globes: shot.globes.map((x): CutGlobe => {
            const at = { id: x.id, season: x.season, xMm: x.xMm, zMm: x.zMm }
            if (!x.shake) return { ...at, shake: null }
            const to = x.shake.to ?? config.seasons[(config.seasons.indexOf(x.season) + 1) % config.seasons.length]!
            return { ...at, shake: { to, ...shaken(beatFrame(bar, x.shake.beat), beatFrame(bar, x.shake.beat + beats)) } }
          }),
        })
      } else if (shot.takes) {
        let at = 0
        for (const t of shot.takes) {
          take(t.id, 'take', at, t.beats, pathOf(t), t.shows)
          at += t.beats
        }
      } else take(shot.id, 'move', 0, bars * beats, null, '')
      bar += bars
    }
    const lead = group.find((s) => s.kind !== 'shake') ?? group[0]!
    sections.push({
      season: lead.kind === 'hold' ? lead.season : lead.kind === 'shake' ? lead.from : 'globes',
      first: frames[first]!,
      last: frames[bar]! - 1,
      from: round(lines[first]!),
      to: round(lines[bar]!),
      bars: run,
      ...(lead.kind === 'globes' ? { shot: lead.id } : {}),
    })
  })
  const frameCount = frames.at(-1)!
  const seconds = frameCount / fps
  const words = plan ? [frames, runs, plan.id, list.map((s) => [s.id, s.kind, s.bars, s.kind === 'hold' ? s.season : s.kind === 'shake' ? `${s.from} ${s.to}` : ''])] : [frames, runs]
  const id = fit || plan ? hashText(JSON.stringify(words), config.seed).toString(16) : ''
  return {
    id,
    plan: plan ? plan.id : '',
    source: fit ? 'audio-map' : 'default-grid',
    fps,
    bpm: fit && map ? map.bpm : config.film.defaultBpm,
    frameCount,
    seconds,
    lines,
    spans,
    barLines: frames.slice(0, -1),
    swaps: shakes.map((s) => ({ shot: s.shot, first: s.swap.first, last: s.swap.last })),
    landings: shakes.map((s) => s.landing),
    shakes,
    sections,
    takes,
    globes,
    cameras: plan?.cameras ?? {},
    musicFade: fit?.fade ? { from: round(lines.at(-2)!), to: round(lines.at(-1)!) } : null,
    notes,
  }
}

export function cuesOf(cut: Cut): { cues: Cue[]; ambience: Bed[] } {
  const fps = cut.fps
  const at = (frame: number) => round(frame / fps)
  const known = new Set(config.audio.sfx.map((s) => s.id))
  const cues: Cue[] = []
  const add = (cue: string, frame: number, optional = false) => {
    if (known.has(cue)) cues.push({ cue, frame, at: at(frame), ...(optional ? { optional: true } : {}) })
  }
  add('music-box', 0, true)
  for (const s of cut.shakes) {
    add('lift', s.first)
    add(`shake-${s.to}`, s.first)
    add(`land-${s.to}`, s.landing)
    add('glass-clink', s.landing)
  }
  let own = 0
  for (const shot of cut.globes) {
    for (const g of shot.globes) {
      if (!g.shake) continue
      for (const [cue, frame] of [['lift', g.shake.first], [`shake-${g.shake.to}`, g.shake.first], [`land-${g.shake.to}`, g.shake.landing], ['glass-clink', g.shake.landing]] as const) {
        if (!known.has(cue)) continue
        cues.push({ cue, frame, at: at(frame), globe: g.id })
        own++
      }
    }
  }
  if (own) cues.sort((a, b) => a.frame - b.frame)
  const ambience: Bed[] = []
  let season = cut.sections[0]?.season ?? config.defaultSeason
  let from = 0
  let fadeIn = 0
  for (const s of cut.shakes) {
    ambience.push({ cue: `amb-${season}`, from: at(from), to: at(s.landing), fadeIn: round(fadeIn), fadeOut: round(s.seconds) })
    season = s.to
    from = s.first
    fadeIn = s.seconds
  }
  ambience.push({ cue: `amb-${season}`, from: at(from), to: at(cut.frameCount), fadeIn: round(fadeIn), fadeOut: 0 })
  return { cues, ambience }
}

export function openingCues(fps: number = config.film.fps): Cue[] {
  const own = config.film.fps
  const plan = openingPlan(own)
  const known = new Map(config.audio.sfx.map((s) => [s.id, s.seconds]))
  const cues: Cue[] = []
  const add = (cue: string, frame: number, press: { class: string; file: string } | null = null) => {
    if (known.has(cue)) cues.push({ cue, frame, at: round(frame / own), ...(press ? { class: press.class, file: press.file } : {}) })
  }
  const presses = typingSchedule()
  // A press that is not a key takes its one file of the same set (ruling 335): the two presses of the level change and the press of Send.
  const one = (file: string) => ({ class: file.replace(/-\d+$/, ''), file })
  add('ui-level', plan.reasoning.open, one(config.intro.presses.level))
  add('ui-level', plan.reasoning.choose, one(config.intro.presses.level))
  plan.keyTaps.forEach((f, n) => add('key-tap', f, presses[n]!))
  add('ui-send', plan.send, one(config.intro.presses.send))
  add('riser', Math.max(plan.send, plan.frameCount - Math.round((known.get('riser') ?? 0) * own)))
  cues.sort((a, b) => a.frame - b.frame)
  if (fps === own) return cues
  // Order 352, M1: at a lower rate each cue stands on the preview frame that first shows its film frame.
  return cues.map((c) => {
    const frame = previewFrame(c.frame, fps)
    return { ...c, frame, at: round(frame / fps) }
  })
}

export interface CameraKey {
  frame: number
  shot: string
  /** Only on a key of a take that a hold was given. */
  take?: string
  what: string
  camera: number[]
  focusMm: number
  apertureMm: number
}

/** A camera in full, as the cut list writes it. */
export interface RigNumbers {
  fovDeg: number
  distanceMm: number
  yawDeg: number
  pitchDeg: number
  aimHeightMm: number
  aimXMm: number
  aimZMm: number
  apertureMm: number
  focusShiftMm: number
}

/** What the cut list says of one take's camera (film/moves.ts, `takeCameras`). */
export interface TakeCamera {
  id: string
  /** Whether the camera jumps onto the take's first frame: a hard cut. Not so where the take before ends on this camera. */
  cut: boolean
  ease: string | null
  /** The cameras the take was given, in full; none for a hold that moves as the film always moved it. */
  cameras: { from: RigNumbers; via?: RigNumbers; to: RigNumbers } | null
  keys: CameraKey[]
}

/** Where the loop's camera stands at its first frame, when that is not the config's camera as given. */
export interface LoopCamera {
  distanceMm: number
  numbers: number[]
  fit: string
}

export const CUT_LIST_VERSION = 2

/**
 * The cut list, version 2: what version 1 held, and beside it the takes with their frames and their cameras, the cuts and the globes of a `globes` shot.
 * A film whose shots carry cameras of their own needs `takes` from film/moves.ts (`takeCameras`); a film without them is written from its camera keys alone.
 */
export function cutList(cut: Cut, cameraKeys: CameraKey[], loopCamera?: LoopCamera, takes?: TakeCamera[]): Record<string, unknown> {
  const fps = cut.fps
  const { cues, ambience } = cuesOf(cut)
  const plan = openingPlan(fps)
  const loop = loopPlan(fps)
  const c = config.deliver.cardLoop
  const beats = config.film.beatsPerBar
  if (!takes && cut.takes.some((t) => t.given !== null)) throw new Error('this cut has takes with cameras of their own: cutList needs takeCameras(cut) of film/moves.ts as well')
  const cameraOf = (t: TakeSpan): TakeCamera => takes?.find((x) => x.id === t.id) ?? { id: t.id, cut: false, ease: null, cameras: null, keys: cameraKeys.filter((k) => k.frame >= t.first && k.frame <= t.last) }
  const listed = cut.takes.map((t) => ({ take: t, camera: cameraOf(t) }))
  return {
    version: CUT_LIST_VERSION,
    ...(cut.plan ? { plan: cut.plan } : {}),
    source: cut.source,
    fps,
    previewFps: config.film.previewFps,
    bpm: cut.bpm,
    beatsPerBar: beats,
    frameCount: cut.frameCount,
    seconds: round(cut.seconds),
    barLines: cut.barLines,
    shots: cut.spans.map((s) => ({ ...s.shot, bars: s.bars, first: s.first, last: s.last, firstBar: s.firstBar, startSeconds: round(s.startSec), seconds: round(s.seconds) })),
    shakes: cut.shakes.map((s) => ({ shot: s.shot, from: s.from, to: s.to, first: s.first, liftEnd: s.liftEnd, strokesEnd: s.strokesEnd, landing: s.landing, swap: s.swap })),
    landings: cut.landings,
    sections: cut.sections,
    takes: listed.map(({ take: t, camera: k }) => ({
      id: t.id,
      shot: t.shot,
      kind: t.kind,
      first: t.first,
      last: t.last,
      frames: t.last - t.first + 1,
      bar: Math.floor(t.firstBeat / beats),
      beat: t.firstBeat % beats,
      beats: t.beats,
      startSeconds: round(t.startSec),
      seconds: round(t.endSec - t.startSec),
      cut: k.cut,
      ...(t.shows ? { shows: t.shows } : {}),
      ...(k.ease ? { ease: k.ease } : {}),
      ...(k.cameras ? { cameras: k.cameras } : {}),
      keys: k.keys,
    })),
    cuts: listed.flatMap(({ take: t, camera: k }, i) => (i > 0 && k.cut ? [{ frame: t.first, at: round(t.startSec), bar: Math.floor(t.firstBeat / beats), beat: t.firstBeat % beats, from: cut.takes[i - 1]!.id, to: t.id }] : [])),
    globes: cut.globes,
    cameraKeys,
    cues,
    ambience,
    opening: { ...plan, seconds: round(plan.seconds), cues: openingCues(fps) },
    loop: { fps, frameCount: loop.frameCount, seconds: c.seconds, camera: c.camera, ...(loopCamera ? { distanceMm: loopCamera.distanceMm, cameraNumbers: loopCamera.numbers, fit: loopCamera.fit } : {}), format: c.format, shake: loop.shake },
    musicFade: cut.musicFade,
    notes: cut.notes,
  }
}

const found = import.meta.glob('../../cut/AUDIO-MAP.json', { eager: true, import: 'default' }) as Record<string, AudioMap>
export const audioMap: AudioMap | null = Object.values(found)[0] ?? null

const made = new Map<number, Cut>()
let planned: Plan | null = null

/** Puts a plan in the place of the config's shots for whatever asks for the film's cut from here on: a trial, or a film's plan before it is the config's. With null the config's shots are the film again. */
export function usePlan(plan: Plan | null): void {
  planned = plan
  made.clear()
}

export function filmCut(fps: number = config.film.fps): Cut {
  let c = made.get(fps)
  if (!c) made.set(fps, (c = buildCut(audioMap, fps, planned)))
  return c
}
