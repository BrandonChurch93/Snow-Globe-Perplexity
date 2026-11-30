// Order 396, point 4, in the hosted proof: a stand-in that stands still under a shortened time is ended and said, and
// the same line then carries on. The flow runs the word of the tool's own tests (still-test, with the switches
// still= and stand-in=close, which no line of the handoff file can give) to its end, and then the same line again.
// After each of the two lines this looks at what is on the machine and says one note. It starts and ends nothing.
// It reads the list of the processes with the tool of the clone, to tell the stand-in from another process that the
// system gave the same number to.
//   node stood-still.mjs <clone> stopped <folder of the artifact> <the seconds of the switch>
//   node stood-still.mjs <clone> carried <folder of the artifact> <the seconds of the switch>
// The first: the line ended as a stop with the sentence of work that stood still, the stand-in tool and the process
// it recorded as its browser are gone, the record counts one stop, and the report holds the last lines of the work.
// The second: the same line ended in PASS, a second start was made, and the frames that were finished before the
// stop are the same bytes, not written again.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'

const [cloneArg, which, outArg, secondsArg] = process.argv.slice(2)
const clone = path.resolve(cloneArg ?? '.')
const out = path.resolve(outArg ?? '.')
const still = Number(secondsArg)
const H = path.join(clone, 'out', 'work', 'handoff')
const dir = path.join(H, 'still-test')
const LINE = 'node tools/handoff.mjs still-test'
const what = which === 'stopped' ? 'work that stood still, the stop' : 'work that stood still, the same line again'
const problems = []
const facts = []
const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'))
  } catch {
    return null
  }
}
const readText = (f) => {
  try {
    return fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')
  } catch {
    return ''
  }
}
const lastLine = (text) => text.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim()).at(-1) ?? ''
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
/** True where a process of this number lives. */
const lives = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e?.code === 'EPERM'
  }
}
// A system gives the number of a process that ended to a new one, and Windows does so soon. So a number under which
// a process lives is asked for in the list of the processes, as the tool of the clone reads it: only a process whose
// command names the stand-in is the stand-in. A number that another process holds now is said as a fact of the note.
let table = () => null
try {
  table = (await import(pathToFileURL(path.join(clone, 'tools', 'lib', 'handoff-processes.mjs')).href)).processTable
} catch {}
const others = []
/** What lives under a number: nothing, the stand-in, another process, or a process the system does not let be read. */
const who = (pid) => {
  if (!lives(pid)) return 'nothing'
  const rows = table()
  if (!rows) return lives(pid) ? 'unread' : 'nothing'
  const row = rows.find((r) => r.pid === pid)
  if (!row) return 'nothing'
  if (!String(row.command ?? '').trim()) return 'unread'
  return /handoff-stand-in\.mjs/.test(row.command) ? 'the stand-in' : 'another'
}
/**
 * Empty once no process of the stand-in lives under this number, looked at for ten seconds. Else the problem, in
 * words that begin with `name`.
 */
const livesOn = (name, pid) => {
  const until = Date.now() + 10000
  for (;;) {
    const is = who(pid)
    if (is === 'nothing') return ''
    if (is === 'another') {
      if (!others.includes(pid)) others.push(pid)
      return ''
    }
    if (Date.now() >= until) return is === 'unread' ? `${name} had the number ${pid}, a process lives under that number, and the system does not say whether it is the stand-in` : `${name} lives on as process ${pid}`
    sleep(250)
  }
}
const othersSay = () => (others.length ? [`the system gave ${others.length === 1 ? `the number ${others[0]}` : `the numbers ${others.join(', ')}`} to another process since, which is not the stand-in`] : [])
/** The frames of the stand-in on disk, each by its sha256 and its time of writing. */
const frames = () => {
  const list = {}
  let names = []
  try {
    names = fs.readdirSync(dir).filter((f) => /^frame-\d+\.png$/.test(f)).sort()
  } catch {}
  for (const n of names) list[n] = `${crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, n))).digest('hex')} ${fs.statSync(path.join(dir, n)).mtimeMs}`
  return list
}
const kept = path.join(out, 'still-frames.json')

if (!['stopped', 'carried'].includes(which ?? '') || !(still > 0)) {
  console.log(`PROBLEM: ${what}: this check takes the clone, the word stopped or carried, the folder of the artifact and the seconds of the switch`)
  process.exit(0)
}
const starts = readJson(path.join(dir, 'starts.json'))
const job = readJson(path.join(H, 'job.json'))
if (which === 'stopped') {
  const said = readText(path.join(out, 'stand-in-stands-still.out.txt'))
  const last = lastLine(said)
  const stood = /^FAIL: "still-test" was stopped before it ended: it stood still: nothing moved for (\d+) s \(no line of the tool it had started, no new frame, no file of the work that grew\), so the tool ended it and the browsers it had recorded\. The tool that stood still: tools\/handoff-stand-in\.mjs close out\/work\/handoff\/still-test (\d+)\. The last line that tool wrote: "stand-in: closing the browser"\. /.exec(last)
  if (!stood) problems.push(`the last line is not the sentence of work that stood still, with the tool that stood still and its last line ("${last.slice(0, 300)}")`)
  else {
    if (Number(stood[2]) !== still) problems.push(`the tool was started with ${stood[2]} s, and the switch of this flow is ${still} s`)
    if (Number(stood[1]) < still) problems.push(`the work was ended after ${stood[1]} s without a move, before the ${still} s of the switch`)
    facts.push(`nothing moved for ${stood[1]} s (STATED ${still} s by the switch)`)
  }
  if (!last.endsWith(`Nothing finished is lost. Run the same line again and it carries on: ${LINE}`)) problems.push('the last line does not end with the line that carries on')
  if (!said.includes('MEASURED: ended 1 recorded tool and 1 recorded browser left by the handoff')) problems.push('no line says that 1 recorded tool and 1 recorded browser were ended')
  // the stand-in tool and the process it recorded as its browser, by their numbers
  if (!Array.isArray(starts) || starts.length !== 1) problems.push(`the stand-in recorded ${Array.isArray(starts) ? starts.length : 'no'} starts, not 1`)
  else {
    const { tool, browser } = starts[0] ?? {}
    if (!(tool > 1) || !(browser > 1)) problems.push('the stand-in did not record the number of its own process and of its browser')
    else {
      for (const on of [livesOn('the stand-in tool', tool), livesOn('the process the stand-in recorded as its browser', browser)]) if (on) problems.push(on)
      facts.push(`the stand-in tool (process ${tool}) and the process it recorded as its browser (process ${browser}) are gone`, ...othersSay())
    }
  }
  let recorded = []
  try {
    recorded = fs.readdirSync(path.join(H, 'browser-processes'))
  } catch {}
  if (recorded.length) problems.push(`the record of the browsers still holds ${recorded.join(', ')}`)
  if (fs.existsSync(path.join(H, 'children.json'))) problems.push('the record of the started tools is still there')
  // the record counts one stop, and the report holds the last lines of the work
  if (!(job?.cmd === 'still-test' && job.state === 'stopped' && job.stops === 1 && job.final === false)) problems.push(`the record of the work is not one stop that is not the last (cmd ${job?.cmd}, state ${job?.state}, stops ${job?.stops}, final ${job?.final})`)
  else facts.push('the record counts 1 stop')
  const report = readText(path.join(H, 'report-still-test.txt'))
  if (!report.includes('STOOD STILL AND WAS ENDED BY THE TOOL ITSELF') || !report.includes('| stand-in: closing the browser')) problems.push('the report of the word does not hold the last lines of the work that stood still')
  else if (lastLine(report) !== last) problems.push('the last line of the report is not the last line the word said')
  const now = frames()
  if (Object.keys(now).length !== 3) problems.push(`${Object.keys(now).length} frames of the stand-in are on disk, not 3`)
  else facts.push('its 3 finished frames are on disk')
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(kept, JSON.stringify(now, null, 1))
} else {
  const last = lastLine(readText(path.join(out, 'stand-in-carries-on.out.txt')))
  if (last !== 'PASS: the stand-in tool ended well, and its 3 frames are in out/work/handoff/still-test') problems.push(`the last line is not the PASS of the stand-in ("${last.slice(0, 300)}")`)
  if (!Array.isArray(starts) || starts.length !== 2) problems.push(`the stand-in recorded ${Array.isArray(starts) ? starts.length : 'no'} starts, not 2`)
  else {
    for (const s of starts) {
      for (const pid of [s?.tool, s?.browser]) {
        const on = pid > 1 ? livesOn('a process of the stand-in', pid) : ''
        if (on) problems.push(on)
      }
    }
    facts.push('the same line started the stand-in a second time, which ended well, and no process of either start lives', ...othersSay())
  }
  if (!(job?.cmd === 'still-test' && job.state === 'done' && job.verdict === 'PASS' && job.stops === 1)) problems.push(`the record of the work is not a PASS after one stop (cmd ${job?.cmd}, state ${job?.state}, verdict ${job?.verdict}, stops ${job?.stops})`)
  else facts.push('the record says PASS after 1 stop')
  const before = readJson(kept)
  const now = frames()
  if (!before || Object.keys(before).length !== 3) problems.push('the frames that were on disk at the stop were not noted, so they cannot be held against the frames now')
  else if (JSON.stringify(now) !== JSON.stringify(before)) problems.push('the frames that were finished before the stop are not the same bytes with the same time of writing after the line carried on')
  else facts.push('the 3 frames finished before the stop are the same by sha256 and by time of writing')
}
console.log(problems.length ? `PROBLEM: ${what}: ${problems.join('; ')}` : `${what}: PASS MEASURED ${facts.join('; ')}`)
