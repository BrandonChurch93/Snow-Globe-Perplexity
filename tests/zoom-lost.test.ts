import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { framingOfRig, liveRig, roomUnder, standBack, type Shaking } from '../src/app/framing'
import { ContextWatch, HOLD_MS, LOAD_MS, MEMORY, WAIT_MS, type LossPage } from '../src/app/lost'
import { ZOOM, Zoom } from '../src/app/zoom'
import { config } from '../src/config'
import type { Rig } from '../src/film/moves'

/**
 * The drawing is lost while the wheel has the view near (src/app/zoom.ts, `home`), and the page loads itself again
 * (src/app/lost.ts). The still comes back to its own size in one move, and the load waits for the end of it: a
 * browser that gives the context back at once would otherwise have the page loaded in the middle of the way, and the
 * page that opens shows the still at its own size. It is the move's own end that is waited for and not a count of
 * its length: a browser that is busy with the lost context starts the move late. Here the watch and the wheel are
 * put together as the app puts them (src/app/app.ts, `stand`), with a canvas, a tab, its timers and the move of its
 * layer, all of which the test holds.
 */

const hd = config.formats.hd
const a = hd.width / hd.height
const bar = config.film.beatsPerBar
const far = (at: Shaking | null = null): Rig => liveRig(a, 0, 0, roomUnder(hd.height, null, hd.width), at)

/** A wheel that has come as near as it goes: two seconds of turning, three of rest. */
function near(): Zoom {
  const zoom = new Zoom()
  const rig = far()
  zoom.rig(rig, a, hd.height)
  for (let i = 0; i < 150; i++) {
    if (i < 60) zoom.ask(0.1, null)
    zoom.tick(1 / 30)
    zoom.rig(rig, a, hd.height)
  }
  return zoom
}

/** A layer whose move the test ends: the browser says so by `onfinish`, or by `oncancel` where the move is taken away. */
const layer = () => {
  const move: { onfinish: (() => void) | null; oncancel: (() => void) | null } = { onfinish: null, oncancel: null }
  const animate = vi.fn(() => move)
  return { animate, end: (): void => move.onfinish?.(), cancel: (): void => move.oncancel?.(), el: { style: {} as Record<string, string>, animate } as unknown as HTMLElement }
}
const own = () => framingOfRig(far(), hd.width, hd.height).globe

interface Opts {
  /** The wheel of the page: left out, one that never turned. */
  zoom?: Zoom
  reduced?: boolean
  /** A browser that has fetch: the test holds each request and answers it. */
  fetch?: boolean
  /** The browser says that it is on no network. */
  offline?: boolean
  /** When the page last loaded itself after a loss, in ms before now. */
  loadedAgo?: number
}

/** A tab as the watch needs it. Every timer the page sets is kept with its length, in the order it was set. */
function tab(o: Opts = {}) {
  const heard: Record<string, ((e: Event) => void)[]> = {}
  const shown: (() => void)[] = []
  const waits: { over: () => void; ms: number }[] = []
  const loads: string[] = []
  const asks: { answer: () => void }[] = []
  const memory: Record<string, string> = {}
  const now = 1_700_000_000_000
  const told = { stood: 0, cannot: 0 }
  if (o.loadedAgo !== undefined) memory[MEMORY] = String(now - o.loadedAgo)
  const canvas = { addEventListener: (type: string, fn: (e: Event) => void): void => void (heard[type] ??= []).push(fn), getContext: (): null => null }
  const doc = { visibilityState: 'visible' as DocumentVisibilityState, addEventListener: (_type: string, fn: () => void): void => void shown.push(fn) }
  const href = 'https://globe.test/?quality=low&season=winter'
  const page: LossPage = {
    location: { href, reload: (): void => void loads.push(href) },
    // The tab's entry of the history: the page writes the record of its load into it (src/app/lost.ts, `load`).
    history: { state: null, replaceState: (): void => {} },
    sessionStorage: {
      getItem: (key: string): string | null => memory[key] ?? null,
      setItem: (key: string, value: string): void => void (memory[key] = value),
      removeItem: (key: string): void => void delete memory[key],
    },
    document: doc as unknown as LossPage['document'],
    navigator: { onLine: !o.offline },
    addEventListener: (): void => {},
    setTimeout: (over: () => void, ms: number): number => waits.push({ over, ms }),
    clearTimeout: (): void => {},
  }
  if (o.fetch) page.fetch = (): PromiseLike<unknown> => new Promise((answer) => void asks.push({ answer: () => answer(null) }))
  const watch = new ContextWatch(canvas as unknown as HTMLCanvasElement, page, () => now)
  const zoom = o.zoom ?? new Zoom()
  const still = layer()
  // As the app answers a loss: the still is laid, the wheel brings it home, and the watch is told when it has come.
  watch.answerWith({
    stand: (): string => {
      told.stood++
      watch.hold(zoom.home(still.el, own, hd.width, hd.height, o.reduced === true))
      return 'winter'
    },
    cannot: (): void => void told.cannot++,
  })
  const fire = (type: string): void => {
    const e = { preventDefault: (): void => {}, stopImmediatePropagation: (): void => {} }
    for (const fn of heard[type] ?? []) fn(e as unknown as Event)
  }
  const show = (state: DocumentVisibilityState): void => {
    doc.visibilityState = state
    for (const fn of shown) fn()
  }
  return { watch, zoom, still, waits, loads, asks, told, memory, show, lose: () => fire('webglcontextlost'), giveBack: () => fire('webglcontextrestored') }
}

/** Lets the promises that are settled run. */
const turn = (): Promise<void> => new Promise((done) => setTimeout(done, 0))

describe('the wheel: when the still of a lost drawing has come to its place', () => {
  it('gives the end of its one move when the view was near, and nothing where nothing moves', async () => {
    const l = layer()
    const come = near().home(l.el, own, hd.width, hd.height, false)
    expect(come).not.toBeNull()
    expect(l.animate).toHaveBeenCalledTimes(1)
    expect((l.animate.mock.calls[0] as unknown as [unknown, { duration: number }])[1].duration).toBe(ZOOM.homeMs)
    // It settles when the browser says that the move has ended, and not before.
    let came = false
    void come!.then(() => void (came = true))
    await turn()
    expect(came).toBe(false)
    l.end()
    await turn()
    expect(came).toBe(true)
    // A move that is taken away has ended too.
    const gone = layer()
    let left = false
    void near().home(gone.el, own, hd.width, hd.height, false)!.then(() => void (left = true))
    gone.cancel()
    await turn()
    expect(left).toBe(true)
    // With reduced motion, at the farthest stop, without a layer, and on a browser whose layer cannot move.
    expect(near().home(layer().el, own, hd.width, hd.height, true)).toBeNull()
    const rested = new Zoom()
    rested.rig(far(), a, hd.height)
    expect(rested.home(layer().el, own, hd.width, hd.height, false)).toBeNull()
    expect(near().home(null, own, hd.width, hd.height, false)).toBeNull()
    expect(near().home({ style: {} } as unknown as HTMLElement, own, hd.width, hd.height, false)).toBeNull()
    // In the middle of a shake the camera is the page's own: nothing moves.
    const shaken = near()
    const at: Shaking = { beat: bar / 2, sinceLanding: 1e9 }
    expect(standBack(at)).toBe(1)
    shaken.rig(far(at), a, hd.height, at)
    expect(shaken.home(layer().el, own, hd.width, hd.height, false)).toBeNull()
  })
})

describe('the wheel: the load after a lost drawing waits for the still', () => {
  it('a context given back while the still is on its way loads nothing before the still has come, and loads once when it has', async () => {
    const p = tab({ zoom: near() })
    p.lose()
    expect(p.told.stood).toBe(1)
    expect(p.still.animate).toHaveBeenCalledTimes(1)
    // The limit of the still's way first, then the wait for the context, which is counted from the loss as it was.
    expect(p.waits.map((w) => w.ms)).toEqual([HOLD_MS, WAIT_MS])
    p.giveBack()
    await turn()
    expect(p.loads).toEqual([])
    expect(p.memory[MEMORY]).toBeUndefined()
    p.still.end()
    await turn()
    expect(p.loads).toEqual(['https://globe.test/?quality=low&season=winter'])
    expect(p.memory[MEMORY]).toBeDefined()
    // Nothing that follows loads it a second time, and no other timer was set but the time the load is given to begin.
    p.waits[0]!.over()
    p.waits[1]!.over()
    p.giveBack()
    p.show('visible')
    await turn()
    expect(p.loads).toHaveLength(1)
    expect(p.waits.map((w) => w.ms)).toEqual([HOLD_MS, WAIT_MS, LOAD_MS])
    expect(p.told.cannot).toBe(0)
  })

  it('waits for the end of the move and counts no length: a move that the browser starts late is waited for as long as it takes', async () => {
    const p = tab({ zoom: near() })
    p.lose()
    p.giveBack()
    // No timer of the move's length is set: the wait for the context is over, the move is not, and nothing loads.
    expect(p.waits.map((w) => w.ms)).not.toContain(ZOOM.homeMs)
    p.waits[1]!.over()
    await turn()
    expect(p.loads).toEqual([])
    p.still.end()
    await turn()
    expect(p.loads).toHaveLength(1)
  })

  it('a move that never ends holds the page no longer than its limit', async () => {
    expect(HOLD_MS).toBeGreaterThanOrEqual(2 * ZOOM.homeMs)
    expect(HOLD_MS).toBeLessThan(WAIT_MS)
    const p = tab({ zoom: near() })
    p.lose()
    p.giveBack()
    await turn()
    expect(p.loads).toEqual([])
    p.waits[0]!.over()
    expect(p.loads).toHaveLength(1)
    // The move that ends after all, and one that is taken away, load nothing more.
    p.still.end()
    p.still.cancel()
    await turn()
    expect(p.loads).toHaveLength(1)
  })

  it('the request before the load waits with it: nothing is asked of the network while the still is on its way', async () => {
    const p = tab({ zoom: near(), fetch: true })
    p.lose()
    p.giveBack()
    await turn()
    expect(p.asks).toHaveLength(0)
    p.still.end()
    await turn()
    expect(p.asks).toHaveLength(1)
    expect(p.loads).toEqual([])
    p.asks[0]!.answer()
    await turn()
    expect(p.loads).toHaveLength(1)
    expect(p.asks).toHaveLength(1)
  })

  it('a context given back after the still has come loads at once, as it did', async () => {
    const p = tab({ zoom: near() })
    p.lose()
    p.still.end()
    await turn()
    expect(p.loads).toEqual([])
    expect(p.waits).toHaveLength(2)
    p.giveBack()
    expect(p.loads).toHaveLength(1)
  })

  it('a context that is not given back: the page loads when its wait is over, no later than it did', async () => {
    const p = tab({ zoom: near() })
    p.lose()
    p.still.end()
    await turn()
    expect(p.loads).toEqual([])
    p.waits[1]!.over()
    expect(p.loads).toHaveLength(1)
    expect(p.waits.map((w) => w.ms)).toEqual([HOLD_MS, WAIT_MS, LOAD_MS])
  })

  it('at the farthest stop and with reduced motion nothing is held: no timer more, and the load at once when the context is back', () => {
    for (const o of [{}, { zoom: near(), reduced: true }] as Opts[]) {
      const p = tab(o)
      p.lose()
      expect(p.still.animate).not.toHaveBeenCalled()
      expect(p.waits.map((w) => w.ms)).toEqual([WAIT_MS])
      p.giveBack()
      expect(p.loads).toHaveLength(1)
    }
  })

  it('a tab that is hidden when the still has come loads when it is shown', async () => {
    const p = tab({ zoom: near() })
    p.lose()
    p.giveBack()
    p.show('hidden')
    p.still.end()
    await turn()
    expect(p.loads).toEqual([])
    p.show('visible')
    expect(p.loads).toHaveLength(1)
  })

  it('a tab that was hidden is given the limit anew when it is shown, and the limit from before counts no more', async () => {
    const p = tab({ zoom: near() })
    p.lose()
    p.giveBack()
    p.show('hidden')
    p.show('visible')
    expect(p.waits.map((w) => w.ms)).toEqual([HOLD_MS, WAIT_MS, HOLD_MS])
    // The limit that was set at the loss ends now: the still that moves since the tab is shown is waited for on.
    p.waits[0]!.over()
    await turn()
    expect(p.loads).toEqual([])
    p.waits[2]!.over()
    expect(p.loads).toHaveLength(1)
  })

  it('a drawing that is lost in a hidden tab: the limit that ends there frees nothing, and the tab that is shown waits for its still', async () => {
    const p = tab({ zoom: near() })
    p.show('hidden')
    p.lose()
    expect(p.still.animate).toHaveBeenCalledTimes(1)
    // A hidden tab runs no wait for its context: its one timer is the limit of the still.
    expect(p.waits.map((w) => w.ms)).toEqual([HOLD_MS])
    p.giveBack()
    p.waits[0]!.over()
    await turn()
    p.show('visible')
    await turn()
    expect(p.loads).toEqual([])
    expect(p.waits.map((w) => w.ms)).toEqual([HOLD_MS, HOLD_MS])
    p.still.end()
    await turn()
    expect(p.loads).toHaveLength(1)
  })

  it('a page that stays says its words at once, while the still is on its way, and the end of the way loads nothing', async () => {
    // No network at the loss, and a second loss soon after a load of the page's own.
    for (const o of [{ offline: true }, { loadedAgo: 1500 }] as Opts[]) {
      const p = tab({ zoom: near(), ...o })
      p.lose()
      expect(p.still.animate).toHaveBeenCalledTimes(1)
      expect(p.told).toEqual({ stood: 1, cannot: 1 })
      p.giveBack()
      p.still.end()
      await turn()
      for (const w of p.waits) w.over()
      expect(p.loads).toEqual([])
      expect(p.told.cannot).toBe(1)
    }
  })

  it('is told by the app where it lays the still, and by nothing else', () => {
    const root = path.resolve(__dirname, '..')
    const app = fs.readFileSync(path.join(root, 'src', 'app', 'app.ts'), 'utf8')
    const stand = app.slice(app.indexOf('    stand(): string {\n'), app.indexOf('    cannot(): void {\n'))
    expect(stand).toContain("      d.context?.hold(zoom.home(document.getElementById('first'), ")
    // After the still is placed, and before the canvas goes from over it.
    expect(stand.indexOf('placeStill()')).toBeLessThan(stand.indexOf('d.context?.hold('))
    expect(stand.indexOf('d.context?.hold(')).toBeLessThan(stand.indexOf('delete canvas.dataset.live'))
    expect(app.match(/context\?\.hold\(/g)).toHaveLength(1)
    expect(app.match(/zoom\.home\(/g)).toHaveLength(1)
    // The watch knows nothing of the wheel: it is told when the still has come.
    expect(fs.readFileSync(path.join(root, 'src', 'app', 'lost.ts'), 'utf8')).not.toMatch(/from '\.\/zoom'/)
  })
})
