import sharp from 'sharp'
import { readJson } from './paths.mjs'
import { matches } from './sheetlayout.mjs'

// A finished sheet is kept without its frames. The frames of a line can be drawn in several VMs and only the sheets
// carried to the VM that builds the pack, and the frames of one line can be pruned under sandbox.maxFramesOnDisk by the
// next. A sheet is kept when its record matches what the line asks for (the engine, the renderer, the seasons, the
// format, the tier of a tiered source, the assets, the diagnostic, the layout and the spec with its list of frames)
// and its picture has the width and the height its record names. Nothing here draws or deletes a frame.

// layoutHash covers tools/sheet.mjs whole, so a change to sheet.mjs that moves no tile still gives it a new value.
// This table names, for one value of today's layoutHash, the earlier values whose sheets are laid out the same. An
// entry holds only while tools/sheet.mjs and tools/lib/sheetlayout.mjs are the files it was written for: after the
// next change to either the hash is another one and the entry is dead by itself.
/** @type {Record<string, string[]>} */
export const SAME_LAYOUT = { '7f3832c9c7477292': ['bd80b09ac119de83'] }
export const layoutsEqualTo = (hash, table = SAME_LAYOUT) => [hash, ...(table[hash] ?? [])]

export async function keptSheet(file, want, { cols = 0, table = SAME_LAYOUT } = {}) {
  if (!layoutsEqualTo(want.layoutHash, table).some((h) => matches(file, { ...want, layoutHash: h }))) return null
  const record = readJson(`${file}.json`)
  const meta = await sharp(file).metadata()
  if (meta.width !== record.width || meta.height !== record.height || (cols && record.layout?.cols !== cols)) return null
  return { width: meta.width, height: meta.height }
}

// Marks every job whose sheet is kept as done and returns them; the frames the line still has to have are those of
// the jobs left: framesNeeded(jobs).
export async function keepSheets(jobs, want, { force = false, cols = 0, table = SAME_LAYOUT } = {}) {
  const kept = []
  for (const job of force ? [] : jobs) {
    const size = await keptSheet(job.file, { ...want, spec: job.spec }, { cols, table })
    if (!size) continue
    job.done = true
    kept.push({ order: jobs.indexOf(job), file: job.file, reused: true, ...size, count: job.frames.length })
  }
  return kept
}

export const framesNeeded = (jobs) => jobs.filter((j) => !j.done).flatMap((j) => j.frames)
