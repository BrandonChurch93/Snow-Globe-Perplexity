// Order 584, Ruling 598 point 6: one question on a hosted Windows machine.
//
// Run 9 of the long proof (47045107706), in its job where git is the starter of Git for Windows, failed one test
// of film-parts: a head of some 60 MiB against a bound of 16,777,216 bytes. The call refused with code 30 and
// nothing stayed, but the watch over the folder had not ended the fetch (`over` false): the head had come whole
// before a look saw the folder past its bound.
//
// The watch (grownPast, in tools/lib/film-parts.mjs) looks at the folder when it is asked, and after a look that
// took t ms it does not look again for 10 x t ms. That wait has no upper end. This file measures, with the
// library of this checkout and the very fetch of that test:
//   - how long a look takes, and how long the watch does not look,
//   - how often the fetch comes whole before a look says that it is past its bound,
//   - and the same with that wait held to a number of ms (WATCH_CAPS, one variant for each number).
// It changes the library only in a copy of its own, by putting one function in the place of another, and says
// PROBLEM when the lines to change are not found once.
//
// Lines begin with MEASURED or PROBLEM. This file always ends with code 0. It uses no access and writes nothing
// outside a folder of its own, which it takes away again.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = process.env.WATCH_REPO || path.resolve(HERE, '..', '..')
const LIB = path.join(REPO, 'tools', 'lib', 'film-parts.mjs')
const ROOT = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'parts-watch-584-'))
const ROUNDS = Number(process.env.WATCH_ROUNDS || 12)
const MIB = 1024 * 1024
const BYTES = Number(process.env.WATCH_MIB || 80) * MIB
const CAPS = String(process.env.WATCH_CAPS || '50,20')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => Number.isFinite(n) && n > 0)
const BRANCH = 'film/4k-parts'
const WIN = process.platform === 'win32'
const say = (line) => process.stdout.write(`${line}\n`)

const g = (dir, args, input) => {
  const r = spawnSync('git', ['--git-dir', dir, '-c', 'user.name=watch', '-c', 'user.email=watch@example.invalid', ...args], { input, maxBuffer: 1 << 30, windowsHide: true })
  if (r.status !== 0) throw new Error(`git ${args.slice(0, 3).join(' ')}: ${String(r.stderr).slice(0, 300)}`)
  return r.stdout.toString('utf8')
}

/** A far end in a folder of this disk, whose branch has a head that is large by itself (as the test makes it). */
function makeOrigin() {
  const origin = path.join(ROOT, 'origin.git')
  spawnSync('git', ['init', '--quiet', '--bare', origin], { windowsHide: true })
  g(origin, ['config', 'uploadpack.allowFilter', 'true'])
  const blob = g(origin, ['hash-object', '-w', '--stdin'], 'a file\n').trim()
  const tree = g(origin, ['mktree'], `100644 blob ${blob}\tREADME.md\n`).trim()
  const parent = g(origin, ['commit-tree', tree, '-m', 'the first']).trim()
  const who = 'test <test@example.invalid> 1700000000 +0000'
  const text = `tree ${tree}\nparent ${parent}\nauthor ${who}\ncommitter ${who}\n\n${randomBytes(Math.ceil((BYTES * 3) / 4)).toString('base64')}\n`
  const commit = g(origin, ['-c', 'core.compression=0', 'hash-object', '-t', 'commit', '-w', '--stdin'], text).trim()
  g(origin, ['update-ref', `refs/heads/${BRANCH}`, commit])
  return origin
}

// the watch as it stands, word for word
const AS_IT_STANDS = `function grownPast(dir, most) {
  const from = dirBytes(dir)
  let next = 0
  let last = false
  const now = () => {
    const t0 = Date.now()
    last = dirBytes(dir) - from > most
    next = Date.now() + 10 * (Date.now() - t0)
    return last
  }
  return { now, soon: () => (Date.now() < next ? last : now()) }
}
`
/** The same watch, which also writes down every look and every question; `cap` holds its wait to that many ms. */
const measuring = (cap) => `function grownPast(dir, most) {
  const from = dirBytes(dir)
  let next = 0
  let last = false
  const now = () => {
    const t0 = Date.now()
    const p0 = performance.now()
    const held = dirBytes(dir) - from
    last = held > most
    next = Date.now() + ${cap === null ? '10 * (Date.now() - t0)' : `Math.min(10 * (Date.now() - t0), ${cap})`}
    globalThis.__watch?.looks.push({ at: p0, took: performance.now() - p0, held, far: last })
    return last
  }
  return {
    now,
    soon: () => {
      globalThis.__watch?.asks.push(performance.now())
      return Date.now() < next ? last : now()
    },
  }
}
`

const most = (list) => (list.length ? Math.max(...list) : 0)
const middle = (list) => (list.length ? [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] : 0)
const gaps = (times) => times.slice(1).map((t, i) => t - times[i])
const ms = (n) => `${Math.round(n * 10) / 10} ms`

async function variant(name, cap, origin, n) {
  const text = fs.readFileSync(LIB, 'utf8')
  if (text.split(AS_IT_STANDS).length !== 2) {
    say(`PROBLEM watch, ${name}: the watch was not found once, word for word, in tools/lib/film-parts.mjs`)
    return
  }
  const file = path.join(ROOT, `lib-${n}.mjs`)
  fs.writeFileSync(file, `import { performance } from 'node:perf_hooks'\n${text.replace(AS_IT_STANDS, measuring(cap))}`)
  const P = await import(pathToFileURL(file).href)
  const all = { whole: 0, ended: 0, other: 0, took: [], waits: [], asks: [], held: [], firstFar: [] }
  for (let i = 1; i <= ROUNDS; i += 1) {
    const scratch = path.join(ROOT, `scratch-${n}-${i}`)
    const fetches = []
    const git = async (args, o) => {
      const fetch = args.includes('fetch')
      if (fetch) globalThis.__watch = { looks: [], asks: [], from: performance.now() }
      const r = await P.runGit(args, o)
      if (fetch) {
        const w = globalThis.__watch
        globalThis.__watch = undefined
        fetches.push({ over: r.over === true, code: r.code, endSeen: r.endSeen, bytes: P.dirBytes(o.gitDir), ms: performance.now() - w.from, looks: w.looks, asks: w.asks })
      }
      return r
    }
    let e = null
    try {
      await P.sums({ repo: origin, branch: BRANCH, scratch, git })
    } catch (x) {
      e = x
    }
    const f = fetches[0]
    if (!f || fetches.length !== 1 || !e || e.code !== P.CODE.MANIFEST) {
      all.other += 1
      say(`PROBLEM watch, ${name}, round ${i}: not the refusal that was looked for: ${fetches.length} fetch(es), ${e ? `code ${e.code}: ${String(e.message).slice(0, 200)}` : 'no refusal'}`)
      continue
    }
    const tooks = f.looks.map((l) => l.took)
    const waits = gaps(f.looks.map((l) => l.at))
    const asks = gaps(f.asks)
    const far = f.looks.find((l) => l.far)
    if (f.over) all.ended += 1
    else all.whole += 1
    all.took.push(...tooks)
    all.waits.push(...waits)
    all.asks.push(...asks)
    all.held.push(f.bytes)
    if (far) all.firstFar.push(far.held)
    say(
      `MEASURED watch, ${name}, round ${i}: ${f.over ? 'the fetch was ended by the watch' : 'THE FETCH CAME WHOLE, no look saw it past its bound before git had ended'} (git's code ${f.code}${f.endSeen === undefined ? '' : `, end seen ${f.endSeen}`}); the folder held ${f.bytes} bytes at the answer; the fetch took ${ms(f.ms)}; ${f.looks.length} looks, the longest ${ms(most(tooks))}; the longest time without a look ${ms(most(waits))}; ${f.asks.length} questions, the longest time between two ${ms(most(asks))}; ${far ? `the first look past the bound saw ${far.held} bytes` : 'no look saw the folder past its bound'}`,
    )
    try {
      fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    } catch {
      // it stays until the end
    }
  }
  say(
    `MEASURED watch, ${name}, ${ROUNDS} rounds: ended by the watch ${all.ended}, CAME WHOLE ${all.whole}, other ${all.other}; a look took ${ms(middle(all.took))} in the middle and ${ms(most(all.took))} at the most; the time from one look to the next was ${ms(middle(all.waits))} in the middle and ${ms(most(all.waits))} at the most; from one question to the next ${ms(middle(all.asks))} in the middle and ${ms(most(all.asks))} at the most; the folder held ${Math.min(...all.held, Infinity)} to ${most(all.held)} bytes at the answer; the first look past the bound saw ${Math.min(...all.firstFar, Infinity)} to ${most(all.firstFar)} bytes`,
  )
}

try {
  const where = spawnSync(WIN ? 'where' : 'which', ['git'], { encoding: 'utf8', windowsHide: true })
  const version = spawnSync('git', ['--version'], { encoding: 'utf8', windowsHide: true })
  say(`MEASURED watch: ${os.type()} ${os.release()} ${os.arch()}, ${os.cpus().length} processors, node ${process.version}, ${String(version.stdout || '').trim()}; git is found first at ${String(where.stdout || '').split(/\r?\n/)[0]}`)
  const t0 = performance.now()
  const origin = makeOrigin()
  say(`MEASURED watch: a far end in a folder of this disk with a head of ${BYTES} bytes of words, made in ${ms(performance.now() - t0)}; the bound of a head is 16777216 bytes`)
  let n = 0
  await variant('the watch as it stands', null, origin, (n += 1))
  for (const cap of CAPS) await variant(`the watch with its wait held to ${cap} ms`, cap, origin, (n += 1))
} catch (e) {
  say(`PROBLEM watch: this file itself failed: ${e?.stack || e}`)
}
try {
  fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
} catch {
  // the machine is thrown away
}
process.exit(0)
