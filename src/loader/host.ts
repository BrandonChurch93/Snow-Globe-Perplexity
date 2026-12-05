import { audioIndex, audioShips, scriptsOwed } from '../app/mounts'
import { config } from '../config'
import { liveSamples } from '../core/accumulator'
import type { Assets } from '../core/assets'
import { GOVERN, levelById, levels, stageQuality } from '../core/quality'
import { detailOwed, hasTexture, texture } from '../core/textures'
import type { PageHost } from './index'

/**
 * What the page's own script tells the pre-loader of itself (src/loader/index.ts).
 *
 * The pre-loader is a script of its own, asked for by the live page alone, and it must be whole before the page's script
 * goes on (src/main.ts). So it can take nothing from the page's script as it runs: a script that waits for another which
 * waits for it never ends. What it needs of the page is handed to it here, by the page, as plain numbers and three
 * questions. This file is part of the page's script and holds nothing that is shown. It also holds what the page does
 * where the pre-loader does not come at all (`giveUp`).
 */
export const pageHost: PageHost = {
  seasons: config.seasons,
  levels: levels.map((l) => l.id),
  probeFrames: config.live.probeFrames,
  govern: { spanSeconds: GOVERN.spanSeconds, minFrames: GOVERN.minFrames },
  sound: audioShips && audioIndex ? audioIndex.files : null,
  // As the stage's hand reckons it (src/scene/stage.ts, `give`): what the table mirrors is drawn into a picture of another kind.
  kinds: (level: string, maxSamples: number): number => (stageQuality(levelById(level)).surfaceReflection === 'planar' && liveSamples(maxSamples) > 0 ? 2 : 1),
  // As the stage's hand of a season takes them (src/scene/stage.ts, `hand`).
  pictures: (assets: Assets, group: string): unknown[] =>
    assets
      .entries(group)
      .filter((e) => e.picture && hasTexture(e.name))
      .map((e) => texture(e.name)),
  owed: (): number => detailOwed(),
  // Asked when a load is given up by a wait (src/loader/index.ts, `stall`), and not before: a name that is read then.
  scripts: (): Promise<boolean> | null => scriptsOwed(),
}

/**
 * The loader's nodes and its sheet are in the page from its first paint (index.html). Where no loader takes them over,
 * they go: a page that has no picture to draw into, and a page whose loader does not come.
 */
export function dropLoader(doc: Document | null | undefined): void {
  try {
    for (const id of ['pre', 'pre-css']) doc?.getElementById(id)?.remove()
  } catch {
    // A page that cannot be asked for them has none.
  }
}

/** How long the loader takes to go (src/loader/look.ts, `GO_MS`): a test holds the two together. */
export const LEAVE_MS = 1100
/** The limit of a hold, and the step of a browser that cannot be watched (src/loader/index.ts, `HELD_LIMIT_MS`, `ASK_MS`): a test holds them together. */
export const HELD_LIMIT_MS = 10_000
export const ASK_MS = 100

/**
 * The page's picture is gone, or there is none to be had, while the loader's nodes stand and no script of the loader
 * holds them. They are handed over as the loader hands itself over (src/loader/index.ts, `handOver`): where the page
 * stays with its words (`data-cannot`, src/ui/cannot.ts) they go by their fade, and until then they are held, without
 * the number, the step and the arc, while the page loads itself. Nothing is cut away but for a visitor who asked for
 * no motion, and for nodes that were never shown. A hold ends as the loader's does (Order 688, A1): at its limit the
 * page is told to stay (`stay`), and the nodes go; a browser that cannot be watched is asked from time to time.
 */
export function handOver(doc: Document | null | undefined, stay?: () => void): void {
  try {
    const root = doc?.getElementById('pre')
    const page = doc?.defaultView
    if (!doc || !root || !page || root.hidden) return dropLoader(doc)
    const calm = typeof page.matchMedia === 'function' && page.matchMedia('(prefers-reduced-motion: reduce)').matches
    const fade = (): void => {
      if (calm) return dropLoader(doc)
      root.setAttribute('aria-hidden', 'true')
      root.dataset.pre = 'out'
      page.setTimeout(() => dropLoader(doc), LEAVE_MS + 60)
    }
    const stays = (): boolean => doc.documentElement.dataset.cannot !== undefined
    if (stays()) return fade()
    root.dataset.pre = 'held'
    for (const value of ['aria-valuenow', 'aria-valuetext']) doc.getElementById('pre-ring')?.removeAttribute(value)
    let left = false
    let watch: MutationObserver | null = null
    let asking = 0
    let limit = 0
    const arm = (): void => {
      page.clearTimeout(limit)
      if (!left && doc.visibilityState !== 'hidden') limit = page.setTimeout(() => expire(), HELD_LIMIT_MS)
    }
    const back = (e: Event): void => {
      if ((e as PageTransitionEvent).persisted === true) expire()
    }
    const leave = (): void => {
      if (left) return
      left = true
      watch?.disconnect()
      page.clearInterval(asking)
      page.clearTimeout(limit)
      doc.removeEventListener('visibilitychange', arm)
      page.removeEventListener('pageshow', back)
      fade()
    }
    const told = (): void => {
      if (stays()) leave()
    }
    if (typeof page.MutationObserver === 'function') {
      watch = new page.MutationObserver(told)
      watch.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-cannot'] })
    } else asking = page.setInterval(told, ASK_MS)
    const expire = (): void => {
      if (left) return
      try {
        if (!stays()) stay?.()
      } catch {
        // A page that cannot say its words is left on its still.
      }
      leave()
    }
    doc.addEventListener('visibilitychange', arm)
    page.addEventListener('pageshow', back)
    arm()
  } catch {
    dropLoader(doc)
  }
}

/**
 * A visitor's page that is not given its pre-loader cannot be held until all of it is ready, and it is not opened half
 * ready in its place (src/main.ts). Its picture is given up, by the browser's own means where it has them, and the page
 * answers as it answers a picture that is gone (src/app/lost.ts): with its still, one load of its own, and its words
 * where that does not help. The loader does the same with a load that cannot end (src/loader/index.ts, `fail`). The
 * page calls it once its app has answered the watch of its picture: no stage is made from a picture that is gone.
 */
export function giveUp(canvas: HTMLCanvasElement, stay?: () => void): void {
  handOver(canvas.ownerDocument, stay)
  try {
    const gl = canvas.getContext('webgl2')
    if (gl?.isContextLost()) return
    const lose = gl?.getExtension('WEBGL_lose_context')
    if (lose) return lose.loseContext()
  } catch {
    // A canvas that cannot be asked is told below.
  }
  try {
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
  } catch {
    // A canvas that cannot be told either: the page is told by word (Order 688, A1).
    stay?.()
  }
}
