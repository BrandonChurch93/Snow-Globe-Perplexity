import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import diagnostics from 'node:diagnostics_channel'
import { rel } from './paths.mjs'
import * as Place from './handoff-place.mjs'

export const PROFILE_ENV = 'SHOWCASE_HANDOFF_PROFILE_ROOT'
export const profileRoot = (work) => path.join(work, 'browser-profiles')
const browserRecords = (work) => path.join(work, 'browser-processes')
const validPid = (pid) => Number.isSafeInteger(pid) && pid > 1
const normalPath = (file) => process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file)
const samePath = (a, b) => normalPath(a) === normalPath(b)

// A machine that draws with all it has starts PowerShell slowly. A browser that could not be read in time cannot be
// started at all (rememberBrowser), so the reading is given half a minute; a reading that fails ends nothing.
export const WINDOWS_PROCESS_MS = 30000
function windowsProcess(script) {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  const r = spawnSync(exe, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { encoding: 'utf8', timeout: WINDOWS_PROCESS_MS, windowsHide: true })
  return r.status === 0 ? r.stdout.trim() : ''
}

const winHandle = (pid) => `
$ErrorActionPreference = 'Stop'
$p = Get-Process -Id ${pid}
$null = $p.Handle
$started = $p.StartTime.ToUniversalTime().Ticks.ToString()
`

function processInfo(pid, command = false) {
  if (!validPid(pid)) return null
  try {
    if (process.platform === 'win32') {
      const started = windowsProcess(`${winHandle(pid)}\n$started`)
      return /^\d+$/.test(started) ? { started } : null
    }
    if (process.platform === 'linux') {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
      const fields = stat.slice(stat.lastIndexOf(') ') + 2).split(' ')
      const birth = fields[19]
      const boot = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()
      if (fields[0] === 'Z' || !/^\d+$/.test(birth) || !boot) return null
      const args = command ? fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0') : null
      return { started: `${boot}:${birth}`, args }
    }
    const r = spawnSync('/bin/ps', ['-ww', '-p', String(pid), '-o', 'state=', '-o', 'lstart=', '-o', 'command='], { encoding: 'utf8', timeout: 5000, env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } })
    if (r.status !== 0) return null
    const m = /^\s*(\S+)\s+(\w+ \w+ +\d+ \d\d:\d\d:\d\d \d+)\s+(.+)$/.exec(r.stdout.trim())
    return m && !m[1].includes('Z') ? { started: m[2], command: m[3] } : null
  } catch {
    return null
  }
}

export const processStart = (pid) => processInfo(pid)?.started ?? null

function winMatches(record, stop, profile) {
  if (!/^\d+$/.test(record.started)) return false
  const checkProfile = profile ? String.raw`
$arg = '--user-data-dir=' + [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(profile).toString('base64')}'))
$line = (Get-CimInstance Win32_Process -Filter 'ProcessId = ${record.pid}').CommandLine
$exactArg = [Regex]::Escape($arg)
if ($line -notmatch ('(?:^|\s)(?:"' + $exactArg + '"|' + $exactArg + ')(?=\s|$)')) { exit 1 }
` : ''
  return windowsProcess(`${winHandle(record.pid)}
if ($started -cne '${record.started}') { exit 1 }
${checkProfile}
if ($p.HasExited) { exit 1 }
${stop ? '$p.Kill()' : ''}
'matched'
`) === 'matched'
}

/** A process number alone proves nothing: a recycled number belongs to whoever started it next. */
export function stopVerifiedProcess(record, { stop = true, profile = null } = {}) {
  if (!validPid(record?.pid) || record.pid === process.pid || typeof record.started !== 'string' || !record.started) return false
  try {
    if (process.platform === 'win32') return winMatches(record, stop, profile)
    const seen = processInfo(record.pid, !!profile)
    if (!seen || seen.started !== record.started) return false
    if (profile) {
      const arg = `--user-data-dir=${profile}`
      const quoted = arg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const macMatch = () => new RegExp(`(?:^|\\s)${quoted}(?=\\s+--|$)`).test(seen.command)
      if (!(seen.args ? seen.args.includes(arg) : macMatch())) return false
    }
    if (stop) process.kill(record.pid, 'SIGKILL')
    return true
  } catch {
    return false
  }
}

const validProfile = (work, profile) => typeof profile === 'string' && path.isAbsolute(profile) && samePath(path.dirname(profile), profileRoot(work)) && /^playwright_chromiumdev_profile-[A-Za-z0-9_-]+$/.test(path.basename(profile))

/**
 * @param {string} work the handoff's folder of work
 * @param {number} pid the number of the browser
 * @param {string} profile the folder of its profile
 * @param {() => boolean} [ended] order 430 b: whether this process knows by the browser's own handle that the
 *   browser is gone (Node reported its end, or it was ended through that handle)
 */
export function rememberBrowser(work, pid, profile, ended = () => false) {
  const record = { pid, started: processStart(pid), profile }
  if (!validProfile(work, profile) || !stopVerifiedProcess(record, { stop: false, profile })) throw new Error('the handoff could not verify its browser process and profile')
  const folder = browserRecords(work)
  const file = path.join(folder, `${pid}.json`)
  // the folder of these records is a tree of the tool, named in the record of its trees before it is made
  Place.makeTree(work, folder)
  // order 422, point 2: the record is made new beside its place and moved onto it, in a folder that is a real
  // folder; a link, a folder or anything that is not a plain file at its path is in the way and is not written
  Place.putFile(file, JSON.stringify(record))
  // Order 430 c: the record goes only when the process under it is gone. When the browser hangs up, its process
  // may still live for a moment, or for good where it does not close: the number is looked at then, a few times
  // after, and once more when this process ends. A record whose process still lives then stays for the sweep,
  // which ends that process by its number, its start and its profile, or names it and leaves it
  const take = () => {
    try {
      // a browser that this process knows to be gone by its own handle is gone, whatever lies under its number now
      // (it stays there, ended and not yet taken, until this process has read its end)
      if (!ended() && numberLives(pid)) return false
      // read and taken away only where a plain file lies there: a link is not read as the record and not removed
      if (Place.whatLies(file) !== 'file') return true
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (saved.pid === pid && saved.started === record.started && saved.profile === profile) Place.takeAway(file)
    } catch {}
    return true
  }
  // Order 430 b: the look when this process ends is set from the start, and not only once the browser has hung
  // up: a tool that ends while its Chrome is open ends that Chrome itself first (`endHeldNow`), and the record of
  // a Chrome that is gone by then goes with it
  lastLooks.add(take)
  if (!lastLooksHooked) {
    lastLooksHooked = true
    process.once('exit', () => {
      for (const look of lastLooks) look()
    })
  }
  return () => {
    if (take()) return void lastLooks.delete(take)
    const looks = [50, 250, 1000, 3000]
    const again = () => {
      if (take()) lastLooks.delete(take)
      else if (looks.length) setTimeout(again, looks.shift()).unref()
    }
    setTimeout(again, looks.shift()).unref()
  }
}

/** The records whose browser still lived when it hung up: each is looked at once more when this process ends. */
const lastLooks = new Set()
let lastLooksHooked = false

/** Whether any process lives under this number. It says nothing of which one: a number alone proves no more. */
const numberLives = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e?.code === 'EPERM'
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Order 430 c: an end is said only after it happened, and no process that lives is forgotten.
// One. Who lives under the number of a record is read first (`whoLives`), and nothing is sent for that. The end
// goes only to a process that is shown to be the one of the record, and after it the number is looked at until
// no such process lives there (`endRecorded`). Only then does anything say that the process was ended.
// Two. A record goes only when the process under it is gone. Where a process lives and is left, its record stays
// and names why; where the process under the number is shown not to be the one of the record, that is said with
// the number before the record goes.

const sleepNow = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/** What lives under a number: `{ gone: true }`, `{ unread: why }`, or its start with its arguments or its command. */
function seenProcess(pid, command = false) {
  if (process.platform === 'linux') {
    let stat
    try {
      stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
    } catch (e) {
      return e?.code === 'ENOENT' || e?.code === 'ESRCH' ? { gone: true } : { unread: `what the system holds of it could not be read (${e?.code ?? String(e?.message ?? e).split('\n')[0]})` }
    }
    const fields = stat.slice(stat.lastIndexOf(') ') + 2).split(' ')
    // a process that has ended and only waits to be collected by its parent does not live
    if (fields[0] === 'Z' || fields[0] === 'X') return { gone: true }
    let boot = ''
    try {
      boot = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()
    } catch {}
    if (!/^\d+$/.test(fields[19] ?? '') || !boot) return { unread: 'the system did not give its start' }
    let args = null
    if (command) {
      try {
        args = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')
      } catch (e) {
        // it ended between the two readings
        if (e?.code === 'ENOENT' || e?.code === 'ESRCH') return { gone: true }
        return { unread: `its command could not be read (${e?.code ?? String(e?.message ?? e).split('\n')[0]})` }
      }
    }
    return { started: `${boot}:${fields[19]}`, args }
  }
  const r = spawnSync('/bin/ps', ['-ww', '-p', String(pid), '-o', 'state=', '-o', 'lstart=', '-o', 'command='], { encoding: 'utf8', timeout: 5000, env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } })
  if (r.error) return { unread: `the system's list of processes could not be asked (${r.error.code ?? String(r.error.message).split('\n')[0]})` }
  // ps ends with 1 and says nothing where no process has the number
  if (r.status !== 0) return String(r.stdout ?? '').trim() === '' && r.status === 1 ? { gone: true } : { unread: `the system's list of processes did not answer for it (ps ended with ${r.status})` }
  const m = /^\s*(\S+)\s+(\w+ \w+ +\d+ \d\d:\d\d:\d\d \d+)\s+(.+)$/.exec(String(r.stdout).trim())
  if (!m) return { unread: 'what the system said of it could not be read' }
  return m[1].includes('Z') ? { gone: true } : { started: m[2], command: m[3] }
}

/** The same on Windows, in one reading: the number, its start against the record's, and the profile where one is given. */
function winWho(record, profile) {
  const checkProfile = profile ? String.raw`
$arg = '--user-data-dir=' + [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(profile).toString('base64')}'))
$line = (Get-CimInstance Win32_Process -Filter 'ProcessId = ${record.pid}').CommandLine
if ($null -eq $line) { 'unread-line'; exit 0 }
$exactArg = [Regex]::Escape($arg)
if ($line -notmatch ('(?:^|\s)(?:"' + $exactArg + '"|' + $exactArg + ')(?=\s|$)')) { 'other-profile'; exit 0 }
` : ''
  return windowsProcess(`
$ErrorActionPreference = 'Stop'
try { $p = Get-Process -Id ${record.pid} } catch { if ($_.FullyQualifiedErrorId -like 'NoProcessFoundForGivenId*') { 'gone' } else { 'unread' }; exit 0 }
try {
  $null = $p.Handle
  $started = $p.StartTime.ToUniversalTime().Ticks.ToString()
} catch {
  $over = $false
  try { $over = $p.HasExited } catch {}
  if ($over) { 'gone' } else { 'unread' }
  exit 0
}
if ($p.HasExited) { 'gone'; exit 0 }
if ($started -cne '${record.started}') { 'other-start ' + $started; exit 0 }
${checkProfile}
'same'
`)
}

const NO_START = 'its record holds no start, so the tool cannot show whether the process that lives under the number is the one of the record'
/** How far after the time a record was left the start of a process must lie to show that it is another one, in milliseconds. */
export const LEFT_AFTER_MS = 5000
/**
 * Order 410, MUST 1: a record that holds no start, of a process that was left alive at `left.time`. The process
 * of the record lived at that time. So a process that lives under the number now and that started after that
 * time is another one: the number was given out again, as after a restart of the machine. Without this such a
 * record would hold every line back for good, since no line starts work beside a process that was left.
 * @param {string | null | undefined} seen the start of the process that lives under the number now, as the system gives it
 * @param {{ left?: { time?: string } } | null | undefined} record
 * @returns {string} why it is another one, or '' where that is not shown
 */
function startedAfterLeft(seen, record) {
  const left = Date.parse(String(record?.left?.time ?? ''))
  const at = startedAt(seen ?? null)
  if (!Number.isFinite(left) || at === null || !(at > left + LEFT_AFTER_MS)) return ''
  return `its record holds no start, and it started after the tool had left the process of the record alone (it started at ${new Date(at).toISOString()}, and the record was left at ${new Date(left).toISOString()})`
}
const otherStart = (seen, record) => `it started at another time than the record says (its start reads ${seen}, and the record says ${record.started})`
const otherProfile = (profile) => `it does not carry the folder of the record's profile as an argument (${profile})`

/**
 * Who lives under the number of a record. It is read and nothing is sent.
 * - `gone`: no process lives under the number.
 * - `same`: the process there started when the record says, and carries the record's profile where one is given.
 * - `other`: it is shown not to be the one of the record: it started at another time, or does not carry the profile.
 * - `unshown`: a process lives there and the tool cannot show which it is; `why` says what could not be read.
 * Order 410, MUST 1: a record with no start that was left alive at a time (`left.time`) is shown to be `other`
 * where the process under its number started after that time.
 * @param {{ pid?: number, started?: string | null, left?: { time?: string } } | null | undefined} record
 * @param {{ profile?: string | null }} [o]
 * @returns {{ is: 'gone' | 'same' | 'other' | 'unshown', pid: number, why: string }}
 */
export function whoLives(record, { profile = null } = {}) {
  const pid = /** @type {number} */ (record?.pid)
  if (!validPid(pid)) return { is: 'gone', pid, why: 'the record names no number of a process' }
  const started = typeof record?.started === 'string' ? record.started : ''
  try {
    if (process.platform === 'win32') {
      // a number under which nothing lives needs no reading of a start
      if (!numberLives(pid)) return { is: 'gone', pid, why: '' }
      if (!/^\d+$/.test(started)) {
        const after = startedAfterLeft(processStart(pid), record)
        return after ? { is: 'other', pid, why: after } : { is: 'unshown', pid, why: NO_START }
      }
      const said = winWho({ pid, started }, profile)
      if (said === 'gone') return { is: 'gone', pid, why: '' }
      if (said === 'same') return { is: 'same', pid, why: '' }
      if (said.startsWith('other-start')) return { is: 'other', pid, why: otherStart(said.slice('other-start'.length).trim(), { started }) }
      if (said === 'other-profile') return { is: 'other', pid, why: otherProfile(profile) }
      return { is: 'unshown', pid, why: said === 'unread-line' ? 'its command could not be read' : 'the system did not give its start' }
    }
    const seen = seenProcess(pid, !!profile)
    if (seen.gone) return { is: 'gone', pid, why: '' }
    if (seen.unread) return { is: 'unshown', pid, why: seen.unread }
    if (!started) {
      const after = startedAfterLeft(seen.started, record)
      return after ? { is: 'other', pid, why: after } : { is: 'unshown', pid, why: NO_START }
    }
    if (seen.started !== started) return { is: 'other', pid, why: otherStart(seen.started, { started }) }
    if (profile) {
      const arg = `--user-data-dir=${profile}`
      const quoted = arg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const carries = seen.args ? seen.args.includes(arg) : new RegExp(`(?:^|\\s)${quoted}(?=\\s+--|$)`).test(seen.command ?? '')
      if (!carries) return { is: 'other', pid, why: otherProfile(profile) }
    }
    return { is: 'same', pid, why: '' }
  } catch (e) {
    return { is: 'unshown', pid, why: `it could not be read (${String(e?.message ?? e).split('\n')[0]})` }
  }
}

/** How long the tool looks for a process to be gone after it sent the end, in milliseconds. */
export const END_LOOK_MS = 5000

/**
 * Ends the process of a record where it is shown to be the one of the record, and looks until it is gone.
 * - `gone`: no process lived under the number; nothing was sent.
 * - `other`: the process there is shown not to be the record's; nothing was sent.
 * - `ended`: the end was sent to the record's process, and it was looked at and found gone.
 * - `left`: a process lives there and is left: it could not be shown to be the record's, or it lives on after the end.
 * @param {{ pid?: number, started?: string | null } | null | undefined} record
 * @param {{ profile?: string | null, wait?: number }} [o]
 * @returns {{ is: 'gone' | 'other' | 'ended' | 'left', pid: number, why: string }}
 */
export function endRecorded(record, { profile = null, wait = END_LOOK_MS } = {}) {
  const first = whoLives(record, { profile })
  if (first.is === 'gone' || first.is === 'other') return first
  if (first.is === 'unshown') return { is: 'left', pid: first.pid, why: first.why }
  const sent = stopVerifiedProcess(record, { profile })
  const until = Date.now() + wait
  for (;;) {
    const now = whoLives(record, { profile })
    if (now.is === 'gone' || now.is === 'other') return sent ? { is: 'ended', pid: first.pid, why: '' } : now
    if (!sent) return { is: 'left', pid: first.pid, why: now.is === 'unshown' ? now.why : 'the end could not be sent to it' }
    if (Date.now() >= until) return { is: 'left', pid: first.pid, why: `the tool sent it the end and it still lives after ${Math.round(wait / 1000)} s` }
    sleepNow(process.platform === 'win32' ? 250 : 50)
  }
}

/** What the sweep calls a process that a tool on record had started, and that it found under that tool. */
export const A_STARTED = 'a process that a tool of this tool had started'

/**
 * Order 410, MUST 1 (ruling 2 g): what hangs under the process of a record that is shown to be the record's own:
 * every process that carries its number as the number of its parent, what those started, and so on down. Each is
 * read with its start. A process is the tool's to end (`own`) where its start was read and is not before the start
 * of the process above it: a number is given out again, so a process that is older than the one under the number
 * of its parent was started by another, and is neither the tool's nor named, with all that hangs under it. A
 * process is `unshown`, with why, where its start could not be read; what hangs under an unshown process is
 * unshown too, for nothing then shows who started it. This process and the ones it comes from are never among
 * them, and nothing is taken where the record names one of those. `spare` are numbers that were looked at before
 * and left alone (the browsers on record that the sweep left): they are not taken, with all that hangs under them.
 * It is read and nothing is sent.
 * What is not found: a process that a tool started and that is no longer under it. Linux and macOS hand a process
 * whose parent is gone on to another one, so what a tool started is found only while that tool, and every process
 * between the two, lives.
 * @param {{ pid: number, started: string }} record the tool, shown to live under its number with this start
 * @param {{ table?: typeof processTable, facts?: typeof processFacts, self?: number, system?: string, spare?: Iterable<number> }} [seam]
 *   the list, the facts, this process and the system from outside, for the tool's own tests
 * @returns {{ own: { pid: number, started: string }[], unshown: { pid: number, why: string }[] } | null} `own`
 *   from the top down, each after the one above it. Null where the system could not be asked for its processes
 */
export function startedUnder(record, { table = processTable, facts = processFacts, self = process.pid, system = process.platform, spare = [] } = {}) {
  const all = table()
  if (!all) return null
  const above = aboveOf(all, self)
  if (record.pid === self || above.has(record.pid)) return { own: [], unshown: [] }
  const spared = new Set(spare)
  const picked = new Set([record.pid])
  /** @type {number[]} */
  const order = []
  for (let grew = true; grew; ) {
    grew = false
    for (const r of all) {
      if (picked.has(r.pid) || !picked.has(r.parent) || r.pid === self || above.has(r.pid) || spared.has(r.pid) || !validPid(r.pid)) continue
      picked.add(r.pid)
      order.push(r.pid)
      grew = true
    }
  }
  if (!order.length) return { own: [], unshown: [] }
  const rows = facts([record.pid, ...order], all)
  if (!rows) return null
  const by = new Map(rows.map((r) => [r.pid, r]))
  const grain = startGrain(system)
  const top = by.get(record.pid)
  /** @type {Map<number, number | null>} the processes that are shown, each with its start in milliseconds */
  const shown = new Map([[record.pid, top && top.started === record.started ? top.startedMs : startedAt(record.started)]])
  const dark = new Set()
  const own = []
  const unshown = []
  for (const pid of order) {
    const r = by.get(pid)
    if (!r) {
      // no row: it is gone by now, or the system does not let this user read it. One that still lives is named
      const listed = all.find((x) => x.pid === pid)
      if (listed && numberLives(pid) && (shown.has(listed.parent) || dark.has(listed.parent))) {
        dark.add(pid)
        unshown.push({ pid, why: NO_START_READ })
      }
      continue
    }
    if (dark.has(r.parent)) {
      dark.add(pid)
      unshown.push({ pid, why: `the process above it (${r.parent}) could not be shown to be the tool's, so nothing shows who started this one` })
      continue
    }
    // the process under the number of its parent is none of this tree by now
    if (!shown.has(r.parent)) continue
    const from = shown.get(r.parent)
    if (r.startedMs === null || !r.started || from === null || from === undefined) {
      dark.add(pid)
      unshown.push({ pid, why: r.startedMs === null || !r.started ? NO_START_READ : `the start of the process above it (${r.parent}) could not be read as a time, so the tool cannot show that that process started this one` })
      continue
    }
    // older than the process under the number of its parent: another process had that number when this one began
    if (r.startedMs + grain < from) continue
    shown.set(pid, r.startedMs)
    own.push({ pid, started: r.started })
  }
  return { own, unshown }
}
const NO_START_READ = 'its start could not be read, so the tool cannot show that it is the process that was looked at'

/**
 * Order 410, MUST 1 (ruling 2 g): ends the tool of a record and all that it started, each one only as the very
 * process that was looked at, by its number and its start, and looks until each is gone. What the tool started
 * is read while the tool still lives, from the top down, and the ends go out in that order, the tool first, so
 * that nothing that is ended can start another one for the loss of a process under it.
 * - `root` is what became of the tool itself, as `endRecorded` says it: `gone`, `other`, `ended` or `left`.
 * - `ended`: the numbers of what it had started that got the end and were found gone.
 * - `left`: what it had started that lives and is left: it could not be shown to be the tool's, or it lives on
 *   after the end. Each with its number, its start where one was read, and why.
 * Where the processes of this machine cannot be read, nothing is ended: the tool of the record is left alive with
 * whatever it started, and `root` says so. A process that cannot be verified is never ended.
 * @param {{ pid?: number, started?: string | null } | null | undefined} record
 * @param {{ wait?: number, spare?: Iterable<number>, seam?: { table?: typeof processTable, facts?: typeof processFacts, self?: number, system?: string, who?: typeof whoLives, signal?: typeof endSameProcesses } }} [o]
 *   `seam`: the list, the facts, the look at one number and the signal from outside, for the tool's own tests
 * @returns {{ root: { is: 'gone' | 'other' | 'ended' | 'left', pid: number, why: string }, ended: number[], left: { pid: number, started: string | null, why: string }[] }}
 */
export function endRecordedTree(record, { wait = END_LOOK_MS, spare = [], seam = {} } = {}) {
  const { who = whoLives, signal = endSameProcesses, table = processTable, facts = processFacts, ...rest } = seam
  const first = who(record)
  if (first.is === 'gone' || first.is === 'other') return { root: first, ended: [], left: [] }
  if (first.is === 'unshown') return { root: { is: 'left', pid: first.pid, why: first.why }, ended: [], left: [] }
  const top = { pid: first.pid, started: /** @type {string} */ (record?.started) }
  const under = startedUnder(top, { table, facts, spare, ...rest })
  if (!under) return { root: { is: 'left', pid: first.pid, why: 'the processes of this machine could not be read, so the tool does not know what this one started, and it ends no process whose tree it cannot read' }, ended: [], left: [] }
  const all = [top, ...under.own]
  const sent = signal(all)
  // one look at all of them: the list of the machine and the facts of these numbers, or each number by itself
  // where the list cannot be read
  const look = () => {
    const list = table()
    const rows = list ? facts(all.map((r) => r.pid), list) : null
    if (!rows) return new Map(all.map((r) => [r.pid, who(r)]))
    const by = new Map(rows.map((r) => [r.pid, r]))
    return new Map(all.map((r) => {
      const row = by.get(r.pid)
      if (!row) return [r.pid, { is: 'gone', pid: r.pid, why: '' }]
      if (!row.started) return [r.pid, { is: 'unshown', pid: r.pid, why: NO_START_READ }]
      return [r.pid, row.started === r.started ? { is: 'same', pid: r.pid, why: '' } : { is: 'other', pid: r.pid, why: otherStart(row.started, r) }]
    }))
  }
  const until = Date.now() + wait
  let now = look()
  while ([...now.values()].some((w) => w.is === 'same' || w.is === 'unshown') && Date.now() < until) {
    sleepNow(process.platform === 'win32' ? 250 : 50)
    now = look()
  }
  const after = (r) => {
    const w = /** @type {{ is: string, pid: number, why: string }} */ (now.get(r.pid))
    const how = sent.get(r.pid)
    if (w.is === 'gone' || w.is === 'other') return how === 'ended' ? { is: 'ended', pid: r.pid, why: '' } : { is: w.is, pid: r.pid, why: w.why }
    if (w.is === 'unshown') return { is: 'left', pid: r.pid, why: w.why }
    return { is: 'left', pid: r.pid, why: how === 'ended' ? `the tool sent it the end and it still lives after ${Math.round(wait / 1000)} s` : 'the end could not be sent to it' }
  }
  const root = /** @type {{ is: 'gone' | 'other' | 'ended' | 'left', pid: number, why: string }} */ (after(top))
  const ended = []
  const left = under.unshown.map((u) => ({ pid: u.pid, started: /** @type {string | null} */ (null), why: u.why }))
  for (const r of under.own) {
    const a = after(r)
    if (a.is === 'ended') ended.push(r.pid)
    else if (a.is === 'left') left.push({ pid: r.pid, started: r.started, why: a.why })
  }
  return { root, ended, left }
}

/** What the tool says of a process that lives under the number of a record and is shown not to be the record's. */
export const otherSays = (what, r, then = 'the record is taken away') => `the record of ${what} names process ${r.pid}, and the process that lives under that number now is not the one of the record: ${r.why}. It is not this tool's and it is left alone; ${then}`
/** What the tool says of a process on record that lives and is left. */
export const leftSays = (what, r) => `process ${r.pid}, on record as ${what}, lives and is left alone: ${r.why}. Its record stays`
export const A_BROWSER = 'a browser of this tool'
export const A_TOOL = 'a tool that this tool started'

/** The records of browsers of this clone: each file with what it holds, where it is a record of the tool. */
function browserRecordsOf(work) {
  if (!work) return []
  const folder = browserRecords(work)
  let names
  try { names = fs.readdirSync(folder) } catch { return [] }
  const out = []
  for (const name of names) {
    if (!/^\d+\.json$/.test(name)) continue
    const file = path.join(folder, name)
    try {
      if (!fs.lstatSync(file).isFile()) continue
      const record = JSON.parse(fs.readFileSync(file, 'utf8'))
      // order 422, point 2: only a record of the tool is taken away: one that names the process of its own file
      // name and a profile of this clone. A file of that name that is no such record is left where it lies
      if (!(name === `${record?.pid}.json` && validProfile(work, record.profile))) continue
      out.push({ file, record })
    } catch {}
  }
  return out
}

/**
 * The sweep of the browsers on record (order 430 c). Each is ended where it is shown to be the record's, and looked
 * at until it is gone. A record goes when its process is gone; where the process under its number is another one,
 * `say` is given the sentence with the number before the record goes; where a process lives and is left, the
 * record stays, marked with why, and `say` is given its number and why.
 * @param {string} work
 * @param {{ say?: (sentence: string) => void }} [o]
 * @returns {{ ended: number[], gone: number[], other: { pid: number, why: string }[], left: { pid: number, why: string }[] }}
 */
export function sweepBrowsers(work, { say = () => {} } = {}) {
  const out = { ended: [], gone: [], other: [], left: [] }
  for (const { file, record } of browserRecordsOf(work)) {
    try {
      const r = endRecorded(record, { profile: record.profile })
      if (r.is === 'left') {
        out.left.push({ pid: r.pid, why: r.why })
        say(leftSays(A_BROWSER, r))
        try {
          // order 410, MUST 1: the time at which it was left first stays, so that a process that started after
          // it is shown to be another one
          Place.putFile(file, JSON.stringify({ pid: record.pid, started: record.started, profile: record.profile, left: { why: r.why, time: firstLeft(record) } }))
        } catch {}
        continue
      }
      if (r.is === 'other') {
        out.other.push({ pid: r.pid, why: r.why })
        say(otherSays(A_BROWSER, r))
      } else out[r.is].push(r.pid)
      Place.takeAway(file)
    } catch {}
  }
  return out
}

/** Order 410, MUST 1: the time at which the process of a record was left alive first: the one on record, else now. */
export const firstLeft = (record) => (Number.isFinite(Date.parse(String(record?.left?.time ?? ''))) ? String(record.left.time) : new Date().toISOString())

/** The count of browsers on record that the sweep ended and found gone. What it says of the others goes to the line. */
export function endRememberedBrowsers(work) {
  if (!work) return 0
  return sweepBrowsers(work, { say: (sentence) => console.log(sentence) }).ended.length
}

/**
 * Order 430 c: the processes on record that were left and still live, each as a sentence with its number and why.
 * The status says them again for as long as they live. Nothing is sent and nothing is written.
 * @param {string} work
 * @param {{ pid?: number, started?: string | null, left?: { why?: string } }[]} tools the record of the started tools
 */
export function leftAlive(work, tools = []) {
  const out = []
  const lives = (who) => who.is === 'same' || who.is === 'unshown'
  for (const child of Array.isArray(tools) ? tools : []) {
    if (!child?.left) continue
    const who = whoLives(child)
    // order 410, MUST 1: a record that names the tool it hung under (`of`) is of a process that a tool had started
    if (lives(who)) out.push(leftSays(child.of ? A_STARTED : A_TOOL, { pid: who.pid, why: String(child.left.why ?? who.why) }))
  }
  for (const { record } of browserRecordsOf(work)) {
    if (!record.left) continue
    const who = whoLives(record, { profile: record.profile })
    if (lives(who)) out.push(leftSays(A_BROWSER, { pid: who.pid, why: String(record.left.why ?? who.why) }))
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------------
// Order 430 b: no end by tree or by group behind the tool's back.
// The library that starts Chrome ends its child by force where a close does not end within 30 s, where a launch
// fails after the child was started, at a second interrupt, and when this process ends while a Chrome is open. On
// Windows it does so with taskkill, /T and /F on the number of its child (every process that Windows lists in the
// tree under that number), elsewhere with a signal to the group under that number. It does neither where its child
// is closed, or was ended through the child's own handle
// (node_modules/playwright-core/lib/server/utils/processLauncher.js, killProcess).
// So the tool takes hold of that child at the moment it is started (`holdChrome`), and wherever the tool can come
// first it ends that Chrome itself (`endBrowsersOf` with `child`): the library's child through the child's own
// handle, and what that Chrome started by the checked way of order 430 a, each by its number as the very process
// that was looked at. The library's forced path then finds its child ended through its handle and does nothing.
// - A Chrome that does not close within CHROME_CLOSE_MS when it is asked (`closeHeld`; the library waits 30 s).
// - A Chrome that does not open within CHROME_OPEN_MS (`openWithin`; the library waits 180 s, then 30 s more).
// - A Chrome that opened and does not answer the tool's two questions about itself within CHROME_OPEN_MS: it is
//   given up and closed by the tool's own close (the seam, `launchHandoffBrowser`).
// - This process ends, or is interrupted, while a Chrome is open (`endHeldNow`, a listener that runs before the
//   library's own).
// How Chrome is started does not change: the same program, the same arguments, the same way of talking to it.
// The handle is the one Node made for the library's own start: Node reports every process it starts on its
// channel "child_process", and the one that carries the folder of this Chrome's profile as one whole argument is
// the library's child.
// The library asks one thing of its child before it ends it by tree or by group: whether the child is closed, or
// was ended through its handle (`killed`). A child that ended by itself is gone, but the library takes it for open
// until all its pipes are closed, and in that time its forced path would signal a number whose process is gone. So
// the tool sets that mark on the handle at the moment Node reports the end (`markEnded`), in the same step in
// which the number becomes free: the library then never signals the tree or the group of a number that is gone.
// What the tool cannot come before, and what stays of it: a launch that the library itself gives up while its
// Chrome still lives and before the tool's own time (the tool gets the failure only after the library has ended
// that Chrome its own way); a hard end of this process, in which nothing of it runs any more (the next line of
// the handoff then ends that Chrome by its record, the checked way); and a Node that does not report the processes
// it starts, where the tool has no handle and the library's own close stands as before.

/** How long a Chrome is given to close when the tool asks it to, before the tool ends it itself. The library waits 30 s. */
export const CHROME_CLOSE_MS = 20000
/** How long a Chrome is given to open before the tool ends it itself. The library waits 180 s, and 30 s more to close it. */
export const CHROME_OPEN_MS = (() => {
  // the tool's own tests can shorten it, in the variable that no line of the handoff file names
  const m = /(?:^|,)\s*chrome-open=([1-9]\d*)\s*(?:,|$)/.exec(String(process.env.HANDOFF_TEST ?? ''))
  return m ? Number(m[1]) * 1000 : 150000
})()
/** How long the tool looks for what a Chrome started when this process ends or is interrupted, in milliseconds. */
const LAST_END_MS = 3000

const hasEnded = (child) => child.exitCode !== null || child.signalCode !== null
/**
 * Sets on the handle of a child whose end Node has just reported the mark that the library reads before it ends
 * a child by tree or by group. The process under that number is gone; a signal to it could only reach another one.
 */
function markEnded(child) {
  try {
    child.killed = true
  } catch {}
}

/** The name of the profile folder directly inside `folder` that these arguments carry as one whole argument, or null. */
function profileOfArgs(args, folder) {
  const dir = forRegExp(folder.endsWith(path.sep) ? folder : `${folder}${path.sep}`)
  const whole = new RegExp(`^--user-data-dir=${dir}(${PROFILE_NAME})$`, process.platform === 'win32' ? 'i' : '')
  for (const a of Array.isArray(args) ? args : []) {
    const m = whole.exec(String(a))
    if (m) return m[1]
  }
  return null
}

/**
 * @typedef {{ folder: string, own: boolean, since: number, child: () => import('node:child_process').ChildProcess | null, profile: () => string | null, heard: () => Hold }} Hold
 */
/** The Chromes this process holds that may still be open: looked at when this process ends or is interrupted. */
/** @type {Set<Hold>} */
const holds = new Set()
const INTERRUPTS = /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])

/**
 * Order 430 b, the tool's own end and an interrupt: every Chrome this process holds that is still open is ended
 * here, the library's child through its own handle and what it started by the checked way, before the library's
 * own listener runs. Nothing can be awaited at the end of a process, so the looks follow each other at once.
 */
function endHeldNow() {
  for (const hold of [...holds]) {
    try {
      const child = hold.child()
      if (!child) continue
      // a child that lives is ended through its handle. One that ended by itself, and whose pipes are still open,
      // is not signalled at all: only what it left is looked for, and ended by the checked way
      endBrowsersOfNow(hold.folder, { wait: LAST_END_MS, since: hold.since, program: child.spawnfile, child: hasEnded(child) ? null : child, profile: hold.own ? null : hold.profile() })
    } catch {}
  }
}
const atInterrupt = Object.fromEntries(INTERRUPTS.map((signal) => [signal, () => {
  endHeldNow()
  // where nobody else listens, the interrupt ends this process as it would have without this listener
  if (process.listenerCount(signal) === 1) {
    unwatchEnds()
    process.kill(process.pid, signal)
  }
}]))
/** The tool's listeners are put before every other one, so that they run before the library's. */
function watchEnds() {
  process.off('exit', endHeldNow)
  process.prependListener('exit', endHeldNow)
  for (const signal of INTERRUPTS) {
    process.off(signal, atInterrupt[signal])
    process.prependListener(signal, atInterrupt[signal])
  }
}
function unwatchEnds() {
  process.off('exit', endHeldNow)
  for (const signal of INTERRUPTS) process.off(signal, atInterrupt[signal])
}
function dropHold(hold) {
  holds.delete(hold)
  if (!holds.size) unwatchEnds()
}

/**
 * Order 430 b: takes hold of the Chrome that the library is about to start with its profile directly inside
 * `folder`. Call it before the launch, and `heard()` once the launch has ended one way or the other. `child()` is
 * the library's own child, by the handle Node made for it, or null where no such process was started.
 * @param {string} folder the folder in which the library makes the profile of this Chrome
 * @param {{ own?: boolean }} [o] `own`: the folder was made for this one Chrome alone (the folder of a look), and
 *   is taken away with it; else it holds the profiles of other Chromes too, and only this Chrome's own counts
 * @returns {Hold}
 */
export function holdChrome(folder, { own = false } = {}) {
  /** @type {import('node:child_process').ChildProcess[]} */
  let made = []
  /** @type {import('node:child_process').ChildProcess | null} */
  let found = null
  /** @type {string | null} */
  let name = null
  // Node reports a process at the moment its handle is made, before it is started. The mark and the end of the
  // hold are set right there, so that a Chrome that ends while it is still being launched has them too
  const hear = (message) => {
    const c = message?.process
    if (!c || typeof c.once !== 'function') return
    made.push(c)
    c.once('exit', () => {
      if (hold.child() === c) markEnded(c)
    })
    c.once('close', () => {
      if (hold.child() === c) dropHold(hold)
    })
  }
  let listening = true
  diagnostics.subscribe('child_process', hear)
  /** @type {Hold} */
  const hold = {
    folder,
    own,
    since: Date.now(),
    child() {
      if (found) return found
      for (const c of made) {
        const n = profileOfArgs(c.spawnargs, folder)
        if (!n || !validPid(c.pid)) continue
        found = c
        name = n
        made = []
        break
      }
      return found
    },
    profile() {
      hold.child()
      return name
    },
    heard() {
      if (listening) {
        listening = false
        diagnostics.unsubscribe('child_process', hear)
      }
      // a launch that started no process leaves nothing to hold
      if (!hold.child()) dropHold(hold)
      made = []
      return hold
    },
  }
  holds.add(hold)
  watchEnds()
  return hold
}

/** What the tool says of a Chrome that it ended itself, as the ending measured it (no dot at its end). */
export function heldEndSays(end) {
  const count = (k) => `${k} ${k === 1 ? 'process' : 'processes'}`
  const parts = []
  if (!end.asked) parts.push('the processes of this machine could not be listed, so the tool does not know whether a process of that Chrome is still open')
  else {
    if (end.left.length) parts.push(`${count(end.left.length)} of that Chrome could not be ended (${end.left.join(', ')})`)
    else if (end.ended) parts.push(`${count(end.ended)} of that Chrome ${end.ended === 1 ? 'was' : 'were'} ended, looked for again and found gone`)
    else parts.push('no process of that Chrome was found any more')
    if (end.unshown.length) parts.push(`${count(end.unshown.length)} ${end.unshown.length === 1 ? 'was' : 'were'} left alone, because the tool could not show ${end.unshown.length === 1 ? 'it' : 'them'} to be the Chrome it had started: ${end.unshown.map((u) => `${u.pid} (${u.why})`).join(', ')}`)
  }
  return parts.join('; ')
}

/** Ends the Chrome of a hold: the library's child through its own handle, what it started by the checked way. */
const endHeld = (hold, child) => endBrowsersOf(hold.folder, { since: hold.since, program: child.spawnfile, child, profile: hold.own ? null : hold.profile() })
const childGone = (child) => new Promise((done) => (hasEnded(child) ? done(true) : child.once('exit', () => done(true))))
const after = (ms, value) => {
  let timer
  const wait = new Promise((done) => (timer = setTimeout(() => done(value), ms)))
  return { wait, stop: () => clearTimeout(timer) }
}

/**
 * Order 430 b: closes a Chrome that the tool holds. The library is asked to close it, as before. Where the
 * library's child has not ended within `within`, the tool ends that Chrome itself and says so, before the
 * library's own time for a close (30 s) is over: the library then finds its child ended through its handle, and
 * its forced path does nothing.
 * @param {() => Promise<unknown>} ask the library's own close of that browser
 * @param {Hold} hold
 * @param {{ within?: number, say?: (sentence: string) => void }} [o]
 */
export async function closeHeld(ask, hold, { within = CHROME_CLOSE_MS, say = (sentence) => console.log(sentence) } = {}) {
  let failed = null
  const asked = Promise.resolve().then(ask).then(() => {}, (e) => { failed = e })
  const child = hold.child()
  if (!child) {
    await asked
    if (failed) throw failed
    return
  }
  const late = after(within, false)
  const inTime = await Promise.race([childGone(child), late.wait])
  late.stop()
  if (!inTime && !hasEnded(child)) {
    const end = await endHeld(hold, child)
    say(`Chrome (process ${child.pid}) did not close within ${Math.round(within / 1000)} s when the tool asked it to, so the tool ended it itself: ${heldEndSays(end)}`)
    // the library's own close ends once its child is reported as closed and its profile is taken away. After an
    // end by the tool it is not waited for without end
    const enough = after(10000, null)
    await Promise.race([asked, enough.wait])
    enough.stop()
  } else await asked
  if (failed) throw failed
}

/**
 * Order 430 b: waits for a launch of the library for the tool's own time. A Chrome that has not opened by then is
 * ended by the tool, before the library gives the launch up and ends that Chrome its own way.
 * @param {Promise<any>} launching the library's launch
 * @param {Hold} hold
 * @param {{ within?: number }} [o]
 */
export async function openWithin(launching, hold, { within = CHROME_OPEN_MS } = {}) {
  const late = after(within, null)
  const first = await Promise.race([launching.then((browser) => ({ browser }), (error) => ({ error })), late.wait])
  late.stop()
  if (first) {
    hold.heard()
    if ('error' in first) throw first.error
    return first.browser
  }
  hold.heard()
  // a launch that comes about after all is closed at once: nobody waits for it any more
  launching.then((browser) => browser.close()).catch(() => {})
  const child = hold.child()
  const seconds = Math.round(within / 1000)
  if (!child) throw new Error(`Chrome did not open within ${seconds} s, and no process of it was started that the tool could end`)
  const end = await endHeld(hold, child)
  throw new Error(`Chrome did not open within ${seconds} s, so the tool ended it itself: ${heldEndSays(end)}`)
}

/** The two questions the tool asks a Chrome it opened about itself: the number of its main process and its profile. */
async function aboutItself(browser) {
  const session = await browser.newBrowserCDPSession()
  const [{ processInfo: list }, { arguments: args }] = await Promise.all([
    session.send('SystemInfo.getProcessInfo'),
    session.send('Browser.getBrowserCommandLine'),
  ])
  await session.detach()
  return {
    pid: list.find(({ type }) => type.toLowerCase() === 'browser')?.id,
    profile: args.find((arg) => arg.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length),
  }
}

// Only the handoff uses this branch. It keeps Playwright's normal, temporary browser context and flags.
let launchTail = Promise.resolve()
export function launchHandoffBrowser(chromium, options, wanted) {
  const launch = async () => {
    const work = rel('out', 'work', 'handoff')
    const root = profileRoot(work)
    if (!samePath(root, wanted)) throw new Error('the handoff browser profile must be inside this clone')
    // order 422, point 2: the folder of the profiles is a tree of the tool, named in the record of its trees
    // before it is made, and made never through a link
    Place.makeTree(work, root)
    if (!samePath(root, fs.realpathSync(root))) throw new Error('the handoff browser profile folder points outside its place')
    const saved = { ...process.env }
    const temp = ['TMPDIR', 'TMP', 'TEMP']
    let browser
    // order 430 b: the tool takes hold of the process that the library starts here, so that a Chrome that does not
    // open, or does not close, is ended by the tool and not by the library's forced path
    const hold = holdChrome(root)
    try {
      for (const key of temp) process.env[key] = root
      if (!samePath(root, os.tmpdir())) throw new Error('the handoff could not set the browser profile folder')
      browser = await openWithin(chromium.launch({ ...options, env: options.env ?? saved }), hold)
    } finally {
      hold.heard()
      for (const key of temp) {
        if (saved[key] === undefined) delete process.env[key]
        else process.env[key] = saved[key]
      }
    }
    // every close of this browser, whoever asks for it, goes through the tool's own close
    const ask = browser.close.bind(browser)
    /** @type {Promise<void> | null} */
    let closing = null
    browser.close = (...args) => (closing ??= closeHeld(() => ask(...args), hold))
    try {
      // order 430 b: the two questions the tool asks a Chrome about itself have the tool's own time too. Until they
      // are answered that Chrome has no record, so a Chrome that opened and then answers nothing is given up here
      // and closed by the tool's own close, and not waited for without end
      const late = after(CHROME_OPEN_MS, null)
      const first = await Promise.race([aboutItself(browser).then((value) => ({ value }), (error) => ({ error })), late.wait])
      late.stop()
      if (!first) {
        await browser.close().catch(() => {})
        const child = hold.child()
        const seconds = Math.round(CHROME_OPEN_MS / 1000)
        throw new Error(
          child
            ? `Chrome (process ${child.pid}) opened and did not answer the tool's questions about itself within ${seconds} s, so the tool gave it up and asked it to close: process ${child.pid} has ${hasEnded(child) ? 'ended' : 'not ended'}`
            : `Chrome opened and did not answer the tool's questions about itself within ${seconds} s, so the tool gave it up and asked it to close`,
        )
      }
      if ('error' in first) throw first.error
      const { pid, profile } = first.value
      // the record goes when the browser is gone: by its number, or by the handle where the library's child is
      // that very browser
      const byHandle = () => {
        const child = hold.child()
        return !!child && child.pid === pid && (hasEnded(child) || child.killed === true)
      }
      browser.once('disconnected', rememberBrowser(work, pid, profile, byHandle))
      return browser
    } catch (e) {
      await browser.close().catch(() => {})
      throw e
    }
  }
  const pending = launchTail.then(launch)
  launchTail = pending.catch(() => {})
  return pending
}

// ---------------------------------------------------------------------------------------------------------------------
// Order 414 a: the browser of one look. The status and the stop of a render open Chrome on an empty page for one
// question. That Chrome gets a folder of its own for its profile (a new folder with a name nobody else has, made by
// the look itself), so that it can be found again where it does not answer, ended, and its folder taken away,
// before the line that asked ends.
//
// Order 423 a: the tool ends a process only where it can show that the process is its own, and it shows it at the
// moment of the signal.
// One, its own. A browser that this tool started itself: a child of this very process, whose command holds the
// profile folder that was made for it inside the folder of the look as one whole argument, and that is not older
// than that folder. Or a process of that browser whose parent is gone: the browser's own program, with the same
// whole argument, not older than the folder. Or a process that one of these started. A process that only names
// the folder (a search, an editor, a watcher, a shell whose command holds the text) is not the tool's.
// Order 430 a. The program of the browser is the program that this tool gives the library to start, known before
// any process is looked at: a child of the tool whose program is another one is not taken, and no process that is
// found adds its program to what counts as the browser's. A process that is no child of the tool, and that no
// process of the tool started, is taken only where the tool can show that its parent is gone (`handedOn`); where
// it cannot, the process is left and named. Older than the folder is older, to the grain in which the system
// gives a start and no further (`startGrain`).
// Two, the same process. The start of each process is read together with its number. Before the signal the number
// is asked again, and where its start is another one, or the process is gone, no signal goes out.
// Three, where the tool cannot show it (the system does not give the start, the program cannot be read), it ends
// nothing of that process, and the one who asked gets its number and the reason.

/** How many ticks of the clock of a process's start make one second on Linux. Asked once; 100 where it cannot be asked. */
let ticksASecond = 0
function linuxTicks() {
  if (ticksASecond) return ticksASecond
  ticksASecond = 100
  try {
    const r = spawnSync('/usr/bin/getconf', ['CLK_TCK'], { encoding: 'utf8', timeout: 5000 })
    const n = Number(String(r.stdout ?? '').trim())
    if (r.status === 0 && Number.isFinite(n) && n > 0) ticksASecond = n
  } catch {}
  return ticksASecond
}

/** When this machine was started, in milliseconds of the clock of Date.now(), or null (Linux alone). */
function linuxBoot() {
  try {
    const up = Number(fs.readFileSync('/proc/uptime', 'utf8').split(' ')[0])
    return Number.isFinite(up) ? Date.now() - up * 1000 : null
  } catch {
    return null
  }
}

/**
 * The start of a process as a time of the clock of Date.now(), in milliseconds, from the word the system gives for
 * it (`processStart`), or null where that word cannot be read as a time. Linux counts the start in ticks since the
 * machine was started, Windows in ticks of 100 ns since the year 1, macOS writes it out to the second.
 * @param {string | null} started
 * @param {number | null} [boot] when the machine was started (Linux), read once for a whole table
 */
export function startedAt(started, boot = undefined) {
  if (typeof started !== 'string' || !started) return null
  try {
    if (process.platform === 'win32') return /^\d+$/.test(started) ? Number((BigInt(started) - 621355968000000000n) / 10000n) : null
    if (process.platform === 'linux') {
      const birth = Number(started.slice(started.lastIndexOf(':') + 1))
      const from = boot === undefined ? linuxBoot() : boot
      return Number.isFinite(birth) && from !== null ? from + (birth / linuxTicks()) * 1000 : null
    }
    const at = Date.parse(`${started} UTC`)
    return Number.isFinite(at) ? at : null
  } catch {
    return null
  }
}

/**
 * @typedef {{ pid: number, parent: number, started: string | null, startedMs: number | null, program: string | null, command: string, args?: string[] | null, session?: number | null }} ProcessRow
 * One process as the system gives it: its number, the number of the one that started it, its start, its program
 * by its whole path, and its command. `started` and `program` are null where the system did not give them.
 * `session` is the number of its session, on Linux alone.
 */

const MAC_ENV = () => ({ ...process.env, LC_ALL: 'C', TZ: 'UTC' })

/**
 * The processes of this machine. A process that has ended and is only waited for (a zombie) is left out. Null where
 * the system could not be asked. On Linux every row holds its start and its program, read together with its
 * number. On Windows and macOS the rows of this list hold the number, the parent and the command, and `processFacts`
 * reads the start and the program of the ones that matter.
 * @returns {ProcessRow[] | null}
 */
export function processTable() {
  try {
    if (process.platform === 'linux') {
      const out = []
      const boot = linuxBoot()
      const id = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()
      for (const name of fs.readdirSync('/proc')) {
        if (!/^\d+$/.test(name)) continue
        try {
          const stat = fs.readFileSync(`/proc/${name}/stat`, 'utf8')
          const fields = stat.slice(stat.lastIndexOf(') ') + 2).split(' ')
          if (fields[0] === 'Z') continue
          const args = fs.readFileSync(`/proc/${name}/cmdline`, 'utf8').split('\0')
          if (args.at(-1) === '') args.pop()
          const started = /^\d+$/.test(fields[19]) && id ? `${id}:${fields[19]}` : null
          let program = null
          try {
            program = fs.readlinkSync(`/proc/${name}/exe`)
          } catch {}
          out.push({ pid: Number(name), parent: Number(fields[1]), started, startedMs: startedAt(started, boot), program, command: args.join(' ').trim(), args, session: /^\d+$/.test(fields[3]) ? Number(fields[3]) : null })
        } catch {}
      }
      return out
    }
    if (process.platform === 'win32') {
      const said = windowsProcess('Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.ExecutablePath)`t$(($_.CommandLine -replace "[\\t\\r\\n]+", " "))" }')
      if (!said) return null
      return said.split(/\r?\n/).map((l) => l.split('\t')).filter((f) => /^\d+$/.test(f[0] ?? '')).map((f) => ({ pid: Number(f[0]), parent: Number(f[1]), started: null, startedMs: null, program: f[2] || null, command: f.slice(3).join(' ') }))
    }
    const r = spawnSync('/bin/ps', ['-ax', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'state=', '-o', 'lstart=', '-o', 'command='], { encoding: 'utf8', timeout: 10000, maxBuffer: 1 << 26, env: MAC_ENV() })
    if (r.status !== 0) return null
    const out = []
    for (const l of r.stdout.split('\n')) {
      const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\w+ \w+ +\d+ \d\d:\d\d:\d\d \d+)\s+(.*)$/.exec(l)
      if (m && !m[3].includes('Z')) out.push({ pid: Number(m[1]), parent: Number(m[2]), started: m[4], startedMs: startedAt(m[4]), program: null, command: m[5] })
    }
    return out
  } catch {
    return null
  }
}

/**
 * The start and the program of the processes with these numbers, each read together with its number, as rows of
 * the kind `processTable` gives. On Linux the table holds them already. On Windows each process is held open by
 * its number while its start, its parent, its program and its command are read, so that all of a row is of one
 * process. On macOS the start and the program are read by one call for each number, and a row whose start is not
 * the one of the list is left out. A number that is gone, or that the system does not let this user read, has no
 * row. Null where the system could not be asked at all.
 * @param {number[]} pids
 * @param {ProcessRow[]} table what `processTable` gave
 * @returns {ProcessRow[] | null}
 */
export function processFacts(pids, table) {
  const wanted = new Set(pids.filter(validPid))
  if (process.platform === 'linux') return table.filter((r) => wanted.has(r.pid))
  if (!wanted.size) return []
  try {
    if (process.platform === 'win32') {
      const script = [
        "$ErrorActionPreference = 'Stop'",
        '$rows = @()',
        `foreach ($id in @(${[...wanted].join(',')})) {`,
        "  $started = ''",
        '  $p = $null',
        '  try {',
        '    $p = Get-Process -Id $id',
        '    $null = $p.Handle',
        '    $started = $p.StartTime.ToUniversalTime().Ticks.ToString()',
        "  } catch { $started = '' }",
        '  try {',
        '    $c = Get-CimInstance Win32_Process -Filter "ProcessId = $id"',
        "    if ($started -ne '' -and $p.HasExited) { $c = $null }",
        '    if ($c) { $rows += "$id`t$($c.ParentProcessId)`t$started`t$($c.ExecutablePath)`t$(($c.CommandLine -replace "[\\t\\r\\n]+", " "))" }',
        '  } catch { }',
        '}',
        "'read'",
        '$rows -join "`n"',
      ].join('\n')
      const said = windowsProcess(script)
      if (!said.startsWith('read')) return null
      // a process that is there and that this user may not open has a row with no start: it is there, and unread
      return said.split(/\r?\n/).slice(1).map((l) => l.split('\t')).filter((f) => /^\d+$/.test(f[0] ?? '')).map((f) => {
        const started = /^\d+$/.test(f[2] ?? '') ? f[2] : null
        return { pid: Number(f[0]), parent: Number(f[1]), started, startedMs: startedAt(started), program: f[3] || null, command: f.slice(4).join(' ') }
      })
    }
    const out = []
    for (const row of table) {
      if (!wanted.has(row.pid)) continue
      const r = spawnSync('/bin/ps', ['-ww', '-p', String(row.pid), '-o', 'lstart=', '-o', 'comm='], { encoding: 'utf8', timeout: 5000, env: MAC_ENV() })
      const m = r.status === 0 ? /^\s*(\w+ \w+ +\d+ \d\d:\d\d:\d\d \d+)\s+(.+?)\s*$/.exec(r.stdout.split('\n')[0] ?? '') : null
      // the number is of another process now, or of none: it has no row
      if (!m || m[1] !== row.started) continue
      out.push({ ...row, program: m[2] })
    }
    return out
  } catch {
    return null
  }
}

/** The arguments of a command line of Windows, by the rules a program of Windows reads its own with. */
export function windowsArgs(line) {
  const out = []
  let now = ''
  let has = false
  let quoted = false
  const text = String(line ?? '')
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\\') {
      let n = 0
      while (text[i] === '\\') {
        n++
        i++
      }
      has = true
      if (text[i] === '"') {
        now += '\\'.repeat(Math.floor(n / 2))
        if (n % 2) now += '"'
        else quoted = !quoted
      } else {
        now += '\\'.repeat(n)
        i--
      }
      continue
    }
    if (c === '"') {
      quoted = !quoted
      has = true
      continue
    }
    if (!quoted && /\s/.test(c)) {
      if (has) out.push(now)
      now = ''
      has = false
      continue
    }
    now += c
    has = true
  }
  if (has) out.push(now)
  return out
}

/** The name Playwright gives the folder of a profile that it makes itself, in the folder for temporary files. */
const PROFILE_NAME = 'playwright_chromiumdev_profile-[A-Za-z0-9_-]+'
const forRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The name of the profile folder directly inside `folder` that stands in the command of this process as one whole
 * argument (`--user-data-dir=<folder>/<name>`), or null. A text of the folder somewhere in a line is not that: not
 * inside another argument, not with a path that goes on behind the name, and not a folder whose path only begins
 * with the path of `folder`. Linux gives the arguments one by one, and Windows gives a line that is read by the
 * rules of Windows. Where the system gives one line with no marks between the arguments (macOS, and the processes
 * that Chrome starts on Linux, which write their own line), the argument is told by the blanks around it.
 * @param {{ command: string, args?: string[] | null }} row
 * @param {string} folder
 */
export function profileArgOf(row, folder) {
  const win = process.platform === 'win32'
  const dir = forRegExp(folder.endsWith(path.sep) ? folder : `${folder}${path.sep}`)
  const args = win ? windowsArgs(row.command) : Array.isArray(row.args) && row.args.length > 1 ? row.args : null
  if (args) {
    const whole = new RegExp(`^--user-data-dir=${dir}(${PROFILE_NAME})$`, win ? 'i' : '')
    for (const a of args) {
      const m = whole.exec(a)
      if (m) return m[1]
    }
    return null
  }
  return new RegExp(`(?:^|\\s)--user-data-dir=${dir}(${PROFILE_NAME})(?=\\s|$)`).exec(String(row.command ?? ''))?.[1] ?? null
}

/** A program by one spelling of its path: as the system resolves it, and on Windows without regard to case. */
function programKey(program) {
  if (!program) return ''
  if (process.platform === 'win32') return path.resolve(program).toLowerCase()
  try {
    return fs.realpathSync(program)
  } catch {
    return path.resolve(program)
  }
}
/** The application a program of macOS lies in (the helpers of Chrome are programs of their own inside Chrome's). */
const appOf = (program) => /^(.*?\.app)(?:\/|$)/.exec(program)?.[1] ?? ''
const browsersProgram = (program, programs) => {
  const key = programKey(program)
  if (programs.has(key)) return true
  const app = process.platform === 'darwin' ? appOf(key) : ''
  return !!app && [...programs].some((p) => appOf(p) === app)
}

/**
 * Order 430 a, three: the grain in which a system gives the start of a process, in milliseconds. A start is cut
 * off to that grain, so a process reads at most this much older than it is, and never younger.
 * Windows gives the start in ticks of 100 ns and the tool keeps the milliseconds: nothing is allowed. Linux counts
 * the start in ticks of its clock (`getconf CLK_TCK`, 100 a second on the machines the tool was run on): one tick.
 * macOS writes the start out to the second: one second, there alone.
 * @param {string} [system] the system, as process.platform names it
 */
export function startGrain(system = process.platform) {
  if (system === 'win32') return 0
  if (system === 'linux') return 1000 / linuxTicks()
  return 1000
}

/**
 * Order 430 a, two: whether the tool can show that the parent of this process is gone, so that no process that
 * lives started it. Returns '' where it is shown, and otherwise why it is not.
 * Windows keeps the number of the parent with the child for good, and gives a number out again once its process
 * is gone. So the parent is gone where no process lives under that number, or where the process under it started
 * after the child. A process under that number that started before the child is taken as the one that started it.
 * Linux hands a process whose parent is gone on to process 1, or to a process above it that asked for such
 * processes. Nothing there says whether the parent of now started a process or was handed it, but the session
 * does: a process is born into the session of the one that starts it, and can only leave it for a session of its
 * own, which then bears its own number. So a process whose session is neither its own nor the session of its
 * parent of now was not started by that parent, where that parent has never made a session of its own (it does
 * not lead one), or is process 1, which is older than every session but its own.
 * macOS hands such a process on to process 1 as well, and process 1 starts programs itself there. The tool reads
 * no session on macOS, so it cannot tell the two apart, and the process is left.
 * @param {ProcessRow} r the process
 * @param {Map<number, ProcessRow>} by the processes that were read, by number
 * @param {Set<number>} live the numbers of all processes that live now
 * @param {string} system the system, as process.platform names it
 */
function handedOn(r, by, live, system) {
  const p = by.get(r.parent)
  if (system === 'win32') {
    if (!live.has(r.parent)) return ''
    if (!p || p.startedMs === null) return `the start of the process under the number of its parent (${r.parent}) could not be read, so the tool cannot tell whether that process started it`
    if (p.startedMs > /** @type {number} */ (r.startedMs)) return ''
    return `a process that lives and is not this tool's started it, by the number of its parent (${r.parent})`
  }
  if (system === 'linux') {
    if (!p) return `the process that is its parent now (${r.parent}) could not be read, so the tool cannot tell whether that process started it`
    const known = (n) => Number.isSafeInteger(n) && n > 0
    const apart = known(r.session) && r.session !== r.pid && r.session !== p.session
    if (apart && (p.pid === 1 || (known(p.session) && p.session !== p.pid))) return ''
    return `a process that lives and is not this tool's is its parent (${r.parent}), and the tool cannot show that this one did not start it`
  }
  return `its parent (${r.parent}) is no process of this tool, and on this system the tool reads nothing that tells a process that was handed on from one that its parent started`
}

/**
 * Order 423 a, one and three, and order 430 a: which of these processes are browsers of the look that made
 * `folder`, and which the tool could not show to be so.
 * @param {ProcessRow[]} rows the processes, each with its start and its program as far as the system gave them:
 *   the ones that name the folder, the ones under the numbers of their parents, and what those started
 * @param {{ folder: string, since?: number | null, self?: number, known?: Map<number, string>, programs?: Set<string>, above?: Set<number>, live?: Set<number>, system?: string, profile?: string | null }} o
 *   `since` is when the look made the folder (Date.now()); `self` this process; `known` what an earlier look of
 *   the same ending showed to be the tool's own, by number and start; `programs` the program that this tool gave
 *   the library to start as the browser of this look, known before any process is looked at (nothing is added to
 *   it here); `above` the processes this one comes from (its parent and theirs), which are never the tool's to
 *   end; `live` the numbers of all processes that live now (those of `rows` where it is not given); `system` the
 *   system whose rules for a parent that is gone and for the grain of a start hold (this one); `profile` (order
 *   430 b) the name of the one profile folder inside `folder` that counts, where the folder holds others too
 * @returns {{ own: ProcessRow[], unshown: { pid: number, why: string }[] }} `own` with the browser itself first.
 *   `unshown`: what carries the folder of a profile of this look as one whole argument, or was started by a
 *   process of the tool, and could be a browser of this look for all the tool can read, but is not shown to be
 *   one. A process that is plainly another program, and that this tool did not start, is neither the tool's nor
 *   named
 */
export function browsersOfLook(rows, { folder, since = null, self = process.pid, known = new Map(), programs = new Set(), above = new Set(), live = new Set(rows.map((r) => r.pid)), system = process.platform, profile = null }) {
  /** @type {Map<number, ProcessRow>} */
  const own = new Map()
  /** @type {Map<number, string>} */
  const unshown = new Map()
  const by = new Map(rows.map((r) => [r.pid, r]))
  const grain = startGrain(system)
  const other = (r) => r.pid === self || above.has(r.pid)
  const read = (r) => !!r.started && r.startedMs !== null
  // older is older: a start is cut off to the grain of the system, so a process that reads a whole grain older
  // than the folder, or more, is older than the folder; where the system gives the start whole, any older is older
  const older = (r) => since !== null && (grain ? r.startedMs + grain <= since : r.startedMs < since)
  const NO_START = 'its start could not be read'
  const NO_PROGRAM = 'its program could not be read'
  const NOT_KNOWN = 'the program of the Chrome of this look is not known, so its program could not be held against it'
  const OLDER = 'it is older than the folder of this look'
  // order 430 b: where the folder holds the profiles of other Chromes too, only the one named `profile` counts
  const named = rows.filter((r) => {
    const n = other(r) ? null : profileArgOf(r, folder)
    return !!n && (!profile || n === profile)
  })
  // the browser this tool started itself: a child of this process with the folder of its profile as one whole
  // argument, whose program is the program that the tool gave to be started, and that is not older than the folder
  // of the look. A child of the tool whose program is another one is not taken: it is named, since the tool
  // started it and leaves it
  for (const r of named) {
    if (r.parent !== self) continue
    if (!read(r)) unshown.set(r.pid, NO_START)
    else if (!r.program) unshown.set(r.pid, NO_PROGRAM)
    else if (!programs.size) unshown.set(r.pid, NOT_KNOWN)
    else if (!browsersProgram(r.program, programs)) unshown.set(r.pid, `it is a child of this tool, and its program is not the program that this tool gave to be started as Chrome (${r.program})`)
    else if (older(r)) unshown.set(r.pid, OLDER)
    else own.set(r.pid, r)
  }
  // what an earlier look of this ending showed to be the tool's own is the same process still, by number and start
  for (const r of rows) if (!other(r) && r.started && known.get(r.pid) === r.started) own.set(r.pid, r)
  // a process of that browser whose parent is gone: the browser's own program, with the same whole argument, not
  // older than the folder, and shown to have no parent that lives and started it. One whose parent is a process
  // of the tool is taken below, with what the tool's processes started
  const orphans = []
  for (const r of named) {
    if (own.has(r.pid) || r.parent === self) continue
    if (!read(r)) unshown.set(r.pid, NO_START)
    else if (!r.program) unshown.set(r.pid, NO_PROGRAM)
    else if (!programs.size) unshown.set(r.pid, NOT_KNOWN)
    else if (!browsersProgram(r.program, programs)) continue
    else if (older(r)) unshown.set(r.pid, OLDER)
    else orphans.push(r)
  }
  // what a process of the tool started. A process that is older than the one under the number of its parent was
  // not started by it (Windows keeps the number of a parent that is gone, and gives the number out again). Both
  // starts are cut off to the same grain, so a child never reads older than the one that started it
  const grow = () => {
    for (let grew = true; grew; ) {
      grew = false
      for (const r of rows) {
        const parent = own.get(r.parent)
        if (!parent || other(r) || own.has(r.pid)) continue
        if (!read(r)) {
          unshown.set(r.pid, NO_START)
          continue
        }
        if (/** @type {number} */ (r.startedMs) < /** @type {number} */ (parent.startedMs)) continue
        own.set(r.pid, r)
        grew = true
      }
    }
  }
  grow()
  for (const r of orphans) {
    if (own.has(r.pid)) continue
    const why = handedOn(r, by, live, system)
    if (why) unshown.set(r.pid, why)
    else own.set(r.pid, r)
  }
  grow()
  // what a process that is left alone started is left with it, and says so in fewer words
  for (const r of orphans) if (!own.has(r.pid) && !own.has(r.parent) && unshown.has(r.parent)) unshown.set(r.pid, `its parent (${r.parent}) lives and is left alone`)
  const list = [...own.values()].sort((a, b) => Number(b.parent === self) - Number(a.parent === self))
  return { own: list, unshown: [...unshown].filter(([pid]) => !own.has(pid)).map(([pid, why]) => ({ pid, why })) }
}

/**
 * Order 423 a, two: ends each of these processes, and only the process that was looked at. The number is asked
 * again, and the signal goes out only where the start under it is the start that was read with it before. On
 * Windows the process is held open by its number while its start is read and while it is ended, so no other
 * process can come under that number in between. On Linux and macOS the start is read and the signal sent one
 * after the other, with nothing in between: Node gives no hold on a process by its number there, so a short time
 * stays in which the process could end and its number go to another one. `window` is told how long that time was
 * at most, in milliseconds, counted from before the start is read until the signal is sent.
 * @param {{ pid: number, started: string }[]} records
 * @param {{ window?: (ms: number) => void }} [o]
 * @returns {Map<number, 'ended' | 'gone' | 'other' | 'failed'>} what became of each number: ended by this signal;
 *   gone before it; another process under the number now, which got no signal; or the signal failed
 */
export function endSameProcesses(records, { window = () => {} } = {}) {
  /** @type {Map<number, 'ended' | 'gone' | 'other' | 'failed'>} */
  const said = new Map()
  const list = records.filter((r) => validPid(r?.pid) && r.pid !== process.pid && typeof r.started === 'string' && r.started)
  if (!list.length) return said
  if (process.platform === 'win32') {
    const script = [
      "$ErrorActionPreference = 'Stop'",
      '$said = @()',
      `foreach ($r in @(${list.map((r) => `'${r.pid} ${String(r.started).replace(/[^0-9]/g, '')}'`).join(',')})) {`,
      "  $id, $t = $r -split ' '",
      '  try { $p = Get-Process -Id ([int]$id); $null = $p.Handle } catch { $said += "$id gone"; continue }',
      '  try {',
      '    if ($p.HasExited) { $said += "$id gone" }',
      '    elseif ($p.StartTime.ToUniversalTime().Ticks.ToString() -cne $t) { $said += "$id other" }',
      '    else { $p.Kill(); $said += "$id ended" }',
      '  } catch { $said += "$id failed" }',
      '}',
      '$said -join "`n"',
    ].join('\n')
    for (const l of windowsProcess(script).split(/\r?\n/)) {
      const m = /^(\d+) (ended|gone|other|failed)$/.exec(l.trim())
      if (m) said.set(Number(m[1]), /** @type {'ended' | 'gone' | 'other' | 'failed'} */ (m[2]))
    }
    for (const r of list) if (!said.has(r.pid)) said.set(r.pid, 'failed')
    return said
  }
  for (const r of list) {
    // the window between the last look at this process and its signal is counted from before that look
    const t0 = process.hrtime.bigint()
    const seen = processInfo(r.pid)
    if (!seen) said.set(r.pid, 'gone')
    else if (seen.started !== r.started) said.set(r.pid, 'other')
    else {
      try {
        process.kill(r.pid, 'SIGKILL')
        window(Number(process.hrtime.bigint() - t0) / 1e6)
        said.set(r.pid, 'ended')
      } catch (e) {
        said.set(r.pid, e?.code === 'ESRCH' ? 'gone' : 'failed')
      }
    }
  }
  return said
}

/** The processes this one comes from: its parent, the parent of that one, and so on. */
function aboveOf(table, self) {
  const by = new Map(table.map((r) => [r.pid, r]))
  const above = new Set()
  for (let p = by.get(self)?.parent; p && p > 1 && !above.has(p); p = by.get(p)?.parent) above.add(p)
  return above
}

/** How long a process that the tool leaves alone is looked at again before it is named: what a Chrome that is gone had started leaves by itself within it. */
const SETTLE_MS = 1000

/**
 * Ends the browser of one look and what it started, waits until none of them is left, and takes the folder of the
 * look away. Order 423 a: only a process that is shown to be the tool's own gets a signal (`browsersOfLook`), and
 * only as the same process that was looked at (`endSameProcesses`). A process that names the folder and is not the
 * tool's is left alone and is not counted. A process that the tool could not show to be its own is left alone too,
 * and is given back by its number with the reason.
 * @param {string} folder the folder the look made for its Chrome
 * @param {Parameters<typeof endingOf>[1]} [o]
 *   `wait`: how long to wait for the processes to be gone, in milliseconds; `since`: when the look made the folder
 *   (Date.now()); `program`: the program that this tool gave the library to start as the browser of this look,
 *   known before any process is looked at (order 430 a); `child` (order 430 b): the library's own child, by the
 *   handle Node made for it, which is ended through that handle right after the first look; `profile` (order
 *   430 b): the name of the one profile folder inside `folder` that is this Chrome's, where `folder` holds the
 *   profiles of other Chromes too: then only that profile counts, and `folder` is not taken away; `seam`: the
 *   three steps (the list, the facts, the signal) from outside, for the tool's own tests
 * @returns {Promise<{ ended: number, left: number[], unshown: { pid: number, why: string }[], folder: boolean, asked: boolean }>}
 *   how many were ended, which of the tool's own are still there, which were left alone because they could not be
 *   shown to be the tool's own, whether the folder is gone, and whether the system could be asked at all
 */
export async function endBrowsersOf(folder, o = {}) {
  const ending = endingOf(folder, o)
  for (let pause = ending.round(); pause >= 0; pause = ending.round()) await new Promise((r) => setTimeout(r, pause))
  return ending.end()
}

/**
 * The same as `endBrowsersOf`, with nothing awaited: for the end of this process and for an interrupt (order
 * 430 b), where the looks have to follow each other at once.
 * @param {string} folder
 * @param {Parameters<typeof endingOf>[1]} [o]
 */
export function endBrowsersOfNow(folder, o = {}) {
  const ending = endingOf(folder, o)
  for (let pause = ending.round(); pause >= 0; pause = ending.round()) sleepNow(pause)
  return ending.end()
}

/**
 * The ending of the browser of one folder, look by look. `round()` is one look with its signals, and gives the
 * time to wait before the next look in milliseconds, or -1 when the ending is over; `end()` takes the folder away
 * and gives what was measured. Nothing is awaited inside a round, so nothing else of this process runs between
 * the look and the signals that rest on it.
 * @param {string} folder
 * @param {{ wait?: number, since?: number | null, program?: string | null, child?: import('node:child_process').ChildProcess | null, profile?: string | null, seam?: { table?: typeof processTable, facts?: typeof processFacts, signal?: typeof endSameProcesses, self?: number, system?: string } }} [o]
 */
function endingOf(folder, { wait = 10000, since = null, program = null, child = null, profile = null, seam = {} } = {}) {
  const table = seam.table ?? processTable
  const facts = seam.facts ?? processFacts
  const signal = seam.signal ?? endSameProcesses
  const self = seam.self ?? process.pid
  const system = seam.system ?? process.platform
  const ended = new Set()
  /** @type {Map<number, string>} */
  const known = new Map()
  const programs = new Set(program ? [programKey(program)] : [])
  let left = []
  /** @type {{ pid: number, why: string }[]} */
  let unshown = []
  let asked = true
  /** @type {number | null} */
  let settled = null
  let rounds = 0
  const t0 = Date.now()
  // the folder of a profile counts where it is this Chrome's own: every one in the folder of a look, the one named
  // `profile` in a folder that holds the profiles of other Chromes too
  const names = (r) => {
    const n = profileArgOf(r, folder)
    return !!n && (!profile || n === profile)
  }
  // Order 430 b: the library's own child is ended through its own handle, which Node holds on that very process.
  // The library's forced path (the tree on Windows, the group elsewhere) then finds its child ended and does
  // nothing. This is done right after the first look, with nothing awaited in between, so that what that Chrome
  // started is known by its numbers and its starts before the process that started it is gone
  let viaHandle = false
  const endChild = () => {
    if (!child || viaHandle || hasEnded(child)) return false
    try {
      viaHandle = child.kill('SIGKILL')
    } catch {}
    if (viaHandle) ended.add(child.pid)
    return viaHandle
  }
  const round = () => {
    rounds++
    const all = table()
    // the ones that matter: what names the folder as a whole argument, what was shown before, and what those started
    const picked = all && new Set(all.filter((r) => r.pid !== self && (known.has(r.pid) || names(r))).map((r) => r.pid))
    for (let grew = !!picked; grew; ) {
      grew = false
      for (const r of all) {
        if (r.pid !== self && !picked.has(r.pid) && picked.has(r.parent)) {
          picked.add(r.pid)
          grew = true
        }
      }
    }
    // order 430 a, two: and the process under the number of the parent of each that names the folder, so that
    // the tool can tell a parent that is gone from one that lives. Such a process is read and never ended as such
    const numbers = all && new Set(all.map((r) => r.pid))
    if (all) for (const r of all) if (r.pid !== self && r.parent !== self && numbers.has(r.parent) && names(r)) picked.add(r.parent)
    const rows = picked && facts([...picked], all)
    if (!rows) {
      // the system could not be asked: the library's child is ended through its handle all the same
      endChild()
      asked = false
      return -1
    }
    const now = browsersOfLook(rows, { folder, since, self, known, programs, above: aboveOf(all, self), live: numbers, system, profile })
    for (const r of now.own) known.set(r.pid, /** @type {string} */ (r.started))
    const sent = endChild()
    // what the last look found is what is said to be left
    left = now.own.map((r) => r.pid)
    unshown = now.unshown
    // the first look always sends its signals; the time is asked from the second look on
    if (rounds > 1 && Date.now() - t0 > wait) return -1
    if (!now.own.length && !sent) {
      // order 430 a: a process that the tool leaves is named where it is still there a short time after the
      // tool's own are gone. What a Chrome that is gone had started leaves by itself within that time
      if (!unshown.length) return -1
      settled ??= Date.now()
      if (Date.now() - settled >= SETTLE_MS) return -1
      return 150
    }
    settled = null
    // the library's child got its end through its handle; the others get theirs by their numbers
    const byNumber = now.own.filter((r) => !(viaHandle && r.pid === child?.pid))
    for (const [pid, how] of signal(byNumber.map((r) => ({ pid: r.pid, started: /** @type {string} */ (r.started) })))) if (how === 'ended') ended.add(pid)
    return 150
  }
  const end = () => {
    // the folder of a look is taken away with its Chrome. A folder that holds the profiles of other Chromes too
    // stays: the library takes the profile of its own Chrome away when its child is reported as closed
    let gone = false
    try {
      if (!profile) fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      gone = !fs.existsSync(profile ? path.join(folder, profile) : folder)
    } catch {}
    return { ended: ended.size, left, unshown, folder: gone, asked }
  }
  return { round, end }
}
