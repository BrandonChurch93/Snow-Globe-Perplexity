import type { GlobePose } from '../shake/table'
import { config, formatById, tierEvenFromPx, tierMotion, tierSamples, tierTravelRule, type FormatSpec } from '../config'
import { centrePacePx, evenSet, framesamples, shutterTravelPx, spreadAt, spreadReach, type Timed } from '../film/motion'
import { Accumulator, type SampleFacts, type Sanity } from '../core/accumulator'
import type { Assets } from '../core/assets'
import { finish, type Gfx } from '../core/gl'
import { pictureSet, type Sample } from '../core/sampler'
import type { Moment, Stage } from '../core/stage'
import { barSeconds, beatSeconds, filmTimeline, globePoseAt, prerollSeconds, seasonAt, stateSeconds, stillTimeline, type Timeline } from '../film/timeline'
import type { SimDriver } from '../particles/driver'
import { Post } from '../post/post'
import { poseById, poseWith, type Pose } from '../scene/cameras'
import { framingOf, type Framing } from '../scene/framing'
import { judgedList, loopPlan, type JudgedEntry } from '../film/judged'
import { partChange, SEASONAL_PARTS } from '../shake/change'
import { sampleSdf } from '../core/sdf'
import { INNER_R } from '../particles/engine/sdf'
import { openingPlan } from '../film/opening'
import { renderOpening } from '../film/openingPack'
import { cutList, filmCut, usePlan, type Cut, type Plan } from '../film/cut'
import { cameraKeys, cameraNumbers, cutProblems, framePose, joinsNext, loopCamera, loopPose, MOVES, shotNotes, takeAt, takeCameras, type ShotNote } from '../film/moves'
import { planProblems } from '../film/shots'
import { cardSeason, loopGlobe, type LoopParticles, type SourceSwitch } from '../film/loop'
import { cardMoment, timelineMoment } from '../film/moments'
import { heldUniforms, type Held } from './handed'
import { placedShots, type PlacedShots } from './globes'
import { flaggedStandIns } from '../core/standins'
import { VIEWS } from '../diagnostics/views'
import { levelById, stageQuality, topLevel } from '../core/quality'
import { framingOfRig, livePose, liveRig, roomUnder } from '../app/framing'
import { Painter } from '../app/painter'
import { Replay, scriptPlan, type ScriptFrame, type ScriptPlan } from '../app/replay'
import parts from '../../parts/PARTS.json'

export interface StillSpec {
  season: string
  state: string
  camera: string
  tier: string
  change?: { shot: string; at: 'swap' | 'landing' }
  interface?: boolean
  live?: string
  /** A rig over the camera named. aimXMm and aimZMm put its aim off the globe's axis; every field that is left out is that of the camera named, apertureMm and focusShiftMm too. */
  rig?: { fovDeg?: number; distanceMm?: number; yawDeg?: number; pitchDeg?: number; aimHeightMm?: number; aimXMm?: number; aimZMm?: number; apertureMm?: number; focusShiftMm?: number }
  /** A measuring aid: the same still with the air left out (no particle, no veil, bank or storm haze, no mist or fog of a season). Never a judged picture. */
  noAir?: boolean
}

export interface Showcase {
  ready: Promise<void>
  info(): {
    fps: number
    format: string
    tier: string
    assets: string
    engineHash: string
    seasonHashes: Record<string, string>
    standIns: { name: string; unit: string }[]
    counts: { triangles: number; drawCalls: number; particles: number }
    textureMb: number
    versions: Record<string, string>
  }
  setFormat(id: string): Promise<void>
  setAssets(id: string): Promise<void>
  setDiagnostic(view: string): void
  renderStill(spec: StillSpec): Promise<void>
  film(): { frameCount: number; shots: { id: string; kind: string; first: number; last: number }[]; swaps: { shot: string; first: number; last: number }[]; landings: number[]; barLines: number[] }
  filmState(frameIndex: number): FilmState
  renderFilmFrame(frameIndex: number, tier: string): Promise<void>
  opening(): { frameCount: number }
  renderOpeningFrame(frameIndex: number): Promise<void>
  loop(): { frameCount: number; season: string }
  renderLoopFrame(frameIndex: number, tier: string): Promise<void>
  dev: Dev
}

export interface Dev {
  caps(): Gfx['caps'] & { precision: string }
  timings(): { simMs: number; drawMs: number; samples: number; steps: number }
  parts(): { name: string; color: number }[]
  meshes(): { path: string; triangles: number; visible: boolean }[]
  simulate(fromSeconds: number, seconds: number): Promise<{ ms: number; steps: number; floating: number }>
  framing(camera: string): Framing
  stillFraming(): Framing
  pose(camera: string): number[]
  judged(): JudgedEntry[]
  testShake(): { frameCount: number; first: number; liftEnd: number; strokesEnd: number; landing: number; swap: { first: number; last: number } }
  testShakeState(frameIndex: number): FilmState
  loopState(frameIndex: number): FilmState
  loopPlan(): { season: string; frameCount: number; shake: { first: number; liftEnd: number; strokesEnd: number; landing: number } }
  /** The season the loop's particle paths at hand were made for, as the paths say it; null before a loop frame is drawn. */
  loopPaths(): { season: string | null }
  /**
   * What the loop was handed for the sample drawn last, read only: the time its particle paths and its moment were asked for,
   * each as the one that took it kept it (null before a loop frame is drawn), and what the scene's materials hold for the
   * uniforms named. Nothing that is drawn changes by asking.
   */
  loopHanded(names: string[]): { paths: number | null; moment: number | null; uniforms: Record<string, Held[]> }
  openingPlan(): { frameCount: number; typing: { first: number; last: number }; reasoning: { first: number; open: number; choose: number; last: number }; send: number; build: { first: number; last: number }; steps: number[]; keyTaps: number[] }
  sanity(): Sanity
  watchSamples(on: boolean, at?: { x: number; y: number }): void
  sampleFacts(): SampleFacts[]
  inside(): { inside: number; outside: number; total: number }
  simcache(what: 'film' | 'stills' | 'loop', budgetSeconds?: number, fromSeconds?: number): Promise<{ checkpoints: number; simulatedSeconds: number; ms: number; done: boolean; totalSeconds: number }>
  flagged(): string[]
  cut(): { list: Record<string, unknown>; shots: ShotNote[]; problems: string[] }
  /** A plan (cut/FORM.md) in the place of the config's shots, before the page has drawn a picture; null gives the config's shots back. */
  usePlan(plan: unknown): { plan: string; frameCount: number; takes: number }
  renderTestShakeFrame(frameIndex: number, tier: string): Promise<void>
  frameSamples(kind: 'film' | 'loop', frameIndex: number, tier: string): { samples: number; travelPx: number; even: boolean }
  renderShakeMoment(shot: string, at: ShakeMoment, tier: string): Promise<void>
  appScript(name: string, ask?: AppFrameAsk): ScriptPlan
  renderAppFrame(name: string, frameIndex: number, level: string, ask?: AppFrameAsk): Promise<ScriptFrame & { camera: number[]; globe: { heightMm: number; tiltDeg: number[] }; level: string; controlsPx: number | null; under: number; framing: Framing }>
  interfaceState(state: string, ask?: InterfaceAsk): Promise<InterfaceRecord>
  /** One globe of a picture that holds several, drawn by itself at its place on the table (src/capture/globes.ts). */
  placed: PlacedShots
}

export type ShakeMoment = 'swap' | 'landing' | 'landed' | 'settle'

export interface FilmState {
  camera: number[]
  shot: string
  season: string
  globe: { heightMm: number; tiltDeg: number[] }
  change: Record<string, number>
  cover: number | null
}

interface Register {
  parts: { name: string; unit: string; state: string }[]
}

const DEG = 180 / Math.PI

export interface InterfaceAsk {
  control?: string
  phase?: number
  season?: string
}

export interface InterfaceRecord {
  state: string
  control: string
  season: string
  target: string | null
  phase: number | null
  rect: number[] | null
  at: number[] | null
  focusVisible: boolean
  paused: number
  shown: boolean
}

export interface AppFrameAsk {
  from?: string
  to?: string
}

export interface Overlay {
  show(season: string, state: string): Promise<void>
  put(state: string, ask: InterfaceAsk): Promise<InterfaceRecord>
  hide(): void
  controlsPx(): number | null
}

export interface Deps {
  gfx: Gfx
  stage: Stage
  driver: SimDriver
  assets: Assets
  format: string
  particles: SourceSwitch
  loop: LoopParticles
  overlay: Overlay
}

type At = (t: number, seed: number) => Promise<Moment>

/** For the pace and the spread alone, which ask a little before their frame: up to the first frame of a take that the take before goes on into, the camera that moved is the take before's, on its longer way. */
export function probePose(cut: Cut, frame: number, sec: number): Pose {
  const take = takeAt(cut, frame)
  return framePose(cut, sec * cut.fps + 1e-6 < take.first && joinsNext(cut, cut.takes.indexOf(take) - 1) ? take.first - 1 : frame, sec)
}

export function createShowcase(deps: Deps, ready: Promise<void>): Showcase {
  const { gfx, stage, driver, assets, particles, loop, overlay } = deps
  const post = new Post(gfx)
  const painter = new Painter(gfx, stage)
  const app = document.getElementById('app')
  const opening = document.getElementById('opening')
  let format: FormatSpec = formatById(deps.format)
  let acc = new Accumulator(gfx, format.width, format.height)
  let tier = 'draft'
  let diag = ''
  let lastSeason: string = config.defaultSeason
  /** The moment the loop made last, kept for the reply that reads what the loop was handed (`dev.loopHanded`); nothing draws from it. */
  let handedMoment: Moment | null = null
  let drawn: Framing | null = null
  let filmTl: Timeline | null = null
  /** Whether the page has drawn a picture: after the first one a plan is not set any more, since what draws keeps the film's timeline. */
  let pictured = false
  const stills = new Map<string, Timeline>()
  const timing = { simMs: 0, drawMs: 0, samples: 0, steps: 0 }
  const counts = { triangles: 0, drawCalls: 0, particles: 0 }
  const now = () => performance.now()

  const size = () => {
    gfx.renderer.setSize(format.width, format.height, false)
    gfx.canvas.style.width = `${format.width}px`
    gfx.canvas.style.height = `${format.height}px`
    if (app) {
      app.style.width = `${format.width}px`
      app.style.height = `${format.height}px`
    }
  }
  size()

  const getGrid = (): Cut => filmCut()
  const getFilm = () => (filmTl ??= filmTimeline(getGrid()))
  const stillTl = (season: string) => {
    let t = stills.get(season)
    if (!t) stills.set(season, (t = stillTimeline(season)))
    return t
  }

  let replay: { key: string; run: Replay } | null = null
  const apart: Timeline = { id: 'replay', startSeason: config.defaultSeason, events: [] }
  const plain = () => {
    replay = null
    if (opening) opening.hidden = true
    overlay.hide()
  }

  const along = (tl: Timeline): At => async (t, seed) => {
    particles.use(null)
    const before = driver.replayed
    const mix = await driver.seek(tl, t)
    timing.steps += driver.replayed - before
    lastSeason = seasonAt(tl, t).season
    return timelineMoment(tl, t, mix, seed)
  }

  const around: At = async (t, seed) => {
    loop.setTime(t)
    particles.use(loop.source)
    const moment = cardMoment(t, seed)
    lastSeason = moment.season
    handedMoment = moment
    return moment
  }

  const count = (done: number) => {
    const info = gfx.renderer.info
    counts.triangles = Math.round(info.render.triangles / Math.max(1, done))
    counts.drawCalls = Math.round(info.render.calls / Math.max(1, done))
    counts.particles = stage.particleCount()
  }

  /** A frame in which the ball travels: where the ball is at a moment, the pace of its centre on the picture in pixels a shutter, the share of the spread's full reach, and the camera the spread is measured with. */
  interface Travel {
    globe: (sec: number) => GlobePose
    pace: (sec: number) => [number, number]
    reach: number
    probe: (sec: number) => Pose
  }

  async function picture(at: At, timeSec: number, shutterSec: number, pose: (t: number) => Pose, samples: number, salt: number, travel?: Travel): Promise<void> {
    pictured = true
    plain()
    const flat = diag !== ''
    // One set for every picture, not one a frame: 24 places in a pixel and on the lens cannot
    // settle detail finer than a pixel (dew, tufts, twig edges), so a set chosen anew by `salt`
    // drew the same still ground differently each frame and it crawled. The grain and the
    // shader's seed below still go by the frame.
    const own: Sample[] = flat ? [] : pictureSet(samples, tierSamples('final')).sort((a, b) => a.t - b.t)
    const set: { sample: Sample | null; at: number }[] = flat ? [{ sample: null, at: 0 }] : travel && shutterSec > 0 ? evenSet(own, (u) => travel.pace(timeSec + u * shutterSec)) : own.map((s): Timed => ({ sample: s, at: s.t }))
    gfx.renderer.info.reset()
    acc.begin()
    let done = 0
    let hold: number | null = null
    for (const { sample: s, at: share } of set) {
      const t = timeSec + (s && shutterSec > 0 ? share * shutterSec : 0)
      const t0 = now()
      const moment = await at(t, salt * 0.618 + 1)
      hold ??= moment.change
      if (s) s.hold = hold
      const t1 = now()
      timing.simMs += t1 - t0
      stage.drawSample(acc.sample, pose(t), s, moment, done === 0 || shutterSec > 0)
      acc.add(travel && s && shutterSec > 0 ? spreadAt(t, shutterSec / set.length, travel.globe, travel.probe, format.width, format.height, travel.reach) : null)
      done++
      finish(gfx)
      timing.drawMs += now() - t1
      timing.samples++
    }
    post.seed = (salt * 0.37) % 1
    post.resolve(acc.result, flat)
    finish(gfx)
    count(done)
  }

  async function livePicture(at: At, timeSec: number, pose: Pose, level: string): Promise<void> {
    pictured = true
    plain()
    const q = levelById(level)
    stage.setQuality?.(stageQuality(q))
    gfx.renderer.info.reset()
    const t0 = now()
    const moment = await at(timeSec, 1)
    const t1 = now()
    timing.simMs += t1 - t0
    painter.size(format.width, format.height)
    painter.flat = diag !== ''
    painter.paint(pose, moment)
    finish(gfx)
    timing.drawMs += now() - t1
    timing.samples++
    count(1)
    stage.setQuality?.(stageQuality(topLevel))
  }

  const frameTime = (i: number) => prerollSeconds + i / config.film.fps
  const shutter = config.film.shutterDegrees / 360 / config.film.fps
  const spanAt = (i: number) => {
    const g = getGrid()
    const c = Math.max(0, Math.min(g.frameCount - 1, i))
    return g.spans.find((s) => c >= s.first && c <= s.last)!
  }
  /** The frame's own take, carried on, so that nothing a frame is drawn with reaches across a cut (film/moves.ts, `framePose`). */
  const frameCamera = (i: number) => {
    const g = getGrid()
    const frame = Math.max(0, Math.min(g.frameCount - 1, i))
    return (t: number) => framePose(g, frame, t - prerollSeconds)
  }
  const probeCamera = (i: number) => {
    const g = getGrid()
    const frame = Math.max(0, Math.min(g.frameCount - 1, i))
    return (t: number) => probePose(g, frame, t - prerollSeconds)
  }
  const hero = () => poseById('hero')
  type Globe = (sec: number) => GlobePose
  /** The count of a frame whose shutter opens at `from`, and, where the tier draws a travelling frame with even times, the pace of the ball's centre. */
  const shot = (t: string, from: number, globe: Globe, pose: (sec: number) => Pose, probe = pose): { samples: number; travelPx: number; travel?: Travel } => {
    const motion = tierMotion(t)
    const even = tierEvenFromPx(t)
    const travelPx = motion || even !== undefined ? shutterTravelPx(from, shutter, globe, pose, format.width, format.height) : 0
    const samples = framesamples(tierSamples(t), motion, () => travelPx)
    return even !== undefined && travelPx >= even ? { samples, travelPx, travel: { globe, pace: (sec) => centrePacePx(sec, shutter, globe, probe, format.width, format.height), reach: spreadReach(travelPx, tierTravelRule(t)?.spreadFromPx ?? even, tierTravelRule(t)?.spreadFullPx ?? even), probe } } : { samples, travelPx }
  }
  const filmGlobe: Globe = (sec) => globePoseAt(getFilm(), sec)
  const filmShot = (t: string, i: number, pose: (sec: number) => Pose, probe = pose) => shot(t, frameTime(i), filmGlobe, pose, probe)
  const placed = placedShots({
    ready,
    along,
    picture: (at, timeSec, shutterSec, pose, samples, salt, travel) => picture(at, timeSec, shutterSec, pose, samples, salt, travel as Travel | undefined),
    shot,
    probe: probePose,
    travelPx: (from, globe, pose) => shutterTravelPx(from, shutter, globe, pose, format.width, format.height),
    shutter,
    setTier: (t) => void (tier = t),
    cut: getGrid,
  })
  const loopFrames = () => loopPlan().frameCount
  const wrapFrame = (i: number) => ((i % loopFrames()) + loopFrames()) % loopFrames()

  const stateOf = (tl: Timeline, t: number, shot: string, p: Pose): FilmState => {
    const at = seasonAt(tl, t)
    const g = globePoseAt(tl, t)
    const change: Record<string, number> = {}
    for (const part of SEASONAL_PARTS) change[part] = partChange(part, at.change)
    return {
      camera: cameraNumbers(p),
      shot,
      season: at.season,
      globe: { heightMm: g.y, tiltDeg: [g.tiltX * DEG, g.tiltZ * DEG] },
      change,
      cover: null,
    }
  }
  const fpsFilm = config.film.fps
  const perBeat = beatSeconds * fpsFilm

  /** The still that is a measuring aid: the plain still's own path with the stage's air off, and the air on again whatever became of the picture. */
  const withoutAir = async (spec: StillSpec): Promise<void> => {
    if (spec.change) throw new Error('a still without the air is a measuring aid of the plain stills: none is drawn of a change')
    if (!stage.setAir) throw new Error('this stage cannot leave the air out: no still was drawn')
    stage.setAir(false)
    try {
      await api.renderStill({ ...spec, noAir: false })
    } finally {
      stage.setAir(true)
    }
  }

  const api: Showcase = {
    ready,
    info() {
      const reg = parts as Register
      return {
        fps: config.film.fps,
        format: format.id,
        tier,
        assets: assets.set,
        engineHash: __ENGINE_HASH__,
        seasonHashes: { ...assets.index.seasonHashes },
        standIns: reg.parts.filter((p) => p.state === 'stand-in').map((p) => ({ name: p.name, unit: p.unit })),
        counts: { ...counts },
        textureMb: Math.round((stage.textureBytes() / 1048576) * 10) / 10,
        versions: { ...__VERSIONS__ },
      }
    },
    async setFormat(id) {
      const next = formatById(id)
      if (next.id === format.id) return
      format = next
      acc.dispose()
      acc = new Accumulator(gfx, format.width, format.height)
      stage.resize(format.width, format.height)
      size()
    },
    async setAssets(id) {
      if (!Object.hasOwn(config.assetSets, id)) throw new Error(`no such asset set: ${id}`)
      await assets.init(id)
    },
    setDiagnostic(view) {
      if (view !== 'none' && view !== '' && !(VIEWS as readonly string[]).includes(view)) throw new Error(`no such view: ${view}`)
      diag = view === 'none' ? '' : view
      stage.setDiagnostic(diag)
    },
    async renderStill(spec) {
      await ready
      if (!config.seasons.includes(spec.season)) throw new Error(`no such season: ${spec.season}`)
      if (spec.noAir) return withoutAir(spec)
      tier = spec.tier
      drawn = framingOf(spec.change ? MOVES.wide : spec.camera, format.width, format.height)
      const samples = tierSamples(spec.tier)
      if (spec.change) {
        const g = getGrid()
        const span = g.spans.find((s) => s.shot.id === spec.change!.shot)
        if (!span || span.shot.kind !== 'shake') throw new Error(`no such shake: ${spec.change.shot}`)
        const swap = g.swaps.find((s) => s.shot === span.shot.id)!
        const i = spec.change.at === 'swap' ? Math.round((swap.first + swap.last) / 2) : span.last + 1
        const f = filmShot(spec.tier, i, hero)
        await picture(along(getFilm()), frameTime(i), shutter, hero, f.samples, i + 1, f.travel)
        return
      }
      const onScreen = (spec.interface || !!spec.live) && spec.camera === MOVES.wide
      let under = 0
      if (onScreen && spec.interface) {
        await overlay.show(spec.season, spec.state)
        under = roomUnder(format.height, overlay.controlsPx(), format.width)
      }
      const since = { beat: null, sinceLanding: stateSeconds(spec.state) - barSeconds }
      const pose = onScreen ? livePose(format.width / format.height, 0, 0, under, since) : spec.rig ? poseWith(spec.camera, spec.rig) : poseById(spec.camera)
      if (onScreen) drawn = framingOfRig(liveRig(format.width / format.height, 0, 0, under, since), format.width, format.height)
      if (spec.live) await livePicture(along(stillTl(spec.season)), stateSeconds(spec.state), pose, spec.live)
      else await picture(along(stillTl(spec.season)), stateSeconds(spec.state), spec.state === 'landed' ? shutter : 0, () => pose, samples, 0)
      if (spec.interface) await overlay.show(spec.season, spec.state)
    },
    film() {
      const g = getGrid()
      return {
        frameCount: g.frameCount,
        shots: g.spans.map((s) => ({ id: s.shot.id, kind: s.shot.kind, first: s.first, last: s.last })),
        swaps: g.swaps.map((s) => ({ ...s })),
        landings: [...g.landings],
        barLines: [...g.barLines],
      }
    },
    filmState(i) {
      return stateOf(getFilm(), frameTime(i), spanAt(i).shot.id, frameCamera(i)(frameTime(i)))
    },
    async renderFilmFrame(i, t) {
      await ready
      tier = t
      const span = spanAt(i)
      if (span.shot.kind === 'globes') throw new Error(`frame ${i} lies in the globes shot ${span.shot.id}: one call of the page draws one globe, and the tool that draws the film lays the globes of such a frame together`)
      const camera = frameCamera(i)
      const f = filmShot(t, i, camera, probeCamera(i))
      await picture(along(getFilm()), frameTime(i), shutter, camera, f.samples, i + 1, f.travel)
    },
    opening() {
      return { frameCount: openingPlan().frameCount }
    },
    async renderOpeningFrame(i) {
      plain()
      if (!opening) throw new Error('the page has no #opening')
      await renderOpening(opening, i, format.width)
      opening.hidden = false
    },
    loop() {
      return { frameCount: loopFrames(), season: cardSeason() }
    },
    async renderLoopFrame(i, t) {
      await ready
      tier = t
      // The loop is handed the frame's own time, not a time brought round here: a frame one past the last is drawn at the
      // loop's length and on, so a reader of the time that does not bring it round itself makes that frame differ from
      // frame 0 where it shows there (G14). Equal pixels in that one frame do not prove that every reader closes.
      // What is counted by the frame comes round with the frame: the salt of its grain and the count of its samples.
      const w = wrapFrame(i)
      const f = shot(t, w / fpsFilm, loopGlobe, loopPose)
      await picture(around, i / fpsFilm, shutter, loopPose, f.samples, 100000 + w, f.travel)
    },
    dev: {
      caps: () => ({ ...gfx.caps, precision: acc.precision }),
      timings: () => ({ ...timing }),
      parts: () => stage.parts(),
      meshes: () => {
        type Node3 = { name: string; type: string; visible: boolean; parent: Node3 | null; isMesh?: boolean; isInstancedMesh?: boolean; count?: number; geometry?: { index: { count: number } | null; attributes: Record<string, { count: number } | undefined>; instanceCount?: number }; traverse(f: (o: Node3) => void): void }
        const rows: { path: string; triangles: number; visible: boolean }[] = []
        const root = (stage as unknown as { scene: Node3 }).scene
        root.traverse((o) => {
          if (!o.isMesh || !o.geometry) return
          const g = o.geometry
          const n = g.index ? g.index.count : (g.attributes.position?.count ?? 0)
          const inst = o.isInstancedMesh ? (o.count ?? 1) : typeof g.instanceCount === 'number' && Number.isFinite(g.instanceCount) ? g.instanceCount : 1
          let visible = true
          let path = ''
          for (let p: Node3 | null = o; p; p = p.parent) {
            if (!p.visible) visible = false
            path = (p.name || p.type) + (path ? '/' + path : '')
          }
          rows.push({ path, triangles: Math.round((n / 3) * inst), visible })
        })
        return rows
      },
      framing: (camera) => framingOf(camera, format.width, format.height),
      stillFraming: () => drawn ?? framingOf(MOVES.wide, format.width, format.height),
      pose: (camera) => cameraNumbers(poseById(camera)),
      flagged: () => flaggedStandIns(),
      cut: () => ({ list: cutList(getGrid(), cameraKeys(getGrid()), loopCamera(), takeCameras(getGrid())), shots: shotNotes(getGrid()), problems: cutProblems(getGrid()) }),
      usePlan(plan) {
        if (pictured) throw new Error('this page has drawn a picture already: a plan is set on a page that has drawn none')
        if (plan !== null) {
          const words = planProblems(plan, { seasons: config.seasons, cameras: Object.keys(config.cameras), beatsPerBar: config.film.beatsPerBar, globeMm: Math.max(config.globe.sphereDiameterMm, config.globe.baseDiameterMm) })
          if (words.length) throw new Error(`the plan is not valid:\n- ${words.join('\n- ')}`)
        }
        usePlan(plan as Plan | null)
        filmTl = null
        const g = getGrid()
        const problems = cutProblems(g)
        if (problems.length) {
          usePlan(null)
          throw new Error(`the plan's cut is not valid:\n- ${problems.join('\n- ')}`)
        }
        return { plan: g.plan, frameCount: g.frameCount, takes: g.takes.length }
      },
      judged: () => judgedList(getGrid(), openingPlan()),
      testShake: () => ({
        frameCount: Math.round((barSeconds + config.states.restSeconds) * fpsFilm),
        first: 0,
        liftEnd: Math.round(config.shake.liftBeats * perBeat),
        strokesEnd: Math.round((config.shake.liftBeats + config.shake.strokeBeats) * perBeat),
        landing: Math.round(barSeconds * fpsFilm),
        swap: { first: Math.round(config.shake.swapWindow.fromBeat * perBeat), last: Math.round(config.shake.swapWindow.toBeat * perBeat) - 1 },
      }),
      testShakeState: (i) => stateOf(stillTl(config.lookLockUnit), i / fpsFilm, 'test', poseById('hero')),
      loopState: (i) => {
        const t = wrapFrame(i) / fpsFilm
        const g = loopGlobe(t)
        const change: Record<string, number> = {}
        for (const part of SEASONAL_PARTS) change[part] = partChange(part, 0)
        return { camera: cameraNumbers(loopPose(t)), shot: 'loop', season: cardSeason(), globe: { heightMm: g.y, tiltDeg: [g.tiltX * DEG, g.tiltZ * DEG] }, change, cover: null }
      },
      loopPlan: () => loopPlan(),
      loopPaths: () => ({ season: loop.madeFor ?? null }),
      loopHanded: (names) => ({ paths: loop.rawTime ?? null, moment: handedMoment?.rawTime ?? null, uniforms: heldUniforms((stage as unknown as { scene: Parameters<typeof heldUniforms>[0] }).scene, names) }),
      openingPlan: () => openingPlan(),
      sanity: () => acc.invalid(),
      watchSamples: (on, at) => {
        acc.watch = on ? { at: at ?? null, keep: !!at } : null
      },
      sampleFacts: () => acc.samples,
      inside: () => {
        const sim = particles
        const grid = stage.collider(lastSeason)
        let inside = 0
        let outside = 0
        const lim = (INNER_R + 0.05) * (INNER_R + 0.05)
        for (let i = 0; i < sim.count; i++) {
          const x = sim.pos[i * 3]!
          const y = sim.pos[i * 3 + 1]!
          const z = sim.pos[i * 3 + 2]!
          if (x * x + y * y + z * z > lim) outside++
          else if (sampleSdf(grid, x, y, z) < -0.05) inside++
        }
        return { inside, outside, total: sim.count }
      },
      appScript: (name, ask = {}) => scriptPlan(name, ask.from, ask.to),
      async renderAppFrame(name, frameIndex, level, ask = {}) {
        await ready
        const plan = scriptPlan(name, ask.from, ask.to)
        const q = levelById(level)
        const key = [plan.name, plan.from, plan.to, format.id].join(':')
        const index = Math.max(0, Math.min(plan.frameCount - 1, Math.round(frameIndex)))
        const had = replay
        plain()
        particles.use(null)
        if (had && had.key === key && index >= had.run.frame) replay = had
        else {
          await driver.seek(apart, 1 / config.sim.stepHz)
          replay = { key, run: new Replay(driver.sim, plan, format.width / format.height) }
        }
        const run = replay.run
        run.advanceTo(index)
        lastSeason = run.session.season
        const bar = overlay.controlsPx()
        const under = roomUnder(format.height, bar, format.width)
        const pose = run.pose(under)
        const moment = run.moment()
        stage.setQuality?.(stageQuality(q))
        gfx.renderer.info.reset()
        painter.size(format.width, format.height)
        painter.flat = diag !== ''
        painter.paint(pose, moment)
        finish(gfx)
        count(1)
        stage.setQuality?.(stageQuality(topLevel))
        const g = moment.globe
        return { ...run.record(), camera: cameraNumbers(pose), globe: { heightMm: g.y, tiltDeg: [g.tiltX * DEG, g.tiltZ * DEG] }, level: q.id, controlsPx: bar, under, framing: framingOfRig(liveRig(format.width / format.height, 0, 0, under, moment), format.width, format.height) }
      },
      async interfaceState(state, ask = {}) {
        await ready
        return overlay.put(state, ask)
      },
      async simcache(what, budgetSeconds = Infinity, fromSeconds = 0) {
        replay = null
        const t0 = now()
        const every = config.sim.checkpointSeconds
        const longest = Math.max(...Object.keys(config.states).map((k) => stateSeconds(k.replace(/Seconds$/, ''))))
        const runs: { tl: Timeline; seconds: number }[] =
          what === 'film' ? [{ tl: getFilm(), seconds: frameTime(getGrid().frameCount) }] : what === 'stills' ? config.seasons.map((season) => ({ tl: stillTl(season), seconds: longest })) : []
        const totalSeconds = runs.reduce((n, r) => n + r.seconds, 0)
        let checkpoints = 0
        let reached = 0
        let base = 0
        particles.use(null)
        for (const run of runs) {
          for (let t = every; t < run.seconds + every; t += every) {
            const to = Math.min(t, run.seconds)
            if (base + to <= fromSeconds) continue
            if (now() - t0 > budgetSeconds * 1000) return { checkpoints, simulatedSeconds: reached, ms: now() - t0, done: false, totalSeconds }
            await driver.seek(run.tl, to)
            checkpoints++
            reached = base + to
          }
          base += run.seconds
        }
        return { checkpoints, simulatedSeconds: totalSeconds, ms: now() - t0, done: true, totalSeconds }
      },
      frameSamples(kind, i, t) {
        const several = kind === 'film' ? placed.samples(i, t) : null
        if (several) return several
        const travelPx =
          kind === 'film'
            ? shutterTravelPx(frameTime(i), shutter, filmGlobe, frameCamera(i), format.width, format.height)
            : shutterTravelPx(wrapFrame(i) / fpsFilm, shutter, loopGlobe, loopPose, format.width, format.height)
        const even = tierEvenFromPx(t)
        return { samples: framesamples(tierSamples(t), tierMotion(t), () => travelPx), travelPx, even: even !== undefined && travelPx >= even }
      },
      async renderTestShakeFrame(i, t) {
        await ready
        tier = t
        await picture(along(stillTl(config.lookLockUnit)), i / fpsFilm, shutter, hero, tierSamples(t), 200000 + i)
      },
      async renderShakeMoment(shot, at, t) {
        await ready
        tier = t
        const w = config.shake.swapWindow
        const offset = (bar: number) =>
          at === 'swap' ? ((w.fromBeat + w.toBeat) / 2) * (bar / config.film.beatsPerBar) : at === 'landing' ? bar : at === 'landed' ? bar + config.states.landedSeconds : bar + config.shake.settleCheckSeconds
        if (shot === 'test') {
          const o = offset(barSeconds)
          await picture(along(stillTl(config.lookLockUnit)), o, shutter, hero, tierSamples(t), 300000 + Math.round(o * fpsFilm))
          return
        }
        const span = getGrid().spans.find((s) => s.shot.id === shot)
        if (!span || span.shot.kind !== 'shake') throw new Error(`no such shake: ${shot}`)
        const i = span.first + Math.round(offset(span.seconds) * fpsFilm)
        const f = filmShot(t, i, hero)
        await picture(along(getFilm()), frameTime(i), shutter, hero, f.samples, i + 1, f.travel)
      },
      placed,
      async simulate(fromSeconds, seconds) {
        replay = null
        const tl = stillTl(config.defaultSeason)
        particles.use(null)
        await driver.seek(tl, fromSeconds)
        const sim = driver.sim
        const snap = sim.snapshot()
        const t0 = now()
        const steps = Math.round(seconds * config.sim.stepHz)
        sim.advanceTo(sim.step + steps, tl)
        const ms = now() - t0
        const floating = sim.floating()
        sim.restore(snap)
        return { ms, steps, floating }
      },
    },
  }
  return api
}
