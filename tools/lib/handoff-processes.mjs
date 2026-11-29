import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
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

export function rememberBrowser(work, pid, profile) {
  const record = { pid, started: processStart(pid), profile }
  if (!validProfile(work, profile) || !stopVerifiedProcess(record, { stop: false, profile })) throw new Error('the handoff could not verify its browser process and profile')
  const folder = browserRecords(work)
  const file = path.join(folder, `${pid}.json`)
  // order 422, point 2: the record is made new beside its place and moved onto it, in a folder that is a real
  // folder; a link, a folder or anything that is not a plain file at its path is in the way and is not written
  Place.putFile(file, JSON.stringify(record))
  return () => {
    try {
      // read and taken away only where a plain file lies there: a link is not read as the record and not removed
      if (Place.whatLies(file) !== 'file') return
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (saved.pid === pid && saved.started === record.started && saved.profile === profile) Place.takeAway(file)
    } catch {}
  }
}

export function endRememberedBrowsers(work) {
  if (!work) return 0
  const folder = browserRecords(work)
  let names
  try { names = fs.readdirSync(folder) } catch { return 0 }
  let ended = 0
  for (const name of names) {
    if (!/^\d+\.json$/.test(name)) continue
    const file = path.join(folder, name)
    try {
      if (!fs.lstatSync(file).isFile()) continue
      const record = JSON.parse(fs.readFileSync(file, 'utf8'))
      // order 422, point 2: only a record of the tool is taken away: one that names the process of its own file
      // name and a profile of this clone. A file of that name that is no such record is left where it lies
      if (!(name === `${record?.pid}.json` && validProfile(work, record.profile))) continue
      if (stopVerifiedProcess(record, { profile: record.profile })) ended++
      Place.takeAway(file)
    } catch {}
  }
  return ended
}

// Only the handoff uses this branch. It keeps Playwright's normal, temporary browser context and flags.
let launchTail = Promise.resolve()
export function launchHandoffBrowser(chromium, options, wanted) {
  const launch = async () => {
    const work = rel('out', 'work', 'handoff')
    const root = profileRoot(work)
    if (!samePath(root, wanted)) throw new Error('the handoff browser profile must be inside this clone')
    fs.mkdirSync(root, { recursive: true })
    if (!samePath(root, fs.realpathSync(root))) throw new Error('the handoff browser profile folder points outside its place')
    const saved = { ...process.env }
    const temp = ['TMPDIR', 'TMP', 'TEMP']
    let browser
    try {
      for (const key of temp) process.env[key] = root
      if (!samePath(root, os.tmpdir())) throw new Error('the handoff could not set the browser profile folder')
      browser = await chromium.launch({ ...options, env: options.env ?? saved })
    } finally {
      for (const key of temp) {
        if (saved[key] === undefined) delete process.env[key]
        else process.env[key] = saved[key]
      }
    }
    try {
      const session = await browser.newBrowserCDPSession()
      const [{ processInfo: list }, { arguments: args }] = await Promise.all([
        session.send('SystemInfo.getProcessInfo'),
        session.send('Browser.getBrowserCommandLine'),
      ])
      await session.detach()
      const pid = list.find(({ type }) => type.toLowerCase() === 'browser')?.id
      const profile = args.find((arg) => arg.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length)
      browser.once('disconnected', rememberBrowser(work, pid, profile))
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
// the look itself), so that it can be found again by that folder alone where it does not answer, ended, and its
// folder taken away, before the line that asked ends.

/**
 * The processes of this machine, each by its number, the number of the one that started it and its command line.
 * A process that has ended and is only waited for (a zombie) is left out. Null where the system could not be asked.
 * @returns {{ pid: number, parent: number, command: string }[] | null}
 */
export function processTable() {
  try {
    if (process.platform === 'linux') {
      const out = []
      for (const name of fs.readdirSync('/proc')) {
        if (!/^\d+$/.test(name)) continue
        try {
          const stat = fs.readFileSync(`/proc/${name}/stat`, 'utf8')
          const fields = stat.slice(stat.lastIndexOf(') ') + 2).split(' ')
          if (fields[0] === 'Z') continue
          out.push({ pid: Number(name), parent: Number(fields[1]), command: fs.readFileSync(`/proc/${name}/cmdline`, 'utf8').split('\0').join(' ').trim() })
        } catch {}
      }
      return out
    }
    if (process.platform === 'win32') {
      const said = windowsProcess('Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$(($_.CommandLine -replace "\\s+", " "))" }')
      if (!said) return null
      return said.split(/\r?\n/).map((l) => l.split('\t')).filter((f) => /^\d+$/.test(f[0] ?? '')).map((f) => ({ pid: Number(f[0]), parent: Number(f[1]), command: f.slice(2).join(' ') }))
    }
    const r = spawnSync('/bin/ps', ['-ax', '-ww', '-o', 'pid=', '-o', 'ppid=', '-o', 'state=', '-o', 'command='], { encoding: 'utf8', timeout: 10000, maxBuffer: 1 << 26, env: { ...process.env, LC_ALL: 'C' } })
    if (r.status !== 0) return null
    const out = []
    for (const l of r.stdout.split('\n')) {
      const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(l)
      if (m && !m[3].includes('Z')) out.push({ pid: Number(m[1]), parent: Number(m[2]), command: m[4] })
    }
    return out
  } catch {
    return null
  }
}

/** The processes that were started with a profile inside `folder`, and everything those started, by their numbers. */
export function browsersOf(folder, table = processTable()) {
  if (!table) return null
  const arg = `--user-data-dir=${folder}`
  const low = (s) => (process.platform === 'win32' ? String(s).toLowerCase() : String(s))
  const found = new Set(table.filter((p) => p.pid !== process.pid && low(p.command).includes(low(arg))).map((p) => p.pid))
  for (let grew = true; grew; ) {
    grew = false
    for (const p of table) {
      if (!found.has(p.pid) && found.has(p.parent) && p.pid !== process.pid) {
        found.add(p.pid)
        grew = true
      }
    }
  }
  return [...found]
}

/**
 * Ends every browser that was started with a profile inside `folder` and waits until none of them is left, then
 * takes the folder away. The folder is one that the caller made itself for one look, so a process that names it is
 * the caller's own. Nothing else is ended.
 * @param {string} folder
 * @param {{ wait?: number }} [o] how long to wait for the processes to be gone, in milliseconds
 * @returns {Promise<{ ended: number, left: number[], folder: boolean, asked: boolean }>} how many were ended, which
 *   are still there, whether the folder is gone, and whether the system could be asked for its processes at all
 */
export async function endBrowsersOf(folder, { wait = 10000 } = {}) {
  const ended = new Set()
  let left = []
  let asked = true
  const t0 = Date.now()
  for (;;) {
    const now = browsersOf(folder)
    if (now === null) {
      asked = false
      break
    }
    left = now
    if (!now.length) break
    for (const pid of now) {
      try {
        process.kill(pid, 'SIGKILL')
        ended.add(pid)
      } catch {}
    }
    if (Date.now() - t0 > wait) break
    await new Promise((r) => setTimeout(r, 150))
  }
  let gone = false
  try {
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    gone = !fs.existsSync(folder)
  } catch {}
  return { ended: ended.size, left, folder: gone, asked }
}
