// The encoder of the render at 3840 x 2160: tools/final.mjs as it stands, with one number set for this process alone.
// The film's encoder reads its rate from config/showcase.json, a file of the frozen film that the engine mark covers,
// and it has no switch for the rate. So this process hands the encoder the config's text with export.bitrateMbps set
// to the rate it was given, changes no file, and refuses to run if the engine mark worked out here is not the film's.
// node tools/lib/handoff-run.mjs --rate <Mbit/s> <the switches of tools/final.mjs>
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { syncBuiltinESMExports } from 'node:module'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const CONFIG = path.join(root, 'config', 'showcase.json')
const stop = (line, code = 1) => {
  console.error(`handoff-run: ${line}`)
  process.exit(code)
}

const argv = process.argv.slice(2)
const at = argv.indexOf('--rate')
const rate = at === 0 ? Number(argv[1]) : NaN
if (!(Number.isInteger(rate) && rate >= 20 && rate <= 120)) stop('the first words are --rate and a whole number of Mbit/s from 20 to 120', 2)
const rest = argv.slice(2)

const read = fs.readFileSync
const isConfig = (file) => {
  try {
    return path.resolve(file instanceof URL ? fileURLToPath(file) : String(file)) === CONFIG
  } catch {
    return false
  }
}
fs.readFileSync = function (file, ...more) {
  const got = read.call(this, file, ...more)
  if (typeof got !== 'string' || !isConfig(file)) return got
  const cfg = JSON.parse(got)
  cfg.export.bitrateMbps = rate
  return JSON.stringify(cfg)
}
syncBuiltinESMExports()

const marks = JSON.parse(read(path.join(root, 'render', 'film', 'MARKS.json'), 'utf8'))
const { engineHash } = await import('./hashes.mjs')
const mark = engineHash()
if (mark !== marks.engine) stop(`the engine mark worked out here is ${mark} and the film's is ${marks.engine}: nothing is encoded`)
const { videoSettings } = await import('./encode.mjs')
const format = Object.values(JSON.parse(fs.readFileSync(CONFIG, 'utf8')).formats).find((f) => f.id === marks.format)
if (!format) stop(`the config names no format ${marks.format}`)
const set = videoSettings({ format, fps: marks.fps }).mbps
if (set !== rate) stop(`the encoder holds ${set} Mbit/s where ${rate} were given: nothing is encoded`)
console.log(`handoff-run: the encoder's rate for ${marks.format} is ${rate} Mbit/s in this process, engine ${mark}`)

const tool = path.join(root, 'tools', 'final.mjs')
process.argv = [process.argv[0], tool, ...rest]
await import(pathToFileURL(tool).href)
