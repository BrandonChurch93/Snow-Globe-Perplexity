import { parseArgs } from './lib/paths.mjs'
import { notKnown } from './lib/switches.mjs'
import { haveFfmpeg } from './lib/encode.mjs'
import { FINAL_SWITCHES, finalFilm } from './lib/pieces.mjs'

const argv = process.argv.slice(2)
const stray = notKnown(argv, FINAL_SWITCHES, 'node tools/final.mjs')
if (stray) {
  console.error(stray)
  process.exit(1)
}
if (!haveFfmpeg()) {
  console.error('ffmpeg and ffprobe are needed and were not found')
  process.exit(1)
}
await finalFilm(parseArgs(argv)).catch((e) => {
  console.error(String(e.message ?? e))
  process.exit(1)
})
