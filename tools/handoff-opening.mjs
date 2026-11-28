#!/usr/bin/env node
// The places of the handoff that carry the opening's numbers (order 340). Not a line of RENDER-ON-YOUR-PC.md: it is
// for the builder who changes the opening, and it draws nothing.
//   node tools/handoff-opening.mjs          every place, what it holds and what the pack and the plan want; exit 1 if one differs
//   node tools/handoff-opening.mjs --write  mends the places that are words or pins; the stamp's places are made by the stamp
import { openingPlaces, openingTruth, writeOpeningPlaces } from './lib/handoff-opening.mjs'
import { rel } from './lib/paths.mjs'

const args = process.argv.slice(2)
if (args.some((a) => a !== '--write')) {
  console.error('usage: node tools/handoff-opening.mjs [--write]')
  process.exit(2)
}
const root = rel()
if (args.includes('--write')) for (const w of writeOpeningPlaces(root)) console.log(`wrote  ${w}`)
const t = openingTruth(root)
console.log(`the opening: ${t.frames} frames at ${t.fps} a second, ${t.width} by ${t.height}; film A ${t.filmA} frames, ${t.seconds} s; reference frame ${t.refFrame}; pack ${t.commit} of ${t.branch}`)
const places = openingPlaces(root)
for (const p of places) {
  console.log(`${p.ok ? 'ok   ' : 'OLD  '}  ${p.file}${p.line ? `:${p.line}` : ''}  ${p.what}: holds ${p.has || 'nothing'}${p.ok ? '' : `, wanted ${p.want}`}${p.problem ? ` (${p.problem})` : ''}${p.ok || !p.madeBy ? '' : `  (made by: ${p.madeBy})`}`)
  if (p.byHand) console.log(`         by hand: ${p.byHand}`)
}
const old = places.filter((p) => !p.ok)
console.log(old.length ? `${old.length} of ${places.length} places do not hold the opening's numbers` : `all ${places.length} places hold the opening's numbers`)
process.exitCode = old.length ? 1 : 0
