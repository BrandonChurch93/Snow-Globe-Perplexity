// THE LAUNCHER OF THE SENDING. It calls the sender of the film's parts (film-parts.mjs, beside it) and goes by one
// thing alone: the field way in the last line of JSON of each call. It reads no exit code and no words for their
// meaning. Node's built ins only and no import from the repository, so that it runs from the folder send, which
// holds the folder tools and the files at the root and nothing else.
//
// WHAT IT DOES AT EACH VALUE OF way
//   done         ends well: SENT (DONE for a word other than send).
//   again        calls the same line again at once.
//   wait         calls the same line again after a pause.
//   new-clone    makes a new folder beside the old one, by one step that fails where the name stands, hands the
//   new-out      sender a name inside it for --clone, --out or --scratch, and calls again. The old place stays as
//   new-scratch  it is; the launcher removes and moves nothing there.
//   stop         calls nothing more: STOPPED. So does a value that is not in this list, and a line without the field.
// A call that leaves no whole last line of JSON, that is ended hard, or that the launcher ends at its time limit:
// the same line again. Every one of these has a bound (BOUNDS below), and a bound that is reached is STOPPED.
//
// NO OPTIONAL WRITE OF GIT. Every call of the sender gets GIT_OPTIONAL_LOCKS=0 in its environment from the launcher
// itself. So a git status that the sender, or a tool that the sender starts, runs in a checkout it only reads (the
// check of the pin in the folder of the film) reads the index there and does not write it anew.
//
// ONE CALL OF THE LAUNCHER IS SHORT. The program that runs its line gives a line ten minutes, so one call begins a
// call of the sender only in its first seconds and ends with one of three words: GOES ON (run the same line
// again), SENT or STOPPED. What it counted stands in its record, below the folder send, so the bounds hold over all
// calls together. SENT and STOPPED stay: the same line run again prints the same end and calls nothing.
//
// THE TREE. After every call it looks until no process that the call started lives: on Linux by /proc (the parent
// of each process and its group), on Windows by one PowerShell that reads Win32_Process again and again. Where it
// ends a call itself it ends every process it saw of the tree and looks until they are gone. What it saw stands in
// the record of the call. A process whose parent came and went between two looks is not seen on Windows.
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'

export const NAME = 'send-films'
export const VERSION = '1.0.1'
export const WAYS = ['done', 'again', 'wait', 'new-clone', 'new-out', 'new-scratch', 'stop']
export const EXIT = { DONE: 0, ERROR: 1, GOES_ON: 3, STOPPED: 4 }
/** The switch of the sender that each new place belongs to. */
export const PLACE = { 'new-clone': '--clone', 'new-out': '--out', 'new-scratch': '--scratch' }

/** The bounds. The page SEND-THE-FILMS.md names every one of them, and a test holds the two together. */
export const BOUNDS = {
  /** what the program that runs the line gives one line, in seconds: the launcher fits into it */
  lineSeconds: 600,
  /** a call of the sender is begun only within this many seconds of a call of the launcher */
  startBySeconds: 30,
  /** the launcher ends a call of the sender, with its whole tree, after this many seconds */
  callSeconds: 495,
  /** the pause before the same line is called again at the value wait, in seconds */
  pauseSeconds: 20,
  /** how long the launcher looks for the end of a tree, after a call's end and again after it ended one itself */
  treeSeconds: 15,
  /** the most answers again of one record */
  again: 200,
  /** the most answers wait of one record */
  wait: 60,
  /** the most new places of each kind (new-clone, new-out, new-scratch) of one record */
  places: 3,
  /** the most calls without a line of JSON, running and in all */
  silentRunning: 3,
  silentInAll: 9,
  /** the most calls that the launcher ended at their time limit, running and in all */
  lateRunning: 3,
  lateInAll: 9,
  /** the most calls of the launcher running that found a process of an earlier tree still alive */
  held: 5,
  /** the most time of one record from its first call, in hours */
  hours: 8,
  /** the room that must be free on the disk before a new place is made, in MiB */
  roomMiB: 8192,
}

const WIN = process.platform === 'win32'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
/** Waits for a promise, for `ms` at the most, and leaves no timer behind that would hold the end of the launcher up. */
const within = async (promise, ms) => {
  let timer
  try {
    return await Promise.race([promise, new Promise((r) => (timer = setTimeout(r, ms)))])
  } finally {
    clearTimeout(timer)
  }
}
const systemFile = (...names) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', ...names)

/**
 * The digest that names a sender: the SHA-256 of the two lines that `sha256sum tools/film-parts.mjs
 * tools/lib/film-parts.mjs` prints in a checkout, so `... | sha256sum` gives the same 64 characters there.
 * @param {string} tools the folder that holds film-parts.mjs and lib/film-parts.mjs
 */
export function senderDigest(tools) {
  const files = [['tools/film-parts.mjs', path.join(tools, 'film-parts.mjs')], ['tools/lib/film-parts.mjs', path.join(tools, 'lib', 'film-parts.mjs')]]
  const text = files.map(([name, file]) => `${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}  ${name}\n`).join('')
  return createHash('sha256').update(text).digest('hex')
}

/**
 * The last line of an output, byte for byte, where it is whole (the output ends with a line end) and is one JSON
 * object. Else null: a cut line and a page of words are no line of JSON.
 * @param {Buffer} out
 * @returns {{ line: Buffer, object: any } | null}
 */
export function lastLine(out) {
  if (out.length < 2 || out[out.length - 1] !== 0x0a) return null
  let end = out.length - 1
  const start = out.lastIndexOf(0x0a, end - 1) + 1
  if (end > start && out[end - 1] === 0x0d) end--
  const line = out.subarray(start, end)
  try {
    const object = JSON.parse(line.toString('utf8'))
    if (object && typeof object === 'object' && !Array.isArray(object)) return { line, object }
  } catch {}
  return null
}

/**
 * What follows a call, by the field way alone. Pure: the counts go in and come out.
 * @param {Record<string, number>} counts
 * @param {{ kind: 'json', way: unknown } | { kind: 'silent' } | { kind: 'late' }} outcome
 * @returns {{ act: 'end' | 'again' | 'pause' | 'place' | 'stopped', kind?: string, why: string, counts: Record<string, number> }}
 */
export function decide(counts, outcome, bounds = BOUNDS) {
  const c = { ...counts }
  const up = (k) => (c[k] = (c[k] ?? 0) + 1)
  if (outcome.kind === 'late') {
    up('late')
    up('lateRunning')
    c.silentRunning = 0
    if (c.lateRunning >= bounds.lateRunning) return { act: 'stopped', why: `${c.lateRunning} calls running were ended at their time limit, and the bound is ${bounds.lateRunning}`, counts: c }
    if (c.late >= bounds.lateInAll) return { act: 'stopped', why: `${c.late} calls in all were ended at their time limit, and the bound is ${bounds.lateInAll}`, counts: c }
    return { act: 'again', why: 'the call was ended at its time limit, so the same line is called again', counts: c }
  }
  if (outcome.kind === 'silent') {
    up('silent')
    up('silentRunning')
    c.lateRunning = 0
    if (c.silentRunning >= bounds.silentRunning) return { act: 'stopped', why: `${c.silentRunning} calls running left no line of JSON, and the bound is ${bounds.silentRunning}`, counts: c }
    if (c.silent >= bounds.silentInAll) return { act: 'stopped', why: `${c.silent} calls in all left no line of JSON, and the bound is ${bounds.silentInAll}`, counts: c }
    return { act: 'again', why: 'the call left no line of JSON, so the same line is called again', counts: c }
  }
  c.silentRunning = 0
  c.lateRunning = 0
  const way = outcome.way
  if (way === 'done') return { act: 'end', why: 'the sender says done', counts: c }
  if (way === 'again') {
    up('again')
    if (c.again > bounds.again) return { act: 'stopped', why: `the sender said again ${c.again} times, and the bound is ${bounds.again}`, counts: c }
    return { act: 'again', why: 'the sender says again', counts: c }
  }
  if (way === 'wait') {
    up('wait')
    if (c.wait > bounds.wait) return { act: 'stopped', why: `the sender said wait ${c.wait} times, and the bound is ${bounds.wait}`, counts: c }
    return { act: 'pause', why: 'the sender says wait', counts: c }
  }
  if (typeof way === 'string' && Object.hasOwn(PLACE, way)) {
    up(way)
    if (c[way] > bounds.places) return { act: 'stopped', why: `the sender said ${way} ${c[way]} times, and the bound is ${bounds.places} new places of a kind`, counts: c }
    return { act: 'place', kind: way, why: `the sender says ${way}`, counts: c }
  }
  if (way === 'stop') return { act: 'stopped', why: 'the sender says stop', counts: c }
  if (way === undefined) return { act: 'stopped', why: 'the last line of JSON of the sender has no field way', counts: c }
  return { act: 'stopped', why: `the field way holds a value that is not in the list: ${JSON.stringify(way)}`, counts: c }
}

/**
 * The folder beside `base` that a new place gets, and the value the sender is handed: a name inside it, which
 * cannot be there. The folder is made by one step that fails where the name stands; nothing is made above it.
 * @param {string} base the place the line named first (a folder; for --out the folder of the file)
 * @param {string} leaf the name inside the new folder
 * @param {{ most?: number, mkdir?: (folder: string) => void }} [o]
 */
export function makePlace(base, leaf, o = {}) {
  const mkdir = o.mkdir ?? ((folder) => fs.mkdirSync(folder))
  const tried = []
  for (let n = 2; n < 2 + (o.most ?? 24); n++) {
    const folder = `${base}-${n}`
    try {
      mkdir(folder)
      return { folder, value: path.join(folder, leaf), n, tried }
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e
      tried.push(folder)
    }
  }
  throw Object.assign(new Error(`no free name beside ${base}: ${tried.length} names stand already (${tried[0]} to ${tried[tried.length - 1]})`), { code: 'NO_NAME' })
}

// ---------------------------------------------------------------------------------------------------------------
// THE TREE OF A CALL

function procTable() {
  const table = new Map()
  for (const name of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue
    try {
      const stat = fs.readFileSync(`/proc/${name}/stat`, 'utf8')
      const close = stat.lastIndexOf(') ')
      const f = stat.slice(close + 2).split(' ')
      if (f[0] === 'Z') continue
      table.set(Number(name), { name: stat.slice(stat.indexOf('(') + 1, close), ppid: Number(f[1]), pgrp: Number(f[2]), started: f[19] })
    } catch {}
  }
  return table
}

/** Linux: the processes under `root` by their parents, and those in a group that one of them leads. */
function procWatch(root, known = []) {
  const seen = new Map()
  for (const k of known) seen.set(k.pid, { started: String(k.started), name: k.name ?? '' })
  let looks = 0
  return {
    how: '/proc',
    seen,
    looks: () => looks,
    async look() {
      looks++
      const table = procTable()
      if (root && !seen.has(root) && table.has(root)) seen.set(root, { started: table.get(root).started, name: table.get(root).name })
      for (let grew = true; grew; ) {
        grew = false
        for (const [pid, p] of table) {
          if (seen.has(pid)) continue
          const parent = seen.get(p.ppid)
          const leader = seen.get(p.pgrp)
          const byParent = parent && table.get(p.ppid)?.started === parent.started
          const byGroup = leader && Number(p.started) >= Number(leader.started)
          if (!byParent && !byGroup) continue
          seen.set(pid, { started: p.started, name: p.name })
          grew = true
        }
      }
      return [...seen].filter(([pid, s]) => table.get(pid)?.started === s.started).map(([pid, s]) => ({ pid, started: s.started, name: s.name }))
    },
    kill(alive) {
      for (const p of alive) {
        try {
          process.kill(-p.pid, 'SIGKILL')
        } catch {}
        try {
          process.kill(p.pid, 'SIGKILL')
        } catch {}
      }
    },
    stop() {},
  }
}

/**
 * Windows: the text of the one PowerShell that looks again and again. Each look prints one line: TREE, the hour
 * of the look in ms, and the living processes of the tree as number:hour of birth:name with | between them.
 * A process belongs to the tree when its parent does and it was born after its parent; the number of a parent
 * that the system gave to another program since does not count for what was born after that one.
 */
export function watcherScript(root, sinceMs, known = []) {
  return String.raw`$ErrorActionPreference = 'SilentlyContinue'
$root = ${Number(root) || 0}
$since = [DateTimeOffset]::FromUnixTimeMilliseconds(${Math.floor(sinceMs)}).UtcDateTime
$known = @{}
${known.map((k) => `$known[${Number(k.pid)}] = [long]${String(k.started).replace(/\D/g, '') || '0'}`).join('\n')}
$first = $true
while ($true) {
  $at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $all = @(Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, CreationDate, Name)
  $by = @{}
  foreach ($p in $all) { $by[[int]$p.ProcessId] = $p }
  if ($first -and $root -gt 0 -and -not $known.ContainsKey($root)) {
    $r = $by[$root]
    if ($r -and $r.CreationDate -and $r.CreationDate.ToUniversalTime() -ge $since) { $known[$root] = [long]$r.CreationDate.ToUniversalTime().Ticks } else { $known[$root] = [long]0 }
  }
  $first = $false
  $grew = $true
  while ($grew) {
    $grew = $false
    foreach ($p in $all) {
      $id = [int]$p.ProcessId
      $parent = [int]$p.ParentProcessId
      if ($known.ContainsKey($id) -or -not $known.ContainsKey($parent) -or -not $p.CreationDate) { continue }
      $born = $p.CreationDate.ToUniversalTime()
      if ($born -lt $since) { continue }
      $parentBorn = [long]$known[$parent]
      if ($parentBorn -gt 0 -and $born.Ticks -lt $parentBorn) { continue }
      $now = $by[$parent]
      if ($now -and $now.CreationDate) {
        $nowBorn = [long]$now.CreationDate.ToUniversalTime().Ticks
        if ($nowBorn -ne $parentBorn -and $born.Ticks -ge $nowBorn) { continue }
      }
      $known[$id] = [long]$born.Ticks
      $grew = $true
    }
  }
  $alive = @()
  foreach ($id in @($known.Keys)) {
    $p = $by[[int]$id]
    if ($p -and $p.CreationDate -and [long]$known[$id] -gt 0 -and [long]$p.CreationDate.ToUniversalTime().Ticks -eq [long]$known[$id]) { $alive += ('{0}:{1}:{2}' -f $id, $known[$id], $p.Name) }
  }
  [Console]::Out.WriteLine('TREE ' + $at + ' ' + ($alive -join '|'))
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 600
}
`
}

function windowsWatch(root, sinceMs, known = []) {
  const seen = new Map()
  for (const k of known) seen.set(k.pid, { started: String(k.started), name: k.name ?? '' })
  const waiters = []
  let looks = 0
  let dead = false
  let rest = ''
  const encoded = Buffer.from(watcherScript(root, sinceMs, known), 'utf16le').toString('base64')
  const child = spawn(systemFile('WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
  const give = (at, alive) => {
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (alive !== null && waiters[i].asked > at) continue
      waiters.splice(i, 1)[0].resolve(alive)
    }
  }
  child.stdout.on('data', (d) => {
    rest += d.toString('utf8')
    for (let cut = rest.indexOf('\n'); cut >= 0; cut = rest.indexOf('\n')) {
      const m = /^TREE (\d+) ?(.*)$/.exec(rest.slice(0, cut).trim())
      rest = rest.slice(cut + 1)
      if (!m) continue
      looks++
      const alive = m[2] ? m[2].split('|').map((t) => t.split(':')).map(([pid, started, ...name]) => ({ pid: Number(pid), started, name: name.join(':') })) : []
      for (const p of alive) seen.set(p.pid, { started: p.started, name: p.name })
      give(Number(m[1]), alive)
    }
  })
  const gone = () => {
    dead = true
    give(Infinity, null)
  }
  child.on('error', gone)
  child.on('exit', gone)
  return {
    how: 'Win32_Process',
    seen,
    looks: () => looks,
    /** The first look that began after this was asked, or null where none came in time. */
    look(timeoutMs = 20000) {
      return new Promise((resolve) => {
        if (dead) return resolve(null)
        const w = { asked: Date.now(), resolve }
        waiters.push(w)
        setTimeout(() => {
          const i = waiters.indexOf(w)
          if (i >= 0) waiters.splice(i, 1)[0].resolve(null)
        }, timeoutMs).unref?.()
      })
    },
    kill(alive) {
      for (const p of alive) spawnSync(systemFile('taskkill.exe'), ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 20000 })
    },
    stop() {
      try {
        child.kill()
      } catch {}
    },
  }
}

const watchOf = (root, sinceMs, known) => (WIN ? windowsWatch(root, sinceMs, known) : procWatch(root, known))
const named = (alive) => (alive ?? []).map((p) => ({ pid: p.pid, name: p.name, started: p.started }))

/**
 * Looks until nothing of the tree lives, for `treeMs`; ends what still lives then, the whole of it, and looks for
 * `treeMs` again. Writes what it saw into `tree`. Returns what was left alive after all that.
 */
async function untilGone(watch, tree, treeMs, endNow) {
  let alive = await watch.look()
  if (alive === null) {
    // the tree cannot be seen: the launcher waits the time out and says so
    tree.blind = true
    await sleep(treeMs)
    return []
  }
  if (!endNow) {
    tree.after = named(alive)
    for (const until = Date.now() + treeMs; alive?.length && Date.now() < until; ) {
      await sleep(250)
      alive = await watch.look()
    }
  }
  if (alive?.length) {
    tree.ended.push(...named(alive))
    watch.kill(alive)
    for (const until = Date.now() + treeMs; alive?.length && Date.now() < until; ) {
      await sleep(250)
      alive = await watch.look()
      if (alive?.length) watch.kill(alive)
    }
  }
  if (alive === null) {
    tree.blind = true
    await sleep(treeMs)
  }
  return named(alive)
}

/** The environment of a call of the sender: that of the launcher, with no optional write of git below it. */
export function senderEnv(env = process.env) {
  const out = {}
  for (const [k, v] of Object.entries(env)) if (k.toUpperCase() !== 'GIT_OPTIONAL_LOCKS' && v !== undefined) out[k] = v
  out.GIT_OPTIONAL_LOCKS = '0'
  return out
}

/**
 * One call of the sender: started, watched, ended at its limit where it does not end by itself, and waited for
 * until no process of its tree lives.
 */
async function callSender({ node, script, args, limitMs, treeMs, onSpawn }) {
  const began = Date.now()
  const outs = []
  const errs = []
  const child = spawn(node, [script, ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: !WIN, env: senderEnv() })
  child.stdout.on('data', (d) => outs.push(d))
  child.stderr.on('data', (d) => errs.push(d))
  let result = null
  const exited = new Promise((resolve) => {
    child.on('error', (e) => resolve({ code: null, signal: null, error: String(e?.message ?? e) }))
    child.on('exit', (code, signal) => resolve({ code, signal }))
  }).then((r) => (result = r))
  const closed = new Promise((resolve) => child.on('close', resolve))
  const watch = watchOf(child.pid, began - 5000, [])
  const tree = { how: watch.how, looks: 0, seen: [], after: [], ended: [], left: [], blind: false }
  onSpawn?.(child.pid, watch)
  let late = false
  try {
    while (!result) {
      const alive = await Promise.race([watch.look(), exited.then(() => undefined)])
      if (alive === null) tree.blind = true
      if (result) break
      if (Date.now() - began >= limitMs) {
        late = true
        break
      }
      await within(exited, Math.min(500, Math.max(50, limitMs - (Date.now() - began))))
    }
    if (late) {
      // the launcher ends the call: every process it sees of the tree, and where it sees none, its own child
      const alive = await watch.look()
      if (alive?.length) {
        tree.ended.push(...named(alive))
        watch.kill(alive)
      } else if (!result) {
        tree.ended.push({ pid: child.pid, name: 'the call itself', started: '' })
        if (WIN) spawnSync(systemFile('taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 20000 })
        else {
          try {
            process.kill(-child.pid, 'SIGKILL')
          } catch {}
          child.kill('SIGKILL')
        }
      }
      await within(exited, treeMs)
    }
    tree.left = await untilGone(watch, tree, treeMs, late)
    await within(closed, 2000)
  } finally {
    watch.stop()
  }
  tree.looks = watch.looks()
  tree.seen = [...watch.seen].map(([pid, s]) => ({ pid, name: s.name }))
  return { pid: child.pid, code: result?.code ?? null, signal: result?.signal ?? null, error: result?.error ?? null, out: Buffer.concat(outs), err: Buffer.concat(errs), seconds: Math.round((Date.now() - began) / 100) / 10, late, tree }
}

// ---------------------------------------------------------------------------------------------------------------
// THE RECORD AND THE RUN

const writeWhole = (file, data) => {
  fs.writeFileSync(`${file}.new`, data)
  fs.renameSync(`${file}.new`, file)
}
const alivePid = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e?.code === 'EPERM'
  }
}
const freeMiB = (folder) => {
  const s = fs.statfsSync(folder)
  return Math.floor((Number(s.bavail) * Number(s.bsize)) / 1048576)
}
const startedOf = (pid) => {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
    return stat.slice(stat.lastIndexOf(') ') + 2).split(' ')[19]
  } catch {
    return ''
  }
}

/**
 * One call of the launcher. Returns its exit code. Everything it says goes through `say` (a line) and `raw`
 * (bytes, for the last line of the sender, which is handed on byte for byte).
 * @param {{ line: string[], senderSha256: string, tools: string, record: string, round?: number, bounds?: Partial<typeof BOUNDS>, node?: string, say: (line: string) => void, raw: (bytes: Buffer) => void }} o
 */
export async function run(o) {
  const t0 = Date.now()
  const b = { ...BOUNDS, ...(o.bounds ?? {}) }
  const { say, raw } = o
  const word = String(o.line[0] ?? '')
  const good = word === 'send' ? 'SENT' : 'DONE'
  const folder = path.join(o.record, `${word.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'line'}-${o.round ?? 1}`)
  const file = (name) => path.join(folder, name)
  const script = path.join(o.tools, 'film-parts.mjs')
  let rec = null

  /** The three last lines of every call of the launcher: the exit code of the sender, its last line of JSON byte for byte, and the word that decides. */
  const close = (word3, words, code, keep = '') => {
    let exit = 'none'
    let line = null
    try {
      line = fs.readFileSync(file('last-line.json'))
      exit = fs.readFileSync(file('last-exit.txt'), 'utf8').trim() || 'none'
    } catch {}
    if (!line?.length) exit = 'none'
    // where calls came after the one that gave the line of JSON, a line above says which call it is of
    const of = rec?.lastJson?.call
    if (line?.length && of && of !== rec.calls) head(`SENDER LINE BELOW: it is of call ${of}, the last call that gave one; ${rec.calls - of} later ${rec.calls - of === 1 ? 'call' : 'calls'} gave none.`)
    if (keep === 'end') {
      // what the entry carries as files: the end itself, and what the sender said last, byte for byte
      const send = ['end.txt', 'last-line.json', 'last-exit.txt'].filter((name) => name === 'end.txt' || (line?.length && fs.existsSync(file(name))))
      try {
        if (fs.statSync(file('calls.jsonl')).size < 1000000) send.push('calls.jsonl')
      } catch {}
      head(`FILES FOR THE ENTRY: ${send.map(file).join(',')}`)
    }
    say(`SENDER EXIT CODE: ${exit}`)
    if (line?.length) {
      raw(line)
      raw(Buffer.from('\n'))
    } else say('SENDER LAST LINE: none')
    const last = `${word3}: ${words}`
    say(last)
    if (keep) {
      const block = Buffer.concat([Buffer.from(heads.map((l) => `${l}\n`).join('')), Buffer.from(`SENDER EXIT CODE: ${exit}\n`), line?.length ? Buffer.concat([line, Buffer.from('\n')]) : Buffer.from('SENDER LAST LINE: none\n'), Buffer.from(`${last}\n`)])
      try {
        writeWhole(file('state.txt'), block)
        if (keep === 'end') writeWhole(file('end.txt'), block)
      } catch {}
    }
    return code
  }
  /** The lines above the last three that belong to an end: the files and the place at SENT, the sender's own words at STOPPED. */
  const heads = []
  const head = (line) => {
    heads.push(line)
    say(line)
  }
  /** An end that stands is printed again as it was written, byte for byte, and nothing is called. */
  const again = (code) => {
    say(`THIS END STANDS SINCE ${rec.endedAt}. Nothing is called now; here it is again.`)
    raw(fs.readFileSync(file('end.txt')))
    return code
  }
  const AFTER_STOP = 'Nothing more is called. Write the entry THE SENDING STOPPED, as the page says, and wait for the Builder\'s entry'
  /** A refusal of the launcher itself, before any call of this line: nothing is written into the record's state. */
  const refuse = (why) => close('STOPPED', `${why}. No call was made. ${AFTER_STOP}`, EXIT.STOPPED)

  if (!WIN && process.platform !== 'linux') return refuse(`this launcher looks at the processes of a call on Windows and on Linux, and this system is ${process.platform}`)
  if (!word) return refuse('the line names no word of the sender after the two dashes')
  if (!/^[0-9a-f]{64}$/.test(o.senderSha256 ?? '')) return refuse('--sender-sha256 wants the 64 characters that the Builder\'s entry names for the sender')
  let digest
  try {
    digest = senderDigest(o.tools)
  } catch (e) {
    return refuse(`the sender cannot be read in ${o.tools} (${e?.code ?? e?.message})`)
  }
  if (digest !== o.senderSha256) return refuse(`the sender in ${o.tools} has the digest ${digest}, and the line names ${o.senderSha256}: this launcher runs no other sender than the named one`)
  const minutes = o.line.indexOf('--minutes')
  if (minutes >= 0 && !(Number(o.line[minutes + 1]) > 0 && Number(o.line[minutes + 1]) * 60 + 15 <= b.callSeconds)) return refuse(`the line gives a call of the sender --minutes ${o.line[minutes + 1]}, and the launcher ends a call after ${b.callSeconds} s: the two do not fit`)

  fs.mkdirSync(folder, { recursive: true })
  // one call of the launcher at a time on one record
  const mark = file('at-work')
  for (let tries = 0; ; tries++) {
    try {
      fs.writeFileSync(mark, `${process.pid} ${Date.now()}\n`, { flag: 'wx' })
      break
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e
      const [pid, at] = (() => {
        try {
          return fs.readFileSync(mark, 'utf8').trim().split(' ').map(Number)
        } catch {
          return [0, 0]
        }
      })()
      const lives = pid > 0 && alivePid(pid) && Date.now() - at < (b.lineSeconds + 100) * 1000
      if (lives && tries < 40) {
        await sleep(500)
        continue
      }
      if (lives) return close('GOES ON', `another call of this line is still at work on this record (process ${pid}). Run the same line again now`, EXIT.GOES_ON)
      // a mark of the launcher's own that a hard end left: it is taken away and set anew
      try {
        fs.unlinkSync(mark)
      } catch {}
    }
  }
  const leave = (code) => {
    try {
      fs.unlinkSync(mark)
    } catch {}
    return code
  }

  try {
    rec = JSON.parse(fs.readFileSync(file('record.json'), 'utf8'))
  } catch {
    rec = null
  }
  if (!rec) {
    rec = { tool: NAME, version: VERSION, word, round: o.round ?? 1, senderSha256: o.senderSha256, line: o.line, args: o.line.slice(1), began: t0, beganAt: new Date(t0).toISOString(), calls: 0, counts: {}, places: [], notBefore: 0, open: null, held: [], heldRunning: 0, state: 'GOING', why: '' }
  }
  const save = () => writeWhole(file('record.json'), `${JSON.stringify(rec, null, 1)}\n`)
  const note = (entry) => fs.appendFileSync(file('calls.jsonl'), `${JSON.stringify(entry)}\n`)
  if (JSON.stringify(rec.line) !== JSON.stringify(o.line)) return leave(refuse(`the record of round ${rec.round} in ${folder} belongs to another line of the sender. A changed line wants a round of its own (--round), and a Builder's entry names it`))
  if (rec.senderSha256 !== o.senderSha256) return leave(refuse(`the record of round ${rec.round} was begun with the sender ${rec.senderSha256}. Another sender wants a round of its own (--round), and a Builder's entry names it`))
  save()

  // an end that stands
  if (rec.state === 'SENT' || rec.state === 'DONE') return leave(again(EXIT.DONE))
  if (rec.state === 'STOPPED') return leave(again(EXIT.STOPPED))
  const stopped = (why) => {
    rec.state = 'STOPPED'
    rec.why = why
    rec.endedAt = new Date().toISOString()
    save()
    return leave(close('STOPPED', `${why}, after ${rec.calls} ${rec.calls === 1 ? 'call' : 'calls'} of the sender. ${AFTER_STOP}`, EXIT.STOPPED, 'end'))
  }
  const goesOn = (why) => {
    save()
    return leave(close('GOES ON', `${why}. Run the same line again now`, EXIT.GOES_ON, 'state'))
  }

  say(`${NAME} ${VERSION}: round ${rec.round}, the sender ${digest} as the line names it, ${rec.calls} ${rec.calls === 1 ? 'call' : 'calls'} so far. The record: ${folder}`)

  // what an earlier call of the launcher left: a call it could not see to its end, or processes that would not go
  if (rec.open || rec.held.length) {
    // on Linux a number alone names no process for certain, so the call is looked for by its number and its birth
    const known = rec.open ? (rec.open.started ? [{ pid: rec.open.pid, started: rec.open.started, name: 'the call itself' }] : []) : rec.held
    const watch = watchOf(rec.open && WIN ? rec.open.pid : 0, (rec.open ? rec.open.at : rec.began) - 5000, known)
    const tree = { how: watch.how, after: [], ended: [], left: [], blind: false }
    let left
    try {
      left = await untilGone(watch, tree, b.treeSeconds * 1000, true)
    } finally {
      watch.stop()
    }
    if (rec.open) {
      // the launcher itself was ended while this call ran: the call counts as one without a line of JSON
      const d = decide(rec.counts, { kind: 'silent' }, b)
      rec.counts = d.counts
      note({ call: rec.open.call, at: new Date().toISOString(), found: 'the launcher was ended while this call ran', tree, act: d.act, why: d.why })
      say(`CALL ${rec.open.call}: the launcher was ended while it ran. Tree: ${tree.ended.length} still alive and ended now, ${left.length} left.`)
      rec.open = null
      if (d.act === 'stopped') rec.due = d.why
    } else note({ at: new Date().toISOString(), found: 'processes of an earlier call', tree })
    rec.held = left
    rec.heldRunning = left.length ? rec.heldRunning + 1 : 0
    if (left.length) {
      const names = left.map((p) => `${p.name} ${p.pid}`).join(', ')
      if (rec.heldRunning >= b.held) return stopped(`${left.length} ${left.length === 1 ? 'process' : 'processes'} of an earlier call would not end (${names}), seen by ${rec.heldRunning} calls of the launcher running, and the bound is ${b.held}`)
      return goesOn(`${left.length} ${left.length === 1 ? 'process' : 'processes'} of an earlier call still live (${names}); the launcher ended them and looks again first`)
    }
    save()
  }
  if (rec.due) return stopped(rec.due)

  for (;;) {
    if (Date.now() - rec.began > b.hours * 3600000) return stopped(`this record is older than ${b.hours} hours, the most time in all (begun ${rec.beganAt})`)
    const pause = rec.notBefore - Date.now()
    if (pause > 0) {
      if (Date.now() - t0 + pause > b.startBySeconds * 1000) return goesOn(`the pause of ${b.pauseSeconds} s after the value wait is not over; the next call of this line waits the rest itself`)
      say(`PAUSE: ${Math.ceil(pause / 1000)} s, as the value wait asks.`)
      await sleep(pause)
    }
    if (Date.now() - t0 > b.startBySeconds * 1000) return goesOn(`this call of the launcher has run ${Math.round((Date.now() - t0) / 1000)} s, and a call of the sender is begun only in its first ${b.startBySeconds} s`)
    // the named sender and no other, before every call
    let now
    try {
      now = senderDigest(o.tools)
    } catch (e) {
      now = `unreadable (${e?.code ?? e?.message})`
    }
    if (now !== o.senderSha256) return stopped(`the sender in ${o.tools} has the digest ${now} now, and the line names ${o.senderSha256}`)

    const n = ++rec.calls
    const args = [word, ...rec.args]
    const at = Date.now()
    const r = await callSender({
      node: o.node ?? process.execPath,
      script,
      args,
      limitMs: b.callSeconds * 1000,
      treeMs: b.treeSeconds * 1000,
      onSpawn: (pid) => {
        rec.open = { call: n, pid, at, started: WIN ? '' : startedOf(pid) }
        save()
      },
    })
    fs.writeFileSync(file(`call-${n}-out.txt`), r.out)
    fs.writeFileSync(file(`call-${n}-err.txt`), r.err)
    const last = r.late || r.code === null ? null : lastLine(r.out)
    const outcome = r.late ? { kind: 'late' } : last ? { kind: 'json', way: last.object.way } : { kind: 'silent' }
    if (last) {
      writeWhole(file('last-line.json'), last.line)
      writeWhole(file('last-exit.txt'), `${r.code}\n`)
    }
    const d = decide(rec.counts, outcome, b)
    rec.counts = d.counts
    rec.open = null
    rec.held = r.tree.left
    rec.heldRunning = r.tree.left.length ? 1 : 0
    rec.last = { call: n, exit: r.code, signal: r.signal, line: Boolean(last) }
    if (last) rec.lastJson = { call: n, exit: r.code }
    note({ call: n, at: new Date(at).toISOString(), args, pid: r.pid, exit: r.code, signal: r.signal, error: r.error, seconds: r.seconds, endedByTheLauncher: r.late, lineOfJson: Boolean(last), way: last ? (last.object.way ?? null) : null, act: d.act, why: d.why, tree: r.tree })
    const saw = r.tree.blind ? 'the tree could not be looked at, so the launcher waited its time out' : `${r.tree.seen.length} ${r.tree.seen.length === 1 ? 'process' : 'processes'} seen, ${r.tree.after.length} alive at the call's end, ${r.tree.ended.length} ended by the launcher, ${r.tree.left.length} left`
    say(`CALL ${n}: ${r.late ? `ended by the launcher at its limit of ${b.callSeconds} s` : last ? `way ${typeof last.object.way === 'string' ? last.object.way : JSON.stringify(last.object.way ?? null)}` : 'no line of JSON'}, exit code ${r.code === null ? `none${r.signal ? ` (${r.signal})` : ''}` : r.code}, ${r.seconds} s. Tree by ${r.tree.how}: ${saw}.`)
    save()

    if (d.act === 'stopped') {
      const words = r.err.toString('utf8').split(/\r?\n/).filter((l) => l.trim()).slice(-4)
      for (const l of words) head(`SENDER SAID: ${l}`)
      return stopped(d.why)
    }
    if (d.act === 'end') {
      const j = last.object
      const clone = rec.args[rec.args.indexOf('--clone') + 1]
      if (Array.isArray(j.files)) for (const f of j.files) head(`${good} FILE: ${f?.name}, ${f?.bytes} bytes, SHA-256 ${f?.sha256}, ${f?.parts} parts`)
      else if (j.name) head(`${good} FILE: ${j.name}, ${j.bytes} bytes, SHA-256 ${j.sha256}, ${j.parts} parts${j.out ? `, at ${j.out}` : ''}`)
      head(`${good} WHERE: ${j.repo ?? '(the address of the line)'} branch ${j.branch ?? '(the branch of the line)'}${j.head ? ` commit ${j.head}` : ''}${j.manifestSha256 ? `; manifest SHA-256 ${j.manifestSha256}` : ''}${word === 'send' && rec.args.includes('--clone') ? `; the parts folder on this disk: ${clone}` : ''}`)
      rec.state = good
      rec.why = `${d.why} after ${n} ${n === 1 ? 'call' : 'calls'}.`
      rec.endedAt = new Date().toISOString()
      save()
      return leave(close(good, `${rec.why}${word === 'send' ? ' Write the entry THE FILES ARE SENT, as the page says.' : ''}`, EXIT.DONE, 'end'))
    }
    if (rec.held.length) return goesOn(`${rec.held.length} ${rec.held.length === 1 ? 'process' : 'processes'} of call ${n} still live (${rec.held.map((p) => `${p.name} ${p.pid}`).join(', ')}); the next call of this line looks again first`)
    if (d.act === 'pause') rec.notBefore = Date.now() + b.pauseSeconds * 1000
    if (d.act === 'place') {
      const sw = PLACE[d.kind]
      const i = rec.args.indexOf(sw)
      const first = o.line.indexOf(sw)
      // the place the line named first; a line without the switch gets its new place below the record
      const named1 = first >= 0 ? path.resolve(o.line[first + 1]) : file('scratch')
      const base = d.kind === 'new-out' ? path.dirname(named1) : named1
      const leaf = path.basename(named1)
      let made
      try {
        const above = path.dirname(base)
        const free = freeMiB(above)
        if (free < b.roomMiB) return stopped(`${d.why}, and the disk of ${above} has ${free} MiB free: a new place is made only where ${b.roomMiB} MiB are free`)
        made = makePlace(base, leaf)
        made.freeMiB = free
      } catch (e) {
        return stopped(`${d.why}, and the new place could not be made beside ${base} (${e?.code ?? ''} ${e?.message ?? e})`)
      }
      const old = i >= 0 ? rec.args[i + 1] : '(the line named none)'
      if (i >= 0) rec.args[i + 1] = made.value
      else rec.args.push(sw, made.value)
      rec.places.push({ kind: d.kind, switch: sw, folder: made.folder, value: made.value, old, at: new Date().toISOString(), afterCall: n, freeMiB: made.freeMiB, namesThatStood: made.tried })
      say(`PLACE: ${d.kind} after call ${n}. New folder ${made.folder}; ${sw} is now ${made.value}. The old one stays as it is: ${old}`)
    }
    save()
  }
}
