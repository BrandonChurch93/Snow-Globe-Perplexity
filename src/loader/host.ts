import { audioIndex, audioShips } from '../app/mounts'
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

/**
 * A visitor's page that is not given its pre-loader cannot be held until all of it is ready, and it is not opened half
 * ready in its place (src/main.ts). Its picture is given up, by the browser's own means where it has them, and the page
 * answers as it answers a picture that is gone (src/app/lost.ts): with its still, one load of its own, and its words
 * where that does not help. The loader does the same with a load that cannot end (src/loader/index.ts, `fail`). The
 * page calls it once its app has answered the watch of its picture: no stage is made from a picture that is gone.
 */
export function giveUp(canvas: HTMLCanvasElement): void {
  dropLoader(canvas.ownerDocument)
  try {
    const gl = canvas.getContext('webgl2')
    if (gl?.isContextLost()) return
    const lose = gl?.getExtension('WEBGL_lose_context')
    if (lose) return lose.loseContext()
  } catch {
    // A canvas that cannot be asked is told below.
  }
  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }))
}
