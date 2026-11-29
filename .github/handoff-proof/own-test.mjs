// Runs one test of the tool's own tests by its name, in a clone whose packages are installed, and says what came
// of it in one last line.
//   node .github/handoff-proof/own-test.mjs "<words of the test's name>" [the file of the test]
// It is run in the folder of the clone, the one that holds tests/handoff.test.ts, which is the file it reads
// where none is named. The switches of the tool's own tests are taken out of what the test is given, as they are
// not set where the tests are written.
// Exit code 0 only where exactly one test has those words in its name, ran and passed. A test that was skipped
// did not run: that is said, and the exit code is 1. The test is no line of RENDER-ON-YOUR-PC.md.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const FILE = process.argv[3] ?? 'tests/handoff.test.ts'
const name = process.argv[2] ?? ''
const end = (code, text) => {
  console.log(text)
  process.exit(code)
}
if (!name) end(1, 'NOT RUN: no name of a test was given')
const vitest = path.resolve('node_modules', 'vitest', 'vitest.mjs')
if (!fs.existsSync(FILE)) end(1, `NOT RUN: ${FILE} is not in this folder (${process.cwd()})`)
if (!fs.existsSync(vitest)) end(1, 'NOT RUN: the packages of this clone hold no vitest (node_modules/vitest/vitest.mjs)')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'own-test-'))
const result = path.join(dir, 'result.json')
const env = { ...process.env, NO_COLOR: '1' }
for (const k of Object.keys(env)) if (k === 'HANDOFF_TEST' || k === 'FORCE_COLOR' || /^VITEST/.test(k)) delete env[k]
// the name is given to the test runner as it is written, with no shell between
const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const run = spawnSync(process.execPath, [vitest, 'run', FILE, '-t', escaped, '--reporter=verbose', '--reporter=json', `--outputFile.json=${result}`], { stdio: 'inherit', env })
let tests = []
let read = ''
try {
  tests = (JSON.parse(fs.readFileSync(result, 'utf8')).testResults ?? []).flatMap((f) => f.assertionResults ?? [])
} catch (e) {
  read = String(e?.message ?? e).split('\n')[0]
}
fs.rmSync(dir, { recursive: true, force: true })
if (read) end(1, `NOT RUN: the test runner ended with code ${run.status} and left no result that can be read (${read})`)
const named = tests.filter((t) => String(t.fullName ?? '').includes(name))
if (!named.length) end(1, `NOT RUN: no test of ${FILE} has these words in its name: ${name}`)
if (named.length > 1) end(1, `NOT RUN AS ONE: ${named.length} tests of ${FILE} have these words in their names: ${name}`)
const [t] = named
const how = `on ${process.platform}, node ${process.version}`
if (t.status === 'passed' && run.status === 0) end(0, `MEASURED: 1 test of the tool ran and passed in ${Math.round(t.duration ?? 0)} ms ${how}: ${t.fullName}`)
if (t.status === 'passed') end(1, `NOT PASSED: the test passed and the test runner ended with code ${run.status} ${how}: ${t.fullName}`)
if (t.status === 'failed') end(1, `NOT PASSED: the test ran and failed ${how}: ${t.fullName}. ${String((t.failureMessages ?? [])[0] ?? '').split('\n')[0].slice(0, 300)}`)
end(1, `NOT RUN: the test was skipped ${how} (${t.status}): ${t.fullName}`)
