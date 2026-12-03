import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { rel } from './paths.mjs'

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
${stop === 'tree' ? `$ErrorActionPreference = 'Continue'\n& "$env:SystemRoot\\System32\\cmd.exe" /c "taskkill /PID ${record.pid} /T /F >nul 2>&1"` : stop ? '$p.Kill()' : ''}
'matched'
`) === 'matched'
}

/** The numbers of every process started under `pid`, by the parents the system names: the deepest first. */
function under(pid) {
  const kids = new Map()
  const add = (child, parent) => kids.set(parent, [...(kids.get(parent) ?? []), child])
  if (process.platform === 'linux') {
    for (const name of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(name)) continue
      try {
        const stat = fs.readFileSync(`/proc/${name}/stat`, 'utf8')
        add(Number(name), Number(stat.slice(stat.lastIndexOf(') ') + 2).split(' ')[1]))
      } catch {}
    }
  } else {
    const r = spawnSync('/bin/ps', ['-axo', 'pid=,ppid='], { encoding: 'utf8', timeout: 5000 })
    for (const line of String(r.stdout ?? '').split('\n')) {
      const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(line)
      if (m) add(Number(m[1]), Number(m[2]))
    }
  }
  const out = []
  const walk = (p) => {
    for (const k of kids.get(p) ?? []) {
      walk(k)
      out.push(k)
    }
  }
  walk(pid)
  return out.filter((k) => validPid(k) && k !== process.pid)
}

/** Ends a verified process with all it started: the whole tree, and not the parent alone. */
export function stopVerifiedTree(record) {
  if (!validPid(record?.pid) || record.pid === process.pid || typeof record.started !== 'string' || !record.started) return false
  try {
    if (process.platform === 'win32') return winMatches(record, 'tree', null)
    const seen = processInfo(record.pid)
    if (!seen || seen.started !== record.started) return false
    // the parent is held first, so that it starts nothing more while what is under it is ended
    try {
      process.kill(record.pid, 'SIGSTOP')
    } catch {}
    for (const pid of under(record.pid)) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {}
    }
    process.kill(record.pid, 'SIGKILL')
    return true
  } catch {
    return false
  }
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
  fs.mkdirSync(folder, { recursive: true })
  const file = path.join(folder, `${pid}.json`)
  fs.writeFileSync(file, JSON.stringify(record))
  return () => {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (saved.pid === pid && saved.started === record.started && saved.profile === profile) fs.rmSync(file)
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
      if (name === `${record.pid}.json` && validProfile(work, record.profile) && stopVerifiedProcess(record, { profile: record.profile })) ended++
      fs.rmSync(file)
    } catch {}
  }
  return ended
}

// Only the handoff uses this branch. It keeps Playwright's normal, temporary browser context and flags.
let launchTail = Promise.resolve()
export const CARD_ENV = 'SHOWCASE_HANDOFF_CARD'
const SOFTWARE_ONLY = /^--(use-angle=|use-gl=|enable-unsafe-swiftshader$|disable-gpu-rasterization$|ignore-gpu-blocklist$)/

/**
 * The film's own drawing tool knows no word for a graphics card: it starts its pinned browser with the software flags.
 * With the handoff's switch set, the same launch starts the installed Chrome on the card, as a --local run does.
 */
export function cardOptions(options, env = process.env) {
  if (env[CARD_ENV] !== '1' || !options.executablePath) return options
  const { executablePath, env: launchEnv, ...rest } = options
  const more = String(env.SHOWCASE_LOCAL_ARGS ?? '').split(/\s+/).filter(Boolean)
  return { ...rest, channel: 'chrome', headless: false, args: [...(options.args ?? []).filter((x) => !SOFTWARE_ONLY.test(x)), '--ignore-gpu-blocklist', '--enable-gpu-rasterization', ...more] }
}

// Chrome's own temporary files lie in the clone as well, in out/work/t beside the handoff's folder. Elsewhere than on
// Windows Chrome lays a socket there, and a socket's whole path is capped (104 bytes on macOS, 108 on Linux): hence
// this short folder and not the one of the profiles, and a refusal where even this one lies too deep.
const SOCKET = '/org.chromium.Chromium.XXXXXX/SingletonSocket'
export function browserTemp(work, platform = process.platform) {
  const folder = path.join(path.dirname(work), 't')
  const room = (platform === 'darwin' ? 103 : 107) - SOCKET.length
  if (platform !== 'win32' && Buffer.byteLength(folder) > room) throw new Error(`this folder lies too deep for Chrome's own temporary files: ${folder} has ${Buffer.byteLength(folder)} bytes and Chrome can take ${room} on this system. Lay the render folder nearer to the root of the disk`)
  return folder
}

export function launchHandoffBrowser(chromium, options, wanted, work = rel('out', 'work', 'handoff')) {
  const launch = async () => {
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
      const opts = cardOptions(options)
      const own = browserTemp(work)
      fs.mkdirSync(own, { recursive: true })
      browser = await chromium.launch({ ...opts, env: { ...(opts.env ?? saved), TMPDIR: own, TMP: own, TEMP: own } })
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
