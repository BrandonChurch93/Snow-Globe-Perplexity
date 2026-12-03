// Order 584, Ruling 598 point 6. One question, asked on a hosted Windows machine: when a node that started git
// ends by itself, what of git and of what git started ends with it, and does a taskkill that was only started
// and left at that moment do its work?
//
// First half, node and git alone. A node starts git; git starts a program (outer) that starts one more (inner);
// both wait. Then the node ends by itself, with code 7, and at its end it does one of four things:
//   none    nothing at all
//   left    it starts taskkill for git's number (/T /F) and leaves it, as film-parts' endAll does
//   apart   the same, taskkill started apart from the node (detached)
//   waited  it runs taskkill and waits for its end, then goes
// Second half, the library of film-parts in this checkout, started through its own runGit: as it stands here,
// with its exit listener called without a word, and with taskkill waited for at the end as well.
//
// Called with the word "library" it asks the library as it stands in this checkout alone: that is how the long
// proof calls it, at the delivered head, where the two changes are part of the library itself. The whole
// question was asked on the branch rehearsal/584-windows-exit (runs 47042891110 and 47043712488).
//
// What is measured each time: whether git (where its number is known: the program node itself started for the
// name git, which is the small starter where Git for Windows is found through its cmd folder), outer and inner
// are gone, and after how many milliseconds from the node's end; and how many programs named git are left on the
// machine then. Lines begin with MEASURED or PROBLEM. This file always ends with code 0.
// A hosted machine is not the owner's PC: what is measured here is measured on this machine.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const LIB = path.resolve(HERE, '..', '..', 'tools', 'lib', 'film-parts.mjs')
const TASKKILL = path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'taskkill.exe')
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'parts-exit-584-'))
const ROUNDS = Number(process.env.EXIT_ROUNDS || 3)
const WAIT_MS = Number(process.env.EXIT_WAIT_MS || 8000)
const WIN = process.platform === 'win32'
const LIBRARY_ALONE = process.argv[2] === 'library'

const unix = (p) => p.replace(/\\/g, '/')
const say = (line) => console.log(line)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const there = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code !== 'ESRCH'
  }
}
/** How many programs whose name begins with git run on this machine now (the starter of Git for Windows and the git it starts are both git.exe); -1 where they cannot be listed. Nothing else of a process is read. */
const gits = () => {
  const r = WIN ? spawnSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true, timeout: 30000 }) : spawnSync('ps', ['-eo', 'comm='], { encoding: 'utf8', timeout: 30000 })
  if (r.error || r.status !== 0) return -1
  return String(r.stdout)
    .split(/\r?\n/)
    .map((l) => (WIN ? (/^"([^"]+)"/.exec(l)?.[1] ?? '') : l.trim()))
    .filter((n) => /^git/i.test(n)).length
}
/** A number that a program wrote for itself, or 0 where there is none. */
const number = (file) => {
  try {
    const text = fs.readFileSync(file, 'utf8')
    return /^[1-9][0-9]*$/.test(text) && Number(text) > 1 ? Number(text) : 0
  } catch {
    return 0
  }
}

const HOLD = path.join(ROOT, 'hold.mjs')
fs.writeFileSync(
  HOLD,
  [
    `import { spawn } from 'node:child_process'`,
    `import fs from 'node:fs'`,
    `import path from 'node:path'`,
    `const [dir, role] = process.argv.slice(2)`,
    `if (role === 'inner') {`,
    `  for (const s of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.on(s, () => {})`,
    `  fs.writeFileSync(path.join(dir, 'inner.pid'), String(process.pid))`,
    `} else {`,
    `  spawn(process.execPath, [process.argv[1], dir, 'inner'], { stdio: ['ignore', 'inherit', 'inherit'] })`,
    `  fs.writeFileSync(path.join(dir, 'outer.pid'), String(process.pid))`,
    `}`,
    `setTimeout(() => process.exit(0), 120000)`,
    '',
  ].join('\n'),
)
const alias = (dir) => ['-c', `alias.hold=!"${unix(process.execPath)}" "${unix(HOLD)}" "${unix(dir)}"`, 'hold']

// what both starters share: they go, with code 7, when outer and inner stand, and with code 9 when they never do
const GOES = [
  `const stands = (who) => {`,
  `  try {`,
  `    return /^[1-9][0-9]*$/.test(fs.readFileSync(path.join(dir, who + '.pid'), 'utf8'))`,
  `  } catch {`,
  `    return false`,
  `  }`,
  `}`,
  `const wait = setInterval(() => {`,
  `  if (!stands('outer') || !stands('inner')) return`,
  `  clearInterval(wait)`,
  `  process.exit(7)`,
  `}, 20)`,
  `setTimeout(() => process.exit(9), 60000)`,
  '',
]
const RAW = path.join(ROOT, 'ends-raw.mjs')
fs.writeFileSync(
  RAW,
  [
    `import { spawn, spawnSync } from 'node:child_process'`,
    `import fs from 'node:fs'`,
    `import path from 'node:path'`,
    `const [variant, dir, taskkill, args] = process.argv.slice(2)`,
    `const git = spawn('git', JSON.parse(args), { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })`,
    `git.once('error', () => process.exit(8))`,
    `git.stdout.on('data', () => {})`,
    `git.stderr.on('data', () => {})`,
    `fs.writeFileSync(path.join(dir, 'git.pid'), String(git.pid))`,
    `process.once('exit', () => {`,
    `  const words = ['/pid', String(git.pid), '/T', '/F']`,
    `  try {`,
    `    if (variant === 'left' || variant === 'apart') {`,
    `      const k = spawn(taskkill, words, { stdio: 'ignore', windowsHide: true, detached: variant === 'apart' })`,
    `      k.once('error', () => {})`,
    `      k.unref()`,
    `    }`,
    `    if (variant === 'waited') spawnSync(taskkill, words, { stdio: 'ignore', windowsHide: true, timeout: 5000 })`,
    `  } catch {`,
    `    // counted by what is seen afterwards`,
    `  }`,
    `})`,
    ...GOES,
  ].join('\n'),
)
const BY_LIB = path.join(ROOT, 'ends-lib.mjs')
fs.writeFileSync(
  BY_LIB,
  [
    `import fs from 'node:fs'`,
    `import path from 'node:path'`,
    `const [lib, dir, args] = process.argv.slice(2)`,
    `const P = await import(lib)`,
    `P.runGit(JSON.parse(args), { stallMs: 100000 })`,
    ...GOES,
  ].join('\n'),
)

/** One round: the starter is run to its end, and what it left is looked at, then ended by its own numbers. */
async function round(label, script, words, dir) {
  fs.mkdirSync(dir, { recursive: true })
  const child = spawn(process.execPath, [script, ...words], { stdio: 'ignore', windowsHide: true })
  const code = await new Promise((r) => {
    child.once('error', () => r('not started'))
    child.once('exit', (c, s) => r(c ?? s))
  })
  const t0 = Date.now()
  const pids = { git: number(path.join(dir, 'git.pid')), outer: number(path.join(dir, 'outer.pid')), inner: number(path.join(dir, 'inner.pid')) }
  const goneAt = {}
  const open = () => Object.entries(pids).filter(([who, pid]) => pid && goneAt[who] === undefined)
  while (Date.now() - t0 < WAIT_MS && open().length) {
    for (const [who, pid] of open()) if (!there(pid)) goneAt[who] = Date.now() - t0
    if (open().length) await sleep(25)
  }
  const word = (who) => (!pids[who] ? `${who}: number not known` : goneAt[who] !== undefined ? `${who} gone within ${goneAt[who]} ms` : `${who} STILL RUNS after ${WAIT_MS} ms`)
  const left = gits()
  say(`MEASURED exit, ${label}: the node that started git ended with ${code}; ${['git', 'outer', 'inner'].map(word).join('; ')}; programs named git left on the machine: ${left < 0 || BEFORE < 0 ? 'cannot be listed' : left - BEFORE}`)
  // asked of the delivered library alone, anything that still runs is a fault of the library
  if (LIBRARY_ALONE && (open().length || (left >= 0 && BEFORE >= 0 && left - BEFORE > 0)))
    say(`PROBLEM exit, ${label}: the library left something running at the tool's own end: ${open().map(([who]) => who).join(', ') || 'a program named git'}`)
  for (const [who, pid] of open()) {
    if (WIN) spawnSync(TASKKILL, ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 10000 })
    else
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // gone already
      }
    for (const end = Date.now() + 5000; Date.now() < end && there(pid); ) await sleep(25)
    if (there(pid)) say(`PROBLEM exit, ${label}: ${who} (${pid}) still runs after this file itself ended it`)
  }
}

let BEFORE = -1
async function main() {
  BEFORE = gits()
  const where = spawnSync(WIN ? 'where' : 'which', ['git'], { encoding: 'utf8', windowsHide: true })
  const first = String(where.stdout || '').split(/\r?\n/)[0]
  const version = spawnSync('git', ['--version'], { encoding: 'utf8', windowsHide: true })
  say(`MEASURED exit: ${os.type()} ${os.release()} ${os.arch()}, node ${process.version}, ${String(version.stdout || '').trim()}; git is found first at ${first}`)

  let n = 0
  for (const variant of LIBRARY_ALONE ? [] : ['none', 'left', 'apart', 'waited'])
    for (let i = 1; i <= ROUNDS; i += 1) {
      const dir = path.join(ROOT, `r${(n += 1)}`)
      await round(`node and git alone, taskkill ${variant}, round ${i}`, RAW, [variant, dir, TASKKILL, JSON.stringify(alias(dir))], dir)
    }

  // the library, as it stands in this checkout and with one change and with two
  const text = fs.readFileSync(LIB, 'utf8')
  const change = (from, to, s) => (s !== null && s.split(from).length === 2 ? s.replace(from, to) : null)
  const called = change(`process.once('exit', endAll)`, `process.once('exit', () => endAll())`, text)
  const waited = change(
    `        const killer = kill(child.pid)\n        killer.once('error', () => {})\n        killer.unref()\n`,
    `        waitedFor(TASKKILL, ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: END_MS })\n`,
    called,
  )
  const libs = [
    ['as it stands in this checkout', text],
    ['with its exit listener called without a word', called],
    ['with that and with taskkill waited for at the end', waited === null ? null : `import { spawnSync as waitedFor } from 'node:child_process'\n${waited}`],
  ]
  for (const [name, source] of LIBRARY_ALONE ? libs.slice(0, 1) : libs) {
    if (source === null) {
      say(`PROBLEM exit, the library ${name}: the lines to change were not found once in tools/lib/film-parts.mjs`)
      continue
    }
    const file = path.join(ROOT, `lib-${(n += 1)}.mjs`)
    fs.writeFileSync(file, source)
    for (let i = 1; i <= ROUNDS; i += 1) {
      const dir = path.join(ROOT, `r${(n += 1)}`)
      await round(`the library ${name}, round ${i}`, BY_LIB, [pathToFileURL(file).href, dir, JSON.stringify(alias(dir))], dir)
    }
  }
}

try {
  await main()
} catch (e) {
  say(`PROBLEM exit: this file itself failed: ${e?.stack || e}`)
}
try {
  fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
} catch {
  // the machine is thrown away
}
process.exit(0)
