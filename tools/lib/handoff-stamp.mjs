// Makes the stamp of the render handoff and its reference pictures: render/STAMP.json, render/refs and
// render/opening-pack. This is run by the one who releases the film, in the cloud, and never on the machine that
// renders. render/README.md says how. The frames are drawn by tools/shutter-frame.mjs, which draws a frame with the
// count of samples the master tool gives it, and keeps its PNG whole (the master tool keeps none).
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { rel, readJson, writeJson, parseArgs } from './paths.mjs'
import { engineHash } from './hashes.mjs'
import * as L from './handoff.mjs'
import { PACK_DIR, PLAN_FILE, REFS_DIR, STAMP_FILE, runTool, readRenderer, readOr, short, mb } from './handoff-work.mjs'
import { validScreenshotSpec } from './handoff-screenshot.mjs'
import { PACK_NAMES, openHeld } from './handoff-pack.mjs'

export const REFS_MOST_BYTES = 40e6
export const FILE_MOST_BYTES = 45e6
const pad6 = (i) => String(i).padStart(6, '0')
const stem = (what, frame) => `${what}-${pad6(frame)}`
const FRAME_LINE = /^(\S+) frame (\d+), .*?: travel ([\d.]+) px, (\d+) samples, ([\d.]+) s .*sha256 ([0-9a-f]{64}), (.+)$/

const git = (args, opts = {}) => {
  const r = spawnSync('git', args, { cwd: rel(), maxBuffer: 1 << 28, windowsHide: true, ...opts })
  if (r.error || r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.error?.message ?? String(r.stderr).trim().split('\n').pop()}`)
  return r.stdout
}

export function planProblems(plan, format) {
  const p = []
  if (!plan || plan.version !== L.STAMP_VERSION) return [`render/PLAN.json is not a plan of version ${L.STAMP_VERSION}`]
  const seen = new Set()
  for (const f of plan.frames ?? []) {
    const id = `${f.what}:${f.frame}`
    if (seen.has(id)) p.push(`${id} is named twice`)
    seen.add(id)
    if (!['film-b', 'loop', 'opening'].includes(f.what) || !Number.isInteger(f.frame) || f.frame < 0) p.push(`${id} is no frame of film-b, loop or opening`)
    for (const b of [...(f.cuts ?? []), ...(f.glass ?? [])]) {
      if (!b.name || ![b.x, b.y, b.w, b.h].every((n) => Number.isInteger(n) && n >= 0) || b.w < 16 || b.h < 16 || b.x + b.w > format.width || b.y + b.h > format.height) p.push(`${id}: the box ${b.name ?? '(no name)'} does not lie inside ${format.width} x ${format.height}`)
    }
    if (f.what !== 'opening' && !(f.glass ?? []).length) p.push(`${id} names no glass region`)
    if (!(f.cuts ?? []).length) p.push(`${id} names no full size cut`)
  }
  if (!(plan.frames ?? []).length) p.push('the plan names no frame')
  for (const k of ['psnrWhole', 'coarseWhole', 'psnrCut', 'coarseCut', 'glassLuma', 'glassWhite']) if (!(plan.floors?.[k] > 0)) p.push(`the plan holds no floor ${k}`)
  if (!validScreenshotSpec(plan.screenshot, format)) p.push('the plan does not name a valid screenshot shape and measured loop floor')
  for (const k of ['film-a', 'film-b']) if (!/^[0-9a-f]{64}$/.test(plan.sound?.[k] ?? '')) p.push(`the plan holds no sha256 for the sound of ${k}`)
  if (!/^[0-9a-f]{40}$/.test(plan.opening?.commit ?? '') || !plan.opening?.path) p.push('the plan does not name the commit and the folder of the opening pack')
  if (!(plan.test?.stretch?.last > plan.test?.stretch?.first)) p.push('the plan names no stretch for the short test')
  return p
}

async function writeLossless(rgb, width, height, file) {
  const sharp = (await import('sharp')).default
  const buf = await sharp(rgb, { raw: { width, height, channels: 3 } }).webp({ lossless: true, effort: 6 }).toBuffer()
  // lossless must mean lossless: the file is decoded again and compared with what went in
  const back = await sharp(buf).removeAlpha().raw().toBuffer()
  if (!back.equals(rgb)) throw new Error(`${short(file)} did not come back the same from its lossless file`)
  fs.writeFileSync(file, buf)
  return { file: path.basename(file), sha256: L.sha256File(file), bytes: buf.length }
}

/**
 * The reference of one frame from its full picture: the half size whole, the full size cuts, the glass regions, and
 * its record. Order 392, SHOULD 1: it is made in `dir`, a folder aside, and nothing of render/refs is written or
 * deleted by it. What was made goes into render/refs only when the stamp passes (`put` of the stamp).
 */
async function makeReference(entry, rgb, width, height, facts, dir) {
  fs.mkdirSync(dir, { recursive: true })
  const s = stem(entry.what, entry.frame)
  const h = L.half(rgb, width, height)
  const half = { ...(await writeLossless(h.data, h.width, h.height, path.join(dir, `${s}-half.webp`))), width: h.width, height: h.height }
  const cuts = []
  for (const c of entry.cuts ?? []) cuts.push({ name: c.name, x: c.x, y: c.y, w: c.w, h: c.h, ...(await writeLossless(L.crop(rgb, width, c), c.w, c.h, path.join(dir, `${s}-cut-${c.name}.webp`))) })
  const glass = (entry.glass ?? []).map((g) => {
    const st = L.glassStats(rgb, width, g)
    return { name: g.name, x: g.x, y: g.y, w: g.w, h: g.h, meanLuma: Math.round(st.meanLuma * 1e6) / 1e6, nearWhite: Math.round(st.nearWhite * 1e6) / 1e6 }
  })
  const record = { what: entry.what, frame: entry.frame, name: entry.name ?? '', ...facts, half, cuts, glass }
  writeJson(path.join(dir, `${s}.json`), record)
  return record
}

const boxesOf = (list) => JSON.stringify((list ?? []).map((b) => [b.name, b.x, b.y, b.w, b.h]))
/** The reference on disk of a frame of the plan, when it was made for this engine and these boxes and its files are whole. */
function keptReference(entry, hash, dir = REFS_DIR) {
  const r = readOr(path.join(dir, `${stem(entry.what, entry.frame)}.json`))
  if (!r || r.engineHash !== hash || boxesOf(r.cuts) !== boxesOf(entry.cuts) || boxesOf(r.glass) !== boxesOf(entry.glass)) return null
  for (const f of [r.half, ...r.cuts]) {
    const file = path.join(dir, f.file)
    if (!fs.existsSync(file) || L.sha256File(file) !== f.sha256) return null
  }
  return { ...r, name: entry.name ?? r.name }
}

/** Reads one file of the opening pack out of the commit that holds it. */
function fromCommit(plan, say) {
  const { branch, commit, path: dir } = plan.opening
  try {
    git(['cat-file', '-e', `${commit}^{commit}`])
  } catch {
    say(`fetching ${branch} for the opening pack`)
    git(['fetch', 'origin', branch])
    git(['cat-file', '-e', `${commit}^{commit}`])
  }
  return (name) => git(['show', `${commit}:${dir}/${name}`])
}

/**
 * The pack the plan names, opened for a stamp (order 340, addition 2, b, and order 373, S3). Its two files are read
 * out of the commit into memory, once, and that pack is held as it was opened: the tools' reader opens those bytes,
 * the page's own reader asks whether it fits the film of this commit, and its size is held to `format`. Nothing is
 * written here, whatever the answer: a pack of another count, drawn for another timing or of another size is never
 * copied, never made into a reference and never named by a stamp. Returns `{ files, pack, bytes }` (the sha256 of
 * the two files, the opened pack and the bytes that were opened) or `{ why }`. `show` and `reader` are for the tests.
 */
export async function openPlanPack(plan, { say = /** @type {(line: string) => void} */ (() => {}), show = /** @type {any} */ (null), into = PACK_DIR, reader = /** @type {any} */ (null), format = /** @type {any} */ (null) } = {}) {
  const { branch, commit, path: dir } = plan.opening
  const read = show ?? fromCommit(plan, say)
  const bytes = Object.fromEntries(PACK_NAMES.map((name) => [name, Buffer.from(read(name))]))
  const where = `${dir} at commit ${commit}${branch ? ` of ${branch}` : ''}, the pack that render/PLAN.json names`
  const nothing = `Nothing was copied to ${short(into)}, and no reference and no stamp was made from it`
  const held = await openHeld(bytes, { where, reader })
  if (held.why) return { why: `${held.why}. ${nothing}. Name in render/PLAN.json (opening.commit and opening.path) a pack that was made for the film of this commit, then run the stamp again` }
  if (format && (held.pack.width !== format.width || held.pack.height !== format.height)) return { why: `the opening pack is ${held.pack.width} x ${held.pack.height}, not ${format.width} x ${format.height}. ${nothing}` }
  return { files: held.id, pack: held.pack, bytes }
}

/**
 * Order 392, SHOULD 1: the copy of a pack that was opened and checked, which is the last thing a stamp does before
 * it writes its references and itself. Each file is written beside its place under another name and held by its
 * sha256 against what was opened; only then does it take its place. Where a copy is not the file that was checked,
 * the copies are taken away again, a folder this made is removed, and the files that were there are as they were.
 * An error at the second of the two renames leaves the first file new: the stamp keeps what lay there before it
 * calls this, and puts it back (order 410, MUST 6).
 * Returns '' or why. `write` is for the tests.
 * @param {Record<string, Buffer>} bytes the two files as they were opened
 * @param {Record<string, string>} id their sha256
 */
export function putPack(bytes, id, into = PACK_DIR, write = /** @type {any} */ (fs.writeFileSync)) {
  const fresh = !fs.existsSync(into)
  fs.mkdirSync(into, { recursive: true })
  const copies = []
  const back = () => {
    for (const c of copies) fs.rmSync(c.aside, { force: true })
    if (fresh) fs.rmSync(into, { recursive: true, force: true })
  }
  try {
    for (const name of PACK_NAMES) {
      const to = path.join(into, name)
      if (fs.existsSync(to) && fs.readFileSync(to).equals(bytes[name])) continue
      const c = { name, to, aside: `${to}.stamp-${process.pid}` }
      copies.push(c)
      write(c.aside, bytes[name])
    }
    const off = copies.find((c) => L.sha256File(c.aside) !== id[c.name])
    if (off) {
      back()
      return `the opening pack could not be copied whole to ${short(into)}: the copy of ${off.name} is not the file that was checked. Nothing was left there, and no reference and no stamp was written. Run the stamp again`
    }
    for (const c of copies) fs.renameSync(c.aside, c.to)
  } catch (e) {
    back()
    throw e
  }
  return ''
}

// ---------------------------------------------------------------------------------------------------------------------
// Order 410, MUST 6: the stamp in one go. What a stamp writes last (the pack, the references, the stamp) is many
// files, and an error between two of them left a new pack beside an old stamp. So what lies at those places is kept
// aside first, and any error on the way puts all of it back.

const KEPT_RECORD = 'kept.json'
/** A place as the record of the kept folder names it (from the root of the clone), and back. */
const keptName = (file) => path.relative(rel(), path.resolve(file)).split(path.sep).join('/')
const keptPlace = (name) => path.resolve(rel(), name)

/**
 * Keeps what lies at `files`, the places a stamp is about to write, replace or delete: each file is copied into
 * the folder `kept` and held by its sha256, and a record names every place with what lay there (a file, or
 * nothing) and every folder of `folders` with whether it was there. The record is written last, and only a folder
 * with a whole record is put back: one without it was left before anything was written to a place. A place that
 * holds something other than a file (a folder, a link) throws here, before anything is written.
 * @param {string} kept
 * @param {string[]} files
 * @param {string[]} folders
 */
export function keepPlaces(kept, files, folders) {
  fs.rmSync(kept, { recursive: true, force: true })
  fs.mkdirSync(path.join(kept, 'files'), { recursive: true })
  const places = [...new Set(files.map((f) => path.resolve(f)))].map((file, i) => {
    let st = null
    try {
      st = fs.lstatSync(file)
    } catch {}
    if (!st) return { file: keptName(file), was: null }
    if (!st.isFile()) throw new Error(`${short(file)} is no file`)
    const copy = path.join(kept, 'files', String(i))
    fs.copyFileSync(file, copy)
    const sha256 = L.sha256File(file)
    if (L.sha256File(copy) !== sha256) throw new Error(`the copy of ${short(file)} that is kept aside is not that file`)
    return { file: keptName(file), was: { copy: `files/${i}`, sha256, bytes: st.size } }
  })
  writeJson(path.join(kept, KEPT_RECORD), {
    about: 'What lay at the places of the stamp before a stamp began to write them (node tools/handoff.mjs stamp). The next stamp puts it back first. Do not edit by hand.',
    made: new Date().toISOString(),
    places,
    folders: folders.map((dir) => ({ dir: keptName(dir), was: fs.existsSync(dir) })),
    whole: true,
  })
}

/**
 * Puts back what `keepPlaces` kept: every place holds again the file that lay there, by its sha256, or nothing
 * where nothing lay, and a folder that was not there is removed where it is empty. A file is never written in its
 * place: the kept copy is copied beside it under another name, held by its sha256, and then takes the place. Then
 * the kept folder is removed and '' is returned. Where a place could not be put back, the kept folder stays for the
 * next stamp and the answer names the places. A kept folder with no whole record was left before anything was
 * written to a place: it is removed.
 * @param {string} kept
 */
export function putBack(kept) {
  const record = readOr(path.join(kept, KEPT_RECORD))
  if (record?.whole !== true || !Array.isArray(record.places)) {
    fs.rmSync(kept, { recursive: true, force: true })
    return ''
  }
  const off = []
  for (const p of record.places) {
    const file = keptPlace(p.file)
    try {
      const st = fs.lstatSync(file, { throwIfNoEntry: false })
      if (!p.was) {
        if (st) fs.rmSync(file, { force: true })
        continue
      }
      if (st?.isFile() && L.sha256File(file) === p.was.sha256) continue
      const copy = path.join(kept, p.was.copy)
      if (L.sha256File(copy) !== p.was.sha256) {
        off.push(`${short(file)} (the copy kept aside is not the file that lay there)`)
        continue
      }
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const beside = `${file}.back-${process.pid}`
      try {
        fs.rmSync(beside, { force: true })
        fs.copyFileSync(copy, beside, fs.constants.COPYFILE_EXCL)
        if (L.sha256File(beside) !== p.was.sha256) throw new Error('what was copied back is not the file that lay there')
        fs.renameSync(beside, file)
      } finally {
        fs.rmSync(beside, { force: true })
      }
    } catch (e) {
      off.push(`${short(file)} (${e.message})`)
    }
  }
  if (off.length) return `What lay there before could not all be put back: ${off.join('; ')}. It is kept in ${short(kept)}, and the next run of the stamp puts it back before it does anything else. Until then the opening pack, the references and the stamp do not belong together: use none of them`
  for (const f of [...(record.folders ?? [])].reverse()) {
    if (f.was) continue
    try {
      fs.rmdirSync(keptPlace(f.dir))
    } catch {}
  }
  fs.rmSync(kept, { recursive: true, force: true })
  return ''
}

/**
 * The pack the plan names, opened and then copied to `into` (openPlanPack, putPack). A refusal has written nothing,
 * neither there nor in `work`, the folder of the stamp's earlier form, which is removed once the pack is taken.
 * The stamp itself does not use this: it opens the pack first and copies it last. Returns `{ files, pack }` or `{ why }`.
 */
export async function planPack(plan, { say = /** @type {(line: string) => void} */ (() => {}), show = /** @type {any} */ (null), into = PACK_DIR, work = rel('out', 'work', 'handoff', 'stamp-pack'), reader = /** @type {any} */ (null), format = /** @type {any} */ (null) } = {}) {
  const taken = await openPlanPack(plan, { say, show, into, reader, format })
  if (taken.why) return { why: taken.why }
  const why = putPack(taken.bytes, taken.files, into)
  if (why) return { why }
  // what an earlier stamp left in its folder of work goes now that this pack is taken: nothing of a pack lies there
  fs.rmSync(work, { recursive: true, force: true })
  return { files: taken.files, pack: taken.pack }
}

export async function stamp(argv, say = console.log, seams = /** @type {any} */ ({})) {
  // the folder aside, where the references of this stamp lie until it passes: a refusal takes it away, and so does
  // an error of the tool itself
  const aside = seams.aside ?? rel('out', 'work', 'handoff', 'stamp-aside')
  // order 410, MUST 6: the folder in which what lies at the places of the stamp is kept while they are written. One
  // that an earlier stamp left is put back first, before this stamp reads anything
  const kept = seams.kept ?? path.join(path.dirname(aside), 'stamp-kept')
  if (fs.existsSync(kept)) {
    const whole = readOr(path.join(kept, KEPT_RECORD))?.whole === true
    const notBack = putBack(kept)
    if (notBack) return { pass: false, why: `an earlier stamp was cut off while it put its files in their places. ${notBack}` }
    if (whole) say(`an earlier stamp was cut off while it put its files in their places: what lay there before it was put back from ${short(kept)}, each file checked by its sha256, and this stamp begins from that`)
  }
  try {
    return await stampOnce(argv, say, { ...seams, kept }, aside)
  } catch (e) {
    fs.rmSync(aside, { recursive: true, force: true })
    throw e
  }
}

async function stampOnce(argv, say, seams, aside) {
  const args = parseArgs(argv)
  const { cfg, formatById, currentSeasonHashes, Session } = await import('./page.mjs')
  const { Run } = await import('./frames.mjs')
  const { pieceCounts, sampleRule, tierOf } = await import('./master.mjs')
  const sharp = (await import('sharp')).default
  const format = formatById(cfg.deliver.master.format)
  const plan = seams.plan ?? readOr(PLAN_FILE)
  const bad = planProblems(plan, format)
  if (bad.length) return { pass: false, why: `the plan is not whole: ${bad.join('; ')}` }
  // order 373, S3, and order 392, SHOULD 1: a stamp that is refused, at any of its refusals, has written nothing:
  // not in the folder of the pack, not in render/refs, not in render/STAMP.json and not in the folder of work of
  // its earlier form. The pack is opened in memory and copied last; the references are made in a folder aside and
  // go to render/refs only when the stamp passes; the folder aside is removed by every refusal. What stays of a
  // refused stamp is the pictures it drew, in out/work/handoff/stamp-frames, which no other line reads and which
  // the next stamp for the same engine uses again. `seams` is for the tests: a plan, a pack, a build, folders, the
  // drawing and the reading of the samples in place of the real ones
  const refsDir = seams.refs ?? REFS_DIR
  const stampFile = seams.stampFile ?? STAMP_FILE
  const most = { refs: REFS_MOST_BYTES, file: FILE_MOST_BYTES, ...(seams.limits ?? {}) }
  const only = typeof args.only === 'string' ? args.only.split(',').filter(Boolean) : null
  const unknown = (only ?? []).filter((id) => !plan.frames.some((f) => `${f.what}:${f.frame}` === id))
  if (unknown.length) return { pass: false, why: `--only names ${unknown.join(', ')}, and the plan has no such frame` }
  const released = args.released === 'true'
  if (args.released !== undefined && !['true', 'false'].includes(String(args.released))) return { pass: false, why: '--released takes true or false' }
  const hash = engineHash()
  const built = seams.built !== undefined ? seams.built : readOr(rel('dist', 'build.json'))
  if (built?.engineHash !== hash) return { pass: false, why: `the build is not made for engine ${hash}. Run npm run build first` }
  // order 340, addition 2, b: the plan's pack is asked whether it fits the film of this commit before anything of it
  // is copied, read or named
  const packDir = seams.into ?? PACK_DIR
  const packWork = seams.work ?? rel('out', 'work', 'handoff', 'stamp-pack')
  const taken = await openPlanPack(plan, { say, show: seams.show ?? null, into: packDir, reader: seams.reader ?? null, format: seams.format ?? format })
  if (taken.why) return { pass: false, why: taken.why }
  const packFiles = taken.files
  const local = args.local === true
  const ctx = { say, note: () => {}, T: {}, H: rel('out', 'work', 'handoff') }
  const work = seams.frames ?? rel('out', 'work', 'handoff', 'stamp-frames')
  // the folder aside: the references this stamp makes lie here until it passes. A refusal takes it away
  fs.rmSync(aside, { recursive: true, force: true })
  const refuse = (why) => {
    fs.rmSync(aside, { recursive: true, force: true })
    return { pass: false, why }
  }
  // where a file of a reference is now: made by this stamp, in the folder aside, or kept in render/refs
  const refFile = (name) => (fs.existsSync(path.join(aside, name)) ? path.join(aside, name) : path.join(refsDir, name))
  const filesOf = (r) => [`${stem(r.what, r.frame)}.json`, r.half.file, ...r.cuts.map((c) => c.file)]
  const made = []
  /**
   * What this stamp made goes to its places, last and in one go: the pack, then the references, then the stamp.
   * `out` is the stamp, or null for a stamp that made a part of the references only. Returns '' or why.
   */
  const put = (out, wanted = null) => {
    // Order 410, MUST 6, in one go: what lies at every place this is about to write, replace or delete is kept
    // aside first (the two files of the pack, the references, the stamp). An error at any step after that puts all
    // of it back, each file by its sha256, and the stamp ends as a refusal: nothing of it is left in a place
    const kept = seams.kept
    const there = fs.existsSync(refsDir) ? fs.readdirSync(refsDir) : []
    const fresh = fs.existsSync(aside) ? fs.readdirSync(aside) : []
    const again = made.map((r) => stem(r.what, r.frame))
    const touched = [...there.filter((n) => again.some((s) => n.startsWith(`${s}-`) || n === `${s}.json`) || (wanted && !wanted.has(n))), ...fresh]
    const asThey = `The opening pack in ${short(packDir)}, the references in ${short(refsDir)} and ${short(stampFile)} are as they were before this stamp`
    try {
      keepPlaces(kept, [...PACK_NAMES.map((n) => path.join(packDir, n)), ...touched.map((n) => path.join(refsDir, n)), ...(out ? [stampFile] : [])], [packDir, refsDir])
    } catch (e) {
      fs.rmSync(kept, { recursive: true, force: true })
      return `nothing was put in its place, since what lies at the places of the stamp could not be kept aside first: ${e.message}. ${asThey}. Run the stamp again`
    }
    let why = ''
    let error = ''
    try {
      why = putPack(taken.bytes, packFiles, packDir, seams.write ?? fs.writeFileSync)
      if (!why) {
        fs.mkdirSync(refsDir, { recursive: true })
        // a reference that was made again takes the place of every file of the earlier one
        for (const r of made) {
          const s = stem(r.what, r.frame)
          for (const n of fs.readdirSync(refsDir)) if (n.startsWith(`${s}-`) || n === `${s}.json`) fs.rmSync(path.join(refsDir, n))
        }
        for (const n of fresh) fs.copyFileSync(path.join(aside, n), path.join(refsDir, n))
        // references no plan names any more leave the folder
        if (wanted) for (const n of fs.readdirSync(refsDir)) if (!wanted.has(n)) fs.rmSync(path.join(refsDir, n))
        if (out) writeJson(stampFile, out)
      }
    } catch (e) {
      error = e.message
    }
    if (why || error) {
      const notBack = putBack(kept)
      if (why) return notBack ? `${why}. ${notBack}` : why
      return `the stamp could not be put in its places in one go: ${error}. ${notBack || `What lay there before was put back, each file checked by its sha256. ${asThey}. Run the stamp again`}`
    }
    fs.rmSync(kept, { recursive: true, force: true })
    fs.rmSync(aside, { recursive: true, force: true })
    // what an earlier stamp left in its folder of work goes now that this pack is taken: nothing of a pack lies there
    fs.rmSync(packWork, { recursive: true, force: true })
    return ''
  }
  const reference = async (entry, rgb, width, height, facts) => {
    const r = await makeReference(entry, rgb, width, height, facts, aside)
    made.push(r)
    return r
  }

  say(`the opening pack the plan names fits the film of this commit, and is copied to ${short(packDir)} when the stamp passes: opening.bin ${packFiles['opening.bin'].slice(0, 12)}, manifest.json ${packFiles['manifest.json'].slice(0, 12)}`)
  // the pack as it was opened for that check: the folder is not read a second time
  const pack = taken.pack

  // the frames: those kept for this engine stay, the others are drawn (or left to another helper by --only)
  const references = []
  const missing = []
  let seen = null
  for (const what of ['film-b', 'loop']) {
    const list = plan.frames.filter((f) => f.what === what)
    const todo = []
    for (const entry of list) {
      const kept = args.again === true && (!only || only.includes(`${what}:${entry.frame}`)) ? null : keptReference(entry, hash, refsDir)
      if (kept) references.push(kept)
      else if (only && !only.includes(`${what}:${entry.frame}`)) missing.push(`${what}:${entry.frame}`)
      else todo.push(entry)
    }
    if (!todo.length) continue
    // a full picture drawn before for this engine is used again; the rest are drawn now
    const have = new Map()
    for (const entry of todo) {
      const rec = readOr(path.join(work, `${stem(what, entry.frame)}.json`))
      if (rec?.engineHash === hash && fs.existsSync(path.join(work, rec.file)) && L.sha256File(path.join(work, rec.file)) === rec.sha256) have.set(entry.frame, rec)
    }
    const draw = todo.filter((e) => !have.has(e.frame))
    if (draw.length) {
      seen ??= seams.draw ? { renderer: 'a test', browser: 'a test' } : await readRenderer({ local })
      say(`drawing ${what} ${draw.length === 1 ? 'frame' : 'frames'} ${draw.map((e) => e.frame).join(', ')} at ${format.width} x ${format.height} as the masters draw them`)
      const onLine = (l) => {
        const m = FRAME_LINE.exec(l)
        if (!m) return
        const rec = { what, frame: Number(m[2]), engineHash: hash, travelPx: Number(m[3]), samples: Number(m[4]), seconds: Number(m[5]), sha256: m[6], file: path.basename(m[7]), renderer: seen.renderer, browser: seen.browser }
        writeJson(path.join(work, `${stem(what, rec.frame)}.json`), rec)
        have.set(rec.frame, rec)
        say(`drawn: ${what} frame ${rec.frame}, ${rec.samples} samples, ${rec.seconds} s`)
      }
      const r = seams.draw ? await seams.draw(what, draw.map((e) => e.frame), onLine) : await runTool(ctx, 'shutter-frame.mjs', ['--what', what, '--frames', draw.map((e) => e.frame).join(','), '--out', short(work), ...(local ? ['--local'] : [])], onLine)
      if (r.code !== 0) return refuse(`the frames of ${what} could not be drawn: ${r.tail.slice(-3).join(' / ')}`)
    }
    for (const entry of todo) {
      const rec = have.get(entry.frame)
      if (!rec) return refuse(`${what} frame ${entry.frame} was not drawn`)
      const { data, info } = await sharp(path.join(work, rec.file)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
      if (info.width !== format.width || info.height !== format.height) return refuse(`${rec.file} is ${info.width} x ${info.height}`)
      const flat = L.pictureProblem(data, info.width, info.height)
      if (flat) return refuse(`${what} frame ${entry.frame}: ${flat}`)
      references.push(await reference(entry, data, info.width, info.height, { engineHash: hash, samples: rec.samples, travelPx: rec.travelPx, seconds: rec.seconds, png: { sha256: rec.sha256, bytes: fs.statSync(path.join(work, rec.file)).size }, renderer: rec.renderer, browser: rec.browser }))
    }
  }
  for (const entry of plan.frames.filter((f) => f.what === 'opening')) {
    if (entry.frame >= pack.frameCount) return refuse(`the opening has frames 0 to ${pack.frameCount - 1}, and the plan names ${entry.frame}`)
    // a reference of the opening is made from the pack that was just checked, every time: the same pack gives the
    // same files, and a pack with the same pictures and another manifest can not keep an older reference
    references.push(await reference(entry, await pack.frame(entry.frame), pack.width, pack.height, { engineHash: hash, samples: 0, pack: packFiles['opening.bin'], renderer: 'none: read from the opening pack, never drawn', browser: '' }))
  }
  const order = (r) => plan.frames.findIndex((f) => f.what === r.what && f.frame === r.frame)
  references.sort((a, b) => order(a) - order(b))

  // --proof writes a stamp that holds only the references made so far. It names what is still to draw, it can never be
  // released, and the full render refuses it by name. It is for proving the tools before the film is frozen.
  const proof = args.proof === true
  if (missing.length && released) return refuse(`a stamp can be released only when every frame of the plan has its reference, and ${missing.join(', ')} are still to draw`)
  if (missing.length && !proof) {
    // a part of the references is made and no stamp: the pack and what was made go to their places now
    const why = put(null)
    if (why) return refuse(why)
    return { pass: true, partial: true, why: `${references.length} of the plan's ${plan.frames.length} references are made for engine ${hash}; ${missing.join(', ')} are still to draw, so render/STAMP.json was not written. Bring the files of ${short(REFS_DIR)} together and run the stamp again` }
  }

  // the references the stamp will name, and no other (those no plan names any more leave the folder when it passes).
  // Their sizes are read where they lie now, and the pack's from the bytes that were opened: nothing is copied yet
  const wanted = new Set(references.flatMap(filesOf))
  const sizes = [...wanted].map((n) => fs.statSync(refFile(n)).size)
  const total = sizes.reduce((a, b) => a + b, 0)
  if (total > most.refs) return refuse(`the references are ${mb(total)}, over the ${mb(most.refs)} they may be in all. Take a cut out of the plan`)
  const big = [...PACK_NAMES.map((n) => ({ file: path.join(packDir, n), bytes: taken.bytes[n].length })), ...[...wanted].map((n) => ({ file: path.join(refsDir, n), bytes: fs.statSync(refFile(n)).size }))].find((f) => f.bytes > most.file)
  if (big) return refuse(`${short(big.file)} is over ${mb(most.file)}`)

  // the count of samples of every frame, for the projection of the short test
  say('reading the count of samples of every frame')
  const readSamples = async () => {
    const counts = {}
    const session = await Session.open({ local, what: 'handoff stamp', say })
    try {
      const run = new Run(session, { by: 'handoff', looks: false, say })
      for (const what of ['film-b', 'loop']) {
        const rule = sampleRule(what)
        const track = { kind: what === 'loop' ? 'loop' : 'film', name: what, format, tier: tierOf(rule.base), assets: 'full', fps: cfg.film.fps, step: 1 }
        const page = await run.page(track)
        const p = await run.plan(track)
        const has = track.kind === 'loop' ? p.loop : p.film.frameCount
        const got = await page.evaluate(([k, n, t]) => Array.from({ length: n }, (_, i) => window.showcase.dev.frameSamples(k, i, t)), [track.kind, has, rule.tier])
        counts[what] = L.runsOf(pieceCounts(rule, got, track.kind === 'loop').counts)
      }
    } finally {
      await session.close().catch(() => {})
    }
    return counts
  }
  const samples = seams.samples ? await seams.samples() : await readSamples()
  const count = (runs) => runs.reduce((n, [, k]) => n + k, 0)
  const frames = { 'film-b': count(samples['film-b']), loop: count(samples.loop), opening: pack.frameCount }
  frames['film-a'] = frames.opening + frames['film-b']
  const engineRefs = references.filter((r) => r.what !== 'opening')
  for (const r of engineRefs) {
    const want = L.countsOf(samples[r.what])[r.frame]
    if (want !== r.samples) return refuse(`${r.what} frame ${r.frame} was drawn with ${r.samples} samples and the rule now gives it ${want}. Run the stamp with --again`)
  }
  const rule = sampleRule('film-b')
  const out = {
    version: L.STAMP_VERSION,
    title: L.TITLE,
    about: 'The stamp of the render handoff: what the film is, what it was checked against and whether it may be rendered. Made by node tools/handoff.mjs stamp; see render/README.md. Do not edit by hand.',
    releasedForFinalRender: released,
    stillToDraw: missing,
    engineHash: hash,
    commit: String(git(['rev-parse', 'HEAD'])).trim(),
    made: new Date().toISOString(),
    seasonHashes: currentSeasonHashes(),
    format: { id: format.id, width: format.width, height: format.height, fps: cfg.film.fps },
    tier: { name: "the masters' tier", samples: rule.base, slow: cfg.deliver.master.slow ?? null, motion: cfg.tiers.final.motion ?? null, chunkFrames: cfg.deliver.master.chunkFrames },
    frames,
    drawnBy: { renderer: [...new Set(engineRefs.map((r) => r.renderer))].join(' | '), browser: [...new Set(engineRefs.map((r) => r.browser))].join(' | ') },
    measures: { half: L.HALF_FILTER, coarse: L.COARSE_MEASURE, glass: L.GLASS_MEASURE, files: 'lossless WebP, each decoded again and compared when it was written' },
    floors: plan.floors,
    floorsFrom: plan.floorsFrom ?? '',
    screenshot: plan.screenshot,
    references,
    test: plan.test,
    opening: { branch: plan.opening.branch, commit: plan.opening.commit, path: plan.opening.path, folder: short(PACK_DIR), frames: pack.frameCount, files: packFiles },
    sound: plan.sound,
    delivery: { folder: L.deliveryFolder(false), names: L.deliveryNames(format.width, format.height), test: L.testFilmName(format.width, format.height) },
    video: cfg.deliver.master.video,
    samples,
    disk: plan.disk,
  }
  const problems = L.stampProblems(out)
  if (problems.length) return refuse(`the stamp would not be whole: ${problems.join('; ')}`)
  // all refusals but one are behind: the pack is copied now, then the references, then the stamp. The copy of the
  // pack is held against what was opened before it takes its place, and where it is not that, nothing was written
  const why = put(out, wanted)
  if (why) return refuse(why)
  return { pass: true, why: `render/STAMP.json is written for engine ${hash}: ${references.length} references (${mb(total)}), the opening pack, releasedForFinalRender ${released}${missing.length ? `. It is a proof stamp: ${missing.join(', ')} are still to draw, and the full render refuses it` : ''}` }
}
