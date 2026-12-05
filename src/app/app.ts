import { config, formatById } from '../config'
import type { Assets } from '../core/assets'
import type { AppBridge, AppState, SoundEngine } from '../core/bridge'
import type { Gfx } from '../core/gl'
import type { Params } from '../core/params'
import { loadDetail, stopDetail } from '../core/textures'
import { Governor, levels, stageQuality } from '../core/quality'
import type { Moment, Stage } from '../core/stage'
import type { LoopParticles, SourceSwitch } from '../film/loop'
import { drawOpening, loadOpening, openingLoaded } from '../film/openingPack'
import { barSeconds } from '../film/timeline'
import type { Pose } from '../scene/cameras'
import { seasonShown } from '../shake/change'
import { showCannot } from '../ui/cannot'
import { FRAME, controlsPx, framingOfRig, liveRig, roomUnder, uprightOf } from './framing'
import { Drag, Look, MotionShake, hearDrag, showHand, stirAxis, type Stir } from './gestures'
import type { ContextWatch } from './lost'
import { audioBase, audioIndex, audioShips, loadAudio, loadInterface, loadProbe } from './mounts'
import { Painter } from './painter'
import { Autopilot, LoopPlayer } from './players'
import { createProbe } from './probe'
import { LiveSession, SeasonLoader, type LiveSim } from './session'
import { Zoom, hearZoom } from './zoom'

export interface AppDeps {
  gfx: Gfx
  stage: Stage
  sim: LiveSim
  particles: SourceSwitch
  loop: LoopParticles
  assets: Assets
  params: Params
  ready: Promise<void>
  context?: ContextWatch | null
  /** A page that keeps its visitor out until all of it is ready (src/loader). Every other page has none. */
  gate?: Gate | null
}

/**
 * What the pre-loader holds the page by (src/loader/index.ts). The app loads and makes as it always did, behind the first
 * still: the canvas comes in, under the loader, only once `live` is over, and the controls arrive and a press is answered
 * only once `opened` is over.
 */
export interface Gate {
  /** Over when all the page can ever need is fetched, made and warmed, and the live picture is drawing. */
  live: Promise<void>
  /** Over when a live frame has been drawn and shown under the loader, and the loader begins to go. */
  opened: Promise<void>
  /** Whether the frame that begins draws nothing, because work is done aside in its place. */
  idle(): boolean
  /** A frame that was drawn and counted, by its length in seconds: the same frames the governor hears. */
  frame(seconds: number): void
  /** Over when every file of the picture is in: the sound's files are asked for after it. */
  pictures: Promise<void>
  /** The sound as the app made it, or none where the page has none. */
  sound(engine: SoundEngine | null): void
}

type Playing = AppState['playing']

/** The still the page painted before any of this ran (index.html): the app says where its own globe is, and when it is no longer needed. */
interface FirstStill {
  place(globe: { cx: number; cy: number; r: number }): void
  end(): void
}
declare global {
  interface Window {
    firstStill?: FirstStill
    /** Lays the still of a season as the first was laid, where the page has lost its picture. */
    stillOf?: (season: string) => void
    /** The view a drag turns, shown to a tool on a page that was asked for its diagnostics (`?diag=`), as `liveSim` is. */
    liveLook?: Look
  }
}

const SOUND_ON_AT_START = true
const STEP_BUDGET_MS = (0.7 * 1000) / Math.min(...levels.map((l) => l.minFps))
const STEP_SHARE = 0.4
const SKIP_BUDGET_MS = 14
const FILMS: Playing[] = ['film-a', 'film-b']
const MEASURE_EVERY = 20
const SHAKE_CONTROL = '[data-control="shake"]'
/** How long the canvas may take to come in over the still before its fade is cut short. */
const REVEAL_MS = 1500
const CONTROL = 'button, a[href], input, select, textarea, summary, [role="button"], [contenteditable=""], [contenteditable="true"]'

/**
 * The canvas is out of sight until its first whole picture (index.html). Over the still it comes in softly, a picture over a
 * picture of itself; a film or the loop has no still under it and starts at once, on its first frame. The still goes only
 * from under a canvas in full sight. A fade keeps the time of the page's frames and the wait the time of the wall: where
 * frames are few the wait is over on a canvas that has hardly begun to show, so the fade is cut short as the still goes.
 * What it gives back keeps the still where it is: for a canvas that lost its picture while it came in.
 */
export function reveal(canvas: HTMLCanvasElement, page: Pick<Window, 'firstStill' | 'setTimeout'>, gone: () => void, when?: Promise<void>): () => void {
  let over = false
  const done = (): void => {
    if (over) return
    over = true
    canvas.style.transition = 'none'
    gone()
    page.firstStill?.end()
  }
  const show = (): void => {
    if (page.firstStill) {
      canvas.addEventListener('transitionend', done, { once: true })
      page.setTimeout(done, REVEAL_MS)
    } else done()
    canvas.dataset.live = ''
  }
  // Behind a pre-loader (`when`) the canvas comes in when the whole page is ready, not at its first picture, and never
  // once the picture is gone: the still is kept then, and the canvas stays out of sight.
  if (when) void when.then(() => over || show())
  else show()
  return () => void (over = true)
}

export function startApp(d: AppDeps): AppBridge {
  const { gfx, stage, sim, params } = d
  const doc = document.documentElement
  doc.dataset.audio = 'none'
  const canvas = gfx.canvas
  const app = document.getElementById('app') ?? document.body
  const ui = document.getElementById('ui')
  const opening = document.getElementById('opening')
  const painter = new Painter(gfx, stage)
  const governor = new Governor(params.quality)
  const look = new Look()
  const drag = new Drag(look)
  if (params.diag) window.liveLook = look
  const zoom = new Zoom()
  const motion = new MotionShake()
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
  const screen = formatById(params.format)
  const probing = params.mode === 'probe'
  const fns = new Set<(s: AppState) => void>()
  const now = (): number => performance.now()
  let markFirst: () => void = () => undefined
  const afterFirstPicture = new Promise<void>((resolve) => (markFirst = resolve))

  let playing: Playing = params.mode === 'autopilot' ? (params.which === 'a' ? 'film-a' : 'film-b') : params.mode === 'loop' ? 'loop' : 'live'

  // Loading. With `assets.firstOnly` (the live page) the first picture is drawn from what it needs: the models, the small pictures
  // and the `.first.` file of every large one. The whole pictures follow as soon as it is drawn, then the other seasons, one at a
  // time, with their whole pictures at once. A season the visitor asks for before its turn starts at once, from its first files.
  const progressive = d.assets.firstOnly
  const detail = (): Promise<void> => loadDetail(d.assets).catch(() => undefined)
  const loader = new SeasonLoader(
    params.season,
    (season, asked) =>
      d.ready.then(() => {
        d.assets.firstOnly = progressive && asked
        return d.stage.prepare?.(season) ?? d.assets.loadGroup(season)
      }),
    () => void (ready && detail()),
    progressive ? afterFirstPicture.then(detail) : Promise.resolve(),
  )
  if (progressive) void afterFirstPicture.then(() => (doc.dataset.detail = 'loading')).then(() => loader.all).then(detail).then(() => (doc.dataset.detail = 'ready'))
  void afterFirstPicture
    .then(() => (doc.dataset.made = 'making'))
    .then(() => loader.all)
    .then(() => d.stage.settled?.())
    .then(() => (doc.dataset.made = 'ready'))
  let session = new LiveSession(sim, params.season, loader.ready)
  let autopilot: Autopilot | null = null
  let looping: LoopPlayer | null = null
  let ready = false
  // Behind a pre-loader the page is not the visitor's yet: no controls, and no press is answered, until its gate opens.
  let open = !d.gate
  let diagnostic = ''
  let engine: SoundEngine | null = null
  let soundAvailable = audioShips
  let soundOn = SOUND_ON_AT_START
  let track: HTMLAudioElement | null = null
  let sent = ''
  let last: number | null = null
  let count = 0
  let drawn = 0
  let openingFrame = -1
  let restarts = 0
  let box = ''
  let asked = false
  let onFrame: ((seconds: number) => void) | null = d.gate?.frame ?? null
  let told = params.season
  let stepMs = 0
  let budget = STEP_BUDGET_MS
  let controls: Awaited<ReturnType<typeof loadInterface>> = null
  let mounted = false
  let bar: number | null = null
  let barFor = ''
  let room = -1
  let roomFor = ''
  let face: { dispose(keep?: boolean): HTMLElement | null } | null = null
  let shown = params.season
  let next = 0
  let gone = false
  // The season of the still that a lost context left on the page (see `stand` below): the marks show that one lit.
  let laid: string | null = null
  let keepStill: () => void = () => undefined

  // A page whose picture is gone names the season of its still and no change under way: nothing moves on it any more.
  const state = (): AppState => ({
    ready: ready && open,
    season: laid ?? session.season,
    target: gone ? null : session.target,
    busy: !gone && playing === 'live' && session.busy,
    quality: governor.level.id,
    auto: governor.auto,
    soundAvailable,
    soundOn: soundAvailable && soundOn,
    reducedMotion: session.reduced,
    diagnostic,
    near: !gone && playing === 'live' && zoom.asked > 0 ? zoom.asked : undefined,
    state: playing === 'live' ? session.stateName : '',
    playing,
    lost: gone,
  })

  const tell = (): void => {
    const s = state()
    const key = JSON.stringify(s)
    if (key === sent) return
    sent = key
    for (const fn of [...fns]) fn(s)
  }

  const applyLevel = (): void => {
    if (gone) return
    stage.setQuality?.(stageQuality(governor.level))
    governor.rest()
  }

  const fit = (): void => {
    const w = app.clientWidth || window.innerWidth
    const h = app.clientHeight || window.innerHeight
    let cw = w
    let ch = h
    let ratio = Math.min(window.devicePixelRatio || 1, governor.level.pixelRatioCap)
    if (playing !== 'live') {
      const aspect = screen.width / screen.height
      cw = Math.min(w, h * aspect)
      ch = cw / aspect
      ratio = Math.min(ratio, screen.width / cw)
    }
    const next = `${cw}:${ch}:${w}:${h}`
    if (next !== box) {
      box = next
      for (const el of [canvas, opening]) {
        if (!el) continue
        el.style.position = 'absolute'
        el.style.inset = 'auto'
        el.style.left = `${(w - cw) / 2}px`
        el.style.top = `${(h - ch) / 2}px`
        el.style.width = `${cw}px`
        el.style.height = `${ch}px`
      }
    }
    if (painter.size(cw * ratio, ch * ratio)) governor.rest()
  }

  // The controls where they will stand, whether or not they are there yet: the camera keeps room for them from its first
  // picture, so the globe does not move when they come. They are measured on a copy that is taken away again before anything
  // is painted: a copy is not hidden, and it does not rise into place as the controls do when they arrive. Before the
  // interface is mounted it is mounted for the copy alone.
  const controlsAtRest = (): number | null => {
    if (!ui) return null
    const trial = mounted ? null : (controls?.mountInterface(ui, bridge) ?? null)
    const copies = [...ui.children].filter((el) => el.querySelector(SHAKE_CONTROL)).map((el) => el.cloneNode(true) as HTMLElement)
    for (const copy of copies) {
      for (const el of copy.querySelectorAll<HTMLElement>('[hidden]')) if (el.querySelector(SHAKE_CONTROL)) el.hidden = false
      ui.append(copy)
    }
    const px = controlsPx(ui, app)
    for (const copy of copies) copy.remove()
    trial?.dispose()
    return px
  }

  const arriving = (): boolean => !!ui?.getAnimations?.({ subtree: true }).some((a) => a.playState === 'running' && !(a instanceof CSSAnimation) && !(a instanceof CSSTransition))

  const measure = (size: string): void => {
    bar = (ui?.dataset.interface === 'shown' && !arriving() ? controlsPx(ui, app) : controlsAtRest()) ?? bar
    barFor = size
    doc.dataset.controls = bar === null ? '' : String(bar)
  }

  const under = (dt: number): number => {
    if (playing !== 'live') return 0
    const w = app.clientWidth || window.innerWidth
    const h = app.clientHeight || window.innerHeight
    const size = `${w}:${h}`
    if (size !== barFor || (count % MEASURE_EVERY === 0 && ui?.dataset.interface === 'shown' && !session.busy)) measure(size)
    const want = roomUnder(h, bar, w)
    if (room < 0 || size !== roomFor) room = want
    else if (!session.busy) room += (want - room) * (1 - Math.exp(-dt * FRAME.easeRate))
    roomFor = size
    return room
  }

  // On which side of the upright branch the picture stands (src/app/framing.ts, `uprightOf`). The live picture stands on
  // the page's own, by its size in CSS pixels as `fit` reads it. The buffer's sides are that size times the pixel ratio of
  // the quality's level, each rounded for itself: beside the branch its aspect lies over it at one level and under it at
  // the next, and a camera that went by it turned by `narrowYawDeg` and back as the governor changed the level, on a page
  // nobody had resized. A film is drawn in its own shape whatever the page's: there the buffer's aspect says it, as before.
  const upright = (): boolean =>
    playing === 'live' ? uprightOf(app.clientWidth || window.innerWidth, app.clientHeight || window.innerHeight) : painter.width / Math.max(1, painter.height) < FRAME.narrowAspect

  // The still under the canvas sits where the first picture will draw the globe: the same camera, fitted to the same screen with
  // the same room under it, so the live picture comes in over a picture of itself. The room is the measured one, with or
  // without a still: the first picture is drawn with it.
  const placeStill = (): void => {
    if (playing !== 'live') return
    const w = app.clientWidth || window.innerWidth
    const h = app.clientHeight || window.innerHeight
    measure(`${w}:${h}`)
    const first = window.firstStill
    if (!first) return
    const ratio = Math.min(window.devicePixelRatio || 1, governor.level.pixelRatioCap)
    const aspect = Math.max(2, Math.round(w * ratio)) / Math.max(2, Math.round(h * ratio))
    first.place(framingOfRig(liveRig(aspect, 0, 0, roomUnder(h, bar, w), null, upright()), w, h).globe)
  }

  const muted = (): boolean => gone || !soundOn || playing !== 'live'

  const unlock = (): void => {
    if (gone) return
    const active = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation
    if (active && !active.hasBeenActive) return
    if (engine?.available()) void engine.unlock()
    if (track && track.paused && soundOn && FILMS.includes(playing)) startTrack()
  }

  const startTrack = (): void => {
    if (gone || !track || !autopilot) return
    const t = Math.max(0, autopilot.seconds + (playing === 'film-a' ? autopilot.lead : 0))
    try {
      track.currentTime = t
    } catch {
      return
    }
    track.muted = !soundOn
    void track.play().catch(() => undefined)
  }

  const stopTrack = (): void => {
    track?.pause()
    track = null
  }

  const filmSound = (): void => {
    stopTrack()
    const entry = audioIndex && (audioIndex.loops[playing] ?? audioIndex.sprites[playing])
    if (!entry || !FILMS.includes(playing) || params.shot) return
    track = new Audio(audioBase() + entry.file)
    track.preload = 'auto'
    void afterFirstPicture.then(startTrack)
  }

  const start = (what: Playing): void => {
    playing = what
    autopilot = null
    looping = null
    d.particles.use(null)
    if (opening) opening.hidden = true
    openingFrame = -1
    look.yaw = 0
    look.pitch = 0
    zoom.reset()
    box = ''
    room = -1
    if (what === 'live') {
      const season = session.season
      sim.reset()
      session = new LiveSession(sim, season, loader.ready)
      session.reduced = reduce.matches
    } else if (what === 'loop') looping = new LoopPlayer(d.particles, d.loop, session.season)
    else autopilot = new Autopilot(sim, what === 'film-a', params.shot)
    restarts = autopilot?.restarts ?? 0
    engine?.setMuted(muted())
    filmSound()
    governor.rest()
  }

  const shake = (to: string | null): boolean => {
    if (gone || playing !== 'live' || !ready) return false
    // Behind a pre-loader no press is answered before its gate opens.
    if (!open) return false
    const season = to === null ? session.shake() : session.goTo(to)
    if (!season) return false
    loader.hold(season, d.stage.expect?.(season))
    if (!loader.ready(season)) void loader.want(season).catch(() => undefined)
    told = season
    if (session.reduced) engine?.setSeason(season)
    else engine?.shake(season, barSeconds)
    tell()
    return true
  }

  const stir = (s: Stir | null): void => {
    if (!s || gone || playing !== 'live') return
    const aspect = painter.width / Math.max(1, painter.height)
    sim.stir?.(...stirAxis(s, liveRig(aspect, look.yaw, look.pitch, 0, null, upright()).yawDeg))
  }

  const onMotion = (e: DeviceMotionEvent): void => {
    if (gone) return
    const own = e.acceleration
    const all = e.accelerationIncludingGravity
    const a = own && own.x !== null ? own : all
    if (!a || a.x === null) return
    if (motion.feed(a.x ?? 0, a.y ?? 0, a.z ?? 0, e.timeStamp / 1000, a !== own)) shake(null)
  }

  const askMotion = (): void => {
    if (asked || gone) return
    asked = true
    const source = (window as Window & { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent
    if (!source || typeof source.requestPermission !== 'function') return
    source
      .requestPermission()
      .then((answer) => {
        if (answer === 'granted') window.addEventListener('devicemotion', onMotion)
      })
      .catch(() => undefined)
  }

  const bridge: AppBridge = {
    state,
    subscribe(fn) {
      fns.add(fn)
      return () => {
        fns.delete(fn)
      }
    },
    shake() {
      if (shake(null)) engine?.tick()
    },
    goTo(season) {
      if (shake(season)) engine?.tick()
    },
    setSound(on) {
      if (gone) return
      soundOn = on
      if (engine?.available()) {
        void engine.unlock()
        engine.setMuted(muted())
        if (on) engine.chime()
        else engine.tick()
      }
      if (track) {
        track.muted = !on
        if (on && track.paused) startTrack()
      }
      tell()
    },
    setQuality(level) {
      if (gone) return
      governor.fix(level)
      applyLevel()
      engine?.tick()
      tell()
    },
    setSeason(season) {
      if (gone || !config.seasons.includes(season)) return
      session.jump(season)
      if (looping) looping = new LoopPlayer(d.particles, d.loop, season)
      told = season
      engine?.setSeason(season, true)
      engine?.tick()
      tell()
    },
    setState(name) {
      if (gone || playing !== 'live') return
      session.setState(name)
      engine?.tick()
      tell()
    },
    setDiagnostic(view) {
      if (gone) return
      diagnostic = view === 'none' ? '' : view
      stage.setDiagnostic(diagnostic)
      painter.flat = diagnostic !== ''
      engine?.tick()
      tell()
    },
    play(what) {
      if (gone) return
      const go = (): void => {
        if (gone) return
        start(what)
        engine?.tick()
        tell()
      }
      const waits = [...(FILMS.includes(what) && !config.seasons.every(loader.ready) ? [loader.all] : []), ...(what === 'film-a' && !openingLoaded() ? [loadOpening()] : [])]
      if (waits.length) void Promise.all(waits).then(go)
      else go()
    },
    activity: () => undefined,
  }

  const frame = (ms: number): void => {
    if (gone) return
    next = requestAnimationFrame(frame)
    const dt = last === null ? 0 : Math.max(0, (ms - last) / 1000)
    last = ms
    // Behind a pre-loader a frame nobody sees is not drawn while the seasons are made: the making takes its time instead.
    if (d.gate?.idle()) return
    fit()
    const seed = 1 + (count++ % 600) * 0.618
    let pose: Pose
    let moment: Moment
    if (autopilot) {
      const f = autopilot.frame(dt, seed)
      if (autopilot.restarts !== restarts) {
        restarts = autopilot.restarts
        if (track) startTrack()
      }
      if (opening) {
        if (f.opening === null) opening.hidden = true
        else if (f.opening !== openingFrame) {
          drawOpening(opening, f.opening)
          opening.hidden = false
        }
      }
      openingFrame = f.opening ?? -1
      pose = f.pose
      moment = f.moment
    } else if (looping) {
      const f = looping.frame(dt, seed)
      pose = f.pose
      moment = f.moment
    } else {
      const t0 = now()
      const wasBusy = session.busy
      const wasShaking = session.shaking !== null
      let mix = 1
      budget = Math.max(STEP_BUDGET_MS, STEP_SHARE * (dt * 1000 - stepMs))
      if (session.skipping) session.skip(() => now() - t0, SKIP_BUDGET_MS)
      else mix = session.tick(dt, () => now() - t0 > budget)
      stepMs = now() - t0
      look.tick(dt)
      if (session.shaking?.holdBeats) engine?.shake(told, Number.POSITIVE_INFINITY)
      if (wasShaking && !session.shaking) engine?.setSeason((told = session.season))
      if (wasBusy && !session.busy) {
        governor.rest()
        if (told !== session.season) engine?.setSeason((told = session.season))
      }
      moment = session.moment(mix, seed)
      // The wheel's share of the way to the nearest stop (src/app/zoom.ts). At none the camera is the one below, as it was.
      const aspect = painter.width / Math.max(1, painter.height)
      zoom.tick(dt, session.reduced)
      pose = zoom.pose(liveRig(aspect, look.yaw, look.pitch, under(dt), moment, upright()), aspect, app.clientHeight || window.innerHeight, moment)
    }
    painter.paint(pose, moment)
    // A frame that is run after the context went, before the page is told, drew nothing. It is not the picture on show, and
    // it is not counted: counted, it could be the second frame, at which the canvas comes in, and a canvas that holds
    // nothing would fade in over the first still. The context is read once a frame, before the count.
    const season = seasonShown(null, moment, gfx.gl)
    if (season !== null) {
      shown = season
      drawn++
      if (drawn === 2) {
        ready = true
        doc.dataset.firstPicture = '1'
        keepStill = reveal(canvas, window, () => window.removeEventListener('resize', placeStill), d.gate?.live)
        markFirst()
        governor.rest()
      } else if (ready && dt > 0) {
        onFrame?.(dt)
        if (!session.skipping && !d.stage.awaited?.() && governor.frame(dt)) applyLevel()
      }
    }
    tell()
  }

  canvas.style.touchAction = 'none'
  // A drag turns the view and may stir the liquid. It is handed nothing of the sound: a drag starts none (Order 689, A).
  const hand = hearDrag(canvas, drag, { open: () => !gone && playing === 'live', stirred: stir, wide: () => app.clientWidth || window.innerWidth })
  hearZoom(zoom, canvas, window, {
    // Behind a pre-loader the wheel, the two fingers and the keys move nothing before its gate opens, as no press does.
    open: () => !gone && playing === 'live' && ready && open,
    twoFingers: () => hand.drop(),
  })
  // The pointer over the picture: the open hand where a drag can begin, the closed hand while one is held; the arrow of
  // the page's sheet while the loader stands, while a film plays and on a notice (Order 693, M7). It is asked again with
  // every new word to the interface: when the gate opens, when a film begins or ends, when the picture is gone.
  fns.add(showHand(canvas, look, () => !gone && playing === 'live' && ready && open))

  window.addEventListener('keydown', (e) => {
    if (gone) return
    unlock()
    if (e.defaultPrevented || e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey) return
    const t = e.target
    if (t instanceof Element && t.closest(CONTROL)) return
    e.preventDefault()
    if (!e.repeat) shake(null)
  })
  const gesture = (): void => {
    if (gone) return
    unlock()
    askMotion()
  }
  window.addEventListener('pointerdown', (e) => e.pointerType === 'mouse' && unlock(), { capture: true, passive: true })
  window.addEventListener('pointerup', gesture, { capture: true, passive: true })
  window.addEventListener('touchend', gesture, { capture: true, passive: true })
  window.addEventListener('click', gesture, { capture: true, passive: true })

  const source = (window as Window & { DeviceMotionEvent?: { requestPermission?: unknown } }).DeviceMotionEvent
  if (source && typeof source.requestPermission !== 'function') window.addEventListener('devicemotion', onMotion)

  const still = (): void => {
    if (gone) return
    session.reduced = reduce.matches
    tell()
  }
  reduce.addEventListener('change', still)
  session.reduced = reduce.matches

  if (params.diag) bridge.setDiagnostic(params.diag)
  if (playing !== 'live') start(playing)
  applyLevel()
  // The interface is fetched beside the first files, not after the first picture: its controls are measured before a frame is
  // drawn. The page has laid the still by its own reckoning of them, and the app places it only once it has measured.
  const interfaceLoaded = probing ? Promise.resolve() : loadInterface().then((m) => void (controls = m))
  if (playing === 'live') {
    void interfaceLoaded.then(() => {
      window.addEventListener('resize', placeStill)
      placeStill()
    })
  } else window.firstStill?.end()

  void Promise.all([d.ready, (FILMS.includes(playing) ? loader.all : loader.first).catch(() => undefined), interfaceLoaded, playing === 'film-a' ? loadOpening() : null]).then(() => (next = requestAnimationFrame(frame)))

  // The browser took the context away (src/app/lost.ts). All that asks the card stands, the sound with it: it does not play on
  // over a still. The still of the season last drawn is laid as the first picture was, and the canvas goes from over it in
  // the same step, so that no frame shows what a browser leaves in a canvas it has emptied. It is the picture the visitor
  // had: a shake that was asked for and had not changed the season yet leaves the still of the season it began in, and in
  // the middle of a change it is the season whose miniature the frame drew (src/shake/change.ts, `seasonDrawn`). The load
  // that follows brings the season of the still. The first still is that picture already where it has not gone yet. The
  // controls stay, and do nothing: every way in, a key, a press, a touch, the device's motion and its permission, the menu
  // and the reduced motion setting, ends at `gone` before it has done anything, and the interface is told (`lost`).
  // The time the page stands behind its loader is no time since its load: a page that loaded itself after a loss and
  // loses its picture again before it was opened stays, however long that load took (src/app/lost.ts, `loads`).
  if (d.gate) d.context?.loads(d.gate.opened)
  d.context?.answerWith({
    stand(): string {
      const season = shown
      gone = true
      laid = season
      cancelAnimationFrame(next)
      keepStill()
      stage.stop?.()
      stopDetail()
      sim.stop?.()
      engine?.setMuted(true)
      track?.pause()
      hand.drop()
      // A film's opening is drawn over the canvas: it goes with it, and the still is the whole picture.
      if (opening) opening.hidden = true
      if (!window.firstStill || season !== params.season) window.stillOf?.(season)
      if (playing === 'live') {
        window.addEventListener('resize', placeStill)
        placeStill()
      }
      // The still lies at the farthest stop. A view that was nearer comes back to it in one move (src/app/zoom.ts): the
      // glass of the still is where `placeStill` has just laid it. A film or the loop was never nearer and nothing moves.
      // The watch is told when the still has come: the page is not loaded again in the middle of its way.
      const w = app.clientWidth || window.innerWidth
      const h = app.clientHeight || window.innerHeight
      d.context?.hold(zoom.home(document.getElementById('first'), () => framingOfRig(liveRig(painter.width / Math.max(1, painter.height), 0, 0, roomUnder(h, bar, w), null, upright()), w, h).globe, w, h, reduce.matches))
      delete canvas.dataset.live
      tell()
      return season
    },
    cannot(): void {
      if (!ui) return
      // The notice came with the page: nothing is asked of the network at the moment the page must stay. The status node
      // that the interface mounted with the controls stays, and the words are put into it (src/ui/cannot.ts).
      showCannot(ui, 'lost', face?.dispose(true) ?? null)
    },
  })

  void afterFirstPicture.then(async () => {
    if (probing) {
      const [m, card] = await Promise.all([loadProbe(), import('../core/maths')])
      if (m && ui && !gone) {
        m.mountProbe(
          ui,
          createProbe({
            setLevel(id) {
              governor.fix(id)
              applyLevel()
              tell()
            },
            shake: () => void shake(null),
            onFrame: (fn) => (onFrame = fn),
            graphics: () => gfx.caps.renderer,
            maths: () => card.mathsReport(gfx),
            glass: () => card.glassReport(gfx, framingOfRig(liveRig(painter.width / Math.max(1, painter.height), look.yaw, look.pitch, under(0), null, upright()), painter.width, painter.height).globe),
          }),
        )
      }
    } else if (controls && ui) {
      face = controls.mountInterface(ui, bridge)
      mounted = true
    }
    // Behind a pre-loader the sound is last: its script and its files are asked for when every file of the picture is in.
    // A page that will have no sound says so to its gate, which else would wait for one.
    if (d.gate) {
      if (audioShips && !probing && !gone) await d.gate.pictures
      if (!audioShips || probing || gone) d.gate.sound(null)
    }
    if (!audioShips || probing || gone) return
    const audio = await loadAudio()
    // The sound that arrives after the picture is gone is not made: a page on its still plays nothing.
    if (gone) return
    if (!audio) {
      soundAvailable = false
      tell()
      return void d.gate?.sound(null)
    }
    engine = audio.createSoundEngine({
      index: audioIndex,
      baseUrl: audioBase(),
      afterFirstPicture,
      seasons: [...config.seasons],
      // A sound that the loader gave up is a sound this page has not: its control leaves, as where no sound came.
      onWaived: () => {
        soundAvailable = false
        tell()
      },
    })
    soundAvailable = engine.available()
    engine.setSeason((told = session.target ?? session.season), true)
    engine.setMuted(muted())
    tell()
    d.gate?.sound(engine)
  })

  // The gate opens: the page is the visitor's from here on. The canvas came in under the loader before this (`reveal`,
  // `live`); the interface is told now, and its controls arrive as the loader goes. The loader hears no more frames.
  void d.gate?.opened.then(() => {
    open = true
    onFrame = null
    tell()
  })

  return bridge
}
