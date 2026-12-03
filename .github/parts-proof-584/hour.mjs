// Two questions of Order 644, asked of this machine before the tool is built on the answers. This file starts
// programs of the system and git alone, not the tool. It ends with code 0 whatever it finds; every finding is a
// line that begins with MEASURED or PROBLEM.
//
// ONE. THE HOUR AT WHICH A PROCESS BEGAN, as the system gives it. How it is read here, how long one reading
// takes, whether two readings of one living process give the same value, what is said of a process that is gone
// and of one of the system.
//   Windows: powershell.exe of the system, by its whole path: (Get-Process -Id N).StartTime.ToFileTimeUtc()
//   Linux:   /proc/N/stat, field 22 (ticks since the start of the machine), with /proc/sys/kernel/random/boot_id
//   macOS:   ps -o lstart= -p N, with TZ=UTC and LC_ALL=C
//
// TWO. HOOKS. Does git start a hook when it is told an absolute path to an empty folder as the folder of hooks:
// a hook in the hooks folder of the git folder, a hook in a folder that a setting names, and (git from 2.54 on)
// a hook that a setting defines by itself (hook.<name>.command)? The settings are a file of this probe's own,
// named to git by GIT_CONFIG_GLOBAL for the one call: no setting of the user or of the machine is changed.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const WIN = process.platform === 'win32'
const BASE = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'hour-'))
const note = (line) => console.log(line)
const short = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 260)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const msSince = (t0) => Number(process.hrtime.bigint() - t0) / 1e6
const PS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

/** One reading, as the tool is to make it. Answers the value or null, and what was seen. */
function began(pid) {
  const t0 = process.hrtime.bigint()
  let value = null
  let seen = ''
  try {
    if (WIN) {
      const r = spawnSync(PS, ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', `[Console]::Out.Write((Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToFileTimeUtc())`], { encoding: 'utf8', windowsHide: true, timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] })
      const out = String(r.stdout ?? '').trim()
      if (r.status === 0 && /^[0-9]{17,19}$/.test(out)) value = `w${out}`
      else seen = `code ${r.status}${r.error ? `, ${r.error.code}` : ''}, out "${short(out)}", err "${short(r.stderr)}"`
    } else if (process.platform === 'linux') {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
      const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
      const boot = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim().replace(/-/g, '')
      if (/^[0-9]+$/.test(rest[19] ?? '') && /^[0-9a-f]{32}$/.test(boot)) value = `l${rest[19]}.${boot.slice(0, 16)}`
      else seen = `field 22 "${rest[19]}", boot "${boot}"`
    } else {
      const r = spawnSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 30000, env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' } })
      const out = String(r.stdout ?? '').trim().replace(/\s+/g, '_')
      if (r.status === 0 && /^[A-Za-z0-9_:]{10,40}$/.test(out)) value = `p${out}`
      else seen = `code ${r.status}, out "${short(out)}", err "${short(r.stderr)}"`
    }
  } catch (e) {
    seen = `${e?.code ?? e?.message}`
  }
  return { value, seen, ms: msSince(t0) }
}
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e?.code === 'EPERM'
  }
}
const stats = (list) => {
  const s = [...list].sort((a, b) => a - b)
  return `least ${s[0].toFixed(0)} ms, middle ${s[Math.floor(s.length / 2)].toFixed(0)} ms, most ${s.at(-1).toFixed(0)} ms`
}

async function theHour() {
  note(`MEASURED the machine: ${os.type()} ${os.release()}, node ${process.version}, ${os.cpus().length} processors`)
  if (WIN) note(`MEASURED powershell of the system at ${PS}: ${fs.existsSync(PS) ? 'there' : 'NOT THERE'}`)
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true })
  await wait(1500)
  for (const [who, pid] of [
    ['this process', process.pid],
    ['a child that lives', child.pid],
  ]) {
    const readings = []
    for (let i = 0; i < 10; i++) readings.push(began(pid))
    const values = new Set(readings.map((r) => r.value))
    const first = readings[0]
    if (values.size === 1 && first.value) note(`MEASURED the hour of ${who} (process ${pid}): 10 readings, 10 times the same value ${first.value}; the first took ${first.ms.toFixed(0)} ms, the nine after it: ${stats(readings.slice(1).map((r) => r.ms))}`)
    else note(`PROBLEM the hour of ${who} (process ${pid}): 10 readings gave ${values.size} values: ${[...values].join(' | ')}; seen: ${readings.map((r) => r.seen).filter(Boolean).slice(0, 2).join(' / ')}`)
  }
  // a second child, begun later, has another hour
  const second = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true })
  await wait(1500)
  const [a, b] = [began(child.pid), began(second.pid)]
  note(`${a.value && b.value && a.value !== b.value ? 'MEASURED' : 'PROBLEM'} two children begun one after the other: ${a.value} and ${b.value}`)
  // a process that is gone
  const gonePid = second.pid
  second.kill('SIGKILL')
  await new Promise((r) => second.once('exit', r))
  await wait(500)
  const gone = began(gonePid)
  note(`MEASURED a process that is gone (${gonePid}): the system says it is ${alive(gonePid) ? 'ALIVE' : 'not there'}; a reading of its hour gives ${gone.value ?? 'nothing'} in ${gone.ms.toFixed(0)} ms (${gone.seen})`)
  // processes of the system, which a user may not be let look at
  if (WIN) {
    const list = spawnSync(PS, ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', `Get-Process -Name System,csrss,services,lsass,wininit -ErrorAction SilentlyContinue | ForEach-Object { [Console]::Out.WriteLine($_.Id.ToString() + ' ' + $_.ProcessName) }`], { encoding: 'utf8', windowsHide: true, timeout: 60000 })
    for (const line of String(list.stdout ?? '').split(/\r?\n/).filter(Boolean).slice(0, 6)) {
      const [pid, name] = line.trim().split(' ')
      const r = began(Number(pid))
      note(`MEASURED a process of the system (${name}, ${pid}): alive says ${alive(Number(pid))}; its hour: ${r.value ?? 'cannot be read'} in ${r.ms.toFixed(0)} ms${r.seen ? ` (${r.seen})` : ''}`)
    }
    const admin = spawnSync(PS, ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', `[Console]::Out.Write(([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))`], { encoding: 'utf8', windowsHide: true, timeout: 60000 })
    note(`MEASURED this user is an administrator of the hosted machine with its rights raised: ${short(admin.stdout)} (a PC's user as a rule is not: there a process of the system may be closed to the reading)`)
    // a second way, to see that the two agree: the creation date that the management interface gives
    const t0 = process.hrtime.bigint()
    const cim = spawnSync(PS, ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', `[Console]::Out.Write((Get-CimInstance Win32_Process -Filter "ProcessId=${child.pid}").CreationDate.ToFileTimeUtc())`], { encoding: 'utf8', windowsHide: true, timeout: 60000 })
    const cimMs = msSince(t0)
    const mine = began(child.pid).value
    note(`MEASURED a second way (Get-CimInstance Win32_Process, CreationDate) for the child ${child.pid}: ${short(cim.stdout) || `nothing (${short(cim.stderr)})`} in ${cimMs.toFixed(0)} ms; the tool's way gives ${mine}; ${mine === `w${short(cim.stdout)}` ? 'the same to the last digit' : `they differ by ${mine && /^[0-9]+$/.test(short(cim.stdout)) ? (BigInt(mine.slice(1)) - BigInt(short(cim.stdout))).toString() : '?'} units of 100 ns`}`)
    const wmic = spawnSync('where', ['wmic'], { encoding: 'utf8', windowsHide: true, shell: false, timeout: 30000 })
    note(`MEASURED wmic on this machine: ${wmic.status === 0 ? short(wmic.stdout) : 'not there'} (the tool does not use it)`)
    // THE CLOCK IS SET. The value must not move with it. Only where this file is asked to (the word "clock"),
    // on a hosted machine that is thrown away after the job; the clock is set back at once.
    if (process.argv.includes('clock')) {
      const before = began(child.pid).value
      const set = spawnSync(PS, ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', `$a = Get-Date; Set-Date -Adjust (New-TimeSpan -Seconds 45) | Out-Null; $b = Get-Date; [Console]::Out.Write([int]($b - $a).TotalSeconds)`], { encoding: 'utf8', windowsHide: true, timeout: 60000 })
      const during = began(child.pid).value
      const back = spawnSync(PS, ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', `Set-Date -Adjust (New-TimeSpan -Seconds -45) | Out-Null; [Console]::Out.Write('back')`], { encoding: 'utf8', windowsHide: true, timeout: 60000 })
      const after = began(child.pid).value
      note(`${set.status === 0 && before && before === during && during === after ? 'MEASURED' : 'PROBLEM'} the clock of the machine set 45 s forward (it moved by ${short(set.stdout) || `? (${short(set.stderr)})`} s) and back (${short(back.stdout) || short(back.stderr)}): the hour of the child read before ${before}, while ${during}, after ${after}`)
    }
  }
  child.kill('SIGKILL')
}

function hooks() {
  const git = (args, o = {}) => spawnSync('git', args, { encoding: 'utf8', windowsHide: true, timeout: 120000, input: o.input, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', ...o.env } })
  const must = (args, o) => {
    const r = git(args, o)
    if (r.status !== 0) throw new Error(`git ${args.slice(0, 5).join(' ')}: code ${r.status}: ${r.stderr || r.error?.message}`)
    return r.stdout.trim()
  }
  const slash = (p) => p.replace(/\\/g, '/')
  note(`MEASURED git here: ${short(must(['--version']))}, found as ${short(spawnSync(WIN ? 'where' : 'which', ['git'], { encoding: 'utf8' }).stdout).split(' ')[0]}`)
  const repo = path.join(BASE, 'r.git')
  must(['init', '--quiet', '--bare', '--template=', repo])
  const blob = must(['--git-dir', repo, 'hash-object', '-w', '--stdin'], { input: 'a file\n' })
  const tree = must(['--git-dir', repo, 'mktree'], { input: `100644 blob ${blob}\tREADME.md\n` })
  const who = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' }
  const commit = must(['--git-dir', repo, 'commit-tree', tree, '-m', 'x'], { env: who })
  const marks = path.join(BASE, 'marks')
  fs.mkdirSync(marks)
  const hook = (dir, name, mark) => {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, name), `#!/bin/sh\necho ran >> "${slash(path.join(marks, mark))}"\nexit 0\n`, { mode: 0o755 })
  }
  // where git would look without any switch: the hooks folder of the git folder
  hook(path.join(repo, 'hooks'), 'reference-transaction', 'in-the-git-folder')
  // a folder that a setting names, and a hook that a setting defines: each in a file of this probe's own
  const named = path.join(BASE, 'named-by-a-setting')
  hook(named, 'reference-transaction', 'in-a-folder-a-setting-names')
  const byPath = path.join(BASE, 'settings-path')
  fs.writeFileSync(byPath, `[core]\n\thooksPath = ${slash(named)}\n`)
  const byName = path.join(BASE, 'settings-defined')
  fs.writeFileSync(byName, `[hook "probe"]\n\tevent = reference-transaction\n\tcommand = echo ran >> \\"${slash(path.join(marks, 'defined-by-a-setting'))}\\"\n`)
  const empty = path.join(BASE, 'empty-of-the-tool')
  fs.mkdirSync(empty)
  let n = 0
  const ran = (extra, env) => {
    for (const f of fs.readdirSync(marks)) fs.rmSync(path.join(marks, f))
    const r = git(['--git-dir', repo, ...extra, 'update-ref', `refs/probe/n${++n}`, commit], { env })
    const got = fs.readdirSync(marks).sort()
    return `${r.status === 0 ? '' : `git ended with code ${r.status} (${short(r.stderr)}); `}${got.length ? `RAN: ${got.join(', ')}` : 'no hook ran'}`
  }
  const sw = ['-c', `core.hooksPath=${empty}`]
  const rows = [
    ['no switch, no setting', [], {}],
    ['no switch, a setting names a folder', [], { GIT_CONFIG_GLOBAL: byPath }],
    ['no switch, a setting defines a hook', [], { GIT_CONFIG_GLOBAL: byName }],
    ['THE SWITCH (an absolute empty folder), no setting', sw, {}],
    ['THE SWITCH, a setting names a folder', sw, { GIT_CONFIG_GLOBAL: byPath }],
    ['THE SWITCH, a setting defines a hook', sw, { GIT_CONFIG_GLOBAL: byName }],
    ['THE SWITCH and hook.reference-transaction.enabled=false, a setting defines a hook', [...sw, '-c', 'hook.reference-transaction.enabled=false'], { GIT_CONFIG_GLOBAL: byName }],
    ['hook.reference-transaction.enabled=false alone, no setting', ['-c', 'hook.reference-transaction.enabled=false'], {}],
    ['core.hooksPath=/dev/null, no setting', ['-c', 'core.hooksPath=/dev/null'], {}],
    ['core.hooksPath=/dev/null, a setting names a folder', ['-c', 'core.hooksPath=/dev/null'], { GIT_CONFIG_GLOBAL: byPath }],
    ['core.hooksPath=/dev/null, a setting defines a hook', ['-c', 'core.hooksPath=/dev/null'], { GIT_CONFIG_GLOBAL: byName }],
  ]
  for (const [what, extra, env] of rows) note(`MEASURED hooks, ${what}: ${ran(extra, env)}`)
  // what git itself says the setting is, and where it would look
  const said = git(['--git-dir', repo, ...sw, 'config', '--show-origin', '--show-scope', '--get', 'core.hooksPath'], { env: { GIT_CONFIG_GLOBAL: byPath } })
  const where = git(['--git-dir', repo, ...sw, 'rev-parse', '--git-path', 'hooks'], { env: { GIT_CONFIG_GLOBAL: byPath } })
  note(`MEASURED git itself, asked under the switch while a setting names another folder: core.hooksPath is "${short(said.stdout)}"; it would look for hooks in "${short(where.stdout)}" (the empty folder is ${empty}; it holds ${fs.readdirSync(empty).length} names)`)
}

// THREE (asked after the first answers). git from 2.54 on starts a hook that a setting defines by itself
// (hook.<name>.command), whatever folder of hooks it is told: MEASURED above. Its own switch for that is
// hook.<event>.enabled=false, one for every event. Is the whole list taken without a word, and does no hook
// run under both switches together: at a name that is written, at a push and at a fetch, on both sides?
const EVENTS = ['applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit', 'pre-rebase', 'post-checkout', 'post-merge', 'pre-push', 'pre-receive', 'update', 'proc-receive', 'post-receive', 'post-update', 'reference-transaction', 'push-to-checkout', 'pre-auto-gc', 'post-rewrite', 'sendemail-validate', 'fsmonitor-watchman', 'p4-changelist', 'p4-prepare-changelist', 'p4-post-changelist', 'p4-pre-submit', 'post-index-change']
function events() {
  const git = (args, o = {}) => spawnSync('git', args, { encoding: 'utf8', windowsHide: true, timeout: 120000, input: o.input, env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', ...o.env } })
  const must = (args, o) => {
    const r = git(args, o)
    if (r.status !== 0) throw new Error(`git ${args.slice(0, 5).join(' ')}: code ${r.status}: ${r.stderr || r.error?.message}`)
    return r.stdout.trim()
  }
  const slash = (p) => p.replace(/\\/g, '/')
  const base = path.join(BASE, 'events')
  const near = path.join(base, 'near.git')
  const far = path.join(base, 'far.git')
  fs.mkdirSync(base, { recursive: true })
  must(['init', '--quiet', '--bare', '--template=', near])
  must(['init', '--quiet', '--bare', '--template=', far])
  const who = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' }
  const commits = []
  for (let i = 0; i < 4; i++) {
    const blob = must(['--git-dir', near, 'hash-object', '-w', '--stdin'], { input: `file ${i}\n` })
    const tree = must(['--git-dir', near, 'mktree'], { input: `100644 blob ${blob}\tREADME.md\n` })
    commits.push(must(['--git-dir', near, 'commit-tree', tree, '-m', `c${i}`], { env: who }))
  }
  const marks = path.join(base, 'marks')
  fs.mkdirSync(marks)
  // a hook of every name: in the hooks folders of both git folders, in a folder that a setting names, and
  // defined by a setting; each writes down its own name and where it lay
  const lay = (dir, where) => {
    fs.mkdirSync(dir, { recursive: true })
    for (const e of EVENTS) fs.writeFileSync(path.join(dir, e), `#!/bin/sh\necho "$GIT_DIR $(pwd)" >> "${slash(path.join(marks, `${e}.${where}`))}"\nexit 0\n`, { mode: 0o755 })
  }
  lay(path.join(near, 'hooks'), 'near-folder')
  lay(path.join(far, 'hooks'), 'far-folder')
  const named = path.join(base, 'named')
  lay(named, 'named-folder')
  const defined = EVENTS.map((e) => `[hook "probe-${e}"]\n\tevent = ${e}\n\tcommand = echo \\"$GIT_DIR $(pwd)\\" >> \\"${slash(path.join(marks, `${e}.defined`))}\\"\n`).join('')
  const settingsA = path.join(base, 'settings-defined')
  fs.writeFileSync(settingsA, defined)
  const settingsB = path.join(base, 'settings-both')
  fs.writeFileSync(settingsB, `[core]\n\thooksPath = ${slash(named)}\n${defined}`)
  const empty = path.join(base, 'empty-of-the-tool')
  fs.mkdirSync(empty)
  const folder = ['-c', `core.hooksPath=${empty}`]
  const off = EVENTS.flatMap((e) => ['-c', `hook.${e}.enabled=false`])
  let n = 0
  const round = (what, sw, env) => {
    for (const f of fs.readdirSync(marks)) fs.rmSync(path.join(marks, f))
    n += 1
    const said = []
    const one = (args) => {
      const r = git(['--git-dir', near, ...sw, ...args], { env })
      said.push(`${args[0]} code ${r.status}${short(r.stderr) ? ` "${short(r.stderr)}"` : ''}`)
    }
    one(['update-ref', `refs/probe/n${n}`, commits[n % 4]])
    one(['push', '--quiet', far, `${commits[n % 4]}:refs/heads/n${n}`])
    one(['fetch', '--quiet', far, `+refs/heads/n${n}:refs/fetched/n${n}`])
    // every hook wrote down the git folder it ran for: this side's (near.git), or the far end's (far.git)
    const ranIn = { near: [], far: [], other: [] }
    for (const f of fs.readdirSync(marks).sort()) for (const line of fs.readFileSync(path.join(marks, f), 'utf8').split(/\r?\n/).filter(Boolean)) ranIn[/near\.git/.test(line) ? 'near' : /far\.git/.test(line) ? 'far' : 'other'].push(f)
    const list = (a) => (a.length ? `${a.length} (${[...new Set(a)].join(', ')})` : 'none')
    note(`${what.startsWith('BOTH') && ranIn.near.length + ranIn.other.length ? 'PROBLEM' : 'MEASURED'} hooks of every name, ${what}: ${said.join('; ')}. Hooks that ran in this side's git folder: ${list(ranIn.near)}; at the far end, a folder of this machine, which the switches do not reach and are not meant to: ${list(ranIn.far)}${ranIn.other.length ? `; elsewhere: ${list(ranIn.other)}` : ''}`)
  }
  note(`MEASURED the list of events that is switched off holds ${EVENTS.length} names; with the folder that is ${folder.length + off.length} more words on a call of git`)
  round('no switch, settings define hooks', [], { GIT_CONFIG_GLOBAL: settingsA })
  round('no switch, settings name a folder and define hooks', [], { GIT_CONFIG_GLOBAL: settingsB })
  round('the folder alone, settings name a folder and define hooks', folder, { GIT_CONFIG_GLOBAL: settingsB })
  round('the list alone, settings name a folder and define hooks', off, { GIT_CONFIG_GLOBAL: settingsB })
  round('BOTH switches, settings name a folder and define hooks', [...folder, ...off], { GIT_CONFIG_GLOBAL: settingsB })
  round('BOTH switches, no setting', [...folder, ...off], {})
}

try {
  if (process.argv.includes('events')) events()
} catch (e) {
  note(`PROBLEM events: ${short(e?.stack ?? e)}`)
}
try {
  if (!process.argv.includes('no-hour')) await theHour()
} catch (e) {
  note(`PROBLEM the hour: ${short(e?.stack ?? e)}`)
}
try {
  if (!process.argv.includes('no-hooks')) hooks()
} catch (e) {
  note(`PROBLEM hooks: ${short(e?.stack ?? e)}`)
}
try {
  fs.rmSync(BASE, { recursive: true, force: true })
} catch {
  // it stays in the machine's own place
}
process.exit(0)
