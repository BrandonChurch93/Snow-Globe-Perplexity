import { parseArgs } from './lib/paths.mjs'
import { notKnown } from './lib/switches.mjs'
import { ADOPT_SWITCHES, adoptLine } from './lib/adopt.mjs'

const argv = process.argv.slice(2)
const stray = notKnown(argv, ADOPT_SWITCHES, 'node tools/adopt.mjs')
if (stray) {
  console.error(stray)
  process.exit(1)
}
await adoptLine(parseArgs(argv)).catch((e) => {
  console.error(String(e.message ?? e))
  process.exit(1)
})
