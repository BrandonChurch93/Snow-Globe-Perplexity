import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import sharp from 'sharp'
import { rel, readJson } from './paths.mjs'
import { engineHash, fileSha, sha256 } from './hashes.mjs'
import { Session, cfg, formatById } from './page.mjs'
import { globesFrame, globesShotAt } from './globes-film.mjs'
import { compositorHash, laidByOther, laidByOtherWords, otherCompositor } from './globes-hash.mjs'
import { withSource } from './source.mjs'
import { lastFrameWords, takeHead } from './takewords.mjs'

// Order 451. An animatic that the page draws: the frames of a plan (cut/FORM.md) from the film's own cameras, at a lower
// rate than the film's. Every frame that is drawn is a frame of the film at its own number, so a take's first frame is
// the frame after the cut, and the picture between two drawn frames is the earlier one held, never one of another take.

const name = (i) => `frame-${String(i).padStart(6, '0')}.png`

/** Writes a record beside itself and renames it, so that a write that is stopped leaves the record that was there. */
function writeRecord(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const part = `${file}.part`
  const fd = fs.openSync(part, 'w')
  try {
    fs.writeSync(fd, `${JSON.stringify(value, null, 2)}\n`)
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(part, file)
}

/** Takes out of a folder's record every picture that is not in the folder with the bytes the record names, so that a resumed draw draws it again. */
/** Lays a picture at its place as a file of its own: it is made beside the place and renamed onto it. What lay there under that name stays as it was under every other name it has, so a picture that an adoption with --link shares with the folder it was read from is not written into. */
function layPicture(file, make) {
  const part = `${file}.part`
  make(part)
  fs.renameSync(part, file)
}

function holdPictures(dir, recordFile, record, say) {
  const gone = Object.keys(record.frames).filter((key) => !fs.existsSync(path.join(dir, name(Number(key)))) || fileSha(path.join(dir, name(Number(key)))) !== record.frames[key]?.sha256)
  if (!gone.length) return
  for (const key of gone) delete record.frames[key]
  writeRecord(recordFile, record)
  say(`${gone.length === 1 ? `frame ${gone[0]}, which the record names, is` : `${gone.length} frames that the record names are`} not in the folder with the bytes the record names: ${gone.length === 1 ? 'it is' : 'they are'} out of the record, and drawn again where ${gone.length === 1 ? 'it is' : 'they are'} asked${gone.length > 1 ? ` (${gone.slice(0, 20).join(', ')}${gone.length > 20 ? ' and more' : ''})` : ''}`)
}

/** Takes out of a folder's record every frame of several globes that another compositor laid together, so that a resumed draw draws it again. */
function holdCompositor(recordFile, record, shots, say) {
  const other = laidByOther(record.frames, shots)
  if (!other.length) return
  for (const i of other) delete record.frames[i]
  writeRecord(recordFile, record)
  say(`${laidByOtherWords(other)}: ${other.length === 1 ? 'it is' : 'they are'} out of the record, and drawn again where ${other.length === 1 ? 'it is' : 'they are'} asked`)
}

export function readPlan(file) {
  if (typeof file !== 'string' || file === '') throw new Error('--plan needs the file of a plan, as cut/FORM.md describes it')
  let plan
  try {
    plan = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'))
  } catch (err) {
    if (err instanceof SyntaxError) throw new Error(`the plan in ${file} is not JSON: ${err.message.replace(/\s+/g, ' ')}`)
    throw new Error(err.code === 'ENOENT' ? `there is no plan at ${file}: the file is not there` : `the plan at ${file} cannot be read: ${err.message}`)
  }
  if (typeof plan !== 'object' || plan === null || Array.isArray(plan)) throw new Error(`the plan in ${file} is not an object with an id and a list of shots`)
  if (typeof plan.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(plan.id)) throw new Error(`the plan in ${file} has no id of small letters, digits and hyphens`)
  return { plan, sha: sha256(JSON.stringify(plan)) }
}

/** The cut list of a plan, worked out here from the film's own code without a page: the calls of the page's `dev.usePlan` and `dev.cut`. With null it is the cut of the config's film. */
export function planCut(plan) {
  return withSource(['/src/config.ts', '/src/film/shots.ts', '/src/film/cut.ts', '/src/film/moves.ts'], ({ config }, shots, cut, moves) => {
    if (plan !== null) {
      const words = shots.planProblems(plan, { seasons: config.seasons, cameras: Object.keys(config.cameras), beatsPerBar: config.film.beatsPerBar, globeMm: Math.max(config.globe.sphereDiameterMm, config.globe.baseDiameterMm) })
      if (words.length) throw new Error(`the plan is not valid:\n- ${words.join('\n- ')}`)
    }
    cut.usePlan(plan)
    const made = cut.filmCut()
    const problems = moves.cutProblems(made)
    if (problems.length) throw new Error(`the plan's cut is not valid:\n- ${problems.join('\n- ')}`)
    return JSON.parse(JSON.stringify(cut.cutList(made, moves.cameraKeys(made), moves.loopCamera(), moves.takeCameras(made))))
  })
}

/**
 * Where a record's cut list is not the plan's own: the first place that differs, in words, or null where the two are one cut.
 * Two numbers that are both not whole and lie less than a millionth apart are one number, written by the arithmetic of two machines.
 * A whole number, a frame, a count or a rate, is held as it is: no number beside it is taken for it.
 */
export function cutDifference(has, want) {
  if (JSON.stringify(has) === JSON.stringify(want)) return null
  const show = (v) => (v === undefined ? 'not there' : JSON.stringify(v).length > 48 ? `${JSON.stringify(v).slice(0, 48)}...` : JSON.stringify(v))
  const walk = (a, b, where) => {
    const said = `${where || 'the list'} is ${show(a)} in the record and ${show(b)} in the plan's cut`
    if (typeof a === 'number' && typeof b === 'number') return a === b || (Math.abs(a - b) < 1e-6 && !Number.isInteger(a) && !Number.isInteger(b)) ? null : said
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return a === b ? null : said
    if (Array.isArray(a) && a.length !== b.length) return `${where || 'the list'} holds ${a.length} in the record and ${b.length} in the plan's cut`
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = walk(a[k], b[k], Array.isArray(a) ? `${where}[${k}]` : where ? `${where}.${k}` : k)
      if (d) return d
    }
    return null
  }
  return walk(JSON.parse(JSON.stringify(has ?? null)), JSON.parse(JSON.stringify(want)), '')
}

export const framesDir = (plan, format, tier) => rel('out', 'work', 'animatic', `${plan.id}-${format}-${tier}`)
/** Where a joined film lies when no file is named. A film that is short of pictures has a name of its own, so that it never lies where a whole film lies. */
export const joinedFile = (plan, strip = true, partial = false) => rel('out', `animatic-${plan.id}${strip ? '' : '-nostrip'}${partial ? '-partial' : ''}.${cfg.export.container}`)

/** A film's name without its ending, whatever the ending's letters: its record is that with .json and its sheets begin with it. A film named as a record would be written over by its own record, and is refused. */
export function filmStem(out) {
  const ending = path.extname(out)
  if (ending.toLowerCase() === '.json') throw new Error(`the film cannot be named ${out}: a name that ends in .json is the name of a film's record, which is written beside the film`)
  return ending.length > 1 ? out.slice(0, -ending.length) : out
}

const DREW = ['renderer', 'browser', 'assets']
const HEAD = ['plan', 'planSha256', 'engineHash', 'tier', 'format', 'fps', 'frameCount', ...DREW]
/** What a folder of frames is of, and what drew it. Two folders with the same head hold frames of the same film. */
export const headOf = (record) => Object.fromEntries(HEAD.map((k) => [k, record[k]]))
const placeOf = (file) => {
  const r = path.relative(rel(), file)
  return r && !r.startsWith('..') && !path.isAbsolute(r) ? r : file
}

/** The frames to draw, in passes, so that a run that is stopped leaves a whole film at a lower rate: the coarse grid, the take ends off the step's grid, the rest, and of the rest the shakes last. */
export function passes(list, step, coarse) {
  const all = []
  for (let i = 0; i < list.frameCount; i += step) all.push(i)
  const first = coarse && coarse > step && coarse % step === 0 ? all.filter((i) => i % coarse === 0) : all
  const shake = (i) => list.takes.find((t) => i >= t.first && i <= t.last)?.kind === 'shake'
  const ends = list.takes.map((t) => t.last).filter((i) => !all.includes(i))
  const rest = all.filter((i) => !first.includes(i))
  return [first, ends, rest.filter((i) => !shake(i)), rest.filter(shake)].filter((p) => p.length)
}

export function stepProblems(list, step) {
  const out = []
  if (!Number.isInteger(step) || step < 1) return [`the step is not a whole number of frames, one or more: ${step}`]
  for (const t of list.takes) if (t.first % step !== 0) out.push(`take ${t.id} begins on frame ${t.first}, which a step of ${step} frames does not draw: its cut would not be on its beat line`)
  return out
}

/** The assets a page drew from, as the page says them: a hash of its set and of the season hashes of the `assets/index.json` it read. */
export const assetsOf = (info) => sha256(JSON.stringify([info.assets, info.seasonHashes])).slice(0, 16)

/**
 * Draws the frames that are asked and not there yet. A folder of another engine, plan, tier, format, renderer, browser or set of assets is not drawn into: its frames are another film's.
 * Nor is a folder whose record holds another cut list than the plan's: the join would refuse it once it is drawn.
 * @param {{ plan: Record<string, any>, sha: string, tier: string, format: string, step: number, coarse?: number, first?: number | null, last?: number | null, dir?: string, say?: (line: string) => void }} options
 */
export async function drawFrames({ plan, sha, tier, format, step, coarse, first = null, last = null, dir = framesDir(plan, format, tier), say = console.log }) {
  formatById(format)
  fs.mkdirSync(dir, { recursive: true })
  const recordFile = path.join(dir, 'frames.json')
  const session = await Session.open({ what: `animatic of the plan ${plan.id}` })
  try {
    const page = await session.page({ format })
    await page.evaluate((p) => window.showcase.dev.usePlan(p), plan)
    const { list, problems } = await page.evaluate(() => window.showcase.dev.cut())
    if (problems.length) throw new Error(`the plan's cut is not valid:\n- ${problems.join('\n- ')}`)
    const wrong = stepProblems(list, step)
    if (wrong.length) throw new Error(wrong.join('\n'))
    const info = await page.evaluate(() => window.showcase.info())
    const drew = session.record(info)
    const head = { plan: plan.id, planSha256: sha, engineHash: info.engineHash, tier, format, fps: list.fps, frameCount: list.frameCount, renderer: drew.renderer, browser: drew.browser, assets: assetsOf(info) }
    let record = fs.existsSync(recordFile) ? readJson(recordFile) : null
    const off = record ? HEAD.filter((k) => JSON.stringify(record[k]) !== JSON.stringify(head[k])) : []
    if (off.length) throw new Error(`${placeOf(dir)} is not drawn into: its frames are another film's, by ${off.map((k) => `${k} (${record[k] === undefined ? 'not named' : record[k]} in its record, ${head[k]} now)`).join(', ')}. Remove it, or name another folder with --frames.`)
    const cut = record ? cutDifference(record.list, list) : null
    if (cut) throw new Error(`${placeOf(dir)} is not drawn into: its record's cut list is not the plan's own: ${cut}. Its frames are of another cut. Remove it, or name another folder with --frames.`)
    if (record) holdPictures(dir, recordFile, record, say)
    if (record) holdCompositor(recordFile, record, list.shots, say)
    record ??= { ...head, list, frames: {} }
    const drawable = (i) => (first === null || i >= first) && (last === null || i <= last)
    const order = passes(list, step, coarse).map((p) => p.filter(drawable))
    const total = order.reduce((n, p) => n + p.length, 0)
    let done = 0
    let drawn = 0
    const t0 = Date.now()
    for (const [n, pass] of order.entries()) {
      for (const i of pass) {
        done++
        if (record.frames[i] && fs.existsSync(path.join(dir, name(i)))) continue
        const t = Date.now()
        const several = globesShotAt(list.shots, i) ? await globesFrame({ session, page, index: i, tier, format }) : null
        if (!several) await page.evaluate(([i, tier]) => window.showcase.renderFilmFrame(i, tier), [i, tier])
        const png = several ? several.png : await session.grab(page)
        const state = { ...(await page.evaluate((i) => window.showcase.filmState(i), i)), ...(several ? { season: several.seasons } : {}) }
        layPicture(path.join(dir, name(i)), (part) => fs.writeFileSync(part, png))
        record.frames[i] = { sha256: sha256(png), seconds: Math.round((Date.now() - t) / 100) / 10, camera: state.camera.map((v) => Math.round(v * 1000) / 1000), shot: state.shot, season: state.season, ...(several ? { compositor: compositorHash() } : {}) }
        writeRecord(recordFile, record)
        drawn++
        say(`pass ${n + 1} of ${order.length}, frame ${i} (${done} of ${total}): ${record.frames[i].seconds} s, ${record.frames[i].sha256.slice(0, 16)}, ${state.shot}, ${state.season}`)
      }
    }
    if (drawn) say(`drew ${drawn} frames in ${Math.round((Date.now() - t0) / 1000)} s`)
    if (page.errors.length) say(`page messages:\n${page.errors.slice(0, 10).join('\n')}`)
    return { dir, record }
  } finally {
    await session.close()
  }
}

/** Why a folder's record is not of the film that is asked, in words, or null where it is. */
function otherFilm(record, want) {
  const off = []
  const other = (k) => want[k] !== undefined && record[k] !== want[k]
  if (other('engineHash')) off.push(`another engine (${record.engineHash}, where ${want.engineHash} is asked)`)
  if (other('plan') || other('planSha256')) off.push(`another plan (${record.plan} ${String(record.planSha256).slice(0, 16)}, where ${want.plan} ${String(want.planSha256).slice(0, 16)} is asked)`)
  if (other('tier')) off.push(`another tier (${record.tier}, where ${want.tier} is asked)`)
  if (other('format')) off.push(`another format (${record.format}, where ${want.format} is asked)`)
  for (const k of DREW) if (want[k] !== undefined && record[k] !== undefined && record[k] !== want[k]) off.push(`another ${k === 'assets' ? 'set of assets' : k} (${record[k]}, where ${want[k]} is asked)`)
  if (off.length) return `it is of ${off.join(' and ')}`
  const cut = cutDifference(record.list, want.list)
  return cut ? `its cut list is not the plan's own: ${cut}` : null
}

/** The record of a folder of frames, or why the folder is not taken: it holds none, its frames are another film's, or its cut list is not the one the plan gives. */
function folderOf(d, want) {
  const file = path.join(d, 'frames.json')
  if (!fs.existsSync(file)) return { why: 'it holds no frames.json, the record of its frames' }
  let record
  try {
    record = readJson(file)
  } catch (err) {
    return { why: `its frames.json cannot be read (${err.message})` }
  }
  if (typeof record !== 'object' || record === null || typeof record.frames !== 'object' || record.frames === null || typeof record.list !== 'object' || record.list === null) return { why: 'its frames.json is not the record of a folder of frames' }
  const why = otherFilm(record, want)
  return why ? { why } : { record }
}

/** Gathers the folders that several machines drew of one plan into one: cut/FORM.md, "A plan drawn on several machines". */
export function gatherFrames({ plan, sha, list, tier, format, engine = engineHash(), from, dir = framesDir(plan, format, tier), step = 0, say = console.log }) {
  formatById(format)
  const want = { plan: plan.id, planSha256: sha, engineHash: engine, tier, format, list }
  const read = (d) => folderOf(d, want)
  const folders = [...new Set(from.map((d) => path.resolve(d)))].filter((d) => d !== path.resolve(dir))
  const own = fs.existsSync(path.join(dir, 'frames.json')) ? read(dir) : null
  if (own?.why) throw new Error(`${placeOf(dir)}, the folder to gather into, cannot be gathered into: ${own.why}. Remove it, or name another folder with --frames.`)
  let any = Boolean(own)
  const merged = new Map()
  const twice = new Map((own?.record.gathered?.twice ?? []).filter((t) => own.record.frames[t.frame]?.sha256 === t.kept.sha256).map((t) => [t.frame, { ...t, other: [...t.other] }]))
  const found = new Set()
  const stats = []
  const refused = []
  const take = (d, record, into) => {
    const unnamed = DREW.filter((k) => record[k] === undefined)
    for (const k of DREW) want[k] ??= record[k]
    const st = { dir: placeOf(d), listed: 0, taken: 0, sameBytesTwice: 0, otherBytesTwice: 0, notInTheFolder: [], otherBytesThanRecorded: [] }
    for (const [key, entry] of Object.entries(record.frames)) {
      st.listed++
      const i = Number(key)
      const file = path.join(d, name(i))
      if (!Number.isInteger(i) || i < 0 || i >= list.frameCount || String(i) !== key || !fs.existsSync(file)) {
        st.notInTheFolder.push(key)
        continue
      }
      const has = fileSha(file)
      if (has !== entry?.sha256) {
        st.otherBytesThanRecorded.push(i)
        continue
      }
      if (otherCompositor(list.shots, i, entry)) {
        ;(st.otherCompositor ??= []).push(i)
        continue
      }
      const kept = merged.get(i)
      if (kept) {
        if (kept.entry.sha256 === has) st.sameBytesTwice++
        else {
          st.otherBytesTwice++
          found.add(i)
          if (!twice.has(i)) twice.set(i, { frame: i, kept: { from: kept.from, sha256: kept.entry.sha256 }, other: [] })
          if (!twice.get(i).other.some((o) => o.from === st.dir && o.sha256 === has)) twice.get(i).other.push({ from: st.dir, sha256: has })
        }
        continue
      }
      merged.set(i, { entry, from: st.dir })
      st.taken++
      if (into) layPicture(path.join(dir, name(i)), (part) => fs.copyFileSync(file, part))
    }
    stats.push(st)
    const more = [
      st.sameBytesTwice ? `${st.sameBytesTwice} there already with the same bytes` : '',
      st.otherBytesTwice ? `${st.otherBytesTwice} there already with other bytes, kept as they were` : '',
      st.notInTheFolder.length ? `${st.notInTheFolder.length} named in its record and not in the folder` : '',
      st.otherBytesThanRecorded.length ? `${st.otherBytesThanRecorded.length} whose bytes are not the ones its record names, left out` : '',
      st.otherCompositor ? `${st.otherCompositor.length} of several globes whose record names another compositor than this checkout's, or none, left out` : '',
    ].filter(Boolean)
    say(`${st.dir}: ${st.listed} frames in its record, ${st.taken} taken${more.length ? `, ${more.join(', ')}` : ''}`)
    if (unnamed.length) say(`${st.dir}: its record names no ${unnamed.join(', ')}, as an earlier tool wrote it, so ${unnamed.length === 1 ? 'that is' : 'those are'} not held against the other folders`)
  }
  if (own) take(dir, own.record, false)
  for (const d of folders) {
    const got = read(d)
    if (got.why) {
      refused.push({ dir: placeOf(d), why: got.why })
      say(`refused ${placeOf(d)}: ${got.why}. None of its frames is taken.`)
      continue
    }
    if (!any) fs.mkdirSync(dir, { recursive: true })
    any = true
    take(d, got.record, true)
  }
  if (!any) throw new Error(`no folder could be gathered: ${refused.map((r) => `${r.dir}, ${r.why}`).join('; ')}`)
  const frames = Object.fromEntries([...merged.keys()].sort((a, b) => a - b).map((i) => [i, merged.get(i).entry]))
  const all = [...twice.values()].sort((a, b) => a.frame - b.frame)
  const drew = Object.fromEntries(DREW.filter((k) => want[k] !== undefined).map((k) => [k, want[k]]))
  const record = { plan: plan.id, planSha256: sha, engineHash: engine, tier, format, fps: list.fps, frameCount: list.frameCount, ...drew, list, frames, gathered: { from: stats, refused, twice: all } }
  writeRecord(path.join(dir, 'frames.json'), record)
  const twiceFile = path.join(dir, 'twice.json')
  if (all.length) writeRecord(twiceFile, { plan: plan.id, planSha256: sha, engineHash: engine, tier, format, count: all.length, frames: all })
  else fs.rmSync(twiceFile, { force: true })
  const now = all.filter((t) => found.has(t.frame))
  for (const t of now.slice(0, 20)) say(`frame ${t.frame} is there twice with other bytes: kept ${t.kept.sha256.slice(0, 16)} of ${t.kept.from}, left ${t.other.map((o) => `${o.sha256.slice(0, 16)} of ${o.from}`).join(' and ')}`)
  if (now.length) say(`${now.length === 1 ? 'that frame is' : `${now.length} frames are`} there twice with other bytes, which is a fault: ${all.length === now.length ? '' : `with the ${all.length - now.length} of earlier gathers `}${all.length === 1 ? 'it is' : `all ${all.length} are`} named in ${placeOf(twiceFile)}, and the picture of the folder given first is kept`)
  const starts = list.takes.filter((t) => t.kind !== 'globes' && !merged.has(t.first))
  if (starts.length) say(`not there yet, the first frame of ${starts.length === 1 ? 'the take' : 'the takes'} ${starts.slice(0, 12).map((t) => `${t.id} (frame ${t.first})`).join(', ')}${starts.length > 12 ? ` and of ${starts.length - 12} more` : ''}`)
  const numbers = Object.keys(frames).map(Number)
  say(`gathered ${numbers.length} frames${numbers.length ? `, ${numbers[0]} to ${numbers.at(-1)},` : ''} of the ${list.frameCount} of the plan ${plan.id} into ${placeOf(dir)}`)
  if (step) {
    const wanted = wantedFrames(list, step).filter((f) => takeOf(list, f).kind !== 'globes' || numbers.some((d) => d >= takeOf(list, f).first && d <= takeOf(list, f).last))
    const lack = wanted.filter((f) => !merged.has(f))
    say(lack.length ? `of the ${wanted.length} drawn pictures that a film at a step of ${step} frames is made of, ${lack.length} are not there yet: --join names them` : `all ${wanted.length} drawn pictures that a film at a step of ${step} frames is made of are there`)
  }
  const count = (pick) => stats.reduce((n, st) => n + pick(st).length, 0)
  const faultWords = [
    refused.length ? `refused ${refused.length === 1 ? 'the folder' : `${refused.length} folders:`} ${refused.map((r) => r.dir).join(', ')}` : '',
    count((st) => st.notInTheFolder) ? `found ${count((st) => st.notInTheFolder)} frames named in a record and not in its folder` : '',
    count((st) => st.otherBytesThanRecorded) ? `left out ${count((st) => st.otherBytesThanRecorded)} frames whose bytes are not the ones their record names` : '',
    count((st) => st.otherCompositor ?? []) ? `left out ${count((st) => st.otherCompositor ?? [])} frames of several globes whose record names another compositor than this checkout's, or none` : '',
    now.length ? `found ${now.length} frames that two folders hold with other bytes` : '',
  ].filter(Boolean)
  return { dir, record, refused, twice: all, faults: faultWords.length > 0, faultWords }
}

/** The plates of a folder by the film's frame number: `frame-000960.png` or `960.png`, png or jpg. Other files are passed over. */
export function platesIn(dir) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`the folder of plates is not there: ${dir}`)
  const out = new Map()
  for (const f of fs.readdirSync(dir).sort()) {
    const m = /^(?:frame-)?(\d+)\.(?:png|jpe?g)$/i.exec(f)
    if (!m) continue
    const i = Number(m[1])
    if (out.has(i)) throw new Error(`the folder of plates holds frame ${i} twice: ${path.basename(out.get(i))} and ${f}`)
    out.set(i, path.join(dir, f))
  }
  return new Map([...out].sort((a, b) => a[0] - b[0]))
}

const FONT = 'DejaVu Sans, Liberation Sans, Noto Sans, Helvetica, Arial, sans-serif'
const STRIP_GROUND = '#0a0c11'
const STAND_IN_GROUND = '#8a3d00'
const ENCODERS = { h264: 'libx264' }
const SOUND_ENCODERS = { aac: 'aac' }
// The encoder's bytes depend on its thread count, so it is pinned, as the rough cut pins it.
const ENCODER_THREADS = '2'
// An AAC stream ends on a whole packet of 1024 samples, so the sound in the film may be this much off the film's length, in seconds.
const SOUND_SLACK = 0.05
const xml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const takeOf = (list, f) => list.takes.find((t) => f >= t.first && f <= t.last) ?? list.takes.at(-1)

/** The drawn frame a film frame is shown by: the latest one of its own take at or before it, and the take's earliest where there is none yet. Never one of another take, so a held picture does not cross a cut. */
export function pictureOf(list, drawn, f) {
  const t = takeOf(list, f)
  const own = drawn.filter((d) => d >= t.first && d <= t.last)
  if (!own.length) return null
  const before = own.filter((d) => d <= f)
  return before.length ? before.at(-1) : own[0]
}

function probe(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,codec_name,pix_fmt,width,height,r_frame_rate,nb_read_frames,sample_rate,channels,duration', '-of', 'json', file], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffprobe failed: ${r.stderr}`)
  const streams = JSON.parse(r.stdout).streams
  const v = streams.find((s) => s.codec_type === 'video')
  const a = streams.find((s) => s.codec_type === 'audio')
  const [num, den] = v.r_frame_rate.split('/').map(Number)
  return { streams: streams.length, codec: v.codec_name, pixFmt: v.pix_fmt, width: v.width, height: v.height, fps: num / (den || 1), frames: Number(v.nb_read_frames), ...(a ? { sound: { codec: a.codec_name, sampleRate: Number(a.sample_rate), channels: a.channels, seconds: Number(a.duration) } } : {}) }
}

/** The length and the form of a sound file, read from the file. */
function soundOf(file) {
  if (!fs.existsSync(file)) throw new Error(`the sound is not there: ${file}`)
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name,sample_rate,channels,duration:format=duration', '-of', 'json', file], { encoding: 'utf8' })
  const read = r.status === 0 ? JSON.parse(r.stdout) : null
  const a = read?.streams?.[0]
  const seconds = Number(a?.duration ?? read?.format?.duration)
  if (!a || !(seconds > 0)) throw new Error(`${file} holds no sound that can be read${r.stderr ? `: ${r.stderr.trim()}` : ''}`)
  return { codec: a.codec_name, sampleRate: Number(a.sample_rate), channels: a.channels, seconds }
}

/** Lays a wav under a film that has its picture already: the picture is copied as it is, and the sound is cut or filled with silence to the film's length. */
function laySound(picture, wav, seconds, out) {
  const encoder = SOUND_ENCODERS[cfg.export.audioCodec]
  if (!encoder) throw new Error(`no encoder for ${cfg.export.audioCodec}`)
  const d = seconds.toFixed(6)
  const r = spawnSync(
    'ffmpeg',
    [
      '-v', 'error', '-y', '-i', picture, '-i', wav,
      '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy',
      '-af', `apad=whole_dur=${d},atrim=duration=${d}`, '-c:a', encoder, '-b:a', `${cfg.export.audioKbps}k`, '-ar', String(cfg.audio.sampleRate),
      '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact',
      '-movflags', '+faststart', '-f', cfg.export.container, out,
    ],
    { encoding: 'utf8' },
  )
  if (r.status !== 0) throw new Error(`ffmpeg could not lay the sound under the film: ${r.stderr}`)
}

/** How much the picture of the joined film changes from each frame to the next, read back from the file itself: the mean difference of the luma, 0 to 255, on a small copy. */
function changes(file, frames) {
  const w = 160
  const h = 90
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-an', '-vf', `scale=${w}:${h},format=gray`, '-f', 'rawvideo', 'pipe:1'], { maxBuffer: w * h * (frames + 8) })
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file} back: ${r.stderr}`)
  const out = [0]
  for (let n = 1; n < frames; n++) {
    let sum = 0
    for (let i = 0; i < w * h; i++) sum += Math.abs(r.stdout[n * w * h + i] - r.stdout[(n - 1) * w * h + i])
    out.push(sum / (w * h))
  }
  return out
}

/** The frames that a film at a step is made of: every `step`th frame of the whole film, and the first and the last frame of every take. */
export function wantedFrames(list, step) {
  const out = new Set()
  for (let i = 0; i < list.frameCount; i += step) out.add(i)
  for (const t of list.takes) out.add(t.first).add(t.last)
  return [...out].sort((a, b) => a - b)
}

/**
 * The wanted picture that a frame of the joined film stands in for, or null where the frame is shown as a whole film shows it: by the latest wanted picture
 * of its take at or before it, or by a later one that is there. `wanted` are the wanted pictures of the frame's take, `have` the ones that are there.
 */
export function standsInFor({ frame, shown, wanted, have }) {
  const w = wanted.filter((x) => x <= frame).at(-1)
  if (w === undefined || have.includes(w)) return null
  return shown !== null && shown > w && shown <= frame ? null : w
}

/**
 * What the strip says of the picture that a frame of the joined film is shown by. `missing` is the wanted picture it stands in for, or null.
 * @param {{ frame: number, shown: number | null, plate?: boolean, missing?: number | null }} of
 */
export function stripWords({ frame, shown, plate = false, missing = null }) {
  if (missing !== null) return shown === null ? `card stands in for ${missing}` : `${shown} stands in for ${missing}`
  return shown === frame ? (plate ? 'plate' : '') : `${plate ? 'plate' : 'picture'} of frame ${shown}`
}

/** Frames in words, take by take: `pull: 24, 36; low: 216`. A plate that is not there is named as one. */
function byTake(list, entries) {
  const out = []
  for (const e of entries) {
    const take = takeOf(list, e.frame).id
    if (out.at(-1)?.take !== take) out.push({ take, words: [] })
    out.at(-1).words.push(e.plate ? `a plate for ${e.frame}` : String(e.frame))
  }
  return out.map((g) => `${g.take}: ${g.words.join(', ')}`).join('; ')
}

/**
 * Joins the drawn frames of a plan into a film at film.previewFps and lays the takes out on sheets: cut/FORM.md, "An animatic of a plan".
 * `list` is the plan's own cut list and `of` the film that is asked, which the folder's record is held against.
 * `out` is the film's file, or what gives it once it is known whether the film is short of pictures.
 * @param {{ dir: string, out: string | ((partial: boolean) => string), list: Record<string, any>, of?: Record<string, string>, step?: number, partial?: boolean, strip?: boolean, sound?: string | null, plates?: string | null, say?: (line: string) => void }} options
 */
export async function joinDrawn({ dir, out: named, list, of = {}, step, partial = false, strip: withStrip = true, sound = null, plates = null, say = console.log }) {
  if (typeof named === 'string') filmStem(named)
  const { record, why } = folderOf(dir, { ...of, list })
  if (why) throw new Error(`${placeOf(dir)}, the folder to join, is not joined: ${why}. Its frames are another film's. Draw the plan into another folder, or gather the folders that hold this plan's frames.`)
  const { width: W, height: H } = formatById(record.format)
  const rate = cfg.film.previewFps
  const per = list.fps / rate
  if (!Number.isInteger(per)) throw new Error(`the film's ${list.fps} frames a second are not a whole number of times film.previewFps (${rate})`)
  step ??= per
  if (!Number.isInteger(step) || step < 1) throw new Error(`the step is not a whole number of frames, one or more: ${step}`)
  const absent = ['ffmpeg', 'ffprobe'].filter((bin) => spawnSync(bin, ['-version'], { stdio: 'ignore' }).error)
  if (absent.length) throw new Error(`${absent.join(' and ')} ${absent.length === 1 ? 'was' : 'were'} not found on this machine: the join needs ffmpeg to write the film and ffprobe to read it back`)
  const wav = sound ? soundOf(sound) : null
  const there = Object.keys(record.frames).map(Number).filter((i) => fs.existsSync(path.join(dir, name(i)))).sort((a, b) => a - b)
  const otherBytes = there.filter((i) => fileSha(path.join(dir, name(i))) !== record.frames[i]?.sha256)
  const otherLaid = there.filter((i) => !otherBytes.includes(i) && otherCompositor(list.shots, i, record.frames[i]))
  const drawn = otherBytes.length || otherLaid.length ? there.filter((i) => !otherBytes.includes(i) && !otherLaid.includes(i)) : there
  const off = otherBytes.length ? `${otherBytes.length === 1 ? `the picture of frame ${otherBytes[0]} does` : `the pictures of frames ${otherBytes.join(', ')} do`} not have the bytes that the record names, and ${otherBytes.length === 1 ? 'is' : 'are'} not joined` : ''
  if (off) say(off)
  const stale = otherLaid.length ? `${laidByOtherWords(otherLaid)}: ${otherLaid.length === 1 ? 'it is' : 'they are'} not joined` : ''
  if (stale) say(stale)
  const plateFiles = plates ? platesIn(plates) : new Map()
  const fromPlates = (t) => t.kind === 'globes' && ![...drawn, ...otherLaid].some((d) => d >= t.first && d <= t.last)
  const plated = (f) => f < list.frameCount && fromPlates(takeOf(list, f))
  const plateFrames = [...plateFiles.keys()].filter(plated).sort((a, b) => a - b)
  const strays = [...plateFiles.keys()].filter((f) => !plated(f)).sort((a, b) => a - b)
  const wanted = wantedFrames(list, step).filter((f) => !plated(f))
  const platedTakes = list.takes.filter(fromPlates)
  const missing = wanted.filter((f) => !drawn.includes(f))
  const noPlate = platedTakes.filter((t) => !plateFiles.has(t.first))
  const pictures = wanted.length + platedTakes.length
  const short = [...missing.map((frame) => ({ frame })), ...noPlate.map((t) => ({ frame: t.first, plate: true }))].sort((a, b) => a.frame - b.frame)
  const out = typeof named === 'function' ? named(short.length > 0) : named
  const stem = filmStem(out)
  const missingFile = path.join(dir, 'missing.json')
  if (short.length) writeRecord(missingFile, { plan: record.plan, planSha256: record.planSha256, engineHash: record.engineHash, tier: record.tier, format: record.format, step, wanted: pictures, missing: short.length, frames: missing, plates: noPlate.map((t) => t.first), otherBytes, ...(otherLaid.length ? { otherCompositor: otherLaid } : {}) })
  else fs.rmSync(missingFile, { force: true })
  const lack =
    `${placeOf(dir)} is short of ${short.length} of the ${pictures} pictures that a film of this plan at a step of ${step} frames is made of: the frames from 0 on in steps of ${step}, the first and the last frame of every take${platedTakes.length ? ', and a plate for the first frame of every take that is shown from plates' : ''}.\n` +
    `${short.length > 20 ? 'The first 20' : 'They are'}, take by take: ${byTake(list, short.slice(0, 20))}.\n` +
    `${off ? `${off[0].toUpperCase()}${off.slice(1)}.\n` : ''}${stale ? `${stale[0].toUpperCase()}${stale.slice(1)}.\n` : ''}All of them are named in ${placeOf(missingFile)}`
  if (missing.length && !partial) throw new Error(`the join writes no film: ${lack}. Draw them, or gather the folders that hold them. A film at another step is asked with --step, and a film of what is there with --partial.`)
  for (const t of partial ? [] : noPlate) {
    const what = `frame ${t.first}, the first frame of the take ${t.id} of the globes shot ${t.shot}`
    const how = `files named by the film's frame number (frame-${String(t.first).padStart(6, '0')}.png or ${t.first}.png), ${W} x ${H} as the format ${record.format} is`
    throw new Error(`${plates ? `${what}, has no plate in ${placeOf(plates)}: ${how}.` : `the join stops at ${what}: the folder holds no drawn frame of that take. Draw it, or give its frames in a folder with --plates <dir>, ${how}.`} A film of what is there is asked with --partial.`)
  }
  if (short.length) say(`a part of a film, as --partial asks: ${lack} and in the film's record.`)
  for (const f of plateFrames) {
    const meta = await sharp(plateFiles.get(f)).metadata()
    if (meta.width !== W || meta.height !== H) throw new Error(`the plate ${placeOf(plateFiles.get(f))} is ${meta.width} x ${meta.height}, not the ${W} x ${H} of the format ${record.format}`)
  }
  const total = Math.ceil(list.frameCount / per)
  const beats = list.beatsPerBar
  const lines = [...list.barLines, list.frameCount]
  const beatOf = (f) => {
    let bar = lines.length - 2
    while (bar > 0 && f < lines[bar]) bar--
    const span = lines[bar + 1] - lines[bar]
    const beat = Math.min(beats - 1, Math.floor(((f - lines[bar]) / span) * beats + 1e-9))
    return { bar, beat, line: lines[bar] + (beat * span) / beats }
  }
  const strip = Math.round(H * 0.052)
  const size = Math.round(strip * 0.52)
  const label = (f, d, t, plate, missing) => {
    const { bar, beat } = beatOf(f)
    const cols = [
      [0.012, `${list.plan ?? 'film'}: ${t.id}`],
      [0.4, `bar ${bar} beat ${beat}`],
      [0.56, `frame ${f}`],
      [0.69, `${(f / list.fps).toFixed(2)} s`],
      [0.79, stripWords({ frame: f, shown: d, plate, missing })],
    ]
    const text = cols.map(([x, w]) => `<text x="${Math.round(x * W)}" y="${Math.round(strip * 0.68)}" font-family="${FONT}" font-size="${size}" fill="#e8ebf0">${xml(w)}</text>`).join('')
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${strip}"><rect width="100%" height="100%" fill="${missing === null ? STRIP_GROUND : STAND_IN_GROUND}" fill-opacity="${missing === null ? 0.62 : 0.92}"/>${text}</svg>`)
  }
  const card = async (t, plate) => {
    const why = plate ? 'no plate of this take is given' : 'no frame of this take is drawn'
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#14161b"/><text x="50%" y="46%" text-anchor="middle" font-family="${FONT}" font-size="${Math.round(H * 0.05)}" fill="#c9ced6">${xml(t.id)}</text><text x="50%" y="56%" text-anchor="middle" font-family="${FONT}" font-size="${Math.round(H * 0.034)}" fill="#8b93a1">${xml(why)}</text></svg>`
    return sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer()
  }
  const held = new Map()
  const base = async (d, t, plate) => {
    const key = d === null ? `none ${t.id}` : `${plate ? 'plate' : 'drawn'} ${d}`
    if (!held.has(key)) {
      held.clear()
      const picture = d === null ? null : plate ? sharp(plateFiles.get(d)).flatten({ background: '#000000' }) : sharp(path.join(dir, name(d))).flatten({ background: '#000000' }).resize(W, H)
      held.set(key, picture ? await picture.removeAlpha().raw().toBuffer() : await card(t, plate))
    }
    return held.get(key)
  }
  const platesShown = new Map()
  const shownIn = new Map(list.takes.map((t) => [t.id, new Set()]))
  const wantedIn = new Map(list.takes.map((t) => [t.first, fromPlates(t) ? [t.first] : wanted.filter((f) => f >= t.first && f <= t.last)]))
  let standIns = 0
  const frameAt = async (n) => {
    const f = n * per
    const t = takeOf(list, f)
    const plate = fromPlates(t)
    const have = plate ? plateFrames : drawn
    const d = pictureOf(list, have, f)
    const missing = standsInFor({ frame: f, shown: d, wanted: wantedIn.get(t.first), have })
    if (missing !== null) standIns++
    if (d !== null) shownIn.get(t.id).add(d)
    if (plate && d !== null) {
      const shown = platesShown.get(d) ?? { frame: d, file: path.basename(plateFiles.get(d)), sha256: fileSha(plateFiles.get(d)), take: t.id, first: f, last: f, joinedFrames: 0 }
      shown.last = f
      shown.joinedFrames++
      platesShown.set(d, shown)
    }
    const picture = await base(d, t, plate)
    if (!withStrip) return picture
    return sharp(picture, { raw: { width: W, height: H, channels: 3 } }).composite([{ input: label(f, d, t, plate, missing), left: 0, top: H - strip }]).removeAlpha().raw().toBuffer()
  }

  const encoder = ENCODERS[cfg.export.videoCodec]
  if (!encoder) throw new Error(`no encoder for ${cfg.export.videoCodec}`)
  const starts = list.takes.map((t) => Math.ceil(t.first / per))
  const gop = String(Math.max(...list.takes.map((t) => Math.ceil((t.last - t.first + 1) / per))))
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const temp = `${out}.part.${cfg.export.container}`
  const ff = spawn(
    'ffmpeg',
    [
      '-v', 'error', '-y',
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', String(rate), '-i', 'pipe:0',
      '-an', '-map_metadata', '-1',
      '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
      '-c:v', encoder, '-preset', 'medium', '-pix_fmt', 'yuv420p',
      '-threads', ENCODER_THREADS, '-g', gop, '-sc_threshold', '0', '-force_key_frames', 'expr:' + starts.map((n) => `eq(n,${n})`).join('+'), '-x264-params', 'ipratio=1.0:pbratio=1.0',
      '-b:v', `${Math.round(cfg.previewFilm.bitrateMbps * 1000)}k`,
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
      '-fflags', '+bitexact', '-flags:v', '+bitexact',
      '-movflags', '+faststart', '-f', cfg.export.container, temp,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  )
  const done = new Promise((resolve, reject) => {
    ff.on('error', (err) => reject(new Error(`ffmpeg could not be run: ${err.message}`)))
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ended with code ${code}`))))
  })
  done.catch(() => {})
  ff.stdin.on('error', () => {})
  for (let n = 0; n < total; n++) if (!ff.stdin.write(await frameAt(n))) await Promise.race([new Promise((resolve) => ff.stdin.once('drain', resolve)), done])
  ff.stdin.end()
  await done
  const seconds = total / rate
  fs.rmSync(`${stem}.json`, { force: true })
  if (wav) {
    const under = `${out}.sound.${cfg.export.container}`
    try {
      laySound(temp, sound, seconds, under)
      fs.renameSync(under, out)
    } finally {
      fs.rmSync(temp, { force: true })
      fs.rmSync(under, { force: true })
    }
  } else fs.renameSync(temp, out)

  const seen = probe(out)
  const faults = []
  if (seen.width !== W || seen.height !== H) faults.push(`size is not ${W} x ${H}`)
  if (Math.abs(seen.fps - rate) > 1e-9) faults.push(`frame rate is not ${rate}`)
  if (seen.frames !== total) faults.push(`frame count is not ${total}`)
  if (off) faults.push(off)
  if (stale) faults.push(stale)
  if (!wav && seen.streams !== 1) faults.push('there is more than the one picture stream')
  if (wav && (seen.streams !== 2 || !seen.sound)) faults.push('the film does not hold the one picture stream and the one sound stream')
  if (wav && seen.sound && Math.abs(seen.sound.seconds - seconds) > SOUND_SLACK) faults.push(`the sound in the film is ${seen.sound.seconds} s, not the film's ${seconds} s`)
  const inGlobes = (f) => f < list.frameCount && takeOf(list, f).kind === 'globes'
  for (const [stray, why] of [
    [strays.filter((f) => !inGlobes(f)), 'not of a globes shot'],
    [strays.filter(inGlobes), 'of a take that is shown from its drawn frames'],
  ]) if (stray.length) faults.push(`${stray.length === 1 ? 'the plate of frame' : 'the plates of frames'} ${stray.join(', ')} ${stray.length === 1 ? 'is' : 'are'} ${why}, and ${stray.length === 1 ? 'is' : 'are'} not shown`)
  const shownPlates = [...platesShown.values()].sort((a, b) => a.frame - b.frame)
  const plateShown = shownPlates.reduce((n, p) => n + p.joinedFrames, 0)
  const between = plateFrames.filter((f) => !platesShown.has(f))
  const gap = wav ? wav.seconds - seconds : 0
  const laid = !wav ? null : Math.abs(gap) < 1e-3 ? 'the sound and the film are the same length' : gap > 0 ? `the sound is cut at the end of the film, ${gap.toFixed(3)} s before its own end` : `the sound ends ${(-gap).toFixed(3)} s before the film, and silence goes on to the end`
  const change = changes(out, total)
  const cutFrames = new Set(list.cuts.map((c) => Math.ceil(c.frame / per)))
  const cuts = list.cuts.map((c) => {
    const n = Math.ceil(c.frame / per)
    const { bar, beat, line } = beatOf(c.frame)
    return { frame: c.frame, at: c.at, bar, beat, from: c.from, to: c.to, joinedFrame: n, onBeatLine: Number.isInteger(c.frame / per) && c.bar === bar && c.beat === beat && Math.abs(c.frame - line) < 0.5, change: Math.round(change[n] * 100) / 100 }
  })
  for (const c of cuts) if (!c.onBeatLine) faults.push(`the cut at frame ${c.frame} is not on a beat line of the joined film`)
  const takes = list.takes.map((t) => {
    const plate = fromPlates(t)
    const shown = [...shownIn.get(t.id)].sort((a, b) => a - b)
    const gaps = shown.map((d, i) => (shown[i + 1] ?? t.last + 1) - d)
    return { id: t.id, shot: t.shot, kind: t.kind, first: t.first, last: t.last, cut: t.cut, drawn: plate ? 0 : drawn.filter((d) => d >= t.first && d <= t.last).length, ...(plate ? { plates: shown.length } : {}), shown: shown.length, longestHeldFrames: gaps.length ? Math.max(...gaps) : null }
  })
  const elsewhere = change.map((v, n) => (cutFrames.has(n) ? 0 : v))
  const most = elsewhere.indexOf(Math.max(...elsewhere))
  const result = {
    file: path.relative(rel(), out),
    sha256: fileSha(out),
    plan: record.plan,
    planSha256: record.planSha256,
    engineHash: record.engineHash,
    tier: record.tier,
    format: record.format,
    width: W,
    height: H,
    fps: rate,
    frames: total,
    seconds,
    strip: withStrip,
    step,
    wanted: pictures,
    partial: short.length > 0,
    missing: { count: short.length, frames: missing, plates: noPlate.map((t) => t.first), joinedFrames: standIns },
    otherBytes,
    ...(otherLaid.length ? { otherCompositor: otherLaid } : {}),
    sound: wav ? { file: placeOf(path.resolve(sound)), sha256: fileSha(sound), seconds: wav.seconds, filmSeconds: seconds, laid, codec: wav.codec, sampleRate: wav.sampleRate, channels: wav.channels, inTheFilm: seen.sound ?? null } : null,
    plates: plates ? { dir: placeOf(path.resolve(plates)), frames: shownPlates.map((p) => p.frame), shown: shownPlates, joinedFrames: plateShown, notShown: [...plateFiles.keys()].filter((f) => !platesShown.has(f)) } : null,
    filmFps: list.fps,
    filmFrames: list.frameCount,
    drawnFrames: drawn.length,
    probe: seen,
    takes,
    cuts,
    largestChangeNotAtACut: { joinedFrame: most, frame: most * per, take: takeOf(list, most * per).id, change: Math.round(elsewhere[most] * 100) / 100 },
    faults,
  }
  writeRecord(`${stem}.json`, result)
  say(`joined ${total} frames at ${rate} a second (${seconds.toFixed(2)} s) into ${path.relative(rel(), out)}: ${drawn.length} drawn frames, ${short.length ? `${pictures - short.length} of the ${pictures} pictures of a film at a step of ${step} frames, ${short.length} missing, ${standIns} frames of the joined film stand in for a missing one` : `all ${pictures} pictures of a film at a step of ${step} frames`}, ${seen.width} x ${seen.height}, ${seen.codec} ${seen.pixFmt}, ${seen.streams} ${seen.streams === 1 ? 'stream' : 'streams'}, ${withStrip ? 'with the strip' : 'without the strip'}, ${wav ? 'with sound' : 'no sound'}`)
  if (wav) say(`sound: ${placeOf(path.resolve(sound))} is ${wav.seconds.toFixed(3)} s and the film is ${seconds.toFixed(3)} s. The film's length rules: ${laid}. In the film the sound is ${seen.sound ? `${seen.sound.seconds.toFixed(3)} s, ${seen.sound.codec} ${seen.sound.sampleRate} Hz ${seen.sound.channels} ch` : 'not there'}`)
  if (plates) say(`plates: ${plateShown} frames of the joined film are shown by ${shownPlates.length} plates of ${placeOf(path.resolve(plates))}: ${shownPlates.map((p) => (p.first === p.last ? `frame ${p.first}` : `frames ${p.first} to ${p.last}`) + ` by ${p.file}`).join(', ')}`)
  if (between.length) say(`${between.length === 1 ? 'the plate of frame' : 'the plates of frames'} ${between.join(', ')} ${between.length === 1 ? 'lies' : 'lie'} between two frames of the joined film, which is at ${rate} frames a second, and ${between.length === 1 ? 'is' : 'are'} not shown`)
  for (const c of cuts) say(`cut at frame ${c.frame} (${c.at} s, bar ${c.bar} beat ${c.beat}), ${c.from} to ${c.to}: joined frame ${c.joinedFrame}, the picture changes by ${c.change}`)
  say(`the largest change that is not at a cut: ${result.largestChangeNotAtACut.change} at frame ${result.largestChangeNotAtACut.frame}, in ${result.largestChangeNotAtACut.take}`)
  const sheets = await sheetsOf({ dir, record, list, drawn, plateFrames, plateFiles, out: stem, say })
  for (const fault of faults) say(`fault: ${fault}`)
  return { ...result, sheets }
}

/** Sheets of the takes: one row for each take with its first frame, the drawn frame nearest its middle and its last frame, at the frames' own size. */
async function sheetsOf({ dir, record, list, drawn, plateFrames = [], plateFiles = new Map(), out, say, rows = 5 }) {
  const { width: W, height: H } = formatById(record.format)
  const gap = 24
  const head = 86
  const foot = 40
  const width = gap + 3 * (W + gap)
  const files = []
  for (let o = 0; o < list.takes.length; o += rows) {
    const part = list.takes.slice(o, o + rows)
    const height = gap + part.length * (head + H + foot + gap)
    const parts = []
    let text = ''
    part.forEach((t, r) => {
      const top = gap + r * (head + H + foot + gap)
      const globes = t.kind === 'globes'
      const plate = globes && !drawn.some((d) => d >= t.first && d <= t.last)
      const own = (plate ? plateFrames : drawn).filter((d) => d >= t.first && d <= t.last)
      const mid = (t.first + t.last) / 2
      const picks = own.length ? [own[0], own.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a)), own.at(-1)] : []
      const words = [own[0] === t.first ? `first frame, ${t.first}` : `first drawn frame, ${own[0]}`, `middle, frame ${picks[1]}`, own.at(-1) === t.last ? lastFrameWords(t) : `last drawn frame, ${own.at(-1)} (the take ends on ${t.last})`]
      const how = t.kind === 'shake' ? 'the shake, the camera locked' : globes ? (plate ? 'several globes, shown by plates' : 'several globes') : t.kind === 'move' ? 'a hold without takes' : `easing ${t.ease ?? 'none, the camera stands'}`
      text += `<text x="${gap}" y="${top + 34}" font-family="${FONT}" font-size="30" fill="#e8ebf0">${xml(takeHead(t, o + r === 0, how, list.takes[o + r + 1]))}</text>`
      text += `<text x="${gap}" y="${top + 70}" font-family="${FONT}" font-size="24" fill="#aab1bd">${xml(t.shows ?? (t.kind === 'shake' ? `shot ${t.shot}` : ''))}</text>`
      picks.forEach((d, c) => {
        const left = gap + c * (W + gap)
        parts.push({ input: plate ? plateFiles.get(d) : path.join(dir, name(d)), left, top: top + head })
        text += `<text x="${left}" y="${top + head + H + 28}" font-family="${FONT}" font-size="24" fill="#c9ced6">${xml(words[c])}</text>`
      })
      if (!picks.length) text += `<text x="${gap}" y="${top + head + 60}" font-family="${FONT}" font-size="28" fill="#c9ced6">${xml('no frame of this take is drawn')}</text>`
    })
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#14161b"/>${text}</svg>`
    const file = `${out}-takes-${files.length + 1}.jpg`
    await sharp(Buffer.from(svg)).composite(parts).flatten({ background: '#14161b' }).jpeg({ quality: 88 }).toFile(file)
    files.push(path.relative(rel(), file))
    say(`sheet ${path.relative(rel(), file)}, ${width} x ${height}: ${part.map((t) => t.id).join(', ')}`)
  }
  return files
}

/** `npm run animatic -- --plan <file>`, as cut/FORM.md says it. */
export async function drawnAnimatic(args, say = console.log) {
  const { plan, sha } = readPlan(args.plan)
  const tier = typeof args.tier === 'string' ? args.tier : 'draft'
  const format = typeof args.format === 'string' ? args.format : cfg.formats.preview.id
  const per = cfg.film.fps / cfg.film.previewFps
  const step = args.step !== undefined ? Number(args.step) : per
  const coarse = args.coarse !== undefined ? Number(args.coarse) : step * 6
  if (args.step === true || !Number.isInteger(step) || step < 1) throw new Error(`the step is not a whole number of frames, one or more: ${args.step === true ? 'it is given without a number' : args.step}`)
  const dir = typeof args.frames === 'string' ? path.resolve(args.frames) : framesDir(plan, format, tier)
  const num = (v) => (v === undefined ? null : Number(v))
  if (args.join !== undefined && args.join !== true && args.join !== 'no') throw new Error(`--join stands alone, to join what is drawn, or is --join no, to draw and not join: ${args.join}`)
  const joins = args.gather !== undefined ? args.join === true : args.join !== 'no'
  if (joins && !Number.isInteger(step / per)) throw new Error(`a step of ${step} frames is not a whole number of the ${per} frames between two frames of film.previewFps, at which a film is joined: with such a step the tool draws with --join no and gathers with --gather, and joins no film`)
  if (args.partial !== undefined && args.partial !== true) throw new Error(`--partial stands alone and asks for a film of what is there: ${args.partial}`)
  if (args.strip !== undefined && args.strip !== 'no' && args.strip !== 'yes') throw new Error(`--strip is yes or no: ${args.strip === true ? 'it is given without a word' : args.strip}`)
  for (const k of ['sound', 'plates', 'out', 'engine']) if (args[k] === true) throw new Error(`--${k} is given without ${k === 'sound' ? 'the wav' : k === 'plates' ? 'the folder' : k === 'out' ? 'the file' : 'the hash'}`)
  const strip = args.strip !== 'no'
  if (typeof args.out === 'string') filmStem(path.resolve(args.out))
  if (args.gather !== undefined) {
    if (args.gather === true) throw new Error('--gather needs the folders of the machines: --gather <dir> <dir> ..., or one list with commas between them')
    const from = [String(args.gather), ...(args._ ?? []).map(String)].flatMap((s) => s.split(',')).filter(Boolean)
    const got = gatherFrames({ plan, sha, list: await planCut(plan), tier, format, ...(typeof args.engine === 'string' ? { engine: args.engine } : {}), from, dir, step: args.step !== undefined ? step : 0, say })
    if (got.faults) process.exitCode = 1
    if (args.join !== true) return got
    if (got.faults && args.partial !== true) throw new Error(`the join is not begun: the gather ${got.faultWords.join(', and ')}. Join what is gathered with --join by itself, or ask for a film of what is there with --partial.`)
  } else if (args.join !== true) {
    if (args.coarse !== undefined && !(coarse > step && Number.isInteger(coarse / step))) say(`--coarse ${args.coarse} is not a whole multiple of the step of ${step} frames and greater than it, so no coarse pass is drawn: the frames of the step are drawn in their order`)
    await drawFrames({ plan, sha, tier, format, step, coarse, first: num(args.first), last: num(args.last), dir, say })
  }
  if (args.join === 'no') return { dir }
  const of = { plan: plan.id, planSha256: sha, engineHash: typeof args.engine === 'string' ? args.engine : engineHash(), tier, format }
  const out = typeof args.out === 'string' ? path.resolve(args.out) : (partial) => joinedFile(plan, strip, partial)
  const joined = await joinDrawn({ dir, out, list: await planCut(plan), of, step, partial: args.partial === true, strip, sound: typeof args.sound === 'string' ? path.resolve(args.sound) : null, plates: typeof args.plates === 'string' ? path.resolve(args.plates) : null, say })
  if (joined.faults.length) process.exitCode = 1
  return joined
}

export { cfg, name as frameName }
