#!/usr/bin/env node
// node tools/lib/handoff-stand-in-draw.mjs --plan <file> --format preview --tier <tier> --first <n> --last <n> --frames <folder>
// The stand in for the film's draw tool, for the handoff's own tests alone (HANDOFF_TEST=small,...,stand-in-draw). It takes
// the switches of tools/animatic.mjs and leaves a folder of frames with the record that tool leaves. Its pictures are not
// the film: each is a window of a reference picture of the finals with a marked band across its foot.
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { rel, readJson, parseArgs } from './paths.mjs'
import { sha256, engineHash } from './hashes.mjs'
import { formatById } from './page.mjs'
import { readPlan, planCut, cutDifference, headOf, frameName } from './drawn.mjs'
import { globesShotAt } from './globes-film.mjs'
import { compositorHash } from './globes-hash.mjs'
import { TEST_VARIABLE, testSwitches } from './handoff.mjs'
import { REFS_DIR } from './handoff-film.mjs'

const BAND = 40
const SQUARE = 12

function fail(why, code = 1) {
  console.error(`handoff-stand-in-draw: ${why}`)
  process.exit(code)
}

function writeRecord(file, value) {
  fs.writeFileSync(`${file}.part`, `${JSON.stringify(value, null, 2)}\n`)
  fs.renameSync(`${file}.part`, file)
}

const a = parseArgs(process.argv.slice(2))
let T = null
try {
  T = testSwitches(process.env[TEST_VARIABLE])
} catch (e) {
  fail(e.message, 2)
}
if (!(T.small && T.standInDraw)) fail(`this is the stand in of the handoff's own tests: it runs where ${TEST_VARIABLE} holds small and stand-in-draw, and nowhere else. The film is drawn by tools/animatic.mjs`, 2)
for (const k of ['plan', 'format', 'tier', 'first', 'last', 'frames']) if (typeof a[k] !== 'string') fail(`--${k} is missing`, 2)
if (a.format !== 'preview') fail(`it draws at the preview size alone, and ${a.format} is asked`, 2)
const first = Number(a.first)
const last = Number(a.last)
if (!(Number.isInteger(first) && Number.isInteger(last) && first >= 0 && last >= first)) fail(`--first and --last are frames of the cut, the first not after the last: ${a.first} and ${a.last}`, 2)

const format = formatById(a.format)
const { plan, sha } = readPlan(path.resolve(a.plan))
const list = await planCut(plan)
if (last >= list.frameCount) fail(`the cut holds the frames 0 to ${list.frameCount - 1}, and ${last} is asked`, 2)
let test = null
try {
  test = readJson(rel('out', 'work', 'handoff', 'test.json'))
} catch {}
const head = {
  plan: plan.id,
  planSha256: sha,
  engineHash: engineHash(),
  tier: a.tier,
  format: a.format,
  fps: list.fps,
  frameCount: list.frameCount,
  renderer: "the stand in of the handoff's own tests",
  browser: `no browser, in place of Chrome ${test?.browser ?? 'of no version'}`,
  assets: null,
}

const dir = path.resolve(a.frames)
fs.mkdirSync(dir, { recursive: true })
const recordFile = path.join(dir, 'frames.json')
let record = fs.existsSync(recordFile) ? readJson(recordFile) : null
if (record) {
  const has = headOf(record)
  const off = Object.keys(head).filter((k) => JSON.stringify(has[k]) !== JSON.stringify(head[k]))
  if (off.length) fail(`${dir} is not drawn into: its frames are another film's, by ${off.join(', ')}. Remove it, or name another folder with --frames.`)
  const cut = cutDifference(record.list, list)
  if (cut) fail(`${dir} is not drawn into: its record's cut list is not the plan's own: ${cut}`)
}
record ??= { ...head, list, frames: {} }

const refs = readJson(path.join(REFS_DIR, 'refs.json')).frames
const raws = new Map()
async function refOf(take) {
  const middle = (take.first + take.last) / 2
  const ref = refs.reduce((best, r) => (Math.abs(r.frame - middle) < Math.abs(best.frame - middle) ? r : best))
  if (!raws.has(ref.file)) raws.set(ref.file, await sharp(path.join(REFS_DIR, ref.file)).removeAlpha().raw().toBuffer({ resolveWithObject: true }))
  return raws.get(ref.file)
}

const bits = Math.max(1, Math.ceil(Math.log2(list.frameCount)))
function band(i, take) {
  const x0 = format.width - bits * (SQUARE + 2) - 10
  const squares = Array.from({ length: bits }, (_, b) => `<rect x="${x0 + b * (SQUARE + 2)}" y="${(BAND - SQUARE) / 2}" width="${SQUARE}" height="${SQUARE}" fill="${(i >> (bits - 1 - b)) & 1 ? '#ffffff' : '#555555'}"/>`).join('')
  const words = `STAND IN OF THE TOOL'S OWN TESTS, NOT THE FILM. Frame ${String(i).padStart(6, '0')}, take ${String(take.id).replace(/[^\w -]/g, '')}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${format.width}" height="${BAND}"><rect width="${format.width}" height="${BAND}" fill="#000000" fill-opacity="0.78"/><text x="12" y="${BAND / 2 + 5}" font-family="DejaVu Sans, Liberation Sans, Arial, sans-serif" font-size="15" fill="#ffffff">${words}</text>${squares}</svg>`
}

async function picture(i, k) {
  const take = list.takes[k]
  const { data, info } = await refOf(take)
  const width = Math.round((info.width * 5) / 6)
  const height = Math.round((info.height * 5) / 6)
  const n = i - take.first
  const left = Math.round(((info.width - width) / 2) * (1 + Math.sin((2 * Math.PI * n) / 300 + k)))
  const top = Math.round(((info.height - height) / 2) * (1 + Math.cos((2 * Math.PI * n) / 420 + k)))
  const window = sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } }).extract({ left, top, width, height })
  return (k % 2 ? window.flop() : window)
    .resize(format.width, format.height)
    .composite([{ input: Buffer.from(band(i, take)), left: 0, top: format.height - BAND }])
    .ensureAlpha()
    .png()
    .toBuffer()
}

const wanted = []
for (let i = first; i <= last; i++) wanted.push(i)
const t0 = Date.now()
let drawn = 0
for (const [at, i] of wanted.entries()) {
  const file = path.join(dir, frameName(i))
  if (record.frames[i] && fs.existsSync(file)) continue
  const t = Date.now()
  const k = list.takes.findIndex((take) => i >= take.first && i <= take.last)
  const take = list.takes[k]
  const shot = list.shots.find((s) => s.id === take.shot) ?? {}
  const season = shot.season ?? shot.to ?? (shot.globes ? shot.globes.map((g) => g.season) : null)
  const png = await picture(i, k)
  fs.writeFileSync(`${file}.part`, png)
  fs.renameSync(`${file}.part`, file)
  record.frames[i] = { sha256: sha256(png), seconds: Math.round(Date.now() - t) / 1000, camera: [], shot: take.shot, season, ...(globesShotAt(list.shots, i) ? { compositor: compositorHash() } : {}) }
  writeRecord(recordFile, record)
  drawn++
  console.log(`pass 1 of 1, frame ${i} (${at + 1} of ${wanted.length}): ${record.frames[i].seconds} s, ${record.frames[i].sha256.slice(0, 16)}, ${take.shot}, ${season}`)
}
console.log(`the stand in laid ${drawn} pictures in ${Math.round((Date.now() - t0) / 100) / 10} s into ${dir}: they are no pictures of the film`)
