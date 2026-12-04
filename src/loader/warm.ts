import type { Gfx } from '../core/gl'
import type { Stage } from '../core/stage'

/**
 * The heavy work of the page, in slices, while the loader is up.
 *
 * The stage hands a season that is not on show to the GPU a few steps a frame (src/scene/stage.ts, `give`), and builds
 * it a few steps a frame (`make`). The season the page opens on had neither: its first frame linked every program it
 * drew and sent every picture and buffer, in one piece, and the page's thread stood for as long. Behind the loader
 * nobody sees a frame, so here
 *
 *  - the first frame draws nothing and only notes what it would have drawn (`record`),
 *  - that list is given to the GPU by the stage's own `give`, a step at a time,
 *  - and every turn the stage waits for is one of the page's own tasks, not a frame: the work goes on as fast as the
 *    machine allows, with room for the browser to paint the loader between two slices,
 *  - and no slice is begun before the graphics device is through with the one before it (`stands`). What a slice gives
 *    the device is done there after the slice has ended: a program is compiled and linked, a picture is taken, a mesh
 *    is drawn, and where the browser draws with the processor a whole frame is drawn. The next call that needs an
 *    answer of the device waits for all of it with the page's thread: the longest stand of the script in a load was
 *    such a wait, seconds long, in the first draw after the page's first picture. So a fence is set in the device's
 *    queue behind each slice and looked at between the page's tasks, never waited for. The thread stays free for the
 *    loader meanwhile, and what one call still waits for is its own work alone.
 *
 * The stage's file is not changed for it. Its three members used here are private to it and are reached by name;
 * tests/loader.test.ts holds each of them to the form it has there, and where one is not found the loader falls back
 * to the page's own frames.
 */

/** A thing the renderer draws: a mesh, points or a line of three's. */
export interface Drawn {
  visible: boolean
  children: Drawn[]
  layers: { test(other: unknown): boolean }
  userData: Record<string, unknown>
  isMesh?: boolean
  isPoints?: boolean
  isLine?: boolean
  /** Its list of triangles, where it has one: three counts each change of it (`version`) and sends it again at the next draw. */
  geometry?: { index?: List | null } | null
}

/** A list of triangles, as far as it is asked here. */
interface List {
  version: number
}

/** A list a hand has sent: the mesh it went with, the stage's name for that hand, and which writing of the list it was. */
interface Sent {
  name: string
  mesh: Drawn
  version: number
}

interface Turn {
  waited: number
  frame: number | null
}

type Give = (name: string, meshes: Drawn[], first: unknown[], on: () => boolean, owed: (d: Drawn) => boolean) => Promise<void>

/** The stage's own members the loader works with (src/scene/stage.ts). */
interface Inner {
  give: Give
  turnFor: (season: string) => Promise<Turn>
  drawSample: (...args: unknown[]) => void
  prepare?: (season: string) => Promise<void>
}

interface Renderer {
  render: (scene: Drawn, camera: { layers: unknown }) => void
  initTexture: (texture: unknown) => void
  autoClear: boolean
  /** three's: the programs of what is handed to it, linked aside; over when they are ready. */
  compileAsync?: (...args: unknown[]) => Promise<unknown>
  extensions?: { has(name: string): boolean }
  getContext?: () => unknown
}

/** The queue of the graphics device, as far as the loader looks at it: a fence in it, and whether the device has come to the fence (WebGL 2). */
export interface Queue {
  fenceSync(condition: number, flags: number): unknown
  clientWaitSync(sync: unknown, flags: number, timeout: number): number
  deleteSync(sync: unknown): void
  flush(): void
  readonly SYNC_GPU_COMMANDS_COMPLETE: number
  readonly TIMEOUT_EXPIRED: number
}

/**
 * How long a turn stands for the device at one fence. A device that has not come to a fence by then is not waited for
 * any longer: the work goes on as it did before there were fences, and the next call that needs an answer waits for
 * the rest. Half of what the loader gives a page in which nothing moves (src/loader/index.ts), so that a slow device
 * is never taken for a load that cannot end.
 */
export const FENCE_MS = 30_000

/** A page nobody looks at is given its timers a second apart, and has no loader to keep in motion: its work is not held at a fence. */
const unseen = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden'

const queueOf = (renderer: Renderer): Queue | null => {
  try {
    const gl = renderer.getContext?.() as Partial<Queue> | null | undefined
    const fn = (v: unknown): boolean => typeof v === 'function'
    return gl && fn(gl.fenceSync) && fn(gl.clientWaitSync) && fn(gl.deleteSync) && fn(gl.flush) ? (gl as Queue) : null
  } catch {
    return null
  }
}

/** The browser links programs aside, off the page's thread (src/scene/stage.ts, `give`). */
const LINKS_ASIDE = 'KHR_parallel_shader_compile'

/**
 * What a step of a hand counts for. Asking for a program is little work: the work is the program that comes ready and
 * the mesh that is drawn. A browser that links aside makes its programs while the hand waits for them, and its draws
 * find them made: there each program that comes ready is a step, and a draw counts for less. One that does not link
 * aside waits for each program at the first draw that needs it: there the draw is the step.
 */
export const STEP = { ask: 0.2, link: 1, draw: 1, drawLinked: 0.4, picture: 0.5 } as const

/** The kinds of step a hand takes, in their order: its programs, its pictures, its draws. The loader names the step at work by them. */
export type Kind = 'shaders' | 'textures' | 'draws'

export interface WarmHost {
  /** The season the page opens on. */
  season: string
  /** Into how many kinds of picture a hand draws each mesh: two where the table mirrors the scene, else one. */
  kinds(): number
  /** The pictures of the season the page opens on, as the stage's hand of a season takes them. */
  pictures(): unknown[]
  /** The page has lost its picture: nothing is given a turn any more. */
  lost(): boolean
  /** A hand has done `done` of one; `name` is the stage's name for it, `kind` the kind of step it is at. */
  given(name: string, done: number, kind: Kind): void
  /** The set of `season` is built, or its files did not come. */
  built(season: string, ok: boolean): void
  /** A slice of work was done: for `name`, the stage's name for the set or the hand that asked for the turn, where it gave one. */
  worked(name?: string): void
}

/** The steps of one hand: what it will do, and what it has done. */
export class Plan {
  private done = 0
  private sent = 0
  private ready = 0
  private at: Kind = 'shaders'
  private readonly total: number
  private readonly links: number
  private readonly draw: number
  private readonly seen = new Map<Drawn, number>()

  constructor(
    meshes: readonly Drawn[],
    private readonly pictures: number,
    kinds: number,
    aside = false,
  ) {
    const warm = meshes.filter((d) => typeof d.userData.warm === 'function').length
    this.links = aside ? meshes.length : 0
    this.draw = aside ? STEP.drawLinked : STEP.draw
    // A program asked for and `kinds` draws for each mesh, what some draw of their own, the pictures known at its
    // start, and where the browser links aside a program that comes ready for each mesh.
    const sum = meshes.length * STEP.ask + this.links * STEP.link + (warm + meshes.length * kinds) * this.draw + pictures * STEP.picture
    this.total = sum > 0 ? sum : 1
  }

  /** The stage asks whether a mesh is still owed before each step of it, and once more between its steps, which is no step. */
  asked(d: Drawn): void {
    const n = (this.seen.get(d) ?? 0) + 1
    this.seen.set(d, n)
    const between = typeof d.userData.warm === 'function' ? 3 : 2
    if (n === 1) this.done += STEP.ask
    else if (n !== between) {
      this.done += this.draw
      // What a mesh draws of its own comes before the pictures, with the programs it links; the draws of the meshes come last.
      if (n > between) this.at = 'draws'
    }
  }

  /** The programs of a mesh came ready, linked aside. */
  linked(): void {
    if (this.ready++ < this.links) this.done += STEP.link
  }

  /** A picture went to the GPU. The hand may send more than it knew of at its start (what its meshes name): those count for nothing. */
  picture(): void {
    if (this.sent++ < this.pictures) this.done += STEP.picture
    if (this.at === 'shaders') this.at = 'textures'
  }

  /** The kind of step the hand is at. */
  get kind(): Kind {
    return this.at
  }

  get fraction(): number {
    return Math.min(1, this.done / this.total)
  }
}

export class Warm {
  /** Whether the stage is as this file takes it to be. Where it is not, nothing is hooked and the page draws as it did. */
  readonly able: boolean
  private readonly inner: Inner
  private readonly renderer: Renderer
  private readonly own: { give?: Give; turnFor?: Inner['turnFor']; drawSample?: Inner['drawSample']; prepare?: Inner['prepare']; initTexture?: Renderer['initTexture']; compileAsync?: Renderer['compileAsync'] } = {}
  private readonly waiting: (() => void)[] = []
  private readonly channel: MessageChannel | null
  private plan: { name: string; steps: Plan } | null = null
  /** The device's queue, where the browser has fences. */
  private queue: Queue | null
  /** Something was given to the device since the last fence. */
  private gave = false
  /** The fence the turn that is due stands at, and since when. */
  private fence: { sync: unknown; at: number } | null = null
  /** How long turns have stood at fences, in all. That time is the device's: no turn counts it as its own wait. */
  private stood = 0
  /** The lists of triangles the hands have sent. */
  private readonly lists = new Map<List, Sent>()
  private draws = 0
  private hooked = false
  /** What the first frame would have drawn, once it has been noted. */
  private sight: Drawn[] | null = null
  private noted: (() => void) | null = null
  private drew: (() => void) | null = null
  /** Over when the first frame has noted what it shows. */
  readonly recorded: Promise<void>
  /** Over when the frame after it, the page's first picture, is drawn. */
  readonly pictured: Promise<void>

  constructor(
    gfx: Gfx,
    private readonly stage: Stage,
    private readonly host: WarmHost,
  ) {
    this.inner = stage as unknown as Inner
    this.renderer = gfx.renderer as unknown as Renderer
    this.queue = queueOf(this.renderer)
    this.channel = typeof MessageChannel === 'function' ? new MessageChannel() : null
    this.recorded = new Promise((resolve) => (this.noted = resolve))
    this.pictured = new Promise((resolve) => (this.drew = resolve))
    const fn = (v: unknown): boolean => typeof v === 'function'
    this.able = this.channel !== null && fn(this.inner.give) && fn(this.inner.turnFor) && fn(this.inner.drawSample) && fn(this.renderer.render) && fn(this.renderer.initTexture)
    if (this.channel) this.channel.port1.onmessage = () => this.next()
  }

  /** One task of the page's own, for one who waits: the next message, and one a message. */
  turn(name?: string): Promise<Turn> {
    return new Promise((resolve) => {
      const from = performance.now()
      const stood = this.stood
      this.waiting.push(() => {
        // A page that lost its picture gives no turn: what waits for one waits for good, as with the stage's own.
        if (this.host.lost()) return
        this.host.worked(name)
        // What a turn stood for the device is not its wait: a making spends a share of its wait in one slice
        // (src/scene/steps.ts), and seconds at a fence would make that slice a stand of its own.
        resolve({ waited: Math.max(0, performance.now() - from - (this.stood - stood)), frame: null })
      })
      if (this.waiting.length === 1) this.post()
    })
  }

  private post(): void {
    if (this.channel) this.channel.port2.postMessage(0)
    else setTimeout(() => this.next(), 0)
  }

  private next(): void {
    if (this.stands()) return
    this.waiting.shift()?.()
    if (this.waiting.length) this.post()
  }

  /**
   * Whether the turn that is due stands for the graphics device. Where the device was given something since the last
   * fence, a fence is set behind it and sent; the turn is given once the device has come to the fence. The fence is
   * looked at and never waited for: one look a task, as a browser allows, the first with the page's next task and the
   * others by its timers, which a browser spaces some milliseconds apart by itself once they follow one another.
   */
  private stands(): boolean {
    const q = this.queue
    if (!q || !this.hooked) return false
    const now = performance.now()
    if (!this.fence) {
      if (!this.gave) return false
      this.gave = false
      if (unseen()) return false
      try {
        const sync = q.fenceSync(q.SYNC_GPU_COMMANDS_COMPLETE, 0)
        if (!sync) return false
        q.flush()
        this.fence = { sync, at: now }
      } catch {
        // A device that sets no fence is asked for none again.
        this.queue = null
        return false
      }
      this.post()
      return true
    }
    let through = true
    try {
      through = q.clientWaitSync(this.fence.sync, 0, 0) !== q.TIMEOUT_EXPIRED
    } catch {
      this.queue = null
    }
    if (!through && now - this.fence.at < FENCE_MS && !this.host.lost() && !unseen()) {
      setTimeout(() => this.next(), 0)
      return true
    }
    this.clear(now)
    return false
  }

  /** The fence is taken out of the device's queue. */
  private clear(now = performance.now()): void {
    const fence = this.fence
    if (!fence) return
    this.fence = null
    this.stood += now - fence.at
    try {
      this.queue?.deleteSync(fence.sync)
    } catch {
      // A device that has lost its queue has lost the fence with it.
    }
  }

  /** The seasons' sets are watched as they are built. This needs nothing of the stage but its public `prepare`. */
  watch(): void {
    const prepare = this.stage.prepare
    if (typeof prepare !== 'function' || this.own.prepare) return
    this.own.prepare = prepare
    const seen = new Set<string>()
    this.stage.prepare = (season: string): Promise<void> => {
      const p = prepare.call(this.stage, season)
      if (!seen.has(season)) {
        seen.add(season)
        p.then(
          () => this.host.built(season, true),
          () => this.host.built(season, false),
        )
      }
      return p
    }
  }

  /** Takes the stage's turns, its hands and its first frame. */
  hook(): boolean {
    if (!this.able || this.hooked) return this.hooked
    this.hooked = true
    const { inner, renderer, stage } = this
    const give = inner.give
    const draw = inner.drawSample
    const init = renderer.initTexture
    this.own.give = give
    this.own.turnFor = inner.turnFor
    this.own.drawSample = draw
    this.own.initTexture = init

    inner.turnFor = (name) => this.turn(name)

    const aside = (): boolean => {
      try {
        return renderer.extensions?.has(LINKS_ASIDE) === true
      } catch {
        return false
      }
    }

    inner.give = (name, meshes, first, on, owed) => {
      const steps = new Plan(meshes, first.length, this.host.kinds(), aside())
      const plan = { name, steps }
      this.plan = plan
      const tell = (): void => this.host.given(name, steps.fraction, steps.kind)
      const asked = (d: Drawn): boolean => {
        steps.asked(d)
        tell()
        const is = owed(d)
        // The step that follows draws it, and its list goes with that draw as it is written now.
        if (is) this.note(name, d)
        // And the device is given it: the turn after this slice stands until the device is through with it.
        if (is) this.gave = true
        return is
      }
      const over = (): void => {
        if (this.plan === plan) this.plan = null
        this.host.given(name, 1, steps.kind)
      }
      return give.call(stage, name, meshes, first, on, asked).then(over, (e: unknown) => {
        over()
        throw e
      })
    }

    renderer.initTexture = (texture) => {
      this.gave = true
      const plan = this.plan
      if (plan) {
        plan.steps.picture()
        this.host.given(plan.name, plan.steps.fraction, plan.steps.kind)
      }
      return init.call(renderer, texture)
    }

    // A program that comes ready is a step of the hand that asked for it, for as long as that hand is at work. The
    // hand waits for all of them at once (src/scene/stage.ts): without this the number would stand through that wait.
    const link = renderer.compileAsync
    if (typeof link === 'function') {
      this.own.compileAsync = link
      renderer.compileAsync = (...args: unknown[]) => {
        const made = link.apply(renderer, args)
        const plan = this.plan
        if (plan) {
          void Promise.resolve(made).then(
            () => {
              if (this.plan !== plan) return
              plan.steps.linked()
              this.host.given(plan.name, plan.steps.fraction, plan.steps.kind)
            },
            () => undefined,
          )
        }
        return made
      }
    }

    inner.drawSample = (...args: unknown[]) => {
      this.draws++
      // The first frame of a page that paints (no sample of a still): noted, not drawn.
      if (this.draws === 1 && args[2] === null) {
        let seen: Set<Drawn> | null = new Set<Drawn>()
        try {
          this.record(() => draw.apply(stage, args), seen)
        } catch {
          // What could not be noted is drawn by the next frame, as it always was.
          seen = null
        }
        this.sight = seen ? [...seen] : []
        this.noted?.()
        return
      }
      // A frame that is drawn: the device is given all of it, and where it draws with the processor it is at it for seconds.
      this.gave = true
      draw.apply(stage, args)
      if (this.draws === 2) this.drew?.()
    }
    return true
  }

  /** Runs a frame of the stage with nothing drawn: each pass says what it would have drawn, by the rules the renderer keeps. */
  private record(frame: () => void, seen: Set<Drawn>): void {
    const { renderer } = this
    const real = renderer.render
    const clears = renderer.autoClear
    const walk = (o: Drawn, camera: { layers: unknown }): void => {
      if (!o.visible) return
      if ((o.isMesh || o.isPoints || o.isLine) && o.layers.test(camera.layers)) seen.add(o)
      for (const child of o.children) walk(child, camera)
    }
    renderer.render = (scene, camera) => walk(scene, camera)
    try {
      frame()
    } catch (e) {
      // The frame sets this for its own passes and gives it back at its end, which it did not reach.
      renderer.autoClear = clears
      throw e
    } finally {
      renderer.render = real
    }
  }

  /**
   * Gives what the first frame noted to the GPU, by the stage's own hand, under the name of the season the page opens
   * on. Over when the hand is; what fails here is left to the frame that follows, which makes what it draws.
   */
  async giveSight(): Promise<void> {
    const meshes = this.sight
    if (!this.hooked || !meshes || !meshes.length) return
    try {
      await this.inner.give(
        this.host.season,
        meshes,
        this.host.pictures(),
        () => !this.host.lost(),
        () => true,
      )
    } catch {
      // The frame makes the rest.
    }
  }

  private note(name: string, d: Drawn): void {
    const list = d.geometry?.index
    // Once the stage is given back nothing of it is kept here.
    if (!this.hooked || !list || typeof list.version !== 'number') return
    const was = this.lists.get(list)
    if (was) was.version = list.version
    else this.lists.set(list, { name, mesh: d, version: list.version })
  }

  /**
   * What the hands gave whose list of triangles has been written anew since, by the name of its hand: one mesh for each
   * list, which is all the renderer needs to send it.
   *
   * The governor judges the page once everything is made, and the seasons were made at the level the page began at.
   * Where it takes another, every mesh that has lighter lists for the lower levels takes its list of that level
   * (src/core/models.ts), and the renderer sends a list again at the next draw of its mesh. For the season on show that
   * is the next frame, behind the loader. For the others it was the frame that first showed them, in the middle of the
   * first shake into each: all the lists of a season at once, some megabytes, where the page before the loader sent none.
   */
  stale(): Map<string, Drawn[]> {
    const by = new Map<string, Drawn[]>()
    for (const [list, sent] of this.lists) {
      if (list.version === sent.version) continue
      const of = by.get(sent.name)
      if (of) of.push(sent.mesh)
      else by.set(sent.name, [sent.mesh])
    }
    return by
  }

  /**
   * Gives those again, by the stage's own hand and under the name each was given by, a step a turn: every list is in
   * the GPU's hands as it is written now before the page is opened. `told` hears how far it is, of one. What fails here
   * is left to the frame that shows it, which sends what it draws, as it always did.
   */
  async settle(told: (done: number) => void): Promise<void> {
    const give = this.own.give
    if (!this.hooked || !give) return
    const by = this.stale()
    let all = 0
    for (const meshes of by.values()) all += meshes.length
    let before = 0
    for (const [name, meshes] of by) {
      if (this.host.lost()) return
      const steps = new Plan(meshes, 0, this.host.kinds())
      const asked = (d: Drawn): boolean => {
        steps.asked(d)
        this.note(name, d)
        this.gave = true
        told((before + meshes.length * steps.fraction) / all)
        return true
      }
      try {
        await give.call(this.stage, name, meshes, [], () => !this.host.lost(), asked)
      } catch {
        // The frame sends the rest.
      }
      before += meshes.length
      told(before / all)
    }
  }

  /** The stage and the renderer as they were. Turns that are waited for are still given: what works aside ends in its own time. */
  unhook(): void {
    const { inner, renderer, own } = this
    // The stage's own members are its prototype's: taking ours off the stage gives them back.
    const mine = inner as unknown as Record<string, unknown>
    if (own.prepare) delete mine.prepare
    own.prepare = undefined
    if (!this.hooked) return
    this.hooked = false
    // A turn that stands at a fence is given at the next look: the loader has gone, and nothing is held for it.
    this.clear()
    this.gave = false
    delete mine.give
    delete mine.turnFor
    delete mine.drawSample
    if (own.initTexture) renderer.initTexture = own.initTexture
    if (own.compileAsync) renderer.compileAsync = own.compileAsync
    this.plan = null
    this.lists.clear()
  }
}
