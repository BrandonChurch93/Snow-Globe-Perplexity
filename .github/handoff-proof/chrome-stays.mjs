// A Chrome of the tool that does not close when it is asked is ended by the tool itself, and the forced path of the
// library that starts Chrome is never reached: on Windows the program taskkill with /T and /F on the number of that
// Chrome, elsewhere a signal to the group under that number. Proven on the machine of the job, with the tool's own
// code and a real Chrome, in the clone of the flow.
// node chrome-stays.mjs <the clone> [a file for the lines]
// Every case is a small program of its own that opens a Chrome as every tool under the handoff does (launch of
// tools/lib/browser.mjs). Node loads a stand-in before it, in front of the two calls of the forced path. The
// stand-in writes each such call down and then passes it on as it was. In the cases called deaf it also keeps the
// message that asks a Chrome to close from reaching it. The tool has no switch for any of this.
//   1. the control, not through the tool's seam: a deaf Chrome is asked to close by the library alone. The library
//      waits its 30 s and then ends that Chrome by its forced path. The stand-in must have written that one call
//      down. Where it did not, the stand-in does not stand in front of the forced path on this machine, and the
//      cases after it would prove nothing: that is a PROBLEM of its own.
//   2. through the seam (the handoff's folder for profiles in the variable the handoff sets): a deaf Chrome is
//      asked to close. The tool ends it itself after its own 20 s and says so, the stand-in wrote nothing down,
//      and no process, no profile and no record of that Chrome is left.
//   3. through the seam: the program ends by an error while its Chrome is open. The tool ends that Chrome before
//      the library's own listener runs, the stand-in wrote nothing down, and nothing of that Chrome is left.
// What is left is MEASURED by the list of processes of the system and the list of files, not by the tool. A process
// that named the clone's folder of profiles before the cases through the seam began is not of this check: it is
// said, not counted and not ended here.
// It prints one line: "the Chrome that does not close: PASS ..." or "PROBLEM: the Chrome that does not close: ...".
// Exit code 0 either way when it ran to its end; the verdict reads the line.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const clone = path.resolve(process.argv[2] ?? '.')
const file = process.argv[3] ? path.resolve(process.argv[3]) : ''
const WIN = process.platform === 'win32'
const lines = []
const problems = []
const say = (text) => lines.push(text)
// a time as it was measured, with one place behind the point also where that place is a nought
const secs = (n) => (Number.isFinite(n) ? n.toFixed(1) : 'unknown')
// hold(whether it is so, the sentence where it is so, the sentence where it is not): both are true sentences
const hold = (ok, good, bad) => {
  say(`${ok ? 'ok     ' : 'PROBLEM'}  ${ok ? good : bad}`)
  if (!ok) problems.push(bad)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** The stand-in: a file that node loads before the program of a case. */
const standIn = (deaf) => [
  "const fs = require('node:fs')",
  "const path = require('node:path')",
  "const cp = require('node:child_process')",
  "const rec = path.join(__dirname, 'forced.txt')",
  'const kill = process.kill',
  'process.kill = function (pid, sig) {',
  "  if (typeof pid === 'number' && pid < 0) fs.appendFileSync(rec, 'group ' + pid + ' ' + sig + '\\n')",
  '  return kill.call(this, pid, sig)',
  '}',
  'const spawnSync = cp.spawnSync',
  'cp.spawnSync = function (file, ...rest) {',
  "  if (/^taskkill /i.test(String(file))) fs.appendFileSync(rec, file + '\\n')",
  '  return spawnSync.call(this, file, ...rest)',
  '}',
  "require('node:module').syncBuiltinESMExports()",
  ...(deaf ? [
    "const core = path.dirname(require.resolve('playwright-core/package.json', { paths: [process.cwd()] }))",
    "const { PipeTransport } = require(path.join(core, 'lib', 'server', 'pipeTransport.js'))",
    'const send = PipeTransport.prototype.send',
    'PipeTransport.prototype.send = function (message) {',
    "  if (message && message.method === 'Browser.close') return",
    '  return send.call(this, message)',
    '}',
  ] : []),
].join('\n') + '\n'

/** The program of a case: node probe.mjs <the clone> <close or error> <its own folder>. */
const PROBE = [
  "import fs from 'node:fs'",
  "import path from 'node:path'",
  "import diagnostics from 'node:diagnostics_channel'",
  "import { pathToFileURL } from 'node:url'",
  'const [clone, how, here] = process.argv.slice(2)',
  'const made = []',
  "diagnostics.subscribe('child_process', (m) => made.push(m.process))",
  "const { launch } = await import(pathToFileURL(path.join(clone, 'tools', 'lib', 'browser.mjs')).href)",
  'const t0 = Date.now()',
  'let browser',
  'try {',
  "  browser = await launch({ local: process.platform !== 'linux' })",
  '} catch (e) {',
  "  console.log(`NOT OPENED after ${((Date.now() - t0) / 1000).toFixed(1)} s: ${String(e?.message ?? e).split('\\n')[0]}`)",
  '  process.exit(0)',
  '}',
  'await browser.newPage()',
  "const child = made.find((c) => (c.spawnargs ?? []).some((a) => String(a).startsWith('--user-data-dir=')))",
  "fs.writeFileSync(path.join(here, 'opened.txt'), String(child?.pid ?? ''))",
  'console.log(`OPENED process ${child?.pid} after ${((Date.now() - t0) / 1000).toFixed(1)} s`)',
  "if (how === 'close') {",
  '  const t1 = Date.now()',
  '  await browser.close()',
  '  console.log(`CLOSED after ${((Date.now() - t1) / 1000).toFixed(1)} s`)',
  '} else {',
  "  setTimeout(() => { throw new Error('this program ends by an error while its Chrome is open') }, 0)",
  '}',
].join('\n') + '\n'

/**
 * The numbers of the processes of this machine whose command holds `text`, by the system's own list. Null where
 * the system could not be asked.
 */
function naming(text) {
  let rows
  if (WIN) {
    const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const script = 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$(($_.CommandLine -replace "[\\t\\r\\n]+", " "))" }'
    const r = spawnSync(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 90000, windowsHide: true, maxBuffer: 1 << 26 })
    if (r.status !== 0 || !r.stdout.trim()) return null
    rows = r.stdout.split(/\r?\n/).map((l) => /^(\d+)\t(.*)$/.exec(l)).filter(Boolean)
  } else {
    const r = spawnSync(fs.existsSync('/bin/ps') ? '/bin/ps' : 'ps', ['-ax', '-ww', '-o', 'pid=', '-o', 'command='], { encoding: 'utf8', timeout: 30000, maxBuffer: 1 << 26 })
    if (r.status !== 0 || !r.stdout.trim()) return null
    rows = r.stdout.split('\n').map((l) => /^\s*(\d+)\s+(.*)$/.exec(l)).filter(Boolean)
  }
  const fold = (s) => (WIN ? s.toLowerCase() : s)
  return rows.filter((m) => fold(m[2]).includes(fold(text)) && Number(m[1]) !== process.pid).map((m) => Number(m[1]))
}
/** The same without the numbers of `before`, looked for until nobody is left or 10 s are over. */
async function namingAtLast(text, before = []) {
  const look = () => naming(text)?.filter((pid) => !before.includes(pid)) ?? null
  let found = look()
  for (let n = 0; n < 10 && found && found.length; n++) {
    await sleep(1000)
    found = look()
  }
  return found
}
const listed = (dir) => {
  try {
    return fs.readdirSync(dir).sort()
  } catch {
    return []
  }
}
const read = (f) => {
  try {
    return fs.readFileSync(f, 'utf8')
  } catch {
    return ''
  }
}
/** What this check itself started and found left is ended here by its number, so that the flow can go on. */
function endLeft(pids) {
  for (const pid of pids ?? []) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {}
  }
}

let scratch = ''
const facts = []
try {
  const P = await import(pathToFileURL(path.join(clone, 'tools', 'lib', 'handoff-processes.mjs')).href)
  const work = path.join(clone, 'out', 'work', 'handoff')
  const root = P.profileRoot(work)
  const records = path.join(work, 'browser-processes')
  scratch = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-stays-')))
  say(`MEASURED on ${process.platform}, node ${process.version}. The clone: ${clone}${/\s/.test(clone) ? ' (its path holds a space)' : ' (its path holds no space)'}`)
  say(`the clone's own profile root: ${root}`)
  hold(naming(scratch) !== null, 'the system lists its processes with their commands', 'the system did not list its processes with their commands')

  /** One case: its own folder, its stand-in, its program, and what came of it. */
  const run = (name, { deaf, how, seam }) => {
    const here = path.join(scratch, name)
    const temp = path.join(here, 'temp')
    fs.mkdirSync(temp, { recursive: true })
    fs.writeFileSync(path.join(here, 'stand-in.cjs'), standIn(deaf))
    fs.writeFileSync(path.join(here, 'probe.mjs'), PROBE)
    const env = { ...process.env, DEBUG: 'pw:browser*' }
    for (const k of Object.keys(env)) if (k === 'HANDOFF_TEST' || k === 'NODE_OPTIONS' || k === P.PROFILE_ENV) delete env[k]
    // through the seam the handoff's folder for profiles is set, as the handoff sets it. In the control the
    // profile of that Chrome lies in a folder of this check, so that its processes can be told by it
    if (seam) env[P.PROFILE_ENV] = root
    else for (const k of ['TMPDIR', 'TMP', 'TEMP']) env[k] = temp
    const t0 = Date.now()
    const r = spawnSync(process.execPath, ['--require', path.join(here, 'stand-in.cjs'), path.join(here, 'probe.mjs'), clone, how, here], { cwd: clone, encoding: 'utf8', timeout: 300000, env, windowsHide: true })
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
    const said = String(r.stdout ?? '').trim().split(/\r?\n/)
    const forced = read(path.join(here, 'forced.txt')).trim().split(/\r?\n/).filter(Boolean)
    const pid = Number(read(path.join(here, 'opened.txt')))
    say(`--- ${name}: exit code ${r.status}${r.error ? ` (${String(r.error.message).split('\n')[0]})` : ''} after ${((Date.now() - t0) / 1000).toFixed(1)} s; the library's child: process ${pid || 'unknown'}`)
    for (const l of said) if (l) say(`    said: ${l.slice(0, 400)}`)
    say(`    the stand-in wrote down: ${forced.length ? forced.join(' | ') : 'nothing'}`)
    for (const l of out.split(/\r?\n/)) if (/<(will force kill|skipped force kill|kill|forcefully close|gracefully close start|gracefully close end)/.test(l)) say(`    the library's log: ${l.replace(/\s+/g, ' ').trim().slice(0, 200)}`)
    return { code: r.status, out, said, forced, pid, temp, closed: Number(/^CLOSED after (\d+\.\d) s$/.exec(said.at(-1) ?? '')?.[1] ?? NaN) }
  }

  // 1. the control: the library alone, and the stand-in must hear its forced path
  const c = run('control', { deaf: true, how: 'close', seam: false })
  const wanted = WIN ? `taskkill /pid ${c.pid} /T /F` : `group -${c.pid} SIGKILL`
  const heard = c.forced.length === 1 && c.forced[0] === wanted
  hold(c.code === 0 && c.pid > 1, 'the control opened a Chrome and ran to its end', `the control did not open a Chrome and run to its end (exit code ${c.code}; it said: ${c.said.at(-1) || 'nothing'})`)
  hold(c.closed >= 29, `the control: the Chrome that the library alone asked to close was not closed before the library's 30 s (MEASURED ${secs(c.closed)} s)`, `the control: the Chrome that the library alone asked to close did not stay open for the library's 30 s (MEASURED ${secs(c.closed)} s), so it is not shown here that the message to close was kept from it`)
  hold(heard, `the control: the stand-in wrote the library's forced path down, once, on the number of that Chrome ("${wanted}")`, `the control: the stand-in did not write the library's forced path down once on the number of that Chrome (wanted "${wanted}", MEASURED "${c.forced.join(' | ')}"), so that it wrote nothing down through the seam proves nothing on this machine`)
  hold(c.out.includes('<will force kill>'), "the control: the library's own log says <will force kill>", "the control: the library's own log does not say <will force kill>")
  const afterControl = await namingAtLast(c.temp)
  if (afterControl?.length) {
    say(`    left of the control's Chrome and ended here by number: ${afterControl.join(', ')}`)
    endLeft(afterControl)
  }

  // what lies in the clone's own folders, and which processes name its profile root, before the cases through
  // the seam. A process that was there before is not of this check: it is said, not counted and not ended here
  const before = { profiles: listed(root), records: listed(records), processes: naming(root) ?? [] }
  if (before.processes.length) say(`    before the cases through the seam these processes named the clone's profile root in their commands: ${before.processes.join(', ')}. They are not of this check and are left alone`)
  const nothingLeft = async (name) => {
    const left = await namingAtLast(root, before.processes)
    hold(left !== null && !left.length, `${name}: no process of this machine that was not there before names the clone's profile root in its command afterwards`, left === null ? `${name}: the list of processes could not be read afterwards, so it is not known whether a process of that Chrome is left` : `${name}: processes of this machine that were not there before name the clone's profile root in their commands afterwards (${(left ?? []).join(', ')}); they were ended here by number`)
    endLeft(left)
    const now = { profiles: listed(root), records: listed(records) }
    const more = (a, b) => a.filter((n) => !b.includes(n))
    hold(JSON.stringify(now.profiles) === JSON.stringify(before.profiles), `${name}: no profile of that Chrome is left in the clone`, `${name}: the clone's folder of profiles is not as it was before (new there: ${more(now.profiles, before.profiles).join(', ') || 'nothing'}; gone from there: ${more(before.profiles, now.profiles).join(', ') || 'nothing'})`)
    hold(JSON.stringify(now.records) === JSON.stringify(before.records), `${name}: no record of that Chrome is left in the clone`, `${name}: the clone's records of browsers are not as they were before (new there: ${more(now.records, before.records).join(', ') || 'nothing'}; gone from there: ${more(before.records, now.records).join(', ') || 'nothing'})`)
  }

  // 2. through the seam: a Chrome that does not close when it is asked
  const s = run('close', { deaf: true, how: 'close', seam: true })
  hold(s.code === 0 && s.pid > 1, 'through the seam: a Chrome was opened and the program ran to its end', `through the seam: no Chrome was opened, or the program did not run to its end (exit code ${s.code}; it said: ${s.said.at(-1) || 'nothing'})`)
  hold(s.closed >= 19.5, `through the seam: the Chrome did not close when it was asked, for the tool's own 20 s (MEASURED ${secs(s.closed)} s)`, `through the seam: the close did not take the tool's own 20 s (MEASURED ${secs(s.closed)} s), so it is not shown here that the Chrome did not close when it was asked`)
  hold(s.forced.length === 0, "through the seam: the library's forced path was never reached (the stand-in wrote nothing down)", `through the seam: the library's forced path was reached (the stand-in wrote down: ${s.forced.join(' | ')})`)
  hold(!s.out.includes('<will force kill>'), "through the seam: the library's own log does not say <will force kill>", "through the seam: the library's own log says <will force kill>")
  const sentence = s.said.find((l) => l.startsWith('Chrome (process ')) ?? ''
  const start = `Chrome (process ${s.pid}) did not close within 20 s when the tool asked it to, so the tool ended it itself: `
  hold(sentence.startsWith(start), 'through the seam: the tool says that the Chrome did not close within 20 s and that the tool ended it itself, with the number of that Chrome', `through the seam: the tool did not say that the Chrome (process ${s.pid}) did not close within 20 s and that the tool ended it itself (it said of a Chrome: ${sentence || 'nothing'})`)
  const ended = /(\d+) process(?:es)? of that Chrome (?:was|were) ended, looked for again and found gone$/.exec(sentence)
  hold(!!ended, `through the seam: the tool says what it ended after it looked again, and names nothing that it could not end (it said: ${sentence.slice(start.length)})`, `through the seam: the tool did not say that the processes of that Chrome were ended, looked for again and found gone (it said: ${sentence.slice(start.length) || 'nothing'})`)
  await nothingLeft('through the seam, the close')

  // 3. through the seam: the program ends by an error while its Chrome is open
  const e = run('error', { deaf: false, how: 'error', seam: true })
  hold(e.code === 1 && e.pid > 1 && e.out.includes('this program ends by an error while its Chrome is open'), 'through the seam: a Chrome was opened and the program ended by its error, with exit code 1', `through the seam: no Chrome was opened, or the program did not end by its error (exit code ${e.code}; it said: ${e.said.at(-1) || 'nothing'})`)
  hold(e.forced.length === 0, "through the seam, the end by an error: the library's forced path was never reached (the stand-in wrote nothing down)", `through the seam, the end by an error: the library's forced path was reached (the stand-in wrote down: ${e.forced.join(' | ')})`)
  hold(!e.out.includes('<will force kill>'), "through the seam, the end by an error: the library's own log does not say <will force kill>", "through the seam, the end by an error: the library's own log says <will force kill>")
  await nothingLeft('through the seam, the end by an error')

  facts.push(`in the control the library ended its Chrome by its forced path after ${secs(c.closed)} s and the stand-in wrote down "${c.forced.join(' | ')}"`)
  facts.push(`through the seam the tool ended a Chrome that did not close after ${secs(s.closed)} s (${ended ? `${ended[1]} ${ended[1] === '1' ? 'process' : 'processes'}` : 'unknown'}) and a Chrome that was open when the program ended by an error`)
  facts.push('both times the stand-in wrote nothing down, and no process, no profile and no record of that Chrome was left')
} catch (e) {
  hold(false, '', `the check could not run to its end: ${String(e?.message ?? e).split('\n')[0]}`)
} finally {
  if (scratch) {
    try {
      fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
    } catch {}
  }
}
const last = problems.length ? `PROBLEM: the Chrome that does not close: ${problems.join('; ')}` : `the Chrome that does not close: PASS on ${os.platform()}. MEASURED: ${facts.join('; ')}`
say(last)
if (file) {
  try {
    fs.writeFileSync(file, lines.join('\n') + '\n')
  } catch {}
}
console.log(last)
