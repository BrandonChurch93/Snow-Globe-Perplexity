import { LATE, LOAD_MS, MARK, MEMORY } from './mark'

/**
 * A browser may take the WebGL context away: a phone short of memory, a tab long in the background, a graphics process
 * that is started again. three answers a context that comes back by making its own state again, while every program,
 * picture and buffer the page made belongs to the context that is gone: a page that drew on wrote warnings and errors
 * by the dozen and showed nothing. Here the page stands instead. From the loss on nothing asks the card, the still of
 * the season on show lies where the picture was, and the page is loaded again at that season, once: when the browser
 * gives the context back, or after `WAIT_MS` without it. A page that loses its context within `SOON_MS` of such a
 * load is not loaded again: it keeps its still and says that the globe stopped drawing. So does a page that cannot
 * read when it last loaded itself, one whose load cannot be made, and one whose load was asked for and has not begun
 * `LOAD_MS` later: such a page takes back what it wrote for that load. A page whose browser is on no network stays in
 * the same way, with its words at once, and is loaded once, the wait after the browser says that the network is back.
 * And a browser may say that it is on a network where nothing answers: right before its one load, and only there, the
 * page asks for its own address, and makes the load when anything answers. Where nothing does it stays in the same way
 * again and asks from time to time. A still that is on its way to its place when the context comes back is waited
 * for: the page asks and loads when the still has come (`hold`). The time a page stands behind its pre-loader is not
 * counted as time since its load (`loads`). A page that stays only because it loaded itself a short time ago, after a
 * load that was given up for a part that did not come, makes one more load when that part has come whole (`late`).
 */

/** How long a page that is shown waits for its context before it is loaded again without one. A browser that gives a context back does so within a second or two. */
export const WAIT_MS = 4000
/** A loss this soon after a load the page made by itself is not answered with another: about twice the time a slow machine takes to make the whole page. */
export const SOON_MS = 120_000
/**
 * Where the time of that load is kept (`MEMORY`), how the document that is loaded next is told that this page loaded it
 * (`MARK`), that it did so for a part that came late (`LATE`), and how long a load that was asked for is given to
 * begin (`LOAD_MS`). They stand in src/app/mark.ts, which the build reads as well, and are handed on from here.
 */
export { LATE, LOAD_MS, MARK, MEMORY }
/** How long the request that the page makes right before its load is given to be answered. */
export const ANSWER_MS = 4000
/** From one such request to the next, while none is answered and the page is shown. */
export const STEP_MS = 15_000
/**
 * How long at most a page that is shown waits for a still that is on its way to its place (`hold`). The move the app
 * makes is 600 ms long (src/app/zoom.ts), and a browser that is busy with the lost context begins it late.
 */
export const HOLD_MS = 2000

const COMPLETION_STATUS_KHR = 0x91b1

export interface LossAnswer {
  /** Stops all that asks the card, lays the still, and says which season it is the still of. */
  stand(): string
  /** The page stays as it stands and shows the notice, in the words of a globe that stopped drawing (src/copy.ts, `lost`). */
  cannot(): void
}

export interface LossPage {
  location: Pick<Location, 'href' | 'reload'>
  /** The tab's entry of the history: its state lives through a load of the entry, and its address is written with it. */
  history: Pick<History, 'state' | 'replaceState'>
  sessionStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  document: Pick<Document, 'visibilityState' | 'addEventListener'>
  /** What the browser says of the network. Only a plain `false` is no network: a browser that does not say is taken to be on one. */
  navigator: { readonly onLine?: unknown }
  addEventListener(type: 'online', heard: () => void, how: { once: true }): void
  /** The browser shows the page: `persisted` where it brought it back from its cache of pages. */
  addEventListener(type: 'pageshow', heard: (e: { persisted?: boolean }) => void): void
  setTimeout(fn: () => void, ms: number): number
  clearTimeout(timer: number): void
  /** A browser that has none is asked nothing: its page loads without the request. */
  fetch?(address: string, how: RequestInit): PromiseLike<unknown>
}

/**
 * No call reaches the card from here on, whoever makes it and whenever: a timer of three's, a promise that was on its
 * way. Once the context is back its old objects are not, and each such call would be a warning of the browser's.
 * three asks every 10 ms whether a program it links aside is done, for as long as it is not: it is told yes.
 */
function quiet(gl: unknown): void {
  if (!gl) return
  const card = gl as Record<string, unknown>
  for (const name in card) {
    if (typeof card[name] !== 'function') continue
    if (name === 'isContextLost') card[name] = () => true
    else if (name === 'getProgramParameter') card[name] = (_program: unknown, what: number) => (what === COMPLETION_STATUS_KHR ? true : null)
    else card[name] = () => null
  }
}

/**
 * Whether this tab loaded itself after a loss, however long ago. Such a tab drew the globe before: a notice there says
 * that the globe stopped, never that the browser cannot draw.
 */
export function drewBefore(page: Pick<LossPage, 'sessionStorage'> = window): boolean {
  try {
    return page.sessionStorage.getItem(MEMORY) !== null
  } catch {
    return false
  }
}

/**
 * Whether the context of this canvas was born and then lost (Order 680, S1). A canvas hands out the context it holds,
 * the same one each time, and a lost one says so of itself. Such a page is not in a browser that cannot draw: its globe
 * stopped drawing. A canvas that holds no context would be asked to make one here: the caller asks only where one was made.
 */
export function bornThenLost(canvas: { getContext(id: 'webgl2'): { isContextLost(): boolean } | null }): boolean {
  try {
    return canvas.getContext('webgl2')?.isContextLost() === true
  } catch {
    return false
  }
}

export class ContextWatch {
  lost = false
  private answer: LossAnswer | null = null
  private season: string | null = null
  private stays = false
  private back = false
  private waiting = false
  private waited = false
  /** Which wait counts: one that was begun before the network went and came back is not it. */
  private turn = 0
  /** The network has come back: the wait is run whole, whether the context is back or not. */
  private settling = false
  private over = false
  private said = false
  /** The page was told to stay (`stop`): nothing is waited for and nothing is loaded from here on. */
  private ended = false
  /** The tab's entry and the time in its memory as they were before `load` wrote into them: null where no load is asked for. */
  private wrote: { state: unknown; href: string; memory: string | null } | null = null
  /** Whether the page listens for the network: one listener at a time. */
  private listens = false
  /** How many requests the page has made, and which of them is in the air: 0 where none is. */
  private asked = 0
  private air = 0
  /** Gives up the request that is in the air: its limit is cleared and the browser is told to end it. */
  private drop: (() => void) | null = null
  /** Nothing answered the last request: the page asks again, step by step, while it is shown. */
  private unanswered = false
  private step: number | null = null
  /** The still is on its way to its place (`hold`): no request and no load is made before it has come. */
  private held = false
  /** The limit of that wait that counts: one that was set before the tab was hidden counts no more. */
  private span = 0
  /** When this document went behind its loader, and when it was opened (`loads`): null where it did not, or is not yet. */
  private shut: number | null = null
  private open: number | null = null
  /** The part that a load was given up for has come whole (`late`): the page does not stay for a load of a short time ago. */
  private whole = false
  /** The words stand for that reason alone, a load of a short time ago (`begin`, `again`). */
  private recent = false
  /** The load that is asked for is made where the page would else have stayed for that reason: its record says so (`load`). */
  private pardoned = false

  /** The listeners go on the canvas before the renderer is made: they are heard first, and three's own are not heard at all. */
  constructor(
    canvas: HTMLCanvasElement,
    private readonly page: LossPage = window,
    private readonly now: () => number = Date.now,
  ) {
    canvas.addEventListener('webglcontextlost', (e) => {
      e.stopImmediatePropagation()
      if (this.lost) return void e.preventDefault()
      this.lost = true
      // A part that came late and whole is not answered with the words (`late`).
      this.stays = !this.whole && this.soon()
      // A browser gives back only a context it was asked to keep, and a page that stays as it is asks for none.
      if (!this.stays) e.preventDefault()
      try {
        quiet(canvas.getContext('webgl2'))
      } catch {
        // A canvas that cannot be asked for its context: the page stands all the same (Order 688, A1).
      }
      this.begin()
    })
    canvas.addEventListener('webglcontextrestored', (e) => {
      e.stopImmediatePropagation()
      this.back = true
      this.move()
    })
    page.document.addEventListener('visibilitychange', () => this.seen())
    // A page that the browser brings back from its cache of pages after a loss began no document, and none is on its
    // way: it stays, and says so (Order 688, A1).
    page.addEventListener('pageshow', (e) => {
      if (e.persisted === true && this.lost) this.stop()
    })
  }

  /** What the app does at a loss. Told at once where the context went before the app was there. */
  answerWith(answer: LossAnswer): void {
    this.answer = answer
    if (this.lost) this.begin()
  }

  /**
   * The app says that the still it has just laid is on its way to its place, and `come` settles when it has come: a
   * view that was nearer than the still's own comes back to it in one move (src/app/app.ts, `stand`). A browser that
   * gives the context back at once would have the page loaded in the middle of that way, and the page that opens
   * shows the still at its own size: a jump from a size on the way. So the request and the load wait until the still
   * has come, and the page then goes on from where it stands. A move that never ends holds a page that is shown no
   * longer than `HOLD_MS`. Nothing else waits: a page that stays says its words at once, and the wait for a context
   * that does not come back runs meanwhile.
   */
  hold(come: PromiseLike<unknown> | null): void {
    if (this.held || !come) return
    this.held = true
    const on = (): void => this.free()
    void come.then(on, on)
    this.bound()
  }

  /**
   * The page stands behind a loader until `opened` settles (src/loader/index.ts): everything is loaded up front, and on
   * a slow machine that takes longer than `SOON_MS`. The time a document spends there is not counted (`soon`). A
   * document that the page loaded by itself and that loses its context before it was opened stays, however long its
   * load took, and what is left of `SOON_MS` runs from the moment it is opened. Counted as before, a second load that
   * took longer than `SOON_MS` and lost its context was answered with a third, and so on without end.
   */
  loads(opened: PromiseLike<unknown>): void {
    if (this.shut !== null) return
    this.shut = this.now()
    void opened.then(
      () => void (this.open = this.now()),
      () => undefined,
    )
  }

  /**
   * The load was given up because a part of the page did not come within the loader's waits (src/loader/index.ts,
   * `stall`), and `came` says, when it settles, whether every request that was in the air at that moment has ended
   * whole (Order 693, M9). A part that comes late but whole still ends in the globe. Where the page stays, or would
   * stay, only because it loaded itself a short time ago (`soon`), it makes one more load, by the way of its other
   * loads: a hidden tab loads when it is shown, a network that is gone or does not answer is waited for and asked as
   * before, and the load is of the entry, with its record (`load`). No clock is in this: a request that never ends
   * leaves the page with its words, and so does one that ends in an error. The document that such a load brings is
   * told so (`LATE`), and its loader hands the page no part to wait for: there is one such load, and no further one.
   * A page that was told to stay (`stop`) loads nothing, and neither does one that stays for another reason: a load
   * that could not be made, a memory that cannot be read.
   */
  late(came: PromiseLike<unknown>): void {
    const on = (whole: unknown): void => {
      if (whole !== true || this.whole) return
      this.whole = true
      if (!this.recent || this.ended) return
      // The words stand for a load of a short time ago, and for nothing else: the page goes on from where it stands.
      // The context is not waited for: a page that stays has asked for none back.
      this.recent = false
      this.over = false
      this.waited = true
      this.move()
    }
    void came.then(on, () => undefined)
  }

  /**
   * The page cannot go on, and nothing told it so or what it was told brought no document (Order 688, A1): a loss that
   * could not be signalled, a load that was asked for and never began, a page that the browser brings back from its
   * cache of pages while it was held behind its loader. The page stands as at a loss, where it does not stand yet,
   * and stays, with its words, at once. Nothing is waited for and nothing is loaded after it.
   */
  stop(): void {
    if (this.ended) return
    this.ended = true
    this.lost = true
    this.over = true
    this.unanswered = false
    this.turn++
    this.rest()
    this.quit()
    // A load that was asked for and did not begin leaves nothing behind (Order 693, M5).
    this.takeBack()
    if (this.answer && this.season === null) {
      try {
        this.season = this.answer.stand()
      } catch {
        // A page that cannot be stood still says its words all the same.
      }
    }
    this.stay()
  }

  /** The still has come, or its limit is over: the page goes on from where it stands. */
  private free(): void {
    if (!this.held) return
    this.held = false
    this.move()
  }

  /**
   * The limit of the wait for the still. A hidden tab draws nothing, and its still moves when the tab is shown: the
   * limit is counted while the tab is shown, and anew each time it is shown.
   */
  private bound(): void {
    const span = ++this.span
    this.page.setTimeout(() => {
      if (span === this.span && this.page.document.visibilityState !== 'hidden') this.free()
    }, HOLD_MS)
  }

  /**
   * Whether the page loaded itself so short a time ago that it does not do so again. A mark that cannot be read, one that
   * is no time at all and one later than the clock all say yes: the page stays. The clock is the wall's, since no clock
   * of a browser lives through a load but that one (performance.now() begins again with each document, and
   * performance.timeOrigin is each document's own reading of the wall): a wall clock that is set forward between two
   * loads makes the first look old, and that is not mended here. The time this document stood behind its loader is
   * taken out (`loads`).
   */
  private soon(): boolean {
    try {
      const at = this.page.sessionStorage.getItem(MEMORY)
      const behind = this.shut === null ? 0 : (this.open ?? this.now()) - this.shut
      return at !== null && !(this.now() - Number(at) - behind >= SOON_MS)
    } catch {
      return true
    }
  }

  private begin(): void {
    if (!this.answer || this.season !== null) return
    this.season = this.answer.stand()
    if (this.ended) return
    if (this.stays) {
      this.over = true
      this.recent = true
      this.stay()
    } else this.move()
  }

  /** The page stays as it stands and says so, once: the app takes its controls away as it does. */
  private stay(): void {
    if (this.said) return
    this.said = true
    this.answer?.cannot()
  }

  /**
   * A hidden tab loads nothing and its wait does not run: a browser that took the context of a tab in the background may
   * give it back when the tab is shown. Where the browser is on no network no wait brings a load, and none is run: the
   * page says its words at once, not after a wait in which it could stand dark with none.
   */
  private move(): void {
    if (this.ended || this.season === null || this.over || this.page.document.visibilityState === 'hidden') return
    if (this.waited || (this.back && !this.settling) || this.page.navigator.onLine === false) return this.again()
    if (this.waiting) return
    this.waiting = true
    const turn = this.turn
    this.page.setTimeout(() => {
      if (turn !== this.turn) return
      this.waiting = false
      this.waited = this.page.document.visibilityState !== 'hidden'
      this.move()
    }, WAIT_MS)
  }

  /**
   * The one load. The mark is read again right before it: the wait, or a tab that was hidden, may be long, and a load that
   * was made in between is as recent as any. A page that cannot keep the memory of its load could not tell the next loss
   * from the first, and makes none. The address that names the season of the still is written into the tab's entry, and
   * the entry is loaded again as it then stands (`load`). A load that cannot be made leaves the words.
   *
   * A browser that is on no network answers a load with a page of its own, and the globe, its still and its controls
   * are gone: a laptop that wakes before its network is back loses its context just then. Where the browser says so,
   * no load is made and no mark is written. The page stays as it does at a second loss, and when the browser says that
   * the network is back the wait is run as at a first loss, whole: a network that has just come back is given that
   * long to settle. Then it comes this way again: the mark read, the same address. A tab that is hidden then begins
   * that wait when it is shown.
   */
  private again(): void {
    if (this.ended) return
    this.over = true
    // A part that came late and whole is not answered with the words (`late`): the load is made, and says so.
    const short = this.soon()
    const soon = short && !this.whole
    this.pardoned = short && this.whole
    if (soon || this.page.navigator.onLine === false) {
      this.unanswered = false
      this.rest()
      this.stay()
      if (!soon) this.listen()
      else this.recent = true
      return
    }
    // The still is on its way (`hold`): the page comes this way again when it has come.
    if (this.held) return void (this.over = false)
    this.ask()
  }

  /**
   * A browser may say that it is on a network where nothing answers: weak data in a tunnel, Wi-Fi with no uplink, a
   * network that wants a sign-in first, names that are not resolved. A load made there ends on the browser's own page as
   * it does with no network. So right before the load, and nowhere else, the page asks for its own address: one request,
   * nothing of it kept, no redirect followed, `ANSWER_MS` to be answered. Any answer at all, whatever it says, is a
   * network that answers, and the load is made. A browser without fetch is asked nothing, and neither is one that cannot
   * end a request it made, nor an address that no network is asked for: such a page loads as it is.
   */
  private ask(): void {
    const address = this.page.location.href
    if (typeof this.page.fetch !== 'function' || typeof AbortController !== 'function' || !/^https?:/i.test(address)) return this.load()
    if (this.air !== 0) return
    const id = (this.air = ++this.asked)
    const stop = new AbortController()
    const limit = this.page.setTimeout(() => this.heard(id, false), ANSWER_MS)
    this.drop = () => {
      this.page.clearTimeout(limit)
      stop.abort()
    }
    let asked: PromiseLike<unknown>
    try {
      asked = this.page.fetch(address, { cache: 'no-store', redirect: 'manual', credentials: 'same-origin', signal: stop.signal })
    } catch {
      return this.heard(id, false)
    }
    asked.then(
      () => this.heard(id, true),
      () => this.heard(id, false),
    )
  }

  /**
   * What the request brought: an answer, or none, which is a request that the browser refused or one that ran into its
   * limit. Only the request that is in the air is heard. With an answer the load is made, by a tab that is shown: one
   * that was hidden meanwhile comes this way again when it is shown. With none there is no mark and no load: the page
   * stays as it does with the network gone, with its words, and asks again when the browser says that the network is
   * back, when the tab is shown again, and at each step while it is shown.
   */
  private heard(id: number, answered: boolean): void {
    if (this.air !== id) return
    this.quit()
    this.unanswered = !answered
    if (!answered) {
      this.stay()
      this.listen()
      this.beat()
      return
    }
    this.rest()
    if (this.page.document.visibilityState === 'hidden') this.over = false
    else this.load()
  }

  /** The request that is in the air is given up, and what it brings from here on is not heard. */
  private quit(): void {
    this.air = 0
    this.drop?.()
    this.drop = null
  }

  /** One step is counted at a time, and none by a hidden tab. At its end the next is counted from there, and the page asks again. */
  private beat(): void {
    if (this.step !== null || this.page.document.visibilityState === 'hidden') return
    this.step = this.page.setTimeout(() => {
      this.step = null
      if (!this.unanswered || this.page.document.visibilityState === 'hidden') return
      this.beat()
      this.again()
    }, STEP_MS)
  }

  private rest(): void {
    if (this.step === null) return
    this.page.clearTimeout(this.step)
    this.step = null
  }

  /**
   * The tab is shown or hidden. A page that got no answer counts no step while it is hidden, and asks again when it is
   * shown. A still that is on its way when the tab is shown is given its limit anew (`bound`).
   */
  private seen(): void {
    if (this.held && this.page.document.visibilityState !== 'hidden') this.bound()
    if (!this.unanswered) return this.move()
    if (this.page.document.visibilityState === 'hidden') return this.rest()
    this.beat()
    this.again()
  }

  /**
   * The browser says when the network is back, to one listener, once. The page then begins as at a first loss: a step
   * that was counted and a request that was in the air are given up, the wait is run, and at its end the page comes to
   * its load again, and to the request before it.
   */
  private listen(): void {
    if (this.listens) return
    this.listens = true
    this.page.addEventListener(
      'online',
      () => {
        this.listens = false
        this.unanswered = false
        this.rest()
        this.quit()
        this.over = this.waited = this.waiting = false
        this.settling = true
        this.turn++
        this.move()
      },
      { once: true },
    )
  }

  /**
   * The time of the load is kept, its record is written and the load is made (Order 693, M5): of the entry the page
   * stands in, at the address that names the season of the still, so that the record goes with that one load and with
   * nothing else (`MARK`). Whatever stands in the way of any of it leaves the page with its words and with nothing
   * written. A load that has not begun `LOAD_MS` later is waited for no longer (`stop`).
   */
  private load(): void {
    try {
      const { history, location } = this.page
      const to = new URL(location.href)
      to.searchParams.set('season', this.season ?? '')
      const state: unknown = history.state
      const at = this.now()
      this.wrote = { state, href: location.href, memory: this.page.sessionStorage.getItem(MEMORY) }
      this.page.sessionStorage.setItem(MEMORY, String(at))
      const kept: object = state !== null && typeof state === 'object' ? state : {}
      // A load that is made for a part that came late says so, with the same time (`LATE`).
      history.replaceState(this.pardoned ? { ...kept, [MARK]: at, [LATE]: at } : { ...kept, [MARK]: at }, '', to.href)
      location.reload()
      this.page.setTimeout(() => this.stop(), LOAD_MS)
    } catch {
      // No load was made.
      this.takeBack()
      this.stay()
    }
  }

  /**
   * What `load` wrote is taken back (Order 693, M5): the time of the load, so that no later loss is taken for a second
   * one, and the record with the address, so that no later load is told that this page made it. The memory and the
   * entry are then as they were before the load was asked for.
   */
  private takeBack(): void {
    const wrote = this.wrote
    if (!wrote) return
    this.wrote = null
    try {
      if (wrote.memory === null) this.page.sessionStorage.removeItem(MEMORY)
      else this.page.sessionStorage.setItem(MEMORY, wrote.memory)
    } catch {
      // A memory that cannot be written holds no time of this load.
    }
    try {
      this.page.history.replaceState(wrote.state, '', wrote.href)
    } catch {
      // The entry is as it is.
    }
  }
}
