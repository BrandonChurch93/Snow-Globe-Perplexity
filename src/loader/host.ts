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
 * questions. This file is part of the page's script and holds nothing that is shown.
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
