import path from 'node:path'
import { writeJson } from './paths.mjs'
import { fileSha } from './hashes.mjs'
import { machineId } from './browser.mjs'
import { COLOUR_TAGS } from './master.mjs'
import { colourNamed, colourTags, topBoxes } from './encode.mjs'

export function colourRow(file) {
  const seen = colourTags(file)
  const named = colourNamed(file)
  const ok = named.box === COLOUR_TAGS && named.header === COLOUR_TAGS && seen.picture === COLOUR_TAGS
  const box = named.box ? `the colour box names ${named.box}` : named.boxKind ? `the colour box is of the kind ${named.boxKind} and names no values` : 'the file has no colour box'
  return {
    what: `the file names its colours ${COLOUR_TAGS} (matrix, primaries, transfer, range) in the colour box of its container and in its H.264 sequence header, each read by itself, and on its first decoded picture`,
    ok,
    said: ok ? 'the colour box, the sequence header and the first decoded picture name them so' : `${box}, the sequence header names ${named.header ?? 'no colours that could be read'} and the first decoded picture ${seen.picture}`,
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
