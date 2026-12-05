import type { Gate } from '../app/app'
import type { Assets } from '../core/assets'
import type { AppBridge, SoundEngine } from '../core/bridge'
import type { Gfx } from '../core/gl'
import type { Params } from '../core/params'
import type { Stage } from '../core/stage'
import { adopt, build, CSS, GO_MS, HALF_TURN, stepText, TURN_MS, turnsOf, valueText } from './look'
import { Bytes, expectedFiles, Frames, PROBE, Progress, shownOf } from './progress'
import { Warm, type Kind } from './warm'

/**
 * The pre-loader of the page a visitor opens.
 *
 * The page used to let its visitor in at its first picture and made the rest behind it: the other seasons, the whole
 * pictures, the sound at the first press. Each of those was a stand in a page that was already in use. Here the page
 * makes all of it first, behind the still it has painted, and lets the visitor in when it is whole:
 *
 *   first     the files of the first picture, the set of the season the page opens on, and one frame that draws nothing
 *             and notes what it would have drawn (src/loader/warm.ts)
 *   sight     what that frame noted is given to the GPU, a step at a time
 *   picture   the page's first picture is drawn: the app goes on to fetch and make the rest, as it always did
 *   make      the whole pictures, then the other seasons in their order, each built and given by the stage's own hands;
 *             the sound last, fetched and decoded with its context made. No frame is drawn meanwhile: the work takes
 *             the page's thread in slices, and the loader is painted between them
 *   last      every whole picture that came after its first is sent to the GPU, one a slice
 *   probe     frames are drawn again and the governor judges them (src/core/quality.ts); the page opens once it has
 *             judged a window of frames and kept its level, or has come to the last level, where nothing is left to judge
 *   settle    only where the level that is kept is not the one the seasons were made at: their lists of triangles for
 *             that level are sent, a step at a time and with no frame drawn, and one frame of the probe follows
 *   open      the loader dissolves as the canvas comes in and the controls arrive, and nothing of it is left
 *
 * The loader's nodes are in the page from its first paint (index.html, src/loader/look.ts) and are taken over here as
 * they stand. What moves of them is a transform or an opacity, which the browser carries on while this thread works.
 * Under the number stands the step at work, by its name (`working`).
 *
 * What it shows is a fraction of that work (src/loader/progress.ts) and never a clock. A load that cannot end, because a
 * file fails or nothing answers, gives the page up to the answer it has for a picture that is gone (src/app/lost.ts):
 * its still, one load of its own, and then its words.
 *
 * This file takes nothing from the page's script as it runs (src/loader/host.ts says why): types alone.
 */

/** What the page's script hands the loader of itself (src/loader/host.ts). */
export interface PageHost {
  seasons: readonly string[]
  /** The quality levels by name, the best first: the governor goes down them one at a time (src/core/quality.ts). */
  levels: readonly string[]
  /** The governor's window of frames, and how a slow page closes it sooner (src/core/quality.ts). */
  probeFrames: number
  govern: { spanSeconds: number; minFrames: number }
  /** The sound's files with their sizes, or none where the page ships no sound. */
  sound: readonly { file: string; bytes: number }[] | null
  /** Into how many kinds of picture a hand draws each mesh at a quality level. */
  kinds(level: string, maxSamples: number): number
  /** The pictures of a group that are prepared. */
  pictures(assets: Assets, group: string): unknown[]
  /** How many pictures are drawn from their first file and wait for the whole one. */
  owed(): number
  /**
   * The scripts of the page that are asked for and not given yet, as one promise: true when all of them have come
   * whole, false when one did not come. None where no script is in the air (src/app/mounts.ts).
   */
  scripts(): Promise<boolean> | null
}

export interface Attached {
  gfx: Gfx
  stage: Stage
  /** The simulation: `remote` once its worker has taken over. */
  sim: { readonly remote?: boolean }
  assets: Assets
  bridge: AppBridge
  ready: Promise<void>
  params: Params
  host: PageHost
  /**
   * Told where the load is given up by a wait while a part of the page is still asked for (`stall`): `came` says, when
   * it settles, whether all of it has ended whole (src/app/lost.ts, `late`; Order 693, M9).
   */
  late?: (came: Promise<boolean>) => void
}

export interface Pre {
  gate: Gate
  attach(deps: Attached): void
  /**
   * The page stays as it stands and says so (src/main.ts; Order 693, M4: its script failed as it started, with the
   * loader begun). Nothing more is counted, and the loader goes as it goes where the page's picture is gone.
   */
  stays(): void
}

type Phase = 'first' | 'sight' | 'picture' | 'make' | 'last' | 'probe' | 'settle' | 'shown' | 'open' | 'over'

/** A load that has asked and hears no byte for this long is not waited for. */
const SILENT_MS = 20_000
/**
 * Nor one in which nothing moves for this long while the page is given its frames. What moves: a byte, a step of a hand,
 * a slice of work, a frame that is drawn, a whole picture that came in, a file of the sound that is decoded. A wait at a
 * fence ends by itself in half that time (src/loader/warm.ts, `FENCE_MS`).
 */
const STILL_MS = 60_000
/** From one look at those two clocks to the next. A look counts no more than this and half again: the time the page's thread stood in its own work is not the network's. */
const LOOK_MS = 1000
/** What one slice of the last pass spends. */
const SLICE_MS = 4
/** How long a page that draws again waits for its simulation's worker to take over: it has had the whole load to start. */
const WORKER_FRAMES = 12
const WORKER_MS = 3000
/** A page with a level named in its address has no probe, and one at the last level has none left: it opens once it has drawn this many frames whole. */
const NAMED_FRAMES = 3
/** How long the whole number stands before the loader begins to go: long enough to be read. */
export const HOLD_MS = 600
/**
 * The frames that are drawn with the canvas let in before the loader begins to go. The first of them is drawn and shown
 * under the loader; the second finds it on the screen.
 */
export const LIVE_FRAMES = 2
/**
 * How long a loader that is held waits for the page's word, or for the document the page loads next (Order 688, A1).
 * The page's own waits before it asks for that load are 8 s at most (src/app/lost.ts: `WAIT_MS` for the context, then
 * `ANSWER_MS` for an answer of its own address), and the document that follows has the rest to begin. Counted while
 * the page is shown, and anew each time it is shown, as those waits are: a hidden tab loads nothing.
 */
export const HELD_LIMIT_MS = 10_000
/** From one look for the page's word to the next, in a browser that cannot be told of it (no MutationObserver). */
export const ASK_MS = 100
/** The files the loader counts, by where they lie beside the page, and those of them that are the sound's. */
const COUNTED = /^(assets|assets-full|audio)\//
const SOUND = /^audio\//
/** The control a visitor shakes the globe with (src/ui/index.ts): a page without it is not whole. */
const SHAKE = '[data-control="shake"]'
/** Every way in. While the loader is up none reaches the page: the page is not the visitor's yet. */
const WAYS_IN = ['keydown', 'keyup', 'keypress', 'pointerdown', 'pointerup', 'pointermove', 'pointercancel', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'touchstart', 'touchend', 'touchmove', 'touchcancel', 'wheel', 'devicemotion'] as const

interface Held {
  __webglTexture?: unknown
  __version?: number
}

/**
 * Puts the loader on the page and begins to count what the page fetches. Called before the page asks for its first
 * file. Gives nothing on a page that is not laid out as the visitor's page is: such a page is given up as one whose
 * loader did not come (src/main.ts). `stay` is the page's last word (src/main.ts): the page stays as it stands and
 * says so. The loader calls it where it is held and no word of the page comes (`handOver`, `fail`).
 */
export function begin(canvas: HTMLCanvasElement, stay?: () => void): Pre | null {
  const doc = canvas.ownerDocument
  const page = doc?.defaultView
  const app = doc?.getElementById('app')
  const ui = doc?.getElementById('ui')
  if (!doc || !page || !app || !ui || !doc.body || typeof page.fetch !== 'function') return null
  const marks = doc.documentElement.dataset

  // The page carries the loader from its first paint, with its sheet and its face (index.html): it is taken over as it
  // stands. A page that carries none is given the same nodes and the same sheet here.
  const own0 = adopt(doc)
  const look = own0 ?? build(doc)
  let style = look.sheet
  if (!style) {
    style = doc.createElement('style')
    style.textContent = CSS
    ;(doc.head ?? doc.body).append(style)
  }
  // After the app's own node, not in it: the app is marked busy, and what tells of its load stands beside it.
  if (!own0) doc.body.append(look.root)
  app.setAttribute('aria-busy', 'true')
  const wasInert = ui.inert === true
  ui.inert = true

  let phase: Phase = 'first'
  const at = (): Phase => phase
  const up = (): boolean => at() !== 'open' && at() !== 'over'
  let deps: Attached | null = null
  let progress: Progress | null = null
  let frames: Frames | null = null
  let warm: Warm | null = null
  let hooked = false
  const bytes = new Bytes()
  let soundless = false
  let expected = ''
  let soundDone = false
  /** The sound's engine while what the loader asked of it is under way (`onSound`). */
  let warming: SoundEngine | null = null
  /**
   * The sound is waited for no longer, in whichever way: nothing answers (`look1`), its decoding does not move while
   * all else is in (`look1`, Order 674, 4 iii), or the loader leaves the page while it is under way (`end`). What was
   * asked of the engine and has not come is cancelled there, so that nothing of it is fetched or decoded once the
   * page is open (Order 669, 9).
   */
  const waive = (): void => {
    const engine = warming
    warming = null
    try {
      engine?.waive?.()
    } catch {
      // An engine that cannot be told is left as it is: the page is whole without its sound.
    }
  }
  let uploaded = 0
  let most = 0
  /** How many whole pictures the page still owed at the last look. */
  let owedBefore = 0
  let shownNumber = 0
  let shownTurn = 0
  /** When the arc's first half ring was sent to its end: the second waits for it to come there. */
  let halfAt = 0
  let shownStep = look.step.textContent ?? ''
  /** The hand at work: what it gives, and which kind of step it is at. */
  let hand: { what: string; kind: Kind } | null = null
  /** The seasons whose sets have been given a turn, and those that are built. */
  const turned = new Set<string>()
  const builtSets = new Set<string>()
  let raf = 0
  let unsubscribe: (() => void) | null = null
  let letIn: () => void = () => undefined
  const live = new Promise<void>((resolve) => (letIn = resolve))
  let admit: () => void = () => undefined
  const opened = new Promise<void>((resolve) => (admit = resolve))
  let inPictures: () => void = () => undefined
  const pictures = new Promise<void>((resolve) => (inPictures = resolve))
  /** The pictures the GPU has been given, by a hand or by a frame. */
  const held = new Set<unknown>()

  // The ways in.
  const stop = (e: Event): void => e.stopImmediatePropagation()
  for (const type of WAYS_IN) page.addEventListener(type, stop, { capture: true, passive: true })

  // The two clocks of a load that cannot end.
  let air = 0
  let airSound = 0
  /** The files that are asked for and have not ended, the sound's left out, each as how it ends: whole, or not. */
  const pending = new Set<Promise<boolean>>()
  /** The page was told that what is in the air may yet come (`stall`): those files are read to their end. */
  let watched = false
  let heardSince = false
  let movedSince = false
  let ticked = false
  let silent = 0
  let still = 0
  let lookedAt = performance.now()
  const moved = (): void => void (movedSince = true)
  const heard = (): void => void (heardSince = movedSince = true)

  // What the page fetches, counted as it comes.
  const base = new URL('.', doc.baseURI)
  const keyOf = (input: RequestInfo | URL, init?: RequestInit): string | null => {
    try {
      const request = typeof Request === 'function' && input instanceof Request ? input : null
      if ((init?.method ?? request?.method ?? 'GET').toUpperCase() !== 'GET') return null
      const url = new URL(request ? request.url : String(input), doc.baseURI)
      if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return null
      const key = decodeURIComponent(url.pathname.slice(base.pathname.length))
      return COUNTED.test(key) ? key : null
    } catch {
      return null
    }
  }
  /**
   * The page is handed the answer itself, untouched. What is counted is a second reading of the same bytes, on the
   * answer's twin: an answer that is read through a stream of the page's own script is at times given up by the browser
   * once its last byte is read, and stands in its books as a request that failed though all of it came.
   */
  const follow = (key: string, asked: Promise<Response>): Promise<Response> => {
    const sound = SOUND.test(key)
    let over = false
    air++
    if (sound) airSound++
    let say: (whole: boolean) => void = () => undefined
    const ended = sound ? null : new Promise<boolean>((resolve) => (say = resolve))
    if (ended) pending.add(ended)
    /** The file is whole, or it failed. */
    const end = (how: 'whole' | 'failed'): void => {
      if (over) return
      over = true
      air--
      if (sound) airSound--
      if (ended) pending.delete(ended)
      say(how === 'whole')
      heard()
      // A sound that does not come is a page with less sound, and its file is not waited for. Any other file is the page's picture.
      if (how === 'whole' || sound) bytes.whole(key)
      else fail()
    }
    // Asked before the page is told of its answer: the twin is taken before the page begins to read.
    void asked.then(
      (r) => {
        if (!r.ok) return end('failed')
        let twin: ReadableStreamDefaultReader<Uint8Array> | undefined
        try {
          twin = r.body ? r.clone().body?.getReader() : undefined
        } catch {
          // An answer that gives no twin is counted as it stands.
        }
        if (!twin) return end('whole')
        const reader = twin
        const read = async (): Promise<void> => {
          for (;;) {
            const { done, value } = await reader.read()
            if (done) return end('whole')
            if (!up()) {
              // The loader has gone: the rest is the page's alone, and nothing of it is held here. A file that the
              // page was told may yet come (`stall`) is read to its end, and not counted: the page is told how it ended.
              if (watched && ended) continue
              await reader.cancel()
              return end('whole')
            }
            bytes.add(key, value.byteLength)
            heard()
          }
        }
        read().catch(() => end('failed'))
      },
      () => end('failed'),
    )
    return asked
  }
  const own = page.fetch
  const counting = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const asked = own.call(page, input, init)
    const key = up() ? keyOf(input, init) : null
    return key === null ? asked : follow(key, asked)
  }
  page.fetch = counting

  /**
   * The step at work, by its name: what holds the page's thread first, then what the page waits for. Each name is of
   * work that is being done at that moment, and none is of a time.
   */
  const working = (): string => {
    const d = deps
    if (!d) return stepText('engine')
    const opening = d.params.season
    switch (at()) {
      case 'first':
        return air > 0 ? stepText('files') : stepText('build', opening)
      case 'sight':
        return hand ? stepText(hand.kind, hand.what) : stepText('shaders', opening)
      case 'picture':
        return stepText('picture')
      case 'make': {
        if (hand) return stepText(hand.kind, hand.what)
        // The season the page opens on was built before its first picture: what is built behind it are the others.
        const building = d.host.seasons.find((s) => s !== opening && turned.has(s) && !builtSets.has(s))
        if (building) return stepText('build', building)
        if (marks.detail !== 'ready') return stepText('detail')
        if (!soundDone) return stepText('sound')
        return air > 0 ? stepText('files') : shownStep
      }
      case 'last':
        return stepText('last')
      case 'probe':
        // Neither names the level: no visible step tells a visitor a grade of his device (Order 688, B2).
        return stepText(d.bridge.state().auto && under(d) > 0 ? 'probe' : 'frames')
      case 'settle':
        return stepText('settle')
      default:
        return stepText('ready')
    }
  }

  /** A step begins: its name is left in the browser's own timeline, where a tool reads how long each took. */
  const note = (name: string): void => {
    try {
      if (typeof performance.mark === 'function') performance.mark(`pre:${name}`)
    } catch {
      // A browser that keeps no marks keeps none.
    }
  }

  // What is shown: the number, the arc's value for a reader, the arc itself and the step at work, each written only when it changes.
  const paint = (all = false): void => {
    // Once the number is whole it stays whole: nothing that is looked at after it takes it back.
    const whole = all || at() === 'shown'
    const fraction = whole ? 1 : (progress?.fraction(deps?.params.season ?? '') ?? 0)
    const n = shownOf(fraction, whole)
    if (n !== shownNumber) {
      shownNumber = n
      look.number.textContent = String(n)
      look.bar.setAttribute('aria-valuenow', String(n))
      look.bar.setAttribute('aria-valuetext', valueText(n))
    }
    let turn = whole ? 1 : Math.min(0.995, fraction)
    if (!whole && turn > HALF_TURN) {
      // The second half ring begins where the first ends, and not before the first has come there.
      const now = performance.now()
      if (shownTurn < HALF_TURN) {
        turn = HALF_TURN
        halfAt = now
      } else if (now - halfAt < TURN_MS) turn = shownTurn
    }
    if (turn >= shownTurn + 0.0005 || (whole && shownTurn < 1)) {
      shownTurn = turn
      const to = turnsOf(turn)
      look.a.style.transform = to.a
      look.b.style.transform = to.b
      look.tip.style.transform = to.tip
    }
    const step = whole ? stepText('ready') : working()
    if (step !== shownStep) {
      shownStep = step
      look.step.textContent = step
      note(step)
    }
    if (look.root.dataset.at !== at()) look.root.dataset.at = at()
  }

  /**
   * The loader leaves the page, and the page is as it was before it: `open` with the dissolve, and `lost` as a page
   * whose picture is gone needs it (`handOver`). Nothing cuts it away but a visitor's wish for no motion.
   */
  const end = (to: 'open' | 'lost'): void => {
    if (!up()) return
    phase = to === 'lost' ? 'over' : to
    page.cancelAnimationFrame(raf)
    page.clearInterval(clock)
    observer?.disconnect()
    page.removeEventListener('resize', resized)
    doc.removeEventListener('visibilitychange', seen)
    unsubscribe?.()
    unsubscribe = null
    warm?.unhook()
    if (page.fetch === counting) page.fetch = own
    // A sound that is still under way where the loader leaves is waited for by no one.
    waive()
    // The page is the visitor's when it is opened. Where its picture is gone it is not: under a loader that is held
    // the controls stay as they were while it counted, not to be clicked, not reached by the keyboard and not told to
    // a reader, until the page says that it stays and writes its words where they stood (`handOver`).
    const free = (): void => {
      for (const type of WAYS_IN) page.removeEventListener(type, stop, { capture: true })
      ui.inert = wasInert
    }
    if (to === 'open') free()
    app.removeAttribute('aria-busy')
    const gone = (): void => {
      look.root.remove()
      style?.remove()
    }
    const calm = typeof page.matchMedia === 'function' && page.matchMedia('(prefers-reduced-motion: reduce)').matches
    const fade = (): void => {
      if (calm) return gone()
      look.root.setAttribute('aria-hidden', 'true')
      look.root.dataset.pre = 'out'
      page.setTimeout(gone, GO_MS + 60)
    }
    if (to === 'lost') return handOver(fade, free)
    if (look.root.dataset.pre !== 'on') return gone()
    fade()
  }

  /**
   * The page's picture is gone while the loader stands, taken by the browser or given up by `fail`. The page answers
   * as it answers that anywhere (src/app/lost.ts): its still, which lies under the loader already, one load of its
   * own at most, and its words over the dimmed still where it must stay. The loader hands over to that and is not cut
   * away. Where the page stays (`data-cannot`, src/ui/cannot.ts) the loader goes by its fade as the still dims.
   * Until then it is held: the number, the step and the arc go, since they tell of a load that is over, and the veil,
   * the words and the light on the track stay, so that the document the page loads next begins where this one stood.
   * No number is seen to go back, and nothing flashes. A reader is told of a bar without a value.
   *
   * A hold ends (Order 688, A1). `HELD_LIMIT_MS` after it began, with the page shown and no new document begun, the
   * page is told to stay (`stay`), its words stand, the loader goes and the controls are given back. So it is at once
   * for a page that comes back from the browser's cache of pages while it is held.
   */
  const handOver = (fade: () => void, free: () => void): void => {
    const root = doc.documentElement
    const stays = (): boolean => root.dataset.cannot !== undefined
    let left = false
    let watch: MutationObserver | null = null
    let asking = 0
    let limit = 0
    // The limit is counted while the page is shown, and anew each time it is shown.
    const arm = (): void => {
      page.clearTimeout(limit)
      if (!left && doc.visibilityState !== 'hidden') limit = page.setTimeout(() => expire(), HELD_LIMIT_MS)
    }
    // A page that the browser brings back from its cache of pages while it is held began no document: it stays.
    const back = (e: Event): void => {
      if ((e as PageTransitionEvent).persisted === true) expire()
    }
    // The page's words are written where its controls stood: they are given back as the loader goes, and not before.
    const leave = (): void => {
      if (left) return
      left = true
      watch?.disconnect()
      page.clearInterval(asking)
      page.clearTimeout(limit)
      doc.removeEventListener('visibilitychange', arm)
      page.removeEventListener('pageshow', back)
      free()
      fade()
    }
    if (stays()) return leave()
    look.root.dataset.pre = 'held'
    for (const value of ['aria-valuenow', 'aria-valuetext']) look.bar.removeAttribute(value)
    const told = (): void => {
      if (stays()) leave()
    }
    // A page that cannot be watched for its word is asked for it from time to time. Nothing is given back under a
    // loader that still holds (Order 688, A1).
    if (typeof page.MutationObserver === 'function') {
      watch = new page.MutationObserver(told)
      watch.observe(root, { attributes: true, attributeFilter: ['data-cannot'] })
    } else asking = page.setInterval(told, ASK_MS)
    // The limit of the hold: no word has come and no document has begun. The page is told to stay and to say so, and
    // the loader goes and gives the controls back, whatever came of that.
    const expire = (): void => {
      if (left) return
      try {
        if (!stays()) stay?.()
      } catch {
        // A page that cannot say its words is given back as it stands.
      }
      leave()
    }
    doc.addEventListener('visibilitychange', arm)
    page.addEventListener('pageshow', back)
    arm()
  }

  /**
   * The load cannot end: a file that does not come, a set that cannot be built, a page on which nothing moves. A load
   * that is slow and moves is none of these (`look1`). The loader hands over (`handOver`) and the page's picture is
   * taken from it, by the browser's own means where it has them: the page answers as it answers a picture that is gone
   * (src/app/lost.ts), with its still, one load of its own, and its words where that does not help.
   */
  const fail = (): void => {
    if (!up()) return
    end('lost')
    try {
      const gl = canvas.getContext('webgl2')
      if (gl?.isContextLost()) return
      const lose = gl?.getExtension('WEBGL_lose_context')
      if (lose) lose.loseContext()
      else canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
    } catch {
      // A page whose canvas cannot be told is told by word (Order 688, A1): it stands and says so at once.
      try {
        stay?.()
      } catch {
        // The limit of the hold gives the page back (`handOver`).
      }
    }
  }

  /**
   * The load is given up by a wait (`look1`): nothing answers, or nothing moves. What the page waits for at that
   * moment may yet come whole: a file that is asked for and has not ended, a script of the page that is asked for and
   * not given (src/app/mounts.ts). The page is handed one promise for all of it (`late`; src/app/lost.ts, `late`;
   * Order 693, M9): true when every one of them has ended whole, false as soon as one of them failed, and settled by no
   * clock. A part that comes late but whole still ends in the globe: the page that stays with its words for such a
   * load makes one more when the promise says true. With nothing in the air none is handed, and none before the page
   * is attached: nothing of it is asked for through the loader before that. None is handed by a
   * document that was itself loaded for a part that came late (`data-late` on the loader's node, src/app/mark.ts): it
   * says the page's words and stays, so there is one such load and no further one. A file that failed and a set that
   * could not be built do not come this way (`fail`): what the browser reports as an error leaves the words.
   */
  const stall = (): void => {
    try {
      const late = deps?.late
      if (deps && late && look.root.dataset.late === undefined) {
        const scripts = deps.host.scripts()
        const parts = scripts ? [...pending, scripts] : [...pending]
        if (parts.length > 0) {
          watched = true
          // False as soon as one of them has not come whole, true when the last of them has.
          const whole = (part: Promise<boolean>): Promise<true> => part.then((came) => (came ? true : Promise.reject(new Error('a part did not come'))))
          late(
            Promise.all(parts.map(whole)).then(
              () => true,
              () => false,
            ),
          )
        }
      }
    } catch {
      // A page that cannot be told is given up as it was before.
    }
    fail()
  }

  /** All of the page is in but its sound: the load waits for nothing else. */
  const onlySound = (): boolean =>
    !soundDone && at() === 'make' && marks.detail === 'ready' && marks.made === 'ready' && deps !== null && deps.host.owed() === 0

  const look1 = (): void => {
    const now = performance.now()
    const span = Math.min(now - lookedAt, 1.5 * LOOK_MS)
    lookedAt = now
    const shownTab = doc.visibilityState !== 'hidden'
    silent = shownTab && air > 0 && !heardSince ? silent + span : 0
    // Counted only where the browser gives the page its frames: a window that is covered is given none, and nothing is wrong with it.
    still = !shownTab || movedSince ? 0 : ticked ? still + span : still
    heardSince = movedSince = ticked = false
    if (silent >= SILENT_MS) {
      // Nothing answers. Where only the sound is still asked for, the page is whole without it and opens.
      if (air === airSound && marks.detail === 'ready' && !soundDone) {
        silent = 0
        noSound()
      } else stall()
    } else if (still >= STILL_MS) {
      // Nothing moves. Where the sound alone is still owed, bytes in and its decoding not, the page is whole without it and opens.
      if (onlySound()) {
        still = 0
        noSound()
      } else stall()
    }
  }
  const clock = page.setInterval(look1, LOOK_MS)

  /** Which files the page will ask for, once its index says so. Told again when the page takes another set. */
  const expect = (d: Attached): void => {
    const groups = d.assets.index.sets[d.assets.set]
    const key = `${d.assets.set} ${Object.keys(groups ?? {}).length} ${soundless}`
    if (!groups || key === expected) return
    expected = key
    bytes.expect(expectedFiles(groups, d.host.seasons, d.params.season, soundless ? null : d.host.sound, d.assets.root()))
  }

  const propsOf = (d: Attached, t: unknown): Held | null => {
    try {
      const all = (d.gfx.renderer as unknown as { properties?: { has?(o: unknown): boolean; get?(o: unknown): Held } }).properties
      if (!all || typeof all.get !== 'function' || (typeof all.has === 'function' && !all.has(t))) return null
      return all.get(t)
    } catch {
      return null
    }
  }

  /** Notes which pictures of what the page opens on the GPU holds: those are sent again once they are whole. */
  const scan = (d: Attached): void => {
    for (const group of ['shared', d.params.season]) {
      for (const t of d.host.pictures(d.assets, group)) if (!held.has(t) && propsOf(d, t)?.__webglTexture !== undefined) held.add(t)
    }
  }

  /**
   * The whole pictures that came after their first are in the page's hands and not in the GPU's: the frame that draws
   * them next would send them all at once. They are sent here, one a slice.
   */
  const last = async (d: Attached, turns: Warm): Promise<void> => {
    const renderer = d.gfx.renderer as unknown as { initTexture?(t: unknown): void }
    const stale = [...held].filter((t) => {
      const p = propsOf(d, t)
      return p === null || p.__webglTexture === undefined || p.__version !== (t as { version?: number }).version
    })
    for (let i = 0; i < stale.length; ) {
      await turns.turn()
      if (at() !== 'last') return
      const from = performance.now()
      do {
        try {
          renderer.initTexture?.(stale[i])
        } catch {
          // The frame that draws it sends it.
        }
        i++
      } while (i < stale.length && performance.now() - from < SLICE_MS)
      uploaded = i / stale.length
    }
    uploaded = 1
  }

  // The probe.
  let level = ''
  let size = ''
  let closed = false
  let drawn = 0
  let probeAt = 0
  /** The windows the governor has closed with another level taken. */
  let judged = 0
  /** The frames drawn whole at a level at which nothing is left to judge. */
  let whole = 0
  /** The lists of triangles have been sent again since the level was last taken. */
  let sent = false
  /** When the number became whole, and the frames drawn since with the canvas let in. */
  let wholeAt = 0
  let liveFrames = 0
  const sizeOf = (): string => `${canvas.width}x${canvas.height}`
  const probe = (): void => {
    if (!deps || !frames) return
    phase = 'probe'
    level = deps.bridge.state().quality
    size = sizeOf()
    closed = false
    sent = false
    drawn = 0
    whole = 0
    probeAt = performance.now()
    frames.rest()
  }
  /** The governor forgets its frames when it takes a level and when the picture changes its size, and so does its like here. */
  const again = (): void => {
    closed = false
    sent = false
    whole = 0
    frames?.rest()
  }
  /** How many levels the governor can still take under the one the page is at. */
  const under = (d: Attached): number => {
    const i = d.host.levels.indexOf(level)
    return i < 0 ? 0 : d.host.levels.length - 1 - i
  }
  /**
   * How far the probe is: the windows that are judged, of the most there can be. The governor takes one level down a
   * window and stops at the last, so a page at a level with `below` levels under it is judged in `below` and one windows
   * at most, and in one where it keeps its level.
   */
  const probed = (d: Attached, window: number): number => (judged + window) / (judged + 1 + under(d))
  const resized = (): void => {
    if (at() === 'probe') again()
  }

  /**
   * The governor has kept a level that is not the one the seasons were made at. Their lists of triangles for it go to
   * the GPU now (src/loader/warm.ts, `settle`), with no frame drawn meanwhile: left to the page, each season's would go
   * in the frame that first shows it, in the middle of the first shake into it. The frame after this is drawn whole,
   * behind the loader still, and opens the page where it finds the level and the size as they were.
   */
  const settle = (turns: Warm): void => {
    sent = true
    phase = 'settle'
    void turns
      .settle((done) => progress?.set('probe', PROBE.judged + PROBE.settled * done))
      .then(() => {
        if (at() === 'settle') phase = 'probe'
      })
  }

  /**
   * All of it is ready, and the frame that found it so has been drawn: the live picture is drawing. The number is whole
   * from here on, and the canvas comes in under the loader (src/app/app.ts, `reveal`). The loader does not go yet.
   */
  const show = (): void => {
    if (at() !== 'probe') return
    // The controls arrive with the picture, or the page is not whole.
    if (!ui.querySelector(SHAKE)) return fail()
    progress?.set('probe', 1)
    phase = 'shown'
    paint(true)
    wholeAt = performance.now()
    liveFrames = 0
    letIn()
  }

  /**
   * The whole number has stood its time and a live frame has been drawn and shown under the loader: the loader goes and
   * the page is opened, in one step.
   */
  const reveal = (): void => {
    if (at() !== 'shown') return
    end('open')
    admit()
  }

  const onFrame = (seconds: number): void => {
    moved()
    const d = deps
    if (at() === 'shown') {
      // A frame drawn with the canvas let in. The one before it is on the screen by now, under the loader.
      if (++liveFrames >= LIVE_FRAMES && performance.now() - wholeAt >= HOLD_MS) reveal()
      return
    }
    if (at() !== 'probe' || !d || !frames || !progress) return
    const s = d.bridge.state()
    drawn++
    if (s.quality !== level || sizeOf() !== size) {
      // The governor judged the frame before this one and took another level, or the picture has another size: its window
      // begins again, and so does this one. This frame is the governor's first and is not counted here, so that a window
      // never closes here before the governor has judged its own.
      if (s.quality !== level) judged++
      level = s.quality
      size = sizeOf()
      again()
      return
    }
    if (closed) {
      // A window of frames is judged and the level was kept. The simulation's worker has taken over by now where it will.
      const waits = d.sim.remote === false && drawn < WORKER_FRAMES && performance.now() - probeAt < WORKER_MS
      if (waits) return
      // Once at a level: what could not be sent then is left to the frame that shows it, as it was before.
      if (!sent && hooked && warm && warm.stale().size > 0) return settle(warm)
      show()
      return
    }
    if (!s.auto || under(d) === 0) {
      // Nothing is left to judge: the level is named in the address, or it is the last and the governor has none to take
      // under it. A window of frames more would change nothing and is not waited for: the page opens once it has drawn
      // a few frames whole at this level.
      if (++whole >= NAMED_FRAMES) closed = true
      // A level that is named was the page's from its start, and its seasons were made at it: no list is sent again.
      progress.set('probe', s.auto ? PROBE.judged * probed(d, whole / NAMED_FRAMES) : whole / NAMED_FRAMES)
      return
    }
    // The frames the governor does not count are not counted here: these are never more than its own.
    if (s.busy || d.stage.awaited?.()) return
    if (frames.frame(seconds)) closed = true
    progress.set('probe', PROBE.judged * probed(d, closed ? 1 : frames.done))
  }

  const noSound = (): void => {
    if (soundDone) return
    soundDone = true
    waive()
    progress?.set('sound', 1)
    // What has not come of the sound is not waited for.
    for (const f of deps?.host.sound ?? []) bytes.whole(`audio/${f.file}`)
    step()
  }

  const onSound = (engine: SoundEngine | null): void => {
    const d = deps
    // A sound that arrives late, after the loader gave it up or after the loader left, stays given up: its engine is
    // told as it arrives, before it has asked for a file, and nothing of it is warmed (Order 688, A2).
    if (d && engine && (soundDone || !up())) {
      try {
        engine.waive?.()
      } catch {
        // As in `waive`: an engine that cannot be told is left as it is.
      }
      return
    }
    if (!d || !up()) return
    if (!engine || typeof engine.warm !== 'function' || !engine.available()) {
      // A page without sound asks for none of its files.
      soundless = true
      expected = ''
      return noSound()
    }
    const total = d.host.sound?.length ?? 0
    let done = 0
    const over = (): void => {
      // A sound that ended by itself is not waived: nothing of it is left to cancel.
      if (warming === engine) warming = null
      if (soundDone) return
      soundDone = true
      progress?.set('sound', 1)
      step()
    }
    warming = engine
    // A file of the sound that is decoded is the page moving: the decoding runs beside the page's thread and gives no frame.
    engine
      .warm(() => {
        moved()
        progress?.set('sound', total > 0 ? Math.min(1, ++done / total) : 0)
      })
      .then(over, over)
  }

  /** One look at where the load is, and what follows from it. */
  const step = (): void => {
    const d = deps
    if (!d || !progress || !up()) return
    expect(d)
    progress.set('files', bytes.fraction())
    const first = marks.firstPicture === '1'
    // A page whose first frame could not be taken (src/loader/warm.ts) draws on as it did: its first picture is the mark.
    if (first && (at() === 'first' || at() === 'picture')) phase = 'make'
    const whole = marks.detail === 'ready'
    const made = marks.made === 'ready'
    if (whole) inPictures()
    else if (at() !== 'last' && at() !== 'probe') scan(d)
    const owed = d.host.owed()
    // A whole picture that came in is the page moving: its decoding runs beside the page's thread and gives no frame.
    if (owed !== owedBefore) {
      owedBefore = owed
      moved()
    }
    most = Math.max(most, owed)
    const handed = whole ? 1 : first && most > 0 ? (most - owed) / most : 0
    progress.set('detail', 0.5 * handed + 0.5 * uploaded)
    if (made) {
      for (const s of d.host.seasons) for (const part of ['built', 'sight', 'hidden', 'given']) progress.set(`${part}:${s}`, 1)
    }
    if (at() === 'make' && whole && made && soundDone && owed === 0 && warm) {
      phase = 'last'
      void last(d, warm).then(() => {
        if (at() === 'last') probe()
      })
    }
    paint()
  }

  const tick = (): void => {
    if (!up()) return
    raf = page.requestAnimationFrame(tick)
    ticked = true
    step()
  }
  const seen = (): void => {
    lookedAt = performance.now()
    step()
  }
  const observer = typeof page.MutationObserver === 'function' ? new page.MutationObserver(() => step()) : null

  /** The page is on its still (src/app/lost.ts): the loader has nothing more to count and hands over (`handOver`). */
  const lost = (): void => end('lost')

  const gate: Gate = {
    live,
    opened,
    // A frame that is drawn is the page moving; one that is not leaves its time to the making.
    idle: (): boolean => {
      const is = hooked && (at() === 'sight' || at() === 'make' || at() === 'last' || at() === 'settle')
      if (!is) moved()
      return is
    },
    frame: onFrame,
    pictures,
    sound: onSound,
  }

  const attach = (d: Attached): void => {
    if (deps || !up()) return
    deps = d
    const opening = d.params.season
    progress = new Progress(d.host.seasons)
    frames = new Frames(d.host.probeFrames, d.host.govern.spanSeconds, d.host.govern.minFrames)
    const turns = new Warm(d.gfx, d.stage, {
      season: opening,
      kinds: () => {
        try {
          return d.host.kinds(d.bridge.state().quality, d.gfx.caps.maxSamples)
        } catch {
          return 2
        }
      },
      pictures: () => d.host.pictures(d.assets, opening),
      lost: () => at() === 'over' || d.bridge.state().lost === true,
      given: (name, done, kind) => {
        moved()
        // What a hand gives that is no season is what the picture hides while it rests: the storm of a shake.
        hand = done < 1 ? { what: d.host.seasons.includes(name) ? name : 'storm', kind } : null
        if (name === opening) progress?.set(`sight:${opening}`, done)
        else if (name === `hidden of ${opening}`) progress?.set(`hidden:${opening}`, done)
        else if (d.host.seasons.includes(name)) progress?.set(`given:${name}`, done)
      },
      built: (season, ok) => {
        moved()
        builtSets.add(season)
        if (ok) progress?.set(`built:${season}`, 1)
        else fail()
      },
      worked: (name) => {
        moved()
        if (name !== undefined) turned.add(name)
      },
    })
    warm = turns
    turns.watch()
    hooked = turns.hook()
    if (d.bridge.state().lost) return lost()
    unsubscribe = d.bridge.subscribe((s) => {
      if (s.lost) lost()
    })
    d.ready.catch(() => fail())
    if (hooked) {
      void turns.recorded
        .then(() => {
          if (at() !== 'first') return
          phase = 'sight'
          return turns.giveSight()
        })
        .then(() => {
          if (at() === 'sight') phase = 'picture'
        })
      void turns.pictured.then(() => {
        if (at() === 'picture') phase = 'make'
      })
    }
    observer?.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-first-picture', 'data-detail', 'data-made'] })
    page.addEventListener('resize', resized)
    doc.addEventListener('visibilitychange', seen)
    raf = page.requestAnimationFrame(tick)
  }

  return { gate, attach, stays: lost }
}
