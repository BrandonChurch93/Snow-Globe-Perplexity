// The verdict of the stage zero job, in the shape the table of the run reads.
//   node stage-zero-verdict.mjs <folder of the artifact> <job name> <names that must be there>
// A line passes when its exit code is the wanted one and its output says what it must. A note that begins
// PROBLEM: is a problem. A name of the list that never ran is a problem. It ends with 0 for PASS and 1 for FAIL.
import fs from 'node:fs'
import path from 'node:path'

const out = path.resolve(process.argv[2] ?? '.')
const job = process.argv[3] ?? 'job'
const expect = String(process.argv[4] ?? '').split(',').map((s) => s.trim()).filter(Boolean)
fs.mkdirSync(out, { recursive: true })
const read = (f) => {
  try {
    return fs.readFileSync(path.join(out, f), 'utf8').replace(/^\uFEFF/, '')
  } catch {
    return ''
  }
}
const rows = read('results.tsv').split(/\r?\n/).filter(Boolean).map((l) => {
  const [name, line, code, want, ok, calls, last] = l.split('\t')
  return { name, line, code, want, ok: ok === 'yes', calls, last: last ?? '' }
})
const notes = read('notes.txt').split(/\r?\n/).filter(Boolean)
const lines = [`===== VERDICT of ${job} =====`]
const problems = []
for (const r of rows) {
  if (!r.ok) problems.push(`${r.name}: MEASURED exit ${r.code}, STATED wanted ${r.want}${r.last ? ` (${r.last.slice(0, 200)})` : ''}`)
  lines.push(`${r.ok ? 'ok   ' : 'FAILS'}  ${r.name}`)
  lines.push(`       line   ${r.line}`)
  lines.push(`       exit   MEASURED ${r.code}, STATED wanted ${r.want}`)
  if (r.last) lines.push(`       said   ${r.last.slice(0, 400)}`)
}
for (const name of expect) if (!rows.some((r) => r.name === name)) problems.push(`${name}: never ran (the job stopped before it)`)
if (!rows.length) problems.push('no command results were recorded')
if (!notes.includes('the flow ran to its end')) problems.push('the flow did not run to its end')
lines.push('')
if (notes.length) {
  lines.push('notes:')
  for (const n of notes) lines.push(`  ${n}`)
  lines.push('')
}
for (const n of notes) if (/^PROBLEM: /.test(n)) problems.push(n.slice(9))
const left = notes.filter((n) => /^NOT RUN: /.test(n)).length
lines.push(problems.length
  ? `VERDICT: FAIL, MEASURED ${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}:`
  : `VERDICT: PASS, MEASURED ${rows.length} lines ran as wanted${left ? `, ${left} left out by this run (see NOT RUN in the notes)` : ''}`)
for (const p of problems) lines.push(`  - ${p}`)
lines.push(`===== END OF VERDICT of ${job} =====`)
const text = lines.join('\n') + '\n'
console.log(text)
fs.writeFileSync(path.join(out, 'verdict.txt'), text)
if (process.env.GITHUB_STEP_SUMMARY) {
  try {
    const head = problems.length ? `FAIL. The first failing line: ${String(problems[0]).replace(/\s+/g, ' ').slice(0, 400)}` : 'PASS'
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${job}: ${head}\n\nA green job means only that the machine ran. The verdict is this.\n\n\`\`\`\n${text}\`\`\`\n`)
  } catch {}
}
process.exitCode = problems.length ? 1 : 0
