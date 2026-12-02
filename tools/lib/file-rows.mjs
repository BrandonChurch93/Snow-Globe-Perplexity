import path from 'node:path'
import { writeJson } from './paths.mjs'
import { fileSha } from './hashes.mjs'
import { machineId } from './browser.mjs'
import { COLOUR_TAGS } from './master.mjs'
import { colourTags, topBoxes } from './encode.mjs'

export function colourRow(file) {
  const seen = colourTags(file)
  const ok = seen.stream === COLOUR_TAGS && seen.picture === COLOUR_TAGS
  return {
    what: `the file names its colours ${COLOUR_TAGS} (matrix, primaries, transfer, range) on its stream and on its first decoded picture`,
    ok,
    said: ok ? 'both name them so' : `the stream names ${seen.stream} and the first decoded picture ${seen.picture}`,
  }
}

export function indexRow(file) {
  const boxes = topBoxes(file)
  const index = boxes.indexOf('moov')
  return {
    what: 'the index of the file stands before its pictures',
    ok: index >= 0 && boxes.indexOf('mdat') > index,
    said: `the top boxes of the file are ${boxes.join(', ') || 'none'}`,
  }
}

/** The lines of a proof that are read from the finished file alone: they hold for a film, for the loop and for the loop's web copy. */
export const fileRows = (file) => [colourRow(file), indexRow(file)]

/** The proof of a file that has no pieces to be held against: its file rows, said one a line and kept beside it. */
export function proveFile(file, say = console.log) {
  const name = path.basename(file)
  const rows = fileRows(file)
  for (const r of rows) say(`${r.ok ? 'holds' : 'FAILS'}: ${name}: ${r.what}: ${r.said}`)
  const ok = rows.every((r) => r.ok)
  writeJson(`${file}.proof.json`, { file: name, sha256: fileSha(file), time: new Date().toISOString(), provedOn: machineId(), ok, rows })
  say(ok ? `the proof holds for ${name}` : `the proof FAILS for ${name}`)
  return { ok, rows }
}
