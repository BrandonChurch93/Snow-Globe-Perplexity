// The render handoff at 3840 x 2160: one word for each step of RENDER-ON-YOUR-PC.md.
//   node tools/handoff.mjs pin --expect <pin> | setup | doctor | test | approve render | render | check | approve send | status
// Every word prints PASS or FAIL and one sentence as its last line, writes a report file under out/work/handoff, and
// ends with exit code 0 only on PASS. The long words (setup, test, render, check) do their work in a process of their
// own in the background: the line that started it watches for some minutes and then answers RUNNING (exit code 3),
// and the same line run again goes on watching. Nothing is started twice and nothing finished is done again.
// The film's rules are in tools/lib/handoff-film.mjs, its words in tools/lib/handoff-render.mjs, the machine's part
// in tools/lib/handoff-work.mjs. The owner is asked at no step: a word that fails ends with an entry for the channel.
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as L from './lib/handoff.mjs'
import * as X from './lib/handoff-machine.mjs'
import * as A from './lib/handoff-approve.mjs'
import * as F from './lib/handoff-film.mjs'
import * as R from './lib/relay.mjs'
import { rel } from './lib/paths.mjs'
import { stopVerifiedTree } from './lib/handoff-processes.mjs'
// on Windows: a rename that waits for a file another program holds, here and in every node process started from here
import './lib/handoff-win-fs.mjs'

// npm, tsc and vite, started from here, lay no cache of compiled code into the temp folder of the user
X.keepNoCompileCache()

const WIN = process.platform === 'win32'
const SELF = fileURLToPath(import.meta.url)
const H = rel('out', 'work', 'handoff')
const LONG = ['setup', 'test', 'render', 'check']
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
/** Writes a record whole: beside its place first, then into its place. If the place is held for too long, it is written there directly. */
const writeJson = (f, v) => {
  fs.mkdirSync(path.dirname(f), { recursive: true })
  const text = JSON.stringify(v, null, 2) + '\n'
  const tmp = `${f}.${process.pid}.tmp`
  try {
    fs.writeFileSync(tmp, text)
    fs.renameSync(tmp, f)
  } catch {
    fs.writeFileSync(f, text)
    fs.rmSync(tmp, { force: true })
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const GIVEN_ARGS = process.argv.slice(3).filter((a) => a !== '--worker')
// the folder after --relay is made whole here: the work in the background stands in the checkout, and no line the tool names leans on a folder
const OWN_ARGS = F.wholeArgs(GIVEN_ARGS, (folder) => path.resolve(folder))
const IS_WORKER = process.argv.slice(3).includes('--worker')
const argsFile = () => file('args.json')
/** What stood after a word on its line. The work in the background reads what the line that started it wrote down. */
const argsOf = (cmd) => (cmd === process.argv[2] && !IS_WORKER ? OWN_ARGS : (readOr(argsFile(), {})[cmd] ?? []))
const relayOf = (args) => (args.includes('--relay') ? (args[args.indexOf('--relay') + 1] ?? '') : '')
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
  const out = file(`job-${cmd}.out`)
  const lines = []
  const write = (f, text) => {
    try {
      fs.appendFileSync(f, text)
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
      lines.push(line)
      write(log, `${clock()} ${line}\n`)
      if (background) write(out, `${line}\n`)
      else if (live) console.log(line)
    },
    /** A line for the log file alone. */
    note(line) {
      write(log, `${clock()} ${line}\n`)
    },
    heartbeat: null,
    heartbeatLine: null,
    /** What stood after the word on its line. */
    args: argsOf(cmd),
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
    `tool       tools/handoff.mjs, the word ${cmd}, Node ${process.version} on ${process.platform} ${process.arch}`,
    ...(L.anyTestSwitch(ctx.T) ? [`NOTE       this was a run of the tool's own tests (${Object.entries(ctx.T).filter(([, v]) => v).map(([k, v]) => (v === true ? k : `${k}=${v}`)).join(', ')}). It is no run of the film`] : []),
  ]
  const tables = ctx.tables.filter((t) => t.rows.length).flatMap((t) => [bar, `${t.title}:`, L.tableText(t.rows), ...(t.after?.length ? ['', ...t.after] : [])])
  const look = (result.look ?? []).length ? [bar, `TO LOOK AT, ${result.look.length}. It stops nothing here, and the Builder must read it:`, ...result.look.map((l) => `  LOOK  ${l}`)] : []
  const where = L.whereLines(result.where)
  return [...head, bar, ...ctx.lines, ...tables, ...look, ...(where.length ? [bar, 'WHERE THE FILES ARE, each by its whole path:', ...where.map((l) => `  ${l}`)] : []), bar, L.verdictLine(state, result.why), ''].join('\n')
}

// ---------------------------------------------------------------------------------------------------------------------
// The commands.

async function runCommand(cmd, ctx) {
  const Film = await import('./lib/handoff-render.mjs')
  if (cmd === 'pin') return Film.pin(ctx)
  if (cmd === 'approve') return Film.approve(ctx)
  const Work = await import('./lib/handoff-work.mjs')
  if (cmd === 'setup') return Work.setup(ctx)
  if (!fs.existsSync(rel('node_modules', 'playwright-core')) && cmd !== 'doctor') return { pass: false, refused: true, why: `the packages are not installed yet. Run this line first: ${X.toolLine('setup')}` }
  if (cmd === 'doctor') return Work.doctor(ctx)
  if (cmd === 'test') return Film.shortTest(ctx)
  if (cmd === 'render') return Film.fullRender(ctx)
  if (cmd === 'check') return Film.check(ctx)
  throw new Error(`${cmd} is no word of this tool`)
}

const KEPT = { doctor: 'doctor.json', test: 'test.json', check: 'check.json' }

/** Runs a command to its end and writes its report and its record. */
async function carryOut(cmd, ctx) {
  let result
  const endedBefore = readOr(file('ended.json'), {})
  try {
    result = await runCommand(cmd, ctx)
  } catch (e) {
    ctx.note(String(e?.stack ?? e))
    result = { pass: false, why: `the tool itself stopped on an error, which is a fault of the tool and not of this machine: ${String(e?.message ?? e).split('\n')[0]}`, error: String(e?.stack ?? e) }
  }
  const state = result.pass ? 'PASS' : 'FAIL'
  if (result.rows?.length && !ctx.tables.some((t) => t.rows === result.rows)) ctx.tables.push({ title: `the checks of "${cmd}"`, rows: result.rows, after: result.after })
  if (KEPT[cmd] && !result.refused) {
    const { rows, ...rest } = result
    writeJson(file(KEPT[cmd]), { ...rest, ...(cmd === 'check' ? { rows } : {}), command: cmd })
  }
  // where the files are, each by its whole path: the report first, then what the word itself names
  const where = [{ label: 'THE REPORT', path: file(`report-${cmd}.txt`) }, ...(result.where ?? [])]
  result.where = where
  const text = reportText(cmd, ctx, result, state)
  fs.writeFileSync(file(`report-${cmd}.txt`), text)
  let engine = ''
  try {
    engine = (await import('./lib/hashes.mjs')).engineHash()
  } catch {}
  writeJson(file('ended.json'), { ...endedBefore, [cmd]: { state, why: String(result.why).replace(/\s+/g, ' ').trim(), time: new Date().toISOString(), engineHash: engine, head: gitLine(['rev-parse', 'HEAD']), ...(result.refused ? { refused: true } : {}) } })
  return { state, why: result.why, text, where }
}

function printReport(cmd, text) {
  console.log('')
  console.log(`===== REPORT: ${file(`report-${cmd}.txt`)} =====`)
  console.log(text.trimEnd().split('\n').slice(0, -1).join('\n'))
  console.log('===== END OF REPORT =====')
}

// ---------------------------------------------------------------------------------------------------------------------
// The work in the background.

const jobFile = () => file('job.json')
const seenFile = () => file('job-seen.json')
const beatFile = () => file('heartbeat.json')

function killTree(record) {
  return stopVerifiedTree(record)
}

/** Ends only the verified tools and browsers a stopped handoff left behind. */
function sweepLeftovers(ctx) {
  const kids = readOr(file('children.json'), [])
  const browsers = X.stopLeftBrowsers(ctx.H)
  let ended = 0
  if (Array.isArray(kids)) for (const child of kids) if (killTree(child)) ended++
  try {
    fs.rmSync(file('children.json'), { force: true })
  } catch {}
  if (ended || browsers) ctx.say(`MEASURED: ended ${ended} recorded ${ended === 1 ? 'tool' : 'tools'} and ${browsers} recorded ${browsers === 1 ? 'browser' : 'browsers'} left by the handoff`)
}

async function worker(cmd, T) {
  const id = process.env.HANDOFF_JOB || `${cmd}-${Date.now().toString(36)}`
  // the start time of this process stands beside its number, so that a later call ends this process and no other
  // the stops in a row that the line counted before this start are carried in the record of the work
  const asked = readOr(jobFile())
  const carried = asked?.id === id && asked.stops ? { stops: asked.stops, doneBefore: asked.doneBefore ?? null } : {}
  const job = { id, cmd, state: 'running', pid: process.pid, processStart: X.processStart?.(process.pid) ?? null, started: new Date().toISOString(), ...carried }
  writeJson(jobFile(), job)
  const ctx = makeCtx(cmd, T, { background: true })
  ctx.note(`===== ${cmd} started, process ${process.pid}, job ${id} =====`)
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
    try {
      writeJson(beatFile(), { time: new Date().toISOString(), id, cmd, pid: process.pid, ...more })
    } catch (e) {
      ctx.note(`the heartbeat file could not be written this time: ${e.message}`)
    }
  }
  beat()
  ctx.beat = beat
  const ticking = setInterval(beat, 20000)
  const saying = setInterval(() => {
    try {
      if (ctx.heartbeatLine) ctx.say(ctx.heartbeatLine())
    } catch {}
  }, 60000)
  process.on('uncaughtException', (e) => ctx.note(`uncaught: ${e?.stack ?? e}`))
  process.on('unhandledRejection', (e) => ctx.note(`unhandled: ${e?.stack ?? e}`))
  if (cmd !== 'setup') sweepLeftovers(ctx)
  const done = await carryOut(cmd, ctx)
  clearInterval(ticking)
  clearInterval(saying)
  beat()
  const ownRecord = readOr(jobFile())
  if (!ownRecord?.id || ownRecord.id === id) writeJson(jobFile(), { ...job, state: 'done', verdict: done.state, why: done.why, where: done.where, ended: new Date().toISOString() })
  else ctx.note(`the record of the work names another start by now (${ownRecord.id}); this one leaves it alone`)
  ctx.note(`===== ${cmd} ended: ${done.state} =====`)
  process.exit(0)
}

function startWorker(cmd, carried = {}) {
  const id = `${cmd}-${Date.now().toString(36)}`
  fs.mkdirSync(H, { recursive: true })
  writeJson(jobFile(), { id, cmd, state: 'starting', pid: null, started: new Date().toISOString(), ...carried })
  fs.writeFileSync(file(`job-${cmd}.out`), '')
  fs.rmSync(seenFile(), { force: true })
  process.env.HANDOFF_JOB = id
  if (WIN) {
    // A process of its own with a hidden console of its own: the tools it starts open no windows, and ending the
    // terminal that started it does not end it.
    const q = (s) => `'${String(s).replace(/'/g, "''")}'`
    X.powershellStart(`Start-Process -FilePath ${q(process.execPath)} -ArgumentList ${q(`"${SELF}" ${cmd} --worker`)} -WorkingDirectory ${q(rel())} -WindowStyle Hidden -RedirectStandardOutput ${q(file(`job-${cmd}.stdout`))} -RedirectStandardError ${q(file(`job-${cmd}.stderr`))} | Out-Null`)
  } else {
    const err = fs.openSync(file(`job-${cmd}.stderr`), 'w')
    const child = spawn(process.execPath, [SELF, cmd, '--worker'], { cwd: rel(), detached: true, stdio: ['ignore', 'ignore', err], env: process.env })
    child.unref()
    fs.closeSync(err)
  }
  return id
}

/** Prints what the background work has said since `from`, whole lines only, and returns where it stopped reading. */
function printNew(cmd, from) {
  let text = ''
  try {
    const fd = fs.openSync(file(`job-${cmd}.out`), 'r')
    const size = fs.fstatSync(fd).size
    if (size > from) {
      const buf = Buffer.alloc(size - from)
      fs.readSync(fd, buf, 0, buf.length, from)
      text = buf.toString('utf8')
    }
    fs.closeSync(fd)
  } catch {}
  const cut = text.lastIndexOf('\n')
  if (cut < 0) return from
  const whole = text.slice(0, cut)
  if (whole) console.log(whole)
  return from + Buffer.byteLength(text.slice(0, cut + 1))
}

/**
 * The last Builder entry that a step has read, by the channel clone and the records as they stand on disk, or null.
 * Nothing is fetched. The line of the render names every Builder entry after it, so that none is passed over.
 */
async function builderReadInClone(clone) {
  if (!clone) return null
  try {
    const Film = await import('./lib/handoff-render.mjs')
    const dir = path.resolve(clone)
    const state = R.builderState(fs.readFileSync(path.join(dir, 'relay', 'from-builder.md'), 'utf8'))
    const pin = readOr(file('pin.json'))
    const head = pin?.pass ? pin.expect : null
    return Film.builderRead({ clone: dir, state }, head, Film.builderAnswers({ H }, state, head))
  } catch {
    return null
  }
}

/** The line that is run again, whole: it runs as written from any folder. */
const SAME_LINE = (cmd) => X.toolLine([cmd, ...argsOf(cmd).map(L.lineWord)].join(' '))

/** The last lines of a file of the tool, for a report. */
function tailOf(name, most) {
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
async function deathReport(cmd, why, { died = true, lines = null } = {}) {
  const report = file(`report-${cmd}.txt`)
  const bar = '-'.repeat(100)
  const said = lines ? lines.slice(-40) : tailOf(`job-${cmd}.out`, 40)
  const wrote = tailOf(`job-${cmd}.stderr`, 20)
  const text = [
    `${L.TITLE}: the render handoff, "${cmd}"`,
    `written    ${new Date().toISOString()}`,
    `clone      ${rel()}`,
    `commit     ${gitLine(['rev-parse', 'HEAD']) || 'not read'}`,
    `tool       tools/handoff.mjs, the word ${cmd}, Node ${process.version} on ${process.platform} ${process.arch}`,
    bar,
    `THE WORK OF "${cmd}" ENDED WITHOUT A REPORT OF ITS OWN. This report is written by the line that found it so.`,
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
  try {
    fs.writeFileSync(report, text)
  } catch {}
  let engine = ''
  try {
    engine = (await import('./lib/hashes.mjs')).engineHash()
  } catch {}
  try {
    writeJson(file('ended.json'), { ...readOr(file('ended.json'), {}), [cmd]: { state: 'FAIL', why: String(why).replace(/\s+/g, ' ').trim(), time: new Date().toISOString(), engineHash: engine, ...(died ? { died: true } : {}) } })
  } catch {}
  return [{ label: 'THE REPORT', path: report }]
}

/**
 * Ends the line for a word whose work was found gone, or was ended here for its silence: the stop is counted in
 * the record of the work, a report of its own is written, and the last line is a FAIL that names the one act.
 */
async function stopEnd(cmd, job, how, minutes = 0) {
  // two lines can follow the same work. The stop is counted once: the line that comes second says what is on record
  const onRecord = readOr(jobFile())
  if (onRecord?.id === job.id && onRecord.state === 'stopped' && onRecord.why) end('FAIL', onRecord.why, [{ label: 'THE REPORT', path: file(`report-${cmd}.txt`) }])
  const beat = readOr(beatFile())
  const done = beat?.id === job.id && typeof beat.framesDone === 'number' ? beat.framesDone : null
  const stops = (job.stops ?? 0) + 1
  const v = A.stopVerdict({ cmd, stops, how, minutes, line: SAME_LINE(cmd), made: (done ?? 0) > (job.doneBefore ?? 0) })
  writeJson(jobFile(), { ...job, state: 'stopped', stops, doneBefore: done ?? job.doneBefore ?? null, final: !v.again, why: v.why, ended: new Date().toISOString() })
  end('FAIL', v.why, await deathReport(cmd, v.why))
}

async function foreground(cmd, T) {
  fs.mkdirSync(H, { recursive: true })
  let job = readOr(jobFile())
  const seen = readOr(seenFile())
  if (job && seen?.id === job.id && seen.shown) job.shown = true
  const beat = readOr(beatFile())
  const last = job ? Date.parse(beat?.id === job.id ? beat.time : job.started) : 0
  const age = job ? (Date.now() - last) / 1000 : 0
  const live = !!job?.pid && X.alive(job.pid)
  const step = L.jobStep({ job, cmd, alive: live || job?.state === 'starting', age, follow: job ? SAME_LINE(job.cmd) : '' })
  let from = 0
  if (step.do === 'busy') end('FAIL', step.why)
  if (step.do === 'show') {
    from = printNew(cmd, seen?.id === job.id ? (seen.offset ?? 0) : 0)
  } else if (step.do === 'follow') {
    console.log(`"${cmd}" is at work in the background since ${job.started}; following it`)
    from = printNew(cmd, seen?.id === job.id ? (seen.offset ?? 0) : 0)
  } else {
    if (job?.state === 'running' && live) {
      // it lives and has given no sign for too long: it is ended before another is started
      console.log(`the last "${job.cmd}" gave no sign of life for ${Math.round(age / 60)} min; it is ended here`)
      // a process is ended only when it is known to be the tool's own: its start time is held against the record.
      // A live process that cannot be told for sure is a stop, and nothing is started beside it.
      const gone = killTree({ pid: job.pid, started: job.processStart ?? null })
      if (gone === false) {
        const why = `the last "${job.cmd}" gave no sign of life for ${Math.round(age / 60)} min, and the process under its number could not be told for sure to be the tool's own, so it is not ended and nothing is started beside it. Write an entry with this report and wait for a Builder entry`
        end('FAIL', why, await deathReport(cmd, why, { died: false }))
      }
      // The work of this same word, ended here for its silence, is a stop like any other: the line says it as a
      // FAIL with a report, and the next line carries on.
      if (job.cmd === cmd) await stopEnd(cmd, job, 'silent', Math.round(age / 60))
    } else if (step.stopped) {
      // The work of this same word is gone and no line has said so yet. It is not started again in silence: the
      // stop is said as a FAIL with a report of its own, it is counted, and the next line carries on.
      await stopEnd(cmd, job, 'gone')
    }
    // a word that is carried on after a stop keeps the count of its stops in a row
    const carried = job?.cmd === cmd && job.state === 'stopped' && job.stops ? { stops: job.stops, doneBefore: job.doneBefore ?? null } : {}
    try {
      writeJson(argsFile(), { ...readOr(argsFile(), {}), [cmd]: OWN_ARGS })
      if (cmd === 'render') writeJson(file('builder-seen.json'), { n: await builderReadInClone(relayOf(OWN_ARGS)) })
      startWorker(cmd, carried)
    } catch (e) {
      const why = `the work could not be started in the background: ${e.message}. Run the same line once more: ${SAME_LINE(cmd)}. If it says this again, write an entry with this report and wait for a Builder entry`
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
      let text = ''
      try {
        text = fs.readFileSync(file(`report-${cmd}.txt`), 'utf8')
      } catch {}
      if (text) printReport(cmd, text)
      end(job.verdict === 'PASS' ? 'PASS' : 'FAIL', job.why, job.where ?? [])
    }
    // another line said the stop of this work already: this line says the same and counts nothing
    if (job.state === 'stopped' && job.cmd === cmd) end('FAIL', job.why ?? `"${cmd}" was stopped before it ended. Nothing finished is lost. Run the same line again and it carries on: ${SAME_LINE(cmd)}`, [{ label: 'THE REPORT', path: file(`report-${cmd}.txt`) }])
    if (job.state === 'running' && job.pid && !X.alive(job.pid)) {
      const dead = job.id
      await sleep(1500)
      job = readOr(jobFile()) ?? job
      // the record on disk rules: the work may have ended well, or another line may have started it again meanwhile
      if (job.id !== dead || job.state !== 'running' || X.alive(job.pid)) continue
      await stopEnd(cmd, job, 'gone')
    }
    if (job.state === 'starting' && Date.now() - t0 > 90000) {
      let said = ''
      try {
        said = fs.readFileSync(file(`job-${cmd}.stderr`), 'utf8').trim().split(/\r?\n/).slice(-6).join(' / ')
      } catch {}
      writeJson(jobFile(), { ...job, state: 'stopped', ended: new Date().toISOString() })
      const why = `the work did not start in the background within 90 s${said ? `. It wrote: ${said}` : ''}. Run the same line once more: ${SAME_LINE(cmd)}. If it says this again, write an entry with this report and wait for a Builder entry`
      end('FAIL', why, await deathReport(cmd, why))
    }
    // a new Builder entry ends the watching at once, so that it is read; the work goes on
    if (cmd === 'render' && job.state === 'running') {
      const told = readOr(file('builder-seen.json'))?.n ?? null
      const now = readOr(file('render.json'))
      if (now?.job === job.id && Number.isInteger(now.builderLast) && (told === null || now.builderLast > told)) {
        writeJson(file('builder-seen.json'), { n: now.builderLast })
        if (told !== null) {
          writeJson(seenFile(), { id: job.id, offset: from, shown: false })
          end('RUNNING', `${F.newBuilderWords(told, now.builderLast)} and the render goes on in the background. Read ${now.builderLast - told > 1 ? 'the new entries' : 'the new entry'} as the channel's README says, then run the same line again: ${SAME_LINE(cmd)}`)
        }
      }
    }
    if (Date.now() > until) {
      writeJson(seenFile(), { id: job.id, offset: from, shown: false })
      const b = readOr(beatFile())
      end('RUNNING', `"${cmd}" is still at work in the background and nothing is wrong${b?.id === job.id && b.line ? ` (${b.line})` : ''}. Run the same line again to go on following it: ${SAME_LINE(cmd)}`)
    }
    await sleep(1000)
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Where the work stands. It reads the records and starts nothing, so it may be run at any time, beside work in the
// background too.

async function status() {
  fs.mkdirSync(H, { recursive: true })
  const Film = await import('./lib/handoff-render.mjs')
  const now = Film.readCheckout()
  const job = readOr(jobFile())
  const working = job?.state === 'running' && !!job.pid && X.alive(job.pid)
  const args = readOr(argsFile(), {})
  const relay = ['render', 'approve', 'check', 'test'].map((w) => relayOf(args[w] ?? [])).find(Boolean)
  const plan = F.statusPlan({ head: now.head, pin: readOr(file('pin.json')), ended: readOr(file('ended.json'), {}), test: readOr(file('test.json')), check: readOr(file('check.json')), approvals: { render: readOr(file('approve-render.json')), send: readOr(file('approve-send.json')) }, ...(relay ? { relay: L.lineWord(relay) } : {}), line: X.toolLine })
  const drawn = readOr(file('render.json'))
  const lines = [
    `clone      ${rel()}`,
    `head       ${now.head || 'not read'}`,
    `engine     ${now.engine || 'not read'}, the finals' mark is ${now.marks?.engine ?? 'not read'}`,
    `plan hash  ${now.planSha256 || 'not read'}`,
    `at work    ${working ? `"${job.cmd}" in the background since ${job.started}` : 'nothing in the background'}`,
    ...(drawn ? [`the render ${drawn.done} of ${drawn.total} pictures of the cut drawn, ${drawn.piecesDone} of ${drawn.pieces} pieces encoded, as of ${drawn.time}`] : []),
    '',
    ...plan.lines,
  ]
  const sentence = working ? `"${job.cmd}" is at work in the background. Follow it with: ${SAME_LINE(job.cmd)}` : `the records stand at step ${plan.step}, ${plan.word}. Next line: ${plan.line}`
  const text = [`${L.TITLE}: the render handoff, "status"`, `written    ${new Date().toISOString()}`, '-'.repeat(100), ...lines, '-'.repeat(100), L.verdictLine('PASS', sentence), ''].join('\n')
  fs.writeFileSync(file('report-status.txt'), text)
  printReport('status', text)
  end('PASS', sentence, [{ label: 'THE REPORT', path: file('report-status.txt') }])
}

// ---------------------------------------------------------------------------------------------------------------------

async function main() {
  const given = F.filmArgs(process.argv.slice(2))
  if ('problem' in given) end('FAIL', given.problem)
  let T
  try {
    T = L.testSwitches(process.env[L.TEST_VARIABLE])
  } catch (e) {
    end('FAIL', e.message)
  }
  const cmd = given.word
  if (cmd === 'status') return status()
  if (given.worker) return worker(cmd, T)
  if (LONG.includes(cmd) && !T.inline) return foreground(cmd, T)
  // the short words, in the foreground. A long word that is at work in the background is not disturbed.
  const job = readOr(jobFile())
  if (!LONG.includes(cmd) && cmd !== 'doctor' && job?.state === 'running' && job.pid && X.alive(job.pid)) end('FAIL', `"${job.cmd}" is still at work in the background. Follow it to its end first: ${SAME_LINE(job.cmd)}`)
  if (cmd === 'doctor' && job?.state === 'running' && job.pid && X.alive(job.pid)) end('FAIL', `"${job.cmd}" is still at work in the background and holds the browser, so the doctor does not run beside it. Follow it to its end first: ${SAME_LINE(job.cmd)}`)
  // a short word prints its report once, at its end; a long word run in the foreground by the tool's tests prints as it goes
  const ctx = makeCtx(cmd, T, { background: false, live: LONG.includes(cmd) })
  ctx.note(`===== ${cmd} started in the foreground, process ${process.pid} =====`)
  // A short word answers inside the limit the handoff file names, whatever it waits for: a word that has not ended
  // by then is ended here with a report of its own and a last line, and what it started is ended with it.
  if (!LONG.includes(cmd)) {
    const limit = T.stop > 0 ? T.stop : SHORT_SECONDS
    setTimeout(() => {
      const why = `"${cmd}" did not end within ${limit >= 120 ? `${Math.round(limit / 60)} minutes` : `${limit} s`} on this machine, which it should, and was ended here with all it started. Nothing of the film is lost. Write an entry with this report and wait for a Builder entry`
      ctx.note(`===== ${cmd} ended by the tool: it did not end within ${limit} s =====`)
      deathReport(cmd, why, { died: false, lines: ctx.lines })
        .then((where) => {
          // what the word started is ended with it: the tools on record, each by its number and its start, and the
          // browsers this clone recorded with a profile of its own
          const kids = readOr(file('children.json'), [])
          if (Array.isArray(kids)) for (const child of kids) killTree(child)
          try {
            X.stopLeftBrowsers(H)
          } catch {}
          end('FAIL', why, where)
        })
        .catch(() => end('FAIL', why))
    }, limit * 1000).unref()
  }
  const done = await carryOut(cmd, ctx)
  printReport(cmd, done.text)
  end(done.state, done.why, done.where)
}

main().catch((e) => {
  console.error(e?.stack ?? e)
  end('FAIL', `the tool itself stopped on an error: ${String(e?.message ?? e).split('\n')[0]}`)
})
