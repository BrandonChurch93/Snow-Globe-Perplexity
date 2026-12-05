import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANSWER_MS, ContextWatch, LOAD_MS, MARK, MEMORY, SOON_MS, WAIT_MS, type LossPage } from '../src/app/lost'
import { reader } from '../src/app/mark'
import { createSoundEngine } from '../src/audio'
import { config } from '../src/config'
import type { AudioIndex } from '../src/core/bridge'
import { Governor, GOVERN } from '../src/core/quality'
import { ASK_MS as HOST_ASK_MS, giveUp, handOver, HELD_LIMIT_MS as HOST_LIMIT_MS, LEAVE_MS } from '../src/loader/host'
import { ASK_MS, begin, HELD_LIMIT_MS, HOLD_MS, LIVE_FRAMES, type Attached, type PageHost, type Pre } from '../src/loader/index'
import { adopt, ARC, bound, build, CSS, FACE, GO_MS, HALF_TURN, HEAD_TURN, headline, html as loaderHtml, phrases, valueText, ID, RUN, STEPS, stepText, TURN, TURN_MS, turnsOf, WORDS } from '../src/loader/look'
import { Bytes, expectedFiles, Frames, OPENING, OPENING_SEASONS, PROBE, Progress, SEASON, shownOf, WEIGHTS } from '../src/loader/progress'
import { FENCE_MS, Plan, STEP, Warm, type Drawn, type Queue } from '../src/loader/warm'

/**
 * The pre-loader of the page a visitor opens (src/loader). What it shows never runs backwards, nothing of it is left
 * once the page is open, a load that cannot end gives the page up to its answer for a picture that is gone, no sound is
 * made before a press, and no page but the visitor's ever asks for it.
 */

const root = path.resolve(__dirname, '..')
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')
const LOADER_FILES = fs.readdirSync(path.join(root, 'src/loader')).map((f) => `src/loader/${f}`)
/** What the page must not name (Order 579, 2 l), however it is written. */
const FORBIDDEN = /fullscreen|pointer\s*lock|localstorage|sessionstorage|indexeddb/i

const SEASONS = ['winter', 'spring', 'summer', 'fall'] as const
/** A text with every space that does not break read as a plain one: the letters as they were written. */
const plain = (text: string): string => text.replace(/\u00a0/g, ' ')
const OPEN = 'winter'

// ---------------------------------------------------------------------------------------------------------------------
// A page, as far as the loader asks one.

class El {
  parent: El | null = null
  children: El[] = []
  attrs = new Map<string, string>()
  dataset: Record<string, string> = {}
  style: Record<string, string> = {}
  className = ''
  id = ''
  inert = false
  offsetWidth = 0
  private text = ''
  constructor(readonly tag: string) {}
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join('')
  }
  set textContent(v: string) {
    this.children = []
    this.text = v
  }
  append(...nodes: El[]): void {
    for (const n of nodes) {
      n.remove()
      n.parent = this
      this.children.push(n)
    }
  }
  remove(): void {
    if (!this.parent) return
    this.parent.children = this.parent.children.filter((c) => c !== this)
    this.parent = null
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, String(v))
  }
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null
  }
  removeAttribute(k: string): void {
    this.attrs.delete(k)
  }
  all(): El[] {
    return this.children.flatMap((c) => [c, ...c.all()])
  }
  querySelector(selector: string): El | null {
    const control = /^\[data-control="([a-z]+)"\]$/.exec(selector)?.[1]
    if (!control) throw new Error(`the page of this test knows no such selector: ${selector}`)
    return this.all().find((e) => e.dataset.control === control) ?? null
  }
}

interface Timer {
  id: number
  at: number
  every: number
  fn: () => void
}

/** An answer, as far as the loader and the page ask one: it gives a twin of itself that is read apart from it. */
class FakeResponse {
  readonly status: number
  readonly statusText: string
  constructor(
    readonly ok: boolean,
    public body: ReadableStream<Uint8Array> | null,
    readonly url: string,
  ) {
    this.status = ok ? 200 : 404
    this.statusText = ok ? 'OK' : 'Not Found'
  }
  clone(): FakeResponse {
    if (!this.body) return new FakeResponse(this.ok, null, this.url)
    const [mine, twin] = this.body.tee()
    this.body = mine
    return new FakeResponse(this.ok, twin, this.url)
  }
}

/** An answer whose bytes come when the test says. */
interface Line {
  push(bytes: number): void
  close(): void
  error(e: Error): void
}

function page(opts: { shake?: boolean; reduced?: boolean } = {}) {
  let clock = 1000
  const timers: Timer[] = []
  let ids = 0
  let frame: ((t: number) => void) | null = null
  const listeners = new Map<string, Set<unknown>>()
  const docListeners = new Map<string, Set<unknown>>()
  const observers: { fn: () => void; on: boolean }[] = []
  const html = new El('html')
  const head = new El('head')
  const body = new El('body')
  const app = new El('div')
  app.id = 'app'
  const ui = new El('div')
  ui.id = 'ui'
  const control = new El('button')
  control.dataset.control = 'shake'
  if (opts.shake !== false) ui.append(control)
  app.append(ui)
  body.append(app)
  html.append(head, body)
  const lost = { calls: 0, events: 0, gone: false }
  /** What the page was asked for, and how each asking ends: the test says. */
  const asked: { url: string; give(bytes: number[], ok?: boolean): void; open(): Line; fail(): void }[] = []
  const fetch = (input: unknown): Promise<FakeResponse> =>
    new Promise((resolve, reject) => {
      const url = String(input)
      asked.push({
        url,
        give: (chunks, ok = true) => {
          const queue = [...chunks]
          const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
              const n = queue.shift()
              if (n === undefined) controller.close()
              else controller.enqueue(new Uint8Array(n))
            },
          })
          resolve(new FakeResponse(ok, stream, url))
        },
        open: () => {
          let line: ReadableStreamDefaultController<Uint8Array> | null = null
          const stream = new ReadableStream<Uint8Array>({ start: (controller) => void (line = controller) })
          resolve(new FakeResponse(true, stream, url))
          return { push: (n) => line!.enqueue(new Uint8Array(n)), close: () => line!.close(), error: (e) => line!.error(e) }
        },
        fail: () => reject(new TypeError('Failed to fetch')),
      })
    })
  const add = (map: Map<string, Set<unknown>>) => (type: string, fn: unknown) => void (map.get(type) ?? map.set(type, new Set()).get(type)!).add(fn)
  const drop = (map: Map<string, Set<unknown>>) => (type: string, fn: unknown) => void map.get(type)?.delete(fn)
  const win = {
    fetch,
    FontFace: undefined,
    setTimeout: (fn: () => void, ms = 0) => (timers.push({ id: ++ids, at: clock + ms, every: 0, fn }), ids),
    clearTimeout: (id: number) => void timers.splice(0, timers.length, ...timers.filter((t) => t.id !== id)),
    setInterval: (fn: () => void, ms: number) => (timers.push({ id: ++ids, at: clock + ms, every: ms, fn }), ids),
    clearInterval: (id: number) => void timers.splice(0, timers.length, ...timers.filter((t) => t.id !== id)),
    requestAnimationFrame: (fn: (t: number) => void) => ((frame = fn), 1),
    cancelAnimationFrame: () => void (frame = null),
    addEventListener: add(listeners),
    removeEventListener: drop(listeners),
    matchMedia: () => ({ matches: opts.reduced === true }),
    MutationObserver: class {
      private readonly me: { fn: () => void; on: boolean }
      constructor(fn: () => void) {
        observers.push((this.me = { fn, on: false }))
      }
      observe(): void {
        this.me.on = true
      }
      disconnect(): void {
        this.me.on = false
      }
    },
  }
  const doc = {
    defaultView: win,
    documentElement: html,
    head,
    body,
    baseURI: 'http://globe.test/site/',
    visibilityState: 'visible',
    fonts: undefined,
    createElement: (tag: string) => new El(tag),
    getElementById: (id: string) => html.all().find((e) => e.id === id) ?? null,
    addEventListener: add(docListeners),
    removeEventListener: drop(docListeners),
  }
  const canvas = {
    ownerDocument: doc,
    width: 1920,
    height: 1080,
    getContext: () => ({
      isContextLost: () => lost.gone,
      getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext: () => void (lost.calls++, (lost.gone = true)) } : null),
    }),
    dispatchEvent: () => (lost.events++, true),
  }
  return {
    win,
    /** The page's own `fetch`, as it was before the loader. */
    ownFetch: fetch,
    doc,
    html,
    body,
    app,
    ui,
    canvas: canvas as unknown as HTMLCanvasElement,
    lost,
    asked,
    now: () => clock,
    /** The clock goes on, and what was due on the way is run in its order. */
    pass(ms: number): void {
      const to = clock + ms
      for (;;) {
        const due = timers.filter((t) => t.at <= to).sort((a, b) => a.at - b.at)[0]
        if (!due) break
        clock = Math.max(clock, due.at)
        if (due.every) due.at += due.every
        else timers.splice(timers.indexOf(due), 1)
        due.fn()
      }
      clock = to
    },
    /** One frame of the browser: the loader's own tick. */
    tick(): void {
      const fn = frame
      frame = null
      fn?.(clock)
    },
    ticking: () => frame !== null,
    timers: () => timers.length,
    listening: () => [...listeners.values(), ...docListeners.values()].reduce((n, s) => n + s.size, 0),
    listeningTo: (type: string) => listeners.get(type)?.size ?? 0,
    observing: () => observers.filter((o) => o.on).length,
    /** The page's marks changed: who watches them is told. */
    marked(): void {
      for (const o of observers) if (o.on) o.fn()
    },
    /** The browser tells the page of something: whoever listens for it at the window or at the document hears it. */
    hear(type: string, e: unknown = {}): void {
      for (const fn of [...(listeners.get(type) ?? []), ...(docListeners.get(type) ?? [])]) (fn as (e: unknown) => void)(e)
    },
    /** The tab is shown, or hidden. */
    show(shown: boolean): void {
      doc.visibilityState = shown ? 'visible' : 'hidden'
      this.hear('visibilitychange')
    },
    stylesheets: () => html.all().filter((e) => e.tag === 'style').length,
    loader: () => html.all().find((e) => e.className === 'pre') ?? null,
    bar: () => html.all().find((e) => e.getAttribute('role') === 'progressbar') ?? null,
  }
}

type Page = ReturnType<typeof page>

/** The stage, as far as the loader works with it: its members are its class's, as the real one's are (src/scene/stage.ts). */
class FakeStage {
  frames = 0
  /** Turns the stage took of the page's frames: none once the loader gives them. */
  ownTurns = 0
  draws = 0
  /** Asked at every step of a hand, where the test sets it: what a frame of the page would be told then. */
  during: (() => boolean) | null = null
  readonly told: boolean[] = []
  /** Every hand the stage itself took: its name and what it was given. */
  readonly hands: { name: string; meshes: Drawn[] }[] = []
  /** Where the test sets it, a hand fails with it. */
  refuse: Error | null = null
  readonly prepared = new Map<string, { resolve(): void; reject(e: Error): void }>()
  constructor(
    readonly renderer: { render(scene: Drawn, camera: unknown): void; initTexture(t: unknown): void },
    readonly scene: Drawn,
    readonly kinds = 2,
  ) {}
  prepare(season: string): Promise<void> {
    return new Promise((resolve, reject) => this.prepared.set(season, { resolve, reject }))
  }
  awaited(): boolean {
    return false
  }
  async turnFor(_season: string): Promise<{ waited: number; frame: number | null }> {
    this.ownTurns++
    return { waited: 0, frame: 1 }
  }
  /** In the order of the stage's own hand: a program for each mesh, what some draw of their own, the pictures, the draws. */
  async give(name: string, meshes: Drawn[], first: unknown[], on: () => boolean, owed: (d: Drawn) => boolean): Promise<void> {
    this.hands.push({ name, meshes: [...meshes] })
    if (this.refuse) throw this.refuse
    for (const d of meshes) {
      await this.turnFor(name)
      if (!on()) return
      if (this.during) this.told.push(this.during())
      owed(d)
    }
    for (const d of meshes) {
      if (typeof d.userData.warm !== 'function') continue
      await this.turnFor(name)
      owed(d)
    }
    for (const d of meshes) owed(d)
    for (const t of first) {
      await this.turnFor(name)
      this.renderer.initTexture(t)
    }
    for (let k = 0; k < this.kinds; k++) {
      for (const d of meshes) {
        await this.turnFor(name)
        if (this.during) this.told.push(this.during())
        if (owed(d)) this.draws++
      }
    }
  }
  drawSample(..._args: unknown[]): void {
    this.renderer.render(this.scene, { layers: 1 })
    this.frames++
  }
}

/** A mesh; with `list`, one that is drawn by a list of triangles, which three counts the changes of. */
const mesh = (warm = false, list?: { version: number }): Drawn => ({ visible: true, children: [], layers: { test: () => true }, userData: warm ? { warm: () => undefined } : {}, isMesh: true, ...(list ? { geometry: { index: list } } : {}) })

interface World {
  /** A sound that is slow (`load` with `sound: 'slow'`): one of its files is decoded, all of it is. */
  decoded?: () => void
  warmed?: () => void
  /** The sound's engine as the loader is given it (`load`): how often it was told that its sound is waived. */
  engine?: { waived: number; waive?: () => void }
  p: Page
  pre: Pre
  stage: FakeStage
  renderer: { render(scene: Drawn, camera: unknown): void; initTexture(t: unknown): void; autoClear: boolean; properties: { has(o: unknown): boolean; get(o: unknown): Record<string, unknown> }; rendered: number; sent: unknown[] }
  state: { quality: string; auto: boolean; busy: boolean; lost: boolean }
  tell(): void
  /** How often the loader told the page to stay as it stands (src/main.ts, `stay`). */
  stayed: { n: number }
  /** The scripts of the page that are asked for and not given yet, as the page says it (src/app/mounts.ts): the test holds them. */
  scripts: { owed: Promise<boolean> | null; asked: number }
  /** What the loader handed the page where it gave a load up by a wait (src/loader/index.ts, `stall`): one promise each time. */
  late: Promise<boolean>[]
  owed: { n: number }
  sim: { remote: boolean }
  failReady(e: Error): void
  values: number[]
  /** What the bar says now, noted. */
  look(): number
  /** One frame of the app (src/app/app.ts): nothing where the loader says so, else a frame of the stage. */
  frame(seconds?: number): boolean
  opened: { yes: boolean }
  /** The canvas is let in under the loader (the gate's `live`). */
  live: { yes: boolean }
  /** The frames the last hold of the whole number took (`probe`). */
  held: number
  pictures: { yes: boolean }
  /** The lists of triangles of this page's meshes: what the page opens on shows two meshes that share one, and each other season has one. */
  lists: { version: number }[]
  /** A level is taken: every mesh that has lighter lists takes its list of that level (src/core/models.ts). */
  take(level: string): void
}

const INDEX: Record<string, { path: string; bytes: number }[]> = {
  shared: [{ path: 'shared/a.webp', bytes: 100 }],
  winter: [
    { path: 'winter/b.first.webp', bytes: 20 },
    { path: 'winter/b.webp', bytes: 200 },
  ],
  spring: [
    { path: 'spring/c.first.webp', bytes: 30 },
    { path: 'spring/c.webp', bytes: 300 },
  ],
  summer: [{ path: 'summer/d.webp', bytes: 150 }],
  fall: [{ path: 'fall/e.webp', bytes: 150 }],
}
const SOUND_FILES = [
  { file: 'sfx.m4a', bytes: 40 },
  { file: 'music-winter.m4a', bytes: 60 },
]

function world(opts: { shake?: boolean; reduced?: boolean; hooks?: boolean; sound?: boolean; auto?: boolean; page?: Page; stay?: () => void; late?: () => void } = {}): World {
  const p = opts.page ?? page(opts)
  vi.spyOn(performance, 'now').mockImplementation(() => p.now())
  vi.stubGlobal(
    'MessageChannel',
    class {
      port1: { onmessage: (() => void) | null } = { onmessage: null }
      port2 = { postMessage: () => queueMicrotask(() => this.port1.onmessage?.()) }
    },
  )
  const stayed = { n: 0 }
  const late: Promise<boolean>[] = []
  const scripts: World['scripts'] = { owed: null, asked: 0 }
  const pre = begin(p.canvas, () => {
    stayed.n++
    opts.stay?.()
  })
  if (!pre) throw new Error('the loader did not begin')
  const props = new Map<unknown, Record<string, unknown>>()
  const renderer = {
    rendered: 0,
    sent: [] as unknown[],
    autoClear: true,
    render(): void {
      renderer.rendered++
    },
    initTexture(t: unknown): void {
      renderer.sent.push(t)
      props.set(t, { __webglTexture: {}, __version: (t as { version: number }).version })
    },
    properties: { has: (o: unknown) => props.has(o), get: (o: unknown) => props.get(o) ?? {} },
  }
  const lists: { version: number }[] = [{ version: 0 }, { version: 0 }]
  const scene: Drawn = { visible: true, children: [mesh(false, lists[0]), mesh(true, lists[1]), mesh(false, lists[0])], layers: { test: () => false }, userData: {} }
  const stage = new FakeStage(renderer, scene)
  if (opts.hooks === false) Object.defineProperty(stage, 'give', { value: undefined })
  const state = { quality: 'high', auto: opts.auto !== false, busy: false, lost: false }
  const subscribers = new Set<(s: typeof state) => void>()
  const owed = { n: 0 }
  const sim = { remote: true }
  const textures = new Map<string, unknown[]>(Object.keys(INDEX).map((g) => [g, [{ version: 1 }, { version: 1 }]]))
  let failReady: (e: Error) => void = () => undefined
  const ready = new Promise<void>((_, reject) => (failReady = reject))
  const host: PageHost = {
    seasons: SEASONS,
    levels: ['high', 'medium', 'low'],
    probeFrames: 6,
    govern: { spanSeconds: 2, minFrames: 5 },
    sound: opts.sound === false ? null : SOUND_FILES,
    kinds: () => stage.kinds,
    pictures: (_assets, group) => textures.get(group) ?? [],
    owed: () => owed.n,
    scripts: () => (scripts.asked++, scripts.owed),
  }
  const deps = {
    gfx: { renderer, caps: { maxSamples: 4 } },
    stage,
    sim,
    assets: { index: { sets: { web: INDEX } }, set: 'web', root: () => 'assets/' },
    bridge: { state: () => state, subscribe: (fn: (s: typeof state) => void) => (subscribers.add(fn), () => subscribers.delete(fn)) },
    ready,
    params: { season: OPEN },
    host,
    late: (came: Promise<boolean>) => {
      late.push(came)
      opts.late?.()
    },
  } as unknown as Attached
  pre.attach(deps)
  const values: number[] = []
  let drawn = 0
  const w: World = {
    p,
    pre,
    stage,
    renderer,
    state,
    tell: () => subscribers.forEach((fn) => fn(state)),
    stayed,
    scripts,
    late,
    owed,
    sim,
    failReady,
    values,
    look(): number {
      p.tick()
      const v = Number(p.bar()?.getAttribute('aria-valuenow') ?? Number.NaN)
      if (!Number.isNaN(v)) values.push(v)
      return v
    },
    frame(seconds = 1 / 60): boolean {
      if (pre.gate.idle()) return false
      ;(stage as unknown as { drawSample(...a: unknown[]): void }).drawSample(null, null, null, null, false)
      drawn++
      if (drawn === 2) {
        p.html.dataset.firstPicture = '1'
        p.marked()
      } else if (drawn > 2) pre.gate.frame(seconds)
      return true
    },
    opened: { yes: false },
    live: { yes: false },
    held: 0,
    pictures: { yes: false },
    lists,
    take(level: string): void {
      state.quality = level
      for (const l of lists) l.version++
    },
  }
  void pre.gate.opened.then(() => (w.opened.yes = true))
  void pre.gate.live.then(() => (w.live.yes = true))
  void pre.gate.pictures.then(() => (w.pictures.yes = true))
  return w
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 0))
}

/** The page fetches a file: asked through the loader's `fetch`, answered in pieces, and read to its end as the page reads it. */
async function fetched(w: World, file: string, chunks: number[]): Promise<void> {
  const answer = (w.p.win.fetch as unknown as (url: string) => Promise<Response>)(new URL(file, w.p.doc.baseURI).href)
  w.p.asked.at(-1)!.give(chunks)
  const r = await answer
  const reader = r.body!.getReader()
  for (;;) {
    const { done } = await reader.read()
    w.look()
    if (done) break
  }
}

/** A load from its first frame to the frame before the probe: everything the app does behind the loader, in its order. */
async function load(w: World, opts: { sound?: 'none' | 'warm' | 'slow' | 'late' } = {}): Promise<void> {
  const { p, stage, pre } = w
  w.look()
  await fetched(w, 'assets/shared/a.webp?v=1', [40, 60])
  await fetched(w, 'assets/winter/b.first.webp?v=1', [20])
  // The first frame: noted, not drawn.
  expect(w.frame()).toBe(true)
  await settle()
  w.look()
  // What it noted is given; the frame after it is the page's first picture.
  while (!w.frame()) {
    await settle()
    w.look()
  }
  await settle()
  w.look()
  // Behind the first picture: the whole pictures, the other seasons, the sound.
  w.owed.n = 2
  w.look()
  await fetched(w, 'assets/winter/b.webp?v=1', [100, 100])
  w.owed.n = 1
  w.look()
  for (const season of SEASONS.filter((s) => s !== OPEN)) {
    for (const f of INDEX[season]!.filter((f) => !f.path.includes('.first.'))) await fetched(w, `assets/${f.path}?v=1`, [f.bytes])
  }
  w.owed.n = 0
  p.html.dataset.detail = 'ready'
  p.marked()
  await settle()
  w.look()
  for (const season of SEASONS.filter((s) => s !== OPEN)) {
    const built = stage.prepare(season)
    stage.prepared.get(season)!.resolve()
    await built
    await settle()
    w.look()
    const list = { version: 0 }
    w.lists.push(list)
    const meshes = [mesh(false, list), mesh(true)]
    const hand = (stage as unknown as { give: FakeStage['give'] }).give(season, meshes, [{ version: 1 }], () => true, () => true)
    for (let i = 0; i < 40; i++) {
      await settle()
      w.look()
    }
    await hand
  }
  p.html.dataset.made = 'ready'
  p.marked()
  w.look()
  if (opts.sound === 'none') pre.gate.sound(null)
  // A sound whose script has not come yet (`late`): the loader is given no engine, and is not told that there is none.
  else if (opts.sound !== 'late') {
    let warmed: () => void = () => undefined
    const engine = {
      available: () => true,
      file: (): void => undefined,
      waived: 0,
      waive: (): void => void engine.waived++,
      warm: (onFile?: () => void) =>
        new Promise<void>((resolve) => {
          engine.file = () => onFile?.()
          warmed = () => {
            for (const _f of SOUND_FILES) onFile?.()
            resolve()
          }
        }),
    }
    w.engine = engine
    pre.gate.sound(engine as never)
    for (const f of SOUND_FILES) await fetched(w, `audio/${f.file}`, [f.bytes])
    // A sound that is slow: its bytes are in, and its decoding is not (`w.decoded` says one file, `w.warmed` all).
    if (opts.sound === 'slow') {
      w.decoded = () => engine.file()
      w.warmed = () => warmed()
    } else warmed()
  }
  await settle()
  w.look()
  await settle()
  w.look()
}

/** Whether the loader has begun to go, or has gone. */
const going = (w: World): boolean => w.p.loader()?.dataset.pre !== 'on'

/** The number is whole and the canvas is in under the loader: frames until the loader begins to go. The answer is how many it took. */
function hold(w: World, seconds = 1 / 60, most = 400): number {
  for (let i = 1; i <= most; i++) {
    w.p.pass(seconds * 1000)
    w.frame(seconds)
    w.look()
    if (going(w)) return i
  }
  return -1
}

/**
 * Frames until the number is whole, at most `most`: the answer is how many it took. The frames of the hold after it are
 * run too (`w.held`), so that the page is open when this is over.
 */
function probe(w: World, most = 40, seconds = 1 / 60): number {
  for (let i = 1; i <= most; i++) {
    w.p.pass(seconds * 1000)
    w.frame(seconds)
    w.look()
    if (w.p.bar()?.getAttribute('aria-valuenow') === '100') {
      w.held = going(w) ? 0 : hold(w, seconds)
      return i
    }
  }
  return -1
}

/**
 * The governor judges its first window too slow and takes the level under it; the frames that follow close a window at
 * that level, and the last of them finds it kept. That frame does not open the page: the lists are sent first.
 */
function taken(w: World): void {
  for (let i = 0; i < 6; i++) {
    w.p.pass(16)
    w.frame()
    w.look()
  }
  w.take('medium')
  // The frame that finds the level taken, six that close a window at it, and the frame that finds it kept.
  for (let i = 0; i < 8; i++) {
    expect(w.pre.gate.idle()).toBe(false)
    w.p.pass(16)
    expect(w.frame()).toBe(true)
    w.look()
  }
}

/** The page's tasks run until the loader gives the page its frames again. */
async function sent(w: World): Promise<void> {
  for (let i = 0; i < 40 && w.pre.gate.idle(); i++) {
    await settle()
    w.look()
  }
}

beforeEach(() => {
  vi.restoreAllMocks()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// ---------------------------------------------------------------------------------------------------------------------

describe('the words', () => {
  it('carry the words of Order 689 in three rows, letter for letter: the headline, why the wait is a few moments, and the thanks; no line boasts', () => {
    expect(WORDS.name).toBe('Snow Globe Seasons')
    expect(WORDS.head).toBe('Getting your snow globe ready')
    expect(WORDS.body).toEqual(['This is a heavy application: four detailed 3D seasons, drawn live in your browser.', 'That is why it takes a few moments to load.'])
    expect(WORDS.thanks).toBe('Thank you for your patience.')
    expect(WORDS.of).toBe('/ 100')
    // The headline the owner called obnoxious is gone, and with it every sentence that boasts.
    expect([WORDS.head, ...WORDS.body, WORDS.thanks, WORDS.again].join(' ')).not.toMatch(/not a video|ultra|quality|pushing|limits|Three\.js|Please be patient/i)
  })

  it('set the headline so that a narrow page breaks it before "snow globe" and nowhere else, and change no letter of it', () => {
    const nb = '\u00a0'
    expect(HEAD_TURN).toBe('snow globe')
    expect(headline(WORDS.head)).toBe(`Getting${nb}your snow${nb}globe${nb}ready`)
    expect(plain(headline(WORDS.head))).toBe(WORDS.head)
    // One place where a line may end: two lines at the most, both whole, and no word alone on a line.
    expect(headline(WORDS.head).split(' ')).toEqual([`Getting${nb}your`, `snow${nb}globe${nb}ready`])
    expect(headline('One line')).toBe('One line')
    expect(loaderHtml()).toContain(`<p class="pre-head">${headline(WORDS.head)}</p>`)
  })

  it('set the headline in one line on an upright phone whose words all stand under the globe, so that the lowest line keeps its room over the edge; an upright phone twice as high as wide keeps the two lines over the globe (Order 689, B)', () => {
    // The headline measures 12.42 em on the built page with the loader's face in (p689/words). Under the globe its second
    // line would cost a line of height: the lowest line stood 12.0 px over the edge at 320 by 568, where it had stood 32.0.
    const HEAD_EM = 12.42
    // The type of the words under the globe is a share of the floor under the base, and of the way to the glass's middle
    // column at the most, so that it grows with the window's width (Order 694, F1 and F2); the headline is 1.76 of it.
    const sheet = CSS.slice(0, CSS.indexOf('@container'))
    expect(/\.pre\{([^}]*)\}/.exec(sheet)?.[1]).toContain(';--wu:max(12px,var(--gx)*.0795);')
    expect(sheet).toContain('\n.pre-side>*{--u:clamp(12px,min(var(--fh)/14.6,(var(--fh) - 23.1px)/13.1),var(--wu));--h:1.76em;font-size:var(--u)}\n')
    expect(/\.pre-head\{([^}]*)\}/.exec(sheet)?.[1]).toMatch(/;white-space:nowrap$/)
    for (const wide of [320, 360, 375, 414, 480, 600]) {
      const u = Math.max(12, 0.0795 * (wide / 2))
      const head = 1.76 * u
      // One line, with the loader's margin of 8 px at both sides and room beside it, and still larger than every line
      // but the number.
      expect(HEAD_EM * head).toBeLessThan(wide - 2 * 8 - 8)
      expect(head).toBeGreaterThan(u * 1.6)
    }
    // Where the headline stands over the globe and the room there holds two lines of the large size, it has them.
    const over = /@container air \(min-height:5\.8em\)\{([\s\S]*?)\n\}/.exec(CSS)?.[1] ?? ''
    expect(over).toContain('.pre-side>*{--h:min(2.226em,(var(--ah) - .21em)/2.6)}')
    expect(over).toContain('\n.pre-head{white-space:normal}')
  })

  it('are all the loader says beside its number and the step at work: no percent sign, and no word that a sheet writes', () => {
    const p = page()
    const look = build(p.doc as unknown as Document)
    const texts = (look.root as unknown as El).all().filter((e) => e.children.length === 0 && e.textContent !== '')
    expect(texts.map((e) => plain(e.textContent))).toEqual(['0', WORDS.of, stepText('engine'), WORDS.again, WORDS.head, ...phrases(WORDS.body[0]).map((phrase) => `${phrase} `), WORDS.body[1], WORDS.thanks])
    // The page's name is no word a visitor reads there: a reader is told it by the bar (Order 694, W1).
    expect((look.root as unknown as El).textContent).not.toContain(WORDS.name)
    // The number and what it counts to stand in one node, over the step at work.
    const number = look.number as unknown as El
    expect(number.parent!.children.map((c) => c.textContent)).toEqual(['0', '/ 100'])
    expect(texts.map((e) => e.textContent).join(' ')).not.toContain('%')
    expect(CSS).not.toMatch(/content:\s*['"][^'"]/)
  })

  it('stand in three rows, the thanks on a row of its own, with no line break written into a sentence', () => {
    const p = page()
    const root = build(p.doc as unknown as Document).root as unknown as El
    const column = root.all().find((e) => e.className === 'pre-col')!
    // Three groups, so that each can be given the room a window has for it (Order 694, F1): the live reading of the
    // wait, the headline, and what the page says of itself.
    expect(column.children.map((c) => c.className)).toEqual(['pre-read', 'pre-top', 'pre-say'])
    const [reading, top, say] = column.children as [El, El, El]
    expect(reading.children.map((c) => c.className)).toEqual(['pre-num', 'pre-step', 'pre-again'])
    expect(say.children.map((c) => c.className)).toEqual(['pre-body', 'pre-thanks'])
    const [body, thanks] = say.children as [El, El]
    // The first row is the headline alone: the name of the piece is not shown (Order 694, W1).
    expect(top.children.map((c) => [c.className, c.textContent])).toEqual([['pre-head', headline(WORDS.head)]])
    // The second row is one paragraph of the two sentences, each a node of its own; the third is a paragraph of its own.
    expect(body.tag).toBe('p')
    expect(body.children.map((c) => c.tag)).toEqual(['span', 'span'])
    expect(plain(body.textContent)).toBe(WORDS.body.join(' '))
    // Letter for letter what the two sentences are, and space for space what their phrases are when each is bound as a
    // sentence is: the first word of a phrase and its short words to the word after them.
    expect(body.textContent).toBe(WORDS.body.flatMap(phrases).map(bound).join(' '))
    expect(thanks.tag).toBe('p')
    expect(plain(thanks.textContent)).toBe(WORDS.thanks)
    // No break is written anywhere: where a line ends is the browser's to balance.
    expect(root.all().some((e) => e.tag === 'br')).toBe(false)
    expect(loaderHtml()).not.toMatch(/<br|\n/)
    const sheet = CSS.replace(/@media[\s\S]*$/, '')
    expect(/\.pre-body\{([^}]*)\}/.exec(sheet)?.[1]).toContain('text-wrap:balance')
    expect(sheet).not.toMatch(/white-space:pre/)
  })

  it('are three phrases, words unchanged, each a node of its own in the nodes the loader builds in a model of the document and in the markup the build writes; the sheet is read as text for the rules that set each node on lines of its own, on an upright phone and beside the glass, and for the room of the third line; whether the longest phrase holds one line is reckoned for two page sizes from the sheet’s numbers and from widths measured once on the built page: no line is laid out in this test, and how the words fit in a browser is not seen here (Order 688, B1 and B6, with the words of Order 689, B)', () => {
    // The three lines: the first sentence turns after its colon, the second sentence is a line.
    const lines = ['This is a heavy application:', 'four detailed 3D seasons, drawn live in your browser.', 'That is why it takes a few moments to load.']
    expect(lines.join(' ')).toBe(WORDS.body.join(' '))
    expect(TURN).toBe('four detailed')
    expect(phrases(WORDS.body[0])).toEqual(lines.slice(0, 2))
    expect(phrases(WORDS.body[1])).toEqual([WORDS.body[1]])
    // The first sentence carries its two phrases as nodes; the second is one node. Each is a line where the sheet says so.
    const p = page()
    const root = build(p.doc as unknown as Document).root as unknown as El
    const body = root.all().find((e) => e.className === 'pre-body')!
    const [first, second] = body.children as [El, El]
    expect(first.children.map((c) => [c.tag, plain(c.textContent)])).toEqual([
      ['span', `${lines[0]} `],
      ['span', `${lines[1]} `],
    ])
    expect(second.children).toHaveLength(0)
    expect(plain(second.textContent)).toBe(lines[2])
    expect(loaderHtml()).toContain(`<p class="pre-body"><span><span>${bound(lines[0]!)} </span><span>${bound(lines[1]!)} </span></span><span>${bound(lines[2]!)}</span></p>`)
    // The sheet's own rule, for every page: every node of the paragraph is a line of its own, so the lines are these three
    // where they fit; one that does not fit is balanced in itself. Nothing forbids a line to break and nothing writes one.
    const sheet = CSS.replace(/@media[\s\S]*$/, '')
    const base = sheet.slice(0, sheet.indexOf('@container'))
    expect(base).toContain('\n.pre-body span{display:block;line-height:1.36;text-wrap:balance}\n')
    // No other rule of the sheet takes a phrase off its own lines: where a rule names the nodes of the paragraph again,
    // it sets how close the lines stand, or the rows of the first sentence in a grid of two columns, and nothing else.
    const more = [...sheet.matchAll(/\.pre-body(?: |>)span[^{]*\{([^}]*)\}/g)].map((m) => m[1]!)
    expect(more.length).toBeGreaterThan(1)
    for (const rule of more.slice(1)) expect(rule).toMatch(/^(line-height:[\d.]+|grid-row:1\/span 2)$/)
    expect(/\.pre-body\{([^}]*)\}/.exec(base)?.[1]).not.toMatch(/white-space|nowrap/)
    // An upright phone, where the headline stands over the arc and the rest under the base: each sentence and each of
    // its phrases on lines of its own, balanced, at the leading the phone had. A phrase too long for a line of a phone
    // is so broken in itself, and no line begins in the middle of the other phrase.
    const phone = /@container air \(min-height:2\.2em\)\{([\s\S]*?)\n\}/.exec(CSS)?.[1] ?? ''
    expect(phone).toContain('\n.pre-body span{line-height:1.46}\n')
    expect(CSS).not.toContain('span span')
    // A wide page, where the words stand beside the glass (Order 688, B6): the sheet's rule holds there too, so each
    // phrase is set on lines of its own, and the column balances a phrase it cannot hold in one line. No rule of that
    // page makes the paragraph one flow, and that page has no second plan in it for a window that is wide and low.
    const wide = /@container side [^{]*\(min-width:342px\)\{([\s\S]*?)\n\}/.exec(CSS)?.[1] ?? ''
    expect(wide).not.toBe('')
    expect(wide).not.toContain('.pre-body')
    expect(/\n\.pre-col\{([^}]*)\}/.exec(wide)?.[1]).toMatch(/;text-wrap:balance$/)
    expect(wide).not.toMatch(/@container|max-height|aspect-ratio/)
    // Its column is 0.8 of the room beside the arc and its text 0.0405 of that room: 19.75 em where no bound of the text
    // binds. The longest phrase measures 22.55 em on the built page (p689/b6), so it stands in one line only where the
    // text is held at its 21px and the column is wider than that: on a page of 1920 by 1080 (the arc's radius is 1.06 of
    // the glass's, which measures 337.96px there), and not on one of 1280 by 720 (221.26px), where the phrase is set in
    // two balanced lines and the sentences stand in four lines, each ending where a phrase ends.
    const part = Number(/repeat\(2,calc\(var\(--sr\)\*([\d.]+)\)\)/.exec(wide)?.[1])
    const text = Number(/min\(var\(--sr\)\*([\d.]+),var\(--gr\)\*[\d.]+\)/.exec(wide)?.[1])
    expect([part, text]).toEqual([0.8, 0.0405])
    expect(part / text).toBeCloseTo(19.75, 2)
    const PHRASE_EM = 22.55
    const room = (w: number, r: number): number => w / 2 - 1.06 * r
    const em = (w: number, r: number): number => Math.min(21, Math.max(Math.min(16, Math.max(13, 0.0125 * w)), Math.min(text * room(w, r), 0.074 * r)))
    expect((part * room(1920, 337.96)) / em(1920, 337.96)).toBeGreaterThan(PHRASE_EM)
    expect((part * room(1280, 221.26)) / em(1280, 221.26)).toBeLessThan(PHRASE_EM)
    // The room for the third line: the lines are set closer than the loader's own leading and the thanks stand nearer.
    // The column no longer begins at a fixed step over the glass's lower edge: it begins at the row the base ends at,
    // which the page hands over, and that no line is cut by the window or meets the base is measured on the built page
    // at every window (tools/loaderfit.mjs, the rows clip and meet of its sweep).
    const num = (rule: RegExp, text: string): number => Number(rule.exec(text)?.[1])
    const leading = num(/font:400 16px\/([\d.]+) /, base)
    const lines3 = num(/\.pre-body span\{display:block;line-height:([\d.]+);/, base)
    const WAS = 0.42 // the margin over the thanks, in em, before the third line (Order 688, B1)
    const nearer = WAS - num(/\.pre-thanks\{margin-top:([\d.]+)em/, base)
    expect([leading, lines3]).toEqual([1.46, 1.36])
    expect(nearer).toBeGreaterThan(0)
    expect(/\.pre-col\{([^}]*)\}/.exec(base)?.[1]).toContain(';padding-top:var(--gb);')
    expect(/\.pre-body\{([^}]*)\}/.exec(base)?.[1]).not.toContain('line-height')
    // What that changed, the upright phone whose headline stands over the arc sets as it was: its leading, above, and
    // the gap over the thanks. Beside the glass the column is laid from the top of the page, and the margin over the
    // thanks is the one it had there.
    expect(phone).toContain('\n.pre-thanks{margin-top:.8em}')
    expect(wide).toContain('\n.pre-thanks{margin-top:.3em}')
    expect(/\n\.pre-col\{([^}]*)\}/.exec(wide)?.[1]).toMatch(/^left:calc\(var\(--e\) - var\(--m\)\);top:calc\(0px - var\(--m\)\);/)
  })

  it('holds the owner’s line for a load the page made by itself after a loss in the loader’s nodes, right under the step, out of sight by its rule and shown by one rule under data-again, and holds the place in the page’s first script where the build writes the reader of that load’s record (Order 680, M3; Order 693, M5); no page is loaded and nothing is painted here: the loads are rows M5 of tools/promises.mjs', () => {
    expect(WORDS.again).toBe('Picking up again after a short interruption.')
    const p = page()
    const root = build(p.doc as unknown as Document).root as unknown as El
    const line = root.all().find((e) => e.className === 'pre-again')!
    expect(line.tag).toBe('p')
    expect(line.textContent).toBe('Picking up again after a short interruption.')
    expect(loaderHtml()).toContain('<p class="pre-again">Picking up again after a short interruption.</p>')
    // One line, right under the step, which stands under the number: in the loader's face and the ink of its sentences.
    const column = line.parent!
    expect(column.children.indexOf(line)).toBe(column.children.findIndex((c) => c.className === 'pre-step') + 1)
    const sheet = CSS.replace(/@media[\s\S]*$/, '')
    const rule = /\.pre-again\{([^}]*)\}/.exec(sheet)?.[1] ?? ''
    expect(rule).toMatch(/^visibility:hidden;/)
    expect(rule).not.toMatch(/font-family|font:/)
    expect(rule).toContain(/\.pre-body\{[^}]*(color:[^;}]*)/.exec(sheet)![1]!)
    // Out of sight on every load but that one, and there in every state of the loader: nothing takes it out again. It
    // keeps its room on every load, so that its coming moves no other word (Order 694, F4): out of sight it is hidden
    // and not taken out of the flow. One rule alone shows it, by the page's mark; and one alone takes it out of the
    // flow, on every load alike, where a window is too low for every word (the order of giving way, src/loader/look.ts).
    expect(CSS.match(/data-again/g)).toHaveLength(1)
    expect(sheet).toContain('\n.pre[data-again] .pre-again{visibility:visible}\n')
    expect([...CSS.matchAll(/\.pre-again\{([^}]*)\}/g)].map((m) => m[1]!).filter((r) => /display|visibility/.test(r))).toEqual([rule, 'visibility:visible', 'display:none'])
    // On a wide page, where the words stand beside the glass, it stands at the right with the number and the step
    // (Order 688, B6).
    expect(CSS).toContain('\n.pre-num,.pre-step,.pre-again{grid-column:2;text-align:end}\n')
    expect(CSS).not.toMatch(/data-pre=[a-z]+\][^{]*\.pre-again/)
    // The mark is set by the page's first script, before the first paint, out of the record that the page before wrote
    // into the state of the tab's entry (src/app/mark.ts; the build writes its reader there). The loader's script sets
    // none, and the window's name, which another page can set, is neither read nor written (Order 693, M5).
    const source = read('index.html')
    const place = '/*again:mark*/'
    expect(source.split(place)).toHaveLength(2)
    expect(source.indexOf(place)).toBeGreaterThan(source.indexOf("var pre = document.getElementById('pre')"))
    expect(source.indexOf(place)).toBeGreaterThan(source.indexOf('else pre.parentNode.removeChild(pre)'))
    expect(source.indexOf(place)).toBeLessThan(source.indexOf('document.fonts.load('))
    expect(source).not.toMatch(/window\.name/)
    expect(read('vite.config.ts')).toContain(".replace('/*again:mark*/', () => reader().trim())")
    expect(reader()).not.toMatch(FORBIDDEN)
    expect(reader()).not.toMatch(/window\.name/)
    // The reader on a loader, an entry and a clock of the test's: a record younger than LOAD_MS sets the mark and is
    // taken out; no record, and a loader that was taken out, set none (the cases: tests/context-lost.test.ts).
    const first = new Function('pre', 'history', 'Date', reader()) as (pre: unknown, history: unknown, date: unknown) => void
    for (const [state, there, marked, after] of [
      [{ [MARK]: 1000 }, true, true, null],
      [{ [MARK]: 1000, kept: 1 }, true, true, { kept: 1 }],
      [{ [MARK]: 1000 - 1 }, true, false, null],
      [null, true, false, null],
      [{ kept: 1 }, true, false, { kept: 1 }],
      [{ [MARK]: 1000 }, false, false, { [MARK]: 1000 }],
    ] as const) {
      const pre = { parentNode: there ? {} : null, dataset: {} as Record<string, string> }
      const entry = { state: state as unknown, replaceState: (to: unknown): void => void (entry.state = to) }
      first(pre, entry, { now: () => 1000 + LOAD_MS - 1 })
      expect('again' in pre.dataset, JSON.stringify(state)).toBe(marked)
      expect(entry.state, JSON.stringify(state)).toEqual(after)
    }
    for (const file of LOADER_FILES) expect(read(file), file).not.toMatch(/dataset\.again|data-again'|window\.name/)
    // Nothing else about the loss is said there.
    expect(loaderHtml()).not.toMatch(/lost|loss|stopped|reload|sorry/i)
  })

  it('gives that line, in the sheet read as text, a lower margin that takes back its own line, a gap over the name at least as high as that line, and no rule under data-again for any other node (Order 688, B4); beside the glass its line with its margin is reckoned no higher than the thanks with theirs (Order 688, B6); all of it is reckoned from the sheet’s numbers for a line that stays one line: nothing is laid out, and where the words stand on a second load is not measured in this test', () => {
    const sheet = CSS.replace(/@media[\s\S]*$/, '')
    const rule = /\.pre-again\{([^}]*)\}/.exec(sheet)?.[1] ?? ''
    // Its margins take back the height of its own line: its box adds nothing to the column. (That it is one line on the
    // built page is measured there.) It keeps that box on every load and is only hidden on a first one (Order 694, F4).
    const line = Number(/line-height:([\d.]+)/.exec(rule)?.[1])
    expect(line).toBeGreaterThan(1)
    const [up, down] = (/margin:([\d.]+)em 0 -([\d.]+)em/.exec(rule) ?? []).slice(1).map(Number) as [number, number]
    expect(down).toBeCloseTo(up + line, 9)
    expect(rule).toMatch(/^visibility:hidden;/)
    expect(rule).not.toContain('display')
    // It stands in the gap between the step and the headline, which is at least as high as its line with the margin
    // over it, in the loader's own em.
    const size = Number(/font-size:max\(([\d.]+)em/.exec(rule)?.[1])
    const gap = Number(/\n\.pre-top\{margin-top:([\d.]+)em\}/.exec(sheet)?.[1])
    expect(line * size).toBeGreaterThan(1)
    expect(gap).toBeGreaterThanOrEqual((up + line) * size)
    // And no rule moves the column, or anything in it but the line, on such a load.
    expect(CSS).not.toMatch(/data-again\][^{]*\.pre-(?!again)/)
    // Beside the glass the line stands at the right, right under the step (Order 694, W3): in the step's own row of the
    // grid, under a margin that is the step's margin and line and more, so the two never meet. That row is the row of
    // the sentences at the left, which is higher than both, so the row does not grow. That its coming moves no word,
    // there and at every window, is measured on the built page (tools/loaderfit.mjs, the row moved of its sweep).
    const wide = /@container side [^{]*\(min-width:342px\)\{([\s\S]*?)\n\}/.exec(CSS)?.[1] ?? ''
    expect(wide).toContain('\n.pre-step,.pre-again{grid-row:2;align-self:start}\n')
    const over = Number(/\n\.pre-again\{margin:([\d.]+)em 0 0\}/.exec(wide)?.[1])
    const step = /\.pre-step\{margin-top:([\d.]+)em;[^}]*;line-height:([\d.]+);/.exec(sheet)?.slice(1).map(Number) ?? []
    expect(step).toHaveLength(2)
    expect(over * size).toBeGreaterThanOrEqual(step[0]! + step[1]!)
  })

  it('gives the number, the step and the name calm ground: a soft fall-off in the veil where they stand before the base, the column under the base on an upright phone, and a name that is not faint (Order 680, M5)', () => {
    const sheet = CSS.replace(/@media[\s\S]*$/, '')
    const base = sheet.slice(0, sheet.indexOf('@container'))
    // (a) A layer of the veil and no node: no box and no line. The number and the step no longer stand before the base
    // (Order 694, F1): they stand under the row the base ends at, and the shade begins at that row, at nothing, and
    // grows downwards by stops that each stand at a place of their own and never fall. No shade lies on the base.
    const veil = /\.pre-veil\{([^}]*)\}/.exec(base)?.[1] ?? ''
    const fall = /background:(linear-gradient\([^;]*\));/.exec(veil)?.[1] ?? ''
    const stops = [...fall.matchAll(/\/([.\d]+)\) (?:var\(--gb\)|calc\(var\(--gb\) \+ var\(--m\)\*([\d.]+)\))/g)].map((m) => ({ ink: Number(m[1]), at: Number(m[2] ?? 0) }))
    expect(stops.length).toBeGreaterThanOrEqual(3)
    expect(stops[0]).toEqual({ ink: 0, at: 0 })
    expect(stops.at(-1)!.ink).toBeGreaterThanOrEqual(0.8)
    for (let i = 1; i < stops.length; i++) {
      expect(stops[i]!.at).toBeGreaterThan(stops[i - 1]!.at)
      expect(stops[i]!.ink).toBeGreaterThan(stops[i - 1]!.ink)
    }
    expect(fall.split('gradient(').length).toBe(2)
    expect(veil).not.toMatch(/border|outline|box-shadow/)
    expect(loaderHtml().match(/<div class="pre-veil"><\/div>/g)).toHaveLength(1)
    // (b) At every window the column begins under the base: at the row its foot ends at, which the page's first script
    // reads from the still it places and hands over with the glass (index.html). No fall-off is laid about the base in
    // any plan: the base is whole.
    expect(/\.pre-col\{([^}]*)\}/.exec(base)?.[1]).toContain(';padding-top:var(--gb);')
    expect(read('index.html')).toContain("(s ? ';--gb:' + (g.cy + ((s[7] - s[3]) * g.r) / s[4]) + 'px' : '')")
    expect(CSS).not.toMatch(/--fall|--low|ellipse/)
    // (c) The name is not set at all any more: it is not shown (Order 694, W1).
    expect(CSS).not.toContain('pre-name')
    expect(loaderHtml()).not.toContain(`>${WORDS.name}<`)
  })

  it('binds the first word of a sentence and each short word to the word after it, and changes no letter', () => {
    // The reader saw lines end with "We load", "smoothly from" and "Three.js and": a word bound to the next cannot end a line.
    const nb = '\u00a0'
    expect(bound('Please be patient while all four seasons load up front.')).toBe(`Please${nb}be${nb}patient while all${nb}four seasons load up${nb}front.`)
    expect(bound(WORDS.body[1])).toBe(`That${nb}is${nb}why${nb}it${nb}takes a${nb}few${nb}moments to${nb}load.`)
    expect(phrases(WORDS.body[0]).map(bound)).toEqual([`This${nb}is${nb}a${nb}heavy application:`, `four${nb}detailed 3D${nb}seasons, drawn live in${nb}your browser.`])
    for (const sentence of [...WORDS.body, WORDS.thanks]) {
      expect(plain(bound(sentence))).toBe(sentence)
      // A sentence keeps places where a line may end, and its hyphens stand as they were written.
      expect(bound(sentence)).toContain(' ')
      expect(bound(sentence).endsWith(nb)).toBe(false)
    }
    expect(bound('one')).toBe('one')
  })

  it('are nowhere but in the loader: the build writes them into the page it makes, and the source of the page holds none', () => {
    const elsewhere: string[] = []
    const walk = (dir: string): void => {
      for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const file = `${dir}/${e.name}`
        if (e.isDirectory()) walk(file)
        else if (!file.startsWith('src/loader/') && /Thank you for your patience|heavy application|Getting your snow globe|few moments to load/.test(read(file))) elsewhere.push(file)
      }
    }
    walk('src')
    expect(elsewhere).toEqual([])
    expect(read('index.html')).not.toMatch(/Thank you for your patience|heavy application|Getting your snow globe|few moments to load/)
    // The page's source holds the two places the build fills, once each.
    expect(read('index.html').split('<!--pre:css-->').length).toBe(2)
    expect(read('index.html').split('<!--pre:nodes-->').length).toBe(2)
  })

  it('of the steps are the ruled table, whole and in its order, and the formatter puts the season a step works on into its line; no line of the table holds a word of time or of nearness or a word of the workshop, and none is longer than 30 characters with the word summer in it: the table and the formatter are read, not which step is true of which moment of a load, and not how a line fits on a page (Order 689, B8)', () => {
    // The table as it is ruled, whole and in its order: these are words a visitor reads, so none changes unseen.
    expect(Object.entries(STEPS)).toEqual([
      ['engine', 'Starting up'],
      ['files', 'Fetching the pieces'],
      ['build', 'Building %s'],
      ['shaders', 'Preparing the light \u00b7 %s'],
      ['textures', 'Adding detail \u00b7 %s'],
      ['draws', 'Warming up \u00b7 %s'],
      ['picture', 'Drawing the first picture'],
      ['detail', 'Adding the finest detail'],
      ['sound', 'Loading the sound'],
      ['last', 'Finishing touches'],
      ['probe', 'Tuning the detail to your screen'],
      ['frames', 'Bringing it to life'],
      ['settle', 'Setting the scene'],
      ['ready', 'Ready'],
    ])
    expect(stepText('engine')).toBe('Starting up')
    expect(stepText('build', 'spring')).toBe('Building Spring')
    expect(stepText('shaders', 'storm')).toBe('Preparing the light')
    expect(stepText('textures', 'fall')).toBe('Adding detail \u00b7 Fall')
    expect(stepText('draws', 'summer')).toBe('Warming up \u00b7 Summer')
    expect(stepText('probe')).toBe('Tuning the detail to your screen')
    // A step that is not told what it works on says its work alone.
    expect(stepText('shaders')).toBe('Preparing the light')
    for (const [step, text] of Object.entries(STEPS)) {
      // None is of a time, and none says how near the end is: the ban holds for all fourteen lines, with no exception
      // (Order 689, the ruling on B8).
      expect(text, step).not.toMatch(/second|minute|moment|wait|almost|nearly|soon/i)
      // No word of the workshop is left in a line a visitor reads.
      expect(text, step).not.toMatch(/engine|shader|texture|geometry|decod|upload|compil|off screen|frame|file/i)
      // One line of the narrowest phone: 320 px less the column's margins, in the step's own spaced capitals. The
      // longest step has 32 letters; that it stands on one line there is measured in the built page by
      // tools/loaderfit.mjs (its line "widest step in the step's type", and "lines 1" in its rows of 320 px wide).
      expect(text.replace('%s', 'summer').length).toBeLessThanOrEqual(32)
    }
  })
})

describe('the steps of the measuring', () => {
  it('have no grade of the device in their words, whatever level they are told, and the loader’s source hands them none, while the seasons stay named; in a load of the loader on a model of the page, at each of three levels, the step line is read every time the test looks at the bar: no line seen holds a grade, the measuring is seen under one of its two names, and wherever the line says Bringing it to life the number beside it is 87 or more, which is seen at least once in the three loads (Order 688, B2, in the words of Order 689, B8; the threshold back by Order 693, M6)', async () => {
    expect([STEPS.probe, STEPS.frames, STEPS.settle]).toEqual(['Tuning the detail to your screen', 'Bringing it to life', 'Setting the scene'])
    // Whatever level such a step were told, it would not say it; and no step of the loader's has a grade word in it.
    const grade = /\b(high|medium|low|ultra|final|draft|tier|level|quality|grade|fast|slow|weak|strong)\b/i
    for (const step of ['probe', 'frames', 'settle'] as const) {
      for (const level of ['high', 'medium', 'low', 'ultra', '']) expect(stepText(step, level), `${step} ${level}`).toBe(STEPS[step])
    }
    for (const text of Object.values(STEPS)) expect(text, text).not.toMatch(grade)
    // The loader hands those steps no level, here and wherever a step is named.
    const source = read('src/loader/index.ts')
    expect(source).not.toMatch(/stepText\([^)]*\blevel\b/)
    expect(source).toContain("return stepText(d.bridge.state().auto && under(d) > 0 ? 'probe' : 'frames')")
    expect(source).toContain("return stepText('settle')")
    // 'Bringing it to life' is named in one place, the probe, where the first frames of the live picture are drawn.
    expect(source.split("'frames'").length).toBe(2)
    expect(source).toMatch(/case 'probe':\n[^\n]*\n\s*return stepText\(d\.bridge\.state\(\)\.auto && under\(d\) > 0 \? 'probe' : 'frames'\)/)
    // Every share of the number but the probe's is whole by then: the line stands beside 87 of 100 or more.
    const nearest = Math.floor(100 * (1 - WEIGHTS.probe) + 1e-9)
    expect(nearest).toBeGreaterThanOrEqual(87)
    const near: number[] = []
    // The seasons stay named in the steps that work on one.
    for (const step of ['shaders', 'textures', 'draws'] as const) expect(stepText(step, 'winter')).toBe(STEPS[step].replace('%s', 'Winter'))
    expect(stepText('build', 'fall')).toBe('Building Fall')
    // A load at each level a device can be measured at, seen whole: what the step says while it measures and while it
    // sends the geometry of the level that is kept.
    for (const quality of ['high', 'medium', 'low']) {
      const w = world()
      w.state.quality = quality
      const seen: string[] = []
      const note = (): void => {
        const text = w.p.doc.getElementById(ID.step)!.textContent
        if (text === STEPS.frames) near.push(Number(w.p.doc.getElementById(ID.number)!.textContent))
        if (seen.at(-1) !== text) seen.push(text)
      }
      const look = w.look
      w.look = (): number => {
        const v = look()
        note()
        return v
      }
      w.stage.during = (): boolean => (w.look(), true)
      await load(w)
      note()
      probe(w)
      note()
      await settle()
      note()
      expect(seen.length, quality).toBeGreaterThan(3)
      // The measuring was seen under its name, and no name that was seen holds a grade.
      expect(seen.some((text) => text === STEPS.probe || text === STEPS.frames), `${quality}: ${seen.join(' | ')}`).toBe(true)
      for (const text of seen) expect(text, `${quality}: ${seen.join(' | ')}`).not.toMatch(grade)
    }
    // That one line was seen, and wherever the step said it, the number beside it was 87 or more (Order 689, B8; the
    // threshold and the line it observed are back by Order 693, M6).
    expect(near.length).toBeGreaterThan(0)
    for (const n of near) expect(n, near.join(' ')).toBeGreaterThanOrEqual(nearest)
  })
})

describe('the progress', () => {
  it('is a weighted sum of real work that sums to one', () => {
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
    expect(SEASON.built + SEASON.given).toBeCloseTo(1, 12)
    expect(OPENING.sight + OPENING.hidden).toBeCloseTo(1, 12)
    expect(PROBE.judged + PROBE.settled).toBeCloseTo(1, 12)
    const p = new Progress(SEASONS)
    expect(p.fraction(OPEN)).toBe(0)
    for (const part of ['files', 'detail', 'sound', 'probe']) p.set(part, 1)
    for (const s of SEASONS) for (const part of ['built', 'sight', 'hidden', 'given']) p.set(`${part}:${s}`, 1)
    expect(p.fraction(OPEN)).toBeCloseTo(1, 12)
  })

  it('counts the season the page opens on for more than each of the others, and all of them for the seasons’ share', () => {
    const others = SEASONS.filter((s) => s !== OPEN)
    const of = OPENING_SEASONS + others.length
    const opening = new Progress(SEASONS)
    opening.set(`built:${OPEN}`, 1)
    opening.set(`sight:${OPEN}`, 1)
    opening.set(`hidden:${OPEN}`, 1)
    expect(opening.fraction(OPEN)).toBeCloseTo((WEIGHTS.seasons * OPENING_SEASONS) / of, 12)
    const other = new Progress(SEASONS)
    other.set(`built:${others[0]}`, 1)
    other.set(`given:${others[0]}`, 1)
    expect(other.fraction(OPEN)).toBeCloseTo(WEIGHTS.seasons / of, 12)
    expect(OPENING_SEASONS).toBeGreaterThan(1)
    // A page that names no season it knows counts them alike.
    expect(other.fraction('')).toBeCloseTo(WEIGHTS.seasons / SEASONS.length, 12)
  })

  it('never runs backwards, whatever its parts are told', () => {
    const p = new Progress(SEASONS)
    const parts = ['files', 'detail', 'sound', 'probe', ...SEASONS.flatMap((s) => [`built:${s}`, `sight:${s}`, `hidden:${s}`, `given:${s}`])]
    let seed = 7
    const random = (): number => ((seed = (seed * 48271) % 2147483647), seed / 2147483647)
    let last = 0
    let shown = 0
    for (let i = 0; i < 4000; i++) {
      const value = i % 97 === 0 ? Number.NaN : i % 89 === 0 ? -3 : i % 83 === 0 ? 7 : random()
      p.set(parts[Math.floor(random() * parts.length)]!, value)
      const f = p.fraction(OPEN)
      expect(f).toBeGreaterThanOrEqual(last)
      expect(f).toBeLessThanOrEqual(1)
      expect(shownOf(f, false)).toBeGreaterThanOrEqual(shown)
      last = f
      shown = shownOf(f, false)
    }
  })

  it('shows a hundred only when all of it is ready', () => {
    expect(shownOf(0, false)).toBe(0)
    expect(shownOf(0.999999, false)).toBe(99)
    expect(shownOf(1, false)).toBe(99)
    expect(shownOf(0.4, true)).toBe(100)
    expect(shownOf(0.29, false)).toBe(29)
  })

  it('counts bytes of the files it expects, and none for more than its size', () => {
    const want = expectedFiles(INDEX, SEASONS, OPEN, SOUND_FILES)
    // What the page opens on is fetched twice, first and whole; the other seasons whole alone; the sound's files.
    expect([...want.keys()].sort()).toEqual(
      ['assets/shared/a.webp', 'assets/winter/b.first.webp', 'assets/winter/b.webp', 'assets/spring/c.webp', 'assets/summer/d.webp', 'assets/fall/e.webp', 'audio/sfx.m4a', 'audio/music-winter.m4a'].sort(),
    )
    const b = new Bytes()
    b.expect(want)
    expect(b.expected).toBe(100 + 20 + 200 + 300 + 150 + 150 + 40 + 60)
    b.add('assets/shared/a.webp', 60)
    b.add('assets/nowhere.bin', 5000)
    expect(b.received).toBe(60)
    b.add('assets/shared/a.webp', 600)
    expect(b.received).toBe(100)
    // A file that came in one piece from the browser's store, or coded smaller than it is, is whole all the same.
    b.whole('assets/winter/b.webp')
    expect(b.received).toBe(300)
    b.whole('assets/nowhere.bin')
    expect(b.received).toBe(300)
    expect(b.fraction()).toBeCloseTo(300 / 1020, 12)
    expect(expectedFiles(INDEX, SEASONS, OPEN, null).has('audio/sfx.m4a')).toBe(false)
  })

  it('counts the steps of a hand as the stage takes them, each for the work it is', () => {
    const meshes = [mesh(), mesh(true)]
    const plan = new Plan(meshes, 1, 2)
    const seen: number[] = []
    const ask = (d: Drawn): void => {
      plan.asked(d)
      seen.push(plan.fraction)
    }
    // A program asked for each, what one draws of its own, the asking that is no step, a picture, two draws each.
    const total = 2 * STEP.ask + STEP.draw + STEP.picture + 4 * STEP.draw
    for (const d of meshes) ask(d)
    expect(seen.at(-1)).toBeCloseTo((2 * STEP.ask) / total, 12)
    ask(meshes[1]!)
    expect(seen.at(-1)).toBeCloseTo((2 * STEP.ask + STEP.draw) / total, 12)
    for (const d of meshes) ask(d)
    // The asking between the steps moved nothing.
    expect(seen.at(-1)).toBeCloseTo((2 * STEP.ask + STEP.draw) / total, 12)
    plan.picture()
    plan.picture()
    for (let k = 0; k < 2; k++) for (const d of meshes) ask(d)
    expect(seen).toEqual([...seen].sort((a, b) => a - b))
    expect(seen[0]).toBeCloseTo(STEP.ask / total, 12)
    expect(plan.fraction).toBe(1)
    // A program that comes ready counts for nothing where none is linked aside.
    const none = new Plan(meshes, 0, 1)
    none.linked()
    expect(none.fraction).toBe(0)
  })

  // Everything up front: a mesh that makes a picture of its own in the frame that first draws it gives the stage what to
  // make while the page loads, and the plan above counts it. The drops of spring did; the frost of winter does too, so
  // that nothing is asked of the GPU at the first shake into winter (tests/frost-warm.test.ts holds what it makes).
  it('counts what the frost of winter makes of its own, as it counts what the drops of spring draw', () => {
    const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')
    expect(read('src/seasons/spring/glass.ts')).toMatch(/\.userData\.warm = warmSoft\b/)
    expect(read('src/seasons/winter/frost.ts')).toMatch(/\bmesh\.userData\.warm = warmBehind\b/)
    const frost = mesh(true)
    const plan = new Plan([frost], 0, 1)
    plan.asked(frost)
    plan.asked(frost)
    expect(plan.fraction).toBeCloseTo((STEP.ask + STEP.draw) / (STEP.ask + 2 * STEP.draw), 12)
  })

  it('counts each program that comes ready where the browser links aside, so the wait for them is not a stand', () => {
    const meshes = [mesh(), mesh(), mesh()]
    const plan = new Plan(meshes, 0, 1, true)
    const total = 3 * STEP.ask + 3 * STEP.link + 3 * STEP.drawLinked
    for (const d of meshes) plan.asked(d)
    const asked = plan.fraction
    expect(asked).toBeCloseTo((3 * STEP.ask) / total, 12)
    // The hand waits for the programs: each that comes ready moves the number.
    const seen: number[] = []
    for (let i = 0; i < 3; i++) {
      plan.linked()
      seen.push(plan.fraction)
    }
    expect(seen[0]).toBeGreaterThan(asked)
    expect(seen).toEqual([...new Set(seen)].sort((a, b) => a - b))
    // More than were asked for count for nothing.
    plan.linked()
    expect(plan.fraction).toBe(seen[2])
    for (const d of meshes) plan.asked(d)
    for (const d of meshes) plan.asked(d)
    expect(plan.fraction).toBe(1)
    // The waiting is the larger part of such a hand, as the draws are of one that does not link aside.
    expect(STEP.link).toBeGreaterThan(STEP.drawLinked)
    expect(STEP.draw).toBeGreaterThan(STEP.ask)
  })

  it('hears three’s own call for programs linked aside, and gives the renderer back as it was', async () => {
    const meshes = [mesh(), mesh()]
    const ready: (() => void)[] = []
    const own = (): Promise<void> => new Promise<void>((resolve) => ready.push(resolve))
    const renderer = { render: () => undefined, initTexture: () => undefined, autoClear: true, extensions: { has: (n: string) => n === 'KHR_parallel_shader_compile' }, compileAsync: own }
    const stage = {
      async give(_name: string, ms: Drawn[], _first: unknown[], _on: () => boolean, owed: (d: Drawn) => boolean): Promise<void> {
        await Promise.all(ms.map((d) => (owed(d), renderer.compileAsync())))
      },
      turnFor: async () => ({ waited: 0, frame: 1 }),
      drawSample: () => undefined,
    }
    const told: number[] = []
    const warm = new Warm({ renderer } as never, stage as never, { season: OPEN, kinds: () => 1, pictures: () => [], lost: () => false, given: (_name, done) => told.push(done), built: () => undefined, worked: () => undefined })
    expect(warm.hook()).toBe(true)
    expect(renderer.compileAsync).not.toBe(own)
    const hand = stage.give('spring', meshes, [], () => true, () => true)
    await settle()
    const asked = told.at(-1)!
    expect(asked).toBeGreaterThan(0)
    ready[0]!()
    await settle()
    expect(told.at(-1)).toBeGreaterThan(asked)
    expect(told.at(-1)).toBeLessThan(1)
    ready[1]!()
    await hand
    expect(told.at(-1)).toBe(1)
    expect(told).toEqual([...told].sort((a, b) => a - b))
    warm.unhook()
    expect(renderer.compileAsync).toBe(own)
  })
})

describe('the fence behind each slice of work for the graphics device', () => {
  /** The device's queue, as far as the loader looks at it: the test says when the device has come to a fence. */
  const queue = () => {
    const q = {
      SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
      TIMEOUT_EXPIRED: 0x911b,
      set: 0,
      flushed: 0,
      looks: 0,
      deleted: [] as unknown[],
      through: false,
      waits: [] as number[][],
      fenceSync(condition: number, flags: number): unknown {
        expect([condition, flags]).toEqual([q.SYNC_GPU_COMMANDS_COMPLETE, 0])
        q.through = false
        return { fence: ++q.set }
      },
      clientWaitSync(_sync: unknown, flags: number, timeout: number): number {
        q.looks++
        q.waits.push([flags, timeout])
        return q.through ? 0x911a : q.TIMEOUT_EXPIRED
      },
      deleteSync(sync: unknown): void {
        q.deleted.push(sync)
      },
      flush(): void {
        q.flushed++
      },
    }
    return q
  }
  const made = (q: Queue | null, lost = { gone: false }) => {
    const drawn: unknown[][] = []
    const renderer = { render: (..._args: unknown[]) => void drawn.push([]), initTexture: (_t: unknown) => undefined, autoClear: true, ...(q ? { getContext: () => q } : {}) }
    const scene = mesh()
    const stage = {
      // A hand of two slices: it asks whether each mesh is owed, and waits for a turn after each.
      async give(name: string, ms: Drawn[], _first: unknown[], _on: () => boolean, owed: (d: Drawn) => boolean): Promise<void> {
        for (const d of ms) {
          owed(d)
          await (stage as unknown as { turnFor(n: string): Promise<{ waited: number }> }).turnFor(name).then((t) => waits.push(t.waited))
        }
      },
      turnFor: async () => ({ waited: 0, frame: 1 }),
      // A frame of the stage: one pass of the renderer.
      drawSample: (..._args: unknown[]) => renderer.render(scene, { layers: {} }),
    }
    const waits: number[] = []
    const worked: (string | undefined)[] = []
    const warm = new Warm({ renderer } as never, stage as never, { season: OPEN, kinds: () => 1, pictures: () => [], lost: () => lost.gone, given: () => undefined, built: () => undefined, worked: (n) => worked.push(n) })
    return { warm, stage, renderer, waits, worked, drawn }
  }

  it('gives no turn before the device is through with what the slice gave it, and looks at the fence without ever waiting for it', async () => {
    const q = queue()
    const { warm, stage, waits, worked } = made(q as unknown as Queue)
    expect(warm.hook()).toBe(true)
    const hand = stage.give('spring', [mesh(), mesh()], [], () => true, () => true)
    await settle()
    // The first slice asked for a mesh: a fence stands behind it, it was sent, and the turn is not given.
    expect([q.set, q.flushed]).toEqual([1, 1])
    expect(worked).toEqual([])
    expect(q.looks).toBeGreaterThan(1)
    // Every look returns at once: no flag that sends, and no time to wait.
    expect(new Set(q.waits.map((w) => w.join())).size).toBe(1)
    expect(q.waits[0]).toEqual([0, 0])
    expect(q.deleted).toEqual([])
    // The device comes to the fence: the fence is taken out, the turn is given, and the next slice sets its own.
    q.through = true
    await settle()
    expect(worked).toEqual(['spring'])
    expect(q.deleted).toEqual([{ fence: 1 }])
    expect([q.set, q.flushed]).toEqual([2, 2])
    q.through = true
    await hand
    expect(worked).toEqual(['spring', 'spring'])
    expect(q.deleted).toEqual([{ fence: 1 }, { fence: 2 }])
    expect(waits).toHaveLength(2)
    warm.unhook()
  })

  it('sets no fence behind a slice that gave the device nothing, and none where the browser has no fences', async () => {
    const q = queue()
    const a = made(q as unknown as Queue)
    a.warm.hook()
    // A mesh that is not owed is not given: the turn after it is a plain task of the page.
    await a.stage.give('spring', [mesh(), mesh()], [], () => true, () => false)
    expect(q.set).toBe(0)
    expect(a.worked).toEqual(['spring', 'spring'])
    // A turn of a making (no hand at work) likewise.
    await a.warm.turn('summer')
    expect(q.set).toBe(0)
    a.warm.unhook()
    // A browser without fences (WebGL 1), and a renderer that has no context to give: turns as before.
    for (const none of [null, {} as Queue]) {
      const b = made(none)
      b.warm.hook()
      await b.stage.give('spring', [mesh()], [], () => true, () => true)
      expect(b.worked).toEqual(['spring'])
      b.warm.unhook()
    }
  })

  it('counts a picture sent and a frame drawn as work for the device, and the frame that is only noted as none', async () => {
    const q = queue()
    const { warm, stage, renderer, drawn } = made(q as unknown as Queue)
    warm.hook()
    // The first frame of a page that paints is noted, not drawn: nothing went to the device.
    stage.drawSample(0, 0, null)
    expect(drawn).toHaveLength(0)
    await warm.turn()
    expect(q.set).toBe(0)
    // The next is drawn: the turn after it stands at a fence.
    stage.drawSample(0, 0, null)
    expect(drawn).toHaveLength(1)
    let given = false
    void warm.turn().then(() => (given = true))
    await settle()
    expect([q.set, given]).toEqual([1, false])
    q.through = true
    await settle()
    expect(given).toBe(true)
    // And a picture sent.
    renderer.initTexture({})
    given = false
    void warm.turn().then(() => (given = true))
    await settle()
    expect([q.set, given]).toEqual([2, false])
    q.through = true
    await settle()
    expect(given).toBe(true)
    warm.unhook()
  })

  it('does not count the stand at a fence as the wait of a turn, so that no making takes a long slice for it', async () => {
    const q = queue()
    const { warm, stage } = made(q as unknown as Queue)
    let clock = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    warm.hook()
    stage.drawSample(0, 0, null)
    stage.drawSample(0, 0, null)
    const turn = warm.turn('summer')
    await settle()
    expect(q.set).toBe(1)
    // The device is at the frame for four seconds.
    clock += 4000
    q.through = true
    const { waited } = await turn
    expect(waited).toBe(0)
    // A turn that stood at no fence says how long it waited, as before.
    const plain = warm.turn('summer')
    clock += 7
    expect((await plain).waited).toBe(7)
    warm.unhook()
  })

  it('waits for a device no longer than its bound, holds nothing for a page nobody looks at, and gives every turn once the stage is given back', async () => {
    // A device that never comes to the fence: the work goes on after the bound, as it did before there were fences.
    const q = queue()
    const a = made(q as unknown as Queue)
    let clock = 0
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    a.warm.hook()
    a.renderer.initTexture({})
    let given = false
    void a.warm.turn('spring').then(() => (given = true))
    await settle()
    expect(given).toBe(false)
    clock += FENCE_MS - 1
    await settle()
    expect(given).toBe(false)
    clock += 1
    await settle()
    expect(given).toBe(true)
    expect(q.deleted).toEqual([{ fence: 1 }])
    expect(FENCE_MS).toBeGreaterThanOrEqual(10_000)
    a.warm.unhook()

    // A page nobody looks at: its timers come a second apart, and it has no loader to keep in motion.
    vi.stubGlobal('document', { visibilityState: 'hidden' })
    const h = queue()
    const b = made(h as unknown as Queue)
    b.warm.hook()
    b.renderer.initTexture({})
    await b.warm.turn('spring')
    expect(h.set).toBe(0)
    b.warm.unhook()
    vi.unstubAllGlobals()

    // The stage is given back while a turn stands at a fence: the fence is taken out and the turn is given.
    const u = queue()
    const c = made(u as unknown as Queue)
    c.warm.hook()
    c.renderer.initTexture({})
    given = false
    void c.warm.turn('spring').then(() => (given = true))
    await settle()
    expect([u.set, given]).toEqual([1, false])
    c.warm.unhook()
    expect(u.deleted).toEqual([{ fence: 1 }])
    await settle()
    expect(given).toBe(true)

    // A device that throws at a fence is asked for none again, and a page that lost its picture is not held.
    const t = queue()
    t.fenceSync = () => {
      throw new Error('no fences')
    }
    const d = made(t as unknown as Queue)
    d.warm.hook()
    d.renderer.initTexture({})
    await d.warm.turn('spring')
    d.renderer.initTexture({})
    await d.warm.turn('spring')
    expect(d.worked).toEqual(['spring', 'spring'])
    d.warm.unhook()
  })

  it('is set by the loader’s own turns alone: the page that is open sets none', () => {
    const text = read('src/loader/warm.ts')
    // One place sets a fence, and it is passed only while the stage is hooked.
    expect(text.match(/\.fenceSync\(/g)).toHaveLength(1)
    expect(text).toContain('if (!q || !this.hooked) return false')
    // No look at a fence waits or sends: flags 0 and no time.
    expect(text.match(/\.clientWaitSync\(/g)).toHaveLength(1)
    expect(text).toContain('q.clientWaitSync(this.fence.sync, 0, 0)')
    // Nothing of the loader calls for an answer of the device that would wait for it.
    for (const file of LOADER_FILES) expect(read(file), file).not.toMatch(/\.finish\(\)|getSyncParameter|readPixels/)
    // And nothing outside the loader sets one: the stage and the page that is open are as they were.
    for (const file of ['src/scene/stage.ts', 'src/scene/steps.ts', 'src/app/app.ts', 'src/core/gl.ts']) expect(read(file), file).not.toMatch(/fenceSync|clientWaitSync/)
  })
})

describe('the window of frames beside the governor', () => {
  it('closes at the very frames the governor’s closes at', () => {
    let seed = 11
    const random = (): number => ((seed = (seed * 48271) % 2147483647), seed / 2147483647)
    for (const pace of [1 / 60, 1 / 12, 0.45, 1.6]) {
      const governor = new Governor('high')
      const frames = new Frames(config.live.probeFrames, GOVERN.spanSeconds, GOVERN.minFrames)
      const held = governor as unknown as { frames: number[] }
      for (let i = 0; i < 700; i++) {
        const seconds = i % 53 === 0 ? 0 : pace * (0.5 + random())
        governor.frame(seconds)
        const closed = seconds > 0 && held.frames.length === 0
        expect(frames.frame(seconds), `frame ${i} at a pace of ${pace}`).toBe(closed)
        if (i % 211 === 210) {
          governor.rest()
          frames.rest()
        }
      }
    }
  })

  it('is held to the governor as it is written', () => {
    const quality = read('src/core/quality.ts')
    expect(quality).toContain('const LONGEST_FRAME = 1')
    expect(quality).toContain('if (count < config.live.probeFrames && !(this.span >= GOVERN.spanSeconds && count >= GOVERN.minFrames)) return false')
    // The loader hears a frame directly before the governor does, and no other frame.
    expect(read('src/app/app.ts')).toMatch(/onFrame\?\.\(dt\)\n\s+if \(!session\.skipping && !d\.stage\.awaited\?\.\(\) && governor\.frame\(dt\)\) applyLevel\(\)/)
  })
})

describe('the stage’s members the loader takes', () => {
  it('have the form the loader takes them to have', () => {
    const stage = read('src/scene/stage.ts')
    expect(stage).toContain('private async give(name: string, meshes: Drawn[], first: THREE.Texture[], on: () => boolean, owed: (d: Drawn) => boolean): Promise<void> {')
    expect(stage).toContain('private async turnFor(season: string): Promise<Turn> {')
    expect(stage).toContain('drawSample(target: THREE.WebGLRenderTarget, pose: Pose, sample: Sample | null, moment: Moment, shadows: boolean): void {')
    expect(stage).toContain('prepare(season: string): Promise<void> {')
    // Every turn of a hand is asked of `turnFor`, and its pictures go by `initTexture`.
    expect(stage).toContain('() => this.turnFor(name)')
    expect(stage).toContain('await run([...pictures].map((t) => () => renderer.initTexture(t)))')
  })
})

describe('a load behind the loader', () => {
  it('stands on the page from the start: busy, named, with its values, and the controls out of reach', () => {
    const w = world()
    const { p } = w
    const loader = p.loader()!
    expect(loader.parent).toBe(p.body)
    expect(p.body.children.indexOf(loader)).toBe(p.body.children.indexOf(p.app) + 1)
    expect(p.app.getAttribute('aria-busy')).toBe('true')
    expect(p.ui.inert).toBe(true)
    const bar = p.bar()!
    expect(bar.getAttribute('aria-valuemin')).toBe('0')
    expect(bar.getAttribute('aria-valuemax')).toBe('100')
    expect(bar.getAttribute('aria-valuenow')).toBe('0')
    // The loader has one name, the page's, and the bar itself carries it: no node shows it and none is pointed at
    // (Order 694, W1).
    expect(bar.getAttribute('aria-label')).toBe(WORDS.name)
    expect(bar.getAttribute('aria-labelledby')).toBeNull()
    // What the eye reads of the number is hidden from a reader, who is told by the bar.
    expect(p.doc.getElementById(ID.number)!.parent!.getAttribute('aria-hidden')).toBe('true')
    // Every way in is stopped while it is up.
    for (const type of ['keydown', 'pointerdown', 'click', 'touchstart', 'wheel', 'devicemotion']) expect(p.listeningTo(type), type).toBe(1)
    expect(p.stylesheets()).toBe(1)
  })

  it('never runs backwards from its first frame to the reveal, and reaches a hundred only at the reveal', async () => {
    const w = world()
    await load(w)
    expect(w.opened.yes).toBe(false)
    expect(Math.max(...w.values)).toBeLessThan(100)
    const took = probe(w)
    await settle()
    expect(took).toBeGreaterThan(0)
    expect(w.opened.yes).toBe(true)
    expect(w.values[0]).toBe(0)
    expect(w.values.at(-1)).toBe(100)
    expect(w.values).toEqual([...w.values].sort((a, b) => a - b))
    // Whole once, and whole from then on: one look at it, and one for every frame it stood.
    expect(w.values.filter((v) => v === 100).length).toBe(1 + w.held)
    // It moved through the load, and did not wait at one number to jump at the end.
    expect(new Set(w.values).size).toBeGreaterThan(20)
    expect(w.values.at(-2)).toBeGreaterThanOrEqual(90)
  })

  it('draws no frame while the seasons are made, and takes none of the stage’s turns from the page’s frames', async () => {
    const w = world()
    w.look()
    w.stage.during = () => w.pre.gate.idle()
    expect(w.pre.gate.idle()).toBe(false)
    expect(w.frame()).toBe(true)
    // The first frame drew nothing: it noted what it would have drawn.
    expect(w.renderer.rendered).toBe(0)
    await settle()
    // What it noted was given by the stage's hand, a step a turn, and a frame of the page that came meanwhile drew nothing.
    expect(w.stage.told.length).toBe(3 + 2 * 3)
    expect(w.stage.told.every((idle) => idle)).toBe(true)
    expect(w.stage.draws).toBe(2 * 3)
    // The frame after it is drawn in full: the page's first picture.
    expect(w.pre.gate.idle()).toBe(false)
    expect(w.frame()).toBe(true)
    expect(w.renderer.rendered).toBe(1)
    await settle()
    // And none after it while the rest is made: the stage's turns are the loader's, not the page's frames.
    expect(w.pre.gate.idle()).toBe(true)
    expect(w.frame()).toBe(false)
    expect(w.renderer.rendered).toBe(1)
    const told = w.stage.told.length
    const hand = (w.stage as unknown as { give: FakeStage['give'] }).give('spring', [mesh(), mesh()], [], () => true, () => true)
    await settle()
    await hand
    expect(w.stage.told.length).toBe(told + 2 + 2 * 2)
    expect(w.stage.told.every((idle) => idle)).toBe(true)
    expect(w.stage.ownTurns).toBe(0)
    expect(w.renderer.rendered).toBe(1)
  })

  it('hands the page the very answer the browser gave, and counts its bytes on a twin of it as they come', async () => {
    const w = world()
    const start = w.look()
    const answer = (w.p.win.fetch as unknown as (url: string) => Promise<FakeResponse>)('http://globe.test/site/assets/winter/b.webp?v=1')
    const line = w.p.asked.at(-1)!.open()
    const r = await answer
    expect(r).toBeInstanceOf(FakeResponse)
    // The page has read nothing of it yet: what is shown follows the bytes as they come, not the page's reading of them.
    line.push(100)
    await settle()
    const half = w.look()
    line.push(100)
    line.close()
    await settle()
    const whole = w.look()
    expect(half).toBeGreaterThan(start)
    expect(whole).toBeGreaterThan(half)
    // And the page reads all of it, as if nobody had looked.
    const reader = r.body!.getReader()
    let bytes = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
    }
    expect(bytes).toBe(200)
    expect(w.p.lost.calls).toBe(0)
  })

  it('asks for the sound only once every file of the picture is in', async () => {
    const w = world()
    w.look()
    expect(w.pictures.yes).toBe(false)
    w.p.html.dataset.firstPicture = '1'
    w.p.marked()
    await settle()
    expect(w.pictures.yes).toBe(false)
    w.p.html.dataset.detail = 'ready'
    w.p.marked()
    await settle()
    expect(w.pictures.yes).toBe(true)
    // The app waits for it before it asks for the sound's script and files, and tells the gate where no sound will come.
    expect(read('src/app/app.ts')).toMatch(
      / {4}if \(d\.gate\) \{\n {6}if \(audioShips && !probing && !gone\) await d\.gate\.pictures\n {6}if \(!audioShips \|\| probing \|\| gone\) d\.gate\.sound\(null\)\n {4}\}\n {4}if \(!audioShips \|\| probing \|\| gone\) return\n {4}const audio = await loadAudio\(\)\n/,
    )
  })

  it('opens only after the governor has judged a window of frames and kept its level', async () => {
    const w = world()
    await load(w)
    // Six frames close a window here; the frame after it finds the level kept.
    expect(probe(w)).toBe(7)
  })

  it('begins its window again where the governor takes another level, and opens at the level it then keeps', async () => {
    const w = world()
    await load(w)
    for (let i = 0; i < 6; i++) {
      w.p.pass(16)
      w.frame()
      w.look()
    }
    // The governor judged that window too slow.
    w.state.quality = 'medium'
    expect(probe(w)).toBe(8)
    expect(w.values).toEqual([...w.values].sort((a, b) => a - b))
  })

  it('sends the lists of triangles again where the governor takes another level than the seasons were made at, and opens only then', async () => {
    const w = world()
    await load(w)
    const hands = w.stage.hands.length
    taken(w)
    expect(w.p.bar()?.getAttribute('aria-valuenow')).not.toBe('100')
    expect(w.opened.yes).toBe(false)
    const before = w.values.at(-1)!
    // No frame is drawn while they are sent: the page's frames are told so, at every step of the hand.
    const drawn = w.renderer.rendered
    const told = w.stage.told.length
    w.stage.during = () => w.pre.gate.idle()
    expect(w.pre.gate.idle()).toBe(true)
    expect(w.frame()).toBe(false)
    await sent(w)
    expect(w.pre.gate.idle()).toBe(false)
    expect(w.renderer.rendered).toBe(drawn)
    expect(w.stage.told.length).toBeGreaterThan(told)
    expect(w.stage.told.slice(told).every((idle) => idle)).toBe(true)
    // By the stage's own hand, under the name each list was given by, and with one mesh for each list.
    expect(w.stage.hands.slice(hands).map((h) => [h.name, h.meshes.length])).toEqual([
      [OPEN, 2],
      ['spring', 1],
      ['summer', 1],
      ['fall', 1],
    ])
    for (const h of w.stage.hands.slice(hands)) for (const d of h.meshes) expect(w.lists).toContain(d.geometry?.index)
    // The number went on with that work, and is not whole before the page is.
    expect(w.opened.yes).toBe(false)
    expect(w.values.at(-1)).toBeGreaterThan(before)
    expect(w.values.at(-1)).toBe(99)
    // The frame after it is drawn whole, behind the loader still, and opens the page. Nothing is sent twice.
    expect(probe(w)).toBe(1)
    await settle()
    expect(w.opened.yes).toBe(true)
    expect(w.renderer.rendered).toBe(drawn + 1 + w.held)
    expect(w.stage.hands.length).toBe(hands + 4)
    expect(w.values).toEqual([...w.values].sort((a, b) => a - b))
    // Whole once, and whole from then on: one look at it, and one for every frame it stood.
    expect(w.values.filter((v) => v === 100).length).toBe(1 + w.held)
  })

  it('sends them again for the level that is kept in the end, where the governor takes one more', async () => {
    const w = world()
    await load(w)
    const hands = w.stage.hands.length
    taken(w)
    await sent(w)
    expect(w.stage.hands.length).toBe(hands + 4)
    // The governor takes the last level in the frame that would have opened the page: that frame is drawn and opens nothing.
    w.take('low')
    w.p.pass(16)
    expect(w.frame()).toBe(true)
    w.look()
    expect(w.opened.yes).toBe(false)
    // The frame that finds the level taken has begun again: three whole frames at the last level, then the lists of that level.
    for (let i = 0; i < 4; i++) {
      w.p.pass(16)
      expect(w.frame()).toBe(true)
      w.look()
    }
    expect(w.opened.yes).toBe(false)
    expect(w.pre.gate.idle()).toBe(true)
    await sent(w)
    expect(w.stage.hands.length).toBe(hands + 8)
    expect(probe(w)).toBe(1)
    await settle()
    expect(w.opened.yes).toBe(true)
    expect(w.values).toEqual([...w.values].sort((a, b) => a - b))
  })

  it('sends no list again where the governor keeps the level the seasons were made at', async () => {
    const w = world()
    await load(w)
    const hands = w.stage.hands.length
    expect(probe(w)).toBe(7)
    await settle()
    expect(w.opened.yes).toBe(true)
    expect(w.stage.hands.length).toBe(hands)
  })

  it('leaves a list that cannot be sent to the frame that shows it, as it was before, and opens all the same', async () => {
    const w = world()
    await load(w)
    const hands = w.stage.hands.length
    taken(w)
    w.stage.refuse = new Error('the stage cannot take this hand')
    await sent(w)
    // Each hand was asked once, and none is asked again.
    expect(w.stage.hands.length).toBe(hands + 4)
    expect(probe(w)).toBe(1)
    await settle()
    expect(w.opened.yes).toBe(true)
    expect(w.stage.hands.length).toBe(hands + 4)
    expect(w.values).toEqual([...w.values].sort((a, b) => a - b))
  })

  it('waits for no window at the last level, where the governor has nothing left to judge', async () => {
    const w = world()
    await load(w)
    for (const next of ['medium', 'low']) {
      // The frame after a level is taken is the governor's first and not counted; six more close its window.
      for (let i = 0; i < (next === 'medium' ? 6 : 7); i++) {
        w.p.pass(16)
        w.frame()
        w.look()
      }
      expect(w.p.bar()?.getAttribute('aria-valuenow')).not.toBe('100')
      w.state.quality = next
    }
    // The frame that finds the last level, three whole frames at it, and the frame that opens.
    expect(probe(w)).toBe(5)
    expect(w.values).toEqual([...w.values].sort((a, b) => a - b))
  })

  it('does not count the frames the governor does not count', async () => {
    const w = world()
    await load(w)
    w.state.busy = true
    expect(probe(w, 20)).toBe(-1)
    w.state.busy = false
    expect(probe(w)).toBe(7)
  })

  it('opens a page with a level named in its address after three whole frames', async () => {
    const w = world({ auto: false })
    await load(w)
    expect(probe(w)).toBe(4)
  })

  it('waits a few frames for the simulation’s worker, and not for ever', async () => {
    const w = world()
    w.sim.remote = false
    await load(w)
    expect(probe(w)).toBe(12)
  })

  it('opens without sound where the page has none', async () => {
    const w = world({ sound: false })
    await load(w, { sound: 'none' })
    expect(probe(w)).toBe(7)
    expect(w.values.at(-1)).toBe(100)
    expect(w.values).toEqual([...w.values].sort((a, b) => a - b))
  })

  it('still loads where the stage is not as it takes it to be, on the page’s own frames', async () => {
    const w = world({ hooks: false })
    w.look()
    expect(w.frame()).toBe(true)
    expect(w.frame()).toBe(true)
    // Both frames were drawn, and no frame is held back: the stage needs them for its turns.
    expect(w.renderer.rendered).toBe(2)
    expect(w.pre.gate.idle()).toBe(false)
    w.p.html.dataset.detail = 'ready'
    w.p.html.dataset.made = 'ready'
    w.p.marked()
    w.pre.gate.sound(null)
    await settle()
    w.look()
    await settle()
    expect(probe(w)).toBeGreaterThan(0)
    await settle()
    expect(w.opened.yes).toBe(true)
    expect(w.values).toEqual([...w.values].sort((a, b) => a - b))
  })

  it('sends the whole pictures that came after their first before it draws again', async () => {
    const w = world()
    await load(w)
    // Every picture of what the page opens on that the card held is held in its present version.
    const shown = (w.renderer.sent as { version: number }[]).filter((t) => t.version === 1)
    expect(shown.length).toBeGreaterThan(0)
    for (const t of shown) expect(w.renderer.properties.get(t).__version).toBe(t.version)
  })
})

describe('after the reveal', () => {
  it('nothing of the loader is left on the page', async () => {
    const w = world()
    const { p } = w
    await load(w)
    expect(p.win.fetch).not.toBe(p.ownFetch)
    probe(w)
    await settle()
    // It goes by its opacity, hidden from a reader at once, and is taken from the page when it has gone.
    const loader = p.loader()!
    expect(loader.dataset.pre).toBe('out')
    expect(loader.getAttribute('aria-hidden')).toBe('true')
    expect(p.app.getAttribute('aria-busy')).toBeNull()
    expect(p.ui.inert).toBe(false)
    expect(p.win.fetch).toBe(p.ownFetch)
    expect(p.listening()).toBe(0)
    expect(p.observing()).toBe(0)
    expect(p.ticking()).toBe(false)
    p.pass(GO_MS + 100)
    expect(p.loader()).toBeNull()
    expect(p.bar()).toBeNull()
    expect(p.stylesheets()).toBe(0)
    expect(p.doc.getElementById('pre-name')).toBeNull()
    expect(p.timers()).toBe(0)
    // The stage has its own members again, and its frames their turns.
    for (const name of ['give', 'turnFor', 'drawSample', 'prepare']) expect(Object.prototype.hasOwnProperty.call(w.stage, name), name).toBe(false)
    expect(w.pre.gate.idle()).toBe(false)
  })

  it('a file that is still on its way is the page’s alone: the loader holds nothing of it', async () => {
    const w = world()
    const answer = (w.p.win.fetch as unknown as (url: string) => Promise<FakeResponse>)('http://globe.test/site/assets/rows/late.bin')
    const line = w.p.asked.at(-1)!.open()
    line.push(10)
    await load(w)
    probe(w)
    await settle()
    expect(w.opened.yes).toBe(true)
    line.push(10)
    line.close()
    await settle()
    const reader = (await answer).body!.getReader()
    let bytes = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
    }
    expect(bytes).toBe(20)
    expect(w.p.lost.calls).toBe(0)
  })

  it('is taken from the page at once where reduced motion is asked for', async () => {
    const w = world({ reduced: true })
    await load(w)
    probe(w)
    expect(w.p.loader()).toBeNull()
    expect(w.p.stylesheets()).toBe(0)
  })

  it('has no moving part where reduced motion is asked for, and what moves at all moves by a transform or an opacity alone', () => {
    const reduced = /@media \(prefers-reduced-motion:reduce\)\{([\s\S]*?)\n\}/.exec(CSS)?.[1] ?? ''
    expect(reduced).toContain('transition:none')
    expect(reduced).toContain('animation:none')
    // Every part that has a transition or an animation is named there.
    for (const part of ['.pre-veil', '.pre-ring', '.pre-col', '.pre-half>i', '.pre-tip', '.pre-run']) expect(reduced, part).toContain(part)
    // A browser carries a transform and an opacity on while the page's thread compiles: nothing else may move.
    const moving = [...CSS.matchAll(/transition:([^;}]+)/g)].map((m) => m[1]!.trim()).filter((t) => t !== 'none')
    expect(moving.length).toBeGreaterThan(0)
    for (const t of moving) for (const one of t.split(/,(?![^(]*\))/)) expect(one.trim(), t).toMatch(/^(opacity|transform) /)
    const frames = [...CSS.matchAll(/@keyframes ([a-z-]+)\{([^\n]*)\}/g)]
    expect(frames.map((m) => m[1])).toEqual(['pre-breathe', 'pre-run'])
    for (const m of frames) expect(m[2]!.replace(/opacity:[0-9.]+/g, '').replace(/transform:rotate\([0-9.]+deg\)/g, '').replace(/[0-9%,;{}\s]/g, ''), m[1]).toBe('')
    expect([...CSS.matchAll(/animation:([^;}]+)/g)].map((m) => m[1]!.trim()).filter((t) => t !== 'none')).toEqual(['pre-breathe 2600ms ease-in-out infinite', `pre-run ${RUN.ms}ms cubic-bezier(.42,0,.58,1) infinite`])
  })

  it('keeps one part in motion without end by the sheet alone: no script moves the two lights, so none can hold them', () => {
    const sheet = CSS.replace(/@media[\s\S]*$/, '')
    // Both run for ever, each on a layer of its own that the browser carries on while the page's thread works.
    const tip = /\.pre-tip>i\{([^}]*)\}/.exec(sheet)?.[1] ?? ''
    const run = /\.pre-run\{([^}]*)\}/.exec(sheet)?.[1] ?? ''
    expect(tip).toMatch(/animation:pre-breathe [0-9]+ms [^;]* infinite/)
    expect(tip).toContain('will-change:opacity')
    expect(run).toMatch(/animation:pre-run [0-9]+ms [^;]* infinite/)
    expect(run).toContain('will-change:transform,opacity')
    // The light runs the whole arc, from its beginning to its end, comes and goes by its opacity, and begins again.
    const frames = /@keyframes pre-run\{([^\n]*)\}/.exec(sheet)?.[1] ?? ''
    expect(frames).toContain('0%{transform:rotate(0deg);opacity:0}')
    expect(frames).toContain(`100%{transform:rotate(${ARC.sweep}deg);opacity:0}`)
    expect(frames).toMatch(/[0-9]+%\{opacity:1\}/)
    expect(RUN.ms).toBeGreaterThanOrEqual(2000)
    expect(RUN.ms).toBeLessThanOrEqual(5000)
    // It is a node of the arc, written into the page with it and made with it where the page has none.
    const p = page()
    const look = build(p.doc as unknown as Document)
    const ring = look.bar as unknown as El
    expect(ring.children.map((c) => c.className)).toEqual(['pre-track', 'pre-run', 'pre-half pre-ha', 'pre-half pre-hb', 'pre-tip'])
    expect(loaderHtml()).toContain('<i class="pre-run"><i></i></i>')
    // And no line of the loader's script names it or the light at the arc's end's breath: there is nothing a busy script could stop.
    for (const file of LOADER_FILES.filter((f) => !f.endsWith('look.ts'))) {
      const text = read(file)
      expect(text, file).not.toMatch(/pre-run|pre-breathe/)
      expect(text, file).not.toMatch(/\.animate\(|getAnimations|animationPlayState|style\.animation/)
    }
  })

  it('sets the number to the right in a box of one width, so that nothing steps aside when it gains a figure', () => {
    // Set to the left, what stands after the number stepped one figure to the right at 10 and again at 100, and the
    // browser counted each step as a jump of the layout. Its figures are of one width and grow to the left instead.
    const sheet = CSS.replace(/@media[\s\S]*$/, '')
    const line = /\.pre-num\{([^}]*)\}/.exec(sheet)?.[1] ?? ''
    expect(line).toContain('tabular-nums')
    expect(line).toContain('white-space:nowrap')
    const number = /\.pre-num b\{([^}]*)\}/.exec(sheet)?.[1] ?? ''
    expect(number).toContain('text-align:right')
    expect(number).toMatch(/min-width:[0-9.]+em/)
  })

  it('draws the arc exactly: two half rings, each cut to its own half, turned by a transform to where the number stands', () => {
    const sheet = CSS.replace(/@media[\s\S]*$/, '')
    // The arc begins at its lower left, runs over the top and ends at its lower right: it opens downwards, to the words.
    expect(ARC).toEqual({ from: -120, sweep: 240 })
    expect(/\.pre-ring\{([^}]*)\}/.exec(sheet)?.[1]).toContain(`transform:rotate(${ARC.from}deg)`)
    expect(/\.pre-track\{([^}]*)\}/.exec(sheet)?.[1]).toContain(`conic-gradient(#000 0 ${ARC.sweep}deg,transparent ${ARC.sweep}deg)`)
    // Each half ring is a whole ring, cut to the half it does not begin in, inside a box that shows the other half only.
    expect(/\.pre-half\{([^}]*)\}/.exec(sheet)?.[1]).toContain('overflow:hidden')
    expect(/\.pre-ha>i\{([^}]*)\}/.exec(sheet)?.[1]).toContain('clip-path:inset(0 50% 0 0)')
    expect(/\.pre-hb>i\{([^}]*)\}/.exec(sheet)?.[1]).toContain('clip-path:inset(0 0 0 50%)')
    expect(/\.pre-half>i\{([^}]*)\}/.exec(sheet)?.[1]).toContain(`transition:transform ${TURN_MS}ms linear`)
    // Nothing of it at nothing done, the first half ring alone up to its 180 degrees, the second beyond them, the light at the end.
    expect(turnsOf(0)).toEqual({ a: 'rotate(0.00deg)', b: 'rotate(0.00deg)', tip: 'rotate(0.00deg)' })
    expect(turnsOf(0.5)).toEqual({ a: 'rotate(120.00deg)', b: 'rotate(0.00deg)', tip: 'rotate(120.00deg)' })
    expect(turnsOf(HALF_TURN)).toEqual({ a: 'rotate(180.00deg)', b: 'rotate(0.00deg)', tip: 'rotate(180.00deg)' })
    expect(turnsOf(1)).toEqual({ a: 'rotate(180.00deg)', b: 'rotate(60.00deg)', tip: 'rotate(240.00deg)' })
    expect(turnsOf(-1)).toEqual(turnsOf(0))
    expect(turnsOf(7)).toEqual(turnsOf(1))
    expect(HALF_TURN).toBe(0.75)
  })

  it('names the page’s own face first and no system face before it, and is one composition about the glass', () => {
    const sheet = CSS.replace(/@media[\s\S]*$/, '')
    const base = /\.pre\{([^}]*)\}/.exec(sheet)?.[1] ?? ''
    expect(base).toContain(`'${FACE}','Jost',`)
    expect(FACE).toBe('Jost Pre')
    // The arc and the column are both laid from the glass the page's first script measures (--gx, --gy, --gr), and the
    // column from the row the base ends at as well (--gb): the arc about the glass's middle, the column from the
    // window's upper left corner down over the floor under that row. Both stand in a box that begins one margin in.
    expect(/\.pre-ring\{([^}]*)\}/.exec(sheet)?.[1]).toMatch(/left:calc\(var\(--gx\) - var\(--ring\) - var\(--m\)\);top:calc\(var\(--gy\) - var\(--ring\) - var\(--m\)\)/)
    expect(/\.pre-col\{([^}]*)\}/.exec(sheet)?.[1]).toMatch(/left:0;top:0;width:var\(--fw\);height:calc\(var\(--gb\) \+ var\(--fh\)\);.*;padding-top:var\(--gb\);/)
    expect(base).toMatch(/;--sw:calc\(var\(--gx\) - var\(--ring\) - var\(--m\)\*2\);--ah:calc\(var\(--gy\) - var\(--ring\) - var\(--m\)\*2\);/)
    // Four sizes, in a clear order: the number, the headline, the text, and the small spaced line of the step.
    const size = (name: string): number => Number(new RegExp(`\\.${name}\\{[^}]*font-size:(?:max\\()?([0-9.]+)em`).exec(sheet)?.[1] ?? '1')
    expect([size('pre-num'), size('pre-body'), size('pre-thanks'), size('pre-step')]).toEqual([2.5, 1, 1, 0.78])
    // No letter is under 12 px (Order 694, F2): every measure of the text begins at 12 px or more, and the small line,
    // which is a share of the text, is held at 12 px itself.
    const floors = [...sheet.matchAll(/--u:clamp\((?:clamp\()?(\d+)px/g)].map((m) => Number(m[1]))
    expect(floors.length).toBeGreaterThan(3)
    for (const px of floors) expect(px).toBeGreaterThanOrEqual(12)
    expect(/\.pre-step\{([^}]*)\}/.exec(sheet)?.[1]).toContain(';font-size:max(.78em,12px);')
    // Beside the glass of a wide page the text is 16 to 17 px where the glass is as large as on a screen of 1280 x 720
    // (a radius of 221 px), never under 16 px there and never over 21 px.
    const unit = /--u:clamp\(clamp\(13px,var\(--gx\)\*\.025,([0-9.]+)px\),min\(var\(--sr\)\*\.0405,var\(--gr\)\*([0-9.]+)\),([0-9.]+)px\)/.exec(sheet)
    expect(unit?.slice(1).map(Number)).toEqual([16, 0.074, 21])
    const at = (r: number): number => Math.min(21, Math.max(16, Math.min(r * 0.074, (640 - 1.06 * r) * 0.0405)))
    expect(at(221.2)).toBeGreaterThanOrEqual(16)
    expect(at(221.2)).toBeLessThanOrEqual(17)
    // The headline keeps the size it had there: 34.7 px at that glass, by a measure of the room beside the arc, and
    // 2.3 of the text at the most, which is 48.3 px at the largest.
    const head = /--h:clamp\(([0-9.]+)px,var\(--sr\)\*([0-9.]+),([0-9.]+)em\)/.exec(sheet)
    expect(head?.slice(1).map(Number)).toEqual([17, 0.0857, 2.3])
    expect((640 - 1.06 * 221.2) * 0.0857).toBeCloseTo(34.75, 1)
    expect(21 * 2.3).toBeCloseTo(48.3, 9)
    expect(/\.pre-head\{([^}]*)\}/.exec(sheet)?.[1]).toContain('font-size:var(--h)')
    // The number leads: it is the largest and no thinner than the headline.
    const weight = (name: string): number => Number(new RegExp(`\\.${name}\\{[^}]*font-weight:([0-9]+)`).exec(sheet)?.[1] ?? '400')
    expect(at(221.2) * size('pre-num')).toBeGreaterThan(34.75)
    expect(weight('pre-num')).toBe(weight('pre-head'))
  })

  it('dims no more than what stands under its words: the glass, what is beside it and what is over it stay as the still is', () => {
    const sheet = CSS.replace(/@media[\s\S]*$/, '')
    const base = sheet.slice(0, sheet.indexOf('@container'))
    const veil = /\.pre-veil\{([^}]*)\}/.exec(base)?.[1] ?? ''
    // One shade where the words stand under the globe: it begins at the row the base ends at, at nothing, and grows
    // downwards. So the glass, what is beside it and what is over it stay as the still is, and the base too (Order
    // 694, F1).
    expect(veil.split('gradient(').length).toBe(2)
    const shade = /background:linear-gradient\(rgb\(7 8 10\/0\) var\(--gb\),rgb\(7 8 10\/([0-9.]+)\) calc\(var\(--gb\) \+ var\(--m\)\*([0-9.]+)\),rgb\(7 8 10\/([0-9.]+)\) calc\(var\(--gb\) \+ var\(--m\)\*([0-9.]+)\)\);/.exec(veil)
    expect(shade).not.toBeNull()
    const [, v1, m1, v2, m2] = shade!.map(Number) as [number, number, number, number, number]
    // Its depth, by the gradient's own law, so many margins under that row (a margin is 8 px at the least).
    const shadeAt = (margins: number): number => (margins <= 0 ? 0 : margins <= m1 ? (v1 * margins) / m1 : margins <= m2 ? v1 + ((v2 - v1) * (margins - m1)) / (m2 - m1) : v2)
    // On the base and over it there is none, and one margin under the row it is under a third: the foot's outline shows.
    expect(shadeAt(-1)).toBe(0)
    expect(shadeAt(0)).toBe(0)
    expect(shadeAt(1)).toBeLessThan(0.3)
    // Under the words it is deep enough to read them on any still.
    expect(shadeAt(2.5)).toBeGreaterThan(0.6)
    expect(shadeAt(6)).toBeGreaterThan(0.8)
    // Every other veil of the sheet is made of that shade and of three more, each clear where the globe stands: one over
    // the arc that ends at the arc's top, two upright bands that are clear from one edge of the arc to the other, and
    // the two sides of a wide page, clear as far from the glass's middle as the arc reaches. That no shade lies on the
    // glass or the base is measured on the picture (tools/loaderfit.mjs, the row shade of its sweep).
    const UNDER = /^linear-gradient\(rgb\(7 8 10\/0\) var\(--gb\),/
    const OVER = /^linear-gradient\(rgb\(7 8 10\/[.\d]+\) 0,.*,rgb\(7 8 10\/0\) calc\(var\(--gy\) - var\(--ring\)\)\)$/
    const BANDS = /^linear-gradient\(90deg,rgb\(7 8 10\/[.\d]+\) calc\(var\(--gx\) - var\(--ring\)\*1\.3\),transparent calc\(var\(--gx\) - var\(--ring\)\),transparent calc\(var\(--gx\) \+ var\(--ring\)\),/
    const SIDES = /^radial-gradient\(.* at var\(--gx\) 50%,transparent var\(--ring\),/
    const layers = [...sheet.matchAll(/\.pre-veil\{background:([^}]*)\}/g)].flatMap((m) => m[1]!.split(/,(?=linear-gradient|radial-gradient)/))
    expect(layers.length).toBeGreaterThan(4)
    for (const layer of layers) expect([UNDER, OVER, BANDS, SIDES].some((kind) => kind.test(layer)), layer).toBe(true)
  })

  it('has, in the sheet read as text, one shade for a wide page that is clear as far as the arc reaches, and the words in two columns that end before the arc; that no shade lies on the foot of the globe is reckoned by the gradient’s law at six points of the foot as it was measured once on the built page of 1280 by 720, and the sizes of the text and the headline are reckoned from the sheet’s numbers: no picture is compared and nothing is laid out in this test (Order 688, B6)', () => {
    const sheet = CSS.replace(/@media[\s\S]*$/, '')
    // No block of the sheet asks for the shape of the window any more (Order 694, F1): the one block of a wide page asks
    // for the room beside the arc, and has no second plan in it for a page that is wide and low.
    expect([...CSS.matchAll(/@media \(([^)]*)\)/g)].map((m) => m[1])).toEqual(['prefers-reduced-motion:reduce'])
    const wide = /@container side [^{]*\(min-width:342px\)\{([\s\S]*?)\n\}/.exec(CSS)?.[1] ?? ''
    expect(wide).not.toMatch(/@container|max-height|aspect-ratio/)
    const rule = (name: string): string => new RegExp(`(?:^|\\n)${name.replace(/[.*>]/g, '\\$&')}\\{([^}]*)\\}`).exec(wide)?.[1] ?? ''
    // The measure of that page is the room beside the arc, from the arc's edge to the page's edge; the arc's radius is
    // 1.06 of the glass's.
    expect(sheet).toContain('--ring:calc(var(--gr)*1.06)')
    expect(rule('.pre-side>*')).toMatch(/^--sr:calc\(var\(--gx\) - var\(--ring\)\);/)
    // THE SHADE: one gradient, and not the shade that lies under the base where the words stand under the globe. It is an
    // ellipse half the page wide and three pages high about the glass's middle column and the page's middle row, so
    // across the page it is all but two upright bands: clear as far from the middle as the arc reaches, and whole from
    // 1.3 of that. On a page wider than sixteen to nine it is higher than three pages, the more the wider the page is,
    // so that its curve does not bend into the arc there.
    const veil = rule('.pre-veil')
    expect(veil.split('gradient(').length).toBe(2)
    expect(veil).not.toContain('var(--gb)')
    const shade = /^background:radial-gradient\(calc\(var\(--fw\)\/2 \+ var\(--m\)\) max\(([\d.]+)vh,var\(--gx\)\*([\d.]+) - ([\d.]+)vh\) at var\(--gx\) 50%,transparent var\(--ring\),rgb\(7 8 10\/([\d.]+)\) calc\(var\(--ring\)\*([\d.]+)\)\)$/.exec(veil)
    expect(shade?.slice(1).map(Number)).toEqual([300, 33.75, 2700, 0.88, 1.3])
    const high = (w: number, h: number): number => Math.max(3 * h, (w / 2) * 33.75 - 27 * h)
    for (const [w, h] of [[1280, 720], [1920, 1080], [1280, 800], [1024, 768]] as const) expect(high(w, h), `${w} by ${h}`).toBe(3 * h)
    expect(high(1280, 549)).toBeGreaterThan(3 * 549)
    // By the gradient's own law, on the page of 1280 by 720 as measured (p689/b6): the arc's radius is 234.53px; the foot
    // of the globe stands from 428px to 852px across and from 400px down to 566px, its reflection under it.
    const shadeAt = (x: number, y: number, w: number, h: number, ring: number): number => {
      const along = Math.hypot((x - w / 2) / (w / 2), (y - h / 2) / (3 * h)) * (w / 2)
      return 0.88 * Math.min(1, Math.max(0, (along - ring) / (0.3 * ring)))
    }
    const foot = [[428, 400], [852, 400], [428, 566], [852, 566], [640, 566], [640, 720]] as const
    for (const [x, y] of foot) expect(shadeAt(x, y, 1280, 720, 234.53), `${x} ${y}`).toBe(0)
    // And it is whole where the words begin: at the outer edge of each column, 0.12 of the room from the page's edge.
    expect(shadeAt(0.12 * 405.47, 253.34, 1280, 720, 234.53)).toBeCloseTo(0.88, 9)
    expect(shadeAt(1280 - 0.12 * 405.47, 253.34, 1280, 720, 234.53)).toBeCloseTo(0.88, 9)
    // THE WORDS: the column is a grid of two columns, each 0.8 of the room beside the arc, set to the two ends of a box
    // that leaves 0.12 of that room at each edge of the page (or the safe area of a phone lying on its side, where that
    // is more). So each column ends 0.08 of the room before the arc, and none lies between the arc's two edges, where
    // the foot stands. The box is laid from the page's own edges (the box it stands in begins a margin in, which it
    // takes back), from the top of the page down to twice the height of the glass's middle, with its rows in the middle
    // of it: about the glass's middle.
    expect(rule('.pre-side>*')).toContain(';--e:max(var(--sr)*.12,env(safe-area-inset-left));')
    const col = rule('.pre-col')
    expect(col).toBe('left:calc(var(--e) - var(--m));top:calc(0px - var(--m));width:calc(var(--fw) + var(--m)*2 - var(--e)*2);height:max(var(--gy)*2,300px);padding:0;display:grid;grid:auto-flow dense/repeat(2,calc(var(--sr)*.8));place-content:center space-between;text-align:left;text-wrap:balance')
    expect(0.12 + 0.8).toBeLessThan(1)
    // At the right stand the number, the step at work and the line of a second load, each ending at the right; at the
    // left, in the order of the page, the headline, the sentences and the thanks (the order of the nodes is held by the
    // test of the three rows, above). The number ends where its row ends. The step stands on one line (Order 694, W4):
    // it may reach into the 0.08 of the room that its column leaves before the arc, a margin short of the arc's light,
    // and where its widest line is wider than that, its letters are as much smaller. It does not run under the glass.
    expect(wide).toContain('\n.pre-num,.pre-step,.pre-again{grid-column:2;text-align:end}\n')
    expect(rule('.pre-num')).toBe('place-self:end;padding:0')
    expect(/\.pre-step\{([^}]*)\}/.exec(sheet)?.[1]).toContain(';white-space:nowrap;')
    expect(rule('.pre-step')).toBe('margin-left:calc(var(--m) - var(--sr)*.08);padding:0;font-size:min(1em,(var(--sr)*.88 - var(--m) - var(--u)*.21)/20.5);letter-spacing:.08em')
    expect(wide).not.toContain('pre-name')
    // THE SIZES: the text is 0.0405 of the room beside the arc, so that a column holds 19.75 em of it, and no larger than
    // 0.074 of the glass's radius, 21px at the most; its least is 0.025 of the way to the glass's middle column (1.25
    // hundredths of the page's width) between 13px and 16px, which is 16px from a page 1280px wide. The headline is
    // 0.0857 of the room, 17px at the least and 2.3 of the text at the most: 48.3px where the text is 21px, as it was.
    // So the number, 2.5 of the text, is the largest line.
    const unit = /;--u:clamp\(clamp\(([\d.]+)px,var\(--gx\)\*([\d.]+),([\d.]+)px\),min\(var\(--sr\)\*([\d.]+),var\(--gr\)\*([\d.]+)\),([\d.]+)px\);/.exec(rule('.pre-side>*'))
    expect(unit?.slice(1).map(Number)).toEqual([13, 0.025, 16, 0.0405, 0.074, 21])
    const head = /;--h:clamp\(([\d.]+)px,var\(--sr\)\*([\d.]+),([\d.]+)em\)$/.exec(rule('.pre-side>*'))
    expect(head?.slice(1).map(Number)).toEqual([17, 0.0857, 2.3])
    expect(0.8 / 0.0405).toBeCloseTo(19.75, 2)
    expect(21 * 2.3).toBeCloseTo(48.3, 9)
    const textAt = (w: number, r: number): number => Math.min(21, Math.max(Math.min(16, Math.max(13, 0.0125 * w)), Math.min(0.0405 * (w / 2 - 1.06 * r), 0.074 * r)))
    const headAt = (w: number, r: number): number => Math.min(2.3 * textAt(w, r), Math.max(17, 0.0857 * (w / 2 - 1.06 * r)))
    // As measured on the built page: 16.37px and 34.75px at 1280 by 720 (a radius of 221.26px), 21px and 48.3px at 1920
    // by 1080 (337.96px).
    expect(textAt(1280, 221.26)).toBeCloseTo(16.37, 2)
    expect(headAt(1280, 221.26)).toBeCloseTo(34.75, 1)
    expect(textAt(1920, 337.96)).toBe(21)
    expect(headAt(1920, 337.96)).toBeCloseTo(48.3, 9)
  })

  it('sets, in the sheet read as text, the name, the step and the line with 100 to the size of the text on a wide page; that size, its least on a page 1280px wide, and the headline and the number as the largest lines on 108 reckoned pages come from the sheet’s numbers and from a radius of the glass measured once on the built page: no size is read from a browser in this test (Order 688, B7)', () => {
    const sheet = CSS.replace(/@media[\s\S]*$/, '')
    const wide = /@container side [^{]*\(min-width:342px\)\{([\s\S]*?)\n\}/.exec(CSS)?.[1] ?? ''
    const rule = (name: string): string => new RegExp(`(?:^|\\n)${name.replace(/[.*>]/g, '\\$&')}\\{([^}]*)\\}`).exec(wide)?.[1] ?? ''
    // Where the words stand under the glass the step and the line with 100 are small spaced lines: a share of the text
    // (0.78 of it, and 0.31 of a number of 2.5em), and 12px at the least (Order 694, F2). The reader measured them at
    // 12.28px on a page of 1280 by 720. The name is not shown any more (Order 694, W1).
    expect(/\.pre-step\{[^}]*font-size:max\(([\d.]+)em,12px\)/.exec(sheet)?.[1]).toBe('.78')
    expect(/\.pre-num span\{[^}]*font-size:max\(([\d.]+)em,12px\)/.exec(sheet)?.[1]).toBe('.31')
    expect(CSS).not.toContain('pre-name')
    const number = Number(/\.pre-num\{[^}]*font-size:([\d.]+)em/.exec(sheet)?.[1])
    expect(number).toBe(2.5)
    // Beside the glass each is of the text's size: the step 1em, where its widest line stands in its room at that size
    // (Order 694, W4), and the line with 100 0.4 of the number.
    expect(rule('.pre-step')).toContain(';font-size:min(1em,')
    expect(rule('.pre-num span')).toBe('font-size:.4em')
    expect(number * 0.4).toBeCloseTo(1, 9)
    // So they are what the text is. Its least is 0.025 of the way to the glass's middle column, which is 1.25 hundredths
    // of the page's width, between 13px and 16px: 16px on every wide page 1280px wide.
    const least = (w: number): number => Math.min(16, Math.max(13, 0.0125 * w))
    expect(rule('.pre-side>*')).toContain(';--u:clamp(clamp(13px,var(--gx)*.025,16px),')
    expect(least(1280)).toBe(16)
    expect(least(1279)).toBeLessThan(16)
    // As measured on the built page (the glass's radius is 221.26px at 1280 by 720 and 337.96px at 1920 by 1080): 16.37px
    // where they were 12.28px, and 21px where they were 15.75px. They grow with the picture, as the text does.
    const textAt = (w: number, r: number): number => Math.min(21, Math.max(least(w), Math.min(0.0405 * (w / 2 - 1.06 * r), 0.074 * r)))
    const headAt = (w: number, r: number): number => Math.min(2.3 * textAt(w, r), Math.max(17, 0.0857 * (w / 2 - 1.06 * r)))
    expect(textAt(1280, 221.26)).toBeGreaterThanOrEqual(16)
    expect(textAt(1280, 221.26)).toBeCloseTo(16.37, 2)
    expect(textAt(1920, 337.96)).toBe(21)
    expect(0.75 * 16.3731).toBeCloseTo(12.28, 2)
    // The headline and the number stay the largest lines on every wide page: the number is 2.5 of the text; the headline
    // is more than the text and at most 2.3 of it. Pages from 480px to 3840px wide, from three to two to very wide, with
    // a glass of 0.29 to a third of the page's height.
    for (const w of [480, 667, 844, 1024, 1280, 1366, 1920, 2560, 3840]) {
      for (const aspect of [1.5, 16 / 9, 2.2, 3.6]) {
        for (const share of [0.29, 0.31, 1 / 3]) {
          const r = (w / aspect) * share
          const [text, headline] = [textAt(w, r), headAt(w, r)]
          expect(headline, `${w} ${aspect} ${share}`).toBeGreaterThan(text)
          expect(2.5 * text, `${w} ${aspect} ${share}`).toBeGreaterThan(headline)
        }
      }
    }
    // The step is spaced less there than where it is small (0.08em for 0.22em), so that its longest line stands in one
    // row beside the glass (its width is measured on the built page: tools/loaderfit.mjs, the row of the widest step).
    expect(rule('.pre-step')).toMatch(/;letter-spacing:\.08em$/)
    expect(/\.pre-step\{[^}]*letter-spacing:([\d.]+)em/.exec(sheet)?.[1]).toBe('.22')
  })
})

describe('the loader in the page from its first paint', () => {
  const builtPage = (): { p: Page; root: El } => {
    const p = page()
    const look = build(p.doc as unknown as Document)
    const sheet = new El('style')
    sheet.id = ID.sheet
    p.html.children[0]!.append(sheet)
    p.body.append(look.root as unknown as El)
    return { p, root: look.root as unknown as El }
  }

  it('is written by the build as the same nodes the script would make, out of sight until the page’s script shows them', () => {
    const text = loaderHtml()
    expect(text.startsWith(`<div class="pre" id="${ID.root}" data-pre="on" hidden>`)).toBe(true)
    for (const id of Object.values(ID).filter((id) => id !== ID.sheet)) expect(text.split(`id="${id}"`).length, id).toBe(2)
    for (const words of [headline(WORDS.head), ...phrases(WORDS.body[0]).map((phrase) => `${bound(phrase)} `), bound(WORDS.body[1]), bound(WORDS.thanks), WORDS.of, stepText('engine')]) expect(text.split(`>${words}<`).length, words).toBe(2)
    expect(text).toContain('role="progressbar"')
    // The loader's one name is the page's, on the bar itself: no node shows it and nothing points at one (Order 694, W1).
    expect(text.split(`aria-label="${WORDS.name}"`).length).toBe(2)
    expect(text).not.toContain('aria-labelledby')
    expect(text).not.toContain(`>${WORDS.name}<`)
    expect(text.split(' hidden').length).toBe(2)
    // The build fills the two places of the page with it, with the sheet and with the face, which it carries itself.
    const config = read('vite.config.ts')
    expect(config).toMatch(/import \{ CSS as PRE_CSS, FACE as PRE_FACE, html as preNodes \} from '\.\/src\/loader\/look\.ts'/)
    expect(config).toContain('<!--pre:css-->')
    expect(config).toContain('<!--pre:nodes-->')
    expect(config).toMatch(/font-display:block/)
    expect(config).toMatch(/data:font\/woff2;base64,/)
    // What that adds to the page a visitor is sent before its first paint: the sheet, the nodes and the face, which is
    // by far the most of it. It is held here, so that it does not grow unseen.
    const face = Math.ceil(fs.statSync(path.join(root, 'public/fonts/jost-latin-wght-normal.woff2')).size / 3) * 4
    const added = Buffer.byteLength(CSS) + Buffer.byteLength(text) + face
    // Each bar stands close above what is measured (Order 694): the face 35,436 bytes, the sheet and the nodes 13,390.
    expect(face).toBeLessThan(35500)
    expect(added - face).toBeLessThan(13450)
    expect(added).toBeLessThan(48900)
  })

  it('is taken over as it stands by the loader’s script: no second loader, no second sheet, and gone with its sheet at the end', async () => {
    const { p, root } = builtPage()
    expect(adopt(p.doc as unknown as Document)?.root).toBe(root)
    const w = world({ page: p })
    expect(p.loader()).toBe(root)
    expect(p.html.all().filter((e) => e.className === 'pre').length).toBe(1)
    expect(p.stylesheets()).toBe(1)
    expect(p.body.children.indexOf(root)).toBe(p.body.children.indexOf(p.app) + 1)
    await load(w)
    probe(w)
    await settle()
    p.pass(GO_MS + 100)
    expect(p.loader()).toBeNull()
    expect(p.stylesheets()).toBe(0)
    expect(p.doc.getElementById(ID.sheet)).toBeNull()
  })

  it('is not taken over where the page has not shown it, and not where a part of it is missing', () => {
    const { p, root } = builtPage()
    ;(root as unknown as { hidden: boolean }).hidden = true
    expect(adopt(p.doc as unknown as Document)).toBeNull()
    ;(root as unknown as { hidden: boolean }).hidden = false
    p.doc.getElementById(ID.step)!.remove()
    expect(adopt(p.doc as unknown as Document)).toBeNull()
    expect(adopt(page().doc as unknown as Document)).toBeNull()
  })

  it('is shown by the page’s first script on a visitor’s page alone, and taken out on every other', () => {
    const script = /<script>([\s\S]*?)<\/script>/.exec(read('index.html'))![1]!
    // It is placed with the still, by the same numbers: the glass of the still is the glass of the loader.
    expect(script).toContain("var pre = document.getElementById('pre')")
    expect(script).toMatch(/pre\.style\.cssText = '--gx:' \+ /)
    // Shown where the app will hold the page behind it (src/main.ts, `gated`), taken out everywhere else.
    expect(script).toContain("if (window.firstStill && asked.get('mode') !== 'probe' && asked.get('detail') !== 'first') pre.hidden = false")
    expect(script).toContain('else pre.parentNode.removeChild(pre)')
    // Its face is asked for there and then, by the name the build gives it: the first paint does not wait to ask.
    expect(script).toContain(`if (pre.parentNode) document.fonts.load("1em '${FACE}'")`)
    // And where the page's script does not come at all, it goes by its fade as the page says so, and is not cut away
    // any more (Order 693, M4): the build writes that part of the script at its place (tests/script-lost.test.ts runs it).
    expect(script).not.toContain("if (e.target && e.target.tagName === 'SCRIPT' && pre.parentNode) pre.parentNode.removeChild(pre)")
    expect(script).toContain('\n      /*lost:script*/\n')
    expect(read('src/main.ts')).toContain("\nconst gated = params.mode === 'live' && new URLSearchParams(location.search).get('detail') !== 'first' && window.firstStill !== undefined\n")
  })

  it('leaves with its sheet when the page gives up before the loader’s script has come', () => {
    expect([ID.root, ID.sheet]).toEqual(['pre', 'pre-css'])
    const host = read('src/loader/host.ts')
    expect(host).toContain("for (const id of ['pre', 'pre-css']) doc?.getElementById(id)?.remove()")
    expect(host).toMatch(/export function giveUp\(canvas: HTMLCanvasElement, stay\?: \(\) => void\): void \{\n  handOver\(canvas\.ownerDocument, stay\)\n/)
    const main = read('src/main.ts')
    expect(main).toContain('if (gated && !pre) giveUp(canvas, stay)')
    // A page that is given no context has its notice. The loader is handed over before the notice is laid, and goes by
    // its fade when the page has said that it stays: it is not cut away.
    expect(main.indexOf('if (!capture && ui) handOver(document)')).toBeGreaterThan(main.indexOf('return createGfx('))
    expect(main.indexOf('if (!capture && ui) handOver(document)')).toBeLessThan(main.indexOf("showCannot(ui, stopped ? 'lost' : 'cannot')"))
    // And it does so on a page: the nodes are held while the page loads itself, go when the page says that it stays,
    // and a page that has none is left as it is.
    const { p, root } = builtPage()
    const doc = p.doc as unknown as Document
    expect(p.doc.getElementById(ID.root)).toBe(root)
    expect(p.stylesheets()).toBe(1)
    giveUp({ ownerDocument: doc, getContext: () => null, dispatchEvent: () => true } as unknown as HTMLCanvasElement)
    expect(p.doc.getElementById(ID.root)).toBe(root)
    expect(root.dataset.pre).toBe('held')
    p.pass(HOST_LIMIT_MS - 1)
    expect(p.doc.getElementById(ID.root)).toBe(root)
    expect(root.dataset.pre).toBe('held')
    p.html.dataset.cannot = '1'
    p.marked()
    expect(root.dataset.pre).toBe('out')
    p.pass(GO_MS + 100)
    expect(p.doc.getElementById(ID.root)).toBeNull()
    expect(p.doc.getElementById(ID.sheet)).toBeNull()
    expect(() => giveUp({ ownerDocument: doc, getContext: () => null, dispatchEvent: () => true } as unknown as HTMLCanvasElement)).not.toThrow()
  })
})

describe('the step at work', () => {
  it('stands under the number by its name from the first frame to the reveal, and each is left in the browser’s timeline', async () => {
    performance.clearMarks()
    const w = world()
    const { p } = w
    const step = (): string => p.doc.getElementById(ID.step)!.textContent
    const seen: string[] = []
    const note = (): void => {
      if (seen.at(-1) !== step()) seen.push(step())
    }
    note()
    const look = w.look
    w.look = (): number => {
      const v = look()
      note()
      return v
    }
    // A frame of the page between two steps of a hand, as the browser gives one: the loader looks then.
    w.stage.during = (): boolean => (w.look(), true)
    await load(w)
    probe(w)
    await settle()
    note()
    expect(seen.at(-1)).toBe(stepText('ready'))
    // The season the page opens on is built before its first picture, and is not named as being built after it.
    expect(seen.indexOf(stepText('build', OPEN))).toBeLessThan(seen.indexOf(stepText('picture')))
    expect(seen.lastIndexOf(stepText('build', OPEN))).toBeLessThan(seen.indexOf(stepText('picture')))
    // Each name is one the loader knows, with what it works on in place of the %s.
    const plain = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const known = Object.values(STEPS).map((t) => (t.endsWith(' \u00b7 %s') ? new RegExp(`^${plain(t.slice(0, -5))}( \u00b7 [A-Z][a-z]+)?$`) : new RegExp(`^${plain(t).replace('%s', '[A-Z][a-z]+')}$`)))
    for (const text of seen) expect(known.some((k) => k.test(text)), text).toBe(true)
    expect(seen.length).toBeGreaterThan(6)
    // None names a grade of the visitor's device (Order 688, B2).
    for (const text of seen) expect(text, text).not.toMatch(/\b(high|medium|low)\b/i)
    // The other seasons are named while their sets are given to the card.
    for (const season of SEASONS.filter((s) => s !== OPEN)) expect(seen.some((t) => t.endsWith(`\u00b7 ${season.charAt(0).toUpperCase()}${season.slice(1)}`)), `${season} in ${seen.join(' | ')}`).toBe(true)
    // Every step that was seen is in the browser's timeline under its name, and nothing else of the loader's is.
    const marks = performance.getEntriesByType('mark').map((m) => m.name).filter((n) => n.startsWith('pre:'))
    for (const text of seen.slice(1)) expect(marks, text).toContain(`pre:${text}`)
    for (const name of marks) expect(known.some((k) => k.test(name.slice(4))), name).toBe(true)
  })

  it('turns the arc with the number: the first half ring to its end before the second begins', async () => {
    const w = world()
    const { p } = w
    const turn = (id: string): number => Number(/rotate\(([0-9.]+)deg\)/.exec(p.doc.getElementById(id)!.style.transform ?? '')?.[1] ?? '0')
    let last = 0
    const look = w.look
    w.look = (): number => {
      const v = look()
      const [a, b, tip] = [turn(ID.a), turn(ID.b), turn(ID.tip)]
      expect(a).toBeLessThanOrEqual(180)
      if (b > 0) expect(a).toBe(180)
      expect(tip).toBeCloseTo(a + b, 1)
      expect(tip).toBeGreaterThanOrEqual(last)
      last = tip
      return v
    }
    await load(w)
    expect(last).toBeGreaterThan(0)
    expect(last).toBeLessThan(ARC.sweep)
    probe(w)
    await settle()
    expect(turn(ID.tip)).toBe(ARC.sweep)
    expect(turn(ID.a)).toBe(180)
    expect(turn(ID.b)).toBe(ARC.sweep - 180)
  })
})

describe('what a reader is told, and what a visitor who asked for less motion is given', () => {
  it('the bar says its value in words, with every number it shows, and has none where the loader is held', async () => {
    const w = world()
    const { p } = w
    expect(valueText(47)).toBe('47 percent')
    expect(p.bar()!.getAttribute('aria-valuetext')).toBe(valueText(Number(p.bar()!.getAttribute('aria-valuenow'))))
    const seen = new Set<string>()
    const said = (): void => {
      const now = p.bar()!.getAttribute('aria-valuenow')!
      seen.add(now)
      expect(p.bar()!.getAttribute('aria-valuetext')).toBe(`${now} percent`)
      expect(p.doc.getElementById(ID.number)!.textContent).toBe(now)
    }
    said()
    await load(w)
    said()
    expect(await whole(w)).toBeGreaterThan(0)
    said()
    expect(p.bar()!.getAttribute('aria-valuetext')).toBe('100 percent')
    expect(seen.size).toBeGreaterThan(1)
    // As the page carries it from its first paint, before any script of the loader.
    expect(loaderHtml()).toContain('aria-valuenow="0" aria-valuetext="0 percent"')
    const lost = world()
    lost.look()
    lost.state.lost = true
    lost.tell()
    expect(lost.p.bar()!.getAttribute('aria-valuetext')).toBeNull()
    expect(lost.p.bar()!.getAttribute('aria-valuenow')).toBeNull()
  })

  it('the step at work is announced politely: the node is in the page from its first paint, and a reader is told when its words change', () => {
    expect(loaderHtml()).toContain(`<p class="pre-step" id="${ID.step}" aria-live="polite" aria-atomic="true">${stepText('engine')}</p>`)
    const w = world()
    const step = w.p.doc.getElementById(ID.step)!
    expect(step.getAttribute('aria-live')).toBe('polite')
    expect(step.getAttribute('aria-atomic')).toBe('true')
    // The number beside it is told by the bar, and is not said twice.
    expect(loaderHtml()).toContain('<p class="pre-num" aria-hidden="true">')
    // Nothing of the loader is said rudely.
    expect(loaderHtml()).not.toContain('assertive')
    expect(loaderHtml()).not.toContain('role="alert"')
  })

  it('with reduced motion both fades of the page are off: the still comes in one step, and the live picture over it in one, but behind a still that stood smaller', () => {
    const page = read('index.html')
    // One rule for both, in the page's own sheet, so that it holds from the first paint and before any script. Where the
    // still stood smaller under the loader (its look marks the root element with data-grow) nothing grows when less motion
    // is asked: there the live picture keeps its fade.
    expect(page).toMatch(
      /\n {6}#view\[data-live\] \{\n {8}opacity: 1;\n {8}transition: opacity 0\.5s ease;\n {6}\}\n(?: {6}\/\*.*\*\/\n)* {6}@media \(prefers-reduced-motion: reduce\) \{\n {8}html:not\(\[data-grow\]\) #view\[data-live\],\n {8}#first img \{\n {10}transition: none !important;\n {8}\}\n {6}\}\n/,
    )
    // The fade of the still is set by the page's script on the picture itself and nowhere else: a rule of the sheet
    // that is marked important is the one thing that stands over it, and every picture of the still is inside #first.
    expect(page.split("img.style.transition = 'opacity 0.3s ease'").length).toBe(2)
    expect(page.split('opacity 0.3s ease').length).toBe(2)
    expect(page.split('opacity 0.5s ease').length).toBe(2)
    expect(page).toContain('<div id="first" aria-hidden="true"></div>')
    expect(page.split('prefers-reduced-motion').length).toBe(2)
  })
})

describe('a load that cannot end', () => {
  /**
   * The loader has handed over (src/loader/index.ts, `handOver`): it counts nothing, and it is not cut away. The
   * controls under it stay inert, as they were while it counted, until the page says that it stays. It is held, without its number, its step and its arc, for as long as the page is on its still
   * and will load itself. Where the page says that it stays, the loader goes by its fade and is then taken from the page.
   */
  const WAYS = /const WAYS_IN = \[([^\]]+)\] as const/.exec(read('src/loader/index.ts'))![1]!.split(', ').map((w) => w.slice(1, -1))
  const gone = (w: World): void => {
    expect(WAYS.length).toBe(18)
    expect(w.p.loader()!.dataset.pre).toBe('held')
    expect(w.p.bar()!.getAttribute('aria-valuenow')).toBeNull()
    expect(w.p.app.getAttribute('aria-busy')).toBeNull()
    // The controls under it are not the visitor's: inert, and every way in is stopped as it was while the loader counted.
    expect(w.p.ui.inert).toBe(true)
    for (const type of WAYS) expect(w.p.listeningTo(type), type).toBe(1)
    // Beside them the hold listens for the tab to be shown and for a page that comes back from the browser's cache of
    // pages: its limit is counted by them (Order 688, A1).
    expect(w.p.listening()).toBe(WAYS.length + 2)
    expect(w.p.ticking()).toBe(false)
    expect(w.opened.yes).toBe(false)
    expect(w.p.win.fetch).toBe(w.p.ownFetch)
    // All that is left is the watch for the page's word that it stays, and the limit of the hold.
    expect(w.p.observing()).toBe(1)
    // Held while that limit runs: some of it is gone where the test let time pass after the load was given up, so
    // half of it is passed here, and the limit to its last millisecond has tests of its own below.
    w.p.pass(HELD_LIMIT_MS / 2)
    expect(w.p.loader()!.dataset.pre).toBe('held')
    expect(w.p.ui.inert).toBe(true)
    expect(w.p.listening()).toBe(WAYS.length + 2)
    expect(w.stayed.n).toBe(0)
    w.p.html.dataset.cannot = '1'
    w.p.marked()
    expect(w.p.loader()!.dataset.pre).toBe('out')
    // The page stays and has written its words where the controls stood: they are given back, for a reader too.
    expect(w.p.ui.inert).toBe(false)
    expect(w.p.listening()).toBe(0)
    expect(w.p.loader()!.getAttribute('aria-hidden')).toBe('true')
    expect(w.p.observing()).toBe(0)
    w.p.pass(GO_MS + 100)
    expect(w.p.loader()).toBeNull()
    expect(w.p.stylesheets()).toBe(0)
    // The page said its word itself: it was not told to, then or later.
    w.p.pass(10 * HELD_LIMIT_MS)
    expect(w.stayed.n).toBe(0)
  }

  /** The loader is held: the page lost its picture, stands on its still and has not said that it stays. */
  const heldWorld = (o: { stay?: () => void; page?: Page } = {}): World => {
    const w = world(o)
    w.look()
    w.state.lost = true
    w.tell()
    expect(w.p.loader()!.dataset.pre).toBe('held')
    expect(w.p.ui.inert).toBe(true)
    for (const type of WAYS) expect(w.p.listeningTo(type), type).toBe(1)
    return w
  }
  /** The loader goes and has given the page back: nothing of it listens, watches or counts, and it is told nothing more. */
  const givenBack = (w: World, stayed: number): void => {
    expect(w.stayed.n).toBe(stayed)
    expect(w.p.loader()!.dataset.pre).toBe('out')
    expect(w.p.loader()!.getAttribute('aria-hidden')).toBe('true')
    expect(w.p.ui.inert).toBe(false)
    expect(w.p.listening()).toBe(0)
    expect(w.p.observing()).toBe(0)
    w.p.pass(GO_MS + 100)
    expect(w.p.loader()).toBeNull()
    expect(w.p.stylesheets()).toBe(0)
    w.p.pass(10 * HELD_LIMIT_MS)
    w.p.show(false)
    w.p.show(true)
    w.p.hear('pageshow', { persisted: true })
    expect(w.stayed.n).toBe(stayed)
  }

  it('a hold ends (Order 688, A1): ten seconds after it began, with no word of the page and no new document, the page is told to stay, once, and the loader goes and gives the controls back', () => {
    expect(HELD_LIMIT_MS).toBe(10_000)
    // The page's own waits before it asks for its load end before the limit (src/app/lost.ts): what is left is the document's to begin in.
    expect(WAIT_MS + ANSWER_MS).toBe(8000)
    expect(WAIT_MS + ANSWER_MS).toBeLessThan(HELD_LIMIT_MS)
    // As the page does it (src/main.ts, `stay`): it says its words, and the mark of them is on the document (src/ui/cannot.ts).
    const p = page()
    const w = heldWorld({ page: p, stay: () => void (p.html.dataset.cannot = '') })
    p.pass(HELD_LIMIT_MS - 1)
    expect(w.stayed.n).toBe(0)
    expect(p.loader()!.dataset.pre).toBe('held')
    expect(p.ui.inert).toBe(true)
    p.pass(1)
    expect(p.html.dataset.cannot).toBe('')
    givenBack(w, 1)
    // A page that cannot say its words, or says none: the loader goes all the same, and the controls are given back.
    const mute = heldWorld()
    mute.p.pass(HELD_LIMIT_MS)
    givenBack(mute, 1)
    const broken = heldWorld({
      stay: () => {
        throw new Error('no words')
      },
    })
    broken.p.pass(HELD_LIMIT_MS)
    givenBack(broken, 1)
    // A page that said its words before the limit is told nothing.
    const said = heldWorld()
    said.p.pass(HELD_LIMIT_MS - 1)
    said.p.html.dataset.cannot = ''
    said.p.marked()
    givenBack(said, 0)
  })

  it('the limit of a hold is counted while the tab is shown, and anew when it is shown again: a tab that comes back and is given no new document has its words within ten seconds (Word 689)', () => {
    const p = page()
    const w = heldWorld({ page: p, stay: () => void (p.html.dataset.cannot = '') })
    p.pass(HELD_LIMIT_MS - 1000)
    // The tab is hidden: a hidden tab loads nothing (src/app/lost.ts), and no time is counted against it.
    p.show(false)
    p.pass(3_600_000)
    expect(w.stayed.n).toBe(0)
    expect(p.loader()!.dataset.pre).toBe('held')
    expect(p.ui.inert).toBe(true)
    // It is shown again and no new document comes. The limit runs from that moment, whole, and not a moment longer.
    p.show(true)
    p.pass(HELD_LIMIT_MS - 1)
    expect(w.stayed.n).toBe(0)
    expect(p.loader()!.dataset.pre).toBe('held')
    expect(p.ui.inert).toBe(true)
    p.pass(1)
    expect(p.html.dataset.cannot).toBe('')
    givenBack(w, 1)
  })

  it('a browser that cannot watch the page (no MutationObserver): nothing is given back under a loader that holds, and the page’s word is found by asking', () => {
    const blind = (): Page => {
      const p = page()
      ;(p.win as { MutationObserver?: unknown }).MutationObserver = undefined
      return p
    }
    const p = blind()
    const w = heldWorld({ page: p })
    expect(p.observing()).toBe(0)
    p.pass(HELD_LIMIT_MS / 2)
    // Held, and shut as it was while the loader counted: the controls are inert and every way in is stopped.
    expect(p.loader()!.dataset.pre).toBe('held')
    expect(p.ui.inert).toBe(true)
    for (const type of WAYS) expect(p.listeningTo(type), type).toBe(1)
    expect(p.listening()).toBe(WAYS.length + 2)
    // The page says that it stays: the loader finds it at its next asking, and is not told by anyone.
    p.html.dataset.cannot = ''
    expect(ASK_MS).toBe(100)
    p.pass(ASK_MS)
    givenBack(w, 0)
    expect(p.timers()).toBe(0)
    // And its hold ends at the limit as any other.
    const q = blind()
    const late = heldWorld({ page: q, stay: () => void (q.html.dataset.cannot = '') })
    q.pass(HELD_LIMIT_MS - 1)
    expect(q.loader()!.dataset.pre).toBe('held')
    expect(q.ui.inert).toBe(true)
    q.pass(1)
    givenBack(late, 1)
    expect(q.timers()).toBe(0)
  })

  it('a page that the browser brings back from its cache of pages while it is held began no document: it is told to stay at once', () => {
    const p = page()
    const w = heldWorld({ page: p, stay: () => void (p.html.dataset.cannot = '') })
    p.pass(3000)
    // A page that is shown as every page is shown once, not out of that cache, is none of that.
    p.hear('pageshow', { persisted: false })
    expect(w.stayed.n).toBe(0)
    expect(p.loader()!.dataset.pre).toBe('held')
    expect(p.ui.inert).toBe(true)
    p.hear('pageshow', { persisted: true })
    expect(p.html.dataset.cannot).toBe('')
    givenBack(w, 1)
  })

  it('a load that cannot end on a page whose canvas can be neither asked nor told: the page is told by word at once, and the limit is not waited for', async () => {
    for (const how of ['not asked', 'not told'] as const) {
      const p = page()
      const canvas = p.canvas as unknown as { getContext: () => unknown; dispatchEvent: () => boolean }
      if (how === 'not asked')
        canvas.getContext = () => {
          throw new Error('shut')
        }
      else {
        canvas.getContext = () => ({ isContextLost: () => false, getExtension: () => null })
        canvas.dispatchEvent = () => {
          throw new Error('no event')
        }
      }
      const w = world({ page: p, stay: () => void (p.html.dataset.cannot = '') })
      w.look()
      const built = w.stage.prepare('spring')
      w.stage.prepared.get('spring')!.reject(new Error('no such file'))
      await expect(built).rejects.toThrow('no such file')
      await settle()
      expect(w.stayed.n, how).toBe(1)
      expect(p.loader()!.dataset.pre, how).toBe('held')
      // The page has said its words in that turn, and whoever watches its marks is told (the browser does that).
      p.marked()
      givenBack(w, 1)
    }
  })

  it('a picture that is lost where the page stays: the loader goes by its fade in the same turn, and is never cut away', () => {
    const w = world()
    w.look()
    // As the page does it at a second loss (src/app/lost.ts): it stands, and says that it stays, in one turn.
    w.p.html.dataset.cannot = '1'
    w.state.lost = true
    w.tell()
    expect(w.p.loader()!.dataset.pre).toBe('out')
    expect(w.p.loader()!.getAttribute('aria-hidden')).toBe('true')
    expect(w.p.observing()).toBe(0)
    expect(w.p.ticking()).toBe(false)
    // The words stand where the controls stood: the page has them back in the same turn.
    expect(w.p.ui.inert).toBe(false)
    expect(w.p.listening()).toBe(0)
    w.p.pass(GO_MS)
    expect(w.p.loader()).not.toBeNull()
    w.p.pass(100)
    expect(w.p.loader()).toBeNull()
    expect(w.p.stylesheets()).toBe(0)
    expect(w.opened.yes).toBe(false)
  })

  it('a picture that is lost between the hundred and the reveal: the loader hands over there too, and the page is not opened', async () => {
    const w = world()
    const { p } = w
    await load(w)
    expect(await whole(w)).toBeGreaterThan(0)
    expect(p.loader()!.dataset.at).toBe('shown')
    expect(p.bar()!.getAttribute('aria-valuenow')).toBe('100')
    expect(w.live.yes).toBe(true)
    w.state.lost = true
    w.tell()
    expect(p.loader()!.dataset.pre).toBe('held')
    expect(p.bar()!.getAttribute('aria-valuenow')).toBeNull()
    // The controls stand under the held loader, with the canvas let in. They are not the visitor's: not to be clicked,
    // not reached by the keyboard and not told to a reader (inert), and no key, pointer, touch, wheel or shake reaches the page.
    const inertUnderIt = (note: string): void => {
      expect(p.ui.inert, note).toBe(true)
      for (const type of WAYS) expect(p.listeningTo(type), `${note} ${type}`).toBe(1)
    }
    inertUnderIt('at the loss')
    // No time and no frame opens it after that.
    for (let i = 0; i < 2 * LIVE_FRAMES + 60; i++) {
      p.pass(1000 / 60)
      w.frame()
      await settle()
      inertUnderIt(`frame ${i}`)
    }
    p.pass(HOLD_MS + GO_MS + 1000)
    expect(w.opened.yes).toBe(false)
    expect(p.loader()!.dataset.pre).toBe('held')
    inertUnderIt('after the hold and the fade have had their time')
    // Until the page says that it stays: its words are then written where the controls stood, and a reader is told them.
    p.html.dataset.cannot = '1'
    p.marked()
    expect(p.loader()!.dataset.pre).toBe('out')
    expect(p.ui.inert).toBe(false)
    expect(p.listening()).toBe(0)
  })

  it('with reduced motion nothing fades: the loader is taken from the page when the page says that it stays', () => {
    const w = world({ reduced: true })
    w.look()
    w.state.lost = true
    w.tell()
    expect(w.p.loader()!.dataset.pre).toBe('held')
    expect(w.p.ui.inert).toBe(true)
    w.p.html.dataset.cannot = '1'
    w.p.marked()
    expect(w.p.loader()).toBeNull()
    expect(w.p.stylesheets()).toBe(0)
    expect(w.p.ui.inert).toBe(false)
    expect(w.p.listening()).toBe(0)
  })

  it('what is held looks as it looked: the number, the step and the arc stay where they are at their last values, no hole opens and nothing jumps (Order 688, B5)', () => {
    // The sheet has no rule for a loader that is held: nothing of it goes, is moved or is set in another size.
    expect(CSS).not.toMatch(/data-pre=held/)
    expect(CSS.match(/data-pre=[a-z]+/g)!.every((m) => m === 'data-pre=out')).toBe(true)
    // Nothing of the number, the step or the arc has an opacity of its own to lose: they go with their column and their ring alone.
    for (const part of ['.pre-num', '.pre-step', '.pre-half', '.pre-tip']) {
      const rules = [...CSS.matchAll(/([^{}\n]+)\{([^}]*)\}/g)].filter((m) => m[1]!.split(',').some((sel) => sel.trim() === part || sel.trim().endsWith(' ' + part)))
      expect(rules.length, part).toBeGreaterThan(0)
      for (const rule of rules) expect(rule[2], `${part}: ${rule[1]}`).not.toMatch(/opacity/)
    }
    // And the script leaves their values as they are: the number and the step of the moment of the loss stand.
    const w = world()
    w.look()
    w.p.pass(1000)
    w.look()
    const before = { n: w.p.doc.getElementById(ID.number)!.textContent, step: w.p.doc.getElementById(ID.step)!.textContent, a: w.p.doc.getElementById(ID.a)!.style.transform, tip: w.p.doc.getElementById(ID.tip)!.style.transform }
    w.state.lost = true
    w.tell()
    expect(w.p.loader()!.dataset.pre).toBe('held')
    for (let i = 0; i < 5; i++) {
      w.p.pass(1000)
      w.look()
    }
    expect({ n: w.p.doc.getElementById(ID.number)!.textContent, step: w.p.doc.getElementById(ID.step)!.textContent, a: w.p.doc.getElementById(ID.a)!.style.transform, tip: w.p.doc.getElementById(ID.tip)!.style.transform }).toEqual(before)
    expect(before.step).not.toBe('')
    expect(before.n).not.toBe('')
  })

  it('a file that fails: the loader goes and the page’s picture is given up to its answer', async () => {
    const w = world()
    w.look()
    const answer = (w.p.win.fetch as unknown as (url: string) => Promise<Response>)('http://globe.test/site/assets/winter/b.webp?v=1')
    w.p.asked.at(-1)!.give([], false)
    expect((await answer).ok).toBe(false)
    await settle()
    gone(w)
    expect(w.p.lost.calls).toBe(1)
  })

  it('a network that is gone: the same', async () => {
    const w = world()
    w.look()
    const answer = (w.p.win.fetch as unknown as (url: string) => Promise<Response>)('http://globe.test/site/assets/shared/a.webp')
    w.p.asked.at(-1)!.fail()
    await expect(answer).rejects.toThrow('Failed to fetch')
    await settle()
    gone(w)
    expect(w.p.lost.calls).toBe(1)
  })

  it('a server that never answers: given up after twenty seconds without a byte, and not before', async () => {
    const w = world()
    w.look()
    void (w.p.win.fetch as unknown as (url: string) => Promise<Response>)('http://globe.test/site/assets/shared/a.webp')
    for (let i = 0; i < 19; i++) {
      w.p.pass(1000)
      w.look()
    }
    expect(w.p.loader()).not.toBeNull()
    expect(w.p.lost.calls).toBe(0)
    w.p.pass(2000)
    await settle()
    gone(w)
    expect(w.p.lost.calls).toBe(1)
  })

  it('a slow line is not a dead one: bytes that keep coming keep the load', async () => {
    const w = world()
    w.look()
    void (w.p.win.fetch as unknown as (url: string) => Promise<Response>)('http://globe.test/site/assets/shared/a.webp')
    const line = w.p.asked.at(-1)!.open()
    for (let i = 0; i < 40; i++) {
      w.p.pass(15_000)
      line.push(1)
      await settle()
      w.look()
    }
    expect(w.p.loader()).not.toBeNull()
    expect(w.p.lost.calls).toBe(0)
  })

  it('a file that stops on its way is given up as one that never came', async () => {
    const w = world()
    w.look()
    void (w.p.win.fetch as unknown as (url: string) => Promise<Response>)('http://globe.test/site/assets/shared/a.webp')
    const line = w.p.asked.at(-1)!.open()
    line.push(40)
    await settle()
    for (let i = 0; i < 19; i++) {
      w.p.pass(1000)
      w.look()
    }
    expect(w.p.loader()).not.toBeNull()
    w.p.pass(2500)
    await settle()
    gone(w)
    expect(w.p.lost.calls).toBe(1)
  })

  it('a file that breaks off on its way: the same', async () => {
    const w = world()
    w.look()
    void (w.p.win.fetch as unknown as (url: string) => Promise<Response>)('http://globe.test/site/assets/shared/a.webp')
    const line = w.p.asked.at(-1)!.open()
    line.push(40)
    await settle()
    expect(w.p.loader()).not.toBeNull()
    line.error(new TypeError('network error'))
    await settle()
    gone(w)
    expect(w.p.lost.calls).toBe(1)
  })

  it('a page that makes nothing for a minute is given up', async () => {
    const w = world()
    w.look()
    for (let i = 0; i < 59; i++) {
      w.p.pass(1000)
      w.look()
    }
    expect(w.p.loader()).not.toBeNull()
    w.p.pass(2500)
    await settle()
    gone(w)
    expect(w.p.lost.calls).toBe(1)
  })

  it('a sound that is slow to decode is not a page that fails: each file that is decoded is the page moving', async () => {
    const w = world()
    await load(w, { sound: 'slow' })
    expect(w.pre.gate.idle()).toBe(true)
    // Order 674, 4 (iii): a wait with the thread free. Fifty seconds a file, for three files.
    for (let file = 0; file < 3; file++) {
      for (let i = 0; i < 50; i++) {
        w.p.pass(1000)
        w.look()
      }
      w.decoded!()
    }
    expect(w.p.loader()).not.toBeNull()
    expect(w.p.lost.calls).toBe(0)
    expect(w.opened.yes).toBe(false)
    // And the sound that comes in opens the page as it always did.
    w.warmed!()
    await settle()
    w.look()
    await settle()
    w.look()
    expect(probe(w)).toBeGreaterThan(0)
    await settle()
    expect(w.opened.yes).toBe(true)
    expect(w.p.lost.calls).toBe(0)
  })

  it('a sound that does not decode at all for a minute, with all else in: the page opens without it, and its picture is kept', async () => {
    const w = world()
    await load(w, { sound: 'slow' })
    for (let i = 0; i < 55; i++) {
      w.p.pass(1000)
      w.look()
    }
    expect(w.pre.gate.idle()).toBe(true)
    expect(w.opened.yes).toBe(false)
    expect(w.p.bar()?.getAttribute('aria-valuenow')).not.toBe('100')
    for (let i = 0; i < 8; i++) {
      w.p.pass(1000)
      w.look()
    }
    await settle()
    w.look()
    await settle()
    w.look()
    expect(w.p.lost.calls).toBe(0)
    expect(w.p.loader()).not.toBeNull()
    expect(probe(w)).toBeGreaterThan(0)
    await settle()
    expect(w.opened.yes).toBe(true)
    expect(w.p.lost.calls).toBe(0)
  })

  it('a minute without movement while more than the sound is owed is given up as before', async () => {
    const w = world()
    await load(w, { sound: 'slow' })
    w.owed.n = 1
    w.look()
    for (let i = 0; i < 55; i++) {
      w.p.pass(1000)
      w.look()
    }
    expect(w.p.lost.calls).toBe(0)
    for (let i = 0; i < 8; i++) {
      w.p.pass(1000)
      w.look()
    }
    await settle()
    expect(w.p.lost.calls).toBe(1)
    expect(w.opened.yes).toBe(false)
  })

  it('a sound that is waived is cancelled, in each way it is waived and once; a sound that came is not (Order 680, M4)', async () => {
    const minute = (w: World, seconds: number): void => {
      for (let i = 0; i < seconds; i++) {
        w.p.pass(1000)
        w.look()
      }
    }
    const opens = async (w: World): Promise<void> => {
      await settle()
      w.look()
      await settle()
      w.look()
      probe(w)
      await settle()
    }
    // The way of Order 674, 4 (iii): all else is in, the bytes of the sound are in, and its decoding does not move.
    const still = world()
    await load(still, { sound: 'slow' })
    minute(still, 55)
    expect(still.engine!.waived).toBe(0)
    minute(still, 8)
    expect(still.engine!.waived).toBe(1)
    await opens(still)
    expect(still.opened.yes).toBe(true)
    // A decoder that answers after the reveal changes nothing, and nothing is cancelled a second time.
    still.warmed!()
    await settle()
    expect(still.engine!.waived).toBe(1)
    expect(still.p.lost.calls).toBe(0)

    // Nothing answers, and a file of the sound is all that is asked for.
    const silent = world()
    await load(silent, { sound: 'slow' })
    void (silent.p.win.fetch as unknown as (url: string) => Promise<Response>)('http://globe.test/site/audio/sfx.m4a')
    minute(silent, 19)
    expect(silent.engine!.waived).toBe(0)
    minute(silent, 3)
    expect(silent.engine!.waived).toBe(1)
    expect(silent.p.lost.calls).toBe(0)

    // The loader leaves a page that cannot end while its sound is under way.
    const failed = world()
    await load(failed, { sound: 'slow' })
    failed.owed.n = 1
    failed.look()
    minute(failed, 63)
    await settle()
    expect(failed.p.lost.calls).toBe(1)
    expect(failed.opened.yes).toBe(false)
    expect(failed.engine!.waived).toBe(1)

    // A sound that came is not waived, at its end or at the reveal.
    const came = world()
    await load(came)
    probe(came)
    await settle()
    expect(came.opened.yes).toBe(true)
    expect(came.engine!.waived).toBe(0)

    // An engine that cannot be told, or that throws when it is told, is a page that opens all the same.
    for (const how of ['cannot be told', 'throws'] as const) {
      const w = world()
      await load(w, { sound: 'slow' })
      if (how === 'throws')
        w.engine!.waive = () => {
          throw new Error('no')
        }
      else delete w.engine!.waive
      minute(w, 63)
      await opens(w)
      expect(w.opened.yes, how).toBe(true)
      expect(w.p.lost.calls, how).toBe(0)
    }
  })

  it('a sound that arrives late stays given up: its engine is waived as it arrives, under the loader or after it, and nothing of it is warmed (Order 688, A2)', async () => {
    const minute = (w: World, seconds: number): void => {
      for (let i = 0; i < seconds; i++) {
        w.p.pass(1000)
        w.look()
      }
    }
    const opens = async (w: World): Promise<void> => {
      await settle()
      w.look()
      await settle()
      w.look()
      probe(w)
      await settle()
    }
    const late = () => {
      const e = {
        available: () => true,
        warms: 0,
        waived: 0,
        warm: (): Promise<void> => {
          e.warms++
          return Promise.resolve()
        },
        waive: (): void => void e.waived++,
      }
      return e
    }
    for (const when of ['under the loader', 'after the reveal', 'after a loader that left its page'] as const) {
      // The script of the sound does not come. All else is in and nothing moves: the loader gives the sound up.
      const w = world()
      await load(w, { sound: 'late' })
      minute(w, 55)
      expect(going(w), when).toBe(false)
      if (when === 'after a loader that left its page') {
        w.owed.n = 1
        w.look()
        minute(w, 63)
        await settle()
        expect(w.p.lost.calls, when).toBe(1)
      } else {
        minute(w, 8)
        if (when === 'after the reveal') {
          await opens(w)
          expect(w.opened.yes, when).toBe(true)
        }
      }
      // And then it comes, as the page hands it over (src/app/app.ts).
      const engine = late()
      w.pre.gate.sound(engine as never)
      expect(engine.waived, when).toBe(1)
      expect(engine.warms, when).toBe(0)
      if (when === 'under the loader') {
        // The page opens without it, and the sound is not waived a second time where the loader goes.
        await opens(w)
        expect(w.opened.yes, when).toBe(true)
        expect(engine.waived, when).toBe(1)
      }
      expect(engine.warms, when).toBe(0)
    }
    // An engine that cannot be told, or that throws when it is told, is not warmed either, and the page is not harmed.
    for (const how of ['cannot be told', 'throws'] as const) {
      const w = world()
      await load(w, { sound: 'late' })
      minute(w, 63)
      const engine = late()
      if (how === 'throws')
        engine.waive = () => {
          throw new Error('no')
        }
      else delete (engine as { waive?: () => void }).waive
      expect(() => w.pre.gate.sound(engine as never), how).not.toThrow()
      expect(engine.warms, how).toBe(0)
      await opens(w)
      expect(w.opened.yes, how).toBe(true)
    }
    // An engine that comes in time is warmed and not waived: the word of the waiver is not what every engine is told.
    const came = world()
    await load(came, { sound: 'late' })
    minute(came, 30)
    const timely = late()
    came.pre.gate.sound(timely as never)
    expect(timely.warms).toBe(1)
    expect(timely.waived).toBe(0)
    // As the page does it: the engine is made and handed to the gate in one turn, so that the word comes before a file is asked for.
    const app = read('src/app/app.ts')
    const made = app.indexOf('    engine = audio.createSoundEngine({\n')
    const handed = app.indexOf('    d.gate?.sound(engine)\n')
    expect(made).toBeGreaterThan(-1)
    expect(handed).toBeGreaterThan(made)
    expect(app.slice(made, handed)).not.toMatch(/\bawait\b|\.then\(/)
    expect(app.slice(made, handed)).toContain('      onWaived: () => {\n        soundAvailable = false\n        tell()\n      },\n')
  })

  it('a whole picture that comes in is the page moving: its decoding gives no frame', async () => {
    const w = world()
    await load(w, { sound: 'slow' })
    w.owed.n = 3
    w.look()
    // Fifty seconds a picture, for three pictures.
    for (let picture = 2; picture >= 0; picture--) {
      for (let i = 0; i < 50; i++) {
        w.p.pass(1000)
        w.look()
      }
      w.owed.n = picture
      w.look()
    }
    expect(w.p.loader()).not.toBeNull()
    expect(w.p.lost.calls).toBe(0)
  })

  it('a window that is covered is not given up: it is given no frames, and nothing is wrong with it', async () => {
    const w = world()
    w.look()
    w.p.doc.visibilityState = 'hidden'
    for (let i = 0; i < 200; i++) w.p.pass(1000)
    expect(w.p.loader()).not.toBeNull()
    expect(w.p.lost.calls).toBe(0)
  })

  it('the files of the page do not come at all: the same', async () => {
    const w = world()
    w.look()
    w.failReady(new Error('asset did not load'))
    await settle()
    gone(w)
    expect(w.p.lost.calls).toBe(1)
  })

  it('a season that cannot be built: the same', async () => {
    const w = world()
    w.look()
    const built = w.stage.prepare('spring')
    w.stage.prepared.get('spring')!.reject(new Error('no such file'))
    await expect(built).rejects.toThrow('no such file')
    await settle()
    gone(w)
    expect(w.p.lost.calls).toBe(1)
  })

  it('a drawing context that is lost while loading: the loader counts no more and hands over to the page on its still', async () => {
    const w = world()
    w.look()
    w.state.lost = true
    w.tell()
    gone(w)
    // The browser took the picture: the loader takes nothing more.
    expect(w.p.lost.calls).toBe(0)
    expect(w.p.lost.events).toBe(0)
  })

  it('a drawing context that is lost while the lists of triangles are sent again: the same', async () => {
    const w = world()
    await load(w)
    const hands = w.stage.hands.length
    taken(w)
    expect(w.pre.gate.idle()).toBe(true)
    w.state.lost = true
    w.tell()
    gone(w)
    await settle()
    await settle()
    // The hand that was at work ends where it stands, and none begins after it.
    expect(w.stage.hands.length).toBe(hands + 1)
    expect(w.opened.yes).toBe(false)
    expect(w.p.lost.calls).toBe(0)
    expect(w.p.lost.events).toBe(0)
  })

  it('a sound that does not come is a page with less sound, not a page that fails', async () => {
    const w = world()
    w.look()
    const answer = (w.p.win.fetch as unknown as (url: string) => Promise<Response>)('http://globe.test/site/audio/sfx.m4a')
    w.p.asked.at(-1)!.give([], false)
    expect((await answer).ok).toBe(false)
    await settle()
    expect(w.p.loader()).not.toBeNull()
    expect(w.p.lost.calls).toBe(0)
  })

  it('a page without its controls is never opened', async () => {
    const w = world({ shake: false })
    await load(w)
    probe(w)
    await settle()
    gone(w)
    expect(w.p.lost.calls).toBe(1)
    expect(Math.max(...w.values)).toBeLessThan(100)
  })

  it('a half ready page is never opened: every part must be in', async () => {
    for (const missing of ['detail', 'made', 'sound', 'owed'] as const) {
      const w = world()
      w.look()
      w.frame()
      await settle()
      while (!w.frame()) await settle()
      await settle()
      if (missing === 'owed') w.owed.n = 1
      if (missing !== 'detail') w.p.html.dataset.detail = 'ready'
      if (missing !== 'made') w.p.html.dataset.made = 'ready'
      if (missing !== 'sound') w.pre.gate.sound(null)
      w.p.marked()
      await settle()
      for (let i = 0; i < 30; i++) {
        w.p.pass(16)
        w.frame()
        w.look()
        await settle()
      }
      expect(w.opened.yes, missing).toBe(false)
      expect(w.p.loader(), missing).not.toBeNull()
      expect(w.pre.gate.idle(), missing).toBe(true)
    }
  })

  /**
   * Order 693, M9. A load that is given up by a wait while a part of the page is still asked for: the loader hands the
   * page one promise for all that is in the air (src/loader/index.ts, `stall`), and the page makes one more load when
   * it says true (src/app/lost.ts, `late`; tests/context-lost.test.ts). The loads themselves are rows M9 of
   * tools/promises.mjs, in a real browser on the built page.
   */
  const ask = (w: World, file: string): Promise<Response> => (w.p.win.fetch as unknown as (url: string) => Promise<Response>)(`http://globe.test/site/${file}`)
  /** Nothing answers for longer than the loader waits for a byte: the load is given up, and not before. */
  const silence = async (w: World): Promise<void> => {
    for (let i = 0; i < 19; i++) {
      w.p.pass(1000)
      w.look()
    }
    expect(w.p.lost.calls).toBe(0)
    expect(w.late).toHaveLength(0)
    w.p.pass(2500)
    await settle()
    expect(w.p.lost.calls).toBe(1)
  }
  /** Nothing moves for longer than the loader waits for the page to make something: the same. */
  const stillness = async (w: World): Promise<void> => {
    for (let i = 0; i < 59; i++) {
      w.p.pass(1000)
      w.look()
    }
    expect(w.p.lost.calls).toBe(0)
    expect(w.late).toHaveLength(0)
    w.p.pass(2500)
    await settle()
    expect(w.p.lost.calls).toBe(1)
  }
  /** What a promise has said so far: nothing while it has not settled. */
  const saidOf = (came: Promise<boolean>): { whole: boolean | null } => {
    const said: { whole: boolean | null } = { whole: null }
    void came.then((whole) => (said.whole = whole))
    return said
  }

  it('a load given up by a wait with a file in the air hands the page one promise for it (Order 693, M9): it says true when the file has come whole, however late, and no clock settles it', async () => {
    const w = world()
    w.look()
    const answer = ask(w, 'assets/shared/a.webp')
    const line = w.p.asked.at(-1)!.open()
    line.push(40)
    await settle()
    await silence(w)
    gone(w)
    expect(w.late).toHaveLength(1)
    const said = saidOf(w.late[0]!)
    await settle()
    expect(said.whole).toBeNull()
    // An hour with nothing: the promise waits for the file, and for nothing else.
    w.p.pass(3_600_000)
    await settle()
    expect(said.whole).toBeNull()
    // The rest comes after the loader has gone: the file is read to its end.
    line.push(60)
    await settle()
    expect(said.whole).toBeNull()
    line.close()
    await settle()
    expect(said.whole).toBe(true)
    // The page was handed the answer itself: all of it is there to be read.
    const body = (await answer).body!.getReader()
    let bytes = 0
    for (;;) {
      const { done, value } = await body.read()
      if (done) break
      bytes += value.byteLength
    }
    expect(bytes).toBe(100)
    // One promise, once: nothing more is handed afterwards.
    w.p.pass(3_600_000)
    await settle()
    expect(w.late).toHaveLength(1)
  })

  it('it says false when the file ends in an error: one that breaks off on its way, one that the network refuses, one that is answered with an error', async () => {
    const broken = world()
    broken.look()
    void ask(broken, 'assets/shared/a.webp')
    const line = broken.p.asked.at(-1)!.open()
    line.push(40)
    await settle()
    await silence(broken)
    const a = saidOf(broken.late[0]!)
    line.error(new TypeError('network error'))
    await settle()
    expect(a.whole).toBe(false)

    const refused = world()
    refused.look()
    ask(refused, 'assets/shared/a.webp').catch(() => undefined)
    await silence(refused)
    const b = saidOf(refused.late[0]!)
    refused.p.asked.at(-1)!.fail()
    await settle()
    expect(b.whole).toBe(false)

    const answered = world()
    answered.look()
    void ask(answered, 'assets/shared/a.webp')
    await silence(answered)
    const c = saidOf(answered.late[0]!)
    answered.p.asked.at(-1)!.give([], false)
    await settle()
    expect(c.whole).toBe(false)
  })

  it('a script of the page that is asked for and not given is such a part: the page says which are in the air when the load is given up, and not before', async () => {
    for (const whole of [true, false]) {
      const w = world()
      w.look()
      let come: (whole: boolean) => void = () => undefined
      w.scripts.owed = new Promise<boolean>((resolve) => (come = resolve))
      expect(w.scripts.asked).toBe(0)
      await stillness(w)
      expect(w.scripts.asked).toBe(1)
      expect(w.late).toHaveLength(1)
      const said = saidOf(w.late[0]!)
      w.p.pass(3_600_000)
      await settle()
      expect(said.whole).toBeNull()
      come(whole)
      await settle()
      expect(said.whole).toBe(whole)
    }
  })

  it('with a file and a script in the air the promise says true when both have come whole, and false as soon as one has not', async () => {
    const both = world()
    both.look()
    let come: (whole: boolean) => void = () => undefined
    both.scripts.owed = new Promise<boolean>((resolve) => (come = resolve))
    void ask(both, 'assets/shared/a.webp')
    await silence(both)
    expect(both.late).toHaveLength(1)
    const a = saidOf(both.late[0]!)
    both.p.asked.at(-1)!.give([100])
    await settle()
    expect(a.whole).toBeNull()
    come(true)
    await settle()
    expect(a.whole).toBe(true)

    const one = world()
    one.look()
    one.scripts.owed = new Promise<boolean>(() => undefined)
    ask(one, 'assets/shared/a.webp').catch(() => undefined)
    await silence(one)
    const b = saidOf(one.late[0]!)
    one.p.asked.at(-1)!.fail()
    await settle()
    expect(b.whole).toBe(false)
  })

  it('with nothing in the air the page is handed nothing: a page that makes nothing for a minute, and one whose only file in the air is of the sound', async () => {
    const idle = world()
    idle.look()
    await stillness(idle)
    expect(idle.scripts.asked).toBe(1)
    expect(idle.late).toHaveLength(0)
    gone(idle)

    // The sound is no part that the page waits for (a page without its sound is whole): its file is not named.
    const sound = world()
    sound.look()
    void ask(sound, 'audio/sfx.m4a')
    await silence(sound)
    expect(sound.late).toHaveLength(0)
    gone(sound)
  })

  it('a document that was itself loaded for a part that came late hands the page nothing: it is given up as before, so there is one such load and no further one', async () => {
    // As the page’s first script tells the loader (src/app/mark.ts): on its node, before the loader’s script runs.
    expect(reader()).toContain("pre.dataset.late = ''")
    expect(read('src/loader/index.ts')).toContain('look.root.dataset.late === undefined')
    const w = world()
    w.p.loader()!.dataset.late = ''
    w.look()
    w.scripts.owed = new Promise<boolean>(() => undefined)
    void ask(w, 'assets/shared/a.webp')
    const line = w.p.asked.at(-1)!.open()
    line.push(40)
    await settle()
    await silence(w)
    expect(w.late).toHaveLength(0)
    expect(w.scripts.asked).toBe(0)
    gone(w)
  })

  it('a load that is given up for an error hands the page nothing: what the browser reports as failed leaves the words', async () => {
    const w = world()
    w.look()
    w.scripts.owed = new Promise<boolean>(() => undefined)
    void ask(w, 'assets/winter/b.webp?v=1')
    w.p.asked.at(-1)!.give([], false)
    await settle()
    expect(w.p.lost.calls).toBe(1)
    expect(w.late).toHaveLength(0)
    expect(w.scripts.asked).toBe(0)
    // And nothing is handed later, by a wait that runs out on a loader that has gone.
    w.p.pass(3_600_000)
    await settle()
    expect(w.late).toHaveLength(0)
  })

  it('a page that cannot be told of such a part is given up all the same', async () => {
    const w = world({
      late: () => {
        throw new Error('no answer')
      },
    })
    w.look()
    void ask(w, 'assets/shared/a.webp')
    await silence(w)
    expect(w.late).toHaveLength(1)
    gone(w)
  })
})

describe('a visitor’s page that is not given its loader', () => {
  /** A canvas whose listeners the test holds, with a card that has the browser's own means of giving it up, or has none. */
  const canvasOf = (o: { means?: boolean; lost?: boolean; shut?: boolean } = {}) => {
    const heard: Record<string, ((e: Event) => void)[]> = {}
    const told = { lose: 0, events: 0 }
    const card = {
      isContextLost: () => o.lost === true,
      getExtension: (name: string) => (o.means && name === 'WEBGL_lose_context' ? { loseContext: () => void told.lose++ } : null),
    }
    const canvas = {
      addEventListener: (type: string, fn: (e: Event) => void): void => void (heard[type] ??= []).push(fn),
      getContext: () => {
        if (o.shut) throw new Error('shut')
        return card
      },
      dispatchEvent: (e: Event): boolean => {
        told.events++
        for (const fn of heard[e.type] ?? []) fn(e)
        return !e.defaultPrevented
      },
    }
    return { canvas: canvas as unknown as HTMLCanvasElement, told }
  }

  /** The page as its watch of the picture asks one (src/app/lost.ts): a clock, a memory, an address, its timers. */
  const pageOf = (loadedAgo?: number) => {
    let clock = 1_700_000_000_000
    const memory: Record<string, string> = {}
    if (loadedAgo !== undefined) memory[MEMORY] = String(clock - loadedAgo)
    const waits: { over: () => void; ms: number }[] = []
    const loads: string[] = []
    const entry = { href: 'http://globe.test/site/', state: null as unknown }
    const page = {
      // The page writes the address of its load into the tab's entry and loads that entry again (Order 693, M5).
      location: { get href() { return entry.href }, reload: () => void loads.push(entry.href) },
      history: { get state() { return entry.state }, replaceState: (state: unknown, _unused: string, to: string) => void ((entry.state = state), (entry.href = to)) },
      sessionStorage: { getItem: (k: string) => memory[k] ?? null, setItem: (k: string, v: string) => void (memory[k] = v), removeItem: (k: string) => void delete memory[k] },
      document: { visibilityState: 'visible', addEventListener: () => undefined },
      navigator: { onLine: true },
      addEventListener: () => undefined,
      setTimeout: (over: () => void, ms: number) => waits.push({ over, ms }),
      clearTimeout: () => undefined,
    }
    return { page: page as unknown as LossPage, now: () => clock, pass: (ms: number) => void (clock += ms), waits, loads, memory }
  }

  /** A page behind its loader (src/app/app.ts): the watch is told when the gate opens. */
  const behind = (loadedAgo?: number) => {
    const c = canvasOf()
    const p = pageOf(loadedAgo)
    const watch = new ContextWatch(c.canvas, p.page, p.now)
    const told = { stood: 0, cannot: 0 }
    let open: () => void = () => undefined
    watch.loads(new Promise<void>((resolve) => (open = resolve)))
    watch.answerWith({ stand: () => (told.stood++, 'winter'), cannot: () => void told.cannot++ })
    const lose = (): void => giveUp(c.canvas)
    const waited = (): void => p.waits.filter((w) => w.ms === WAIT_MS).forEach((w) => w.over())
    return { p, told, open: async () => (open(), await Promise.resolve(), await Promise.resolve()), lose, waited }
  }

  it('a page that loaded itself and loses its picture again behind its loader stays, however long that load took', () => {
    const b = behind(1500)
    // Everything is loaded up front: on a slow machine far longer than the time in which a second loss counts as soon.
    b.p.pass(10 * SOON_MS)
    b.lose()
    expect(b.told).toEqual({ stood: 1, cannot: 1 })
    b.waited()
    expect(b.p.loads).toEqual([])
  })

  it('what is left of that time runs from the moment the page is opened: a loss soon after stays, a later one is loaded once more', async () => {
    const soon = behind(1500)
    soon.p.pass(3 * SOON_MS)
    await soon.open()
    soon.p.pass(SOON_MS - 2000)
    soon.lose()
    expect(soon.told).toEqual({ stood: 1, cannot: 1 })
    soon.waited()
    expect(soon.p.loads).toEqual([])

    const later = behind(1500)
    later.p.pass(3 * SOON_MS)
    await later.open()
    later.p.pass(SOON_MS)
    later.lose()
    expect(later.told).toEqual({ stood: 1, cannot: 0 })
    later.waited()
    expect(later.p.loads).toEqual(['http://globe.test/site/?season=winter'])
  })

  it('a page that the visitor loaded long after is a page of its own: its first loss behind the loader is answered with one load', () => {
    const b = behind(SOON_MS + 1000)
    b.p.pass(5 * SOON_MS)
    b.lose()
    expect(b.told).toEqual({ stood: 1, cannot: 0 })
    b.waited()
    expect(b.p.loads).toEqual(['http://globe.test/site/?season=winter'])
    // And the page that load makes stays at its next loss, as long as it stands behind its loader.
    expect(b.p.memory[MEMORY]).toBe(String(b.p.now()))
  })

  it('a page that never loaded itself is answered with its one load, whenever its picture goes behind the loader', () => {
    const b = behind()
    b.p.pass(7 * SOON_MS)
    b.lose()
    expect(b.told).toEqual({ stood: 1, cannot: 0 })
    b.waited()
    expect(b.p.loads).toEqual(['http://globe.test/site/?season=winter'])
  })

  it('the app tells the watch of its gate before it answers for its picture', () => {
    const app = read('src/app/app.ts')
    const told = app.indexOf('if (d.gate) d.context?.loads(d.gate.opened)')
    expect(told).toBeGreaterThan(-1)
    expect(told).toBeLessThan(app.indexOf('d.context?.answerWith({'))
  })

  /** The loader's nodes as the page carries them before any script of the loader holds them (index.html). */
  const nodesOf = (o: { hidden?: boolean; reduced?: boolean; cannot?: boolean; blind?: boolean } = {}) => {
    const made = (id: string) => ({ id, hidden: false, dataset: { pre: 'on' } as Record<string, string>, attrs: { 'aria-valuenow': '0' } as Record<string, string>, here: true })
    const nodes = { pre: made('pre'), 'pre-css': made('pre-css'), 'pre-ring': made('pre-ring') }
    nodes.pre.hidden = o.hidden === true
    const el = (n: ReturnType<typeof made>) => ({
      get hidden() {
        return n.hidden
      },
      dataset: n.dataset,
      setAttribute: (k: string, v: string) => void (n.attrs[k] = v),
      removeAttribute: (k: string) => void delete n.attrs[k],
      remove: () => void (n.here = false),
    })
    const html = { dataset: (o.cannot ? { cannot: '1' } : {}) as Record<string, string> }
    const watches: { fn: () => void; on: boolean }[] = []
    /** The timers that are set and not cleared, in the order they were set: `every` is one that comes again. */
    const timers: { fn: () => void; ms: number; id: number; every: boolean }[] = []
    let ids = 0
    const clear = (id: number): void => void timers.splice(0, timers.length, ...timers.filter((t) => t.id !== id))
    const heard: Record<string, Set<(e: unknown) => void>> = {}
    const listen = (type: string, fn: (e: unknown) => void): void => void (heard[type] ??= new Set()).add(fn)
    const unlisten = (type: string, fn: (e: unknown) => void): void => void heard[type]?.delete(fn)
    class Watch {
      private readonly me: { fn: () => void; on: boolean }
      constructor(fn: () => void) {
        watches.push((this.me = { fn, on: false }))
      }
      observe(): void {
        this.me.on = true
      }
      disconnect(): void {
        this.me.on = false
      }
    }
    const doc = {
      documentElement: html,
      visibilityState: 'visible',
      addEventListener: listen,
      removeEventListener: unlisten,
      getElementById: (id: string) => (nodes[id as keyof typeof nodes]?.here ? el(nodes[id as keyof typeof nodes]) : null),
      defaultView: {
        matchMedia: () => ({ matches: o.reduced === true }),
        setTimeout: (fn: () => void, ms: number) => (timers.push({ fn, ms, id: ++ids, every: false }), ids),
        clearTimeout: clear,
        setInterval: (fn: () => void, ms: number) => (timers.push({ fn, ms, id: ++ids, every: true }), ids),
        clearInterval: clear,
        addEventListener: listen,
        removeEventListener: unlisten,
        // A browser that cannot watch a page has none (`blind`).
        MutationObserver: o.blind ? undefined : Watch,
      },
    }
    /** The page writes the mark of its words. In a browser that can watch, whoever watches is told. */
    const says = (): void => {
      html.dataset.cannot = '1'
      for (const w of watches) if (w.on) w.fn()
    }
    const hear = (type: string, e: unknown = {}): void => {
      for (const fn of [...(heard[type] ?? [])]) fn(e)
    }
    const show = (shown: boolean): void => {
      doc.visibilityState = shown ? 'visible' : 'hidden'
      hear('visibilitychange')
    }
    const listening = (): number => Object.values(heard).reduce((n, s) => n + s.size, 0)
    return { doc: doc as unknown as Document, nodes, timers, says, hear, show, listening, watching: () => watches.filter((w) => w.on).length }
  }

  it('its loader’s nodes are held while the page loads itself, without their number, and go by their fade where the page stays', () => {
    const n = nodesOf()
    handOver(n.doc)
    expect(n.nodes.pre.here).toBe(true)
    expect(n.nodes.pre.dataset.pre).toBe('held')
    expect(n.nodes['pre-ring'].attrs['aria-valuenow']).toBeUndefined()
    // Nothing counts but the limit of the hold (Order 688, A1).
    expect(n.timers.map((t) => t.ms)).toEqual([HOST_LIMIT_MS])
    expect(n.watching()).toBe(1)
    expect(n.listening()).toBe(2)
    n.says()
    expect(n.nodes.pre.dataset.pre).toBe('out')
    expect(n.nodes.pre.attrs['aria-hidden']).toBe('true')
    expect(n.watching()).toBe(0)
    expect(n.listening()).toBe(0)
    expect(n.nodes.pre.here).toBe(true)
    // As long as the loader takes to go, by the same number (src/loader/look.ts).
    expect(LEAVE_MS).toBe(GO_MS)
    expect(n.timers.map((t) => t.ms)).toEqual([GO_MS + 60])
    n.timers[0]!.fn()
    expect(n.nodes.pre.here).toBe(false)
    expect(n.nodes['pre-css'].here).toBe(false)
  })

  it('a page that has no picture to draw into: the nodes are handed over before the notice is laid, and go by their fade when it has come', () => {
    const n = nodesOf()
    handOver(n.doc)
    expect(n.nodes.pre.dataset.pre).toBe('held')
    n.says()
    expect(n.nodes.pre.dataset.pre).toBe('out')
    expect(n.nodes.pre.here).toBe(true)
    n.timers[0]!.fn()
    expect(n.nodes.pre.here).toBe(false)
    // Where the page has said so already they go at once, by the same fade.
    const said = nodesOf({ cannot: true })
    handOver(said.doc)
    expect(said.nodes.pre.dataset.pre).toBe('out')
    expect(said.nodes.pre.here).toBe(true)
    expect(said.watching()).toBe(0)
    const main = read('src/main.ts')
    const over = main.indexOf('if (!capture && ui) handOver(document)')
    expect(over).toBeGreaterThan(main.indexOf('return createGfx('))
    expect(over).toBeLessThan(main.indexOf("if (!capture && ui) showCannot(ui, stopped ? 'lost' : 'cannot')"))
  })

  it('nodes that were never shown are taken away, and so are all of them where no motion is wished for', () => {
    const hidden = nodesOf({ hidden: true })
    handOver(hidden.doc)
    expect(hidden.nodes.pre.here).toBe(false)
    expect(hidden.nodes['pre-css'].here).toBe(false)
    const calm = nodesOf({ reduced: true })
    handOver(calm.doc)
    expect(calm.nodes.pre.dataset.pre).toBe('held')
    calm.says()
    expect(calm.nodes.pre.here).toBe(false)
    expect(calm.timers.length).toBe(0)
    expect(() => handOver(null)).not.toThrow()
  })

  it('its hold ends as the loader’s does (Order 688, A1): at the limit the page is told to stay and the nodes go by their fade, a hidden tab is not counted, and a page out of the browser’s cache stays at once', () => {
    // One limit and one step, whoever holds the nodes: the loader's numbers (src/loader/index.ts).
    expect(HOST_LIMIT_MS).toBe(HELD_LIMIT_MS)
    expect(HOST_ASK_MS).toBe(ASK_MS)
    let stayed = 0
    const stay = (): void => void stayed++
    const n = nodesOf()
    handOver(n.doc, stay)
    n.timers.find((t) => t.ms === HOST_LIMIT_MS)!.fn()
    expect(stayed).toBe(1)
    expect(n.nodes.pre.dataset.pre).toBe('out')
    expect(n.watching()).toBe(0)
    expect(n.listening()).toBe(0)
    expect(n.timers.map((t) => t.ms)).toEqual([GO_MS + 60])
    n.timers[0]!.fn()
    expect(n.nodes.pre.here).toBe(false)
    expect(n.nodes['pre-css'].here).toBe(false)
    // A tab that is hidden is not counted, and one that is shown again is counted anew.
    const away = nodesOf()
    handOver(away.doc, stay)
    away.show(false)
    expect(away.timers).toEqual([])
    away.show(true)
    expect(away.timers.map((t) => t.ms)).toEqual([HOST_LIMIT_MS])
    // A page that comes back from the browser's cache of pages began no document: it stays at once.
    away.hear('pageshow', { persisted: false })
    expect(stayed).toBe(1)
    expect(away.nodes.pre.dataset.pre).toBe('held')
    away.hear('pageshow', { persisted: true })
    expect(stayed).toBe(2)
    expect(away.nodes.pre.dataset.pre).toBe('out')
    expect(away.listening()).toBe(0)
    // A page that cannot say its words is given up as it stands: the nodes go all the same.
    const mute = nodesOf()
    handOver(mute.doc, () => {
      throw new Error('no words')
    })
    mute.timers.find((t) => t.ms === HOST_LIMIT_MS)!.fn()
    expect(mute.nodes.pre.dataset.pre).toBe('out')
    // A page that said its words before the limit is told nothing.
    const said = nodesOf()
    handOver(said.doc, stay)
    said.says()
    expect(said.timers.map((t) => t.ms)).toEqual([GO_MS + 60])
    expect(stayed).toBe(2)
  })

  it('in a browser that cannot watch the page (no MutationObserver) the nodes are held and the page’s word is found by asking: they are not left standing for good', () => {
    let stayed = 0
    const n = nodesOf({ blind: true })
    handOver(n.doc, () => void stayed++)
    expect(n.nodes.pre.dataset.pre).toBe('held')
    expect(n.watching()).toBe(0)
    expect(n.timers.map((t) => [t.ms, t.every])).toEqual([
      [HOST_ASK_MS, true],
      [HOST_LIMIT_MS, false],
    ])
    n.timers[0]!.fn()
    expect(n.nodes.pre.dataset.pre).toBe('held')
    // The page writes the mark of its words, and nobody is told: the next asking finds it.
    n.doc.documentElement.dataset.cannot = '1'
    n.timers[0]!.fn()
    expect(n.nodes.pre.dataset.pre).toBe('out')
    expect(n.timers.map((t) => t.ms)).toEqual([GO_MS + 60])
    expect(n.listening()).toBe(0)
    expect(stayed).toBe(0)
    // And its hold ends at the limit as any other.
    const late = nodesOf({ blind: true })
    handOver(late.doc, () => void stayed++)
    late.timers.find((t) => t.ms === HOST_LIMIT_MS)!.fn()
    expect(stayed).toBe(1)
    expect(late.nodes.pre.dataset.pre).toBe('out')
    expect(late.timers.map((t) => t.ms)).toEqual([GO_MS + 60])
  })

  it('a canvas that can be neither asked nor told: the page is told by word, at once', () => {
    const n = nodesOf()
    let stayed = 0
    const dead = {
      ownerDocument: n.doc,
      getContext: () => {
        throw new Error('shut')
      },
      dispatchEvent: () => {
        throw new Error('no event')
      },
    }
    expect(() => giveUp(dead as unknown as HTMLCanvasElement, () => void stayed++)).not.toThrow()
    expect(stayed).toBe(1)
    expect(n.nodes.pre.dataset.pre).toBe('held')
    // A canvas that can be told is told, and the page is not told a second time by word.
    const c = canvasOf()
    giveUp(c.canvas, () => void stayed++)
    expect(c.told.events).toBe(1)
    expect(stayed).toBe(1)
  })

  it('is not opened half ready: its picture is given up, and the page stands on its still and loads itself once', () => {
    const c = canvasOf()
    const p = pageOf()
    const watch = new ContextWatch(c.canvas, p.page, p.now)
    const told = { stood: 0, cannot: 0 }
    // As the page does it (src/main.ts): the app has answered the watch, and then the picture is given up.
    watch.answerWith({ stand: () => (told.stood++, 'winter'), cannot: () => void told.cannot++ })
    expect(told).toEqual({ stood: 0, cannot: 0 })
    giveUp(c.canvas)
    expect(watch.lost).toBe(true)
    expect(told).toEqual({ stood: 1, cannot: 0 })
    expect(p.loads).toEqual([])
    const wait = p.waits.filter((w) => w.ms === WAIT_MS)
    expect(wait.length).toBe(1)
    wait[0]!.over()
    expect(p.loads).toEqual(['http://globe.test/site/?season=winter'])
    expect(p.memory[MEMORY]).toBe(String(p.now()))
    expect(told).toEqual({ stood: 1, cannot: 0 })
  })

  it('says its words where that load did not help, and loads itself no more', () => {
    const c = canvasOf()
    const p = pageOf(9000)
    const watch = new ContextWatch(c.canvas, p.page, p.now)
    const told = { stood: 0, cannot: 0 }
    watch.answerWith({ stand: () => (told.stood++, 'winter'), cannot: () => void told.cannot++ })
    giveUp(c.canvas)
    expect(told).toEqual({ stood: 1, cannot: 1 })
    for (const w of p.waits) w.over()
    expect(p.loads).toEqual([])
  })

  it('is given up by the browser’s own means where it has them, and by the browser’s word for it where it has none', () => {
    const own = canvasOf({ means: true })
    giveUp(own.canvas)
    // The browser says that the picture is gone itself, once it has taken it.
    expect(own.told).toEqual({ lose: 1, events: 0 })
    const none = canvasOf()
    giveUp(none.canvas)
    expect(none.told).toEqual({ lose: 0, events: 1 })
  })

  it('is left as it is where its picture is gone already, and is told where its canvas cannot be asked', () => {
    const gone = canvasOf({ means: true, lost: true })
    giveUp(gone.canvas)
    expect(gone.told).toEqual({ lose: 0, events: 0 })
    const shut = canvasOf({ shut: true })
    expect(() => giveUp(shut.canvas)).not.toThrow()
    expect(shut.told).toEqual({ lose: 0, events: 1 })
  })

  it('is given up once the app is there to answer, and nothing is waited for between the context that is made and that answer', () => {
    const main = read('src/main.ts')
    const waited = main.indexOf('\nconst loader = loading ? await loading : null\n')
    const watched = main.indexOf('const context = visitor ? new ContextWatch(canvas) : null')
    const made = main.indexOf('const pre = loader?.begin(canvas, stay) ?? null')
    const files = main.indexOf('const assets = new Assets()')
    const live = main.indexOf('} else {', main.indexOf('if (capture) {'))
    const started = main.indexOf('const bridge = startApp({ gfx, stage, sim, particles, loop, assets, params, ready, context, gate: pre?.gate })')
    const attached = main.indexOf('pre?.attach(')
    const given = main.indexOf('  if (gated && !pre) giveUp(canvas, stay)\n}\n')
    const order = [waited, watched, made, files, live, started, attached, given]
    expect(order[0]).toBeGreaterThan(0)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(new Set(order).size).toBe(order.length)
    // The page's script ends with it, and it is said nowhere else.
    expect(main.endsWith('  if (gated && !pre) giveUp(canvas, stay)\n}\n')).toBe(true)
    expect(main.match(/giveUp\(/g)?.length).toBe(1)
    // From the watch of the context to the end of the script no line waits: the stage is made from a context that is
    // there, and a context that goes at any time after it finds the app's answer.
    const code = main
      .slice(watched)
      .split('\n')
      .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l))
      .join('\n')
    // The one wait below the watch is the end of a page that was given no context: it is reached where nothing was
    // made and nowhere else (`made ??`), so no context is waited over.
    const END = 'const gfx = made ?? (await new Promise<never>(() => undefined))'
    expect(code.split(END)).toHaveLength(2)
    expect(code.replace(END, '')).not.toMatch(/\bawait\b/)
    expect(main.slice(0, watched).match(/\bawait\b/g)?.length).toBe(2)
  })

  it('sets no clock beside the wait for the loader’s script (read from src/main.ts): the script is waited for until it comes, and one that fails is no loader', () => {
    // Order 693, M4: what decides is an error the browser reports, and not the time since the start. A real browser is
    // asked by `npm run promises -- --only M4`, which holds the script back for a minute and then lets it go.
    const main = read('src/main.ts')
    expect(main).not.toMatch(/LOADER_MS|Promise\.race/)
    expect(main).toContain("\nconst loading = gated ? import('./loader/index').catch(() => null) : null\n")
    expect(main).toContain('\nconst loader = loading ? await loading : null\n')
    // The two clocks of the script are those of the page's own first frame.
    expect(main.match(/setTimeout\(/g)).toHaveLength(2)
    expect(main).toContain('    requestAnimationFrame(() => setTimeout(resolve, 0))\n    setTimeout(resolve, PAGE_FRAME_MS)\n')
  })
})

describe('no sound before a press', () => {
  const heard = { contexts: 0, sources: 0, suspended: 0, resumed: 0, decoded: 0, fetched: [] as string[] }
  class Node {
    gain = { value: 0, cancelScheduledValues: () => undefined, setValueAtTime: () => undefined, setValueCurveAtTime: () => undefined, linearRampToValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined }
    frequency = this.gain
    Q = this.gain
    playbackRate = this.gain
    buffer: unknown = null
    loop = false
    loopStart = 0
    loopEnd = 0
    type = ''
    onended: (() => void) | null = null
    connect(): void {}
    disconnect(): void {}
    start(): void {
      heard.sources++
    }
    stop(): void {}
  }
  class Context {
    state = 'running'
    currentTime = 0
    destination = new Node()
    constructor() {
      heard.contexts++
    }
    createGain(): Node {
      return new Node()
    }
    createBiquadFilter(): Node {
      return new Node()
    }
    createBufferSource(): Node {
      return new Node()
    }
    decodeAudioData(_data: ArrayBuffer, ok: (b: unknown) => void): Promise<unknown> {
      heard.decoded++
      const b = { duration: 8 }
      ok(b)
      return Promise.resolve(b)
    }
    suspend(): Promise<void> {
      heard.suspended++
      this.state = 'suspended'
      return Promise.resolve()
    }
    resume(): Promise<void> {
      heard.resumed++
      this.state = 'running'
      return Promise.resolve()
    }
    close(): Promise<void> {
      return Promise.resolve()
    }
  }
  const files = ['sfx.m4a', ...SEASONS.flatMap((s) => [`amb-${s}.m4a`, `music-${s}.m4a`])]
  const index: AudioIndex = {
    version: 1,
    bytes: 0,
    files: files.map((file) => ({ file, bytes: 16 })),
    sprites: Object.fromEntries(config.audio.sfx.filter((c) => !c.id.startsWith('amb-')).map((c, i) => [c.id, { file: 'sfx.m4a', start: i, seconds: 0.5, gain: 1 }])),
    loops: Object.fromEntries(SEASONS.flatMap((s) => [`amb-${s}`, `music-${s}`]).map((id) => [id, { file: `${id}.m4a`, loopStart: 0, loopSeconds: 8, gain: 1 }])),
  }

  beforeEach(() => {
    Object.assign(heard, { contexts: 0, sources: 0, suspended: 0, resumed: 0, decoded: 0, fetched: [] })
    vi.stubGlobal('window', { AudioContext: Context, setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id) })
    vi.stubGlobal('fetch', async (url: string) => {
      heard.fetched.push(String(url).split('/').pop()!)
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) }
    })
  })

  it('the context is made and stands, every file of every season is decoded, and nothing is started', async () => {
    const engine = createSoundEngine({ index, baseUrl: 'http://x/audio/', afterFirstPicture: Promise.resolve(), seasons: [...SEASONS] })
    let told = 0
    await engine.warm!(() => told++)
    await settle()
    expect(heard.contexts).toBe(1)
    // The browser of this test lets a context run that is made before a press: it is told to stand.
    expect(heard.suspended).toBe(1)
    expect(heard.resumed).toBe(0)
    expect(heard.sources).toBe(0)
    expect([...heard.fetched].sort()).toEqual([...files].sort())
    expect(heard.decoded).toBe(files.length)
    expect(told).toBe(files.length)
  })

  it('a sound that is waived is cancelled: a request under way is ended, a file that still comes is not decoded, and nothing is fetched or decoded afterwards (Order 680, M4)', async () => {
    // Two files of the sound come, the others hang.
    const hung: { signal: AbortSignal | null; give: () => void }[] = []
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      const file = String(url).split('/').pop()!
      heard.fetched.push(file)
      const answer = { ok: true, arrayBuffer: async () => new ArrayBuffer(16) }
      if (file === 'sfx.m4a' || file === 'amb-winter.m4a') return Promise.resolve(answer)
      return new Promise((resolve, reject) => {
        const signal = init?.signal ?? null
        signal?.addEventListener('abort', () => reject(new Error('ended')))
        hung.push({ signal, give: () => resolve(answer) })
      })
    })
    const engine = createSoundEngine({ index, baseUrl: 'http://x/audio/', afterFirstPicture: Promise.resolve(), seasons: [...SEASONS] })
    let over = false
    void engine.warm!().then(() => (over = true))
    await settle()
    expect(heard.fetched).toHaveLength(files.length)
    expect(heard.decoded).toBe(2)
    expect(over).toBe(false)
    expect(hung).toHaveLength(files.length - 2)
    // Every request can be ended, and none is before the sound is waived.
    expect(hung.every((h) => h.signal !== null && !h.signal.aborted)).toBe(true)
    engine.waive!()
    expect(hung.every((h) => h.signal!.aborted)).toBe(true)
    await settle()
    // What was asked of the engine is over, and nothing more was decoded.
    expect(over).toBe(true)
    expect(heard.decoded).toBe(2)
    // A file that comes all the same is not decoded, and a second word changes nothing.
    for (const h of hung) h.give()
    engine.waive!()
    await settle()
    expect(heard.decoded).toBe(2)
    // A press after the waiver (Order 688, A2): the page is one without sound. Nothing is fetched or decoded, the
    // context that stood is not set going, and there is nothing to hear.
    expect(engine.available()).toBe(false)
    await engine.unlock()
    engine.chime()
    engine.tick()
    await settle()
    expect(heard.fetched).toHaveLength(files.length)
    expect(heard.decoded).toBe(2)
    expect(heard.contexts).toBe(1)
    expect(heard.resumed).toBe(0)
    expect(heard.sources).toBe(0)
  })

  it('a decoder that never answers keeps nobody waiting once the sound is waived: the warming is over, a press is over, and nothing sounds (Order 688, A2)', async () => {
    class Never extends Context {
      override decodeAudioData(): Promise<unknown> {
        heard.decoded++
        return new Promise(() => undefined)
      }
    }
    vi.stubGlobal('window', { AudioContext: Never, setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id) })
    let told = 0
    let done = 0
    const engine = createSoundEngine({ index, baseUrl: 'http://x/audio/', afterFirstPicture: Promise.resolve(), seasons: [...SEASONS], onWaived: () => told++ })
    let over = false
    void engine.warm!(() => done++).then(() => (over = true))
    await settle()
    expect(heard.decoded).toBe(files.length)
    expect(done).toBe(0)
    expect(over).toBe(false)
    engine.waive!()
    await settle()
    // Every file has its answer, that it did not come, and what was asked of the engine is over.
    expect(done).toBe(files.length)
    expect(over).toBe(true)
    expect(told).toBe(1)
    // A second word tells the page nothing more.
    engine.waive!()
    expect(told).toBe(1)
    // The press: it is over at once, and it sets nothing going.
    let pressed = false
    void engine.unlock().then(() => (pressed = true))
    await settle()
    expect(pressed).toBe(true)
    expect(engine.available()).toBe(false)
    expect(heard.resumed).toBe(0)
    expect(heard.sources).toBe(0)
    // The same decoder under an engine that is not waived keeps its warming waiting: the waiver is what ends it.
    const hung = createSoundEngine({ index, baseUrl: 'http://x/audio/', afterFirstPicture: Promise.resolve(), seasons: [...SEASONS] })
    let hungOver = false
    void hung.warm!().then(() => (hungOver = true))
    await settle()
    expect(hungOver).toBe(false)
    expect(hung.available()).toBe(true)
  })

  it('a request that cannot be ended and never answers keeps nobody waiting once the sound is waived (Order 688, A2)', async () => {
    // A browser without the means to end a request, and a server that never answers.
    vi.stubGlobal('AbortController', undefined)
    vi.stubGlobal('fetch', (url: string) => {
      heard.fetched.push(String(url).split('/').pop()!)
      return new Promise(() => undefined)
    })
    const engine = createSoundEngine({ index, baseUrl: 'http://x/audio/', afterFirstPicture: Promise.resolve(), seasons: [...SEASONS] })
    let over = false
    void engine.warm!().then(() => (over = true))
    await settle()
    expect(heard.fetched).toHaveLength(files.length)
    expect(over).toBe(false)
    engine.waive!()
    await settle()
    expect(over).toBe(true)
    expect(heard.decoded).toBe(0)
    expect(heard.fetched).toHaveLength(files.length)
  })

  it('an engine that arrives after the loader gave the sound up asks for nothing, and a later press on the sound is answered by nothing: no request, no context set going, no source (Order 688, A2)', async () => {
    // The script of the sound does not come: the loader gives the sound up and the page opens without it.
    const w = world()
    await load(w, { sound: 'late' })
    for (let i = 0; i < 63; i++) {
      w.p.pass(1000)
      w.look()
    }
    await settle()
    w.look()
    await settle()
    w.look()
    probe(w)
    await settle()
    expect(w.opened.yes).toBe(true)
    // Now it comes. As the page does it (src/app/app.ts): the engine is made and handed to the gate in one turn.
    let told = 0
    const engine = createSoundEngine({ index, baseUrl: 'http://x/audio/', afterFirstPicture: Promise.resolve(), seasons: [...SEASONS], onWaived: () => told++ })
    expect(engine.available()).toBe(true)
    w.pre.gate.sound(engine)
    await settle()
    // The page is told once that it has no sound, and the engine says so itself.
    expect(told).toBe(1)
    expect(engine.available()).toBe(false)
    expect(heard.fetched).toEqual([])
    expect(heard.contexts).toBe(0)
    // The later press, as the page sends it (`setSound`: `unlock`, the level, the chime or the tick), and a season that turns.
    await engine.unlock()
    engine.setMuted(false)
    engine.chime()
    engine.tick()
    engine.setSeason('spring')
    await engine.warm!()
    await settle()
    expect(heard.fetched).toEqual([])
    expect(heard.contexts).toBe(0)
    expect(heard.resumed).toBe(0)
    expect(heard.decoded).toBe(0)
    expect(heard.sources).toBe(0)
    // The page offers no control of a sound it has not, and a press that reaches it all the same asks the engine first.
    const app = read('src/app/app.ts')
    expect(app).toContain('    setSound(on) {\n      if (gone) return\n      soundOn = on\n      if (engine?.available()) {\n        void engine.unlock()\n')
    expect(app).toContain('    if (engine?.available()) void engine.unlock()\n')
    const face = read('src/ui/index.ts')
    expect(face).toContain('    sound.hidden = !state.soundAvailable\n')
    expect(face).toContain('    if (shown && state.soundAvailable && !lost()) bridge.setSound(!state.soundOn)\n')
    // The same engine that no gate has waived asks for its files: the fake is not what keeps it silent.
    createSoundEngine({ index, baseUrl: 'http://x/audio/', afterFirstPicture: Promise.resolve(), seasons: [...SEASONS] })
    await settle()
    expect(heard.fetched.length).toBeGreaterThan(0)
  })

  it('a decoder that is at work when the sound is waived cannot be stopped: what it hands over is not kept, and there is nothing to hear of it (Order 680, M4)', async () => {
    const work: (() => void)[] = []
    class Slow extends Context {
      override decodeAudioData(_data: ArrayBuffer, ok: (b: unknown) => void): Promise<unknown> {
        heard.decoded++
        return new Promise((resolve) => {
          work.push(() => {
            const b = { duration: 8 }
            ok(b)
            resolve(b)
          })
        })
      }
    }
    vi.stubGlobal('window', { AudioContext: Slow, setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id) })
    const engine = createSoundEngine({ index, baseUrl: 'http://x/audio/', afterFirstPicture: Promise.resolve(), seasons: [...SEASONS] })
    let over = false
    void engine.warm!().then(() => (over = true))
    await settle()
    expect(work).toHaveLength(files.length)
    expect(over).toBe(false)
    engine.waive!()
    for (const hand of work) hand()
    await settle()
    expect(over).toBe(true)
    await engine.unlock()
    await settle()
    expect(heard.decoded).toBe(files.length)
    expect(heard.sources).toBe(0)
    // The same engine, not waived, has all of it to hear: the fake is not what keeps it silent.
    const whole = createSoundEngine({ index, baseUrl: 'http://x/audio/', afterFirstPicture: Promise.resolve(), seasons: [...SEASONS] })
    void whole.warm!()
    await settle()
    for (const hand of work.splice(files.length)) hand()
    await settle()
    await whole.unlock()
    await settle()
    expect(heard.sources).toBeGreaterThan(0)
  })

  it('the first press makes no context and decodes nothing: it sets the standing one going', async () => {
    const engine = createSoundEngine({ index, baseUrl: 'http://x/audio/', afterFirstPicture: Promise.resolve(), seasons: [...SEASONS] })
    await engine.warm!()
    await settle()
    const before = { ...heard, fetched: heard.fetched.length }
    await engine.unlock()
    await settle()
    expect(heard.contexts).toBe(1)
    expect(heard.resumed).toBe(1)
    expect(heard.decoded).toBe(before.decoded)
    expect(heard.fetched.length).toBe(before.fetched)
    // And only now is there anything to hear.
    expect(before.sources).toBe(0)
    expect(heard.sources).toBeGreaterThan(0)
  })

  it('a window that comes back into sight before a press does not set it going', async () => {
    const listeners = new Map<string, () => void>()
    const doc = { documentElement: { dataset: {} as Record<string, string> }, visibilityState: 'visible', addEventListener: (type: string, fn: () => void) => listeners.set(type, fn), removeEventListener: () => undefined }
    vi.stubGlobal('document', doc)
    const engine = createSoundEngine({ index, baseUrl: 'http://x/audio/', afterFirstPicture: Promise.resolve(), seasons: [...SEASONS] })
    await engine.warm!()
    await settle()
    doc.visibilityState = 'hidden'
    listeners.get('visibilitychange')?.()
    doc.visibilityState = 'visible'
    listeners.get('visibilitychange')?.()
    await settle()
    expect(heard.resumed).toBe(0)
    expect(heard.sources).toBe(0)
    // The page's mark of its sound is not moved by any of it.
    expect(doc.documentElement.dataset.audio).toBe('none')
    await engine.unlock()
    expect(heard.resumed).toBe(1)
    expect(doc.documentElement.dataset.audio).toBe('started')
  })

  it('no press reaches the page while the loader is up, and the app answers none before its gate is open', () => {
    const app = read('src/app/app.ts')
    // The loss is asked first, as tests/context-lost.test.ts holds it; the gate comes after it and before anything is done.
    expect(app).toMatch(/ {4}if \(gone \|\| playing !== 'live' \|\| !ready\) return false\n(?: {4}\/\/.*\n)* {4}if \(!open\) return false\n {4}const season = /)
    expect(app).toContain('let open = !d.gate')
    const index = read('src/loader/index.ts')
    for (const type of ['keydown', 'pointerdown', 'touchstart', 'click', 'devicemotion']) expect(index).toContain(`'${type}'`)
    expect(index).toContain('page.addEventListener(type, stop, { capture: true, passive: true })')
  })
})

/** Frames of the probe, one by one, until the number is whole. The answer is the frame that made it so. */
async function whole(w: World, seconds = 1 / 60, most = 40): Promise<number> {
  for (let i = 1; i <= most; i++) {
    w.p.pass(seconds * 1000)
    const drawn = w.renderer.rendered
    expect(w.frame(seconds)).toBe(true)
    // The frame is drawn before the loader hears of it: what it answers, it answers to a picture that was drawn.
    expect(w.renderer.rendered).toBe(drawn + 1)
    w.look()
    await settle()
    if (w.p.bar()?.getAttribute('aria-valuenow') === '100') return i
    expect(w.live.yes).toBe(false)
    expect(w.opened.yes).toBe(false)
  }
  return -1
}

describe('the reveal, in frames', () => {
  it('the hundred comes with a drawn frame of the live picture and lets the canvas in under the loader, which stands', async () => {
    const w = world()
    const { p } = w
    await load(w)
    expect(w.live.yes).toBe(false)
    expect(await whole(w)).toBeGreaterThan(0)
    // The canvas is let in. The loader is whole, stands as it stood, and the page is not the visitor's yet.
    expect(w.live.yes).toBe(true)
    expect(w.opened.yes).toBe(false)
    const loader = p.loader()!
    expect(loader.dataset.pre).toBe('on')
    expect(loader.dataset.at).toBe('shown')
    expect(loader.getAttribute('aria-hidden')).toBeNull()
    expect(p.doc.getElementById(ID.step)!.textContent).toBe(stepText('ready'))
    expect(p.doc.getElementById(ID.number)!.textContent).toBe('100')
    expect(p.app.getAttribute('aria-busy')).toBe('true')
    expect(p.ui.inert).toBe(true)
    for (const type of ['keydown', 'pointerdown', 'click', 'touchstart', 'wheel', 'devicemotion']) expect(p.listeningTo(type), type).toBe(1)
    // The frames go on under it: no frame is held back.
    expect(w.pre.gate.idle()).toBe(false)
  })

  it('holds the hundred at least 600 ms at sixty frames a second, and goes with the first frame after them', async () => {
    const w = world()
    const { p } = w
    await load(w)
    expect(await whole(w)).toBeGreaterThan(0)
    const from = p.now()
    let frames = 0
    for (;;) {
      p.pass(1000 / 60)
      expect(w.frame()).toBe(true)
      w.look()
      await settle()
      frames++
      if (p.now() - from >= HOLD_MS && frames >= LIVE_FRAMES) break
      // Before its time the loader stands whole, and nothing of the page is opened.
      expect(w.opened.yes, `frame ${frames}`).toBe(false)
      expect(p.loader()!.dataset.pre, `frame ${frames}`).toBe('on')
      expect(p.bar()!.getAttribute('aria-valuenow')).toBe('100')
      expect(p.ui.inert).toBe(true)
      expect(frames).toBeLessThan(100)
    }
    expect(HOLD_MS).toBeGreaterThanOrEqual(600)
    expect(p.now() - from).toBeGreaterThanOrEqual(HOLD_MS)
    expect(frames).toBeGreaterThanOrEqual(36)
    expect(frames).toBeLessThanOrEqual(37)
    // That frame opens the page: the loader begins to go, and the gate is open.
    expect(w.opened.yes).toBe(true)
    expect(p.loader()!.dataset.pre).toBe('out')
    expect(p.ui.inert).toBe(false)
    // The number was whole in every look from its first hundred on, and never went back.
    expect(w.values).toEqual([...w.values].sort((a, b) => a - b))
    expect(w.values.filter((v) => v === 100).length).toBe(1 + frames)
  })

  it('does not begin to go before a live frame was drawn and shown under it, however long a frame takes', async () => {
    const w = world()
    const { p } = w
    await load(w)
    expect(await whole(w)).toBeGreaterThan(0)
    expect(LIVE_FRAMES).toBeGreaterThanOrEqual(2)
    // One frame of a second: the hold of 600 ms is long over, but this is the first frame drawn with the canvas let in,
    // and it is not on the screen before the next begins.
    p.pass(1000)
    expect(w.frame(1)).toBe(true)
    w.look()
    await settle()
    expect(w.opened.yes).toBe(false)
    expect(p.loader()!.dataset.pre).toBe('on')
    // The frame after it finds that one shown: the loader begins to go.
    p.pass(1000)
    expect(w.frame(1)).toBe(true)
    w.look()
    await settle()
    expect(w.opened.yes).toBe(true)
    expect(p.loader()!.dataset.pre).toBe('out')
  })

  it('stands while no frame is drawn: time alone opens nothing', async () => {
    const w = world()
    const { p } = w
    await load(w)
    expect(await whole(w)).toBeGreaterThan(0)
    // Ten seconds in which the loader looks and the page draws no frame.
    for (let i = 0; i < 10; i++) {
      p.pass(1000)
      w.look()
      await settle()
    }
    expect(w.opened.yes).toBe(false)
    expect(p.loader()!.dataset.pre).toBe('on')
    expect(p.bar()!.getAttribute('aria-valuenow')).toBe('100')
  })

  it('the app lets the canvas in at `live` and gives the page to the visitor at `opened`', () => {
    const app = read('src/app/app.ts')
    expect(app).toContain("keepStill = reveal(canvas, window, () => window.removeEventListener('resize', placeStill), d.gate?.live)")
    expect(app).toMatch(/ {2}void d\.gate\?\.opened\.then\(\(\) => \{\n {4}open = true\n {4}onFrame = null\n {4}tell\(\)\n {2}\}\)\n/)
    // The canvas is not let in by the gate's opening, and the page is not opened by the canvas's coming.
    expect(app).not.toContain('d.gate?.opened)')
    expect(app).not.toMatch(/d\.gate\?\.live\.then/)
    const index = read('src/loader/index.ts')
    // The whole number and the canvas in one step; the loader's going and the gate's opening in another.
    expect(index).toMatch(/ {4}phase = 'shown'\n {4}paint\(true\)\n {4}wholeAt = performance\.now\(\)\n {4}liveFrames = 0\n {4}letIn\(\)\n/)
    expect(index).toMatch(/ {4}if \(at\(\) !== 'shown'\) return\n {4}end\('open'\)\n {4}admit\(\)\n/)
    expect(index).toContain('if (++liveFrames >= LIVE_FRAMES && performance.now() - wholeAt >= HOLD_MS) reveal()')
  })
})

describe('the pages that are not the visitor’s', () => {
  it('the page asks for the loader by itself alone, and only where it is the live page', () => {
    const main = read('src/main.ts')
    expect(main).toContain("const gated = params.mode === 'live' && new URLSearchParams(location.search).get('detail') !== 'first'")
    expect(main).toContain("const loading = gated ? import('./loader/index').catch(() => null) : null")
    // No file of the page takes anything of the loader as it runs, but the one asking above: types alone.
    const takers: string[] = []
    const walk = (dir: string): void => {
      for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const file = `${dir}/${e.name}`
        if (e.isDirectory()) walk(file)
        else if (!file.startsWith('src/loader/') && /\.ts$/.test(file)) {
          for (const m of read(file).matchAll(/^import (type )?[^'"\n]*['"]([^'"]*loader\/[a-z]+)['"]/gm)) if (!m[1] && !m[2]!.endsWith('loader/host')) takers.push(`${file}: ${m[2]}`)
        }
      }
    }
    walk('src')
    expect(takers).toEqual([])
  })

  it('the page of the tool that draws the stored stills is given no loader: it has laid no still, and the loader lives with the still', () => {
    // The whole rule in one line: the live page, not held at its first files, with its still laid.
    expect(read('src/main.ts')).toContain(
      "\nconst gated = params.mode === 'live' && new URLSearchParams(location.search).get('detail') !== 'first' && window.firstStill !== undefined\n",
    )
    // The page lays its still before the app's script runs, and lays none where it is given no table. A visitor's page
    // has its table (tests/first-frame.test.ts holds the page to it), so a visitor is never left without the loader by this.
    const page = read('index.html')
    const none = page.indexOf("if (!T || !box || mode === 'capture') return")
    const laid = page.indexOf('window.firstStill = first', page.indexOf('if (!usual) return'))
    expect(none).toBeGreaterThan(0)
    expect(laid).toBeGreaterThan(none)
    expect(page.indexOf('<script type="module" src="/src/main.ts">')).toBeGreaterThan(laid)
    expect(page).toMatch(/\/\*first:begin\*\/ \{"season":/)
    // Nothing takes the still away before the app does: only the page's own end of it, and a still asked for anew.
    expect(page.match(/delete window\.firstStill/g)).toHaveLength(1)
    // The tool opens two pages on a visitor's address, and gives both no table: what it draws there is kept as the
    // stored first pictures, and the files it holds back there would read to a loader as a server that does not answer.
    const tool = read('tools/poster.mjs')
    expect(tool).toContain('replace(MARKS[0], (_all, begin, end) => `${begin} null ${end}`)')
    expect(tool.match(/await page\.goto\(/g)).toHaveLength(2)
    expect(tool.match(/await withoutTable\(page\)\n/g)).toHaveLength(2)
    // Each of the two is given none after it is made and before it is sent to its address.
    for (const m of tool.matchAll(/await page\.goto\(/g)) {
      const before = tool.slice(0, m.index)
      expect(before.lastIndexOf('await withoutTable(page)\n')).toBeGreaterThan(before.lastIndexOf('.newPage()'))
    }
  })

  it('the capture page, the film and the loop have no gate and no loader', () => {
    const main = read('src/main.ts')
    // The page that captures ends before the app is started with a gate.
    const capture = main.slice(main.indexOf('if (capture) {'), main.indexOf('} else {', main.indexOf('if (capture) {')))
    expect(capture.length).toBeGreaterThan(0)
    expect(capture).not.toMatch(/\bpre\b|loader|gate/)
    for (const dir of ['src/capture', 'src/film']) {
      for (const f of fs.readdirSync(path.join(root, dir))) expect(read(`${dir}/${f}`), `${dir}/${f}`).not.toMatch(/loader\/|\bgate\b/)
    }
    // A film or the loop on the live page is not held back either: its frames are drawn while the loader would idle.
    expect(read('src/loader/index.ts')).not.toMatch(/from '\.\.\/(film|capture)\//)
  })

  it('the loader takes nothing of the page’s script as it runs', () => {
    for (const file of LOADER_FILES.filter((f) => !f.endsWith('/host.ts'))) {
      for (const m of read(file).matchAll(/^import (type )?[^'"\n]*['"]([^'"]+)['"]/gm)) {
        if (m[2]!.startsWith('./')) continue
        expect(m[1], `${file} takes ${m[2]} as it runs`).toBe('type ')
      }
    }
    // What the page tells it of itself is the page's own, and holds nothing that is shown.
    const host = read('src/loader/host.ts')
    expect(host).toMatch(/^import type \{ PageHost \} from '\.\/index'$/m)
    expect(host).not.toMatch(/from '\.\/(look|warm|progress)'/)
  })
})

describe('what the built page must not name', () => {
  it('none of it is in the loader, in any spelling', () => {
    for (const file of LOADER_FILES) expect(read(file), file).not.toMatch(FORBIDDEN)
    expect(CSS).not.toMatch(FORBIDDEN)
  })

  it('the loader adds no dependency, no worker of the browser’s own and no request to another host', () => {
    for (const file of LOADER_FILES) {
      const text = read(file)
      expect(text, file).not.toMatch(/serviceWorker|navigator\.sendBeacon|XMLHttpRequest|WebSocket|EventSource/)
      expect(text, file).not.toMatch(/https?:\/\//)
      for (const m of text.matchAll(/from '([^']+)'/g)) expect(m[1]!.startsWith('.'), `${file} takes ${m[1]}`).toBe(true)
    }
    expect(CSS).not.toMatch(/url\(|@import/)
  })

  it('a page that is built names no more of it than the page before the loader did', () => {
    const dist = path.join(root, 'dist')
    const built = fs.existsSync(path.join(dist, 'assets')) ? fs.readdirSync(path.join(dist, 'assets')).filter((f) => /\.(js|css)$/.test(f)) : []
    // The page's answer to a lost picture keeps one note for the length of a visit (src/app/lost.ts): it is the page's
    // own from before the loader, and the one name of these that the page holds.
    expect(read('src/app/lost.ts')).toMatch(/sessionStorage/)
    for (const file of built) {
      const text = fs.readFileSync(path.join(dist, 'assets', file), 'utf8')
      const found = [...text.matchAll(new RegExp(FORBIDDEN.source, 'gi'))].map((m) => m[0])
      if (/^main-/.test(file)) expect([...new Set(found)], file).toEqual(['sessionStorage'])
      else expect(found, file).toEqual([])
    }
    if (fs.existsSync(path.join(dist, 'index.html'))) expect(fs.readFileSync(path.join(dist, 'index.html'), 'utf8')).not.toMatch(FORBIDDEN)
  })
})
