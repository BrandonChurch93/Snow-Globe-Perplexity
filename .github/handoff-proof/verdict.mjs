// The last step checks the exact guide command and separately verifies permitted substitutions.
// node verdict.mjs <folder of the artifact> <job name> <names that must be there>
import fs from 'node:fs'
import path from 'node:path'
import { bootstrapGuide, chooseGuideLine, guideCommands, planGuideLine } from './guide-lines.mjs'

const out = path.resolve(process.argv[2])
const job = process.argv[3] ?? 'job'
const mode = process.env.PROOF_MODE ?? ''
const expect = new Set(String(process.argv[4] ?? '').split(',').map((s) => s.trim()).filter(Boolean))
fs.mkdirSync(out, { recursive: true })
const readFile = (file) => {
  try {
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  } catch {
    return ''
  }
}
const read = (f) => readFile(path.join(out, f))
const rows = read('results.tsv').split(/\r?\n/).filter(Boolean).map((l) => {
  const [name, line, code, want, ok, calls, last, json] = l.split('\t')
  let evidence = null
  try { evidence = JSON.parse(json) } catch {}
  return { name, line, code, want, ok: ok === 'yes', calls, last: last ?? '', evidence }
})
const clone = read('clone-path.txt').trim()
const md = clone ? readFile(path.join(clone, 'RENDER-ON-YOUR-PC.md')) : ''
const written = { bootstrap: guideCommands(readFile(bootstrapGuide)), clone: guideCommands(md) }
const shaderRows = new Set(['clone', 'cd', 'checkout', 'install', 'build', 'shader-list', 'still-fall-rest'])
const TEST_WORD_LINE = 'node tools/handoff.mjs upload-test'
// One test of the tool's own tests is run by its name at the end of a small flow, in the clone, after every line of
// the file. It is no line of the file, and it is taken only as this one line, word for word.
const OWN_TEST = { name: 'own-test-status-guard', line: 'node .github/handoff-proof/own-test.mjs "SHOULD 5, a, 414 g"' }
// Order 410, MUST 1: one more, run just before it. A tool with a real tree of processes under it is ended on this
// machine, each process by its number and its start. It is taken only as this one line too, word for word.
const OWN_TREE = { name: 'own-test-tree', line: 'node .github/handoff-proof/own-test.mjs "410 MUST 1 a 2"' }
const OWN_TESTS = [OWN_TREE, OWN_TEST]
const lines = []
const say = (t = '') => lines.push(t)
say(`===== VERDICT of ${job} =====`)
const problems = []
let pictureOnly = false

function provenance(r) {
  const e = r.evidence
  if (mode === 'shaders' && shaderRows.has(r.name) && !e) return { label: 'the shader job ran its own line, not a guide command' }
  if (mode === 'upload' && r.name === 'upload-test' && r.line === TEST_WORD_LINE && !e) return { label: "the upload's own test, by design not a guide command" }
  if (mode === 'small' && OWN_TESTS.some((t) => r.name === t.name && r.line === t.line) && !e) return { label: "one of the tool's own tests, by its name, by design not a guide command" }
  if (e?.source !== 'bootstrap' && e?.source !== 'clone') return { problem: 'no recorded guide source for the command that ran' }
  try {
    const checked = planGuideLine(written[e.source], e.selector, e.source, { branch: process.env.PROOF_BRANCH ?? e.branch })
    if (e.original !== checked.original || e.actual !== checked.actual || e.change !== checked.change || e.branch !== checked.branch ||
        r.line !== e.actual.replace(/\t/g, ' ')) {
      return { problem: 'the command that ran does not match the guide or a permitted proof substitution' }
    }
    const where = e.source === 'bootstrap' ? 'helper checkout' : 'film clone'
    if (e.actual === e.original) return { label: 'written in the file', where }
    return { label: `changed for this proof: ${checked.change}`, original: e.original, where }
  } catch (e) {
    return { problem: e.message }
  }
}

for (const r of rows) {
  const from = provenance(r)
  const start = problems.length
  if (from.problem) problems.push(`${r.name}: ${from.problem}`)
  if (!r.ok) problems.push(`${r.name}: MEASURED exit ${r.code}, STATED wanted ${r.want}${r.last ? ` (${r.last.slice(0, 200)})` : ''}`)
  if (r.evidence?.selector === 'test' && r.want === '0' && r.code === '0') {
    const ending = read(`${r.name}.out.txt`).trim().split(/\r?\n/).at(-1) || r.last
    if (/^PASS: the picture passed on .+ and the render is not ready:\s*\S/.test(ending)) {
      pictureOnly = true
      if (job !== 'windows-3840') problems.push(`${r.name}: this job needs a render-ready short test, not a picture-only pass`)
    } else if (!/^PASS: (?!the picture passed on )/.test(ending) || ending.includes('the render is not ready')) {
      problems.push(`${r.name}: no terminal short-test pass was recorded`)
    }
  }
  say(`${problems.length === start ? 'ok   ' : 'FAILS'}  ${r.name}`)
  say(`       line   ${from.problem ? r.line : r.evidence?.actual ?? r.line}   (${from.label ?? 'not proven to be written in the file'})`)
  if (from.original) say(`       guide  ${from.original}`)
  if (from.where) say(`       from   RENDER-ON-YOUR-PC.md in the ${from.where}`)
  say(`       exit   MEASURED ${r.code}, STATED wanted ${r.want}, MEASURED ${r.calls} ${r.calls === '1' ? 'call' : 'calls'}`)
  if (r.last) say(`       said   ${r.last.slice(0, 400)}`)
}

if (['small', 'uhd', 'installs'].includes(mode)) {
  expect.add('status-before-clone').add('status-after-clone')
  if (job.startsWith('macos-')) expect.add('brew-version')
}
if (mode === 'small') {
  // step 2 is begun in the outer folder: the status line there, the cd line, the status line again (2.1)
  expect.add('status-step2-outside').add('cd-step2').add('status-step2')
  // the tests of the tool's own tests that every small flow runs last: a job that did not reach one says so
  for (const t of OWN_TESTS) expect.add(t.name)
  try {
    if (chooseGuideLine(written.clone, 'approve-render', true)) {
      expect.add('render-refuses-unapproved').add('approve-render-before-first').add('approve-render-after-mid-test')
      // one yes is given inside quotes, as one item: the tool must take it like words given one by one
      if (!rows.some((r) => r.evidence?.selector === 'approve-render-quoted' && r.ok && r.code === '0')) {
        problems.push('approve render: no line passed with the words inside quotes')
      }
      if (rows.some((r) => r.name === 'test-after-update')) expect.add('approve-render-after-update')
      for (const r of rows) if (r.name.startsWith('test-after-real-update-')) expect.add(r.name.replace(/^test-/, 'approve-render-'))
    }
    // the Mac's own line for gh (the place of the winget line of 2.5) is run once on the Mac of the small flow
    if (job.startsWith('macos-') && chooseGuideLine(written.clone, 'brew-gh', true)) expect.add('install-gh')
    if (chooseGuideLine(written.clone, 'approve-upload', true)) {
      expect.add('approve-upload-before-deliver').add('approve-upload-refuses')
      if (!rows.some((r) => r.evidence?.selector === 'approve-upload-quoted' && r.ok)) {
        problems.push('approve upload: no line ran as wanted with the words inside quotes')
      }
    }
  } catch (e) {
    problems.push(e.message)
  }
}
// with a released stamp the flows leave the render line out (it would start the real render), so it is not wanted then
let released = false
try {
  released = JSON.parse(fs.readFileSync(path.join(clone, 'render', 'STAMP.json'), 'utf8')).releasedForFinalRender === true
} catch {}
for (const name of expect) {
  if (name === 'render-refuses-unreleased' && released) continue
  if (!rows.some((r) => r.name === name)) problems.push(`${name}: never ran (the job stopped before it)`)
}
if (!rows.length) problems.push('no command results were recorded')
if (!md && mode !== 'shaders') problems.push('RENDER-ON-YOUR-PC.md was not found in the clone')
if (md.includes('upload-test')) problems.push("RENDER-ON-YOUR-PC.md names the word of the upload's own test, which it must never do")
say('')
const notes = read('notes.txt').split(/\r?\n/).filter(Boolean)
if (notes.length) {
  say('notes:')
  for (const n of notes) say(`  ${n}`)
  say('')
}
for (const n of notes) if (/^PROBLEM: /.test(n)) problems.push(n.slice(9))
// the flows of a small run and of the 3840 frames start a browser that is not the handoff's own and sweep beside it
if (['small', 'uhd'].includes(mode) && !notes.some((n) => /^the other browser: PASS /.test(n))) problems.push("the other browser: no note says that a browser that is not the handoff's own outlived the sweep")
// and one of the tool's own that does not close when it is asked: the tool ends it itself, and the forced path of the
// library that starts Chrome is never reached (chrome-stays.mjs)
if (['small', 'uhd'].includes(mode) && !notes.some((n) => /^the Chrome that does not close: PASS /.test(n))) problems.push("the Chrome that does not close: no note says that the tool ended it itself and that the library's forced path was never reached")
say(problems.length ? `VERDICT: FAIL, MEASURED ${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}:` : `VERDICT: PASS, MEASURED ${rows.length} lines ran as wanted${pictureOnly ? ' (picture only; render not ready)' : ''}`)
for (const p of problems) say(`  - ${p}`)
say(`===== END OF VERDICT of ${job} =====`)
const text = lines.join('\n') + '\n'
console.log(text)
fs.writeFileSync(path.join(out, 'verdict.txt'), text)
if (process.env.GITHUB_STEP_SUMMARY) {
  try {
    // the summary of the job: PASS or FAIL with the first failing line, then the whole verdict
    const head = problems.length ? `FAIL. The first failing line: ${String(problems[0]).replace(/\s+/g, ' ').slice(0, 400)}` : 'PASS'
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${job}: ${head}\n\nA green job means only that the machine ran. The verdict is this.\n\n\`\`\`\n${text}\`\`\`\n`)
  } catch {}
}
process.exitCode = problems.length ? 1 : 0
