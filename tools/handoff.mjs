// The render handoff: one word for each step of RENDER-ON-YOUR-PC.md.
//   node tools/handoff.mjs setup | doctor | test | approve | render | check | deliver | upload | clean | status
// Every word prints PASS or FAIL and one sentence as its last line, writes a report file under out/work/handoff, and
// ends with exit code 0 only on PASS. The long words (setup, test, render, check) do their work in a process of their
// own in the background: the line that started it watches for some minutes and then answers RUNNING (exit code 3),
// and the same line run again goes on watching. Nothing is started twice and nothing finished is done again.
// The rules are in tools/lib/handoff.mjs, the work in tools/lib/handoff-work.mjs.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as L from './lib/handoff.mjs'
import * as X from './lib/handoff-machine.mjs'
import * as A from './lib/handoff-approve.mjs'
import { rel } from './lib/paths.mjs'
import { A_BROWSER, A_STARTED, A_TOOL, endRecorded, endRecordedTree, firstLeft, leftAlive, leftSays, otherSays, sweepBrowsers, whoLives } from './lib/handoff-processes.mjs'
import * as Place from './lib/handoff-place.mjs'
// on Windows: a rename that waits for a file another program holds, here and in every node process started from here
import './lib/handoff-win-fs.mjs'

const WIN = process.platform === 'win32'
const SELF = fileURLToPath(import.meta.url)
const H = rel('out', 'work', 'handoff')
const LONG = ['setup', 'test', 'render', 'check', 'upload', L.UPLOAD_TEST_WORD, L.STILL_TEST_WORD]
const WATCH_SECONDS = 510
// the longest a word in the foreground may take before the tool ends it with a last line of its own
const SHORT_SECONDS = 540
const FAST_WATCH_SECONDS = 20
const file = (name) => path.join(H, name)
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
/** A record of the tool. A file that is there and cannot be read at this moment (another process is writing it) is read again for two seconds before the fallback is given. */
const readOr = (f, fallback = null) => {
  for (let i = 0; ; i++) {
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8'))
    } catch (e) {
      if (e?.code === 'ENOENT' || i >= 20) return fallback
      nap(100)
    }
  }
}
/**
 * Writes a record whole, by the tool's own writer of records (tools/lib/handoff-place.mjs): a new file made beside
 * its place under a fresh name, exclusively, and moved onto the place. Order 422, point 2: it is never written in
 * its place, so a second name of the same file keeps its bytes, and where a link, a folder or anything that is not
 * a plain file lies at the place, or on the way to it, nothing is written and the error says what lies there.
 * A place that another program holds for longer than the rename waits is tried twice more, and then it is an error.
 */
const writeJson = (f, v) => {
  for (let i = 0; ; i++) {
    try {
      return Place.putJson(f, v)
    } catch (e) {
      if (i >= 2 || !['EPERM', 'EACCES', 'EBUSY'].includes(e?.code)) throw e
      nap(500)
    }
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const clock = () => new Date().toISOString().slice(11, 19)

/** The last lines of every call: where the files are, each by its whole path, and under them the verdict on one line. */
function end(state, sentence, where = []) {
  for (const l of L.whereLines(where)) console.log(l)
  console.log(L.verdictLine(state, sentence))
  process.exit(L.EXIT[state])
}

// ---------------------------------------------------------------------------------------------------------------------
// What a command says, and its report.

function makeCtx(cmd, T, { background, live = true }) {
  fs.mkdirSync(H, { recursive: true })
  const log = file(`job-${cmd}.log`)
  const lines = []
  // order 422, point 2: the log is added to by its name and never through a link, and a second name of it keeps
  // the bytes it had (Place.addLines). Where a line could not be added, the first reason is kept and the report
  // of the word says it: the error is not swallowed
  let logLost = ''
  const write = (f, text) => {
    try {
      Place.addLines(f, text)
    } catch (e) {
      if (!logLost) logLost = L.whyNotAt(f, e)
    }
  }
  // order 413 b: work in the background writes its lines to a file of its own name until it knows how it ends.
  // Order 419 a: that file is made new and exclusively by this work, after the tool's own old plain file at its
  // place is taken away, and the lines go through the handle of that making and never through the name. Where a
  // link, a folder or anything that is not a plain file lies there, it is in the way: nothing is written there,
  // and the lines are kept in this work until they take their place
  /** @type {number | null} */
  let slot = null
  /** @type {string | null} the file the lines are added to by its name, once they took their place */
  let out = null
  // Order 410, MUST 8: when this work last wrote a line, of its own or of a tool it started. The line that follows
  // the work says it of work that is not watched. What a timer of the work writes is no sign of work (unheard)
  let heard = Date.now()
  if (background) {
    try {
      slot = Place.freshSlot(file(outNow(cmd)))
    } catch (e) {
      write(log, `${clock()} the file of this run's printed lines could not be made at ${file(outNow(cmd))}: ${L.whyNotAt(file(outNow(cmd)), e)}\n`)
    }
  }
  const writeOut = (text) => {
    try {
      if (slot !== null) fs.writeSync(slot, text)
      else if (out) Place.addToPlain(out, text)
    } catch {}
  }
  return {
    cmd,
    T,
    H,
    lines,
    tables: [],
    /** A line the reader sees, and the report holds. */
    say(line) {
      heard = Date.now()
      lines.push(line)
      write(log, `${clock()} ${line}\n`)
      if (background) writeOut(`${line}\n`)
      else if (live) console.log(line)
    },
    /** A line for the log file alone. */
    note(line) {
      heard = Date.now()
      write(log, `${clock()} ${line}\n`)
    },
    /** Order 410, MUST 8: when the work last wrote a line, in ms. */
    heard: () => heard,
    /** A start or an end of a tool: a sign of the work as a line is. */
    sign() {
      heard = Date.now()
    },
    /** What a timer of the work writes (the heartbeat line once a minute, a note of the watch): written, and no sign of work. */
    unheard(write2) {
      const was = heard
      try {
        write2()
      } finally {
        heard = was
      }
    },
    heartbeat: null,
    heartbeatLine: null,
    /** Order 422, point 2: '' where every line for the log was added to it, else the path of the log and why a line could not be added. */
    logLost: () => (logLost ? `${log}: ${logLost}` : ''),
    /**
     * Order 419 a: the file of this run's lines is closed, before it is moved to its place.
     * @returns {boolean} whether this work made that file itself; what else lies at its path is not this run's
     */
    endSlot() {
      if (slot === null) return false
      try {
        fs.closeSync(slot)
      } catch {}
      slot = null
      out = file(outNow(cmd))
      return true
    },
    /** Order 410, MUST 7: from here on the lines of work in the background go to the file of this name. */
    sayInto(name) {
      // order 419 d: with no name, no file holds the lines, and none is written from here on
      out = name ? file(name) : null
    },
    /** What stood after the word on its line: Brandon's words, for approve alone. */
    args: process.argv.slice(3).filter((a) => a !== '--worker'),
  }
}

function gitLine(args) {
  const r = spawnSync('git', args, { cwd: rel(), encoding: 'utf8', windowsHide: true })
  return !r.error && r.status === 0 ? r.stdout.trim() : ''
}

function reportText(cmd, ctx, result, state) {
  const bar = '-'.repeat(100)
  const head = [
    `${L.TITLE}: the render handoff, "${cmd}"`,
    `written    ${new Date().toISOString()}`,
    `clone      ${rel()}`,
    `commit     ${gitLine(['rev-parse', 'HEAD']) || 'not read'}`,
    `tool       node tools/handoff.mjs ${cmd}, Node ${process.version} on ${process.platform} ${process.arch}`,
    ...(ctx.logLost?.() ? [`NO LOG     a line for the log of this word could not be added at ${ctx.logLost()}. What this run wrote for the log alone from then on is not kept`] : []),
    ...(L.anyTestSwitch(ctx.T) ? [`NOTE       this was a run of the tool's own tests (${Object.entries(ctx.T).filter(([, v]) => v).map(([k, v]) => (v === true ? k : `${k}=${v}`)).join(', ')}). It is no run of the film`] : []),
  ]
  if (cmd === 'test' && !result.refused) {
    head.push(...L.plainWordsLines())
    const firstFail = (result.rows ?? []).find((r) => r.pass === false)
    head.unshift(...L.inShortLines({ pass: state === 'PASS', renderer: result.renderer, notReady: result.notReady ?? [], firstFail: firstFail ? `${firstFail.check} is ${firstFail.found}, wanted ${firstFail.wanted}` : String(result.why).split(':')[0], where: result.where ?? [], toSend: result.toSend?.folder ?? '' }), bar)
  }
  const tables = ctx.tables.filter((t) => t.rows.length).flatMap((t) => [bar, `${t.title}:`, L.tableText(t.rows), ...(t.after?.length ? ['', ...t.after] : [])])
  const look = (result.look ?? []).length ? [bar, `TO LOOK AT, ${result.look.length}. It stops nothing here, and the remote team must read it:`, ...result.look.map((l) => `  LOOK  ${l}`)] : []
  const send = L.toSendLines(result.toSend)
  const where = L.whereLines(result.where)
  // order 422, point 3 (the reader's line 62): the report of the clean holds the list of what was removed, whole
  const listed = result.listed?.lines?.length ? [bar, result.listed.title, ...result.listed.lines] : []
  return [...head, bar, ...ctx.lines, ...tables, ...look, ...listed, ...(send.length ? [bar, ...send] : []), ...(where.length ? [bar, 'WHERE THE FILES ARE, each by its whole path:', ...where.map((l) => `  ${l}`)] : []), bar, L.verdictLine(state, result.why), ''].join('\n')
}

/** The report of the whole render, which goes to the Desktop with the files. */
function finalReport(ctx, { machine, mode, checked, files, rows, folder }) {
  const Work = ctx.work
  const bar = '-'.repeat(100)
  const doc = readOr(file('doctor.json'))
  const test = readOr(file('test.json'))
  const hist = Work.renderHistory(H)
  const stamp = Work.readStamp()
  const lines = [
    `${L.TITLE}: the render report`,
    `written    ${new Date().toISOString()}`,
    ...(mode.small ? ["NOTE       this was a small run of the tool's own tests. These files are no film"] : []),
    bar,
    `machine    ${machine.os}${machine.model ? `, ${machine.model}` : ''}`,
    `processor  ${machine.processor.name}, ${machine.processor.cores || '?'} cores, ${machine.processor.threads} threads`,
    `memory     ${L.gb(machine.memoryBytes).toFixed(1)} GB`,
    ...machine.cards.map((c) => `video card ${c.name}${c.driverVersion ? `, driver ${c.driverVersion}` : ''}${c.driverDate ? ` of ${c.driverDate}` : ''}`),
    `drawn on   ${test?.renderer ?? doc?.renderer ?? 'not recorded'}`,
    `browser    ${L.browsersLine(hist.sessions, test?.browser)}`,
    `engine     ${stamp?.engineHash ?? 'not recorded'} at commit ${gitLine(['rev-parse', 'HEAD']) || 'not read'}`,
    `size       ${mode.format.width} x ${mode.format.height}, ${mode.fps} frames a second`,
    bar,
    `the render took ${L.hoursText(hist.seconds)} in ${hist.starts} ${hist.starts === 1 ? 'start' : 'starts'}, with ${hist.stops} ${hist.stops === 1 ? 'stop' : 'stops'} on the way`,
    ...hist.sessions.map((s, i) => `  start ${i + 1}: ${s.start} to ${s.end ?? s.last ?? '?'}, ${s.browser ? `Chrome ${s.browser}, ` : ''}${s.how ?? 'no end recorded'}`),
    `awake      ${hist.awake || 'not recorded'}`,
    ...(test?.projection ? [`projected  ${L.hoursText(test.projection.seconds)} by the short test, with ${test.procs} ${test.procs === 1 ? 'worker' : 'workers'}`] : []),
    bar,
    'the delivered files:',
    L.tableText(rows),
    bar,
    'the check:',
    L.tableText(checked.rows),
    bar,
    `folder     ${folder}`,
    ...files.map((f) => `  ${path.basename(f.file)}  ${(f.bytes / 1e6).toFixed(1)} MB  sha256 ${f.sha256}`),
    '',
  ]
  return lines.join('\n')
}

// ---------------------------------------------------------------------------------------------------------------------
// The commands.

async function runCommand(cmd, ctx) {
  const Work = await import('./lib/handoff-work.mjs')
  ctx.work = Work
  // Order 410, MUST 1 (ruling 2 g): a process on the records that lives on and was left. No word starts work
  // beside it: the line is refused here, before any work, with the number of each such process and why it was
  // left. Work in the background has asked at its start, when it ended what was left behind (`leftAtStart`); a
  // word in the line itself reads the records, and sends nothing
  const beside = besideLeft(ctx)
  if (beside) return beside
  if (cmd === 'setup') return Work.setup(ctx)
  // the packages are needed from here on
  // the word of the tool's own tests sends stand-ins it makes itself and needs no package
  if (cmd === L.UPLOAD_TEST_WORD) return (await import('./lib/handoff-upload.mjs')).uploadTest(ctx)
  // the word of the tool's own tests for work that stands still starts a stand-in and needs no package either
  if (cmd === L.STILL_TEST_WORD) return Work.stillTest(ctx)
  // order 410, MUST 7: this answer comes before any work, so it is a refusal: the records, the report and the lines
  // of this word's last run to its end stay as they were. The status never reads it in place of that run (`for`)
  if (!fs.existsSync(rel('node_modules', 'playwright-core')) && cmd !== 'doctor' && cmd !== 'clean') return { pass: false, refused: true, for: 'packages', why: 'the packages are not installed yet. Run this line first: node tools/handoff.mjs setup' }
  if (cmd === 'doctor') return Work.doctor(ctx)
  if (cmd === 'test') return Work.shortTest(ctx)
  if (cmd === 'approve') return Work.approve(ctx)
  if (cmd === 'render') return Work.fullRender(ctx)
  if (cmd === 'check') return Work.check(ctx)
  if (cmd === 'deliver') {
    // the Desktop's own drive is looked at before the first of the four files is written there
    const room = Work.desktopRoom(ctx)
    if (room) return { pass: false, why: room, refused: true }
    return Work.deliver(ctx, (facts) => finalReport(ctx, facts))
  }
  if (cmd === 'upload') return (await import('./lib/handoff-upload.mjs')).upload(ctx)
  if (cmd === 'clean') return Work.clean(ctx, (await import('./lib/handoff-upload.mjs')).recordsZip)
  throw new Error(`${cmd} is no word of this tool`)
}

/**
 * Order 410, MUST 1 (ruling 2 g): the refusal of a line while a process on the records lives on and was left, or
 * null. The status never reads it in place of a run of the word (`for`).
 */
function besideLeft(ctx) {
  const left = ctx.leftAtStart ?? leftAlive(ctx.H ?? H, readOr(path.join(ctx.H ?? H, 'children.json'), []))
  return left.length ? { pass: false, refused: true, for: 'left', why: L.leftSaysStop(left) } : null
}

/**
 * Order 373, MUST 2: the short test, the render, the check and the delivery say in the record of how they ended
 * which opening pack they ended with (the sha256 of its two files): the one the word itself names, else the one the
 * stamp of this clone names. A word that ended with another pack than the stamp names later has not passed.
 */
function packOf(cmd, result = /** @type {any} */ ({})) {
  if (!L.PACKED.includes(cmd)) return {}
  const pack = result?.pack ?? readOr(rel('render', 'STAMP.json'))?.opening?.files ?? null
  return pack ? { pack } : {}
}

const KEPT = { doctor: 'doctor.json', test: 'test.json', check: 'check.json', deliver: 'deliver.json', upload: 'upload.json' }
/**
 * Order 392, the rule: a line that is refused leaves every record, report and file of a line that ran to its end as
 * it was, byte for byte. What the refusal has to say goes into files of its own name beside them: its report into
 * report-<word>-refused.txt and its record into refused.json. Nothing reads those as if they were the others: the yes
 * for the render names report-test.txt alone, and the status reads refused.json as refusals (lastSaid).
 * Order 410, MUST 7, and order 413 b: the lines a word wrote in the background are such a file too. job-<word>.out
 * holds the lines of the last run of the word that was not refused. A run writes its lines to a file of its own
 * name (job-<word>-now.out), so that job-<word>.out is not emptied and not moved before the run knows that it is
 * not refused. A run that is not refused puts its file in the place of job-<word>.out when it ends or is stopped;
 * a refusal puts its file under job-<word>-refused.out, and job-<word>.out is not touched.
 * The log (job-<word>.log) is one running file of every start and is only ever added to.
 */
export const refusedReport = (cmd) => `report-${cmd}-refused.txt`
export const REFUSED = 'refused.json'
export const refusedOut = (cmd) => `job-${cmd}-refused.out`
const outName = (cmd) => `job-${cmd}.out`
/** Order 422, point 2: where the lines of an earlier run that was not refused lie when job-<word>.out could not take them. */
export const earlierOut = (cmd) => `job-${cmd}-earlier.out`
export const outNow = (cmd) => `job-${cmd}-now.out`

/** How many lines of a list of the report are printed on the screen; the report itself holds them all. */
const LISTED_ON_SCREEN = 40

/** Runs a command to its end and writes its report and its record. The folder of the records is the tool's own, or the one a test of the tool hands in. */
export async function carryOut(cmd, ctx) {
  const file = (name) => path.join(ctx.H ?? H, name)
  let result
  // how each word last ended here is kept in one record, read before the work: the clean word deletes what it does not know
  const endedBefore = readOr(file('ended.json'), {})
  try {
    // order 422, point 2 (the reader's line 65): the folders that the render fills are taken for the tool where
    // nothing lies at their places, before any tool is started that makes them
    Place.takeGrounds(ctx.H ?? H)
    result = await runCommand(cmd, ctx)
  } catch (e) {
    ctx.note(String(e?.stack ?? e))
    // order 422, point 2: a place of the tool that is in the way is no fault of the tool. The word says which
    // path it is and what lies there, and that it was not followed, written, emptied or removed
    result = Place.isInTheWay(e) ? { pass: false, why: L.placeStopSays(e) } : { pass: false, why: `the tool itself stopped on an error, which is a fault of the tool and not of this machine: ${String(e?.message ?? e).split('\n')[0]}`, error: String(e?.stack ?? e) }
  }
  const state = result.pass ? 'PASS' : 'FAIL'
  const refused = !result.pass && !!result.refused
  // order 413 b: the printed lines of work in the background take their place before the report is written, so
  // that the sentence, the report and the records say with the same words where they lie if they could not be kept
  try {
    ctx.linesEnd?.(result, refused)
  } catch (e) {
    ctx.note(`the printed lines of this run: ${String(e?.stack ?? e)}`)
  }
  const reportFile = file(refused ? refusedReport(cmd) : `report-${cmd}.txt`)
  if (result.rows?.length && !ctx.tables.some((t) => t.rows === result.rows)) ctx.tables.push({ title: `the checks of "${cmd}"`, rows: result.rows, after: result.after })
  if (KEPT[cmd] && !result.refused) {
    const { rows, ...rest } = result
    writeJson(file(KEPT[cmd]), { ...rest, ...(cmd === 'check' || cmd === 'deliver' || cmd === 'upload' ? { rows } : {}), command: cmd })
  }
  // A short test that failed: what the remote team needs to rule on it goes into one folder, the report names the
  // folder and is put into it last. A test that passed takes the folder of an earlier failed test away.
  if (cmd === 'test' && !result.refused) {
    try {
      if (result.pass) ctx.work?.dropFailedTest(ctx, result)
      else result.toSend = ctx.work?.keepFailedTest(ctx, result) ?? null
    } catch (e) {
      ctx.note(`the folder of a failed test: ${String(e?.stack ?? e)}`)
    }
  }
  // where the files are, each by its whole path: the report first, then what the word itself names
  const where = [{ label: 'THE REPORT', path: reportFile }, ...(result.where ?? []), ...(cmd === 'deliver' && result.folder ? [{ label: 'THE DELIVERED FILES', path: result.folder }] : []), ...(result.toSend ? [{ label: 'THE FOLDER TO SEND', path: result.toSend.folder }] : [])]
  result.where = where
  const text = reportText(cmd, ctx, result, state)
  // order 422, point 2: a report is put at its place whole, as a new file, and never through a link or in its place
  Place.putFile(reportFile, text)
  // a long list stands whole in the report. On the screen its first lines stand, and a line that says where the rest is
  let shown = text
  if (result.listed?.lines?.length > LISTED_ON_SCREEN) {
    const whole = result.listed.lines.join('\n')
    const head = [...result.listed.lines.slice(0, LISTED_ON_SCREEN), `  and ${result.listed.lines.length - LISTED_ON_SCREEN} more lines of this list, which stand in the report: ${reportFile}`].join('\n')
    if (text.split(whole).length === 2) shown = text.replace(whole, () => head)
  }
  if (result.toSend) {
    try {
      if (ctx.work?.writeFailedTestReport) ctx.work.writeFailedTestReport(ctx, result.toSend.folder, text)
      else fs.copyFileSync(reportFile, path.join(result.toSend.folder, `report-${cmd}.txt`))
    } catch (e) {
      ctx.note(`the report could not be put into ${result.toSend.folder}: ${e.message}`)
    }
  }
  let engine = ''
  try {
    engine = (await import('./lib/hashes.mjs')).engineHash()
  } catch {}
  const entry = { state, why: String(result.why).replace(/\s+/g, ' ').trim(), time: new Date().toISOString(), engineHash: engine, ...packOf(cmd, result) }
  // a refusal is recorded beside the record of how the word last ran to its end, and that record stays as it was
  if (refused) writeJson(file(REFUSED), { ...readOr(file(REFUSED), {}), [cmd]: { ...entry, refused: true, ...(result.for ? { for: result.for } : {}) } })
  else writeJson(file('ended.json'), { ...endedBefore, [cmd]: { ...entry, ...(result.refused ? { refused: true } : {}) } })
  // order 422 (the reader's line 65, three): the record of the delivery that passed before, kept aside, is taken
  // away only here, after the PASS of this delivery is recorded
  if (cmd === 'deliver' && result.pass) ctx.work?.dropPassedBefore?.(ctx)
  return { state, why: result.why, text, shown, where, report: reportFile, refused }
}

function printReport(cmd, text, report = file(`report-${cmd}.txt`)) {
  console.log('')
  console.log(`===== REPORT: ${report} =====`)
  console.log(text.trimEnd().split('\n').slice(0, -1).join('\n'))
  console.log('===== END OF REPORT =====')
}

// ---------------------------------------------------------------------------------------------------------------------
// The work in the background.

const jobFile = () => file('job.json')
const seenFile = () => file('job-seen.json')
const beatFile = () => file('heartbeat.json')

/**
 * Ends only the verified tools and browsers a stopped handoff left behind. Order 430 c: the end goes only to a
 * process that is shown to be the one of its record, and each is looked at until it is gone. Only what was found
 * gone is said as ended. A record goes when its process is gone. A process that lives and is left keeps its
 * record, and its number is said with why; a process under the number of a record that is shown not to be the
 * record's is said with its number before the record goes.
 * Order 410, MUST 1 (ruling 2 g): a tool on record is ended with all that it started: what hangs under it is read
 * while it lives, and each of them is ended by its number and its start as the tool itself is. One of them that
 * cannot be shown to be the tool's, or that lives on after the end, is left, named with its number and why, and
 * put on the record of the started tools with the number of the tool it hung under.
 * @returns {string[]} what was left: each process with its number and why
 */
function sweepLeftovers(ctx) {
  const kids = readOr(file('children.json'), [])
  const left = []
  const browsers = sweepBrowsers(ctx.H, { say: (sentence) => ctx.say(sentence) })
  for (const r of browsers.left) left.push(leftSays(A_BROWSER, r))
  // order 410, MUST 1 (ruling 2 g): the tool of a record is ended with all that it started, each one by its number
  // and its start. A browser on record that the sweep above left alone is not ended as a process under a tool
  const spare = browsers.left.map((r) => r.pid)
  let ended = 0
  let under = 0
  const keep = []
  if (Array.isArray(kids)) {
    for (const child of kids) {
      // a record that names the tool it hung under (`of`) is of a process that was left at a sweep before
      const what = child?.of ? A_STARTED : A_TOOL
      const tree = endRecordedTree(child, { spare })
      const r = tree.root
      if (r.is === 'ended') child?.of ? under++ : ended++
      else if (r.is === 'other') ctx.say(otherSays(what, r))
      else if (r.is === 'left') {
        // the time at which it was left first stays (firstLeft)
        keep.push({ pid: child.pid, started: child.started ?? null, ...(child.of ? { of: child.of } : {}), left: { why: r.why, time: firstLeft(child) } })
        left.push(leftSays(what, r))
        ctx.say(leftSays(what, r))
      }
      under += tree.ended.length
      for (const u of tree.left) {
        keep.push({ pid: u.pid, started: u.started, of: child.of ?? child.pid, left: { why: u.why, time: new Date().toISOString() } })
        left.push(leftSays(A_STARTED, u))
        ctx.say(leftSays(A_STARTED, u))
      }
    }
  }
  try {
    // order 422, point 2: the record alone is taken away, by its name. What is not a plain file there is left.
    // Order 430 c: it is taken away only where no process on it lives; else it is made new with what was left
    if (keep.length) Place.putFile(file('children.json'), JSON.stringify(keep))
    else Place.takeAway(file('children.json'))
  } catch (e) {
    ctx.note(`the record of the started tools could not be ${keep.length ? 'written' : 'taken away'} at ${file('children.json')}: ${L.whyNotAt(file('children.json'), e)}`)
  }
  // the sentence of the count stays as it was, and names what hung under the tools only where some of it was ended
  if (ended || under || browsers.ended.length) ctx.say(`MEASURED: ended ${ended} recorded ${ended === 1 ? 'tool' : 'tools'} and ${browsers.ended.length} recorded ${browsers.ended.length === 1 ? 'browser' : 'browsers'} left by the handoff${under ? `, and ${under} ${under === 1 ? 'process' : 'processes'} that a recorded tool had started` : ''}`)
  return left
}

/** Order 430 c: who lives under the number of the record of the work, by its number and its start. */
const jobWho = (job) => whoLives({ pid: job?.pid, started: job?.processStart ?? null })
/** A process lives under the number, and it is the work's own or cannot be shown not to be. */
const livesAs = (who) => who.is === 'same' || who.is === 'unshown'
/** What the line and the status say of work whose process lives, gives no sign and is left. */
const jobLeftSays = (job, minutes, pid, why) => `the last "${job.cmd}" gave no sign of life for ${minutes} min. Process ${pid} lives under the number of its record and is left alone: ${why}. Nothing is started beside it. Stop and report`

async function worker(cmd, T) {
  const id = process.env.HANDOFF_JOB || `${cmd}-${Date.now().toString(36)}`
  // the start time of this process stands beside its number, so that a later call ends this process and no other
  // the stops in a row that the line counted before this start are carried in the record of the work
  const asked = readOr(jobFile())
  const carried = asked?.id === id && asked.stops ? { stops: asked.stops, doneBefore: asked.doneBefore ?? null } : {}
  // order 422, point 2: so is the name of the folder that holds what this process writes to its standard streams
  if (asked?.id === id && streamsOf(asked).length) carried.streams = streamsOf(asked)
  const job = { id, cmd, state: 'running', pid: process.pid, processStart: X.processStart?.(process.pid) ?? null, started: new Date().toISOString(), out: outNow(cmd), ...carried }
  writeJson(jobFile(), job)
  const ctx = makeCtx(cmd, T, { background: true })
  // order 413 b: once the work knows how it ends its lines take their place, and the record names the file that
  // holds them where it is not job-<word>.out. A refusal whose lines could not be kept says so in its sentence
  ctx.linesEnd = (result, refused) => {
    const own = readOr(jobFile())
    if (own?.id && own.id !== id) return
    const settled = settleLines(cmd, ctx, refused)
    if (settled.out) job.out = settled.out
    else delete job.out
    // order 419 d: where no file holds the lines of this run, the record says so in words and names no file
    if (settled.lines) job.lines = settled.lines
    else delete job.lines
    if (settled.said) result.why = `${String(result.why).trimEnd()} (${settled.said})`
    writeJson(jobFile(), job)
  }
  ctx.note(`===== ${cmd} started, process ${process.pid}, job ${id} =====`)
  // Order 396: a tool this work started that has stood still for the stated time is ended here, by the work itself,
  // and the stop is said like every other stop. What counts as moving is written in tools/lib/handoff.mjs.
  // Order 410, MUST 5: the lines are kept by tool. A start opens an empty list under the tool's number, an end drops
  // it: the stop names the tool that stood still and its own last line, and never the line of a tool that had ended
  // Order 410, MUST 3: for each tool at work the longest time in which nothing moved is kept (`quiet`, from `since`
  // on), and where the tool ends well it is kept under the tool's kind: the longest silence of healthy work
  // Order 410, MUST 8: `loose` holds the tools at work that are not watched, each by its number and its name
  /** @type {{ tools: Map<number, { name: string, kind: string, last: string, noMove: boolean, tail: string[], since: number, quiet: number }>, loose: Map<number, string>, silences: Map<string, { tool: string, seconds: number, starts: number }>, moved: number, looked: number, printed: number, print: string, over: boolean }} */
  const still = { tools: new Map(), loose: new Map(), silences: new Map(), moved: Date.now(), looked: Date.now(), printed: 0, print: '', over: false }
  /** The seconds after which watched work that has not moved is ended, as this work knows them now. */
  const limitNow = () => L.stillSeconds({ short: T.still, frameSeconds: ctx.frameSeconds ?? 0, silenceSeconds: ctx.silenceSeconds ?? 0 })
  const beat = () => {
    // The record of the work names one start. When it names another by now, a later line has taken the work over:
    // this start ends itself, so that two never draw side by side and the record is never written by the older one.
    const onRecord = readOr(jobFile())
    if (onRecord?.id && onRecord.id !== id) {
      ctx.note(`===== ${cmd} of job ${id} ends itself: the record of the work names another start by now (${onRecord.id}) =====`)
      process.exit(0)
    }
    let more = {}
    try {
      more = ctx.heartbeat?.() ?? {}
    } catch {}
    // Order 410, MUST 8: the heartbeat says what this work knows of itself now: the tool at work, whether the watch
    // watches it, since when it has not moved (or, of work that is not watched, has written no line), and the
    // time after which watched work is ended. The line that follows the work says no more than this
    const at = L.atWork({ watched: [...still.tools.values()].map((t) => t.name), unwatched: [...still.loose.values()], moved: still.moved, heard: ctx.heard(), limitSeconds: limitNow() })
    try {
      writeJson(beatFile(), { time: new Date().toISOString(), id, cmd, pid: process.pid, ...at, ...more })
    } catch (e) {
      ctx.unheard(() => ctx.note(`the heartbeat file could not be written this time: ${e.message}`))
    }
  }
  beat()
  const ticking = setInterval(beat, 20000)
  const saying = setInterval(() => {
    try {
      // the line of a timer: no sign of work
      if (ctx.heartbeatLine) ctx.unheard(() => ctx.say(ctx.heartbeatLine()))
    } catch {}
  }, 60000)
  process.on('uncaughtException', (e) => ctx.note(`uncaught: ${e?.stack ?? e}`))
  process.on('unhandledRejection', (e) => ctx.note(`unhandled: ${e?.stack ?? e}`))
  // order 410, MUST 1 (ruling 2 g): what the sweep left alive is kept, and the word is refused before any work
  if (cmd !== 'setup') ctx.leftAtStart = sweepLeftovers(ctx)
  // order 410, MUST 2: the print is taken of the folders in which the watched tools write, and of nothing else
  const workFolders = L.workFolders(rel(), H)
  const every = Math.min(20000, Math.max(200, Math.round((L.stillSeconds({ short: T.still }) * 1000) / 20)))
  // a move: the silence it ends is counted for every tool at work, as the watch saw it (a file that appeared is
  // seen at the next look at the folders, so the silence is never counted shorter than the watch would hold it)
  const move = (now = Date.now()) => {
    for (const t of still.tools.values()) t.quiet = L.silenceAtMove({ now, moved: still.moved, looked: still.looked, every, since: t.since, quiet: t.quiet })
    still.moved = now
  }
  ctx.watch = {
    started: (pid, name = '', kind = '') => {
      const now = Date.now()
      move(now)
      still.tools.set(pid, { name, kind: kind || name, last: '', noMove: false, tail: [], since: now, quiet: 0 })
      // order 410, MUST 8: the heartbeat names the tool at work from its start on, and not only at the next tick
      beat()
    },
    said: (line, pid) => {
      const tool = still.tools.get(pid)
      // order 410, MUST 2: a line that tells of no work is kept as the tool's last line, and is no move
      const moves = L.movingLine(line)
      if (tool) {
        tool.last = line
        tool.noMove = !moves
        tool.tail.push(line)
        if (tool.tail.length > 11) tool.tail.shift()
      }
      if (moves) move()
    },
    ended: (pid, code = null) => {
      move()
      const tool = still.tools.get(pid)
      // only a tool that ended well gives a measure: a tool that failed or was ended says nothing of healthy work
      if (tool && code === 0) {
        const kept = still.silences.get(tool.kind) ?? { tool: tool.kind, seconds: 0, starts: 0 }
        still.silences.set(tool.kind, { tool: tool.kind, seconds: Math.max(kept.seconds, tool.quiet / 1000), starts: kept.starts + 1 })
      }
      still.tools.delete(pid)
      if (tool && !still.over) beat()
    },
    // order 410, MUST 3: what the short test writes into its record and its report
    silences: () => [...still.silences.values()].map((s) => ({ ...s })),
    // Order 410, MUST 8: a tool that is not watched tells of its start and of its end, so that the heartbeat names
    // it for as long as it is at work. No time ends it, and nothing of it counts as a move of watched work
    unwatched: (pid, name = '', atWork = true) => {
      const was = still.loose.has(pid)
      if (atWork) still.loose.set(pid, name)
      else still.loose.delete(pid)
      ctx.sign()
      if (was !== atWork && !still.over) beat()
    },
  }
  const stoodStill = async (quiet) => {
    still.over = true
    // what the ended tool says from here on is not the word's end: the work ends itself with the stop
    ctx.stood = true
    const seconds = Math.round(quiet / 1000)
    beat()
    clearInterval(ticking)
    clearInterval(saying)
    clearInterval(watching)
    ctx.note(`===== ${cmd} stood still: nothing moved for ${seconds} s =====`)
    // the road that ends what stopped work left behind: the tools on record and the browsers recorded with this
    // clone's own profile, each by its number and its start, and nothing else on the machine. Order 430 c: the
    // stop says that they were ended only after each was looked at and found gone, and names what was left
    // order 410, MUST 5: every tool that is at work now stood still, since nothing moved; each with its own lines
    const stood = [...still.tools.values()].map((t) => ({ name: t.name, last: t.last, noMove: t.noMove, tail: [...t.tail] }))
    const left = sweepLeftovers(ctx)
    const stop = await stopRecord(cmd, job, 'still', { seconds, stood, reportFirst: true, left, said: ctx.lines, lying: ctx.framesLying ?? null })
    ctx.note(`===== ${cmd} ended: stopped by the tool itself (${stop.why}) =====`)
    process.exit(0)
  }
  const watching = setInterval(() => {
    const now = Date.now()
    if (still.over) return
    if (!still.tools.size) {
      // nothing started is at work: nothing is watched
      still.moved = now
      still.looked = now
      return
    }
    // a frame that appeared on disk, a file of the work that grew: looked at when the tool wrote no line of late
    if (now - still.moved >= every && now - still.printed >= Math.min(60000, every * 2)) {
      still.printed = now
      const print = X.workPrint(workFolders)
      if (print !== still.print) {
        still.print = print
        move(now)
      }
    }
    const step = L.stillStep({ now, looked: still.looked, moved: still.moved, every, limitSeconds: limitNow() })
    still.looked = now
    still.moved = step.moved
    if (step.slept) ctx.unheard(() => ctx.note(`the watch for work that stands still looked later than it was due (the machine slept or was held): the silence is counted from now`))
    if (step.still) stoodStill(step.still).catch((e) => ctx.note(`the stop of work that stood still: ${e?.stack ?? e}`))
  }, every)
  const done = await carryOut(cmd, ctx)
  clearInterval(ticking)
  clearInterval(saying)
  clearInterval(watching)
  beat()
  const ownRecord = readOr(jobFile())
  // order 410, MUST 7, and order 413 b: the record names the file of this run's lines where it is not job-<word>.out
  if (!ownRecord?.id || ownRecord.id === id) writeJson(jobFile(), { ...job, state: 'done', verdict: done.state, why: done.why, where: done.where, ended: new Date().toISOString(), ...(done.refused ? { refused: true } : {}) })
  else ctx.note(`the record of the work names another start by now (${ownRecord.id}); this one leaves it alone`)
  ctx.note(`===== ${cmd} ended: ${done.state} =====`)
  process.exit(0)
}

/**
 * Order 422, point 2: what the work in the background writes to its standard streams (what Node itself says when
 * the work cannot start or breaks) is written by the system, or on Windows by the program that starts the work, and
 * not by this tool. So it does not go to a name that may hold anything: every start makes a folder new, under a
 * name that nothing has (job-<word>-streams.<12 random hex digits>, in out/work/handoff), and the streams are
 * written to stdout.txt and stderr.txt in it. The record of the work names the folder (`streams`, the one of this
 * start first). The folders of the starts before are removed at the next start, and only what the record names and
 * the tool can tell to be its own: a real folder of that name that holds nothing but those two plain files.
 */
const STREAMS = /^job-[a-z0-9-]+-streams\.[0-9a-f]{12}$/
const STREAM_FILES = ['stdout.txt', 'stderr.txt']
const streamsOf = (job) => (Array.isArray(job?.streams) ? job.streams.filter((n) => typeof n === 'string' && STREAMS.test(n)) : [])

/**
 * Removes the folders of streams that a record names. A name where no real folder lies is forgotten. A folder that
 * holds anything but the two files of the streams, each a plain file, is left whole and forgotten: something in it
 * is not the tool's. A folder that could not be removed at this moment is kept in the list for the next start.
 * @returns {string[]} the names that are still to be removed
 */
function sweepStreams(names) {
  const left = []
  for (const name of names) {
    const dir = file(name)
    try {
      if (Place.whatLies(dir) === 'nothing') Place.forgetTree(H, dir)
      if (Place.whatLies(dir) !== 'folder') continue
      const inside = fs.readdirSync(dir)
      if (inside.some((n) => !STREAM_FILES.includes(n) || Place.whatLies(path.join(dir, n)) !== 'file')) continue
      for (const n of inside) fs.rmSync(path.join(dir, n))
      fs.rmdirSync(dir)
      Place.forgetTree(H, dir)
    } catch {
      left.push(name)
    }
  }
  return left
}

/** The last lines that the work of this word wrote as errors: read from the folder its record names, and only from a plain file in a real folder. */
function wroteOf(cmd, most) {
  const job = readOr(jobFile())
  const name = job?.cmd === cmd ? streamsOf(job)[0] : null
  if (!name || Place.whatLies(file(name)) !== 'folder' || Place.whatLies(path.join(file(name), 'stderr.txt')) !== 'file') return []
  return tailOf(path.join(name, 'stderr.txt'), most)
}

function startWorker(cmd, carried = {}) {
  const id = `${cmd}-${Date.now().toString(36)}`
  fs.mkdirSync(H, { recursive: true })
  // order 413 b: job-<word>.out, the lines of the last run that was not refused, is not emptied and not moved here.
  // This run writes to a file of its own name, and what an earlier run left under that name is settled first
  // Order 419 a: the file of this run's lines is not made here. The work makes it itself, new and exclusively, so
  // that nothing is written through a link and no file is emptied in its place
  leftLines(cmd)
  // order 422, point 2: the folder of this start's streams is made new, under a name that nothing has. Where
  // anything lies at that name by now, the start fails and nothing is written there
  const older = sweepStreams(streamsOf(readOr(jobFile())))
  const streams = `job-${cmd}-streams.${crypto.randomBytes(6).toString('hex')}`
  // the record of the tool's trees names the folder before it is made, so that the clean knows it as the tool's
  Place.claimTree(H, file(streams))
  fs.mkdirSync(file(streams))
  writeJson(jobFile(), { id, cmd, state: 'starting', pid: null, started: new Date().toISOString(), out: outNow(cmd), streams: [streams, ...older], ...carried })
  Place.takeAway(seenFile())
  process.env.HANDOFF_JOB = id
  const stream = (n) => path.join(file(streams), n)
  if (WIN) {
    // A process of its own with a hidden console of its own: the tools it starts open no windows, and ending the
    // terminal that started it does not end it.
    const q = (s) => `'${String(s).replace(/'/g, "''")}'`
    X.powershellStart(`Start-Process -FilePath ${q(process.execPath)} -ArgumentList ${q(`"${SELF}" ${cmd} --worker`)} -WorkingDirectory ${q(rel())} -WindowStyle Hidden -RedirectStandardOutput ${q(stream('stdout.txt'))} -RedirectStandardError ${q(stream('stderr.txt'))} | Out-Null`)
  } else {
    // made exclusively, in the folder that was made new above: no file is emptied and no link is followed
    const err = fs.openSync(stream('stderr.txt'), 'wx')
    const child = spawn(process.execPath, [SELF, cmd, '--worker'], { cwd: rel(), detached: true, stdio: ['ignore', 'ignore', err], env: process.env })
    child.unref()
    fs.closeSync(err)
  }
  return id
}

const isFile = (f) => {
  try {
    return fs.lstatSync(f).isFile()
  } catch {
    return false
  }
}

/**
 * Order 419 d: what the record of the work (job.json) says under `lines` where no file holds the printed lines of
 * a run. The record then has no `out`: it names a file only where that file was read back and holds the lines.
 */
export const NO_LINES = 'this run printed no line of its own'
export const REPORT_ALONE = 'the printed lines of this run stand in its report alone'
export const NO_FILE = 'no file holds the printed lines of this run'

const hasLines = (f) => {
  try {
    return fs.lstatSync(f).isFile() && fs.statSync(f).size > 0
  } catch {
    return false
  }
}

/**
 * Order 413 b: what becomes of the lines of work in the background when it knows how it ends. Until then they lie
 * in job-<word>-now.out, and job-<word>.out holds the lines of the last run that was not refused, untouched.
 * - A run that is not refused puts its lines in the place of job-<word>.out.
 * - A refusal puts its lines under job-<word>-refused.out. job-<word>.out keeps the bytes it had.
 * The file is moved; where it cannot be moved, the lines are written there from what the run said (ctx.lines holds
 * the same lines). Where that fails too, a folder at the path, a file another program holds, a full disk, the lines
 * stay where they are, the record of the work names that file, and for a refusal the words for the FAIL sentence
 * say which path could not be used and where the lines lie.
 * @returns {{ out: string, said: string, lines?: string }} `out`: the name of the file that holds this run's lines
 *   where it is not job-<word>.out, else ''; `said`: words for the end of the sentence, else ''; `lines`: where no
 *   file holds the lines of this run, the words that say so in the record of the work (order 419 d)
 */
function settleLines(cmd, ctx, refused) {
  const now = file(outNow(cmd))
  const target = file(refused ? refusedOut(cmd) : outName(cmd))
  // order 419 a: only a file that this work made itself is moved. Where a link, a folder or anything that is not a
  // plain file lies at the place of the lines, it is in the way: it is not followed, not written and not removed.
  // A plain file there is replaced by a new one (a move, or a file made new beside the place and moved onto it),
  // never emptied and written in its place, so a second name of the same file keeps its bytes
  const wrote = ctx.endSlot() && isFile(now)
  let why = ''
  try {
    if (!wrote) throw new Error('the file of this run is not there')
    Place.moveOnto(now, target)
  } catch {
    try {
      Place.putFile(target, ctx.lines.length ? `${ctx.lines.join('\n')}\n` : '')
      if (wrote) fs.rmSync(now, { force: true })
    } catch (e) {
      why = L.whyNotAt(target, e)
    }
  }
  if (!why) {
    ctx.sayInto(refused ? refusedOut(cmd) : outName(cmd))
    if (!refused) earlierGone(cmd)
    return { out: refused ? refusedOut(cmd) : '', said: '' }
  }
  ctx.note(`the printed lines of this run could not be put at ${target}: ${why}`)
  // Order 419 d: the file of this run is named as the place of its lines, in the sentence and in the record of the
  // work, only after it was read back and holds them. Where it does not hold them they are written there once
  // more, as a new file, and read back. Where that cannot be done they stand in the report alone, and the record
  // says that in words and names no file: no folder, no link, no empty file. A run that printed no line names no
  // file either, and the empty file that this work made for its lines is taken away. In each case the record
  // keeps a line of a later look from reading the lines of an earlier run as the lines of this one (outOf)
  const text = ctx.lines.length ? `${ctx.lines.join('\n')}\n` : ''
  const head = `The printed lines of this refusal could not be kept at ${target}: ${why}. `
  const holds = () => {
    try {
      return isFile(now) && fs.readFileSync(now, 'utf8') === text
    } catch {
      return false
    }
  }
  if (!text && wrote) {
    try {
      fs.rmSync(now, { force: true })
    } catch {}
    ctx.sayInto('')
    return { out: '', lines: NO_LINES, said: refused ? `${head}The refusal printed no line of its own before this sentence, so no file is named for them` : '' }
  }
  let kept = false
  if (text) {
    kept = wrote && holds()
    if (!kept) {
      try {
        Place.putFile(now, text)
        kept = holds()
      } catch {}
    }
  }
  if (!kept) {
    ctx.sayInto('')
    return { out: '', lines: REPORT_ALONE, said: refused ? `${head}They could not be written to ${now} either, and stand in the report alone` : '' }
  }
  // lines that are said from here on are added to the file that the record names
  ctx.sayInto(outNow(cmd))
  return { out: outNow(cmd), said: refused ? `${head}They lie in ${now} until this word is run again, and in the report` : '' }
}

/**
 * Order 413 b: the lines of work that was stopped, which never came to its own end, take the place of
 * job-<word>.out here: a stop is no refusal. Where the file cannot be moved, the record goes on naming it.
 * @returns {string} the name of the file that holds the lines of the stopped work, or '' where no file holds any
 */
function stoppedLines(cmd, job) {
  if (job?.cmd === cmd && !job.out && typeof job.lines === 'string' && job.lines) return ''
  if (job?.cmd !== cmd || job.out !== outNow(cmd)) return typeof job?.out === 'string' && job.out ? job.out : outName(cmd)
  // work that said nothing before it was stopped takes the place of no earlier lines. Order 419 d: and the record
  // names no file then. What lies at job-<word>-now.out holds no line of this run: it is an empty file, or it is
  // nothing, or it is a folder or a link that was in the way when the work started
  if (!hasLines(file(outNow(cmd)))) return ''
  try {
    // order 419 a: a link, a folder or anything that is not a plain file at job-<word>.out is in the way
    Place.moveOnto(file(outNow(cmd)), file(outName(cmd)))
    earlierGone(cmd)
    return outName(cmd)
  } catch {
    return outNow(cmd)
  }
}

/**
 * Order 413 b: a file of an earlier run that still lies under job-<word>-now.out when the word is started again.
 * It is there only where its lines could not be put in their place when that run ended. The lines of a refusal are
 * removed (its sentence said where they lay until now); the lines of a run that was not refused are tried once more.
 * Order 422, point 2: the lines of a run that was not refused are not removed before they lie safe under another
 * name. They are moved onto job-<word>.out, and where that place is in the way, onto job-<word>-earlier.out. Where
 * they can be put at neither, nothing is started: the error says both paths, why, and where the lines still lie.
 */
function leftLines(cmd) {
  const now = file(outNow(cmd))
  if (!isFile(now)) return
  const job = readOr(jobFile())
  if (job?.cmd === cmd && job.out === outNow(cmd) && job.refused !== true && hasLines(now)) {
    /** @type {{ at: string, why: string, inTheWay: string | null }[]} */
    const tried = []
    for (const name of [outName(cmd), earlierOut(cmd)]) {
      const to = file(name)
      try {
        Place.moveOnto(now, to)
        tried.length = 0
        break
      } catch (e) {
        tried.push({ at: to, why: L.whyNotAt(to, e), inTheWay: Place.placeWhy(to)?.path ?? null })
      }
    }
    if (tried.length) throw Object.assign(new Error(L.leftLinesSay(cmd, now, tried, SAME_LINE(cmd))), { leftLines: true })
  }
  // order 419 a: asked again, for a second name of the file at job-<word>.out is still there after the move (the
  // system moves nothing then). Its name alone is taken away, and the file keeps its bytes under its other name
  try {
    if (isFile(now)) fs.rmSync(now, { force: true })
  } catch {}
}

/**
 * Order 422, point 2: once the lines of a later run lie at job-<word>.out, the lines of an earlier run that were
 * kept under job-<word>-earlier.out are older than those and are taken away, by their name alone and only where a
 * plain file lies there. A link, a folder or anything else at that path is left as it lies.
 */
function earlierGone(cmd) {
  try {
    Place.takeAway(file(earlierOut(cmd)))
  } catch {}
}

/** The file that holds the lines of the work in the background of this word: the one its record names, else job-<word>.out. */
function outOf(cmd) {
  const job = readOr(jobFile())
  // order 419 d: where the record says in words that no file holds the lines of this run, no file is read ('')
  if (job?.cmd === cmd && !job.out && typeof job.lines === 'string' && job.lines) return ''
  return job?.cmd === cmd && typeof job.out === 'string' && job.out ? job.out : outName(cmd)
}

/** Prints what the background work has said since `from`, whole lines only, and returns where it stopped reading. */
function printNew(cmd, from) {
  let text = ''
  // the file is asked before and after the read: work that ended as a refusal moves its lines to a file of another
  // name, and what was read across that move is not printed. The next look reads the file that is named then
  const name = outOf(cmd)
  if (!name) return from
  try {
    const fd = fs.openSync(file(name), 'r')
    const size = fs.fstatSync(fd).size
    if (size > from) {
      const buf = Buffer.alloc(size - from)
      fs.readSync(fd, buf, 0, buf.length, from)
      text = buf.toString('utf8')
    }
    fs.closeSync(fd)
  } catch {}
  if (outOf(cmd) !== name) return from
  const cut = text.lastIndexOf('\n')
  if (cut < 0) return from
  const whole = text.slice(0, cut)
  if (whole) console.log(whole)
  return from + Buffer.byteLength(text.slice(0, cut + 1))
}

const SAME_LINE = (cmd) => `node tools/handoff.mjs ${cmd}`

/** The last lines of a file of the tool, for a report. */
function tailOf(name, most) {
  if (!name) return []
  try {
    return fs.readFileSync(file(name), 'utf8').split(/\r?\n/).filter((l) => l.trim()).slice(-most)
  } catch {
    return []
  }
}

/**
 * A word whose work went away before it could say how it ended leaves a report all the same, written here by the
 * line that found it gone: what happened, what the work said last, and where its log is. The report of an earlier
 * run of the word does not stand in for it. It is recorded as a word that died, which is no failure of the film.
 * @returns {Promise<{ label: string, path: string }[]>} where the report is, for the lines above the verdict
 */
async function deathReport(cmd, why, { died = true, lines = null, still = false } = {}) {
  const report = file(`report-${cmd}.txt`)
  const bar = '-'.repeat(100)
  const said = lines ? lines.slice(-40) : tailOf(outOf(cmd), 40)
  const wrote = wroteOf(cmd, 20)
  const text = [
    `${L.TITLE}: the render handoff, "${cmd}"`,
    `written    ${new Date().toISOString()}`,
    `clone      ${rel()}`,
    `commit     ${gitLine(['rev-parse', 'HEAD']) || 'not read'}`,
    `tool       node tools/handoff.mjs ${cmd}, Node ${process.version} on ${process.platform} ${process.arch}`,
    bar,
    still ? `THE WORK OF "${cmd}" STOOD STILL AND WAS ENDED BY THE TOOL ITSELF. This report is written by that work as it ended.` : `THE WORK OF "${cmd}" ENDED WITHOUT A REPORT OF ITS OWN. This report is written by the line that found it so.`,
    bar,
    said.length ? `what the work said last, ${said.length} ${said.length === 1 ? 'line' : 'lines'}:` : 'the work had said nothing yet.',
    ...said.map((l) => `  ${l}`),
    ...(wrote.length ? [bar, `what the work wrote as errors, ${wrote.length} ${wrote.length === 1 ? 'line' : 'lines'}:`, ...wrote.map((l) => `  ${l}`)] : []),
    bar,
    `the full log of the work: ${file(`job-${cmd}.log`)}`,
    bar,
    L.verdictLine('FAIL', why),
    '',
  ].join('\n')
  // order 422, point 2: the report is put at its place whole, as a new file, and never through a link or in its
  // place. Where it could not be put there, the lines above the verdict say so with the path and with what lies
  // there, and name no report
  let notWritten = ''
  try {
    Place.putFile(report, text)
  } catch (e) {
    notWritten = L.whyNotAt(report, e)
  }
  let engine = ''
  try {
    engine = (await import('./lib/hashes.mjs')).engineHash()
  } catch {}
  try {
    writeJson(file('ended.json'), { ...readOr(file('ended.json'), {}), [cmd]: { state: 'FAIL', why: String(why).replace(/\s+/g, ' ').trim(), time: new Date().toISOString(), engineHash: engine, ...packOf(cmd), ...(died ? { died: true } : {}) } })
  } catch {}
  return notWritten ? [{ label: 'NO REPORT WAS WRITTEN', path: `${report}: ${notWritten}` }] : [{ label: 'THE REPORT', path: report }]
}

/**
 * Ends the line for a word whose work was found gone, or was ended here for its silence: the stop is counted in
 * the record of the work, a report of its own is written, and the last line is a FAIL that names the one act.
 */
async function stopEnd(cmd, job, how, minutes = 0) {
  // two lines can follow the same work. The stop is counted once: the line that comes second says what is on record
  const saidBefore = () => {
    const onRecord = readOr(jobFile())
    return onRecord?.id === job.id && onRecord.state === 'stopped' && onRecord.why ? onRecord : null
  }
  const before = saidBefore()
  if (before) await saidStop(cmd, before)
  // Order 410, MUST 1 (ruling 2 g): the work is gone, and what it had started may live on. This line ends it here,
  // before the stop is said, so that the sentence of the stop names what lives on and was left, and names no line
  // then. The work that is started next would end it too, but only after a stop that said to run the line again
  const left = sweepAtStop(cmd)
  // the sweep looks at each process until it is gone, which takes its time: the other line may have said the stop
  const meanwhile = saidBefore()
  if (meanwhile) await saidStop(cmd, meanwhile)
  const stop = await stopRecord(cmd, job, how, { minutes, left })
  end('FAIL', stop.why, stop.where)
}

/**
 * Order 410, MUST 1 (ruling 2 g): the sweep of a line that found the work of its word gone, or ended it here for
 * its silence. It is the one road that ends what stopped work left behind (sweepLeftovers): the tools on record
 * with all that they had started and the browsers recorded with this clone's own profile, each by its number and
 * its start, and nothing else on the machine. What it says is printed by this line and added to the log of the
 * word; a line for the log alone that could not be added there is printed, so that it is not lost.
 * @returns {string[]} what was left: each process with its number and why
 */
function sweepAtStop(cmd) {
  const add = (line) => {
    try {
      Place.addLines(file(`job-${cmd}.log`), `${clock()} ${line}\n`)
      return true
    } catch {
      return false
    }
  }
  return sweepLeftovers({
    H,
    say: (line) => {
      console.log(line)
      add(line)
    },
    note: (line) => {
      if (!add(line)) console.log(line)
    },
  })
}

/**
 * The one road on which a stop is recorded: it is counted in the record of the work, its sentence is made by the
 * one rule (A.stopVerdict), and a report of its own holds the last lines the work wrote. The line that found work
 * gone goes this road, and so does work that ended itself because it stood still (order 396). That work writes the
 * report first and the record last, and marks the stop as not yet said: a line that follows it reads the record.
 */
async function stopRecord(cmd, job, how, { minutes = 0, seconds = 0, stood = [], reportFirst = false, left = [], said = null, lying = null } = {}) {
  // order 418 a: what lies on disk at this stop, where the stops of the word are held to its frames. The last
  // heartbeat of the work alone is not taken: a frame that was written after it lies on disk, and the next start
  // keeps it
  const done = await framesAtStop(cmd, lying)
  const stops = (job.stops ?? 0) + 1
  // order 413 b: the lines of the stopped work take the place of job-<word>.out, and the record names no other file
  const linesIn = stoppedLines(cmd, job)
  const { out: _now, lines: _words, ...stopped } = job
  // order 419 d: where no file holds lines of the stopped work, the record says so in words and names no file
  job = { ...stopped, ...(linesIn === outName(cmd) ? {} : linesIn ? { out: linesIn } : { lines: NO_FILE }) }
  // and the report of the stop holds the last lines that the work itself still has, where it is the work that stops
  const lastSaid = linesIn ? tailOf(linesIn, 28) : (said ?? []).slice(-28)
  // a stop is final only where the count on disk did not grow since the stop before: both were counted, and the
  // one of now is not greater. Where a count could not be made, that was not measured, and the stop is not final
  const noMore = typeof done === 'number' && typeof job.doneBefore === 'number' && done <= job.doneBefore
  const v = A.stopVerdict({ cmd, stops, how, minutes, seconds, tools: stood, left: left.join('. '), line: SAME_LINE(cmd), made: !noMore, next: await renderStopNext(cmd) })
  const record = { ...job, state: 'stopped', stops, doneBefore: done ?? job.doneBefore ?? null, final: !v.again, why: v.why, ended: new Date().toISOString() }
  if (!reportFirst) writeJson(jobFile(), record)
  const where = await deathReport(cmd, v.why, how === 'still' ? { still: true, lines: [...lastSaid, ...stood.flatMap((t) => [`the last lines of the tool that stood still, ${t.name} (${t.tail.length}):`, ...t.tail.map((l) => `| ${l}`)])] } : {})
  if (reportFirst) writeJson(jobFile(), { ...record, said: false })
  return { why: v.why, where }
}

/**
 * Order 418 a: the frames of the work of this word that lie on disk at a stop, counted as the work itself counts
 * them after a restart (Work.framesOnDisk), or null: for a word whose stops are not held to frames, and where the
 * count could not be made. A stop without a count is not final and says nothing of frames. `lying` is the count of
 * work that stops itself, where that work has one (the render: the same count, by the judge that has read the
 * finished chunks already).
 */
async function framesAtStop(cmd, lying = null) {
  if (!A.stopsByFrames(cmd)) return null
  try {
    const n = lying ? lying() : await (await import('./lib/handoff-work.mjs')).framesOnDisk({ H, T: L.testSwitches(process.env[L.TEST_VARIABLE]) }, cmd)
    return Number.isInteger(n) && n >= 0 ? n : null
  } catch {
    return null
  }
}

/**
 * Order 405: what the stop of a render says in place of the render line, or '' where that line carries on. The
 * build and the opening pack are asked as the status asks them: it is the status's own plan of the same records,
 * asked as for a render that was stopped (planNow, L.renderStopSays). Nothing is written. Order 414 a: where the
 * records cannot be read, the stop says so and names the status line; it does not name the render line.
 */
async function renderStopNext(cmd) {
  if (cmd !== 'render') return ''
  try {
    return L.renderStopSays((await planNow(H, L.RENDER_STOPPED)).plan)
  } catch (e) {
    // order 414 a (4): records that cannot be read are no reason to name the render line as if they had been read
    return `The records of this clone could not be read for the line that comes next (${String(e?.message ?? e).split('\n')[0]}). ${L.STATUS_SAYS}`
  }
}

/**
 * Ends the line with a stop that is on record, and marks it as said: the next line carries on. Order 405: the stop
 * is said as it is true now. Where its line would be refused by now (a render, and the build or the opening pack
 * is not the one of the short test any more), the sentence names the status line, and the record, the report and
 * the row of the word are given the same words, so that no file of the tool says another thing than its last line.
 */
async function saidStop(cmd, job) {
  const was = job.why ?? `"${cmd}" was stopped before it ended. Nothing finished is lost. Run the same line again and it carries on: ${SAME_LINE(cmd)}`
  const why = A.stopSaidNow(was, { line: SAME_LINE(cmd), next: await renderStopNext(cmd) })
  const now = readOr(jobFile())
  if ((job.said === false || why !== was) && now?.id === job.id && now.state === 'stopped') {
    const { said, ...rest } = now
    writeJson(jobFile(), { ...rest, why })
  }
  if (why !== was) {
    try {
      // order 422, point 2: the report is read only where a plain file lies at its place, and the report with
      // the new words is a new file there: a second name of the old report keeps the old words
      const report = file(`report-${cmd}.txt`)
      const text = Place.whatLies(report) === 'file' ? fs.readFileSync(report, 'utf8') : ''
      if (text.includes(L.verdictLine('FAIL', was))) Place.putFile(report, text.replace(L.verdictLine('FAIL', was), () => L.verdictLine('FAIL', why)))
    } catch {}
    try {
      const all = readOr(file('ended.json'), {})
      const flat = (t) => String(t).replace(/\s+/g, ' ').trim()
      if (all[cmd]?.why === flat(was)) writeJson(file('ended.json'), { ...all, [cmd]: { ...all[cmd], why: flat(why) } })
    } catch {}
  }
  end('FAIL', why, [{ label: 'THE REPORT', path: file(`report-${cmd}.txt`) }])
}

async function foreground(cmd, T) {
  fs.mkdirSync(H, { recursive: true })
  let job = readOr(jobFile())
  const seen = readOr(seenFile())
  if (job && seen?.id === job.id && seen.shown) job.shown = true
  // Work of this word that ended itself because it stood still, with no line there to say so: this line says the
  // stop, once, and starts nothing. The same line run again carries on.
  if (job?.cmd === cmd && job.state === 'stopped' && job.said === false) {
    printNew(cmd, seen?.id === job.id ? (seen.offset ?? 0) : 0)
    await saidStop(cmd, job)
  }
  const beat = readOr(beatFile())
  const last = job ? Date.parse(beat?.id === job.id ? beat.time : job.started) : 0
  const age = job ? (Date.now() - last) / 1000 : 0
  // Order 430 c: whether the work lives is asked of its number and its start together. A process that lives under
  // the number and is shown not to be the work of the record is said here, with its number, before the record of
  // the work is changed: the work itself is gone then
  const who = job?.state === 'running' && job.pid ? jobWho(job) : null
  const live = !!who && livesAs(who)
  if (who?.is === 'other') console.log(otherSays(`the work of "${job.cmd}"`, who, 'the work of the record is gone'))
  const step = L.jobStep({ job, cmd, alive: live || job?.state === 'starting', age })
  let from = 0
  if (step.do === 'busy') end('FAIL', step.why)
  if (step.do === 'show') {
    from = printNew(cmd, seen?.id === job.id ? (seen.offset ?? 0) : 0)
  } else if (step.do === 'follow') {
    console.log(`"${cmd}" is at work in the background since ${job.started}; following it`)
    from = printNew(cmd, seen?.id === job.id ? (seen.offset ?? 0) : 0)
  } else {
    if (job?.state === 'running' && live) {
      // It lives and has given no sign for too long. Order 430 c: the end goes only to a process that is shown to
      // be the work of the record, and nothing says that it was ended before it was looked at and found gone. A
      // process that cannot be shown to be the tool's own, or that lives on after the end was sent, is left: the
      // one sentence says its number and why, its record stays, and nothing is started beside it
      const minutes = Math.round(age / 60)
      const closed = who.is === 'same' ? endRecorded({ pid: job.pid, started: job.processStart ?? null }) : { is: 'left', pid: job.pid, why: who.why }
      if (closed.is === 'left') {
        const why = jobLeftSays(job, minutes, job.pid, closed.why)
        const now = readOr(jobFile())
        if (now?.id === job.id && now.state === 'running') writeJson(jobFile(), { ...now, left: { why: closed.why, time: new Date().toISOString() } })
        end('FAIL', why, await deathReport(cmd, why, { died: false }))
      }
      if (closed.is === 'other') console.log(otherSays(`the work of "${job.cmd}"`, closed, 'the work of the record is gone'))
      // The work of this same word, ended here for its silence, is a stop like any other: the line says it as a
      // FAIL with a report, and the next line carries on. Work that went by itself between the two looks is gone
      if (job.cmd === cmd) {
        if (closed.is === 'ended') await stopEnd(cmd, job, 'silent', minutes)
        await stopEnd(cmd, job, 'gone')
      }
      if (closed.is === 'ended') console.log(`the last "${job.cmd}" gave no sign of life for ${minutes} min and was ended here: process ${job.pid} was looked at and is gone`)
    } else if (step.stopped) {
      // The work of this same word is gone and no line has said so yet. It is not started again in silence: the
      // stop is said as a FAIL with a report of its own, it is counted, and the next line carries on.
      await stopEnd(cmd, job, 'gone')
    }
    // a word that is carried on after a stop keeps the count of its stops in a row
    const carried = job?.cmd === cmd && job.state === 'stopped' && job.stops ? { stops: job.stops, doneBefore: job.doneBefore ?? null } : {}
    try {
      startWorker(cmd, carried)
    } catch (e) {
      // order 422, point 2: lines of the run before that could not be put safe. Nothing was started or written
      if (e?.leftLines) end('FAIL', e.message)
      const why = `the work could not be started in the background: ${e.message}. Run the same line once more: ${SAME_LINE(cmd)}. If it says this again, stop and report`
      end('FAIL', why, await deathReport(cmd, why))
    }
    console.log(`"${cmd}" is started in the background; this line follows it. Its full log is ${file(`job-${cmd}.log`)}`)
  }
  const until = Date.now() + (T.fastWatch ? FAST_WATCH_SECONDS : WATCH_SECONDS) * 1000
  const t0 = Date.now()
  for (;;) {
    from = printNew(cmd, from)
    job = readOr(jobFile()) ?? job
    if (job.state === 'done') {
      from = printNew(cmd, from)
      writeJson(seenFile(), { id: job.id, offset: from, shown: true })
      // the report the work itself names: a line that was refused has a report of its own name
      const report = (job.where ?? []).find((w) => w?.label === 'THE REPORT')?.path ?? file(`report-${cmd}.txt`)
      let text = ''
      try {
        text = fs.readFileSync(report, 'utf8')
      } catch {}
      if (text) printReport(cmd, text, report)
      end(job.verdict === 'PASS' ? 'PASS' : 'FAIL', job.why, job.where ?? [])
    }
    // another line said the stop of this work already, or the work ended itself because it stood still: this line
    // says the same and counts nothing
    if (job.state === 'stopped' && job.cmd === cmd) {
      from = printNew(cmd, from)
      await saidStop(cmd, job)
    }
    if (job.state === 'running' && job.pid && !X.alive(job.pid)) {
      const dead = job.id
      await sleep(1500)
      job = readOr(jobFile()) ?? job
      // the record on disk rules: the work may have ended well, or another line may have started it again meanwhile
      if (job.id !== dead || job.state !== 'running' || X.alive(job.pid)) continue
      await stopEnd(cmd, job, 'gone')
    }
    if (job.state === 'starting' && Date.now() - t0 > 90000) {
      const said = wroteOf(cmd, 6).join(' / ')
      writeJson(jobFile(), { ...job, state: 'stopped', ended: new Date().toISOString() })
      const why = `the work did not start in the background within 90 s${said ? `. It wrote: ${said}` : ''}. Run the same line once more: ${SAME_LINE(cmd)}. If it says this again, stop and report`
      end('FAIL', why, await deathReport(cmd, why))
    }
    if (Date.now() > until) {
      // order 430 c: before the line says that the work is alive, the process under its number is asked for its
      // start too. A process there that is shown not to be the work is said with its number, and the work is gone
      const now = job.state === 'running' && job.pid ? jobWho(job) : null
      if (now?.is === 'other') {
        console.log(otherSays(`the work of "${job.cmd}"`, now, 'the work of the record is gone'))
        await stopEnd(cmd, job, 'gone')
      }
      // Order 410, MUST 8: the sentence says what the heartbeat of this work holds and no more. The last look is the
      // last time a line answered RUNNING of this work, or, where none did, the time this line began to follow it
      const lastLook = seen?.id === job.id && Date.parse(seen.looked ?? '') > 0 ? Date.parse(seen.looked) : t0
      writeJson(seenFile(), { id: job.id, offset: from, shown: false, looked: new Date().toISOString() })
      const b = readOr(beatFile())
      end('RUNNING', L.runningSays({ cmd, beat: b?.id === job.id ? b : null, lastLook, sameLine: SAME_LINE(cmd) }))
    }
    await sleep(1000)
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Where the work stands. It reads the records and starts nothing, so it may be run at any time, beside work in the
// background too.

/** What the status line says, read from the records in `dir`: the plan, its lines and its report, which is written there. Nothing else is written and nothing is started. */
export async function statusNow(dir = H) {
  const file = (name) => path.join(dir, name)
  fs.mkdirSync(dir, { recursive: true })
  const { engineHere, built, stamp, ended, job, plan } = await planNow(dir)
  // order 430 c: a tool or a browser on record that was left and still lives is said again, with its number and
  // why, for as long as it lives. It is read and nothing is sent; nothing but the report below is written
  const leftNow = leftAlive(dir, readOr(file('children.json'), []))
  // Order 410, MUST 1 (ruling 2 g): while such a process lives, the status names no line that would start work
  // beside it. The line that follows work that is alive in the background starts nothing and is named as before
  const follows = !!job && (job.state === 'starting' || (job.state === 'running' && job.alive && !job.left))
  const named = L.planBesideLeft(plan, leftNow, { follows })
  const lines = [...L.statusLines({ clone: rel(), engineHere, engineBuilt: built?.engineHash ?? '', engineStamp: stamp?.engineHash ?? '', released: stamp?.releasedForFinalRender === true, ended, job, plan: named }), ...leftNow.map((l) => `left alone  ${l}`)]
  const sentence = `this is the clone of the film, at ${rel()}. ${named.stage}: ${named.why}. ${leftNow.length && named === plan ? `${leftNow.join('. ')}. ` : ''}Next line: ${named.next || 'none'}`
  const text = [`${L.TITLE}: the render handoff, "status"`, `written    ${new Date().toISOString()}`, '-'.repeat(100), ...lines, '-'.repeat(100), L.verdictLine('PASS', sentence), ''].join('\n')
  // order 422, point 2: the report is a new file at its place, never written through a link or in its place
  Place.putFile(file('report-status.txt'), text)
  return { plan: named, lines, sentence, text, report: file('report-status.txt') }
}

/**
 * The plan of the status and what it is asked with, read from the records in `dir` and from this clone: the build,
 * the stamp, the opening pack on disk, how each word last ended, the work in the background and Brandon's yes.
 * Nothing is written. Nothing is started but, where the plan would name the render line and no work is alive,
 * the tools the doctor asks for their versions and Chrome on an empty page, which is asked for the card that draws
 * and for its version (order 410, MUST 9; order 414 a). That Chrome is closed again before this ends.
 * The status reads it, and so does the stop of a render (order 405),
 * which gives `as` to ask the plan as for a render that was stopped, so that the two say the same of the same
 * records.
 */
async function planNow(dir = H, as = null) {
  const file = (name) => path.join(dir, name)
  const jobFile = () => file('job.json')
  const { engineHash } = await import('./lib/hashes.mjs')
  const engineHere = engineHash()
  const built = readOr(rel('dist', 'build.json'))
  const stamp = readOr(rel('render', 'STAMP.json'))
  const jobNow = readOr(jobFile())
  // Order 430 c: whether the work lives is asked of its number and its start together. Work whose process lives,
  // has given no sign for the time after which the line ends it, and was left (it cannot be shown to be the
  // tool's own, or it lived on after the end was sent) is said again here with its number, for as long as it lives
  const who = jobNow?.state === 'running' && jobNow.pid ? jobWho(jobNow) : null
  const beat = readOr(file('heartbeat.json'))
  const quiet = jobNow ? (Date.now() - Date.parse(beat?.id === jobNow.id ? beat.time : jobNow.started)) / 1000 : 0
  const jobLeft = who && livesAs(who) && quiet >= L.STALE_SECONDS && (who.is === 'unshown' || jobNow.left) ? jobLeftSays(jobNow, Math.round(quiet / 60), jobNow.pid, who.is === 'unshown' ? who.why : String(jobNow.left?.why ?? '')) : ''
  const job = jobNow ? { cmd: jobNow.cmd, state: jobNow.state, alive: !!who && livesAs(who), stops: jobNow.stops ?? 0, final: jobNow.final === true, ...(jobLeft ? { left: jobLeft } : {}) } : null
  // order 392, SHOULD 3: the pack on disk is asked, so that a refusal for the pack is said only while it is true
  let packWhy = ''
  if (stamp?.opening?.files) {
    try {
      const P = await import('./lib/handoff-pack.mjs')
      packWhy = await P.packProblem(rel('render', 'opening-pack'), { named: stamp.opening.files, where: 'render/opening-pack' })
    } catch (e) {
      packWhy = `the opening pack in render/opening-pack could not be read (${String(e?.message ?? e).split('\n')[0]})`
    }
  }
  const ended = L.lastSaid(readOr(file('ended.json'), {}), readOr(file(REFUSED), {}), { packWhy })
  const renderBegun = (readOr(file('render-state.json'))?.sessions ?? []).length > 0
  // whether the yes on record names the test that passed here, by its time, and its report, by its sha256
  const test = readOr(file('test.json'))
  const approval = readOr(file(A.APPROVAL_FILES.render))
  const reportOfTest = file('report-test.txt')
  let yes = false
  try {
    yes = test?.pass === true && approval?.what === 'render' && approval.test?.time === test.time && fs.existsSync(reportOfTest) && approval.test?.report?.sha256 === L.sha256File(reportOfTest)
  } catch {}
  // Order 410, MUST 9, a: the stop of a word asks the plan before its own row is written. It is asked as the status
  // is asked after it: with the row of that stop in place of what the word said before (a PASS of an earlier run
  // among it), so that the stop and the status that follows it say the same
  const asked = as ? L.withStopRow(ended, as.cmd, engineHere, stamp?.opening?.files ?? null) : ended
  // order 414 a (1): `noYes` says that the record of a short test that passed is here and no yes on record names
  // it: the render line is not named then. Where no such record is here at all, the guard below says so in its words
  const noYes = test?.pass === true && !yes
  const planWith = (renderWhy, notLooked = '', left = '') => L.statusPlan({ renderWhy, notLooked, left, packages: fs.existsSync(rel('node_modules', 'playwright-core')), engineHere, engineBuilt: built?.engineHash ?? '', ended: asked, job: as ?? job, renderBegun, pack: stamp?.opening?.files ?? null, noYes, yes, packWhy })
  let plan = planWith('')
  // Order 410, MUST 9, b: before the render line is named as a line to run, the render's own guard is asked whether
  // the line would be refused now (Work.renderWouldRefuse: it draws no frame of the film; it asks what the doctor
  // asks without a picture, and Chrome on an empty page for the card that draws and for its version). It is not
  // asked beside work that is alive. Order 414 a (3) and (4): where the look did not come about, or the guard
  // threw, nothing is made of it but what it is: the plan names the render line by the records and says what
  // could not be looked at, and why
  const now = as ?? job
  const live = now?.state === 'starting' || (now?.state === 'running' && now.alive)
  if (plan.next === SAME_LINE('render') && !live) {
    // order 423 c: the guard is asked at one place, which measures the wait of a look that did not come about from
    // its own first step and says it for every way in which the look does not come about, a guard that threw
    // among them. What could not be looked at is said beside whatever refuses the line
    const looked = await L.askRenderGuard(async (look) => (await import('./lib/handoff-work.mjs')).renderWouldRefuse({ H: dir, T: L.testSwitches(process.env[L.TEST_VARIABLE]), look }))
    // order 423 a: what the look left alone of its Chrome, and why, is said with whatever else the plan says
    if (looked.why || looked.notLooked || looked.left) plan = planWith(looked.why, looked.notLooked, looked.left)
  }
  return { engineHere, built, stamp, ended, job, plan }
}

async function status() {
  const said = await statusNow()
  printReport('status', said.text, said.report)
  end('PASS', said.sentence, [{ label: 'THE REPORT', path: said.report }])
}

// ---------------------------------------------------------------------------------------------------------------------

/**
 * Order 422, point 2: the places of a line, each by its whole path: the records this word reads and writes under
 * out/work/handoff, its reports, the files of messages it writes there (what the shader compiler said, written
 * by the doctor, which the test, the approve line and the render run too, and by the short test), and its log.
 * They are looked at before the line writes anything (inTheWayOf).
 */
function placesOf(cmd) {
  if (cmd === 'status') return [file('report-status.txt')]
  const messages = { doctor: [L.SHADER_MESSAGES.doctor], test: [L.SHADER_MESSAGES.doctor, L.SHADER_MESSAGES.test], approve: [L.SHADER_MESSAGES.doctor], render: [L.SHADER_MESSAGES.doctor] }
  const more = { test: [A.APPROVAL_FILES.render, A.APPROVAL_FILES.asked, 'desktop-previews.json'], approve: [A.APPROVAL_FILES.render, A.APPROVAL_FILES.upload, A.APPROVAL_FILES.asked], render: ['render-state.json', 'browser-moved.json', A.APPROVAL_FILES.ledger, 'approved-chunks.json'], deliver: ['desktop-report.json'], upload: ['upload-release.json'], clean: ['clean-list.json'] }
  return ['job.json', 'job-seen.json', 'heartbeat.json', 'ended.json', REFUSED, 'children.json', Place.TREES, ...(KEPT[cmd] ? [KEPT[cmd]] : []), ...(more[cmd] ?? []), `report-${cmd}.txt`, refusedReport(cmd), ...(messages[cmd] ?? []), `job-${cmd}.log`].map(file)
}

/**
 * Order 422, point 2: the places of a line that another program writes and that the tool itself moves, takes away
 * or reads again later: the kept calibration picture with its record and its note, and the names the three stand
 * aside under while the short test draws a second one (out/work/master), and the made up sounds of the tool's own
 * small run. And the zip of the records and the sums at their places under out/work/handoff/upload (the reader's
 * lines 34, 35 and 61): the upload puts both there after its last refusal, and the clean puts the zip there before
 * it deletes anything. They are looked at with the other places before the line writes anything, and so before
 * GitHub is asked anything.
 */
function placesBeside(cmd, T = null) {
  const kept = ['calibration.json', 'calibration.png', 'calibration.png.json'].map((n) => rel('out', 'work', 'master', n)).flatMap((f) => [f, `${f}.kept`])
  const tones = T?.small ? ['film-a', 'film-b'].map((which) => file(path.join('tones', `${which}.wav`))) : []
  const zip = file(path.join('upload', L.recordsName()))
  const sums = file(path.join('upload', L.sumsName()))
  return { test: kept, approve: kept, render: [...kept, ...tones], upload: [zip, sums], clean: [zip] }[cmd] ?? []
}

/**
 * Order 422, point 2: the first place of this line that is in the way, with the sentence of the line, or null.
 * A link, a folder or anything that is not a plain file at a record of the tool, and a link or anything that is
 * not a real folder between the clone and out/work/handoff, is not followed, not written, not emptied and not
 * removed: the line ends before it writes anything and names the path and what lies there.
 */
function inTheWayOf(cmd, T = null) {
  for (const place of [file('job.json'), ...placesOf(cmd), ...placesBeside(cmd, T)]) {
    const why = Place.placeWhy(place)
    if (why) return L.placeSays(place, why)
  }
  for (const tree of treesOf(cmd, T)) {
    const why = Place.treeWhy(H, tree)
    if (why) return L.placeSays(tree, why)
  }
  return null
}

/**
 * Order 422, point 2 (the reader's line 65): the trees that a word resets, moves or removes, each by its whole
 * path: the folders of the shaders (the doctor, which the test, the approve line and the render run too, and the
 * short test), the small pack of the opening (the short test and the tool's own small render make it), the
 * short test's own folders, the folders of the render, and the folder of the stand-ins of the upload's own test
 * (the reader's line 37). A tree is the tool's by the record of its trees
 * (out/work/handoff/trees.json). What lies at one of these places and is not a folder that this record names is in
 * the way: the line ends before it writes anything.
 */
function treesOf(cmd, T = null) {
  const doctor = [file('shaders-doctor')]
  const pack = [file('small-pack')]
  const small = [rel('out', 'master', 'test'), rel('out', 'work', 'master', 'test')]
  const test = [file('shaders-test'), file('test'), file('compared'), file('small-render-chunks'), ...small]
  // the render: the folder of its chunks and the folder of its frames in work (those of the tool's own small run
  // are the short test's two), and the folders the handoff makes for it beside its records
  const render = [...(T?.small ? small : [rel('out', 'master'), rel('out', 'work', 'master')]), file('rejected'), file('collect'), file('tones')]
  return { doctor, test: [...doctor, ...pack, ...test], approve: doctor, render: [...doctor, ...pack, ...render], [L.UPLOAD_TEST_WORD]: [file('upload-test')] }[cmd] ?? []
}

async function main() {
  const argv = process.argv.slice(2)
  const problem = L.argProblem(argv)
  if (problem) end('FAIL', problem)
  let T
  try {
    T = L.testSwitches(process.env[L.TEST_VARIABLE])
  } catch (e) {
    end('FAIL', e.message)
  }
  const cmd = argv[0]
  if (cmd === 'stamp') {
    const { stamp } = await import('./lib/handoff-stamp.mjs')
    const r = await stamp(argv.slice(1))
    end(r.pass ? 'PASS' : 'FAIL', r.why)
  }
  // order 422, point 2: a place of this line that is in the way ends the line here, before anything is written
  if (argv[1] !== '--worker') {
    const blocked = inTheWayOf(cmd, T)
    if (blocked) end('FAIL', blocked)
  }
  if (cmd === 'status') return status()
  if (argv[1] === '--worker') return worker(cmd, T)
  if (LONG.includes(cmd) && !T.inline) return foreground(cmd, T)
  // the short words, in the foreground. A long word that is at work in the background is not disturbed.
  const job = readOr(jobFile())
  // order 430 c: the work is alive where the process under its number is its own, or cannot be shown not to be
  const jobLives = job?.state === 'running' && !!job.pid && livesAs(jobWho(job))
  if (!LONG.includes(cmd) && cmd !== 'doctor' && jobLives) end('FAIL', `"${job.cmd}" is still at work in the background. Follow it to its end first: ${SAME_LINE(job.cmd)}`)
  if (cmd === 'doctor' && jobLives) end('FAIL', `"${job.cmd}" is still at work in the background and holds the browser, so the doctor does not run beside it. Follow it to its end first: ${SAME_LINE(job.cmd)}`)
  // a short word prints its report once, at its end; a long word run in the foreground by the tool's tests prints as it goes
  const ctx = makeCtx(cmd, T, { background: false, live: LONG.includes(cmd) })
  ctx.note(`===== ${cmd} started in the foreground, process ${process.pid} =====`)
  // A short word answers inside the limit the handoff file names, whatever it waits for: a word that has not ended
  // by then is ended here with a report of its own and a last line, and what it started is ended with it.
  if (!LONG.includes(cmd)) {
    const limit = T.stop > 0 ? T.stop : SHORT_SECONDS
    setTimeout(() => {
      ctx.note(`===== ${cmd} did not end within ${limit} s: the tool ends the word here =====`)
      // What the word started is ended first: the tools on record, each by its number and its start, and the
      // browsers this clone recorded with a profile of its own. Order 430 c: each is looked at until it is gone,
      // and a process that lives and is left is named in the sentence, with its number and why; its record stays
      let left = []
      try {
        left = sweepLeftovers(ctx)
      } catch {}
      const why = `"${cmd}" did not end within ${limit >= 120 ? `${Math.round(limit / 60)} minutes` : `${limit} s`} on this machine, which it should, and was ended here.${left.length ? ` ${left.join('. ')}.` : ''} Nothing of the film is lost. Stop and give Brandon the report`
      deathReport(cmd, why, { died: false, lines: ctx.lines })
        .then((where) => end('FAIL', why, where))
        .catch(() => end('FAIL', why))
    }, limit * 1000).unref()
  }
  const done = await carryOut(cmd, ctx)
  printReport(cmd, done.shown ?? done.text, done.report)
  end(done.state, done.why, done.where)
}

// The tool's own tests take carryOut from this file and run no word by that. Every line of the handoff file names
// this file as the one node runs, and then the word is run, as before.
const IMPORTED = !!process.argv[1] && path.basename(process.argv[1]).toLowerCase() !== path.basename(SELF).toLowerCase()
if (!IMPORTED) main().catch((e) => {
  console.error(e?.stack ?? e)
  // order 422, point 2: a place of the tool that is in the way is named as what it is
  end('FAIL', Place.isInTheWay(e) ? L.placeStopSays(e) : `the tool itself stopped on an error: ${String(e?.message ?? e).split('\n')[0]}`)
})
