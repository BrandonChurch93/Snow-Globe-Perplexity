import fs from 'node:fs'
import path from 'node:path'
import { createServer } from 'vite'
import { rel } from './paths.mjs'

// Order 352, M2 a, where a tool takes a pack's pictures itself. The page reads a pack through `readManifest` of
// src/film/openingPack.ts, which holds what the pack says of every frame against the plan of the opening. The master
// of the opening does not go through the page: it takes the frames of the 3840 pack with the tools' own reader
// (tools/lib/openingpack.mjs), which knows no plan. So a pack drawn for another timing, with the same count of frames
// at the same rate, would go into the master under the sound of this timing. Before a tool takes a frame of a pack,
// the pack's manifest is put through the page's own reader here, loaded from the source through Vite as
// tools/lib/cutcheck.mjs loads the cut. There is one comparison, the page's, and it is not written a second time.

/** The page's reader of a pack and the plan of the opening, as the source gives them now. */
async function withPageReader(use) {
  const server = await createServer({ configFile: rel('vite.config.ts'), root: rel(), server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } })
  try {
    const { readManifest } = await server.ssrLoadModule('/src/film/openingPack.ts')
    const { openingPlan } = await server.ssrLoadModule('/src/film/opening.ts')
    return use({ readManifest, plan: openingPlan() })
  } finally {
    await server.close()
  }
}

/**
 * Holds the pack in `dir` (manifest.json and opening.bin) against the plan of the opening, with the page's own reader.
 * Throws the reader's one plain line where the pack is damaged, of another count or rate, or drawn for another timing.
 * `reader` is for the tests: `{ readManifest, plan }` in place of the ones loaded from the source.
 */
export async function holdPackTiming(dir, reader = /** @type {any} */ (null)) {
  const manifest = path.join(dir, 'manifest.json')
  const bin = path.join(dir, 'opening.bin')
  if (!fs.existsSync(manifest) || !fs.existsSync(bin)) throw new Error(`there is no opening pack in ${dir}`)
  let m
  try {
    m = JSON.parse(fs.readFileSync(manifest, 'utf8'))
  } catch {
    throw new Error("the opening pack's manifest is not JSON")
  }
  const hold = ({ readManifest, plan }) => {
    readManifest(m, fs.statSync(bin).size, plan)
  }
  if (reader) hold(reader)
  else await withPageReader(hold)
}
