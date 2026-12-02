// The channel between the Builder and Claude Code on the render PC: its rules and its git lines.
// Held to tools/relay/SPEC.md. Node built ins only, and keepAwake by import as that page allows.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { keepAwake } from './handoff-machine.mjs'

export { keepAwake }

export const HEADS = {
  builder: '# From the Builder to Claude Code on the render PC',
  pc: '# From Claude Code on the render PC to the Builder',
}
export const VERCEL_JSON = '{"git":{"deploymentEnabled":false}}\n'
export const MAX_FILE_BYTES = 2000000
export const PLACEHOLDERS = ['REPO', 'RELAY_BRANCH', 'RENDER_BRANCH', 'PARTS_BRANCH', 'TOOL_COMMIT']

/** The two sides: the word in a head, the log, and who commits (see "Who commits" on the page). */
export const SIDES = {
  builder: { word: 'BUILDER', log: 'from-builder.md', name: 'Brandon Church', coAuthor: true },
  pc: { word: 'PC', log: 'from-pc.md', name: 'render-pc', coAuthor: false },
}
export const ADDRESS = '200545962+BrandonChurch93@users.noreply.github.com'
export const CO_AUTHOR = 'Co-authored-by: Perplexity <noreply@perplexity.ai>'
export const MERGE_SUBJECT = 'Merge the other side of the channel'

const HEAD_RE = /^## (BUILDER|PC) ([1-9][0-9]*)(,.*)?$/
const END_RE = /^END OF ENTRY ([1-9][0-9]*)$/

/** The lines of a log: split at CR LF or LF, spaces at the end of a line do not count. */
const linesOf = (text) => String(text ?? '').split(/\r?\n/).map((l) => l.replace(/\s+$/, ''))
const otherSide = (who) => (who === 'builder' ? 'pc' : 'builder')
const mustBeSide = (who) => {
  if (who !== 'builder' && who !== 'pc') throw new Error(`who is 'builder' or 'pc', not ${JSON.stringify(who)}`)
}

// ---------------------------------------------------------------------------------------------------------------------
// The grammar. Pure: no file and no git.

const SHA = '[0-9a-f]{40}'
const COMMIT_ROLES = { 'TOOL COMMIT': 'tool', 'RENDER PIN': 'render', 'SEND TOOLS': 'send' }
const COMMIT_RE = new RegExp(`^(TOOL COMMIT|RENDER PIN|SEND TOOLS) (${SHA})$`)
const GO_RE = /^GO ([a-z][a-z0-9-]*)$/
const ALMOST_RE = /^(STOP|GO|TOOL COMMIT|RENDER PIN|SEND TOOLS|THE JOB IS DONE)(?![A-Za-z0-9_])/

/** The control a line is, when it is one whole after trimming; else null. */
function controlOf(line) {
  const l = String(line).trim()
  if (l === 'STOP') return { kind: 'stop' }
  if (l === 'THE JOB IS DONE') return { kind: 'done' }
  const go = GO_RE.exec(l)
  if (go) return { kind: 'go', step: go[1] }
  const commit = COMMIT_RE.exec(l)
  if (commit) return { kind: 'commit', role: COMMIT_ROLES[commit[1]], sha: commit[2] }
  return null
}

/** The line a control is written as. */
export function controlLine(control) {
  if (control.kind === 'stop') return 'STOP'
  if (control.kind === 'done') return 'THE JOB IS DONE'
  if (control.kind === 'go') return `GO ${control.step}`
  return `${Object.keys(COMMIT_ROLES).find((words) => COMMIT_ROLES[words] === control.role)} ${control.sha}`
}

/** True for a line that begins with a control's own words and is not that control whole. */
const almostControl = (line) => controlOf(line) === null && ALMOST_RE.test(String(line).trim())

/** The controls of a body, in their order. */
export function controlsOf(body) {
  return linesOf(body).map(controlOf).filter(Boolean)
}

/**
 * Reads one side's log. WHOLE: a head, then its end line with the same N before any other head.
 * @returns {{ entries: any[], open: { n: number, line: number } | null, faults: { line: number, n: number, why: string }[] }}
 */
export function parseLog(text, who) {
  mustBeSide(who)
  const word = SIDES[who].word
  const lines = linesOf(text)
  const entries = []
  const faults = []
  const fault = (line, n, why) => faults.push({ line, n, why })
  let last = 0 // the N of the last whole entry in order
  let cur = null // the head that has no end line yet

  const close = (endIndex) => {
    const between = lines.slice(cur.at + 1, endIndex)
    while (between.length && between[0] === '') between.shift()
    while (between.length && between.at(-1) === '') between.pop()
    const body = between.join('\n')
    const inOrder = cur.n === last + 1
    if (inOrder) last = cur.n
    else fault(cur.line, cur.n, `${word} ${cur.n} at line ${cur.line} is out of order: the number after ${last} is ${last + 1}.`)
    let controls = []
    if (who === 'builder') {
      controls = controlsOf(body).filter((c) => inOrder || c.kind === 'stop')
      for (let i = cur.at + 1; i < endIndex; i++) {
        if (almostControl(lines[i])) fault(i + 1, cur.n, `Line ${i + 1} of ${word} ${cur.n} is no control: "${lines[i].trim()}" begins like one and is not one whole.`)
      }
    }
    entries.push({ who, n: cur.n, time: cur.time, head: cur.head, body, line: cur.line, index: entries.length, inOrder, controls })
  }

  lines.forEach((l, at) => {
    const line = at + 1
    const head = HEAD_RE.exec(l)
    const end = head ? null : END_RE.exec(l)
    if (head) {
      const n = Number(head[2])
      const foreign = head[1] !== word
      if (cur && !cur.foreign) fault(cur.line, cur.n, `${word} ${cur.n} at line ${cur.line} is broken: the head at line ${line} follows before its end line.`)
      if (foreign) fault(line, n, `The head at line ${line} is broken: a ${head[1]} head does not belong in this log.`)
      cur = { n, line, at, head: l, time: (head[3] ?? '').slice(1).trim(), foreign }
    } else if (end) {
      const n = Number(end[1])
      if (!cur) fault(line, n, `The end line at line ${line} is broken: END OF ENTRY ${n} has no head.`)
      else if (cur.n !== n) fault(line, n, `The end line at line ${line} is broken: END OF ENTRY ${n} stands under the head of entry ${cur.n}.`)
      else {
        if (!cur.foreign) close(at)
        cur = null
      }
    }
  })
  const open = cur && !cur.foreign ? { n: cur.n, line: cur.line } : null
  faults.sort((a, b) => a.line - b.line)
  return { entries, open, faults }
}

/** What the Builder's log says now. */
export function builderState(text) {
  const { entries: whole, open, faults } = parseLog(text, 'builder')
  const entries = whole.filter((e) => e.inOrder)
  let stop = null
  let done = null
  const go = {}
  const commits = { tool: null, render: null, send: null }
  for (const e of whole) {
    for (const c of e.controls) {
      if (c.kind === 'stop') stop = { n: e.n, index: e.index }
      else if (c.kind === 'go') go[c.step] = { n: e.n, index: e.index }
      else if (c.kind === 'commit') commits[c.role] = { sha: c.sha, n: e.n }
      else if (c.kind === 'done' && done === null) done = e.n
    }
  }
  return { last: entries.length ? entries.at(-1).n : 0, entries, stop, go, commits, done, open, faults }
}

const goOf = (state, step) => (Object.hasOwn(state.go, step) ? state.go[step] : null)

/** { n } when a STOP stands that no GO for this step in a later entry lifts, else null. */
export function stoppedFor(state, step) {
  if (!state.stop) return null
  const go = goOf(state, step)
  return go && go.index > state.stop.index ? null : { n: state.stop.n }
}

/** The N of the newest entry in order above afterN that holds GO for this step and has no STOP in or after it. */
export function answered(state, step, afterN) {
  const go = goOf(state, step)
  if (!go || go.n <= afterN) return null
  if (state.stop && state.stop.index >= go.index) return null
  return go.n
}

const MOUNTAIN = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Boise', hour: 'numeric', minute: '2-digit', hour12: true, month: 'long', day: 'numeric' })

/** The time as a head holds it: 1:34 PM Mountain, December 2. */
export function mountainTime(date = new Date()) {
  const p = Object.fromEntries(MOUNTAIN.formatToParts(date).map((x) => [x.type, x.value]))
  return `${p.hour}:${p.minute} ${p.dayPeriod} Mountain, ${p.month} ${p.day}`
}

/** The text that is added for an entry: it begins with an empty line and ends with a line feed. */
export function formatEntry({ who, n, time, body }) {
  mustBeSide(who)
  const lines = String(body ?? '').split(/\r?\n/)
  while (lines.length && lines[0].trim() === '') lines.shift()
  while (lines.length && lines.at(-1).trim() === '') lines.pop()
  return `\n## ${SIDES[who].word} ${n}, ${time}\n\n${lines.join('\n')}\n\nEND OF ENTRY ${n}\n`
}

/** The number of the next entry of this log: one more than its last whole entry in order. */
export function nextNumber(text, who) {
  const inOrder = parseLog(text, who).entries.filter((e) => e.inOrder)
  return (inOrder.length ? inOrder.at(-1).n : 0) + 1
}

/** One sentence when a body cannot be an entry's body, else null. */
export function bodyProblem(body) {
  const lines = linesOf(body)
  if (!lines.some((l) => l !== '')) return 'The body is empty.'
  const at = lines.findIndex((l) => HEAD_RE.test(l) || END_RE.test(l))
  if (at >= 0) return `Line ${at + 1} of the body reads as a head or an end of an entry: "${lines[at]}".`
  return null
}

/** Puts values[NAME] for every {{NAME}}. Throws when a {{...}} is left or a value of PLACEHOLDERS is missing. */
export function fill(template, values = {}) {
  for (const name of PLACEHOLDERS) {
    if (typeof values[name] !== 'string' || values[name] === '') throw new Error(`the value of ${name} is missing`)
  }
  const left = []
  const out = String(template).replace(/\{\{([^{}]*)\}\}/g, (all, name) => {
    if (Object.hasOwn(values, name) && typeof values[name] === 'string') return values[name]
    left.push(all)
    return all
  })
  if (left.length) throw new Error(`${left[0]} is left in the text`)
  return out
}

/** Where a whole entry stands in its file: its lines as the file has them, and the line of its end. */
function spanOf(text, entry) {
  const raw = String(text ?? '').split(/\r?\n/)
  const lines = []
  for (let i = entry.line - 1; i < raw.length; i++) {
    lines.push(raw[i])
    const end = END_RE.exec(raw[i].replace(/\s+$/, ''))
    if (end && Number(end[1]) === entry.n) break
  }
  return { lines, endLine: entry.line + lines.length - 1 }
}

/** A whole entry as the file has it, from its head to its end line. */
export const entryText = (text, entry) => spanOf(text, entry).lines.join('\n')

// ---------------------------------------------------------------------------------------------------------------------
// With files and git.

/** A reason as one line of plain ASCII, with no sign in data of an address in it. */
export const oneLine = (text) =>
  String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(' | ')
    .replace(/:\/\/[^/\s@]+@/g, '://').replace(/[^\x20-\x7e]/g, '?')

/** One git line, never through a shell. It never asks for a sign in, on a terminal or in a window. */
export function git(cwd, args, { timeout = 120000, env = {} } = {}) {
  const r = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    timeout,
    maxBuffer: 1 << 26,
    env: { ...process.env, ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' },
  })
  const err = [r.stderr, r.error ? r.error.message : ''].filter(Boolean).join('\n').trim()
  return { code: typeof r.status === 'number' ? r.status : -1, out: r.stdout ?? '', err }
}

/** The two -c and the four variables of a side, for every git line that can make a commit. */
function asSide(who) {
  const name = SIDES[who].name
  return {
    c: ['-c', `user.name=${name}`, '-c', `user.email=${ADDRESS}`],
    env: { GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: ADDRESS, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: ADDRESS },
  }
}
const messageOf = (who, subject) => (SIDES[who].coAuthor ? ['-m', subject, '-m', CO_AUTHOR] : ['-m', subject])

/** The branch the clone stands on, '' when it stands on none. */
export function branchOf(clone) {
  const r = git(clone, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  return r.code === 0 ? r.out.trim() : ''
}

const headOf = (clone) => {
  const r = git(clone, ['rev-parse', '--verify', '--quiet', 'HEAD'])
  return r.code === 0 ? r.out.trim() : null
}

/** The file of a side's log in a clone of the channel. */
export const logPath = (clone, who) => path.join(clone, 'relay', SIDES[who].log)

/** One sentence when a folder is no clone of the channel, else null. */
function cloneProblem(clone) {
  if (typeof clone !== 'string' || !clone || !fs.existsSync(clone)) return `The folder ${clone} is not there.`
  if (git(clone, ['rev-parse', '--git-dir']).code !== 0) return `The folder ${clone} is no git clone.`
  for (const who of ['builder', 'pc']) {
    if (!fs.existsSync(logPath(clone, who))) return `The folder ${clone} is no clone of the channel: relay/${SIDES[who].log} is not there.`
  }
  if (!branchOf(clone)) return `The clone ${clone} stands on no branch.`
  return null
}

/**
 * Takes in what origin has: a fetch, then a merge by the side `who`. Never git pull, never a rebase.
 * A fast forward makes no commit. A merge that fails half way is taken back.
 * @returns {{ ok: boolean, err: string }}
 */
export function pull(clone, who) {
  mustBeSide(who)
  const branch = branchOf(clone)
  if (!branch) return { ok: false, err: `The clone ${clone} stands on no branch.` }
  const fetched = git(clone, ['fetch', '--quiet', 'origin', branch])
  if (fetched.code !== 0) return { ok: false, err: oneLine(fetched.err) || `git fetch ended with code ${fetched.code}` }
  const side = asSide(who)
  const merged = git(clone, [...side.c, 'merge', '--quiet', '--no-edit', ...messageOf(who, MERGE_SUBJECT), 'FETCH_HEAD'], { env: side.env })
  if (merged.code === 0) return { ok: true, err: '' }
  git(clone, ['merge', '--abort'])
  return { ok: false, err: oneLine(merged.err || merged.out) || `git merge ended with code ${merged.code}` }
}

/** One sentence when a file cannot go with an entry, else null. */
function filesProblem(clone, files) {
  const seen = new Map()
  for (const file of files) {
    const name = path.basename(String(file))
    if (!name || !fs.existsSync(file) || !fs.statSync(file).isFile()) return `The file ${file} is not there.`
    const size = fs.statSync(file).size
    if (size > MAX_FILE_BYTES) return `The file ${name} has ${size} bytes, more than the ${MAX_FILE_BYTES} a file may have.`
    const bytes = fs.readFileSync(file)
    const target = path.join(clone, 'relay', 'files', name)
    const there = seen.has(name) ? seen.get(name) : fs.existsSync(target) ? fs.readFileSync(target) : null
    if (there && !there.equals(bytes)) return `A file named ${name} is in relay/files already with other bytes.`
    seen.set(name, bytes)
  }
  return null
}

/**
 * Adds an entry to a side's log, commits it and pushes it. A refused push is pulled (a merge) and pushed again.
 * The commit is made although the push fails: it goes up with the next push.
 * @param {{ clone: string, who: string, text: string, files?: string[], now?: Date, tries?: number }} entry
 * @returns {{ n: number, head: string | null, pushed: boolean, tries: number, error: string | null }}
 */
export function say({ clone, who, text, files = [], now = new Date(), tries = 5 }) {
  mustBeSide(who)
  const nothing = (error) => ({ n: 0, head: null, pushed: false, tries: 0, error })
  const noClone = cloneProblem(clone)
  if (noClone) return nothing(noClone)
  const first = pull(clone, who)
  const problem = bodyProblem(text) ?? filesProblem(clone, files)
  if (problem) return nothing(problem)

  const log = logPath(clone, who)
  const before = fs.readFileSync(log, 'utf8')
  const n = nextNumber(before, who)
  // The entry takes the line ends the log has in this clone, so that the file stays of one kind whatever core.autocrlf is.
  const eol = before.includes('\r\n') ? '\r\n' : '\n'
  const joint = before === '' || before.endsWith('\n') ? '' : '\n'
  fs.appendFileSync(log, (joint + formatEntry({ who, n, time: mountainTime(now), body: text })).replace(/\n/g, eol))
  for (const file of files) {
    const target = path.join(clone, 'relay', 'files', path.basename(String(file)))
    fs.mkdirSync(path.dirname(target), { recursive: true })
    if (!fs.existsSync(target)) fs.copyFileSync(file, target)
  }

  const side = asSide(who)
  const kept = (pushed, count, error) => ({ n, head: headOf(clone), pushed, tries: count, error })
  const added = git(clone, ['add', '--', 'relay'])
  if (added.code !== 0) return kept(false, 0, `The entry is in the log and not committed: ${oneLine(added.err)}`)
  const committed = git(clone, [...side.c, 'commit', '--quiet', ...messageOf(who, `${SIDES[who].word} entry ${n}`)], { env: side.env })
  if (committed.code !== 0) return kept(false, 0, `The entry is in the log and not committed: ${oneLine(committed.err || committed.out)}`)
  if (!first.ok) return kept(false, 0, `the pull before it failed (${first.err})`)

  const branch = branchOf(clone)
  let error = null
  for (let count = 1; count <= tries; count++) {
    const pushed = git(clone, ['push', '--quiet', 'origin', `HEAD:${branch}`])
    if (pushed.code === 0) return kept(true, count, null)
    error = oneLine(pushed.err) || `git push ended with code ${pushed.code}`
    if (count === tries) break
    const again = pull(clone, who)
    if (!again.ok) return kept(false, count, `${error} | and the pull after it failed (${again.err})`)
  }
  return kept(false, tries, error)
}

/** What a log holds after its entry N: the whole entries in order above N, the open head, the faults after N. */
function afterOf(text, who, after) {
  const { entries: whole, open, faults } = parseLog(text, who)
  const inOrder = whole.filter((e) => e.inOrder)
  const base = inOrder.filter((e) => e.n <= after).at(-1) ?? null
  const edge = base ? spanOf(text, base).endLine : 0
  const holdsStop = (e) => e.controls.some((c) => c.kind === 'stop')
  return {
    entries: inOrder.filter((e) => e.n > after),
    open,
    faults: faults.filter((f) => f.line > edge),
    // The whole entries out of order that hold STOP and stand after entry N: they are obeyed all the same.
    stops: whole.filter((e) => !e.inOrder && holdsStop(e) && e.index > (base ? base.index : -1)),
  }
}

/** The lines that name what is not acted on, in the order of the file. */
export function notActed({ open, faults }, who) {
  const named = faults.map((f) => ({ line: f.line, text: `OUT OF ORDER: ${f.why}` }))
  if (open) named.push({ line: open.line, text: `NOT WHOLE: ${SIDES[who].word} ${open.n} at line ${open.line}` })
  return named.sort((a, b) => a.line - b.line).map((x) => x.text)
}

/**
 * Pulls and reads the log of the side `who`, as the other side does it.
 * @returns {{ entries: any[], open: any, faults: any[], pulled: boolean, error: string | null }}
 */
export function readAfter({ clone, who, after = 0 }) {
  mustBeSide(who)
  const noClone = cloneProblem(clone)
  if (noClone) return { entries: [], open: null, faults: [], pulled: false, error: noClone }
  const pulled = pull(clone, otherSide(who))
  const { entries, open, faults } = afterOf(fs.readFileSync(logPath(clone, who), 'utf8'), who, after)
  return { entries, open, faults, pulled: pulled.ok, error: pulled.ok ? null : pulled.err }
}

/** When the last commit changed a side's log, in milliseconds, or null. */
function lastChange(clone, who) {
  const r = git(clone, ['log', '-1', '--format=%ct', '--', `relay/${SIDES[who].log}`])
  const seconds = Number(r.out.trim())
  return r.code === 0 && r.out.trim() && Number.isFinite(seconds) ? seconds * 1000 : null
}

/**
 * The word wait: blocks until a whole Builder entry in order above `after` is there, or `seconds` have passed.
 * The clock and the sleep are handed in. Every line goes to `print` as it comes and into `lines`.
 * @returns {Promise<{ state: 'NEW' | 'WAITING' | 'FAIL', code: number, last: string, lines: string[], from: number, to: number, stops: number[] }>}
 */
export async function waitForBuilder({ clone, after, seconds = 540, every = 60, aliveMinutes = 30, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), print = () => {}, begin = async () => {} }) {
  const lines = []
  const out = (line) => {
    lines.push(line)
    print(line)
  }
  const end = (state, code, last, more = {}) => {
    out(last)
    return { state, code, last, lines, from: 0, to: 0, stops: [], ...more }
  }
  const noClone = cloneProblem(clone)
  if (noClone) return end('FAIL', 1, `FAIL: ${noClone}`)
  if (!Number.isInteger(after) || after < 0 || !(seconds >= 0) || !(every > 0) || !(aliveMinutes >= 0)) {
    return end('FAIL', 1, 'FAIL: after is a whole number from 0, seconds and aliveMinutes are 0 or more, every is more than 0.')
  }
  await begin() // the word asks the machine to stay awake here, once it is sure that it will block
  const started = now()
  let pullNamed = false
  let aliveAt = null // when this run last tried the alive entry
  let known = null // the STOP entries out of order that the first reading found, by their line

  for (;;) {
    if (aliveMinutes > 0 && (aliveAt === null || now() - aliveAt >= aliveMinutes * 60000)) {
      const changed = lastChange(clone, 'pc')
      if (changed !== null && now() - changed > aliveMinutes * 60000) {
        aliveAt = now()
        const said = say({ clone, who: 'pc', text: `ALIVE: waiting for a Builder entry after BUILDER ${after}.`, now: new Date(now()) })
        if (!said.n) out(`ALIVE: no entry was added: ${said.error}`)
        else out(`ALIVE: PC ${said.n} in ${said.head}, ${said.pushed ? 'pushed' : `NOT PUSHED: ${said.error}`}`)
      }
    }
    const pulled = pull(clone, 'pc')
    if (!pulled.ok && !pullNamed) {
      pullNamed = true
      out(`PULL: ${pulled.err}`)
    }
    const text = fs.readFileSync(logPath(clone, 'builder'), 'utf8')
    const seen = afterOf(text, 'builder', after)
    if (known === null) known = new Set(seen.stops.map((e) => e.line))
    const arrived = seen.stops.filter((e) => !known.has(e.line))
    const left = seconds * 1000 - (now() - started)
    if (seen.entries.length || arrived.length || left <= 0) {
      const shown = [...seen.entries, ...seen.stops].sort((a, b) => a.index - b.index)
      for (const e of shown) out(`${entryText(text, e)}\n`)
      for (const line of notActed(seen, 'builder')) out(line)
      const stops = shown.filter((e) => e.controls.some((c) => c.kind === 'stop')).map((e) => e.n)
      for (const n of stops) out(`STOP: in BUILDER ${n}`)
      if (seen.entries.length) return end('NEW', 0, `NEW: BUILDER ${seen.entries[0].n} to ${seen.entries.at(-1).n}`, { from: seen.entries[0].n, to: seen.entries.at(-1).n, stops })
      return end('WAITING', 3, `WAITING: no whole Builder entry after ${after}`, { stops })
    }
    await sleep(Math.min(every * 1000, left))
  }
}

/**
 * The word init: makes in `dir` a repository with one commit on the orphan branch of the channel.
 * The two texts are read from the commit `tool` of the checkout `repoDir`, as they stand there.
 * @returns {{ ok: boolean, branch: string, sha: string | null, dir: string, pushed: boolean, error: string | null }}
 */
export function makeChannel({ repoDir, tool, repo, branch, renderBranch, partsBranch, dir, push = false }) {
  const fail = (error, sha = null) => ({ ok: false, branch, sha, dir, pushed: false, error })
  for (const [name, value] of Object.entries({ repoDir, tool, repo, branch, renderBranch, partsBranch, dir })) {
    if (typeof value !== 'string' || !value) return fail(`${name} is missing.`)
  }
  if (!/^[0-9a-f]{40}$/.test(tool)) return fail('The tool commit is not named by its 40 characters.')
  if (git(repoDir, ['check-ref-format', `refs/heads/${branch}`]).code !== 0) return fail(`${branch} cannot be the name of a branch.`)
  if (fs.existsSync(dir) && (!fs.statSync(dir).isDirectory() || fs.readdirSync(dir).length > 0)) {
    return fail(`The folder ${dir} is there already and is not empty.`)
  }
  const values = { REPO: repo, RELAY_BRANCH: branch, RENDER_BRANCH: renderBranch, PARTS_BRANCH: partsBranch, TOOL_COMMIT: tool }
  const texts = {}
  for (const name of ['README.md', 'KICKOFF.md']) {
    const shown = git(repoDir, ['show', `${tool}:tools/relay/${name}`])
    if (shown.code !== 0) return fail(`tools/relay/${name} cannot be read from the commit ${tool}: ${oneLine(shown.err)}`)
    try {
      texts[name] = fill(shown.out, values)
    } catch (e) {
      return fail(`tools/relay/${name} of the commit ${tool} cannot be filled: ${e.message}.`)
    }
  }
  if (push) {
    const asked = git(repoDir, ['ls-remote', '--heads', repo, `refs/heads/${branch}`])
    if (asked.code !== 0) return fail(`Origin cannot be asked for the branch: ${oneLine(asked.err)}`)
    if (asked.out.trim()) return fail(`The branch ${branch} is on origin already.`)
  }

  fs.mkdirSync(path.join(dir, 'relay'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'relay', 'README.md'), texts['README.md'])
  fs.writeFileSync(path.join(dir, 'relay', 'KICKOFF.md'), texts['KICKOFF.md'])
  fs.writeFileSync(logPath(dir, 'builder'), `${HEADS.builder}\n`)
  fs.writeFileSync(logPath(dir, 'pc'), `${HEADS.pc}\n`)
  fs.writeFileSync(path.join(dir, 'vercel.json'), VERCEL_JSON)

  const side = asSide('builder')
  const subject = 'The channel between Claude Code on the render PC and the Builder'
  const steps = [
    { what: 'git init', args: ['init', '--quiet'] },
    { what: 'the orphan branch', args: ['symbolic-ref', 'HEAD', `refs/heads/${branch}`] },
    { what: 'git remote add', args: ['remote', 'add', 'origin', repo] },
    // The bytes go into the commit as they were written, whatever core.autocrlf is on this machine.
    { what: 'git add', args: ['-c', 'core.autocrlf=false', 'add', '--', 'relay', 'vercel.json'] },
    { what: 'git commit', args: [...side.c, 'commit', '--quiet', ...messageOf('builder', subject)], env: side.env },
  ]
  for (const step of steps) {
    const r = git(dir, step.args, { env: step.env })
    if (r.code !== 0) return fail(`${step.what} failed in ${dir}: ${oneLine(r.err || r.out)}`)
  }
  const sha = headOf(dir)
  if (!sha) return fail(`The commit of the channel is not there in ${dir}.`)
  if (push) {
    const pushed = git(dir, ['push', 'origin', branch])
    if (pushed.code !== 0) return fail(`The push of ${branch} failed: ${oneLine(pushed.err)}`, sha)
  }
  return { ok: true, branch, sha, dir, pushed: push, error: null }
}
