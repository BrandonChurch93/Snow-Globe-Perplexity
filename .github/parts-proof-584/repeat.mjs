// Order 584, Ruling 598 point 6: one test of film-parts again and again on a hosted Windows machine.
//
//   node .github/parts-proof-584/repeat.mjs <times> "<words of the test's name>" [<a word for the lines>]
//
// vitest is started by node itself (no shell and no .cmd file), with the path as this step has it: under cmd
// with C:\Program Files\Git\cmd first, the tests find git as a PC does, as the small starter of Git for Windows.
// A run counts as passed when vitest ended with code 0 AND said that a test passed: a name that matches no test
// is no pass. What the test itself measured (the bytes a folder held when a fetch had been ended) is gathered
// over all runs. A test of a hard end prints lines of its own that begin with "MEASURED (win32)": those of the
// first run are written down whole, and over all runs it is counted which call after the hard end took the
// folder of the dead call away.
//
// Lines begin with MEASURED or PROBLEM and are also written to repeat.txt beside the other files of the run.
// This file always ends with code 0: a red run sends a mail.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = process.env.REPEAT_REPO || path.resolve(HERE, '..', '..')
const OUT = path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'parts-proof-584')
fs.mkdirSync(OUT, { recursive: true })
const FILE = path.join(OUT, 'repeat.txt')
const say = (line) => {
  process.stdout.write(`${line}\n`)
  fs.appendFileSync(FILE, `${line}\n`)
}

const times = Number(process.argv[2])
const name = process.argv[3]
const label = process.argv[4] || 'repeat'
if (!Number.isInteger(times) || times < 1 || !name) {
  say(`PROBLEM ${label}: called without a number of times and the words of a test's name`)
  process.exit(0)
}
const VITEST = path.join(REPO, 'node_modules', 'vitest', 'vitest.mjs')
if (!fs.existsSync(VITEST)) {
  say(`PROBLEM ${label}: vitest is not at ${VITEST}; nothing was run`)
  process.exit(0)
}
const where = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['git'], { encoding: 'utf8', windowsHide: true })
const first = String(where.stdout || '').split(/\r?\n/)[0].trim()
say(`MEASURED ${label}: ${os.type()} ${os.release()}, node ${process.version}; git is found first at ${first || '(not found)'}; the test is "${name}", ${times} times`)

let bad = 0
const held = new Map()
const took = []
const tookAway = new Map()
let own = 0
for (let i = 1; i <= times; i += 1) {
  const t0 = Date.now()
  const r = spawnSync(process.execPath, [VITEST, 'run', 'tests/film-parts.test.ts', '-t', name], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true })
  const text = `${r.stdout || ''}\n${r.stderr || ''}`.replace(/\x1b\[[0-9;]*m/g, '')
  const passed = /Tests\s+(?:\d+ failed \| )?(\d+) passed/.exec(text)
  const ok = r.status === 0 && passed !== null && Number(passed[1]) >= 1 && !/\d+ failed/.test(text)
  for (const m of text.matchAll(/MEASURED (.*?): the folder held (\d+) bytes/g)) {
    if (!held.has(m[1])) held.set(m[1], [])
    held.get(m[1]).push(Number(m[2]))
  }
  const lines = [...text.matchAll(/^MEASURED \((?:win32|linux|darwin)\) .*$/gm)].map((m) => m[0].trim())
  own += lines.length
  if (i === 1) for (const l of lines) say(`  the test's own line in run 1: ${l.slice(0, 1200)}`)
  for (const l of lines) {
    const m = /taken away by call (\d+) after the hard end/.exec(l)
    if (m) tookAway.set(m[1], (tookAway.get(m[1]) ?? 0) + 1)
  }
  took.push(Date.now() - t0)
  say(`MEASURED ${label} ${i} of ${times}: vitest ended with code ${r.status}${ok ? '' : ', AND THE TEST DID NOT PASS'}, after ${Date.now() - t0} ms`)
  if (!ok) {
    bad += 1
    const lines = text.split(/\r?\n/).filter((l) => /AssertionError|Error:|[Ee]xpected|Received|×|FAIL|❯ tests|No test/.test(l))
    for (const l of lines.slice(0, 14)) say(`  ${l.trim().slice(0, 400)}`)
    if (r.error) say(`  node could not start it: ${String(r.error.message).slice(0, 300)}`)
  }
}
for (const [what, list] of held) say(`MEASURED ${label}, ${what}: the folder held ${Math.min(...list)} to ${Math.max(...list)} bytes when the fetch had been ended (${list.length} fetches)`)
if (own > 0)
  say(
    `MEASURED ${label}: ${own} hard ends in ${times} runs, each with the same line again to DONE; the folder of the dead call was taken away ${
      [...tookAway]
        .sort()
        .map(([n, c]) => `by call ${n} after the hard end in ${c} cases`)
        .join(', ') || 'in no case that a line names'
    }`,
  )
say(`${bad === 0 ? 'MEASURED' : 'PROBLEM'} ${label}: ${bad} of ${times} runs of the one test failed; a run took ${Math.min(...took)} to ${Math.max(...took)} ms`)
process.exit(0)
