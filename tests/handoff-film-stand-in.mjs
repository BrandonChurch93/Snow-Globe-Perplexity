// A stand-in for the film's tool (tools/master.mjs) in the clone of a test, for the tests of the stop of a render
// (order 418). A test copies it onto tools/master.mjs of its own scratch clone; the film's tool of this repo is
// not touched, and nothing but those tests starts this file. It draws no film. It takes the line the render gives
// the film's tool for film B, and writes what that tool writes in work, in its form: a whole PNG of the run's size
// for each frame, the record of the frame beside it (written before the PNG, as the film's tool does), the frame
// line by the film tool's own function, and for a chunk whose frames are all there its record and a file at the
// place of its film (bytes of this stand-in, no film: these tests end before anything is joined). A PNG that lies
// there with its record is kept and gets no frame line, as the film's tool keeps it.
// The plan is stand-in-film.json in the clone: { graphics, browser, calibration, hold: [frames] }. Before a frame
// that `hold` names it waits, without a line and without a file under out, until a file of the frame's number lies
// in the folder stand-in-film-go. While it waits, a file of the frame's number in the folder stand-in-film-holds
// says so and holds the number of its process. Like the film's tool, it does not end because the work that
// started it is gone; it ends when the clone is taken away.
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = process.cwd()
const lib = (name) => import(pathToFileURL(path.join(root, 'tools', 'lib', name)).href)
const { heartbeat, chunkStem } = await lib('master.mjs')
const { engineHash, sha256 } = await lib('hashes.mjs')
const { pngOk } = await lib('frames.mjs')
const { machineId, rendererName } = await lib('browser.mjs')
const sharp = createRequire(path.join(root, 'tools', 'master.mjs'))('sharp')

const argv = process.argv.slice(2)
const arg = (key) => (argv.includes(`--${key}`) ? argv[argv.indexOf(`--${key}`) + 1] : undefined)
const say = (line) => process.stdout.write(`${line}\n`)
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const writeJson = (file, value) => {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 2) + '\n')
  fs.renameSync(`${file}.tmp`, file)
}
const pad6 = (i) => String(i).padStart(6, '0')
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

const what = arg('what')
if (what !== 'film-b' || arg('first') === undefined || arg('last') === undefined) {
  say(`master: the stand-in of this test draws frames of film B only, and was asked: ${argv.join(' ')}`)
  process.exit(1)
}
const planFile = path.join(root, 'stand-in-film.json')
const plan = readJson(planFile)
const format = Object.values(readJson(path.join(root, 'config', 'showcase.json')).formats).find((f) => f.id === arg('format'))
const size = Number(arg('chunk'))
const samples = Number(arg('samples'))
const first = Number(arg('first'))
const last = Number(arg('last'))
const hash = engineHash()
const out = path.join(root, 'out', 'master', 'test', what)
const work = path.join(root, 'out', 'work', 'master', 'test', what)
const chunks = []
for (let f = first; f <= last; f += size) chunks.push({ first: f, last: Math.min(last, f + size - 1) })
const framesOf = (c) => Array.from({ length: c.last - c.first + 1 }, (_, i) => c.first + i)
const filesOf = (c) => {
  const stem = path.join(out, chunkStem(what, c.first, c.last))
  return { mp4: `${stem}.mp4`, json: `${stem}.json`, frames: path.join(work, `frames-${pad6(c.first)}-${pad6(c.last)}`) }
}
const fileSha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const finished = (c) => {
  const f = filesOf(c)
  try {
    return fs.statSync(f.mp4).size === readJson(f.json).bytes && fileSha(f.mp4) === readJson(f.json).sha256
  } catch {
    return false
  }
}
const frameOnDisk = (c, index) => {
  const file = path.join(filesOf(c).frames, `${pad6(index)}.png`)
  if (!pngOk(file, format)) return null
  try {
    const side = readJson(file.replace(/\.png$/, '.json'))
    return typeof side.sha256 === 'string' && side.index === index && Number.isInteger(side.samples) ? { file, ...side } : null
  } catch {
    return null
  }
}
/** The picture of a frame: no two frames alike, and no frame of one flat value. */
const picture = async (index) => {
  const rgb = Buffer.alloc(format.width * format.height * 3)
  for (let y = 0; y < format.height; y++) {
    for (let x = 0; x < format.width; x++) {
      const at = (y * format.width + x) * 3
      rgb[at] = (x + index * 7) & 255
      rgb[at + 1] = (y * 2 + index) & 255
      rgb[at + 2] = (index * 13) & 255
    }
  }
  return { rgb, png: await sharp(rgb, { raw: { width: format.width, height: format.height, channels: 3 } }).png().toBuffer() }
}
/** Waits before a frame that the plan holds, until the test lets it go. It ends when the clone is taken away. */
const held = async (index) => {
  if (!(plan.hold ?? []).includes(index)) return
  const go = path.join(root, 'stand-in-film-go', String(index))
  const mark = path.join(root, 'stand-in-film-holds', String(index))
  fs.mkdirSync(path.dirname(mark), { recursive: true })
  fs.writeFileSync(mark, `${process.pid}\n`)
  while (!fs.existsSync(go)) {
    if (!fs.existsSync(planFile)) process.exit(0)
    await sleep(50)
  }
  fs.rmSync(mark, { force: true })
}

// the two processes of the film's tool, one after the other: process 0 draws every second chunk from the first,
// process 1 the others, and each marks its lines with its number
const todo = chunks.map((c, i) => ({ ...c, worker: i % 2, missing: framesOf(c).filter((i2) => !frameOnDisk(c, i2)) })).filter((c) => !finished(c))
const progress = { left: todo.reduce((n, c) => n + c.missing.length, 0), rendered: 0, seconds: 0, samplesDone: 0 }
say(`${chunks.length - todo.length} ${chunks.length - todo.length === 1 ? 'chunk is' : 'chunks are'} finished, ${todo.length} to do, ${progress.left} frames to render (${todo.reduce((n, c) => n + c.last - c.first + 1 - c.missing.length, 0)} more are on disk as PNGs)`)
for (const c of [...todo].sort((a, b) => a.worker - b.worker || a.first - b.first)) {
  const mark = `[${c.worker}] `
  const f = filesOf(c)
  fs.mkdirSync(f.frames, { recursive: true })
  const key = path.join(f.frames, 'frames.json')
  if (!fs.existsSync(key)) writeJson(key, { what, engineHash: hash, samples, motion: null, format: format.id, width: format.width, height: format.height, renderer: rendererName(false), calibration: plan.calibration })
  const frames = []
  let kept = 0
  for (const index of framesOf(c)) {
    const had = frameOnDisk(c, index)
    if (had) {
      frames.push(had)
      kept++
      continue
    }
    await held(index)
    const t0 = Date.now()
    const { rgb, png } = await picture(index)
    const file = path.join(f.frames, `${pad6(index)}.png`)
    const seconds = Math.max(0.001, (Date.now() - t0) / 1000)
    const side = { index, seconds: Math.round(seconds * 1000) / 1000, samples, sha256: sha256(rgb), mean: 0.5, flat: false }
    writeJson(file.replace(/\.png$/, '.json'), side)
    fs.writeFileSync(`${file}.tmp`, png)
    fs.renameSync(`${file}.tmp`, file)
    frames.push({ file, ...side })
    progress.left--
    progress.rendered++
    progress.seconds += seconds
    progress.samplesDone += samples
    say(mark + heartbeat({ chunk: c, frame: index, seconds, left: progress.left, average: progress.seconds / progress.rendered, samples, samplesLeft: progress.left * samples, perSample: progress.seconds / progress.samplesDone }))
  }
  if (kept) say(`${mark}chunk ${pad6(c.first)}-${pad6(c.last)}: ${kept} of its ${frames.length} frames were on disk and were not rendered again`)
  const tmp = path.join(work, `${path.basename(f.mp4)}.new`)
  fs.writeFileSync(tmp, `the bytes of a stand-in at the place of a film, no film: ${frames.map((x) => x.sha256).join(' ')}\n`)
  const record = { what, first: c.first, last: c.last, frames: frames.length, engineHash: hash, samples, frameSamples: frames.map((x) => x.samples), format: format.id, width: format.width, height: format.height, renderer: rendererName(false), graphics: plan.graphics, calibration: plan.calibration, browser: plan.browser, sha256: fileSha(tmp), bytes: fs.statSync(tmp).size, frameHashes: frames.map((x) => x.sha256), frameSeconds: frames.map((x) => x.seconds), machine: machineId(), test: true, time: new Date().toISOString() }
  fs.mkdirSync(out, { recursive: true })
  fs.renameSync(tmp, f.mp4)
  writeJson(f.json, record)
  fs.rmSync(f.frames, { recursive: true, force: true })
  say(`${mark}finished ${chunkStem(what, c.first, c.last)}: ${frames.length} frames, a stand-in of the tool's own tests. Its PNGs are deleted`)
}
say(`${what}: frames ${first} to ${last} are finished in out/master/test/${what}`)
