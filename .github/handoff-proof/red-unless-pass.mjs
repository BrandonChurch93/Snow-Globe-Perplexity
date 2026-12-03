// The last step of a job of the proof, and a step of its own: it ends with 1 unless the verdict of the job is PASS.
// The steps before it go on after a failure, so that the verdict and the reports are written whatever happens;
// this one is what makes the job red where it failed. A job without a verdict is red too.
// node red-unless-pass.mjs <the folder that holds verdict.txt>
import fs from 'node:fs'
import path from 'node:path'

const file = path.join(process.argv[2] ?? '', 'verdict.txt')
let line = null
try {
  line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.startsWith('VERDICT:')) ?? null
} catch {
  line = null
}
if (line === null) {
  console.log(`no verdict is written in ${file}: the job is red`)
  process.exitCode = 1
} else if (line.startsWith('VERDICT: PASS')) {
  console.log(line)
  process.exitCode = 0
} else {
  console.log(line)
  console.log('the verdict is not PASS: the job is red')
  process.exitCode = 1
}
