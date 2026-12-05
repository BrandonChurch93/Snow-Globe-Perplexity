import { startApp } from './app/app'
import { bornThenLost, ContextWatch, drewBefore } from './app/lost'
import { createOverlay } from './app/overlay'
import { config } from './config'
import { createShowcase, type Showcase } from './capture/showcase'
import { Assets } from './core/assets'
import { createGfx, NoContext } from './core/gl'
import { meshLevelOf, setMeshLevel } from './core/models'
import { readParams } from './core/params'
import { isLevel, levelById, topLevel } from './core/quality'
import type { SdfGrid, Stage } from './core/stage'
import { SourceSwitch } from './film/loop'
import { dropLoader, giveUp, handOver, pageHost } from './loader/host'
import { httpStore, SimDriver } from './particles/driver'
import { ParticleEngine } from './particles/engine/engine'
import { Padded } from './particles/engine/live'
import { lazyLoop, LoopPaths } from './particles/engine/loop'
import { LiveRunner, spawnEngineWorker } from './particles/engine/remote'
import type { Emitter } from './particles/engine/sdf'
import { createStage, MADE_ORDER } from './scene/createStage'
import { showCannot } from './ui/cannot'

declare global {
  interface Window {
    showcase: Showcase
    liveSim?: LiveRunner
    /** Set by a tool before any script of the page runs (tools/lib/shaders.mjs): the page it draws from asks the shader compiler. */
    shaderCheck?: boolean
    /**
     * The page's last word for the page's first script (index.html; Order 693, M4), which hears the browser report
     * that this script failed as it started. Not there before the watch of the context is; null once the page has said
     * its words, or the app is there to answer for it.
     */
    lastWord?: (() => void) | null
  }
}

/** The longest the app waits for the page's own first frame before it sets up: a page that is given no frames is not waited for. */
const PAGE_FRAME_MS = 100

const params = readParams(location.search)
const canvas = document.getElementById('view') as HTMLCanvasElement
const capture = params.mode === 'capture'
// The page a visitor opens lets him in when all of it is ready, behind a pre-loader (src/loader). Its script is asked for
// here, by the live page alone, while the page's own first frame is waited for. A page that captures, a film, the loop,
// the probe and a page held at its first files never ask for it: they run what they ran before.
// The loader lives with the still the page has laid (index.html). A page that is given no table of stills has laid none:
// the tool that makes the stills opens the page so, holds its files back and keeps what it draws (tools/poster.mjs).
// Such a page is not the visitor's, and it runs what it ran before as well.
const gated = params.mode === 'live' && new URLSearchParams(location.search).get('detail') !== 'first' && window.firstStill !== undefined
const loading = gated ? import('./loader/index').catch(() => null) : null
// The page paints a still of the season before any of this runs (index.html). On a load from the cache this script is at hand
// before the page's first frame, and setting up the graphics would hold that frame back: the page's frame goes first.
if (!capture && document.visibilityState === 'visible') {
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0))
    setTimeout(resolve, PAGE_FRAME_MS)
  })
}
// The pre-loader's script is waited for before the graphics are set up: from the context that is made to the app that
// answers for it nothing is waited for, so a context the browser takes away is answered whenever it goes. No clock runs
// beside this wait (Order 693, M4): a script that is slow is waited for, as the files are. One that the browser reports
// as failed is no loader (`loading`), and the page answers that at its end (`giveUp`).
const loader = loading ? await loading : null
// A page that draws for a visitor answers a context the browser takes away (src/app/lost.ts) and does not ask the compiler
// what it said of a shader (src/core/gl.ts). A capture page is watched by its tool, which reads both. A tool that draws
// from a visitor's route and reads the console keeps the compiler's question by a mark it sets on the window before this
// script runs (tools/lib/shaders.mjs). No address carries that mark and nothing in the page sets it; the page is the
// visitor's in all else.
const visitor = !capture
const context = visitor ? new ContextWatch(canvas) : null
/**
 * The page's last word (Order 688, A1): it stays as it stands and says so. Asked for by a loader that is held and
 * hears nothing (src/loader/index.ts, src/loader/host.ts): a loss that could not be signalled, a load of the page's
 * own that never began. The watch stands the page still and says the words of a globe that stopped (src/app/lost.ts,
 * `stop`); where no app is there to say them, they are written here.
 */
const stay = (): void => {
  try {
    context?.stop()
  } catch {
    // The words below.
  }
  const ui = document.getElementById('ui')
  if (ui && document.documentElement.dataset.cannot === undefined) showCannot(ui, 'lost')
}
/**
 * The same word for the page's first script (index.html; Order 693, M4), from here until the app is there to answer.
 * That script hears the browser report an error this one threw as it started, lays the still where none lies and takes
 * the loader's nodes out. A loader that has begun is told here: it counts nothing more, and goes as it goes where the
 * page stays (src/loader/index.ts, `stays`).
 */
let counting: { stays(): void } | null = null
if (visitor) {
  window.lastWord = (): void => {
    stay()
    counting?.stays()
  }
}
const made = (() => {
  try {
    return createGfx(canvas, { deny: params.deny, preserve: capture, visitor, shaderCheck: window.shaderCheck === true })
  } catch (e) {
    const ui = document.getElementById('ui')
    // The loader stands in the page from its first paint (index.html). A page that is given no context loads nothing:
    // the loader is handed over, and goes by its fade when the notice has come (src/loader/host.ts, `handOver`). It is
    // not cut away. A page that shows no notice has no loader either.
    if (!capture && ui) handOver(document)
    else dropLoader(document)
    // A tab that loaded itself after a loss drew the globe before: there the notice says that the globe stopped. On the
    // address of a film or of the loop no first still is laid (index.html): such a tab is given the still of its season,
    // a whole picture under the words, as the live page has.
    const before = !capture && drewBefore()
    if (before && !window.firstStill) window.stillOf?.(params.season)
    // A context that was born and then lost is not a browser that cannot draw (Order 680, S1): there too the notice
    // says that the globe stopped. The words of a browser that cannot draw are kept for a canvas that is given no
    // context at all; such a canvas is not asked a second time.
    const stopped = before || (!capture && !(e instanceof NoContext) && bornThenLost(canvas))
    // The notice is part of this script: a page that is given no context has its words though the network is gone.
    if (!capture && ui) showCannot(ui, stopped ? 'lost' : 'cannot')
    // A capture page is watched by its tool, which reads the error. A visitor's page has answered it whole, in its
    // words: the error is not thrown on, so the browser has nothing to log as uncaught. A context that is lost at
    // its birth is such a case: the renderer throws at its first read of it (src/core/gl.ts).
    if (capture) throw e
    return null
  }
})()
// A visitor's page that was given no context has said its words: the page's first script has nothing to add to them.
if (!made) window.lastWord = null
// A visitor's page that was given no context ends here, on its words: nothing below this line runs for it.
const gfx = made ?? (await new Promise<never>(() => undefined))
// The loader stands before the first file is asked for, so that it counts every byte.
const pre = loader?.begin(canvas, stay) ?? null
counting = pre
const assets = new Assets()
// The live page draws its first picture from what that picture needs and fetches the rest behind it (src/app/app.ts). Every other
// page waits for the whole set. `detail=first` holds any page at the first files: `npm run firstlook` measures what they cost with it.
assets.firstOnly = params.mode === 'live' || new URLSearchParams(location.search).get('detail') === 'first'
const ready = assets.init(params.assets, !capture).then(() => assets.loadGroup('shared'))
const named = isLevel(params.quality) ? levelById(params.quality) : null

/**
 * A stage that is told a quality level tells the models: the meshes of the web set have lighter lists of triangles for the
 * lower levels (src/core/models.ts). This holds on every page, so a picture the harness draws through the app's path at a
 * level draws what a visitor at that level gets. A page that is never told a level draws the full meshes.
 */
function levelled(stage: Stage): Stage {
  const set = stage.setQuality?.bind(stage)
  if (set)
    stage.setQuality = (q) => {
      set(q)
      setMeshLevel(meshLevelOf(q))
    }
  return stage
}

const colliderOf = (stage: Stage) => (season: string): SdfGrid => stage.collider(season)
const emittersOf = (stage: Stage): Record<string, Emitter[]> => Object.assign({}, ...config.seasons.map((s) => stage.emitters(s)))

if (capture) {
  // The page keeps the canvas out of sight until the app has drawn its first picture (index.html). A capture page has no such
  // moment: its pictures are read as they are made, and a stage shot must find the canvas there.
  canvas.style.transition = 'none'
  canvas.style.opacity = '1'
  const fraction = named ? named.particleFraction : 1
  const sim = new ParticleEngine({ season: config.defaultSeason, fraction })
  const particles = new SourceSwitch(sim)
  const stage = levelled(createStage(gfx, particles, assets, MADE_ORDER))
  const collider = colliderOf(stage)
  const emitters = emittersOf(stage)
  sim.setCollider(collider, emitters)
  sim.reset()
  // The card loop's paths: the card's season at rest (src/film/loop.ts, cardSeason), made when a loop frame is first asked for.
  const loop = lazyLoop((season) => LoopPaths.fromRest(season, { fraction, collider, emitters }))
  document.body.style.overflow = 'auto'
  const store = params.simcache ? httpStore(new URL('__simcache', document.baseURI).href.replace(/\/$/, '')) : null
  const driver = new SimDriver(sim, store, __ENGINE_HASH__)
  const prepared = ready.then(() => Promise.all(config.seasons.map((s) => stage.prepare?.(s)))).then(() => undefined)
  const showcase = createShowcase({ gfx, stage, driver, assets, format: params.format, particles, loop, overlay: createOverlay(document.getElementById('ui')) }, prepared)
  stage.resize(gfx.canvas.width, gfx.canvas.height)
  if (params.diag) showcase.setDiagnostic(params.diag)
  window.showcase = showcase
} else {
  const level = named ?? topLevel
  const onWorker = params.mode === 'live' && new URLSearchParams(location.search).get('sim') !== 'main'
  const sim = new LiveRunner({ season: params.season, fraction: level.particleFraction, spawn: onWorker ? spawnEngineWorker : null })
  const particles = new SourceSwitch(sim.source)
  const stage = levelled(createStage(gfx, particles, assets))
  const collider = colliderOf(stage)
  const emitters = emittersOf(stage)
  sim.setCollider(collider, emitters)
  // A season's collider may read that season's models (spring's boulders come with its village), so the engine takes the
  // season the page opens on when the stage has prepared it, and a reset asked before then (a film's player resets the
  // engine as it starts) waits for it. The app asks for the same preparation and draws nothing before it.
  sim.hold()
  void ready
    .then(() => stage.prepare?.(params.season))
    .then(() => sim.release(params.season))
    .catch(() => undefined)
  const setQuality = stage.setQuality?.bind(stage)
  if (setQuality) {
    stage.setQuality = (q) => {
      setQuality(q)
      sim.setFraction(q.particleFraction)
    }
  }
  // The loop's paths are made for the season the loop plays: the one the page opens on, and after that the one its player is
  // given, once the stage has prepared that season's collider.
  const loop = lazyLoop(
    (season) => {
      const rest = new ParticleEngine({ season, fraction: sim.active / sim.source.count, collider, emitters })
      rest.reset()
      return new LoopPaths(rest)
    },
    { first: params.season, view: (paths) => new Padded(paths), ready: (season) => ready.then(() => stage.prepare?.(season)) },
  )
  if (params.diag) window.liveSim = sim
  const bridge = startApp({ gfx, stage, sim, particles, loop, assets, params, ready, context, gate: pre?.gate })
  // A load that is given up for a part that did not come within the loader's waits may be made once more when that
  // part has come whole (Order 693, M9): the loader names what was in the air, and the watch of the picture answers it.
  pre?.attach({ gfx, stage, sim, assets, bridge, ready, params, host: pageHost, late: (came) => context?.late(came) })
  // The app is there to answer for the page from here on (src/app/lost.ts, src/loader/index.ts): the page's first
  // script adds no word to an error that is reported later (index.html).
  window.lastWord = null
  // A visitor's page that is not given its loader cannot be held until all of it is ready, and it is not opened half
  // ready: its picture is given up once the app is there to answer, and the page answers as it answers a picture that
  // is gone (src/loader/host.ts, src/app/lost.ts).
  if (gated && !pre) giveUp(canvas, stay)
}
