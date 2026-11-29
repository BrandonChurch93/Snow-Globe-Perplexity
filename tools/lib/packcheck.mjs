import fs from 'node:fs'
import path from 'node:path'
import { withSource } from './source.mjs'

// Order 352, M2 a, where a tool takes a pack's pictures itself. The page reads a pack through `readManifest` of
// src/film/openingPack.ts, which holds what the pack says of every frame against the plan of the opening. The master
// of the opening does not go through the page: it takes the frames of the 3840 pack with the tools' own reader
// (tools/lib/openingpack.mjs), which knows no plan. So a pack drawn for another timing, with the same count of frames
// at the same rate, would go into the master under the sound of this timing. Before a tool takes a frame of a pack,
// the pack's manifest is put through the page's own reader here, loaded from the source as tools/lib/cutcheck.mjs
// loads the cut. There is one comparison, the page's, and it is not written a second time.
//
// Order 365, ruling A: the source is loaded without the page's config (tools/lib/source.mjs), so this check writes
// nothing, whether it passes or refuses.

/** The page's reader of a pack and the plan of the opening, as the source gives them now. */
const withPageReader = (use) => withSource(['/src/film/openingPack.ts', '/src/film/opening.ts'], (pack, opening) => use({ readManifest: pack.readManifest, plan: opening.openingPlan() }))

/**
 * Holds a pack against the plan of the opening, with the page's own reader. `from` is the folder of a pack
 * (manifest.json and opening.bin), or a pack a tool has opened (tools/lib/openingpack.mjs gives `manifest` and
 * `binBytes`): then the manifest that is held is the very one the frames come from, and the file is not read twice
 * (order 365, F). Throws the reader's one plain line where the pack is damaged, of another count or rate, or drawn
 * for another timing. `reader` is for the tests: `{ readManifest, plan }` in place of the ones loaded from the source.
 */
export async function holdPackTiming(from, reader = /** @type {any} */ (null)) {
  let m
  let bytes
  if (typeof from === 'string') {
    const manifest = path.join(from, 'manifest.json')
    const bin = path.join(from, 'opening.bin')
    if (!fs.existsSync(manifest) || !fs.existsSync(bin)) throw new Error(`there is no opening pack in ${from}`)
    try {
      m = JSON.parse(fs.readFileSync(manifest, 'utf8'))
    } catch {
      throw new Error("the opening pack's manifest is not JSON")
    }
    bytes = fs.statSync(bin).size
  } else {
    if (!from || typeof from.manifest !== 'object' || from.manifest === null || !Number.isInteger(from.binBytes)) throw new Error('the opening pack that was opened does not give its manifest, so its timing cannot be held')
    m = from.manifest
    bytes = from.binBytes
  }
  const hold = ({ readManifest, plan }) => {
    readManifest(m, bytes, plan)
  }
  if (reader) hold(reader)
  else await withPageReader(hold)
}
