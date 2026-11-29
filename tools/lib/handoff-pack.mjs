// Order 340, addition 2, b and c, for the render handoff. Before the opening pack is copied into a stamp, made into a
// reference, compared with a reference, made small or used again as a small pack, the tool asks two things of it:
// is it the pack that was named (the sha256 of its two files), and does it fit the film of this commit. The second
// is asked with the page's own reader through tools/lib/packcheck.mjs, as the film tool and the master ask it since
// order 352. There is no second comparison here.
import fs from 'node:fs'
import path from 'node:path'
import { PACK_NAMES, packIdentity, packShort, samePack } from './packid.mjs'

export { PACK_NAMES, packIdentity, packShort, samePack }

const firstLine = (e) => String(e?.message ?? e).split('\n')[0].trim().replace(/\.$/, '')

/**
 * Why the pack in `dir` may not be used, in one line, or '' when it may. `named` is the identity it must have (a
 * stamp's opening.files); leave it out where no stamp names the pack yet. `where` is how the folder is called in the
 * words. `reader` is for the tests, as in holdPackTiming.
 */
export async function packProblem(dir, { named = /** @type {any} */ (undefined), where = dir, reader = /** @type {any} */ (null) } = {}) {
  const id = packIdentity(dir)
  if (!id) return `there is no opening pack in ${where} (its two files are ${PACK_NAMES.join(' and ')})`
  if (named !== undefined && !samePack(id, named)) {
    const off = PACK_NAMES.filter((n) => id[n] !== named?.[n])
    return `the opening pack in ${where} is not the pack the stamp names: ${off.map((n) => `${n} has the sha256 ${id[n].slice(0, 12)} and the stamp names ${String(named?.[n] ?? 'none').slice(0, 12)}`).join(', ')}`
  }
  const { holdPackTiming } = await import('./packcheck.mjs')
  try {
    await holdPackTiming(dir, reader)
  } catch (e) {
    return `the opening pack in ${where} (${packShort(id)}) does not fit the film of this commit: ${firstLine(e)}`
  }
  return ''
}

/** The record beside a small pack: what it was made from. */
export const SMALL_RECORD = 'made-from.json'

/**
 * Whether the small pack in `dir` may be used again: it was made from the pack `from`, with the build `engineHash`,
 * at this size, and its two files are still the ones it was made as. '' when it may, else why not.
 */
export function smallPackProblem(dir, { from, engineHash, width, height }) {
  let r = null
  try {
    r = JSON.parse(fs.readFileSync(path.join(dir, SMALL_RECORD), 'utf8'))
  } catch {
    return 'it does not say which pack it was made from'
  }
  if (!samePack(r.from, from)) return `it was made from another pack (${packShort(r.from)})`
  if (r.engineHash !== engineHash) return `it was made with another build (${r.engineHash ?? 'not named'})`
  if (r.width !== width || r.height !== height) return `it was made at ${r.width} x ${r.height}`
  if (!samePack(packIdentity(dir), r.files)) return 'its two files are not the ones it was made as'
  return ''
}

/** What smallPackProblem reads, written when a small pack is made. */
export function smallPackRecord(dir, { from, engineHash, width, height }) {
  return { from, engineHash, width, height, files: packIdentity(dir) }
}
