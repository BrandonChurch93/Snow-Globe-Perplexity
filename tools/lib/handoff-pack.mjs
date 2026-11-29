// Order 340, addition 2, b and c, for the render handoff. Before the opening pack is copied into a stamp, made into a
// reference, compared with a reference, made small or used again as a small pack, the tool asks two things of it:
// is it the pack that was named (the sha256 of its two files), and does it fit the film of this commit. The second
// is asked with the page's own reader through tools/lib/packcheck.mjs, as the film tool and the master ask it since
// order 352. There is no second comparison here.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PACK_NAMES, markShort, packIdentity, packMark, packShort, samePack } from './packid.mjs'

export { PACK_NAMES, markShort, packIdentity, packMark, packShort, samePack }

const firstLine = (e) => String(e?.message ?? e).split('\n')[0].trim().replace(/\.$/, '')

/** The sha256 of a pack's two files, from their bytes. */
const identityOfBytes = (bytes) => Object.fromEntries(PACK_NAMES.map((n) => [n, crypto.createHash('sha256').update(bytes[n]).digest('hex')]))

/**
 * Order 373, S3, with order 365, F: a pack is read once and held as it was opened. The two files are read into
 * memory, the identity is taken from those bytes, the tools' reader opens those bytes, and the film's timing is
 * asked of the manifest that was opened, with the page's own reader (tools/lib/packcheck.mjs, not written a second
 * time). Nothing is written. `from` is the folder of a pack, or its two files as bytes (a pack read out of a
 * commit). Returns `{ why }` in one line, or `{ id, pack, bytes }`: the identity, the opened pack and the bytes.
 * `named` is the identity the pack must have (a stamp's opening.files); leave it out where no stamp names the pack
 * yet. `where` is how the pack is called in the words. `reader` is for the tests, as in holdPackTiming.
 */
export async function openHeld(from, { named = /** @type {any} */ (undefined), where = typeof from === 'string' ? from : 'memory', reader = /** @type {any} */ (null), work = /** @type {any} */ (null) } = {}) {
  let bytes = from
  if (typeof from === 'string') {
    if (PACK_NAMES.some((n) => !fs.existsSync(path.join(from, n)))) return { why: `there is no opening pack in ${where} (its two files are ${PACK_NAMES.join(' and ')})` }
    bytes = Object.fromEntries(PACK_NAMES.map((n) => [n, fs.readFileSync(path.join(from, n))]))
  }
  const id = identityOfBytes(bytes)
  if (named !== undefined && !samePack(id, named)) {
    const off = PACK_NAMES.filter((n) => id[n] !== named?.[n])
    return { why: `the opening pack in ${where} is not the pack the stamp names: ${off.map((n) => `${n} has the sha256 ${id[n].slice(0, 12)} and the stamp names ${String(named?.[n] ?? 'none').slice(0, 12)}`).join(', ')}` }
  }
  let pack
  try {
    const { readPack } = await import('./openingpack.mjs')
    pack = readPack(bytes['manifest.json'], bytes['opening.bin'])
    const { holdPackTiming } = await import('./packcheck.mjs')
    if (typeof pack.manifest === 'object' && pack.manifest !== null && Number.isInteger(pack.binBytes)) {
      // the manifest that is held is the very one the frames come from
      await holdPackTiming(pack, reader)
    } else {
      // a check that takes a folder only (before order 365, F): the bytes that are held lie in a folder of work for
      // the check alone, so what is asked is what was opened, and the pack's own folder is not read a second time
      const dir = work ?? fs.mkdtempSync(path.join(os.tmpdir(), 'opening-pack-'))
      try {
        fs.mkdirSync(dir, { recursive: true })
        for (const n of PACK_NAMES) fs.writeFileSync(path.join(dir, n), bytes[n])
        await holdPackTiming(dir, reader)
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    }
  } catch (e) {
    return { why: `the opening pack in ${where} (${packShort(id)}) does not fit the film of this commit: ${firstLine(e)}` }
  }
  return { id, pack, bytes }
}

/**
 * Why the pack in `dir` may not be used, in one line, or '' when it may: it is the pack that was named, the tools'
 * reader opens it, and it fits the film of this commit. See openHeld, which this asks.
 */
export async function packProblem(dir, { named = /** @type {any} */ (undefined), where = dir, reader = /** @type {any} */ (null) } = {}) {
  return (await openHeld(dir, { named, where, reader })).why ?? ''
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
