import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { ANSWER_MS, ContextWatch, LATE, LOAD_MS, MARK, MEMORY, SOON_MS, STEP_MS, WAIT_MS, bornThenLost, drewBefore, type LossPage } from '../src/app/lost'
import { reader } from '../src/app/mark'
import { LiveSession, type LiveSim } from '../src/app/session'
import { config } from '../src/config'
import { copy } from '../src/copy'
import { CSS as PRE_CSS, ID as LOADER_ID, SAYS_CSS } from '../src/loader/look'
import { barSeconds } from '../src/film/timeline'
import { partChange, seasonDrawn, seasonShown } from '../src/shake/change'
import { showCannot } from '../src/ui/cannot'

/**
 * The page's answer to a WebGL context that the browser takes away (src/app/lost.ts), with a canvas, a card, a clock,
 * a memory and an address that the test holds in its hands. The same cases are driven in a browser, on the built page,
 * by `npm run lostcontext` (tools/lostcontext.mjs), which takes the context with the WEBGL_lose_context extension.
 */

const LINK_STATUS = 0x8b82
const COMPLETION_STATUS_KHR = 0x91b1

interface Opts {
  address?: string
  hidden?: boolean
  /** When the page last loaded itself after a loss, in ms before now. */
  loadedAgo?: number
  /** A browser that gives a page no memory: every read and every write throws. */
  sealed?: boolean
  /** A memory that can be read and not written. */
  full?: boolean
  /** A browser that does not make the load: the call throws. */
  held?: boolean
  /** What the tab's entry of the history holds as its state when the page begins. Left out, nothing: null. */
  state?: unknown
  /** A browser that does not let the entry be written: the call throws. */
  fixed?: boolean
  season?: string
  /** The app is not there yet when the context goes. */
  late?: boolean
  /** What the app does when the watch tells it that the page stays as it stands. */
  says?: () => void
  /** What the browser says of the network (navigator.onLine): `false` is no network. Left out, it says that it is on one. */
  net?: unknown
  /** A browser that has fetch: the test holds each request, and answers it, refuses it or leaves it. Left out, the page has none. */
  fetch?: boolean
  /** A fetch that throws where it is called. */
  broken?: boolean
  /** A canvas that cannot be asked for its context: the call throws. */
  shut?: boolean
}

/** A request the page made: of which address, how, and what the test makes of it. */
interface Ask {
  address: string
  how: RequestInit
  answer: (what?: unknown) => void
  refuse: (why?: unknown) => void
  ended: boolean
}

/** A browser that has no navigator.onLine at all. */
const UNSAID = Symbol('unsaid')

function page(o: Opts = {}) {
  const heard: Record<string, ((e: Event) => void)[]> = {}
  const shown: (() => void)[] = []
  /** Every timer the page set, in the order it set them: one it cleared is marked, and so is one the test let run out. */
  const waits: { over: () => void; ms: number; cleared?: boolean; ran?: boolean }[] = []
  const asks: Ask[] = []
  const loads: string[] = []
  /** The loads of the address as it is, each with the address it was made at. */
  const reloads: string[] = []
  const reached: string[] = []
  const memory: Record<string, string> = {}
  const clock = { now: 1_700_000_000_000 }
  const told = { stood: 0, cannot: 0 }
  /** The mark of a load as it read at the moment each load was asked for. */
  const marked: (string | undefined)[] = []
  /** The state of the tab's entry as it read at the moment each load was asked for: the record of the load is in it. */
  const records: unknown[] = []
  /** The tab's entry of the history: its state. Its address is the page's (`location.href`), written with it. */
  const entry: { state: unknown } = { state: 'state' in o ? o.state : null }
  /** What listens for the network at the window, each with whether it listens once. */
  const nets: { heard: () => void; once: boolean }[] = []
  /** What listens at the window for the page to be shown. */
  const cached: ((e: { persisted?: boolean }) => void)[] = []
  const nav: { onLine?: unknown } = {}
  if (!('net' in o)) nav.onLine = true
  else if (o.net !== UNSAID) nav.onLine = o.net
  if (o.loadedAgo !== undefined) memory[MEMORY] = String(clock.now - o.loadedAgo)

  // As a browser has it: the calls live on the prototype and are listed with the object.
  const card: Record<string, unknown> = Object.create({
    drawArrays: () => void reached.push('drawArrays'),
    useProgram: () => void reached.push('useProgram'),
    deleteTexture: () => void reached.push('deleteTexture'),
    getError: () => (reached.push('getError'), 0),
    isContextLost: () => (reached.push('isContextLost'), false),
    getProgramParameter: () => (reached.push('getProgramParameter'), false),
  })
  card.drawingBufferWidth = 300
  const gl = card as unknown as WebGL2RenderingContext

  const canvas = {
    addEventListener: (type: string, fn: (e: Event) => void): void => void (heard[type] ??= []).push(fn),
    getContext: (): WebGL2RenderingContext => {
      if (o.shut) throw new Error('shut')
      return gl
    },
  }
  const doc = {
    visibilityState: (o.hidden ? 'hidden' : 'visible') as DocumentVisibilityState,
    addEventListener: (_type: string, fn: () => void): void => void shown.push(fn),
  }
  const store = {
    getItem: (key: string): string | null => {
      if (o.sealed) throw new Error('no storage')
      return memory[key] ?? null
    },
    setItem: (key: string, value: string): void => {
      if (o.sealed || o.full) throw new Error('no storage')
      memory[key] = value
    },
    removeItem: (key: string): void => {
      if (o.sealed) throw new Error('no storage')
      delete memory[key]
    },
  }
  const href = o.address ?? 'https://globe.test/?quality=low&season=winter'
  // The page loads the entry it stands in (Order 693, M5). A load at the address the page began with is kept in
  // `reloads`, one at an address the page wrote into the entry right before it in `loads`.
  const location = {
    href,
    reload: (): void => {
      if (o.held) throw new Error('no load')
      marked.push(memory[MEMORY])
      records.push(entry.state)
      if (location.href === href) reloads.push(href)
      else loads.push(location.href)
    },
  }
  const win: LossPage = {
    location,
    history: {
      get state(): unknown {
        return entry.state
      },
      // As a browser does it: the entry keeps a copy of what it is given, and the address with it.
      replaceState: (state: unknown, _unused: string, to?: string | URL | null): void => {
        if (o.fixed) throw new Error('no entry')
        entry.state = structuredClone(state)
        if (to != null) location.href = String(to)
      },
    },
    sessionStorage: store,
    document: doc as unknown as LossPage['document'],
    navigator: nav,
    addEventListener: (type: string, heard: (e: { persisted?: boolean }) => void, how?: { once?: boolean }): void => {
      if (type === 'online') nets.push({ heard: () => heard({}), once: how?.once === true })
      else if (type === 'pageshow') cached.push(heard)
    },
    setTimeout: (over: () => void, ms: number): number => waits.push({ over, ms }),
    clearTimeout: (timer: number): void => {
      const wait = waits[timer - 1]
      if (wait) wait.cleared = true
    },
  }
  if (o.fetch)
    win.fetch = (address: string, how: RequestInit): PromiseLike<unknown> => {
      if (o.broken) throw new TypeError('no fetch')
      return new Promise((answer, refuse) => {
        const ask: Ask = { address, how, answer: (what) => ((ask.ended = true), answer(what)), refuse: (why) => ((ask.ended = true), refuse(why)), ended: false }
        asks.push(ask)
      })
    }
  const watch = new ContextWatch(canvas as unknown as HTMLCanvasElement, win, () => clock.now)
  const answer = {
    stand: (): string => {
      told.stood++
      return o.season ?? 'spring'
    },
    cannot: (): void => {
      told.cannot++
      o.says?.()
    },
  }
  if (!o.late) watch.answerWith(answer)

  /** An event as the browser hands it to the canvas: each listener in the order it was added, until one says that no other hears it. */
  const fire = (type: string): { kept: boolean } => {
    let kept = false
    let on = true
    const e = { preventDefault: (): void => void (kept = true), stopImmediatePropagation: (): void => void (on = false) }
    for (const fn of heard[type] ?? []) if (on) fn(e as unknown as Event)
    return { kept }
  }
  const show = (state: DocumentVisibilityState): void => {
    doc.visibilityState = state
    for (const fn of shown) fn()
  }
  /** The network is back: the browser says so, and tells whoever listens at the window; one that listens once is told once. */
  const online = (): void => {
    nav.onLine = true
    for (const l of nets.splice(0)) {
      if (!l.once) nets.push(l)
      l.heard()
    }
  }
  /** The browser shows the page: out of its cache of pages (`persisted`), or as every page is shown once. */
  const back = (persisted = true): void => {
    for (const fn of cached) fn({ persisted })
  }
  return { back, watch, answer, win, canvas, gl, fire, show, waits, asks, loads, reloads, reached, memory, clock, told, marked, records, entry, nets, nav, online, lose: () => fire('webglcontextlost'), giveBack: () => fire('webglcontextrestored') }
}

describe('a page whose WebGL context is taken away', () => {
  it('waits 4 s for its context and takes a second loss within 120 s of its own load for the last', () => {
    expect(WAIT_MS).toBe(4000)
    expect(SOON_MS).toBe(120_000)
  })

  it('writes, right before its one load, a record with the time into the state of the entry it stands in, keeps what that state held, and neither reads nor writes the window’s name; a load that is not made leaves the entry, the address and the memory as they were (Order 693, M5; the test holds the entry, no page is loaded)', () => {
    expect(MARK).toBe('globe:again')
    expect(LOAD_MS).toBe(10_000)
    for (const state of [null, undefined, 'a word', 7, { kept: 'by the page' }, { kept: 1, [MARK]: 5 }]) {
      const p = page({ state })
      // The window's name is another page's to set: the page neither reads nor writes it.
      const names: string[] = []
      Object.defineProperty(p.win, 'name', { get: () => (names.push('read'), 'again:set by another page'), set: () => void names.push('written') })
      p.lose()
      expect(p.entry.state).toEqual(state)
      expect(p.records).toEqual([])
      p.giveBack()
      expect(p.loads).toEqual([THERE])
      const kept = state !== null && typeof state === 'object' ? state : {}
      expect(p.records).toEqual([{ ...kept, [MARK]: p.clock.now }])
      expect(p.marked).toEqual([String(p.clock.now)])
      expect(p.win.location.href).toBe(THERE)
      expect(names).toEqual([])
      // The load is given LOAD_MS to begin. The wait that was begun at the loss is counted still, and brings nothing.
      expect(counted(p)).toEqual([WAIT_MS, LOAD_MS])
      // No load was made, whatever stood in its way: the page stays with its words, and nothing of the try is left.
      for (const o of [{ held: true }, { fixed: true }, { full: true }] as Opts[]) {
        const q = page({ state, ...o })
        q.lose()
        q.giveBack()
        expect([q.loads, q.reloads], JSON.stringify(o)).toEqual([[], []])
        expect(q.told.cannot, JSON.stringify(o)).toBe(1)
        expect(q.entry.state, JSON.stringify(o)).toEqual(state)
        expect(q.win.location.href, JSON.stringify(o)).toBe(HERE)
        expect(q.memory[MEMORY], JSON.stringify(o)).toBeUndefined()
        // No time is given to a load that was not made. The wait that was begun at the loss runs out, and brings nothing.
        expect(counted(q), JSON.stringify(o)).toEqual([WAIT_MS])
        over(q, WAIT_MS)
        expect([q.loads, q.reloads, q.told.cannot, counted(q)], JSON.stringify(o)).toEqual([[], [], 1, []])
        expect(q.entry.state, JSON.stringify(o)).toEqual(state)
      }
    }
    // The page's first script reads the record at the place the build writes its reader to (tests/loader.test.ts).
    const first = readFileSync('index.html', 'utf8')
    expect(first).toContain('/*again:mark*/')
    expect(first).not.toMatch(/window\.name/)
    expect(readFileSync('src/app/lost.ts', 'utf8')).not.toMatch(/\.name\b/)
  })

  it('a loss and then a restore: it stands at once, asks for its context back, and loads once at the season of the still when the context is back', () => {
    const p = page()
    const lost = p.lose()
    expect(lost.kept).toBe(true)
    expect(p.watch.lost).toBe(true)
    expect(p.told).toEqual({ stood: 1, cannot: 0 })
    expect(p.loads).toEqual([])
    expect(p.waits.map((w) => w.ms)).toEqual([WAIT_MS])
    p.giveBack()
    expect(p.loads).toEqual(['https://globe.test/?quality=low&season=spring'])
    expect(p.memory[MEMORY]).toBe(String(p.clock.now))
    // Nothing that follows loads it a second time.
    p.waits[0]!.over()
    p.giveBack()
    p.lose()
    p.show('visible')
    expect(p.loads).toHaveLength(1)
    expect(p.told).toEqual({ stood: 1, cannot: 0 })
  })

  it('a loss with no restore: it loads once by itself when the wait is over, and not before', () => {
    const p = page({ address: 'https://globe.test/', season: 'fall' })
    p.lose()
    expect(p.loads).toEqual([])
    expect(p.waits.map((w) => w.ms)).toEqual([WAIT_MS])
    p.waits[0]!.over()
    expect(p.loads).toEqual(['https://globe.test/?season=fall'])
    expect(p.memory[MEMORY]).toBe(String(p.clock.now))
    p.giveBack()
    expect(p.loads).toHaveLength(1)
    expect(p.told.cannot).toBe(0)
  })

  it('a second loss soon after such a load: no load and no wait, the context is not asked back, and the page says that the globe stopped drawing', () => {
    for (const ago of [0, 1500, SOON_MS - 1]) {
      const p = page({ loadedAgo: ago })
      const lost = p.lose()
      expect(lost.kept, String(ago)).toBe(false)
      expect(p.told, String(ago)).toEqual({ stood: 1, cannot: 1 })
      expect(p.waits, String(ago)).toEqual([])
      // Not when a browser gives the context back all the same, not when the tab comes back, not at a third loss.
      p.giveBack()
      p.show('hidden')
      p.show('visible')
      p.lose()
      expect(p.loads, String(ago)).toEqual([])
      expect(p.told, String(ago)).toEqual({ stood: 1, cannot: 1 })
      expect(p.memory[MEMORY], String(ago)).toBe(String(p.clock.now - ago))
    }
  })

  it('a loss long after such a load is answered as the first was', () => {
    const p = page({ loadedAgo: SOON_MS })
    expect(p.lose().kept).toBe(true)
    expect(p.told).toEqual({ stood: 1, cannot: 0 })
    p.clock.now += WAIT_MS
    p.waits[0]!.over()
    expect(p.loads).toHaveLength(1)
    expect(p.memory[MEMORY]).toBe(String(p.clock.now))
  })

  it('a memory that reads as no time at all counts as soon: the page does not load on what it cannot read', () => {
    const p = page()
    p.memory[MEMORY] = 'yesterday'
    expect(p.lose().kept).toBe(false)
    expect(p.loads).toEqual([])
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
  })

  it('a page that cannot keep the memory of its load makes none: it could not tell the next loss from the first', () => {
    const p = page({ full: true })
    expect(p.lose().kept).toBe(true)
    expect(p.told).toEqual({ stood: 1, cannot: 0 })
    p.giveBack()
    expect([p.loads, p.reloads]).toEqual([[], []])
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    p.waits[0]!.over()
    p.giveBack()
    expect([p.loads, p.reloads]).toEqual([[], []])
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
  })

  it('a memory that cannot be read: the page stays with the words at the loss, asks for no context, waits for nothing and loads nothing', () => {
    const p = page({ sealed: true })
    expect(p.lose().kept).toBe(false)
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    expect(p.waits).toEqual([])
    p.giveBack()
    p.show('hidden')
    p.show('visible')
    p.lose()
    expect([p.loads, p.reloads]).toEqual([[], []])
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
  })

  it('the mark is read again right before the load: a load made between the loss and that moment keeps the page, with the words', () => {
    // By the wait, by a context given back, and by a tab that was hidden for long and is shown again.
    const ways: [string, (p: ReturnType<typeof page>) => void][] = [
      ['wait', (p) => p.waits[0]!.over()],
      ['back', (p) => void p.giveBack()],
      ['shown', (p) => (p.show('hidden'), p.giveBack(), (p.memory[MEMORY] = String(p.clock.now)), p.show('visible'))],
    ]
    for (const [name, move] of ways) {
      const p = page()
      expect(p.lose().kept, name).toBe(true)
      expect(p.told, name).toEqual({ stood: 1, cannot: 0 })
      p.clock.now += 3000
      p.memory[MEMORY] = String(p.clock.now - 1000)
      move(p)
      expect([p.loads, p.reloads], name).toEqual([[], []])
      expect(p.told, name).toEqual({ stood: 1, cannot: 1 })
      // The mark is the other load's: this page wrote none.
      expect(Number(p.memory[MEMORY]), name).toBeLessThanOrEqual(p.clock.now)
      expect(p.memory[MEMORY], name).not.toBe(String(p.clock.now + 1))
    }
    // An old mark at the loss and an old mark at the load: the load is made, and the mark is this load's.
    const old = page({ loadedAgo: SOON_MS + 5 })
    old.lose()
    old.clock.now += WAIT_MS
    old.waits[0]!.over()
    expect(old.loads).toHaveLength(1)
    expect(old.memory[MEMORY]).toBe(String(old.clock.now))
  })

  it('a mark later than the clock keeps the page: at the loss, and at the load', () => {
    for (const ahead of [1, 60_000, SOON_MS * 10]) {
      const p = page({ loadedAgo: -ahead })
      expect(p.lose().kept, String(ahead)).toBe(false)
      expect(p.told, String(ahead)).toEqual({ stood: 1, cannot: 1 })
      expect([p.loads, p.reloads, p.waits], String(ahead)).toEqual([[], [], []])
      const q = page()
      q.lose()
      q.memory[MEMORY] = String(q.clock.now + ahead)
      q.giveBack()
      expect([q.loads, q.reloads], String(ahead)).toEqual([[], []])
      expect(q.told, String(ahead)).toEqual({ stood: 1, cannot: 1 })
    }
  })

  it('an address that names the season of the still already is loaded again as it is, with or without a fragment: going to it would load nothing', () => {
    for (const address of ['https://globe.test/?quality=low&season=spring', 'https://globe.test/?quality=low&season=spring#review', 'https://globe.test/?season=spring#', 'https://globe.test/show/?season=spring&mode=loop#a?b=c']) {
      const p = page({ address })
      p.lose()
      p.giveBack()
      expect([p.loads, p.reloads], address).toEqual([[], [address]])
      expect(p.memory[MEMORY], address).toBe(String(p.clock.now))
      expect(p.told, address).toEqual({ stood: 1, cannot: 0 })
      p.waits[0]!.over()
      p.giveBack()
      expect(p.reloads, address).toHaveLength(1)
    }
  })

  it('an address of another season, or of none, is replaced by the address of the still\'s season, which keeps all else of it and its fragment', () => {
    const cases: [string, string][] = [
      ['https://globe.test/?quality=low&season=winter', 'https://globe.test/?quality=low&season=spring'],
      ['https://globe.test/?quality=low&season=winter#review', 'https://globe.test/?quality=low&season=spring#review'],
      ['https://globe.test/#review', 'https://globe.test/?season=spring#review'],
      ['https://globe.test/?mode=loop', 'https://globe.test/?mode=loop&season=spring'],
      ['https://globe.test/?season=monsoon&quality=medium', 'https://globe.test/?season=spring&quality=medium'],
    ]
    for (const [address, to] of cases) {
      const p = page({ address })
      p.lose()
      p.waits[0]!.over()
      expect([p.loads, p.reloads], address).toEqual([[to], []])
    }
  })

  it('a load that the browser does not make leaves the page with the words, whichever way it was asked for', () => {
    for (const address of ['https://globe.test/?season=spring#review', 'https://globe.test/?season=winter']) {
      const p = page({ address, held: true })
      p.lose()
      expect(p.told, address).toEqual({ stood: 1, cannot: 0 })
      p.giveBack()
      expect([p.loads, p.reloads], address).toEqual([[], []])
      expect(p.told, address).toEqual({ stood: 1, cannot: 1 })
      // Once: nothing that follows asks again or says it again.
      p.waits[0]!.over()
      p.giveBack()
      p.show('visible')
      expect(p.told, address).toEqual({ stood: 1, cannot: 1 })
    }
  })

  it('a hidden tab stands on its still and loads nothing: at once when it is shown with its context back', () => {
    const p = page({ hidden: true })
    expect(p.lose().kept).toBe(true)
    expect(p.told.stood).toBe(1)
    expect(p.waits).toEqual([])
    p.giveBack()
    expect(p.loads).toEqual([])
    p.show('visible')
    expect(p.loads).toHaveLength(1)
  })

  it('a hidden tab that is shown without its context waits from then, and a wait that ran out while it was hidden does not count', () => {
    const late = page({ hidden: true })
    late.lose()
    late.show('visible')
    expect(late.loads).toEqual([])
    expect(late.waits.map((w) => w.ms)).toEqual([WAIT_MS])
    late.waits[0]!.over()
    expect(late.loads).toHaveLength(1)

    const away = page()
    away.lose()
    away.show('hidden')
    away.waits[0]!.over()
    expect(away.loads).toEqual([])
    away.show('visible')
    expect(away.loads).toEqual([])
    expect(away.waits.map((w) => w.ms)).toEqual([WAIT_MS, WAIT_MS])
    away.waits[1]!.over()
    expect(away.loads).toHaveLength(1)
  })

  it('nothing reaches the card from the loss on, whoever calls and whenever', () => {
    const p = page()
    p.gl.drawArrays(0, 0, 3)
    expect(p.gl.isContextLost()).toBe(false)
    expect(p.reached).toEqual(['drawArrays', 'isContextLost'])
    p.reached.length = 0
    p.lose()
    p.gl.drawArrays(0, 0, 3)
    p.gl.useProgram(null)
    p.gl.deleteTexture(null)
    expect(p.gl.getError()).toBeNull()
    expect(p.gl.isContextLost()).toBe(true)
    // three asks every 10 ms whether a program it links aside is done, for as long as it is not.
    expect(p.gl.getProgramParameter({} as WebGLProgram, COMPLETION_STATUS_KHR)).toBe(true)
    // And reads a link that failed as `false`: what a lost context answers is no failure, and writes no line.
    expect(p.gl.getProgramParameter({} as WebGLProgram, LINK_STATUS)).toBeNull()
    expect(p.reached).toEqual([])
    expect(p.gl.drawingBufferWidth).toBe(300)
  })

  it('is heard first and alone: a listener added to the canvas after it, as the renderer adds its own, hears neither the loss nor the return', () => {
    const p = page()
    const others: string[] = []
    p.canvas.addEventListener('webglcontextlost', () => void others.push('lost'))
    p.canvas.addEventListener('webglcontextrestored', () => void others.push('restored'))
    p.lose()
    p.giveBack()
    expect(others).toEqual([])
    expect(p.loads).toHaveLength(1)
  })

  it('a loss before the app is there is kept, quiet, and answered when the app is', () => {
    const p = page({ late: true })
    expect(p.lose().kept).toBe(true)
    p.gl.drawArrays(0, 0, 3)
    expect(p.reached).toEqual([])
    expect(p.told.stood).toBe(0)
    expect(p.waits).toEqual([])
    p.watch.answerWith(p.answer)
    expect(p.told).toEqual({ stood: 1, cannot: 0 })
    expect(p.waits.map((w) => w.ms)).toEqual([WAIT_MS])
    p.waits[0]!.over()
    expect(p.loads).toEqual(['https://globe.test/?quality=low&season=spring'])
  })
})

/**
 * A loss with the network gone: a laptop that wakes before its network is back, a phone long in the background. A load
 * there would be answered by the browser with a page of its own, and the globe, its still and its controls would be
 * gone. The page makes none: it stays as it does at a second loss, with its words at once, since no wait brings a load
 * there. When the browser says that the network is back the wait is run as at a first loss, whole, and the one load
 * comes after it: a network that has just come back is given that long to settle.
 */
describe('a page whose WebGL context is taken away while the network is gone', () => {
  it('a first loss with the network gone: the words at once and no wait, no load is made and no mark is written, and the page stays on the still of the season as drawn', () => {
    const p = page({ net: false, season: 'fall' })
    // The loss itself is answered as any first loss: the page stands on its still and asks for its context back.
    expect(p.lose().kept).toBe(true)
    // No wait brings a load where there is no network: the words are said in the same step, and nothing is waited for.
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    expect(p.waits).toEqual([])
    expect([p.loads, p.reloads]).toEqual([[], []])
    expect(p.memory[MEMORY]).toBeUndefined()
    // It stays while the network is gone, whatever follows: the context back, the tab hidden and shown, another loss.
    p.giveBack()
    p.show('hidden')
    p.show('visible')
    p.lose()
    expect([p.loads, p.reloads]).toEqual([[], []])
    expect(p.memory[MEMORY]).toBeUndefined()
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    expect(p.waits).toEqual([])
    // One listener for the network, heard once.
    expect(p.nets.map((l) => l.once)).toEqual([true])
  })

  it('a hidden tab that loses its context with the network gone says its words when it is shown, and waits for nothing', () => {
    const p = page({ net: false, hidden: true })
    p.lose()
    expect(p.told).toEqual({ stood: 1, cannot: 0 })
    expect(p.nets).toEqual([])
    p.show('visible')
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    expect(p.waits).toEqual([])
    expect(p.nets.map((l) => l.once)).toEqual([true])
    expect([p.loads, p.reloads]).toEqual([[], []])
  })

  it('a context that is given back while the network is gone: no load either, whether the network went before the loss or after it', () => {
    const before = page({ net: false })
    before.lose()
    before.giveBack()
    const after = page()
    after.lose()
    after.nav.onLine = false
    after.giveBack()
    // The network that went after the loss: the wait of the loss was begun, and its end changes nothing.
    expect([before.waits.length, after.waits.length]).toEqual([0, 1])
    for (const p of [before, after]) {
      expect([p.loads, p.reloads]).toEqual([[], []])
      expect(p.memory[MEMORY]).toBeUndefined()
      expect(p.told).toEqual({ stood: 1, cannot: 1 })
      p.waits[0]?.over()
      expect([p.loads, p.reloads]).toEqual([[], []])
      expect(p.told).toEqual({ stood: 1, cannot: 1 })
      expect(p.nets.map((l) => l.once)).toEqual([true])
    }
  })

  it('the network comes back: the wait of a first loss, then the one load, by the usual way, to the season of the still, with the mark written before it, and nothing loads it a second time', () => {
    for (const [address, to] of [
      ['https://globe.test/?quality=low&season=winter#review', 'https://globe.test/?quality=low&season=fall#review'],
      ['https://globe.test/?season=fall#review', null],
    ] as const) {
      const p = page({ net: false, season: 'fall', address })
      p.lose()
      // It listens for the network once, and only from here.
      expect(p.nets.map((l) => l.once), address).toEqual([true])
      expect([p.loads, p.reloads], address).toEqual([[], []])
      p.clock.now += 300_000
      p.online()
      // No load when the browser says so: the wait is begun, and a network that has just come back has that long to settle.
      expect(p.waits.map((w) => w.ms), address).toEqual([WAIT_MS])
      expect([p.loads, p.reloads], address).toEqual([[], []])
      expect(p.memory[MEMORY], address).toBeUndefined()
      p.clock.now += WAIT_MS
      p.waits[0]!.over()
      expect([p.loads, p.reloads], address).toEqual(to === null ? [[], [address]] : [[to], []])
      expect(p.memory[MEMORY], address).toBe(String(p.clock.now))
      expect(p.marked, address).toEqual([String(p.clock.now)])
      // The words were said once, and nothing that follows loads the page again.
      p.online()
      p.giveBack()
      p.show('hidden')
      p.show('visible')
      p.lose()
      p.waits[0]!.over()
      expect(p.loads.length + p.reloads.length, address).toBe(1)
      expect(p.told, address).toEqual({ stood: 1, cannot: 1 })
      expect(p.nets, address).toEqual([])
      // No timer was set but the wait and the time the load is given to begin (Order 693, M5).
      expect(p.waits.map((w) => w.ms), address).toEqual([WAIT_MS, LOAD_MS])
    }
  })

  it('the wait after the network is back is run whole: a context that was given back before it, or is given back while it runs, does not cut it short', () => {
    const before = page({ net: false })
    before.lose()
    before.giveBack()
    before.online()
    const during = page({ net: false })
    during.lose()
    during.online()
    during.giveBack()
    for (const p of [before, during]) {
      expect(p.waits.map((w) => w.ms)).toEqual([WAIT_MS])
      expect([p.loads, p.reloads]).toEqual([[], []])
      expect(p.memory[MEMORY]).toBeUndefined()
      p.waits[0]!.over()
      expect(p.loads).toEqual(['https://globe.test/?quality=low&season=spring'])
      expect(p.told).toEqual({ stood: 1, cannot: 1 })
    }
  })

  it('a wait that was begun before the network went is not the wait after it is back: its end brings no load', () => {
    const p = page()
    p.lose()
    p.nav.onLine = false
    p.giveBack()
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    p.online()
    expect(p.waits.map((w) => w.ms)).toEqual([WAIT_MS, WAIT_MS])
    // The wait of the loss runs out a moment after the network is back.
    p.waits[0]!.over()
    expect([p.loads, p.reloads]).toEqual([[], []])
    expect(p.memory[MEMORY]).toBeUndefined()
    p.waits[1]!.over()
    expect(p.loads).toEqual(['https://globe.test/?quality=low&season=spring'])
    p.waits[0]!.over()
    p.waits[1]!.over()
    expect(p.loads).toHaveLength(1)
  })

  it('the network comes back to a hidden tab: the rule of a hidden tab holds, the wait is begun when the tab is shown and the load is made after it', () => {
    const p = page({ net: false })
    p.lose()
    p.giveBack()
    p.show('hidden')
    p.online()
    expect([p.loads, p.reloads]).toEqual([[], []])
    expect(p.memory[MEMORY]).toBeUndefined()
    expect(p.waits).toEqual([])
    p.show('visible')
    expect(p.waits.map((w) => w.ms)).toEqual([WAIT_MS])
    expect([p.loads, p.reloads]).toEqual([[], []])
    p.waits[0]!.over()
    expect(p.loads).toEqual(['https://globe.test/?quality=low&season=spring'])
    expect(p.marked).toEqual([String(p.clock.now)])
    p.show('hidden')
    p.show('visible')
    expect(p.loads).toHaveLength(1)
    // A tab that is hidden while that wait runs: the wait does not count, and is run again when the tab is shown.
    const q = page({ net: false })
    q.lose()
    q.online()
    q.show('hidden')
    q.waits[0]!.over()
    expect(q.loads).toEqual([])
    q.show('visible')
    expect(q.waits).toHaveLength(2)
    q.waits[1]!.over()
    expect(q.loads).toHaveLength(1)
  })

  it('a browser that does not say whether it is on a network is taken to be on one: onLine missing, or no boolean, loads as before', () => {
    for (const net of [UNSAID, undefined, null, 0, '', 'false', 'offline', true]) {
      const back = page({ net })
      back.lose()
      back.giveBack()
      const none = page({ net })
      none.lose()
      none.waits[0]!.over()
      for (const p of [back, none]) {
        expect(p.loads, String(net)).toEqual(['https://globe.test/?quality=low&season=spring'])
        expect(p.marked, String(net)).toEqual([String(p.clock.now)])
        expect(p.told, String(net)).toEqual({ stood: 1, cannot: 0 })
        expect(p.nets, String(net)).toEqual([])
        expect(p.waits.map((w) => w.ms), String(net)).toEqual([WAIT_MS, LOAD_MS])
      }
    }
    expect('onLine' in page({ net: UNSAID }).nav).toBe(false)
  })

  it('only a page that stays for the network listens for it: a second loss soon after a load and a memory that cannot be read stay for good, and a load made since the loss keeps the page when the network is back', () => {
    const soon = page({ net: false, loadedAgo: 30_000 })
    soon.lose()
    const sealed = page({ net: false, sealed: true })
    sealed.lose()
    for (const p of [soon, sealed]) {
      expect(p.told).toEqual({ stood: 1, cannot: 1 })
      expect(p.nets).toEqual([])
      p.online()
      p.giveBack()
      p.show('visible')
      expect([p.loads, p.reloads]).toEqual([[], []])
      expect(p.told).toEqual({ stood: 1, cannot: 1 })
      expect(p.waits).toEqual([])
    }
    // The mark is read again right before the load, after the wait: a load made since the loss is as recent as any.
    const since = page({ net: false })
    since.lose()
    expect(since.nets.map((l) => l.once)).toEqual([true])
    since.memory[MEMORY] = String(since.clock.now)
    since.online()
    since.waits[0]!.over()
    since.giveBack()
    since.show('visible')
    expect([since.loads, since.reloads]).toEqual([[], []])
    expect(since.told).toEqual({ stood: 1, cannot: 1 })
    expect(since.nets).toEqual([])
    since.online()
    expect(since.waits).toHaveLength(1)
  })

  it('a load that the browser does not make when the network is back leaves the page as it stays: the words are said once', () => {
    const p = page({ net: false, held: true })
    p.lose()
    p.giveBack()
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    p.online()
    p.waits[0]!.over()
    expect([p.loads, p.reloads]).toEqual([[], []])
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    // The network that goes again before the tab is shown: the page stays, says nothing twice, and listens once more.
    const q = page({ net: false })
    q.lose()
    q.giveBack()
    q.show('hidden')
    q.online()
    q.nav.onLine = false
    q.show('visible')
    expect([q.loads, q.reloads]).toEqual([[], []])
    expect(q.told).toEqual({ stood: 1, cannot: 1 })
    expect(q.nets.map((l) => l.once)).toEqual([true])
    expect(q.waits).toEqual([])
    q.online()
    expect(q.loads).toEqual([])
    q.waits[0]!.over()
    expect(q.loads).toHaveLength(1)
    // The network that goes again while the wait runs: no load at its end, the words once, one listener again.
    const r = page({ net: false })
    r.lose()
    r.online()
    r.nav.onLine = false
    r.waits[0]!.over()
    expect([r.loads, r.reloads]).toEqual([[], []])
    expect(r.told).toEqual({ stood: 1, cannot: 1 })
    expect(r.nets.map((l) => l.once)).toEqual([true])
    r.online()
    r.waits[1]!.over()
    expect(r.loads).toHaveLength(1)
    expect(r.told).toEqual({ stood: 1, cannot: 1 })
  })
})

/**
 * A browser may say that it is on a network where nothing answers: weak data in a tunnel, Wi-Fi with no uplink, a
 * network that wants a sign-in first, names that are not resolved. A load made there is answered by the browser with
 * a page of its own. So right before its one load, and only there, the page asks for its own address, once, and makes
 * the load when anything at all answers. Where nothing does within `ANSWER_MS`, it stays as it does with the network
 * gone and asks again: when the browser says that the network is back, when the tab is shown again, and every
 * `STEP_MS` while it is shown.
 */

type Page = ReturnType<typeof page>
const HERE = 'https://globe.test/?quality=low&season=winter'
const THERE = 'https://globe.test/?quality=low&season=spring'
/** A turn of the event loop: what a request brought has been heard by then. */
const turn = (): Promise<void> => new Promise((done) => setTimeout(done, 0))
/** The timers the page counts now, in the order it set them: set, not cleared, not run out. */
const counted = (p: Page): number[] => p.waits.filter((w) => !w.cleared && !w.ran).map((w) => w.ms)
/** The first timer of that length that is counted now runs out. */
const over = (p: Page, ms: number): void => {
  const wait = p.waits.find((w) => !w.cleared && !w.ran && w.ms === ms)
  if (!wait) throw new Error(`no timer of ${ms} ms is counted`)
  wait.ran = true
  wait.over()
}
/** The requests that are in the air: made, not answered, not refused and not given up. */
const inAir = (p: Page): number => p.asks.filter((a) => !a.ended && a.how.signal?.aborted !== true).length
/** A page with fetch that lost its context and, where it is shown, ran its wait without one: it has come to its one load. */
const asking = (o: Opts = {}): Page => {
  const p = page({ fetch: true, ...o })
  p.lose()
  if (counted(p).includes(WAIT_MS)) over(p, WAIT_MS)
  return p
}

describe('a page that asks for its own address right before its one load', () => {
  it('gives the request 4 s and asks again every 15 s', () => {
    expect(ANSWER_MS).toBe(4000)
    expect(STEP_MS).toBe(15_000)
  })

  it.each([
    ['a page', { status: 200, type: 'basic' }],
    ['a page that is not there', { status: 404, type: 'basic' }],
    ['a server in trouble', { status: 503, type: 'basic' }],
    ['a redirect, which is not followed', { status: 0, type: 'opaqueredirect' }],
  ])('an answer makes one load and writes the mark, whatever it is: %s', async (_what, answer) => {
    const p = asking()
    // One request of the page's own address, before any mark and any load, and its 4 s are counted.
    expect(p.asks.map((a) => a.address)).toEqual([HERE])
    expect(p.asks[0].how).toMatchObject({ cache: 'no-store', redirect: 'manual', credentials: 'same-origin' })
    expect(p.asks[0].how.signal).toBeInstanceOf(AbortSignal)
    expect(counted(p)).toEqual([ANSWER_MS])
    expect([p.loads, p.reloads, p.memory[MEMORY], p.told.cannot]).toEqual([[], [], undefined, 0])
    p.asks[0].answer(answer)
    await turn()
    expect([p.loads, p.reloads, p.marked, p.told.cannot]).toEqual([[THERE], [], [String(p.clock.now)], 0])
    // Nothing is counted from here but the time the load is given to begin, and nothing asks or loads a second time.
    expect(counted(p)).toEqual([LOAD_MS])
    p.giveBack()
    p.show('hidden')
    p.show('visible')
    await turn()
    expect([p.asks.length, p.loads.length, p.nets.length, counted(p)]).toEqual([1, 1, 0, [LOAD_MS]])
  })

  it('a context that is given back brings the request at once, and the end of the wait while it is in the air asks nothing more', async () => {
    const p = page({ fetch: true })
    p.lose()
    p.giveBack()
    expect([p.asks.length, counted(p), p.loads, p.memory[MEMORY]]).toEqual([1, [WAIT_MS, ANSWER_MS], [], undefined])
    over(p, WAIT_MS)
    expect([p.asks.length, counted(p), p.loads]).toEqual([1, [ANSWER_MS], []])
    p.asks[0].answer({ status: 200 })
    await turn()
    expect([p.loads, p.marked, p.told.cannot, counted(p)]).toEqual([[THERE], [String(p.clock.now)], 0, [LOAD_MS]])
  })

  it('an address that names the season of the still already is asked for as it is and loaded again as it is', async () => {
    const p = asking({ address: THERE })
    expect(p.asks.map((a) => a.address)).toEqual([THERE])
    p.asks[0].answer({ status: 200 })
    await turn()
    expect([p.loads, p.reloads, p.marked]).toEqual([[], [THERE], [String(p.clock.now)]])
  })

  it('a request that is refused stays with the words, writes no mark and makes no load', async () => {
    const p = asking()
    p.asks[0].refuse(new TypeError('Failed to fetch'))
    await turn()
    expect([p.told, p.loads, p.reloads, p.memory[MEMORY], p.marked]).toEqual([{ stood: 1, cannot: 1 }, [], [], undefined, []])
    // It listens for the network, once, and counts one step.
    expect(p.nets.map((n) => n.once)).toEqual([true])
    expect(counted(p)).toEqual([STEP_MS])
  })

  it('a request that is not answered within 4 s is given up: the words, no mark, no load, and what it brings later is not heard', async () => {
    const p = asking()
    expect(p.asks[0].how.signal?.aborted).toBe(false)
    over(p, ANSWER_MS)
    expect(p.asks[0].how.signal?.aborted).toBe(true)
    expect([p.told, p.loads, p.reloads, p.memory[MEMORY]]).toEqual([{ stood: 1, cannot: 1 }, [], [], undefined])
    expect(p.nets.map((n) => n.once)).toEqual([true])
    expect(counted(p)).toEqual([STEP_MS])
    // An answer that comes after all is too late, and so is the browser's refusal of a request that was given up.
    p.asks[0].answer({ status: 200 })
    await turn()
    expect([p.told.cannot, p.loads, p.reloads, p.memory[MEMORY], counted(p), p.asks.length]).toEqual([1, [], [], undefined, [STEP_MS], 1])
    const q = asking()
    over(q, ANSWER_MS)
    q.asks[0].refuse(new DOMException('The request was given up.', 'AbortError'))
    await turn()
    expect([q.told.cannot, q.loads, q.memory[MEMORY], counted(q), q.nets.length, q.asks.length]).toEqual([1, [], undefined, [STEP_MS], 1, 1])
  })

  it('the 15 s step asks again, one timer at a fixed step, and an answer then loads once', async () => {
    const p = asking()
    p.asks[0].refuse()
    await turn()
    over(p, STEP_MS)
    // The next step is counted from this one, not from the end of the request, and the request has its 4 s.
    expect([p.asks.length, counted(p)]).toEqual([2, [STEP_MS, ANSWER_MS]])
    p.asks[1].refuse()
    await turn()
    expect(counted(p)).toEqual([STEP_MS])
    over(p, STEP_MS)
    expect([p.asks.length, counted(p)]).toEqual([3, [STEP_MS, ANSWER_MS]])
    p.asks[2].answer({ status: 200 })
    await turn()
    // One load, the mark before it, the words said once, the step cleared at the answer, one listener all the while.
    expect([p.loads, p.reloads, p.marked, p.told.cannot]).toEqual([[THERE], [], [String(p.clock.now)], 1])
    expect([counted(p), p.nets.length]).toEqual([[LOAD_MS], 1])
    expect(p.asks.map((a) => a.address)).toEqual([HERE, HERE, HERE])
    expect(p.waits.filter((w) => w.ms === STEP_MS).length).toBe(3)
  })

  it('the browser says that the network is back: the wait as at a first loss, then the page asks again, and an answer loads once', async () => {
    const p = asking()
    p.asks[0].refuse()
    await turn()
    p.online()
    // The step is cleared, the wait runs, and nothing is asked before its end.
    expect([counted(p), p.asks.length, p.nets.length]).toEqual([[WAIT_MS], 1, 0])
    over(p, WAIT_MS)
    expect([p.asks.length, counted(p)]).toEqual([2, [ANSWER_MS]])
    p.asks[1].answer({ status: 200 })
    await turn()
    expect([p.loads, p.marked, p.told.cannot, counted(p), p.nets.length]).toEqual([[THERE], [String(p.clock.now)], 1, [LOAD_MS], 0])
  })

  it('the tab is shown again: the page asks again at once, and an answer loads once', async () => {
    const p = asking()
    p.asks[0].refuse()
    await turn()
    // No step is counted while the tab is hidden, and nothing is asked there.
    p.show('hidden')
    expect([counted(p), p.asks.length]).toEqual([[], 1])
    p.show('visible')
    expect([p.asks.length, counted(p)]).toEqual([2, [STEP_MS, ANSWER_MS]])
    p.asks[1].answer({ status: 200 })
    await turn()
    expect([p.loads, p.marked, p.told.cannot, counted(p)]).toEqual([[THERE], [String(p.clock.now)], 1, [LOAD_MS]])
  })

  it('never more than one request is in the air: a step and a tab shown again while one is there ask nothing, and the network coming back gives it up before the next is made', async () => {
    const p = asking()
    expect(inAir(p)).toBe(1)
    p.asks[0].refuse()
    await turn()
    expect(inAir(p)).toBe(0)
    p.show('hidden')
    p.show('visible')
    expect([p.asks.length, inAir(p)]).toEqual([2, 1])
    // Two more reasons to ask while that one is in the air: the step, and the tab shown once more.
    over(p, STEP_MS)
    p.show('hidden')
    p.show('visible')
    expect([p.asks.length, inAir(p)]).toEqual([2, 1])
    // The network comes back while it is in the air: the request is given up, and the next is made at the end of the wait.
    p.online()
    expect([p.asks.length, inAir(p), p.asks[1].how.signal?.aborted, counted(p)]).toEqual([2, 0, true, [WAIT_MS]])
    over(p, WAIT_MS)
    expect([p.asks.length, inAir(p)]).toEqual([3, 1])
    // What the request that was given up brings is not heard.
    p.asks[1].answer({ status: 200 })
    await turn()
    expect([p.loads, p.reloads, p.memory[MEMORY]]).toEqual([[], [], undefined])
    p.asks[2].answer({ status: 200 })
    await turn()
    expect([p.loads, p.marked.length, p.told.cannot, inAir(p)]).toEqual([[THERE], 1, 1, 0])
  })

  it('a hidden tab asks nothing: not at the loss, not at a step, and an answer that comes while the tab is hidden loads nothing until it is shown', async () => {
    // Lost while hidden: no wait runs and nothing is asked. Shown: the wait, then the request.
    const p = asking({ hidden: true })
    expect([p.asks.length, counted(p)]).toEqual([0, []])
    p.show('visible')
    expect([p.asks.length, counted(p)]).toEqual([0, [WAIT_MS]])
    over(p, WAIT_MS)
    expect(p.asks.length).toBe(1)
    // Hidden while the request is in the air: its answer makes no load and writes no mark.
    p.show('hidden')
    p.asks[0].answer({ status: 200 })
    await turn()
    expect([p.loads, p.reloads, p.memory[MEMORY], p.told.cannot, counted(p)]).toEqual([[], [], undefined, 0, []])
    // Shown: it comes this way again, asks, and loads at the answer.
    p.show('visible')
    expect(p.asks.length).toBe(2)
    p.asks[1].answer({ status: 200 })
    await turn()
    expect([p.loads, p.marked.length, p.told.cannot]).toEqual([[THERE], 1, 0])

    // A request that ends without an answer while the tab is hidden: the words, and no step until the tab is shown.
    const q = asking()
    q.show('hidden')
    q.asks[0].refuse()
    await turn()
    expect([q.told.cannot, counted(q), q.asks.length]).toEqual([1, [], 1])
    q.show('visible')
    expect([q.asks.length, counted(q)]).toEqual([2, [STEP_MS, ANSWER_MS]])

    // A step that was counted when the tab is hidden is cleared, and none is counted there.
    const r = asking()
    r.asks[0].refuse()
    await turn()
    const step = r.waits.find((w) => w.ms === STEP_MS)
    r.show('hidden')
    expect([step?.cleared, counted(r), r.asks.length]).toEqual([true, [], 1])
  })

  it('a second loss within 120 s of a load makes no request and no load, and neither does a page that cannot read its memory', () => {
    for (const o of [{ loadedAgo: SOON_MS - 1 }, { loadedAgo: 1000 }, { sealed: true }] as Opts[]) {
      const p = asking(o)
      p.giveBack()
      p.show('hidden')
      p.show('visible')
      p.online()
      expect([p.asks.length, p.loads, p.reloads, p.told.cannot, p.nets.length, p.waits.length]).toEqual([0, [], [], 1, 0, 0])
    }
    // A load that is 120 s old is not soon: the loss is a first one, and the page asks.
    expect(asking({ loadedAgo: SOON_MS }).asks.length).toBe(1)
  })

  it('with the network gone nothing is asked: when it is back the wait runs, then the page asks, and an answer loads once', async () => {
    const p = page({ fetch: true, net: false })
    p.lose()
    expect([p.told.cannot, p.asks.length, counted(p), p.nets.length]).toEqual([1, 0, [], 1])
    p.online()
    expect([p.asks.length, counted(p)]).toEqual([0, [WAIT_MS]])
    over(p, WAIT_MS)
    expect(p.asks.length).toBe(1)
    p.asks[0].answer({ status: 200 })
    await turn()
    expect([p.loads, p.marked.length, p.told.cannot, p.nets.length]).toEqual([[THERE], 1, 1, 0])

    // A page that got no answer, and whose browser then says that the network is gone: the step asks nothing and no other
    // is counted. It waits for the network with the one listener it has.
    const q = asking()
    q.asks[0].refuse()
    await turn()
    q.nav.onLine = false
    over(q, STEP_MS)
    expect([q.asks.length, counted(q), q.nets.length, q.told.cannot]).toEqual([1, [], 1, 1])
    q.online()
    over(q, WAIT_MS)
    expect([q.asks.length, q.nets.length]).toEqual([2, 0])
  })

  it('a page with no fetch, and one whose address is not asked for over a network, loads as before: at once, the mark written', () => {
    const p = page()
    p.lose()
    over(p, WAIT_MS)
    expect([p.loads, p.marked.length, counted(p)]).toEqual([[THERE], 1, [LOAD_MS]])
    const q = asking({ address: 'file:///globe/index.html?quality=low&season=winter' })
    expect([q.asks.length, q.loads, q.marked.length, counted(q)]).toEqual([0, ['file:///globe/index.html?quality=low&season=spring'], 1, [LOAD_MS]])
  })

  it('a browser that cannot end a request it made is asked nothing: its page loads as before, so that no two requests are ever in the air', () => {
    vi.stubGlobal('AbortController', undefined)
    try {
      const p = asking()
      expect([p.asks.length, p.loads, p.marked.length, counted(p)]).toEqual([0, [THERE], 1, [LOAD_MS]])
    } finally {
      vi.unstubAllGlobals()
    }
    expect(asking().asks.length).toBe(1)
  })

  it('a fetch that throws where it is called is no answer', () => {
    const p = asking({ broken: true })
    expect([p.told.cannot, p.loads, p.reloads, p.memory[MEMORY], counted(p), p.nets.length]).toEqual([1, [], [], undefined, [STEP_MS], 1])
  })

  it('after an answer the load is made as before: one that cannot be made, and a mark that cannot be written, leave the words, and nothing more is asked', async () => {
    for (const o of [{ held: true }, { full: true }] as Opts[]) {
      const p = asking(o)
      p.asks[0].answer({ status: 200 })
      await turn()
      expect([p.told.cannot, p.loads, p.reloads, counted(p), p.nets.length]).toEqual([1, [], [], [], 0])
      p.show('hidden')
      p.show('visible')
      expect(p.asks.length).toBe(1)
    }
  })

  it('a page that loses no context asks nothing, counts nothing and listens for no network', () => {
    const p = page({ fetch: true })
    p.show('hidden')
    p.show('visible')
    p.giveBack()
    expect([p.asks.length, p.waits.length, p.nets.length]).toEqual([0, 0, 0])
    // The request is written in one place.
    expect(readFileSync('src/app/lost.ts', 'utf8').match(/\.fetch\(/g)?.length).toBe(1)
  })
})

/**
 * The words of a page that stays on its still. The notice is written by the page's own code (src/ui/cannot.ts) on a
 * document that the test holds. Which words it is given is one line in the app's answer to the watch (src/app/app.ts)
 * and one line where the page is given no context at all (src/main.ts): both are read here as they are written.
 */
describe('the words of a page that stays on its still', () => {
  const CANNOT = 'This browser cannot draw the globe. Please open it in a current Chrome, Safari, Firefox or Edge.'
  const LOST = 'The globe stopped drawing. Reload the page to try again.'
  const app = readFileSync('src/app/app.ts', 'utf8')
  const main = readFileSync('src/main.ts', 'utf8')

  class Part {
    kids: (Part | string)[] = []
    textContent = ''
    className = ''
    style = { cssText: '' }
    attrs: Record<string, string> = {}
    setAttribute(name: string, value: string): void {
      this.attrs[name] = value
    }
    append(...parts: (Part | string)[]): void {
      this.kids.push(...parts)
    }
    replaceChildren(...parts: (Part | string)[]): void {
      this.kids = parts
    }
  }
  const read = (p: Part | string): string => (typeof p === 'string' ? p : p.kids.length ? p.kids.map(read).join('') : p.textContent)

  /** All that a visitor reads in the interface once the notice is written over the controls. */
  const notice = (words?: 'cannot' | 'lost'): string => {
    const dataset: Record<string, string> = {}
    vi.stubGlobal('document', { createElement: () => new Part(), documentElement: { dataset } })
    const ui = new Part()
    ui.append('Shake', 'Sound')
    try {
      const line = showCannot(ui as unknown as HTMLElement, words) as unknown as Part
      // In either words it is the same line: the one thing in the interface, a status, and the page marked.
      expect([ui.kids, line.attrs, dataset]).toEqual([[line], { role: 'status' }, { cannot: '1' }])
    } finally {
      vi.unstubAllGlobals()
    }
    return read(ui)
  }

  /** The app's answer when the watch tells it that the page stays. */
  const stays = (): string => {
    expect(app.match(/showCannot\(/g)).toHaveLength(1)
    expect(app).toMatch(/ {4}cannot\(\): void \{\n {6}if \(!ui\) return\n(?: {6}\/\/.*\n)* {6}showCannot\(ui, 'lost', face\?\.dispose\(true\) \?\? null\)\n {4}\},\n/)
    return notice('lost')
  }

  /** The page's answer when it is given no WebGL2 context at all: the words go by the memory; main throws on for a capture page alone. */
  const refused = (p: ReturnType<typeof page>): string => {
    expect(main.match(/showCannot\(/g)).toHaveLength(2)
    expect(main).toMatch(
      / {4}const before = !capture && drewBefore\(\)\n {4}if \(before && !window\.firstStill\) window\.stillOf\?\.\(params\.season\)\n(?: {4}\/\/.*\n)* {4}const stopped = before \|\| \(!capture && !\(e instanceof NoContext\) && bornThenLost\(canvas\)\)\n(?: {4}\/\/.*\n)* {4}if \(!capture && ui\) showCannot\(ui, stopped \? 'lost' : 'cannot'\)\n(?: {4}\/\/.*\n)* {4}if \(capture\) throw e\n {4}return null\n/,
    )
    // A page that is given no WebGL2 has the error of a canvas without a context: what it says hangs on the memory alone.
    return notice(drewBefore(p.win) ? 'lost' : 'cannot')
  }

  const stopped = (reads: string[], note = ''): void => {
    // All that a visitor reads ends in the one word of the button now (Order 694, N2).
    expect(reads, note).toEqual([LOST + 'Reload'])
    expect(reads.join(' '), note).not.toContain('cannot')
  }

  it('a second loss soon after a load the page made: the notice says that the globe stopped drawing, not that this browser cannot draw it', () => {
    for (const ago of [0, 1500, SOON_MS - 1]) {
      const said: string[] = []
      const p = page({ loadedAgo: ago, says: () => void said.push(stays()) })
      p.lose()
      stopped(said, String(ago))
    }
  })

  it('a context that is lost at its birth: the renderer throws at its first read of it, and the page answers that in its words and throws nothing on', async () => {
    // What the renderer does with such a context: its attributes are null (WebGL), and three reads them first.
    const THREE = await import('three')
    const born = { isContextLost: () => true, getContextAttributes: () => null }
    const canvas = { addEventListener(): void {}, removeEventListener(): void {} }
    expect(() => new THREE.WebGLRenderer({ canvas: canvas as unknown as HTMLCanvasElement, context: born as unknown as WebGL2RenderingContext })).toThrow(/alpha/)
    // The page (src/main.ts) makes the renderer inside the one place that answers a page without a context. The error
    // is thrown on for a capture page alone, whose tool reads it. A visitor's page has its words by then and ends on
    // them: no error is left for the browser to log as uncaught.
    expect(main.match(/\bthrow\b/g)).toHaveLength(1)
    expect(main).toMatch(/\n {4}if \(capture\) throw e\n {4}return null\n {2}\}\n\}\)\(\)\n/)
    expect(main.indexOf('return createGfx(')).toBeLessThan(main.indexOf('if (capture) throw e'))
    // Nothing below that place runs for such a page: its script waits there for good.
    expect(main).toContain('\nconst gfx = made ?? (await new Promise<never>(() => undefined))\n')
    expect(main.indexOf('const gfx = made ??')).toBeLessThan(main.indexOf('loader?.begin(canvas, stay)'))
    const waited = await Promise.race([
      (async (made: string | null) => made ?? (await new Promise<never>(() => undefined)))(null),
      new Promise<string>((resolve) => setTimeout(resolve, 20, 'still waiting')),
    ])
    expect(waited).toBe('still waiting')
  })

  it('a context that was born and then lost gets the words of a stopped drawing, and a canvas that is given no context keeps the words of a browser that cannot draw (Order 680, S1)', async () => {
    const { createGfx, NoContext } = await import('../src/core/gl')
    // A canvas hands out the context it holds, and a lost one says so of itself.
    const holds = (context: { isContextLost(): boolean } | null) => ({ getContext: () => context })
    expect(bornThenLost(holds({ isContextLost: () => true }))).toBe(true)
    expect(bornThenLost(holds({ isContextLost: () => false }))).toBe(false)
    expect(bornThenLost(holds(null))).toBe(false)
    const refuses = { getContext: (): null => { throw new Error('refused') } } // prettier-ignore
    expect(bornThenLost(refuses)).toBe(false)
    // A canvas that is given no context at all: the maker of the renderer says so by an error of a kind of its own.
    const none = { getContext: () => null } as unknown as HTMLCanvasElement
    expect(() => createGfx(none, { deny: [], preserve: false })).toThrow(NoContext)
    // A context that is lost at its birth: the error is the renderer's, not of that kind, and the canvas holds a lost context.
    const born = { isContextLost: () => true, getContextAttributes: () => null, getExtension: () => null }
    const lost = { getContext: () => born, addEventListener(): void {}, removeEventListener(): void {} }
    let thrown: unknown = null
    try {
      createGfx(lost as unknown as HTMLCanvasElement, { deny: [], preserve: false })
    } catch (e) {
      thrown = e
    }
    expect(thrown).toBeInstanceOf(Error)
    expect(thrown).not.toBeInstanceOf(NoContext)
    expect(bornThenLost(lost)).toBe(true)
    // The page chooses its words by that: a canvas without a context is not asked a second time.
    expect(main).toContain('    const stopped = before || (!capture && !(e instanceof NoContext) && bornThenLost(canvas))\n')
    expect(main).toContain("    if (!capture && ui) showCannot(ui, stopped ? 'lost' : 'cannot')\n")
    expect(main.indexOf('const stopped = ')).toBeLessThan(main.indexOf('showCannot(ui, stopped'))
    // The words are written at one other place, and there they are those of a globe that stopped: the page's last
    // word, where none stand yet (Order 688, A1).
    expect(main).toContain("  if (ui && document.documentElement.dataset.cannot === undefined) showCannot(ui, 'lost')\n")
    expect(main.match(/showCannot\(/g)).toHaveLength(2)
    expect(copy.lost).toBe('The globe stopped drawing. Reload the page to try again.')
    expect(copy.cannot).toBe('This browser cannot draw the globe. Please open it in a current Chrome, Safari, Firefox or Edge.')
  })

  it('the notice comes with the page: its code is in the first script, it asks for no file of its own, and its look is set on its own elements', () => {
    const own = readFileSync('src/ui/cannot.ts', 'utf8')
    // In the first script: named among the imports at the top of both files, and never asked for at the moment of need.
    expect(main).toMatch(/^import \{ showCannot \} from '\.\/ui\/cannot'$/m)
    expect(app).toMatch(/^import \{ showCannot \} from '\.\.\/ui\/cannot'$/m)
    for (const text of [main, app, own]) expect(text).not.toMatch(/import\(\s*['"][^'"]*cannot/)
    // No file of its own: the words are the page's copy, and no style sheet is named.
    expect([...own.matchAll(/^import .* from '(.*)'$/gm)].map((m) => m[1])).toEqual(['../copy'])
    expect(own).not.toMatch(/^import [^\n]*\.css|import\(/m)

    const dataset: Record<string, string> = {}
    const made: Part[] = []
    vi.stubGlobal('document', { createElement: () => (made.push(new Part()), made.at(-1)), documentElement: { dataset } })
    try {
      showCannot(new Part() as unknown as HTMLElement, 'lost')
    } finally {
      vi.unstubAllGlobals()
    }
    // The line, the words in it, and a part for each of the two sentences: the look that the style sheet gave them.
    // That look is a sheet again, one for every page, which the build writes into the head (src/loader/look.ts
    // `SAYS_CSS`, vite.config.ts; tests/notice.test.ts reads it in the page that is built). The parts carry its names
    // and no style text; behind the sentences stands the one button of a globe that stopped (Order 694, N2 and N4).
    expect(made.map((p) => [p.className, p.style.cssText])).toEqual([['says says-lost', ''], ['says-words', ''], ['', ''], ['', ''], ['says-again', '']])
    // What these lines held of the look, on the text of the sheet for those names. The line lies under the row the
    // base ends at, which the page's first script keeps on the root element, and under the clear margin of 8px: on
    // the floor at every window, across the page's width, and not across the glass (N1). Where no script has set
    // the row it takes the loader's first values for it. The words stand in the middle of that floor, on a shade
    // of the line's own, in the loader's ink and the page's face.
    const rule = (name: string): string[] => {
      const rules = SAYS_CSS.slice(0, SAYS_CSS.indexOf('@container')).split('\n').filter((r) => r.startsWith(`${name}{`))
      expect(rules, name).toHaveLength(1)
      return rules[0]!.slice(name.length + 1, -1).split(';')
    }
    expect(rule('.says')).toEqual([
      'position:absolute',
      'inset:calc(var(--gb,calc(36vh + min(49.6vh,64vw))) + 8px) 0 0',
      'box-sizing:border-box',
      'margin:0',
      'padding:0 max(20px,env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left))',
      'container:says/size',
      'display:flex',
      'flex-flow:row wrap',
      'place-content:center',
      'align-items:center',
      'column-gap:14px',
      'background:linear-gradient(rgb(7 8 10/0),rgb(7 8 10/.7) 32%,rgb(7 8 10/.9))',
      "font:400 clamp(17px,min(2.5vh,4.4vw),21px)/1.46 'Jost',ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif",
      'text-align:center',
      'color:rgb(255 242 222/.86)',
      '-webkit-font-smoothing:antialiased',
      '-moz-osx-font-smoothing:grayscale',
      '-webkit-text-size-adjust:100%',
      'text-size-adjust:100%',
      'pointer-events:none',
      '--g:0px',
    ])
    expect(rule('.says-words')).toEqual(['flex:0 0 100%', 'font-size:clamp(12px,max(22.8cqh,min(34.2cqh,100cqw/28.5)),max(1em,var(--g)))', 'text-wrap:balance'])
    expect(rule('.says-words span')).toEqual(['display:inline-block'])
    // On a floor that is higher than 148px a line of the words is 34 of their size long at the most (44 before).
    expect(SAYS_CSS).toContain('\n@container says not (max-height:148px){\n.says-words{box-sizing:border-box;padding:0 max(0px,50% - 17em)}\n}\n')
    // The ink is the loader's own for its sentences.
    expect(PRE_CSS).toMatch(/\n\.pre-body\{[^}]*;color:rgb\(255 242 222\/\.86\)[;}]/)
  })

  it('where a loader stands in a model of the document, showCannot writes on the notice the style of a line in the foot of the page, in the loader’s ink, with a size by a formula of its own, and asks once for a fade that begins late in the fade of the loader’s words, and for none where less motion is asked; that the size is at least the loader’s text is reckoned from the two formulas at seven page sizes, the loader’s formulas held as text of its sheet; where no loader stands, or one out of sight or on its way out, the style is the one across the page: no notice is laid out, and whether it lies over the glass or over the loader’s words is not seen in this test (Order 688, B3)', () => {
    type Pre = { hidden: boolean; dataset: { pre?: string } } | null
    const set = (pre: Pre, reduced = false) => {
      const made: Part[] = []
      const moved: unknown[][] = []
      const asked: string[] = []
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduced && q === '(prefers-reduced-motion: reduce)' }))
      vi.stubGlobal('document', {
        createElement: () => {
          const p = Object.assign(new Part(), { animate: (...a: unknown[]) => void moved.push(a) })
          made.push(p)
          return p
        },
        documentElement: { dataset: {} },
        getElementById: (id: string) => (asked.push(id), pre),
      })
      try {
        showCannot(new Part() as unknown as HTMLElement, 'lost')
      } finally {
        vi.unstubAllGlobals()
      }
      return { line: made[0]!.style.cssText.split('; '), moved, asked }
    }
    // The names of the line where the parts of a page have no animation interface at all (Order 694, N1).
    const named = (pre: Pre, which: 'lost' | 'cannot' = 'lost'): string => {
      const made: Part[] = []
      vi.stubGlobal('document', { createElement: () => (made.push(new Part()), made.at(-1)), documentElement: { dataset: {} }, getElementById: () => pre })
      try {
        showCannot(new Part() as unknown as HTMLElement, which)
      } finally {
        vi.unstubAllGlobals()
      }
      return made[0]!.className
    }
    // The loader stands, counting or held: the notice lies on the floor under the base, as at every window (its place
    // is the sheet's, and the test above holds it), and it waits until the loader's words have gone.
    for (const state of ['on', 'held']) {
      const pre = { hidden: false, dataset: { pre: state } }
      const foot = set(pre)
      // It asks for the loader's nodes by their own name.
      expect(foot.asked).toEqual([LOADER_ID.root])
      // The wait is a name on the line and nothing else: no style text, and the animation interface, which the parts
      // of that page have, is not called. Where they have none the line is the same, in either words.
      expect([foot.line, foot.moved]).toEqual([[''], []])
      expect([named(pre), named(pre, 'cannot')]).toEqual(['says says-lost says-wait', 'says says-wait'])
    }
    // Never seen together with the loader's words. The page's mark, which the notice sets as it comes into the page,
    // takes the loader's words out by the column's own fade. In a real browser, on the page that is built:
    // `node tools/loaderfit.mjs --part=notice`, its rows COMES, at four windows, each as the browser is, with the
    // animation interface taken away, and where the visitor's system asks for less motion.
    expect(PRE_CSS).toContain('\nhtml[data-cannot] .pre-col{opacity:0}\n')
    // A visitor who asked for less motion has the loader's words gone at once.
    expect(PRE_CSS).toContain('\n@media (prefers-reduced-motion:reduce){\n.pre-veil,.pre-ring,.pre-col,.pre-half>i,.pre-tip{transition:none}\n')
    // The notice waits as long as that fade and 20 ms more, and comes in 520 ms; with less motion asked it is there
    // at once. Both sheets start their rule in the frame in which the mark and the line come.
    expect(SAYS_CSS).toContain('\n.says-wait{animation:says-in 520ms ease 440ms both}\n@keyframes says-in{from{opacity:0}}\n')
    expect(SAYS_CSS).toContain('\n@media (prefers-reduced-motion:reduce){.says-wait{animation:none}')
    // The loader's words go in 420 ms: that is the column's own rule in the loader's sheet, wherever the column stands
    // (its place is the loader's own to keep, tests/loader.test.ts).
    expect(PRE_CSS).toMatch(/\.pre-col\{[^}]*;transition:opacity 420ms ease,/)
    // A visitor who asked for less motion has the line at once.
    expect(set({ hidden: false, dataset: { pre: 'held' } }, true).moved).toEqual([])
    // At least as large as the loader's text, at the three sizes of the sheets and on a phone lying on its side. The
    // loader's text follows the room its plan has (Order 694, F1 and F2; src/loader/look.ts). Beside the glass of a wide
    // page it is the smaller of 0.074 of the glass's radius and 0.0405 of the room beside the arc, 21px at the most and
    // 0.025 of the way to the glass's middle column between 13px and 16px at the least. Beside the glass of a narrower
    // page it is 0.074 of the radius, and a share of the side room at the most, between 12px and 18px. Under the globe
    // it is 0.0795 of the way to the glass's middle column at the most. The radius is as measured on the built page, the
    // arc's is 1.06 of it, the margin 8px or 0.03 of the radius, and the plan of each window is the one the built page
    // takes there.
    expect(PRE_CSS).toContain(';--wu:max(12px,var(--gx)*.0795);')
    expect(PRE_CSS).toContain('.pre-side>*{--u:clamp(12px,min(var(--sw)/14.3,var(--gr)*.074),18px);')
    expect(PRE_CSS).toContain(';--u:clamp(clamp(13px,var(--gx)*.025,16px),min(var(--sr)*.0405,var(--gr)*.074),21px);')
    expect(PRE_CSS).toContain('.pre-side>*{--sr:calc(var(--gx) - var(--ring));')
    const clamp = (lo: number, v: number, hi: number): number => Math.min(hi, Math.max(lo, v))
    const beside = (w: number, r: number): number => clamp(clamp(13, 0.0125 * w, 16), Math.min(0.0405 * (w / 2 - 1.06 * r), 0.074 * r), 21)
    const narrow = (w: number, r: number): number => clamp(12, Math.min((w / 2 - 1.06 * r - 2 * Math.max(8, 0.03 * r)) / 14.3, 0.074 * r), 18)
    const under = (w: number): number => Math.max(12, 0.0795 * (w / 2))
    // The notice's words, by its own sheet (Order 694, N1). Its floor is what lies under the row the base ends at,
    // less a margin of 8px above and below and 20px at either side. The words are the page's size, 17px to 21px, and
    // larger where the floor is high (`--g`): 0.044 of the page's width at the most, and of the floor's height
    // 0.129, or 0.15 where the floor is wider than 25.5 of them. The floor bounds them: three lines hold in its
    // height, or two where the longer sentence stands on one line, and no letter is under 12px.
    // A globe that stopped has its button under its words, and beside them on a floor of 148px or less: there
    // the words are as large as the floor and the width beside the button give, the page's size at the most.
    expect(SAYS_CSS).toContain(";font:400 clamp(17px,min(2.5vh,4.4vw),21px)/1.46 'Jost',")
    expect(SAYS_CSS).toContain('\n@supports (height:1cqh){.says{--g:min(4.4vw,max(12.9cqh,min(15cqh,100cqw/25.5)))}}\n')
    expect(SAYS_CSS).toContain('\n.says-words{flex:0 0 100%;font-size:clamp(12px,max(22.8cqh,min(34.2cqh,100cqw/28.5)),max(1em,var(--g)));')
    expect(SAYS_CSS).toContain('\n.says-lost .says-words{font-size:max(1em,var(--g))}\n')
    expect(SAYS_CSS).toContain('\n@container says (max-height:148px){\n.says-lost .says-words{flex:0 1 auto;width:min-content;max-width:calc(100% - 124px);font-size:clamp(12px,min(34.2cqh,(100cqw - 108px)/13.7),1em)}\n')
    const noticeAt = (w: number, h: number, row: number): number[] => {
      const [fw, fh] = [w - 40, h - row - 16]
      const page = clamp(17, Math.min(0.025 * h, 0.044 * w), 21)
      const high = Math.max(page, Math.min(0.044 * w, Math.max(0.129 * fh, Math.min(0.15 * fh, fw / 25.5))))
      const cannot = clamp(12, Math.max(0.228 * fh, Math.min(0.342 * fh, fw / 28.5)), high)
      const lost = fh > 148 ? high : clamp(12, Math.min(0.342 * fh, (fw - 108) / 13.7), page)
      return [cannot, lost]
    }
    // The row the base ends at is the one the page's first script tells at each window (index.html, `place`), as
    // measured on the page that is built, to a tenth of a pixel: "root's row" in the rows NOTICE of
    // `node tools/loaderfit.mjs --part=notice --sizes=1280x720,1920x1080,390x844,844x390,960x540,1280x900,3840x2160`.
    for (const [w, h, row, text] of [
      [1280, 720, 609.1, beside(1280, 221.2608)],
      [1920, 1080, 930.4, beside(1920, 1080 / 3)],
      [390, 844, 556.3, under(390)],
      [844, 390, 315.5, narrow(844, 114.4929)],
      [960, 540, 453.8, narrow(960, 164.7658)],
      [1280, 900, 764.1, narrow(1280, 277.4902)],
      [3840, 2160, 1905.2, 21],
    ] as const) {
      for (const size of noticeAt(w, h, row)) expect(size, `${w} by ${h}`).toBeGreaterThanOrEqual(text)
    }
    // No loader in the page, a loader that is out of sight, or one that is on its way out (the page is revealed): the
    // first two have the notice at once: the same line, across the page's width and under the base, by the same rule
    // of the sheet, and with no wait. The third is still seen while it goes, and its words go by the same fade: the
    // notice waits for them as it does where the loader stands (before Order 694 it came at once there).
    for (const pre of [null, { hidden: true, dataset: { pre: 'on' } }, { hidden: false, dataset: { pre: 'out' } }] as Pre[]) {
      const glass = set(pre)
      expect([glass.line, glass.moved]).toEqual([[''], []])
      expect(named(pre)).toBe(pre && !pre.hidden ? 'says says-lost says-wait' : 'says says-lost')
    }
    // The page's callers are as they were: the place is the notice's own to find.
    expect(main).toContain("    if (!capture && ui) showCannot(ui, stopped ? 'lost' : 'cannot')\n")
    expect(app).toContain("      showCannot(ui, 'lost', face?.dispose(true) ?? null)\n")
  })

  it('where the face of the words is not in the page it is asked for so that the words are in sight while it comes, and is not asked for where it is there', () => {
    const asked: { family: string; source: string; how: Record<string, string> }[] = []
    class Face {
      constructor(
        readonly family: string,
        readonly source: string,
        readonly how: Record<string, string>,
      ) {
        asked.push(this)
      }
    }
    const fonts = new Set<{ family: string }>()
    vi.stubGlobal('FontFace', Face)
    vi.stubGlobal('document', { createElement: () => new Part(), documentElement: { dataset: {} }, fonts, baseURI: 'https://globe.test/snow/?season=fall' })
    try {
      showCannot(new Part() as unknown as HTMLElement, 'lost')
      // The same file as the interface's face. With `swap` a browser shows the words at once in the next face of the list
      // and changes to this one when its file has come; with `block` it shows no words until then, or until its own limit.
      expect(asked.map((f) => [f.family, f.source, f.how])).toEqual([['Jost', `url("https://globe.test/snow/fonts/jost-latin-wght-normal.woff2") format('woff2')`, { weight: '100 900', style: 'normal', display: 'swap' }]])
      expect([...fonts]).toEqual(asked)
      // A face that is in the page, the interface's or this one: it is not asked for again.
      showCannot(new Part() as unknown as HTMLElement, 'cannot')
      expect(asked).toHaveLength(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('a page that cannot keep the memory of its load: the same words, when the context is back and when the wait is over without it', () => {
    for (const how of ['back', 'over'] as const) {
      const said: string[] = []
      const p = page({ full: true, says: () => void said.push(stays()) })
      p.lose()
      expect(said, how).toEqual([])
      if (how === 'back') p.giveBack()
      else p.waits[0]!.over()
      stopped(said, how)
    }
  })

  it('a page that cannot read its memory, and one that reads a load made since the loss: the same words, once', () => {
    const said: string[] = []
    const sealed = page({ sealed: true, says: () => void said.push(stays()) })
    sealed.lose()
    stopped(said, 'sealed')
    sealed.giveBack()
    stopped(said, 'sealed, the context back')
    const since: string[] = []
    const p = page({ says: () => void since.push(stays()) })
    p.lose()
    expect(since).toEqual([])
    p.memory[MEMORY] = String(p.clock.now)
    p.waits[0]!.over()
    stopped(since, 'a load made since the loss')
  })

  it('a memory that is no number: the same words', () => {
    const said: string[] = []
    const p = page({ says: () => void said.push(stays()) })
    p.memory[MEMORY] = 'yesterday'
    p.lose()
    stopped(said)
  })

  it('a load that is given no WebGL2 while the tab holds the memory, whatever its age: the same words, since such a tab drew the globe before', () => {
    for (const ago of [0, 1500, SOON_MS - 1, SOON_MS, 24 * 3600 * 1000]) stopped([refused(page({ loadedAgo: ago }))], String(ago))
    const p = page()
    p.memory[MEMORY] = 'yesterday'
    stopped([refused(p)])
  })

  it('a visit with no memory that is given no WebGL2 reads what it read before, word for word', () => {
    expect(copy.cannot).toBe(CANNOT)
    expect(refused(page())).toBe(CANNOT)
    // A browser that gives the page no memory holds none: there is nothing to say that the globe was ever drawn.
    expect(refused(page({ sealed: true }))).toBe(CANNOT)
    expect(notice()).toBe(CANNOT)
  })

  it('the words of the stopped globe are the ordered ones and hold no em dash, no exclamation point and no upright bar', () => {
    expect(copy.lost).toBe(LOST)
    expect(copy.lost).not.toMatch(/[\u2014!|]/)
  })
})

/**
 * The season marks are painted from the app's state (src/ui/index.ts): the season it names is the lit one. From the loss
 * on the app (src/app/app.ts) names the season of the still. Both are read here as they are written; on the built page
 * the marks are read in every case of `npm run lostcontext`, and in its case "shake" the loss comes in the middle of a change.
 */
describe('the season marks of a page that stands on its still', () => {
  it('the lit mark is the season of the still that is laid, in the middle of a change too, with no mark of where a change goes', () => {
    const app = readFileSync('src/app/app.ts', 'utf8')
    const face = readFileSync('src/ui/index.ts', 'utf8')
    const stand = app.slice(app.indexOf('    stand(): string {\n'), app.indexOf('    cannot(): void {\n'))
    // One value for the still, for the address (it is what the watch is handed back) and for the mark, told once the still is laid:
    // the season of the frame last drawn, kept by the frame itself right after it has painted, where the context was there
    // to draw it: the one place where the app takes a season from a frame, with one read of the context in it.
    // A frame the context did not draw is told apart by that read (no season before, none after) and leaves all as it was.
    expect(app).toMatch(/\n {4}painter\.paint\(pose, moment\)\n(?: {4}\/\/ .*\n)* {4}const season = seasonShown\(null, moment, gfx\.gl\)\n {4}if \(season !== null\) \{\n {6}shown = season\n {6}drawn\+\+\n/)
    expect(app.match(/\bshown = /g)).toHaveLength(2)
    expect(app).not.toContain('seasonDrawn(')
    expect(app.match(/isContextLost/g)).toBeNull()
    const steps = ['const season = shown\n', 'laid = season\n', 'window.stillOf?.(season)\n', 'tell()\n', 'return season\n']
    const at = steps.map((step) => stand.indexOf(step))
    expect(at.every((a, i) => a >= 0 && (i === 0 || a > at[i - 1]!))).toBe(true)
    expect(app.match(/\blaid = /g)).toHaveLength(1)
    // The state the interface is told: the season of the still, no change under way any more, and that the picture is gone.
    expect(app).toContain("    season: laid ?? session.season,\n    target: gone ? null : session.target,\n    busy: !gone && playing === 'live' && session.busy,\n")
    expect(app).toContain('    playing,\n    lost: gone,\n  })\n')
    // The interface: lit by the state's season alone, and the mark of where a change goes shows only in a change.
    expect(face).toContain("      b.setAttribute('aria-pressed', String(id === state.season))\n")
    expect(face).toContain("      b.toggleAttribute('data-target', state.busy && id === state.target && id !== state.season)\n")
  })
})

/**
 * The lit mark is the still's season from the first frame after the loss: the marks' glide (src/ui/ui.module.css) is
 * stopped for the one paint of the loss, and for no other. Read here as written; on the built page the case "change" of
 * `npm run lostcontext` reads what the first frame after the loss paints of each mark, where the lit season changes.
 */
describe('the season marks in the first frame after a loss', () => {
  const face = readFileSync('src/ui/index.ts', 'utf8')
  const css = readFileSync('src/ui/ui.module.css', 'utf8')

  it('the glide is stopped for the paint of the loss alone: set, painted, taken by the browser, and let go in one step', () => {
    expect(face.match(/dataset\.snap/g)).toHaveLength(2)
    expect(face).toContain("    if (next.lost && !prev.lost) {\n      ui.dataset.snap = ''\n      paint()\n      void bar.offsetWidth\n      delete ui.dataset.snap\n    } else paint()\n  }\n")
  })

  it('the rule stops every glide of a mark, of what is in it and of its two lights, and the usual rules keep theirs', () => {
    expect(css).toContain(".ui[data-snap] .mark,\n.ui[data-snap] .mark *,\n.ui[data-snap] .mark::before,\n.ui[data-snap] .mark::after {\n  transition: none !important;\n}\n")
    expect(css.match(/data-snap/g)).toHaveLength(4)
    // The glides it stops, as they stand for every other change: the glyph's colour, its glow, the dot and the light under it.
    expect(css).toContain('.mark {\n  color: rgb(var(--ink) / 0.62);\n  transition: color 0.4s ease;\n}\n')
    expect(css).toContain('  transition:\n    opacity 0.5s ease,\n    transform 0.5s cubic-bezier(0.2, 0.7, 0.2, 1);\n  pointer-events: none;\n}\n')
    expect(css).toContain('  opacity: 0;\n  transition: opacity 0.6s ease;\n}\n')
    expect(css).toContain('  transition: filter 0.5s ease, transform 0.16s cubic-bezier(0.2, 0.7, 0.2, 1);\n')
  })
})

/**
 * "The controls stay, and do nothing." Every way into the app (src/app/app.ts) ends at the loss before it has done
 * anything, and the interface (src/ui/index.ts) is told that the picture is gone. Both are read here as they are written;
 * on the built page `npm run lostcontext` presses, in its cases "menu" and "reduced", the menu key, the page, a season
 * mark, the arrows and Enter, turns reduced motion on, and counts what the page does: nothing.
 */
describe('the controls of a page that stands on its still', () => {
  const app = readFileSync('src/app/app.ts', 'utf8')
  const face = readFileSync('src/ui/index.ts', 'utf8')
  /** What stands first in the body that begins with this line. */
  const begins = (text: string, head: string, first: string): void => {
    const at = text.indexOf(head)
    expect(at, head).toBeGreaterThanOrEqual(0)
    expect(text.indexOf(head, at + 1), head).toBe(-1)
    expect(text.slice(at + head.length, at + head.length + first.length), head).toBe(first)
  }

  it('every way into the app ends at the loss before it has done anything: key, press, touch, motion and its permission, sound, menu, reduced motion', () => {
    const ways: [string, string][] = [
      ['  const shake = (to: string | null): boolean => {\n', "    if (gone || playing !== 'live' || !ready) return false\n"],
      ['  const stir = (s: Stir | null): void => {\n', "    if (!s || gone || playing !== 'live') return\n"],
      ['  const onMotion = (e: DeviceMotionEvent): void => {\n', '    if (gone) return\n'],
      ['  const askMotion = (): void => {\n', '    if (asked || gone) return\n'],
      ['  const unlock = (): void => {\n', '    if (gone) return\n'],
      ['    setSound(on) {\n', '      if (gone) return\n'],
      ['    setQuality(level) {\n', '      if (gone) return\n'],
      ['    setSeason(season) {\n', '      if (gone || !config.seasons.includes(season)) return\n'],
      ['    setState(name) {\n', "      if (gone || playing !== 'live') return\n"],
      ['    setDiagnostic(view) {\n', '      if (gone) return\n'],
      ['    play(what) {\n', '      if (gone) return\n'],
      ["  window.addEventListener('keydown', (e) => {\n", '    if (gone) return\n'],
      ['  const gesture = (): void => {\n', '    if (gone) return\n'],
      ['  const still = (): void => {\n', '    if (gone) return\n'],
    ]
    for (const [head, first] of ways) begins(app, head, first)
    // A drag begins through the app's ears of a drag (`hearDrag`, src/app/gestures.ts), which ask the app first.
    const ears = readFileSync('src/app/gestures.ts', 'utf8')
    expect(app).toContain("  const hand = hearDrag(canvas, drag, { open: () => !gone && playing === 'live', stirred: stir, wide: () => app.clientWidth || window.innerWidth })\n")
    begins(ears, "  canvas.addEventListener('pointerdown', (e) => {\n", '    if (!ways.open() || !e.isPrimary || e.button !== 0) return\n')
    // The bridge's two presses go through `shake`, and a drag under way is let go at the loss with its pointer.
    expect(app).toContain('    shake() {\n      if (shake(null)) engine?.tick()\n    },\n    goTo(season) {\n      if (shake(season)) engine?.tick()\n    },\n')
    const stand = app.slice(app.indexOf('    stand(): string {\n'), app.indexOf('    cannot(): void {\n'))
    expect(stand).toContain('      hand.drop()\n')
    expect(ears).toContain('  const drop = (): void => {\n    pointer = -1\n    drag.up()\n  }\n')
    // No listener of the app is left out: every one it adds is one of these, each gated above or of the still's own placing.
    const listened = [...app.matchAll(/\b(\w+)\.addEventListener\('(\w+)', ([^,)]+)/g)].map((m) => `${m[1]} ${m[2]} ${m[3]!.trim()}`)
    expect(listened).toEqual([
      'canvas transitionend done',
      'window devicemotion onMotion',
      'window keydown (e',
      'window pointerdown (e',
      'window pointerup gesture',
      'window touchend gesture',
      'window click gesture',
      'window devicemotion onMotion',
      'reduce change still',
      'window resize placeStill',
      'window resize placeStill',
    ])
    expect(app).toContain("  window.addEventListener('pointerdown', (e) => e.pointerType === 'mouse' && unlock(), { capture: true, passive: true })\n")
    // A move of a pointer that is not held does nothing, and none is held after the loss.
    begins(ears, "  canvas.addEventListener('pointermove', (e) => {\n", '    if (e.pointerId !== pointer) return\n')
    begins(ears, '  const release = (e: PointerEvent): void => {\n', '    if (e.pointerId === pointer) drop()\n')
    // The ears of a drag are these five and no other, and the app's own listeners are the ones listed above.
    expect([...ears.slice(ears.indexOf('export function hearDrag(')).matchAll(/\b(\w+)\.addEventListener\('(\w+)', ([^,)]+)/g)].map((m) => `${m[1]} ${m[2]} ${m[3]!.trim()}`)).toEqual([
      'canvas pointerdown (e',
      'canvas pointermove (e',
      'canvas pointerup release',
      'canvas pointercancel release',
      'canvas lostpointercapture release',
    ])
  })

  it('the interface is told, and nothing of it moves or answers: no press, no key, no menu, no hint, no rocking glyph', () => {
    expect(face).toContain('  const lost = (): boolean => state.lost === true\n')
    expect(face).toContain('  const free = (): boolean => shown && !state.busy && !latched && !lost()\n')
    // Shake and the season marks go through `free`; the sound control and the keys ask for themselves.
    expect(face).toContain('  const pressShake = (): void => {\n    if (!free()) return\n')
    expect(face).toContain('  const go = (id: string): boolean => {\n    if (!free() || id === state.season) return false\n')
    expect(face).toContain('    if (shown && state.soundAvailable && !lost()) bridge.setSound(!state.soundOn)\n')
    begins(face, '  const onKey = (e: KeyboardEvent): void => {\n', '    if (!visible || lost()) return\n')
    // The menu opens by its key alone, and that is in `onKey`.
    expect(face.match(/menu\.toggle\(\)/g)).toHaveLength(1)
    expect(face.slice(face.indexOf('  const onKey = '), face.indexOf('  const pressed = new Map')).includes('menu.toggle()')).toBe(true)
    // The controls read as disabled, the glyph is upright and at rest, and a control that is disabled shows no press.
    expect(face).toContain("    const gone = lost()\n    const held = state.busy || latched || gone\n    if (gone) delete shake.dataset.rock\n    else if (held) shake.dataset.rock = ''\n")
    expect(face).toContain("    shake.setAttribute('aria-disabled', String(held))\n")
    expect(face).toContain("      b.setAttribute('aria-disabled', String(held))\n")
    expect(face).toContain("    if (gone) sound.setAttribute('aria-disabled', 'true')\n    else sound.removeAttribute('aria-disabled')\n")
    begins(face, '  const press = (el: HTMLElement, now: number): void => {\n', "    if (el.getAttribute('aria-disabled') === 'true') return\n")
    // The hint: never started and never played once the picture is gone.
    begins(face, '  const pulse = (): void => {\n', '    endPulse()\n    if (still() || lost()) return\n')
    expect(face).toContain("    if (hintDone || !shown || lost() || document.visibilityState !== 'visible') return\n")
    expect(face).toContain('      if (!state.busy && !latched && !lost()) pulse()\n')
  })

  it('at the loss the interface lets go of what was under way, and nothing copies the lost canvas: the kept picture and its dissolve end there', () => {
    const stand = face.slice(face.indexOf('  const stand = (): void => {\n'), face.indexOf('  const onState = '))
    for (const step of ['    cancelHint()\n', '    latched = false\n', '    window.clearTimeout(latchTimer)\n', '      delete el.dataset.press\n', '    pressed.clear()\n', '    menu.close()\n', '    unwatch()\n', '    unveil()\n']) expect(stand, step).toContain(step)
    begins(face, '  const onState = (next: AppState): void => {\n', '    const prev = state\n    state = next\n    if (next.lost && !prev.lost) stand()\n')
    // The one place that copies the canvas is `keep`, which only `watch` starts, and `watch` is asked for in one place: in a
    // change under reduced motion, which a lost page is never in.
    expect(face.match(/drawImage\(view, /g)).toHaveLength(1)
    expect(face.match(/\bwatch\(\)/g)).toHaveLength(1)
    expect(face.match(/\bdissolve\(\)/g)).toHaveLength(1)
    expect(face).toContain("    const calm = !next.lost && next.reducedMotion && next.busy && next.playing === 'live'\n    if (calm && next.season !== prev.season) dissolve()\n    else if (calm && !fade) watch()\n    else if (!calm) unwatch()\n")
    // The app does not tell a change of the reduced motion setting after the loss, and names no change under way.
    begins(app, '  const still = (): void => {\n', '    if (gone) return\n    session.reduced = reduce.matches\n')
  })
})

/**
 * Which season the still is of (src/shake/change.ts, `seasonDrawn`): the season of the frame last drawn, the picture the
 * visitor had, not the season a shake was asked to go to. On the built page `npm run lostcontext` reads it from the
 * pictures: in its case "shake" the loss comes while a shake is held, in "change" after the swap window of a change.
 */
describe('the season of the still that a loss lays', () => {
  const HZ = config.sim.stepHz
  const [first, second] = config.seasons as unknown as [string, string]
  const sim = (): LiveSim => ({ step: 0, advanceTo(step: number) { this.step = Math.max(this.step, step) }, reset() { this.step = 0 } }) as LiveSim & { step: number }
  const frames = (s: LiveSession, seconds: number, each: () => void): void => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      s.tick(1 / 60)
      each()
    }
  }

  it('a shake that is asked for and held has changed nothing: every frame of it is of the season it began in', () => {
    const s = new LiveSession(sim(), first, () => false)
    expect(s.shake()).toBe(second)
    const seen = new Set<string>()
    let held = 0
    frames(s, 3, () => {
      seen.add(seasonDrawn(s.moment(1, 1)))
      if (s.shaking?.holdBeats) held++
    })
    expect(held).toBeGreaterThan(30)
    expect(s.target).toBe(second)
    expect([...seen]).toEqual([first])
  })

  it('a shake that changes the season: the season it leaves until the middle of the swap window, the one that comes from there to the landing and after', () => {
    const s = new LiveSession(sim(), first)
    s.shake()
    const w = config.shake.swapWindow
    const beat = 60 / config.film.defaultBpm
    const drawn: { at: number; season: string; named: string }[] = []
    frames(s, barSeconds + 0.5, () => drawn.push({ at: s.clock / beat, season: seasonDrawn(s.moment(1, 1)), named: s.season }))
    const middle = (w.fromBeat + w.toBeat) / 2
    for (const d of drawn) expect(d.season, String(d.at)).toBe(d.at < middle ? first : second)
    // The season the session names changes at the landing only: between the middle of the window and the landing the
    // picture is ahead of that name, and the still goes by the picture.
    const ahead = drawn.filter((d) => d.season !== d.named)
    expect(ahead.length).toBeGreaterThan(40)
    expect(ahead.every((d) => d.season === second && d.named === first && d.at >= middle - 1 / HZ)).toBe(true)
  })

  it('in the middle of a change: the season whose miniature has the greater share of the frame', () => {
    const at = (change: number): string => seasonDrawn({ season: 'winter', from: 'winter', to: 'spring', change })
    for (let c = 0.01; c < 1; c += 0.01) expect(at(c), String(c)).toBe(partChange('miniature', c) < 0.5 ? 'winter' : 'spring')
    expect([at(0.25), at(0.499), at(0.501), at(0.75)]).toEqual(['winter', 'winter', 'spring', 'spring'])
    // Outside a change the frame's own season, whatever the two ends say.
    expect([at(0), at(1), at(-1)]).toEqual(['winter', 'winter', 'winter'])
    expect(seasonDrawn({ season: 'fall', from: 'fall', to: 'fall', change: 0.5 })).toBe('fall')
  })

  // A browser takes a context away some time before it tells the page, and the app may run a frame in between. Such a
  // frame draws nothing: the picture the visitor has is the one before it.
  it('a frame that is run after the context has gone is no picture: the season stays that of the last frame the context drew', () => {
    const coming = { season: first, from: first, to: second, change: 0.9 }
    expect(seasonDrawn(coming)).toBe(second)
    let reads = 0
    const context = (lost: boolean): { isContextLost(): boolean } => ({ isContextLost: () => (reads++, lost) })
    expect(seasonShown(first, coming, context(false))).toBe(second)
    expect(reads).toBe(1)
    expect(seasonShown(first, coming, context(true))).toBe(first)
    // One read for a frame, whichever way it answers.
    expect(reads).toBe(2)
    // What such a frame would have been a picture of is not asked.
    const unread = new Proxy(coming, { get: () => { throw new Error('the moment of a frame that was not drawn was read') } })
    expect(seasonShown(second, unread, context(true))).toBe(second)
    // Handed no season before, it says none for such a frame and the season for a frame that was drawn: one read each.
    expect(seasonShown(null, unread, context(true))).toBeNull()
    expect(seasonShown(null, coming, context(false))).toBe(second)
    expect(reads).toBe(5)
  })

  it('a change that the app runs on through after the context went: the still is of the season the last drawn frame showed', () => {
    const w = config.shake.swapWindow
    const beat = 60 / config.film.defaultBpm
    const middle = (w.fromBeat + w.toBeat) / 2
    const after = (goneAtBeat: number): { shown: string; named: string; undrawn: number } => {
      const s = new LiveSession(sim(), first)
      s.shake()
      let shown = first
      let undrawn = 0
      frames(s, barSeconds + 0.5, () => {
        const gone = s.clock / beat >= goneAtBeat
        if (gone) undrawn++
        shown = seasonShown(shown, s.moment(1, 1), { isContextLost: () => gone })
      })
      return { shown, named: s.season, undrawn }
    }
    // The session goes on to the season that comes each time: only the picture stops where the context went.
    expect(after(Number.POSITIVE_INFINITY)).toEqual({ shown: second, named: second, undrawn: 0 })
    const early = after(w.fromBeat)
    expect([early.shown, early.named]).toEqual([first, second])
    expect(early.undrawn).toBeGreaterThan(40)
    expect(after(middle - 2 / HZ).shown).toBe(first)
    const late = after(w.toBeat)
    expect([late.shown, late.named]).toEqual([second, second])
    expect(late.undrawn).toBeGreaterThan(0)
  })
})

describe('a page that is told to stay as it stands (Order 688, A1)', () => {
  const main = readFileSync('src/main.ts', 'utf8')

  it('a load that was asked for and has not begun LOAD_MS later: the page says its words once, takes back the time, the record and the address it wrote for that load, and loads and asks nothing more (Order 693, M5; a timer the test holds, no page is loaded)', () => {
    for (const state of [null, { kept: 'by the page' }]) {
      for (const loadedAgo of [undefined, SOON_MS + 5]) {
        const p = page(loadedAgo === undefined ? { state } : { state, loadedAgo })
        const before = p.memory[MEMORY]
        p.lose()
        p.giveBack()
        expect(p.loads).toEqual([THERE])
        expect(p.records).toEqual([{ ...(state ?? {}), [MARK]: p.clock.now }])
        expect(p.memory[MEMORY]).toBe(String(p.clock.now))
        expect(p.win.location.href).toBe(THERE)
        expect(p.told).toEqual({ stood: 1, cannot: 0 })
        // No document begins. The time the load is given runs out.
        expect(counted(p)).toEqual([WAIT_MS, LOAD_MS])
        p.clock.now += LOAD_MS
        over(p, LOAD_MS)
        expect(p.told).toEqual({ stood: 1, cannot: 1 })
        // Nothing of the try is left: no later load is told that this page made it, and no later loss is a second one.
        expect(p.entry.state).toEqual(state)
        expect(p.win.location.href).toBe(HERE)
        expect(p.memory[MEMORY]).toBe(before)
        // Whatever comes after it: the context, the tab, the network, the time, the same word again.
        p.giveBack()
        p.lose()
        p.show('hidden')
        p.show('visible')
        p.online()
        p.back()
        for (const w of p.waits) w.over()
        p.watch.stop()
        expect(p.loads).toHaveLength(1)
        expect(p.reloads).toEqual([])
        expect(p.asks).toEqual([])
        expect(p.told).toEqual({ stood: 1, cannot: 1 })
        expect(p.entry.state).toEqual(state)
        expect(p.win.location.href).toBe(HERE)
        expect(p.memory[MEMORY]).toBe(before)
      }
    }
  })

  it('a page that is told to stay before that time is over takes the same back at once, and the time running out after it changes nothing', () => {
    const p = page()
    p.lose()
    p.giveBack()
    expect(p.loads).toEqual([THERE])
    expect([p.entry.state, p.win.location.href, p.memory[MEMORY]]).toEqual([{ [MARK]: p.clock.now }, THERE, String(p.clock.now)])
    // The hold of the loader runs out first (src/main.ts, `stay`).
    p.watch.stop()
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    expect([p.entry.state, p.win.location.href, p.memory[MEMORY]]).toEqual([null, HERE, undefined])
    over(p, LOAD_MS)
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    expect([p.entry.state, p.win.location.href, p.memory[MEMORY]]).toEqual([null, HERE, undefined])
    expect(p.loads).toHaveLength(1)
    expect(counted(p)).toEqual([WAIT_MS])
  })

  it('a memory or an entry that cannot be written back is left as it is: the page says its words all the same', () => {
    // The memory lets itself be written once and then no more; the entry likewise.
    for (const what of ['memory', 'entry'] as const) {
      const p = page()
      p.lose()
      p.giveBack()
      expect(p.loads).toEqual([THERE])
      const no = (): never => {
        throw new Error('cannot be written')
      }
      if (what === 'memory') p.win.sessionStorage.removeItem = no
      else p.win.history.replaceState = no
      expect(() => over(p, LOAD_MS), what).not.toThrow()
      expect(p.told, what).toEqual({ stood: 1, cannot: 1 })
      // What could be taken back was: the one does not hold the other.
      if (what === 'memory') expect([p.entry.state, p.win.location.href], what).toEqual([null, HERE])
      else expect(p.memory[MEMORY], what).toBeUndefined()
    }
  })

  it('a request that is in the air when the page is told to stay is given up, and its answer brings no load', async () => {
    const p = page({ fetch: true })
    p.lose()
    p.giveBack()
    expect(p.asks).toHaveLength(1)
    expect(p.loads).toEqual([])
    p.watch.stop()
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    expect((p.asks[0]!.how.signal as AbortSignal).aborted).toBe(true)
    p.asks[0]!.answer({})
    await Promise.resolve()
    await Promise.resolve()
    for (const w of p.waits) w.over()
    expect(p.loads).toEqual([])
    expect(p.asks).toHaveLength(1)
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
  })

  it('a page that was never told of its loss, since the loss could not be signalled: it stands and says its words at the word of its loader', () => {
    const p = page()
    expect(p.watch.lost).toBe(false)
    p.watch.stop()
    expect(p.watch.lost).toBe(true)
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    expect(p.waits).toEqual([])
    expect(p.loads).toEqual([])
    // A loss that is signalled after it finds a page that stands: nothing is waited for and nothing is loaded.
    p.lose()
    p.giveBack()
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    expect(p.waits).toEqual([])
    expect(p.loads).toEqual([])
    // An app that is not there yet is stood still when it comes, and the page wrote the words meanwhile (src/main.ts).
    const q = page({ late: true })
    q.watch.stop()
    expect(q.told).toEqual({ stood: 0, cannot: 0 })
    q.watch.answerWith(q.answer)
    expect(q.told).toEqual({ stood: 1, cannot: 0 })
    expect(q.waits).toEqual([])
    expect(q.loads).toEqual([])
    // An app that cannot be stood still: the words are said all the same.
    const r = page({ late: true })
    let said = 0
    r.watch.answerWith({
      stand: () => {
        throw new Error('no still')
      },
      cannot: () => void said++,
    })
    expect(() => r.watch.stop()).not.toThrow()
    expect(said).toBe(1)
  })

  it('a loss on a canvas that cannot be asked for its context: the listener throws nothing, and the page stands and waits as at any loss', () => {
    const p = page({ shut: true })
    let lost = { kept: false }
    expect(() => (lost = p.lose())).not.toThrow()
    expect(lost.kept).toBe(true)
    expect(p.watch.lost).toBe(true)
    expect(p.told).toEqual({ stood: 1, cannot: 0 })
    expect(p.waits.map((w) => w.ms)).toEqual([WAIT_MS])
    p.giveBack()
    expect(p.loads).toHaveLength(1)
  })

  it('a page that the browser brings back from its cache of pages after a loss began no document: it stays and says so, and one that lost nothing is left as it is', () => {
    const p = page()
    p.back()
    expect(p.watch.lost).toBe(false)
    expect(p.told).toEqual({ stood: 0, cannot: 0 })
    p.lose()
    // Shown as every page is shown once, not out of that cache: the wait goes on.
    p.back(false)
    expect(p.told).toEqual({ stood: 1, cannot: 0 })
    p.back()
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    // The wait that ran brings no load, and neither does the context when it is back.
    for (const w of p.waits) w.over()
    p.giveBack()
    expect(p.loads).toEqual([])
    expect(p.reloads).toEqual([])
  })

  it('the page hands its last word to whoever holds its loader: the watch is stopped, and the words of a globe that stopped are written where none stand', () => {
    expect(main).toContain('\nconst stay = (): void => {\n  try {\n    context?.stop()\n  } catch {\n')
    expect(main).toContain("  const ui = document.getElementById('ui')\n  if (ui && document.documentElement.dataset.cannot === undefined) showCannot(ui, 'lost')\n}\n")
    expect(main).toContain('\nconst pre = loader?.begin(canvas, stay) ?? null\n')
    expect(main).toContain('\n  if (gated && !pre) giveUp(canvas, stay)\n')
    expect(main.indexOf('const context = visitor ? new ContextWatch(canvas) : null')).toBeLessThan(main.indexOf('const stay = '))
    expect(main.indexOf('const stay = ')).toBeLessThan(main.indexOf('loader?.begin(canvas, stay)'))
    // The loader takes nothing of the page's script but that word (it may name the page's types alone).
    const loader = readFileSync('src/loader/index.ts', 'utf8')
    expect(loader).toContain('export function begin(canvas: HTMLCanvasElement, stay?: () => void): Pre | null {')
    expect([...loader.matchAll(/^import (type )?.* from '(\.\.\/[^']*)'$/gm)].filter((m) => !m[1]).map((m) => m[2])).toEqual([])
  })
})

describe('the record of a load the page made by itself, from its writer to its reader (Order 693, M5)', () => {
  /**
   * The reader as the build writes it into the page's first script (src/app/mark.ts), run on a loader, an entry and a
   * clock that the test holds. No page is loaded here: the loads are rows M5 of tools/promises.mjs.
   */
  const read = (o: { state: unknown; now: number; out?: boolean; fixed?: boolean }) => {
    const entry = { state: o.state }
    const written: unknown[][] = []
    const history = {
      get state(): unknown {
        return entry.state
      },
      replaceState: (state: unknown, ...rest: unknown[]): void => {
        if (o.fixed) throw new Error('no entry')
        written.push(rest)
        entry.state = state
      },
    }
    const pre = { parentNode: o.out ? null : {}, dataset: {} as Record<string, string> }
    const run = new Function('pre', 'history', 'Date', reader()) as (pre: unknown, history: unknown, date: unknown) => void
    run(pre, history, { now: () => o.now })
    return { told: 'again' in pre.dataset, late: 'late' in pre.dataset, entry, written }
  }
  /** The record as the page writes it right before its load. */
  const record = (state?: unknown): { state: unknown; at: number } => {
    const p = page(state === undefined ? {} : { state })
    p.lose()
    p.giveBack()
    expect(p.records).toHaveLength(1)
    return { state: p.records[0], at: p.clock.now }
  }

  it('the document that the load brings is told so, and takes the record out: the next load of the entry, by the visitor’s hand, finds none', () => {
    const r = record()
    const first = read({ state: r.state, now: r.at + 3000 })
    expect(first.told).toBe(true)
    expect(first.entry.state).toBeNull()
    // The record goes and the address stays: the entry is written with its state alone.
    expect(first.written).toEqual([['']])
    const second = read({ state: first.entry.state, now: r.at + 4000 })
    expect(second.told).toBe(false)
    expect(second.written).toEqual([])
  })

  it('what the entry held beside the record is kept', () => {
    const r = record({ kept: 'by the page', list: [1, 2] })
    const first = read({ state: r.state, now: r.at + 1 })
    expect(first.told).toBe(true)
    expect(first.entry.state).toEqual({ kept: 'by the page', list: [1, 2] })
  })

  it('the record runs out LOAD_MS after it was written: a document that reads it later is not told, and takes it out all the same', () => {
    const r = record()
    for (const [age, told] of [
      [0, true],
      [LOAD_MS - 1, true],
      [LOAD_MS, false],
      [60 * 60_000, false],
      // A time later than the clock: a clock that was set back, or a record another hand wrote.
      [-1, false],
    ] as const) {
      const d = read({ state: r.state, now: r.at + age })
      expect(d.told, String(age)).toBe(told)
      expect(d.entry.state, String(age)).toBeNull()
    }
  })

  it('a record that holds no time tells nothing, and is taken out', () => {
    for (const at of ['5', null, true, {}, Number.NaN, undefined]) {
      const d = read({ state: { [MARK]: at, kept: 1 }, now: 1_700_000_000_000 })
      expect(d.told, String(at)).toBe(false)
      expect(d.entry.state, String(at)).toEqual({ kept: 1 })
    }
  })

  it('a page with no loader reads nothing and takes nothing out: the capture page, the probe’s page, a page held at its first files', () => {
    const r = record()
    const d = read({ state: r.state, now: r.at + 1, out: true })
    expect(d.told).toBe(false)
    expect(d.entry.state).toEqual(r.state)
    expect(d.written).toEqual([])
    // The page's first script takes the loader out of those pages before the place of the reader.
    const first = readFileSync('index.html', 'utf8')
    const out = first.indexOf("if (window.firstStill && asked.get('mode') !== 'probe' && asked.get('detail') !== 'first') pre.hidden = false\n        else pre.parentNode.removeChild(pre)\n")
    expect(out).toBeGreaterThan(0)
    expect(first.indexOf('/*again:mark*/')).toBeGreaterThan(out)
    expect(reader().trimStart().startsWith('if (pre.parentNode) {')).toBe(true)
  })

  it('an entry that holds no record is left alone, whatever it holds', () => {
    for (const state of [null, undefined, MARK, 7, [MARK], { kept: 1 }]) {
      const d = read({ state, now: 1_700_000_000_000 })
      expect(d.told, String(state)).toBe(false)
      expect(d.entry.state, String(state)).toEqual(state)
      expect(d.written, String(state)).toEqual([])
    }
  })

  it('an entry that cannot be written: the record cannot be used up, so the document is not told, and nothing is thrown', () => {
    const r = record()
    let d = { told: true }
    expect(() => (d = read({ state: r.state, now: r.at + 1, fixed: true }))).not.toThrow()
    expect(d.told).toBe(false)
  })

  it('names no storage and no window name: the time of the load stays where the page keeps it (Order 579, 2 l)', () => {
    expect(reader()).not.toMatch(/storage|window\.name|indexeddb|cookie/i)
    expect(reader()).toContain(`'${MARK}' in state`)
    expect(reader()).toMatch(new RegExp(`age < ${LOAD_MS}\\) \\{\\s+pre\\.dataset\\.again = ''`))
  })

  /** The record of a load that the page made for a part that came late and whole (Order 693, M9; `late`). */
  const lateRecord = async (state?: unknown): Promise<{ state: unknown; at: number }> => {
    const p = page(state === undefined ? { loadedAgo: 30_000 } : { loadedAgo: 30_000, state })
    p.watch.late(Promise.resolve(true))
    p.lose()
    await turn()
    if (counted(p).includes(WAIT_MS)) over(p, WAIT_MS)
    expect(p.records).toHaveLength(1)
    return { state: p.records[0], at: p.clock.now }
  }

  it('the document that a load for a late part brings is told that as well, and both names are taken out with what they hold (Order 693, M9)', async () => {
    const r = await lateRecord()
    expect(Object.keys(r.state as object).sort()).toEqual([MARK, LATE].sort())
    const first = read({ state: r.state, now: r.at + 3000 })
    expect(first.told).toBe(true)
    expect(first.late).toBe(true)
    expect(first.entry.state).toBeNull()
    expect(first.written).toEqual([['']])
    // A load of the entry by the visitor's hand finds neither.
    const second = read({ state: first.entry.state, now: r.at + 4000 })
    expect(second.told).toBe(false)
    expect(second.late).toBe(false)
    // What the entry held beside them is kept.
    const kept = await lateRecord({ kept: 'by the page', list: [1, 2] })
    const third = read({ state: kept.state, now: kept.at + 1 })
    expect(third.late).toBe(true)
    expect(third.entry.state).toEqual({ kept: 'by the page', list: [1, 2] })
  })

  it('a record of any other load of the page’s own names no late part, and neither does one that ran out, one whose two times differ, or the name alone', async () => {
    const plain = record()
    expect(read({ state: plain.state, now: plain.at + 1 })).toMatchObject({ told: true, late: false })
    const r = await lateRecord()
    // Run out: neither is told, and both are taken out.
    const old = read({ state: r.state, now: r.at + LOAD_MS })
    expect(old).toMatchObject({ told: false, late: false })
    expect(old.entry.state).toBeNull()
    // Two times that differ, or a second name that holds no time: the load is told, the late part is not.
    for (const other of [r.at - 1, r.at + 1, String(r.at), true, null, {}]) {
      const d = read({ state: { [MARK]: r.at, [LATE]: other }, now: r.at + 1 })
      expect(d, String(other)).toMatchObject({ told: true, late: false })
      expect(d.entry.state, String(other)).toBeNull()
    }
    // The name alone is no record: nothing is told, and the entry is left as it is.
    const alone = read({ state: { [LATE]: r.at }, now: r.at + 1 })
    expect(alone).toMatchObject({ told: false, late: false })
    expect(alone.written).toEqual([])
    expect(alone.entry.state).toEqual({ [LATE]: r.at })
  })
})

describe('one more load when a part that came late has come whole (Order 693, M9)', () => {
  /**
   * What the loader hands the page where a wait of its runs out while a part is still asked for (src/loader/index.ts,
   * `stall`; tests/loader.test.ts): one promise, which the test settles. The page stays with its words because it
   * loaded itself a short time ago; the loads themselves are rows M9 of tools/promises.mjs.
   */
  const part = () => {
    let say: (whole: unknown) => void = () => undefined
    let fail: (why: unknown) => void = () => undefined
    const came = new Promise<unknown>((resolve, reject) => {
      say = resolve
      fail = reject
    })
    return { came, say, fail }
  }
  const made = (p: Page): string[] => [...p.loads, ...p.reloads]
  /** A document that the page loaded by itself half a minute ago, given up by its loader with a part in the air: it has said its words. */
  const stalled = (o: Opts = {}) => {
    const p = page({ loadedAgo: 30_000, ...o })
    const late = part()
    p.watch.late(late.came)
    const { kept } = p.lose()
    // The page stays as it stands: it asks for no context back, says its words once, and counts nothing.
    expect(kept).toBe(false)
    expect(p.told).toEqual({ stood: 1, cannot: 1 })
    expect(counted(p)).toEqual([])
    expect(made(p)).toEqual([])
    return { p, late }
  }

  it('the part comes whole: the page makes one load, of its entry, and the record of it names the late part with the time of the load', async () => {
    const { p, late } = stalled()
    late.say(true)
    await turn()
    expect(made(p)).toEqual(['https://globe.test/?quality=low&season=spring'])
    expect(p.records).toEqual([{ [MARK]: p.clock.now, [LATE]: p.clock.now }])
    expect(p.memory[MEMORY]).toBe(String(p.clock.now))
    // The words were said once and stand until the document goes; the load is given LOAD_MS to begin, as every load.
    expect(p.told.cannot).toBe(1)
    expect(counted(p)).toEqual([LOAD_MS])
  })

  it('no clock is in it: while the part has not come the page counts nothing and loads nothing, shown, hidden or shown again', async () => {
    const { p } = stalled()
    await turn()
    p.show('hidden')
    p.show('visible')
    await turn()
    expect(counted(p)).toEqual([])
    expect(p.waits).toEqual([])
    expect(made(p)).toEqual([])
    expect(p.told.cannot).toBe(1)
  })

  it('a part that ends in an error leaves the words: the promise says false, is refused, or says anything but true', async () => {
    for (const end of [(l: ReturnType<typeof part>) => l.say(false), (l: ReturnType<typeof part>) => l.fail(new Error('gone')), (l: ReturnType<typeof part>) => l.say('true'), (l: ReturnType<typeof part>) => l.say(1), (l: ReturnType<typeof part>) => l.say(undefined)]) {
      const { p, late } = stalled()
      end(late)
      await turn()
      p.show('hidden')
      p.show('visible')
      await turn()
      expect(made(p)).toEqual([])
      expect(p.waits).toEqual([])
      expect(p.told.cannot).toBe(1)
      expect(p.entry.state).toBeNull()
    }
  })

  it('the part came whole before the picture went: the page says no words and makes the load in their place, after the wait of every first loss', async () => {
    const p = page({ loadedAgo: 30_000 })
    const late = part()
    p.watch.late(late.came)
    late.say(true)
    await turn()
    expect(made(p)).toEqual([])
    const { kept } = p.lose()
    // As at a first loss: the context is asked back, and the wait for it runs.
    expect(kept).toBe(true)
    expect(p.told).toEqual({ stood: 1, cannot: 0 })
    expect(counted(p)).toEqual([WAIT_MS])
    over(p, WAIT_MS)
    expect(made(p)).toHaveLength(1)
    expect(p.records).toEqual([{ [MARK]: p.clock.now, [LATE]: p.clock.now }])
    expect(p.told.cannot).toBe(0)
  })

  it('a first loss is answered as it always was, whatever came of the part: its record names no late part', async () => {
    for (const when of ['before', 'after', 'never'] as const) {
      const p = page()
      const late = part()
      p.watch.late(late.came)
      if (when === 'before') late.say(true)
      await turn()
      p.lose()
      if (when === 'after') late.say(true)
      await turn()
      expect(made(p), when).toEqual([])
      over(p, WAIT_MS)
      expect(made(p), when).toHaveLength(1)
      expect(p.records, when).toEqual([{ [MARK]: p.clock.now }])
      expect(p.told.cannot, when).toBe(0)
    }
  })

  it('once: a second promise that says true after the load was asked for brings no second load', async () => {
    const { p, late } = stalled()
    const second = part()
    p.watch.late(second.came)
    late.say(true)
    await turn()
    expect(made(p)).toHaveLength(1)
    second.say(true)
    await turn()
    p.show('hidden')
    p.show('visible')
    expect(made(p)).toHaveLength(1)
  })

  it('a hidden tab is treated as at the page’s other loads: it loads nothing, and makes the load when it is shown', async () => {
    const { p, late } = stalled()
    p.show('hidden')
    late.say(true)
    await turn()
    expect(made(p)).toEqual([])
    expect(p.waits).toEqual([])
    p.show('visible')
    expect(made(p)).toHaveLength(1)
    expect(p.records).toEqual([{ [MARK]: p.clock.now, [LATE]: p.clock.now }])
    // A tab that was hidden when its picture went: the same.
    const away = stalled({ hidden: true })
    away.late.say(true)
    await turn()
    expect(made(away.p)).toEqual([])
    away.p.show('visible')
    expect(made(away.p)).toHaveLength(1)
  })

  it('a page that was told to stay loads nothing, before the part comes or after', async () => {
    const { p, late } = stalled()
    p.watch.stop()
    late.say(true)
    await turn()
    p.show('hidden')
    p.show('visible')
    expect(made(p)).toEqual([])
    expect(p.told.cannot).toBe(1)
    // Told to stay after the load was asked for and did not begin: what the load wrote is taken back whole.
    const again = stalled({ state: { kept: 1 } })
    const before = again.p.memory[MEMORY]
    again.late.say(true)
    await turn()
    expect(made(again.p)).toHaveLength(1)
    expect(again.p.entry.state).toEqual({ kept: 1, [MARK]: again.p.clock.now, [LATE]: again.p.clock.now })
    over(again.p, LOAD_MS)
    expect(again.p.entry.state).toEqual({ kept: 1 })
    expect(again.p.memory[MEMORY]).toBe(before)
    expect(again.p.win.location.href).toBe('https://globe.test/?quality=low&season=winter')
    expect(made(again.p)).toHaveLength(1)
  })

  it('a network that is gone is waited for as before, and one that does not answer is asked again: the load is made when one answers', async () => {
    const gone = stalled({ net: false })
    gone.late.say(true)
    await turn()
    expect(made(gone.p)).toEqual([])
    expect(gone.p.nets).toHaveLength(1)
    gone.p.online()
    expect(counted(gone.p)).toEqual([WAIT_MS])
    over(gone.p, WAIT_MS)
    expect(made(gone.p)).toHaveLength(1)
    expect(gone.p.records).toEqual([{ [MARK]: gone.p.clock.now, [LATE]: gone.p.clock.now }])

    const mute = stalled({ fetch: true })
    mute.late.say(true)
    await turn()
    // Right before the load the page asks for its own address, as before every load.
    expect(inAir(mute.p)).toBe(1)
    expect(made(mute.p)).toEqual([])
    mute.p.asks[0]!.refuse(new TypeError('Failed to fetch'))
    await turn()
    expect(made(mute.p)).toEqual([])
    expect(counted(mute.p)).toContain(STEP_MS)
    over(mute.p, STEP_MS)
    expect(inAir(mute.p)).toBe(1)
    mute.p.asks.at(-1)!.answer()
    await turn()
    expect(made(mute.p)).toHaveLength(1)
    expect(mute.p.records).toEqual([{ [MARK]: mute.p.clock.now, [LATE]: mute.p.clock.now }])
  })

  it('a document that stood behind its loader for longer than SOON_MS stays as before, and makes the one load when the part has come', async () => {
    const p = page({ loadedAgo: 1000 })
    p.watch.loads(new Promise(() => undefined))
    p.clock.now += 3 * SOON_MS
    const late = part()
    p.watch.late(late.came)
    expect(p.lose().kept).toBe(false)
    expect(p.told.cannot).toBe(1)
    late.say(true)
    await turn()
    expect(made(p)).toHaveLength(1)
    expect(p.records).toEqual([{ [MARK]: p.clock.now, [LATE]: p.clock.now }])
  })

  it('a page that cannot make the load stays with its words and leaves nothing behind', async () => {
    for (const o of [{ held: true }, { fixed: true }, { full: true }] as const) {
      const { p, late } = stalled(o)
      const before = p.memory[MEMORY]
      late.say(true)
      await turn()
      expect(made(p), JSON.stringify(o)).toEqual([])
      expect(p.told.cannot, JSON.stringify(o)).toBe(1)
      expect(p.entry.state, JSON.stringify(o)).toBeNull()
      expect(p.memory[MEMORY], JSON.stringify(o)).toBe(before)
    }
  })

  it('the app is not there yet when the picture goes: the part that came whole is answered when the app is', async () => {
    const p = page({ loadedAgo: 30_000, late: true })
    const late = part()
    p.watch.late(late.came)
    p.lose()
    late.say(true)
    await turn()
    expect(made(p)).toEqual([])
    p.watch.answerWith(p.answer)
    expect(p.told.cannot).toBe(1)
    expect(made(p)).toEqual([])
  })
})
