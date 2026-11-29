import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

// Order 340, addition 2, point c. What is made from an opening pack (a finished chunk, a PNG in work, a small pack)
// is taken again only when it was made from the same pack. A pack is known by the sha256 of its two files, the same
// two values a stamp names for it (render/STAMP.json, opening.files). Whether a pack fits the film's timing is not
// asked here: that is tools/lib/packcheck.mjs, the page's own reader, and it is not written a second time.

export const PACK_NAMES = ['opening.bin', 'manifest.json']
const sha256File = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

/** The sha256 of the two files of the pack in `dir`, or null where one of them is not there. */
export function packIdentity(dir) {
  const out = {}
  for (const name of PACK_NAMES) {
    const file = path.join(dir, name)
    if (!fs.existsSync(file)) return null
    out[name] = sha256File(file)
  }
  return out
}

/** Whether two identities name one pack. Nothing, or a half identity, is no pack and equals nothing. */
export function samePack(a, b) {
  return !!a && !!b && PACK_NAMES.every((n) => /^[0-9a-f]{64}$/.test(a[n] ?? '') && a[n] === b[n])
}

/** A pack's identity in a few characters, for a line of words. */
export const packShort = (id) => (id ? PACK_NAMES.map((n) => `${n} ${String(id[n] ?? 'not named').slice(0, 12)}`).join(', ') : 'no pack')

/**
 * A pack's identity as one line, for a record that is compared as text (the build a short test passed on). Empty
 * where there is no pack, or half a one.
 */
export const packMark = (id) => (id && PACK_NAMES.every((n) => /^[0-9a-f]{64}$/.test(id[n] ?? '')) ? PACK_NAMES.map((n) => `${n} ${id[n]}`).join(', ') : '')
/** The mark in a few characters, for a line of words. */
export const markShort = (mark) => String(mark || 'none').replace(/\b([0-9a-f]{12})[0-9a-f]{52}\b/g, '$1')
