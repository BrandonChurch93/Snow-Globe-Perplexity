import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { liveRig, roomUnder } from '../src/app/framing'
import { ZOOM, Zoom, wheelOctaves } from '../src/app/zoom'
import { config } from '../src/config'
import type { AppBridge, AppState } from '../src/core/bridge'
import { AWAY, mountInterface } from '../src/ui/index'

/**
 * The controls at the nearest stop of the wheel (order 653 part 3 point 4, order 665 C). While the view is near they
 * step back, so that nothing lies over the foot of the globe; they come back when the wheel turns out, when a key is
 * pressed and when the pointer comes to their row, and they stay a while (src/ui/index.ts, `AWAY`).
 *
 * The interface is mounted here as it is written, on parts that only keep what they are told: this suite has no
 * browser. The wheel is the page's own (src/app/zoom.ts) and the share it has asked is what the page's state names as
 * `near` (src/app/app.ts). The menu is not part of this and is left out. What the mark `data-away` does to the row is
 * the style sheet's, and is read there: the opacity a browser computes from it is not measured in this suite.
 */

vi.mock('../src/ui/menu', () => ({ mountMenu: () => ({ toggle: () => {}, close: () => {}, isOpen: () => false, update: () => {} }) }))

type Hear = (e: unknown) => void

class Part {
  className = ''
  type = ''
  hidden = false
  innerHTML = ''
  textContent = ''
  width = 0
  height = 0
  offsetWidth = 0
  isContentEditable = false
  parentElement: Part | null = null
  box = { left: 0, top: 0, width: 0, height: 0 }
  readonly dataset: Record<string, string> = {}
  readonly vars = new Map<string, string>()
  readonly style = { setProperty: (name: string, value: string): void => void this.vars.set(name, value) }
  readonly attrs = new Map<string, string>()
  readonly parts: Part[] = []
  readonly heard = new Map<string, Set<Hear>>()
  readonly classList = { add: (): void => {}, remove: (): void => {} }
  constructor(readonly tag: string) {}
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value)
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name)
  }
  toggleAttribute(name: string, force?: boolean): boolean {
    const on = force ?? !this.attrs.has(name)
    if (on) this.attrs.set(name, '')
    else this.attrs.delete(name)
    return on
  }
  append(...parts: Part[]): void {
    for (const p of parts) {
      p.parentElement = this
      this.parts.push(p)
    }
  }
  remove(): void {}
  get childNodes(): Part[] {
    return [...this.parts]
  }
  contains(other: unknown): boolean {
    return other === this || this.parts.some((p) => p.contains(other))
  }
  addEventListener(type: string, fn: Hear): void {
    const set = this.heard.get(type) ?? new Set<Hear>()
    set.add(fn)
    this.heard.set(type, set)
  }
  removeEventListener(type: string, fn: Hear): void {
    this.heard.get(type)?.delete(fn)
  }
  getElementsByClassName(): Part[] {
    return []
  }
  getContext(): null {
    return null
  }
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return this.box
  }
  animate(): { cancel(): void; onfinish: null } {
    return { cancel: () => {}, onfinish: null }
  }
  querySelector(): null {
    return null
  }
  closest(): null {
    return null
  }
  matches(): boolean {
    return false
  }
  focus(): void {}
  blur(): void {}
}

/** A page 1280 x 720 with the row of controls along its lower edge, as the style sheet lays it. */
const ROW = { left: 0, top: 640, width: 1280, height: 56 }
const STAY_MS = AWAY.staySeconds * 1000

const rest: AppState = {
  ready: true,
  season: config.seasons[0] ?? 'winter',
  target: null,
  busy: false,
  quality: 'high',
  auto: true,
  soundAvailable: false,
  soundOn: false,
  reducedMotion: false,
  diagnostic: '',
  state: '',
  playing: 'live',
}

interface Mounted {
  ui: Part
  bar: Part
  /** The page's state changes, as the app tells the interface. */
  tell(patch: Partial<AppState>): void
  /** An event of the window. */
  fire(type: string, e: Record<string, unknown>): void
  /** The mark the script sets on the controls while they have stepped back. */
  away(): boolean
}

function mount(): Mounted {
  const page = new Part('window')
  const root = new Part('div')
  vi.stubGlobal('HTMLElement', Part)
  vi.stubGlobal('Element', Part)
  vi.stubGlobal('Node', Part)
  vi.stubGlobal('getComputedStyle', () => ({ fontWeight: '500', fontSize: '16px', fontFamily: 'Jost' }))
  vi.stubGlobal('document', {
    createElement: (tag: string) => new Part(tag),
    documentElement: new Part('html'),
    addEventListener: () => {},
    removeEventListener: () => {},
    visibilityState: 'visible',
    activeElement: null,
  })
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    addEventListener: (type: string, fn: Hear) => page.addEventListener(type, fn),
    removeEventListener: (type: string, fn: Hear) => page.removeEventListener(type, fn),
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  })
  let state: AppState = { ...rest }
  const hearers = new Set<(s: AppState) => void>()
  const nothing = (): void => {}
  const bridge: AppBridge = {
    state: () => state,
    subscribe: (fn) => {
      hearers.add(fn)
      return () => void hearers.delete(fn)
    },
    shake: nothing,
    goTo: nothing,
    setSound: nothing,
    setQuality: nothing,
    setSeason: nothing,
    setState: nothing,
    setDiagnostic: nothing,
    play: nothing,
    activity: nothing,
  }
  mountInterface(root as unknown as HTMLElement, bridge)
  const ui = root.parts[0]
  if (!ui) throw new Error('the interface did not come to its root')
  // The row is the part that holds the season marks, the shake and the sound.
  const bar = ui.parts.find((p) => p.parts.length === 3)
  if (!bar) throw new Error('the interface has no row of controls')
  bar.box = { ...ROW }
  return {
    ui,
    bar,
    tell(patch) {
      state = { ...state, ...patch }
      for (const fn of [...hearers]) fn(state)
    },
    fire(type, e) {
      for (const fn of [...(page.heard.get(type) ?? [])]) fn(e)
    },
    away: () => ui.attrs.has('data-away'),
  }
}

/** The wheel of a page 1920 x 1080 at rest, as the app holds it: the camera of the frame gives it its two stops. */
function wheel(): { zoom: Zoom; notch(inward: boolean): void; near(): number | undefined } {
  const [w, h] = [config.formats.hd.width, config.formats.hd.height]
  const zoom = new Zoom()
  zoom.rig(liveRig(w / h, 0, 0, roomUnder(h, null, w)), w / h, h)
  return {
    zoom,
    // One notch of a wheel with notches: forward comes nearer.
    notch: (inward) => zoom.ask(wheelOctaves(inward ? -ZOOM.notchPx : ZOOM.notchPx, 0, false, h)),
    // What the page's state names (src/app/app.ts): the share the wheel has asked, and nothing at the farthest stop.
    near: () => (zoom.asked > 0 ? zoom.asked : undefined),
  }
}

/** Turns the wheel one notch and tells the interface what the page's state then names. Gives the share asked. */
function turn(m: Mounted, w: ReturnType<typeof wheel>, inward: boolean, at: number): number {
  w.notch(inward)
  m.fire('wheel', { type: 'wheel', timeStamp: at })
  m.tell({ near: w.near() })
  return w.zoom.asked
}

/** Turns the wheel in until the view is at its nearest stop. Gives the notches it took. */
function toNearest(m: Mounted, w: ReturnType<typeof wheel>): number {
  let notches = 0
  while (w.zoom.asked < 1) {
    if (++notches > 64) throw new Error('the wheel never came to its nearest stop')
    turn(m, w, true, notches * 1000)
  }
  return notches
}

const key = (name: string, repeat = false): Record<string, unknown> => ({ type: 'keydown', key: name, repeat, defaultPrevented: false, ctrlKey: false, metaKey: false, altKey: false, target: null, preventDefault: () => {} })
const pointer = (y: number, at: number): Record<string, unknown> => ({ type: 'pointermove', pointerType: 'mouse', clientX: 640, clientY: y, timeStamp: at })

describe('the controls at the nearest stop of the wheel', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('are told the share the wheel has asked, and nothing at the farthest stop', () => {
    expect(readFileSync('src/app/app.ts', 'utf8')).toContain("near: !gone && playing === 'live' && zoom.asked > 0 ? zoom.asked : undefined")
    const w = wheel()
    expect(w.zoom.span).toBeGreaterThan(ZOOM.octavesPerNotch)
    expect(w.near()).toBeUndefined()
    w.notch(true)
    expect(w.near()).toBeCloseTo(ZOOM.octavesPerNotch / w.zoom.span, 12)
    w.notch(false)
    expect(w.near()).toBeUndefined()
  })

  it('stand at the farthest stop and step back from the first notch to the nearest stop', () => {
    const m = mount()
    const w = wheel()
    expect(m.bar.hidden).toBe(false)
    expect(m.away()).toBe(false)
    const first = turn(m, w, true, 1000)
    expect(first).toBeGreaterThan(0)
    expect(first).toBeLessThan(1)
    expect(m.away()).toBe(true)
    const notches = 1 + toNearest(m, w)
    expect(notches).toBe(Math.ceil(w.zoom.span / ZOOM.octavesPerNotch))
    expect(w.zoom.asked).toBe(1)
    expect(m.away()).toBe(true)
    // They stay back for as long as the view stays there: nothing but the visitor calls them.
    vi.advanceTimersByTime(60_000)
    expect(m.away()).toBe(true)
  })

  it('come back at once when the wheel leaves the nearest stop, stay their time, and step back again while the view is still near', () => {
    const m = mount()
    const w = wheel()
    toNearest(m, w)
    expect(m.away()).toBe(true)
    const left = turn(m, w, false, 100_000)
    expect(left).toBeLessThan(1)
    expect(left).toBeGreaterThan(0)
    // Read at once, read at the last millisecond of the stay, and read when it is over.
    expect(m.away()).toBe(false)
    vi.advanceTimersByTime(STAY_MS - 1)
    expect(m.away()).toBe(false)
    vi.advanceTimersByTime(1)
    expect(m.away()).toBe(true)
  })

  it('stay for the whole time after the last notch out, not after the first', () => {
    const m = mount()
    const w = wheel()
    toNearest(m, w)
    turn(m, w, false, 100_000)
    vi.advanceTimersByTime(2000)
    expect(turn(m, w, false, 102_000)).toBeGreaterThan(0)
    vi.advanceTimersByTime(STAY_MS - 1)
    expect(m.away()).toBe(false)
    vi.advanceTimersByTime(1)
    expect(m.away()).toBe(true)
  })

  it('come back and stay when the wheel has turned out to the farthest stop, and step back at the next notch in', () => {
    const m = mount()
    const w = wheel()
    toNearest(m, w)
    let at = 100_000
    while (w.zoom.asked > 0) {
      turn(m, w, false, (at += 100))
      expect(m.away()).toBe(false)
    }
    expect(w.near()).toBeUndefined()
    vi.advanceTimersByTime(60_000)
    expect(m.away()).toBe(false)
    turn(m, w, true, (at += 60_000))
    expect(m.away()).toBe(true)
  })

  it('do not come back for a wheel that turns further in', () => {
    const m = mount()
    const w = wheel()
    turn(m, w, true, 1000)
    expect(m.away()).toBe(true)
    turn(m, w, true, 2000)
    expect(m.away()).toBe(true)
  })

  it('come back for a key and stay their time, and not again for the repeats of a held key', () => {
    const m = mount()
    const w = wheel()
    toNearest(m, w)
    m.fire('keydown', key('Shift'))
    expect(m.away()).toBe(false)
    vi.advanceTimersByTime(STAY_MS - 1)
    expect(m.away()).toBe(false)
    vi.advanceTimersByTime(1)
    expect(m.away()).toBe(true)
    m.fire('keydown', key('Shift', true))
    expect(m.away()).toBe(true)
  })

  it('come back when the pointer comes within reach of their row, stay while it is there, and stay their time after it has left', () => {
    const m = mount()
    const w = wheel()
    toNearest(m, w)
    const reach = ROW.top - AWAY.reachPx
    m.fire('pointermove', pointer(reach - 1, 200_000))
    expect(m.away()).toBe(true)
    m.fire('pointermove', pointer(reach, 201_000))
    expect(m.away()).toBe(false)
    vi.advanceTimersByTime(60_000)
    expect(m.away()).toBe(false)
    m.fire('pointermove', pointer(reach - 1, 262_000))
    expect(m.away()).toBe(false)
    vi.advanceTimersByTime(STAY_MS - 1)
    expect(m.away()).toBe(false)
    vi.advanceTimersByTime(1)
    expect(m.away()).toBe(true)
  })

  it('are out of sight and out of reach by the mark alone, over the time the script names', () => {
    expect(AWAY).toEqual({ reachPx: 96, staySeconds: 2.6, outSeconds: 0.6 })
    const m = mount()
    expect(m.ui.vars.get('--away-out')).toBe(`${AWAY.outSeconds}s`)
    const css = readFileSync('src/ui/ui.module.css', 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\s+/g, ' ')
    const marked = '.ui[data-away]:not(:has(:focus-visible))'
    // The mark takes the row's opacity to none over the script's time, and the row takes no press meanwhile.
    expect(css).toContain(`${marked} { --dim: 0; --fade: var(--away-out, 0.6s); }`)
    expect(css).toContain(`${marked} .bar, ${marked} .bar * { pointer-events: none; }`)
    expect(css).toContain(`${marked} .bar::before { opacity: 0; }`)
    expect(css).toContain('.bar::before { transition: opacity var(--fade) ease-out; }')
    // Each of the three controls of the row takes its opacity from that one value and moves to it over that one time.
    for (const part of ['marks', 'sound', 'shake']) {
      const rules = [...css.matchAll(new RegExp(`\\.${part} \\{[^}]*\\}`, 'g'))].map((found) => found[0])
      const own = rules.filter((rule) => rule.includes('opacity: var(--dim);'))
      expect(own.length, part).toBe(1)
      expect(own[0], part).toMatch(/transition: opacity var\(--fade\) ease-out[,;]/)
    }
  })
})
