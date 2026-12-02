import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { rel, readJson } from './paths.mjs'
import { engineHash, fileSha, sha256 } from './hashes.mjs'
import { Session, cfg, formatById } from './page.mjs'
import { PACK_DIRS, openPack, packLine, packServed } from './openingpack.mjs'
import { machineId } from './browser.mjs'
import { cutDifference, frameName, planCut, readPlan, stepProblems } from './drawn.mjs'
import { otherCompositor } from './globes-hash.mjs'
import { fileRows } from './file-rows.mjs'
import { SOUND_TRACK_SLACK_SECONDS, chunkVideoArgs, decodedHashes, encodeFrames, framePsnr, join, keyFrames, parameterSets, probe, probeLine, soundTrack, timing, toolVersions, trackFaults, trackTimes, trackWords, videoSettings } from './encode.mjs'

// Order 531. The final film of a plan from the frames that several machines drew: each machine encodes stretches of its
// own folder into pieces, the pieces travel, and one machine joins them without encoding the picture again. cut/FORM.md,
// "The final film of a plan".

// A piece travels in git: twelve seconds at export.bitrateMbps are 30 MB, under the 50 MiB at which the host warns.
export const PIECE_SECONDS = 12
// A wav made for the film has its length to the sample, and one made for a film a frame longer or shorter is a whole
// frame off: half a frame of film.fps tells the two apart.
export const SOUND_SLACK_FRAMES = 0.5
// The floor that the owner's master holds its own final encode to, for the luma of every picture against its source.
export const FLOOR_DB = cfg.deliver.master.final.minPsnr
// A picture beside a cut is told from the picture on the cut's other side where it is this much nearer to its own source.
export const CUT_MARGIN_DB = 1

const STEM = { cut: 'piece', opening: 'opening' }
const PIECE_FILE = /^(piece|opening)-(\d{6})-(\d{6})\.[a-z0-9]+$/
const SAME = ['track', 'plan', 'planSha256', 'cutSha256', 'packSha256', 'engineHash', 'tier', 'format', 'fps', 'filmFps', 'frameCount']
const FOLDER = { cut: ['plan', 'planSha256', 'engineHash', 'tier', 'format', 'frameCount'], opening: ['track', 'packSha256', 'engineHash', 'tier', 'format', 'frameCount'] }
const OPENING_HEAD = ['track', 'engineHash', 'tier', 'format', 'fps', 'frameCount', 'pack', 'packSha256', 'renderer', 'browser']
const MACRO = ['fovDeg', 'distanceMm', 'yawDeg', 'pitchDeg', 'aimHeightMm', 'aimXMm', 'aimZMm']
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const pad = (i) => String(i).padStart(6, '0')
const few = (list, n = 12) => `${list.slice(0, n).join(', ')}${list.length > n ? ` and ${list.length - n} more` : ''}`
const round2 = (v) => Math.round(v * 100) / 100
const whole = (v) => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toFixed(6)) : v)
const place = (file) => {
  const r = path.relative(rel(), path.resolve(file))
  return r && !r.startsWith('..') && !path.isAbsolute(r) ? r.split(path.sep).join('/') : path.resolve(file)
}

/** The first and the last source picture of a piece lie beside it, so that the one who joins can hold the film against them without the folder they were drawn into. */
const witnessOf = (file) => {
  const stem = file.slice(0, -path.extname(file).length)
  return { first: `${stem}.first.png`, last: `${stem}.last.png` }
}
function layWitness(file, got) {
  const w = witnessOf(file)
  for (const [to, from, sha] of [[w.first, got.files[0], got.firstSha256], [w.last, got.files.at(-1), got.lastSha256]]) if (!fs.existsSync(to) || fileSha(to) !== sha) fs.copyFileSync(from, to)
  return { first: path.basename(w.first), last: path.basename(w.last) }
}

function writeRecord(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(`${file}.part`, `${JSON.stringify(value, null, 2)}\n`)
  fs.renameSync(`${file}.part`, file)
}

/** One hash of a cut list. A number that is not whole counts to its sixth place, as the gather counts it: two machines may write its last digit differently. */
export const cutSha = (list) => sha256(JSON.stringify(list, (_, v) => whole(v)))
export const pieceName = (track, first, last) => `${STEM[track]}-${pad(first)}-${pad(last)}.${cfg.export.container}`
export const piecesDir = (id, format, tier, fps) => rel('out', 'work', 'final', `${id}-${format}-${tier}-${fps}`)
export const filmFile = (id, format, tier, fps, withOpening) => rel('out', 'work', 'final', `film-${id}-${format}-${tier}-${fps}`, `${withOpening ? cfg.export.files.filmA : cfg.export.files.filmB}.${cfg.export.container}`)

/** What a piece is a piece of. Two pieces that say the same here are of one film at one rate. */
export const cutOf = ({ plan, sha, list, engine = engineHash(), tier, format, fps }) => ({ track: 'cut', plan: plan.id, planSha256: sha, cutSha256: cutSha(list), engineHash: engine, tier, format, fps, filmFps: list.fps, frameCount: list.frameCount })
export const openingOf = ({ frameCount, filmFps = cfg.film.fps, engine = engineHash(), tier, format, fps, pack = null }) => ({ track: 'opening', ...(pack ? { pack: pack.name, packSha256: pack.sha256 } : {}), engineHash: engine, tier, format, fps, filmFps, frameCount })
export const openingFramesDir = (format, tier) => rel('out', 'work', 'final', `opening-frames-${format}-${tier}`)

/**
 * Why the opening does not hand over to a cut. The film with the prompt cuts from the opening's last frame to frame 0 of the cut,
 * and frame 0 is the macro camera on the one globe: the first shot is a hold, and its first take begins on that camera (cut/FORM.md, "A hold and a shake"). A plan that breaks it is refused sooner, as a cut that is not valid, and the join holds it once more of the cut list that it is given.
 */
export function handoverProblems(list) {
  const out = []
  const opening = list.opening
  if (!(opening?.frameCount > 0)) out.push("the plan's cut carries no opening")
  else if (opening.fps !== list.fps) out.push(`the opening of the plan's cut is at ${opening.fps} frames a second and the cut at ${list.fps}`)
  const take = list.takes?.[0]
  if (list.shots?.[0]?.kind !== 'hold' || !take || take.first !== 0) out.push('the cut does not begin with a take of a hold on frame 0')
  const from = take?.cameras?.from
  const macro = cfg.cameras.macro
  const off = from ? MACRO.filter((k) => (from[k] ?? 0) !== (macro[k] ?? 0)) : []
  if (off.length) out.push(`the first take, ${take.id}, does not begin on the macro camera: ${off.map((k) => `its ${k} is ${from[k] ?? 0}, and the macro camera's is ${macro[k] ?? 0}`).join(', ')}`)
  return out
}

export function stepOf(of) {
  const step = of.filmFps / of.fps
  if (!(of.fps > 0) || !Number.isInteger(step)) throw new Error(`a film at ${of.fps} pictures a second is not made of every frame, or of every second or third one, of the film's ${of.filmFps} frames a second`)
  return step
}

/**
 * The stretches that pieces are made of: a border on the first frame of every take, on the first frame that is asked, and where a piece would grow longer than PIECE_SECONDS.
 * @param {{ takes?: any[], frameCount: number, step: number, fps: number, first?: number | null, last?: number | null }} options
 */
export function pieceSpans({ takes = [], frameCount, step, fps, first = null, last = null }) {
  const from = Math.ceil(Math.max(0, first ?? 0) / step) * step
  const to = Math.min(last ?? frameCount - 1, frameCount - 1)
  const starts = new Set(takes.map((t) => t.first))
  const most = Math.max(1, Math.round(fps * PIECE_SECONDS))
  const out = []
  let now = []
  for (let i = from; i <= to; i += step) {
    if (now.length && (starts.has(i) || now.length >= most)) {
      out.push(now)
      now = []
    }
    now.push(i)
  }
  if (now.length) out.push(now)
  return out.map((frames) => ({ first: frames[0], last: frames.at(-1), frames }))
}

/** The record of a folder of drawn frames, held against the film that is asked. A folder of another film gives no piece. */
export function folderRecord(dir, of, list = null) {
  const file = path.join(dir, 'frames.json')
  if (!fs.existsSync(file)) throw new Error(`${place(dir)} holds no frames.json, the record of its frames: no piece is made of it`)
  let record
  try {
    record = readJson(file)
  } catch (err) {
    throw new Error(`the frames.json of ${place(dir)} cannot be read (${err.message}): no piece is made of it`)
  }
  if (typeof record !== 'object' || record === null || typeof record.frames !== 'object' || record.frames === null) throw new Error(`the frames.json of ${place(dir)} is not the record of a folder of frames: no piece is made of it`)
  const has = { ...record, track: record.track ?? 'cut' }
  if (has.track !== of.track) throw new Error(`${place(dir)} holds the frames of the ${has.track}, where the ${of.track} is asked: no piece is made of it`)
  const off = FOLDER[of.track].filter((k) => of[k] !== undefined && has[k] !== of[k]).map((k) => `another ${k === 'engineHash' ? 'engine' : k === 'planSha256' ? 'plan by its hash' : k === 'packSha256' ? "pack of the opening's pictures" : k === 'frameCount' ? 'count of frames' : k} (${String(has[k]).slice(0, 24)}, where ${String(of[k]).slice(0, 24)} is asked)`)
  if (off.length) throw new Error(`${place(dir)} is of ${off.join(' and ')}: no piece is made of it`)
  const cut = of.track === 'cut' && list ? cutDifference(record.list, list) : null
  if (cut) throw new Error(`${place(dir)} is of another cut: its record's cut list is not the plan's own: ${cut}. No piece is made of it`)
  return record
}

/** The pictures of a stretch as the folder holds them, or why no piece is made of it: a frame is not there, is not the bytes its record names, or was laid together by another compositor. */
function stretchOf(dir, record, of, shots, frames) {
  const lack = []
  const other = []
  const laid = []
  const files = []
  const lines = []
  for (const i of frames) {
    const entry = record.frames[i]
    const file = path.join(dir, frameName(i))
    if (!entry || !fs.existsSync(file)) {
      lack.push(i)
      continue
    }
    const has = fileSha(file)
    if (has !== entry.sha256) other.push(i)
    else if (of.track === 'cut' && otherCompositor(shots, i, entry)) laid.push(i)
    else {
      files.push(file)
      lines.push(`${i} ${has}`)
    }
  }
  const why = [
    lack.length ? `${lack.length} of its ${frames.length} frames ${lack.length === 1 ? 'is' : 'are'} not in the folder (${few(lack)})` : '',
    other.length ? `${other.length} ${other.length === 1 ? 'is' : 'are'} not the bytes the record names (${few(other)})` : '',
    laid.length ? `${laid.length} of several globes ${laid.length === 1 ? 'was' : 'were'} laid together by another compositor than this checkout's, or by none that is named (${few(laid)})` : '',
  ].filter(Boolean)
  return why.length ? { why: why.join(', ') } : { files, framesSha256: sha256(lines.join('\n')), firstSha256: lines[0].split(' ')[1], lastSha256: lines.at(-1).split(' ')[1] }
}

/**
 * Draws the frames of the opening that are asked and not in the folder yet, as the film tool's opening track draws them: the page shows the opening's pack and its stage is taken.
 * The opening is the same picture at every tier. Where the pack is shown one to one, a frame is kept only when it is the pack's own picture to the pixel.
 * @param {{ tier: string, format: string, dir?: string, step?: number, first?: number | null, last?: number | null, packs?: { hosted?: string, master?: string }, say?: (line: string) => void }} options
 */
export async function drawOpening({ tier, format, dir = openingFramesDir(format, tier), step = 1, first = null, last = null, packs = {}, say = console.log }) {
  const f = formatById(format)
  if (!(tier in cfg.tiers)) throw new Error(`no such tier: ${tier}`)
  const hosted = packs.hosted ?? PACK_DIRS.hosted()
  const master = packs.master ?? PACK_DIRS.master()
  const pack = packServed(f.width, { hosted, master })
  if (!pack) throw new Error(`there is no pack of the opening in ${place(hosted)}: npm run build lays the committed pack there`)
  const reel = await openPack(pack.name === 'master' ? master : hosted)
  const exact = reel.width === f.width && reel.height === f.height
  const recordFile = path.join(dir, 'frames.json')
  const session = await Session.open({ what: 'the opening of the film with the prompt' })
  try {
    const page = await session.page({ format })
    const info = await page.evaluate(() => window.showcase.info())
    const frameCount = await page.evaluate(() => window.showcase.opening().frameCount)
    if (!(frameCount > 0)) throw new Error('the page has no opening: opening().frameCount is 0')
    if (reel.frameCount !== frameCount) throw new Error(`the pack of the opening holds ${reel.frameCount} frames and the page's opening has ${frameCount}`)
    const drew = session.record(info)
    const head = { track: 'opening', engineHash: info.engineHash, tier, format, fps: cfg.film.fps, frameCount, pack: pack.name, packSha256: pack.sha256, renderer: drew.renderer, browser: drew.browser }
    let record = fs.existsSync(recordFile) ? readJson(recordFile) : null
    const off = record ? OPENING_HEAD.filter((k) => record[k] !== head[k]) : []
    if (off.length) throw new Error(`${place(dir)} is not drawn into: its frames are of another opening, by ${off.map((k) => `${k} (${record[k] === undefined ? 'not named' : record[k]} in its record, ${head[k]} now)`).join(', ')}. Remove it, or name another folder with --frames.`)
    record ??= { ...head, packExact: exact, frames: {} }
    const wanted = []
    for (let i = Math.ceil(Math.max(0, first ?? 0) / step) * step; i <= Math.min(last ?? frameCount - 1, frameCount - 1); i += step) wanted.push(i)
    const there = (i) => Boolean(record.frames[i]) && fs.existsSync(path.join(dir, frameName(i))) && fileSha(path.join(dir, frameName(i))) === record.frames[i].sha256
    const todo = wanted.filter((i) => !there(i))
    const notPack = []
    const t0 = Date.now()
    let checked = false
    for (const i of todo) {
      let png = null
      for (let tries = 0; tries < 2 && !png; tries++) {
        await page.evaluate((n) => window.showcase.renderOpeningFrame(n), i)
        const got = await session.grabStage(page)
        if (!got.subarray(0, 8).equals(PNG_HEAD) || got.readUInt32BE(16) !== f.width || got.readUInt32BE(20) !== f.height) throw new Error(`frame ${i} of the opening did not come back as a picture of ${f.width} x ${f.height}`)
        if (!checked) {
          const shown = await page.evaluate(() => document.getElementById('opening')?.dataset.pack ?? '')
          if (shown && shown !== pack.name) throw new Error(`the page drew the opening from the ${shown} pack, and the tools expected the ${pack.name} pack`)
          checked = true
        }
        if (!exact || (await sharp(got).removeAlpha().raw().toBuffer()).equals(await reel.frame(i, { copy: false }))) png = got
      }
      fs.mkdirSync(dir, { recursive: true })
      if (png) {
        fs.writeFileSync(path.join(dir, frameName(i)), png)
        record.frames[i] = { sha256: sha256(png) }
      } else {
        notPack.push(i)
        delete record.frames[i]
        fs.rmSync(path.join(dir, frameName(i)), { force: true })
      }
      writeRecord(recordFile, record)
    }
    say(packLine(pack.name, f))
    say(`${todo.length - notPack.length} ${todo.length - notPack.length === 1 ? 'frame' : 'frames'} of the opening drawn in ${Math.round((Date.now() - t0) / 1000)} s into ${place(dir)}, and ${wanted.length - todo.length} of the ${wanted.length} asked were there already${exact ? ": each is the pack's own picture to the pixel" : ''}`)
    if (notPack.length) say(`${notPack.length} ${notPack.length === 1 ? 'frame' : 'frames'} came back twice as another picture than the pack's and ${notPack.length === 1 ? 'is' : 'are'} not kept: ${few(notPack)}`)
    if (page.errors?.length) say(`page messages:\n${page.errors.slice(0, 10).join('\n')}`)
    return { dir, record, notPack, drawn: todo.length - notPack.length }
  } finally {
    await session.close()
  }
}

/**
 * Encodes stretches of a folder of drawn frames into pieces of the final film. Nothing is drawn. A piece whose stretch is not whole in the folder is refused by name, and the others are made.
 * @param {{ dir: string, out: string, of: Record<string, any>, list?: Record<string, any> | null, first?: number | null, last?: number | null, floor?: number, say?: (line: string) => void }} options
 */
export async function makePieces({ dir, out, of, list = null, first = null, last = null, floor = FLOOR_DB, say = console.log }) {
  const format = formatById(of.format)
  const step = stepOf(of)
  if (list) {
    const wrong = stepProblems(list, step)
    if (wrong.length) throw new Error(wrong.join('\n'))
  }
  const record = folderRecord(dir, of, list)
  const spans = pieceSpans({ takes: list?.takes ?? [], frameCount: of.frameCount, step, fps: of.fps, first, last })
  if (!spans.length) throw new Error(`frames ${first ?? 0} to ${last ?? of.frameCount - 1} hold no frame of a film at ${of.fps} pictures a second`)
  const settings = videoSettings({ format, fps: of.fps })
  const tools = { ...toolVersions(), node: process.version }
  const made = []
  const refused = []
  for (const span of spans) {
    const name = pieceName(of.track, span.first, span.last)
    const file = path.join(out, name)
    const got = stretchOf(dir, record, of, list?.shots ?? [], span.frames)
    if (got.why) {
      refused.push({ first: span.first, last: span.last, why: got.why })
      say(`refused ${name}, frames ${span.first} to ${span.last}: ${got.why}. Nothing was encoded for it.`)
      continue
    }
    const core = { kind: 'piece', ...of, step, first: span.first, last: span.last, frames: got.files.length, framesSha256: got.framesSha256, settings }
    const old = fs.existsSync(file) && fs.existsSync(`${file}.json`) ? readJson(`${file}.json`) : null
    if (old && Object.keys(core).every((k) => JSON.stringify(old[k]) === JSON.stringify(core[k])) && fileSha(file) === old.sha256) {
      layWitness(file, got)
      made.push({ file, record: old, reused: true })
      say(`${name} is there already, of the same frames and settings: not encoded again${old.psnr.leastDb >= floor ? '' : `. Its least picture is ${old.psnr.leastDb} dB from its source at frame ${old.psnr.leastFrame}, under the floor of ${floor} dB`}`)
      continue
    }
    const part = `${file}.new`
    const fail = (why) => {
      fs.rmSync(part, { force: true })
      return new Error(`${name} is not written: ${why}`)
    }
    const t0 = Date.now()
    await encodeFrames({ files: got.files, settings, out: part })
    const seen = probe(part)
    if (seen.frames !== got.files.length || seen.width !== format.width || seen.height !== format.height) throw fail(`it was encoded with ${seen.frames} pictures at ${seen.width} x ${seen.height}, not ${got.files.length} at ${format.width} x ${format.height}`)
    const keys = keyFrames(part)
    if (keys[0] !== 0) throw fail('it does not begin with a key frame')
    const decoded = decodedHashes(part)
    if (!decoded.ok || decoded.frames.length !== got.files.length) throw fail(`it does not decode whole by itself: ${decoded.frames.length} of ${got.files.length} pictures${decoded.errors.length ? `, ${decoded.errors[0]}` : ''}`)
    const db = await framePsnr({ file: part, files: got.files, fps: of.fps, pixFmt: seen.pixFmt })
    if (db.length !== got.files.length) throw fail(`${db.length} of its ${got.files.length} pictures could be measured against their source`)
    const least = Math.min(...db)
    const under = span.frames.filter((_, k) => db[k] < floor)
    const entry = {
      ...core,
      firstSha256: got.firstSha256,
      lastSha256: got.lastSha256,
      witness: { first: path.basename(witnessOf(file).first), last: path.basename(witnessOf(file).last) },
      source: { folder: place(dir), renderer: record.renderer ?? null, browser: record.browser ?? null, assets: record.assets ?? null, ...(record.packExact === undefined ? {} : { packExact: record.packExact }) },
      encoder: chunkVideoArgs(settings),
      tools,
      keyFrames: keys,
      decodedSha256: sha256(decoded.frames.map((f) => f.hash).join('\n')),
      psnr: { floorDb: floor, leastDb: round2(least), leastFrame: span.frames[db.indexOf(least)], meanDb: round2(db.reduce((n, v) => n + v, 0) / db.length), firstDb: round2(db[0]), lastDb: round2(db.at(-1)), under },
      encodeSeconds: round2((Date.now() - t0) / 1000),
      madeOn: machineId(),
      time: new Date().toISOString(),
      bytes: seen.bytes,
      sha256: fileSha(part),
    }
    fs.renameSync(part, file)
    layWitness(file, got)
    writeRecord(`${file}.json`, entry)
    made.push({ file, record: entry, reused: false })
    say(`${name}: frames ${span.first} to ${span.last}, ${got.files.length} pictures at ${of.fps} a second, ${(seen.bytes / 1e6).toFixed(2)} MB, least ${entry.psnr.leastDb} dB from its source at frame ${entry.psnr.leastFrame}${under.length ? `, and ${under.length} ${under.length === 1 ? 'picture is' : 'pictures are'} under the floor of ${floor} dB (${few(under)}): the proof does not pass a film with this piece` : ''}`)
  }
  say(`${made.length} ${made.length === 1 ? 'piece' : 'pieces'} of frames ${spans[0].first} to ${spans.at(-1).last} ${made.length === 1 ? 'lies' : 'lie'} in ${place(out)}${refused.length ? `, and ${refused.length} ${refused.length === 1 ? 'was' : 'were'} refused` : ''}`)
  return { dir: out, made, refused, under: made.filter((m) => !(m.record.psnr.leastDb >= floor)).length }
}

/** The pieces that folders hold, each with its record, and what is wrong with a piece before it is laid: its file is not there or is not the bytes its record names. */
export function readPieces(dirs) {
  const pieces = []
  const problems = []
  for (const dir of dirs) {
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
      problems.push(`the folder of pieces is not there: ${place(dir)}`)
      continue
    }
    for (const name of fs.readdirSync(dir).sort()) {
      if (!name.endsWith('.json') || !PIECE_FILE.test(name.slice(0, -5))) continue
      const file = path.join(dir, name.slice(0, -5))
      let record
      try {
        record = readJson(`${file}.json`)
      } catch (err) {
        problems.push(`the record of ${place(file)} cannot be read (${err.message})`)
        continue
      }
      if (record?.kind !== 'piece' || !Number.isInteger(record.first) || !Number.isInteger(record.last) || !Number.isInteger(record.frames)) problems.push(`${place(file)}.json is not the record of a piece`)
      else if (!fs.existsSync(file)) problems.push(`${place(file)} is not there, and its record is`)
      else if (fileSha(file) !== record.sha256) problems.push(`${place(file)} is not the bytes its record names`)
      else pieces.push({ file, record })
    }
  }
  return { pieces, problems }
}

/**
 * Lays the pieces of one track in their order and says what keeps them from being one whole track: a piece of another film or rate, a gap, a frame that two pieces hold,
 * or a take that begins inside a piece. A piece that is there twice with the same bytes is laid once.
 */
export function layPieces(pieces, of, takes = []) {
  const step = stepOf(of)
  const settings = JSON.stringify(videoSettings({ format: formatById(of.format), fps: of.fps }))
  const problems = []
  const good = []
  for (const p of pieces) {
    const r = p.record
    const name = place(p.file)
    const off = SAME.filter((k) => of[k] !== undefined && r[k] !== of[k])
    if (off.length) problems.push(`${name} is a piece of another film or rate: ${off.map((k) => `${k} is ${String(r[k]).slice(0, 24)}, where ${String(of[k]).slice(0, 24)} is asked`).join(', ')}`)
    else if (JSON.stringify(r.settings) !== settings) problems.push(`${name} was encoded with other settings than the format's own: ${JSON.stringify(r.settings)}`)
    else if (r.first % step !== 0 || r.last < r.first || (r.last - r.first) % step !== 0 || r.frames !== (r.last - r.first) / step + 1 || r.last > of.frameCount - 1) problems.push(`${name} does not hold the frames ${r.first} to ${r.last} at a step of ${step}: its record names ${r.frames} pictures`)
    else good.push(p)
  }
  good.sort((a, b) => a.record.first - b.record.first || a.record.last - b.record.last)
  const laid = []
  const same = []
  let before = null
  for (const p of good) {
    const r = p.record
    if (before && before.record.first === r.first && before.record.last === r.last) {
      if (before.record.sha256 === r.sha256) same.push(place(p.file))
      else problems.push(`frames ${r.first} to ${r.last} are there in two pieces with other bytes, ${place(before.file)} and ${place(p.file)}: one of them is taken away before the film is joined`)
      continue
    }
    if (before && r.first <= before.record.last) {
      const to = Math.min(before.record.last, r.last)
      problems.push(`${r.first === to ? `frame ${r.first}` : `frames ${r.first} to ${to}`} would be laid twice: ${place(before.file)} holds ${before.record.first} to ${before.record.last} and ${place(p.file)} holds ${r.first} to ${r.last}`)
      if (r.last > before.record.last) before = p
      continue
    }
    const next = before ? before.record.last + step : 0
    if (r.first > next) problems.push(`no piece holds the frames ${next} to ${r.first - step}`)
    laid.push(p)
    before = p
  }
  const end = Math.floor((of.frameCount - 1) / step) * step
  const reached = before ? before.record.last : -step
  if (reached < end) problems.push(`no piece holds the frames ${reached + step} to ${end}`)
  for (const t of takes) if (!laid.some((p) => p.record.first === t.first) && laid.some((p) => p.record.first < t.first && p.record.last >= t.first)) problems.push(`take ${t.id} begins on frame ${t.first} inside a piece: a border lies on the first frame of every take`)
  return { laid, same, problems }
}

/**
 * Joins the pieces of a whole film in their order without encoding the picture again, and lays the sound under it.
 * @param {{ cut: { of: Record<string, any>, dirs: string[], takes: any[] }, opening?: { of: Record<string, any>, dirs: string[] } | null, sound?: string | null, silent?: boolean, out: string, say?: (line: string) => void }} options
 */
export async function joinFilm({ cut, opening = null, sound = null, silent = false, out, say = console.log }) {
  if (path.extname(out).toLowerCase() === '.json') throw new Error(`the film cannot be named ${out}: a name that ends in .json is the name of a film's record`)
  const tracks = [...(opening ? [{ ...opening, takes: [] }] : []), cut]
  const problems = []
  let at = 0
  for (const t of tracks) {
    const read = readPieces(t.dirs)
    const own = read.pieces.filter((p) => (p.record.track ?? 'cut') === t.of.track)
    const others = read.pieces.filter((p) => !own.includes(p))
    const got = layPieces(own, t.of, t.takes)
    problems.push(...read.problems, ...others.map((p) => `${place(p.file)} is a piece of the ${p.record.track}, in a folder given for the ${t.of.track}`), ...got.problems)
    if (!own.length && !read.problems.length) problems.push(`no piece of the ${t.of.track} lies in ${t.dirs.map(place).join(', ')}`)
    for (const s of got.same) say(`${s} is there twice with the same bytes, and is laid once`)
    const packs = [...new Set(got.laid.map((p) => p.record.packSha256))]
    if (packs.length > 1) problems.push(`the pieces of the ${t.of.track} were drawn from ${packs.length} packs of the opening's pictures: ${packs.map((h) => String(h).slice(0, 16)).join(', ')}`)
    t.pack = t.of.track === 'opening' && got.laid.length ? { name: got.laid[0].record.pack ?? null, sha256: got.laid[0].record.packSha256 ?? null } : null
    t.step = stepOf(t.of)
    t.at = at
    t.laid = got.laid.map((p) => ({ ...p, at: t.at + p.record.first / t.step }))
    t.pictures = t.laid.reduce((n, p) => n + p.record.frames, 0)
    at += t.pictures
  }
  if (problems.length) throw new Error(`the film is not joined:\n- ${problems.join('\n- ')}`)
  const of = cut.of
  const frames = at
  const seconds = frames / of.fps
  if (!sound && !silent) throw new Error('the film is not joined: it has no sound. --sound <wav> names it, and --silent asks for a film without sound')
  const slack = SOUND_SLACK_FRAMES / of.filmFps
  let laidSound = null
  if (sound) {
    if (!fs.existsSync(sound)) throw new Error(`the film is not joined: the sound is not there: ${sound}`)
    const track = soundTrack(sound)
    if (!track) throw new Error(`the film is not joined: ${place(sound)} holds no sound track`)
    if (!(Math.abs(track.start) <= SOUND_TRACK_SLACK_SECONDS)) throw new Error(`the film is not joined: the sound track of ${place(sound)} starts ${track.start.toFixed(4)} s after the start of its file, and the sound of a film starts with its first picture: it would lie that much behind the picture`)
    const has = track.seconds
    if (!(Math.abs(has - seconds) <= slack + 1e-9)) throw new Error(`the film is not joined: the sound ${place(sound)} is ${has.toFixed(4)} s long and the film ${seconds.toFixed(4)} s, ${(Math.abs(has - seconds) * 1000).toFixed(1)} ms apart, where half a frame of the film's ${of.filmFps} a second is let pass (${(slack * 1000).toFixed(1)} ms): it is the sound of another film`)
    laidSound = { file: place(sound), sha256: fileSha(sound), seconds: has, slackSeconds: slack }
  }
  const pieces = tracks.flatMap((t) => t.laid.map((p) => ({ ...p, track: t.of.track })))
  const part = `${out}.new`
  const fail = (why) => {
    fs.rmSync(part, { force: true })
    return new Error(`the film is not written: ${why}`)
  }
  await join({ parts: pieces.map((p) => ({ file: p.file, frames: p.record.frames })), out: part, container: cfg.export.container, fps: of.fps, sound: sound ? { file: sound, offsetSeconds: 0 } : null, oneSet: true })
  const seen = probe(part)
  const format = formatById(of.format)
  if (seen.frames !== frames) throw fail(`it holds ${seen.frames} pictures, and its pieces hold ${frames}`)
  if (seen.fps !== of.fps || seen.width !== format.width || seen.height !== format.height) throw fail(`it is ${seen.width} x ${seen.height} at ${seen.fps} pictures a second, not ${format.width} x ${format.height} at ${of.fps}`)
  const timed = timing(part, of.fps)
  if (!timed.even) throw fail(`its pictures are not evenly spaced: one is ${timed.worstMs.toFixed(2)} ms off its place`)
  const laid = trackFaults(trackTimes(part), { frames, fps: of.fps, sound: Boolean(sound) })
  if (laid.picture.length || laid.sound.length) throw fail([...laid.picture, ...laid.sound].join('; '))
  const keys = new Set(keyFrames(part))
  const noKey = pieces.filter((p) => !keys.has(p.at))
  if (noKey.length) throw fail(`no key frame stands on the first picture of ${few(noKey.map((p) => path.basename(p.file)))}`)
  const record = {
    kind: 'film',
    name: path.basename(out),
    withOpening: Boolean(opening),
    ...(opening ? { openingPack: tracks[0].pack } : {}),
    plan: of.plan,
    planSha256: of.planSha256,
    cutSha256: of.cutSha256,
    engineHash: of.engineHash,
    tier: of.tier,
    format: of.format,
    fps: of.fps,
    filmFps: of.filmFps,
    frames,
    seconds,
    tracks: tracks.map((t) => ({ track: t.of.track, at: t.at, pictures: t.pictures, filmFrames: t.of.frameCount, step: t.step, pieces: t.laid.length })),
    takes: cut.takes.map((t) => ({ id: t.id, first: t.first, last: t.last, at: cut.at + t.first / cut.step, lastAt: cut.at + Math.floor(t.last / cut.step) })),
    pieces: pieces.map((p) => ({ track: p.track, file: path.basename(p.file), first: p.record.first, last: p.record.last, frames: p.record.frames, at: p.at, sha256: p.record.sha256, decodedSha256: p.record.decodedSha256, firstSha256: p.record.firstSha256, lastSha256: p.record.lastSha256, psnr: p.record.psnr, madeOn: p.record.madeOn })),
    sound: laidSound,
    settings: videoSettings({ format, fps: of.fps }),
    audio: sound ? { codec: cfg.export.audioCodec, kbps: cfg.export.audioKbps, sampleRate: cfg.audio.sampleRate } : null,
    probe: seen,
    probeLine: probeLine(seen),
    worstFrameOffsetMs: Math.round(timed.worstMs * 1000) / 1000,
    tools: { ...toolVersions(), node: process.version },
    joinedOn: machineId(),
    time: new Date().toISOString(),
    sha256: fileSha(part),
  }
  fs.renameSync(part, out)
  writeRecord(`${out}.json`, record)
  say(`joined ${pieces.length} pieces into ${place(out)}: ${tracks.map((t) => `${t.pictures} pictures of the ${t.of.track}`).join(' and then ')}`)
  say(`ffprobe: ${record.probeLine}`)
  say(sound ? `sound: ${laidSound.file}, ${laidSound.seconds.toFixed(4)} s, sha256 ${laidSound.sha256}` : 'sound: none, the film is silent as it was asked')
  say(`sha256 ${record.sha256}`)
  return { file: out, record }
}

/**
 * Proves a joined film against its record, its pieces and, where folders of drawn frames are at hand, its source pictures.
 * @param {{ film: string, list?: Record<string, any> | null, pieces?: string[] | null, folders?: string[], floor?: number, say?: (line: string) => void }} options
 */
export async function proveFilm({ film, list = null, pieces = null, folders = [], floor = FLOOR_DB, say = console.log }) {
  if (!fs.existsSync(film) || !fs.existsSync(`${film}.json`)) throw new Error(`there is no film with its record at ${film}`)
  const record = readJson(`${film}.json`)
  if (record?.kind !== 'film' || !Array.isArray(record.pieces)) throw new Error(`${film}.json is not the record of a joined film`)
  const dirs = (pieces ?? record.tracks.map((t) => piecesDir(t.track === 'cut' ? record.plan : t.track, record.format, record.tier, record.fps))).filter((d) => fs.existsSync(d))
  const rows = []
  const row = (what, ok, said) => {
    rows.push({ what, ok, said })
    say(`${ok ? 'holds' : 'FAILS'}: ${what}: ${said}`)
  }
  row('the film is the bytes its record names', fileSha(film) === record.sha256, record.sha256)
  const decoded = decodedHashes(film)
  const hashes = decoded.frames.map((f) => f.hash)
  row('it decodes whole', decoded.ok && hashes.length === record.frames, `${hashes.length} pictures decoded of the ${record.frames} of its record${decoded.errors.length ? `, the decoder said: ${decoded.errors[0]}` : ', and the decoder said nothing'}`)
  const wanted = record.tracks.reduce((n, t) => n + Math.ceil(t.filmFrames / t.step), 0)
  const cut = record.tracks.find((t) => t.track === 'cut')
  const planned = !list || (list.frameCount === cut.filmFrames && cutSha(list) === record.cutSha256 && (!record.withOpening || list.opening?.frameCount === record.tracks[0].filmFrames))
  const seen = probe(film)
  const timed = timing(film, record.fps)
  row("its frame count and rate are the plan's", hashes.length === wanted && seen.fps === record.fps && timed.even && planned, `${hashes.length} pictures, where ${record.tracks.map((t) => `the ${t.track}'s ${t.filmFrames} frames at a step of ${t.step} give ${Math.ceil(t.filmFrames / t.step)}`).join(' and ')}, at ${seen.fps} a second, the worst ${timed.worstMs.toFixed(3)} ms off its place${list ? (planned ? ', and the cut is the cut of the plan given' : ', and the cut is NOT the cut of the plan given') : ''}`)
  const keys = new Set(keyFrames(film))
  const noKey = record.pieces.filter((p) => !keys.has(p.at))
  row("a key frame stands on every piece's first picture", noKey.length === 0, noKey.length ? `none on ${few(noKey.map((p) => `${p.file} (picture ${p.at})`))}` : `${record.pieces.length} of ${record.pieces.length}`)
  const begins = new Map(record.pieces.filter((p) => p.track === 'cut').map((p) => [p.first, p]))
  const offCut = record.takes.filter((t) => begins.get(t.first)?.at !== t.at || !keys.has(t.at))
  row("every take's first frame is the first picture of a piece, on its own place", offCut.length === 0, offCut.length ? `not so for ${few(offCut.map((t) => `${t.id} (frame ${t.first})`))}` : `${record.takes.length} of ${record.takes.length} takes`)
  const here = new Map(readPieces(dirs).pieces.map((p) => [`${p.record.track ?? 'cut'} ${path.basename(p.file)} ${p.record.sha256}`, p.file]))
  const otherPictures = []
  let decodedHere = 0
  for (const p of record.pieces) {
    const part = hashes.slice(p.at, p.at + p.frames)
    const file = here.get(`${p.track} ${p.file} ${p.sha256}`)
    if (file) decodedHere++
    const own = file ? decodedHashes(file).frames.map((f) => f.hash) : null
    if (sha256(part.join('\n')) !== p.decodedSha256 || (own && (own.length !== part.length || own.some((h, k) => h !== part[k])))) otherPictures.push(p.file)
  }
  row("the film's decoded pictures are its pieces' decoded pictures, each on its place", otherPictures.length === 0, otherPictures.length ? `not so for ${few(otherPictures)}` : `${record.pieces.length} pieces by the hash their records name, ${decodedHere} of them decoded here as well`)
  const under = record.pieces.filter((p) => !(p.psnr?.leastDb >= floor))
  const least = record.pieces.reduce((m, p) => (p.psnr && p.psnr.leastDb < m.db ? { db: p.psnr.leastDb, frame: p.psnr.leastFrame, file: p.file } : m), { db: Infinity, frame: -1, file: '' })
  row(`every picture of every piece was ${floor} dB or more from its source when its machine encoded it`, under.length === 0, under.length ? `not so for ${few(under.map((p) => `${p.file} (least ${p.psnr?.leastDb} dB at frame ${p.psnr?.leastFrame})`))}` : `the least is ${least.db} dB at frame ${least.frame} of ${least.file}`)
  const spots = new Map()
  const want = (track, frame, of, sha = null) => {
    const key = `${track.track} ${frame}`
    if (!spots.has(key)) spots.set(key, { track: track.track, frame, picture: track.at + frame / track.step, of, sha, sources: [] })
    else if (sha) spots.get(key).sha = sha
  }
  for (const t of record.takes) {
    want(cut, t.first, `the first frame of take ${t.id}`)
    want(cut, Math.floor(t.last / cut.step) * cut.step, `the last picture of take ${t.id}`)
  }
  for (const p of record.pieces) {
    const track = record.tracks.find((t) => t.track === p.track)
    want(track, p.first, `the first picture of ${p.file}`, p.firstSha256)
    want(track, p.last, `the last picture of ${p.file}`, p.lastSha256)
  }
  for (const dir of folders) {
    let folder
    try {
      folder = readJson(path.join(dir, 'frames.json'))
    } catch {
      row(`the folder of source pictures ${place(dir)}`, false, 'it holds no frames.json that can be read')
      continue
    }
    const track = record.tracks.find((t) => t.track === (folder.track ?? 'cut'))
    const other = !track || folder.engineHash !== record.engineHash || folder.tier !== record.tier || folder.format !== record.format || folder.frameCount !== track.filmFrames || (track.track === 'cut' && folder.planSha256 !== record.planSha256)
    if (other) {
      row(`the folder of source pictures ${place(dir)}`, false, 'its frames are of another film, engine, tier or format than the film that is proved')
      continue
    }
    for (const w of spots.values()) if (w.track === track.track && folder.frames?.[w.frame]) w.sources.push({ file: path.join(dir, frameName(w.frame)), sha256: folder.frames[w.frame].sha256 })
  }
  for (const p of record.pieces) {
    const file = here.get(`${p.track} ${p.file} ${p.sha256}`)
    if (!file) continue
    spots.get(`${p.track} ${p.first}`).sources.push({ file: witnessOf(file).first, sha256: p.firstSha256 })
    spots.get(`${p.track} ${p.last}`).sources.push({ file: witnessOf(file).last, sha256: p.lastSha256 })
  }
  const held = []
  const lacking = []
  for (const w of [...spots.values()].sort((x, y) => x.picture - y.picture)) {
    const good = w.sources.filter((s) => fs.existsSync(s.file) && fileSha(s.file) === s.sha256)
    const own = good.find((s) => s.sha256 === w.sha) ?? good[0]
    if (own) held.push({ ...w, file: own.file, named: own.sha256 === w.sha })
    else lacking.push(w)
  }
  row('a source picture is at hand for the first and the last picture of every take and of every piece', lacking.length === 0, lacking.length ? `for ${held.length} of ${spots.size} places, and none for ${few(lacking.map((w) => `${w.of} (frame ${w.frame})`), 6)}: the pictures lie beside the pieces, or in a folder of drawn frames named with --frames` : `${held.length} of ${spots.size} places`)
  const measured = []
  if (held.length) {
    const db = await framePsnr({ file: film, files: held.map((w) => w.file), fps: record.fps, pixFmt: seen.pixFmt, places: held.map((w) => w.picture) })
    measured.push(...held.map((w, k) => ({ track: w.track, frame: w.frame, picture: w.picture, of: w.of, db: db[k] === undefined ? null : round2(db[k]), named: w.named })))
  }
  const low = measured.filter((m) => !(m.db >= floor))
  const leastSeen = measured.reduce((m, g) => (g.db !== null && g.db < m.db ? g : m), { db: Infinity, frame: -1, of: '' })
  row(`the film's decoded pictures on those places are their source pictures, ${floor} dB or more`, measured.length > 0 && low.length === 0, !measured.length ? 'no picture could be measured' : low.length ? `under the floor: ${few(low.map((m) => `${m.of}, frame ${m.frame}, ${m.db} dB`), 6)}` : `${measured.length} pictures, the least ${leastSeen.db} dB on ${leastSeen.of} (frame ${leastSeen.frame})`)
  const takeOn = new Map(record.takes.map((t) => [t.first, t.id]))
  const cuts = held.slice(1).map((b, k) => [held[k], b]).filter(([a, b]) => b.picture === a.picture + 1 && b.track === 'cut' && takeOn.has(b.frame))
  const own = new Map(measured.map((m) => [m.picture, m.db]))
  const across = async (mine, theirs) => (cuts.length ? (await framePsnr({ file: film, files: cuts.map((c) => c[theirs].file), fps: record.fps, pixFmt: seen.pixFmt, places: cuts.map((c) => c[mine].picture) })).map(round2) : [])
  const beforeOther = await across(0, 1)
  const afterOther = await across(1, 0)
  const told = cuts.map(([a, b], k) => ({ take: takeOn.get(b.frame), frame: b.frame, picture: b.picture, afterDb: own.get(b.picture), afterOtherDb: afterOther[k], beforeDb: own.get(a.picture), beforeOtherDb: beforeOther[k] }))
  const wrong = told.filter((c) => c.afterOtherDb > c.afterDb + CUT_MARGIN_DB || c.beforeOtherDb > c.beforeDb + CUT_MARGIN_DB)
  const alike = told.filter((c) => !wrong.includes(c) && !(c.afterDb >= c.afterOtherDb + CUT_MARGIN_DB && c.beforeDb >= c.beforeOtherDb + CUT_MARGIN_DB))
  const cutCount = record.takes.length - 1 + (record.withOpening ? 1 : 0)
  row(
    'at every cut the picture after it is nearer to the first source picture of its take than to the last one before the cut, and the picture before it the other way round',
    wrong.length === 0 && (told.length > 0 || cutCount === 0),
    cutCount === 0 && !told.length
      ? 'the film is one take with no opening before it, so it has no cut and none is asked of it'
      : !told.length
        ? 'no cut could be measured'
        : wrong.length
          ? `not so at ${few(wrong.map((c) => `the cut to ${c.take} at frame ${c.frame} (after it ${c.afterDb} dB from its own and ${c.afterOtherDb} dB from the other side, before it ${c.beforeDb} and ${c.beforeOtherDb})`), 4)}`
          : `${told.length - alike.length} of the film's ${cutCount} cuts by ${CUT_MARGIN_DB} dB or more${alike.length ? `, and ${alike.length} ${alike.length === 1 ? 'is' : 'are'} not told apart by it (${few(alike.map((c) => `${c.take} at frame ${c.frame}`), 6)})` : ''}${told.length < cutCount ? `, and ${cutCount - told.length} could not be measured` : ''}`,
  )
  const sets = await parameterSets(film)
  const oneSet = !!sets && sets.header.sequence === 1 && sets.header.picture === 1 && sets.sequence === 1 && sets.picture === 1
  row(
    "the file carries one sequence set and one picture set, the header's own, and the same at every key frame",
    oneSet,
    !sets
      ? 'no header with the sets of h264 pictures was found in the file'
      : oneSet
        ? `1 and 1 in the header, and the same two at ${sets.withSets} of the film's ${sets.keyFrames} key frames${sets.withSets < sets.keyFrames ? ', the others carry none' : ''}`
        : `${sets.sequence} sequence ${sets.sequence === 1 ? 'set' : 'sets'} and ${sets.picture} picture ${sets.picture === 1 ? 'set' : 'sets'} in the file, ${sets.header.sequence} and ${sets.header.picture} of them in the header, and ${sets.other} of ${sets.keyFrames} key frames carry a set that is not the header's`,
  )
  const laid = trackTimes(film)
  const laidFaults = trackFaults(laid, { frames: record.frames, fps: record.fps, sound: Boolean(record.sound) })
  const laidWords = trackWords(laid, record.fps)
  row('its picture track starts with the file, steps evenly in decode time and ends with its last picture on the length of its pictures', laidFaults.picture.length === 0, laidFaults.picture.length ? laidFaults.picture.join('; ') : laidWords.picture)
  row(record.sound ? 'its sound track is there, starts with the picture and ends with it' : 'it holds no sound track, as its record names no sound', laidFaults.sound.length === 0, laidFaults.sound.length ? `${laidFaults.sound.join('; ')}${record.sound ? `; its record names the sound ${record.sound.file}` : ''}` : record.sound ? laidWords.sound : 'none')
  for (const r of fileRows(film)) row(r.what, r.ok, r.said)
  const ok = rows.every((r) => r.ok)
  const firsts = record.takes.filter((t) => measured.some((m) => m.track === 'cut' && m.frame === t.first)).length
  say(`${measured.length} decoded pictures were measured against their source pictures, the first frames of ${firsts} of the ${record.takes.length} takes among them`)
  say(ok ? `the proof holds for ${place(film)}` : `the proof FAILS for ${place(film)}`)
  writeRecord(`${film}.proof.json`, { film: path.basename(film), sha256: record.sha256, time: new Date().toISOString(), provedOn: machineId(), floorDb: floor, cutMarginDb: CUT_MARGIN_DB, ok, rows, measured, cuts: told })
  return { ok, rows, measured, cuts: told }
}

const folders = (v) => String(v).split(',').filter(Boolean).map((d) => path.resolve(d))

/** `node tools/final.mjs`, as cut/FORM.md says it: --piece, --join, --proof or --opening. `packs` names other folders of the opening's pack than the checkout's, for a test. */
export async function finalFilm(args, say = console.log, { packs = {} } = {}) {
  const modes = ['piece', 'join', 'proof'].filter((k) => args[k] !== undefined)
  if (!modes.length && args.opening !== undefined) modes.push('opening')
  if (modes.length !== 1) throw new Error('one of --piece, --join, --proof and --opening says what is done')
  if (args[modes[0]] !== true) throw new Error(`--${modes[0]} stands alone: ${args[modes[0]]}`)
  if (args.opening !== undefined && (modes[0] === 'piece' || modes[0] === 'proof')) throw new Error(`--opening goes with --join, or stands by itself and draws the opening and makes its pieces: --${modes[0]} takes none`)
  for (const k of ['plan', 'tier', 'format', 'fps', 'frames', 'first', 'last', 'pieces', 'sound', 'out', 'film', 'engine', 'floor']) if (args[k] === true) throw new Error(`--${k} is given without its value`)
  const floor = args.floor === undefined ? FLOOR_DB : Number(args.floor)
  if (!(floor >= 20 && floor <= 100)) throw new Error(`--floor takes the floor in dB for the luma of a picture against its source, from 20 to 100: ${args.floor}`)
  const planned = modes[0] !== 'opening' || typeof args.plan === 'string'
  const { plan, sha } = planned ? readPlan(args.plan) : { plan: null, sha: '' }
  const list = planned ? await planCut(plan) : { fps: cfg.film.fps }
  if (modes[0] === 'proof') {
    if (typeof args.film !== 'string') throw new Error('--film names the joined film that is proved')
    const got = await proveFilm({ film: path.resolve(args.film), list, pieces: args.pieces ? folders(args.pieces) : null, folders: args.frames ? folders(args.frames) : [], floor, say })
    if (!got.ok) process.exitCode = 1
    return got
  }
  const tier = typeof args.tier === 'string' ? args.tier : 'final'
  const format = typeof args.format === 'string' ? args.format : cfg.formats.hd.id
  const fps = Number(args.fps)
  if (args.fps === undefined || !(fps > 0)) throw new Error(`--fps says the pictures a second of the film, ${list.fps} or ${list.fps / 2}: ${args.fps ?? 'it is not given'}`)
  const frame = (k) => {
    if (args[k] === undefined) return null
    const n = Number(args[k])
    if (!Number.isInteger(n) || n < 0) throw new Error(`--${k} takes a frame of the film, a whole number from 0 on: ${args[k]}`)
    return n
  }
  const engine = typeof args.engine === 'string' ? args.engine : engineHash()
  if (modes[0] === 'opening') {
    const dir = typeof args.frames === 'string' ? path.resolve(args.frames) : openingFramesDir(format, tier)
    const step = stepOf({ filmFps: list.fps, fps })
    const drawn = await drawOpening({ tier, format, dir, step, first: frame('first'), last: frame('last'), packs, say })
    if (planned && list.opening?.frameCount !== drawn.record.frameCount) throw new Error(`the opening that the page draws has ${drawn.record.frameCount} frames, and the plan's cut carries one of ${list.opening?.frameCount ?? 0}: no piece is made of it`)
    const of = openingOf({ frameCount: drawn.record.frameCount, filmFps: list.fps, engine, tier, format, fps, pack: { name: drawn.record.pack, sha256: drawn.record.packSha256 } })
    const got = await makePieces({ dir, out: typeof args.out === 'string' ? path.resolve(args.out) : piecesDir('opening', format, tier, fps), of, first: frame('first'), last: frame('last'), floor, say })
    if (drawn.notPack.length || got.refused.length || got.under) process.exitCode = 1
    return { ...got, drawn }
  }
  const of = cutOf({ plan, sha, list, engine, tier, format, fps })
  stepOf(of)
  const cutDir = piecesDir(plan.id, format, tier, fps)
  if (modes[0] === 'piece') {
    if (typeof args.frames !== 'string') throw new Error('--frames names the folder of drawn frames that the pieces are made of')
    const got = await makePieces({ dir: path.resolve(args.frames), out: typeof args.out === 'string' ? path.resolve(args.out) : cutDir, of, list, first: frame('first'), last: frame('last'), floor, say })
    if (got.refused.length || got.under) process.exitCode = 1
    return got
  }
  const withOpening = args.opening !== undefined
  const wrong = withOpening ? handoverProblems(list) : []
  if (wrong.length) throw new Error(`the film with the prompt is not joined: the opening does not hand over to this cut:\n- ${wrong.join('\n- ')}`)
  const opening = withOpening ? { of: openingOf({ frameCount: list.opening.frameCount, filmFps: list.fps, engine, tier, format, fps }), dirs: args.opening === true ? [piecesDir('opening', format, tier, fps)] : folders(args.opening) } : null
  const out = typeof args.out === 'string' ? path.resolve(args.out) : filmFile(plan.id, format, tier, fps, withOpening)
  if (args.silent !== undefined && args.silent !== true) throw new Error(`--silent stands alone: ${args.silent}`)
  return joinFilm({ cut: { of, dirs: args.pieces ? folders(args.pieces) : [cutDir], takes: list.takes }, opening, sound: typeof args.sound === 'string' ? path.resolve(args.sound) : null, silent: args.silent === true, out, say })
}

export const FINAL_SWITCHES = ['piece', 'join', 'proof', 'opening', 'plan', 'tier', 'format', 'fps', 'frames', 'first', 'last', 'pieces', 'sound', 'silent', 'out', 'film', 'engine', 'floor']
