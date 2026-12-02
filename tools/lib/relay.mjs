// The channel's tool: the rules of the two logs and the git lines. Held to tools/relay/SPEC.md, which fixes every name here.
// Node built ins only, and the one import the page allows: the helper that keeps the machine awake (see the word wait).
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { keepAwake } from './handoff-machine.mjs'
export { keepAwake }

export const HEADS = { builder: '# From the Builder to Claude Code on the render PC', pc: '# From Claude Code on the render PC to the Builder' }
export const VERCEL_JSON = '{"git":{"deploymentEnabled":false}}\n'
export const MAX_FILE_BYTES = 2000000
export const PLACEHOLDERS = ['REPO', 'RELAY_BRANCH', 'RENDER_BRANCH', 'PARTS_BRANCH', 'TOOL_COMMIT']

const KIND = { builder: 'BUILDER', pc: 'PC' }
const HEAD_RE = /^## (BUILDER|PC) ([1-9][0-9]*)(,.*)?$/
const END_RE = /^END OF ENTRY ([1-9][0-9]*)$/
const ROLES = { 'TOOL COMMIT': 'tool', 'RENDER PIN': 'render', 'SEND TOOLS': 'send' }
// A line that begins with a control's own words and is none: the page names `RENDER PIN abc`; every control is held the same way.
const ALMOST_RE = /^(STOP|GO|TOOL COMMIT|RENDER PIN|SEND TOOLS|THE JOB IS DONE)(?![A-Za-z0-9])/
// The line of an entry's end line, kept beside the entry so that the entry's shape stays the page's.
const ENDS = new WeakMap()

/** Lines are split at CR LF or LF; spaces at the end of a line do not count. */
const linesOf = (text) => String(text ?? '').split(/\r?\n/).map((l) => l.replace(/\s+$/, ''))
const trimEnds = (lines) => {
  const a = [...lines]
  while (a.length && a[0] === '') a.shift()
  while (a.length && a[a.length - 1] === '') a.pop()
  return a
}

/** The control a line is, whole after trimming, or null. */
function controlOf(line) {
  const t = String(line).trim()
  if (t === 'STOP') return { kind: 'stop' }
  if (t === 'THE JOB IS DONE') return { kind: 'done' }
  const go = /^GO ([a-z][a-z0-9-]*)$/.exec(t)
  if (go) return { kind: 'go', step: go[1] }
  const pin = /^(TOOL COMMIT|RENDER PIN|SEND TOOLS) ([0-9a-f]{40})$/.exec(t)
  return pin ? { kind: 'commit', role: ROLES[pin[1]], sha: pin[2] } : null
}

/** The controls of a body in their order. */
export const controlsOf = (body) => linesOf(body).map(controlOf).filter(Boolean)

/**
 * Reads one side's log by the grammar of the page. Whole entries in the order of the file, the half written one, the faults.
 * @param {string} text
 * @param {'builder' | 'pc'} who
 */
export function parseLog(text, who) {
  const entries = []
  const faults = []
  let cur = null
  let last = 0
  const close = (end) => {
    const c = cur
    cur = null
    if (c.foreign) return
    const inOrder = c.n === last + 1
    const marks = who === 'builder' ? c.body.map((l, k) => ({ line: c.line + 1 + k, t: l.trim() })) : []
    // A STOP counts in every whole entry, also one out of order; every other control in entries in order alone.
    const controls = marks.map((m) => controlOf(m.t)).filter((x) => x && (inOrder || x.kind === 'stop'))
    const entry = { who, n: c.n, time: c.time, head: c.head, body: trimEnds(c.body).join('\n'), line: c.line, index: entries.length, inOrder, controls }
    ENDS.set(entry, end)
    entries.push(entry)
    if (!inOrder) return faults.push({ line: c.line, n: c.n, why: `${c.name} at line ${c.line} is whole but out of order: ${last + 1} is the number that follows, so it is not acted on.` })
    last = c.n
    for (const m of marks) {
      const almost = controlOf(m.t) ? null : ALMOST_RE.exec(m.t)
      if (almost) faults.push({ line: m.line, n: c.n, why: `Line ${m.line} of ${c.name} begins like the control ${almost[1]} but is none, so it is not acted on.` })
    }
  }
  linesOf(text).forEach((raw, i) => {
    const line = i + 1
    const h = HEAD_RE.exec(raw)
    const e = h ? null : END_RE.exec(raw)
    if (h) {
      if (cur && !cur.foreign) faults.push({ line: cur.line, n: cur.n, why: `${cur.name} at line ${cur.line} is broken: the head at line ${line} follows before its end line.` })
      const n = Number(h[2])
      cur = { n, line, name: `${h[1]} ${n}`, head: raw, time: (h[3] ?? '').slice(1).trim(), foreign: h[1] !== KIND[who], body: [] }
      if (cur.foreign) faults.push({ line, n, why: `${cur.name} at line ${line} is broken: a head of the other side stands in this log.` })
    } else if (e && cur && Number(e[1]) === cur.n) close(line)
    else {
      if (e) faults.push({ line, n: Number(e[1]), why: `END OF ENTRY ${e[1]} at line ${line} is broken: ${cur ? `the head before it is ${cur.name} at line ${cur.line}` : 'no head stands before it'}.` })
      if (cur) cur.body.push(raw)
    }
  })
  faults.sort((a, b) => a.line - b.line)
  return { entries, open: cur && !cur.foreign ? { n: cur.n, line: cur.line } : null, faults }
}

/** What the Builder's log says now: the entries in order, the newest STOP, the newest GO of each step, the commits, the end of the job. */
export function builderState(text) {
  const { entries: whole, open, faults } = parseLog(text, 'builder')
  const entries = whole.filter((e) => e.inOrder)
  const state = { last: entries.length ? entries[entries.length - 1].n : 0, entries, stop: null, go: {}, commits: { tool: null, render: null, send: null }, done: null, open, faults }
  for (const e of whole) {
    for (const c of e.controls) {
      if (c.kind === 'stop') state.stop = { n: e.n, index: e.index }
      else if (c.kind === 'go') state.go[c.step] = { n: e.n, index: e.index }
      else if (c.kind === 'commit') state.commits[c.role] = { sha: c.sha, n: e.n }
      else state.done = e.n
    }
  }
  return state
}

const goOf = (state, step) => (Object.hasOwn(state.go, step) ? state.go[step] : null)

/** `{ n }` when a STOP stands that no GO of this step lifts in an entry that stands later in the file, else null. */
export function stoppedFor(state, step) {
  if (!state.stop) return null
  const go = goOf(state, step)
  return go && go.index > state.stop.index ? null : { n: state.stop.n }
}

/** The N of the newest entry in order above `afterN` that holds GO of this step and is not followed by a STOP, else null. */
export function answered(state, step, afterN) {
  const go = goOf(state, step)
  if (!go || !(go.n > afterN)) return null
  // A STOP in the same entry is not lifted by it (stoppedFor), so it does not answer either.
  return state.stop && state.stop.index >= go.index ? null : go.n
}

/** The time as a head holds it, `1:34 PM Mountain, December 2`, put together from its parts so that it is ASCII on every Node. */
export function mountainTime(date = new Date()) {
  const format = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Boise', hour: 'numeric', minute: '2-digit', hour12: true, month: 'long', day: 'numeric' })
  const p = Object.fromEntries(format.formatToParts(date).map((part) => [part.type, part.value]))
  return `${p.hour}:${p.minute} ${p.dayPeriod} Mountain, ${p.month} ${p.day}`
}

/** The lines of a text as an entry holds them: no byte order mark, no spaces at line ends, no empty lines at its ends. */
const bodyLines = (body) => trimEnds(linesOf(String(body ?? '').replace(/^\uFEFF/, '')))

/** The text that is added: an empty line, the head, an empty line, the body, an empty line, the end line, a line feed. */
export const formatEntry = ({ who, n, time, body }) => `\n## ${KIND[who]} ${n}, ${time}\n\n${bodyLines(body).join('\n')}\n\nEND OF ENTRY ${n}\n`

/** The number of the next entry of a log: one more than its last whole entry in order. */
export const nextNumber = (text, who) => parseLog(text, who).entries.reduce((last, e) => (e.inOrder ? e.n : last), 0) + 1

/** One sentence when a body cannot be an entry's, else null. */
export function bodyProblem(body) {
  const lines = bodyLines(body)
  if (!lines.length) return 'The text of the entry is empty.'
  const at = lines.findIndex((l) => HEAD_RE.test(l) || END_RE.test(l))
  return at < 0 ? null : `Line ${at + 1} of the text reads as the head or the end of an entry, which the tool alone writes.`
}

/** Puts values[NAME] for every {{NAME}}. It throws when a value of PLACEHOLDERS is missing or a {{...}} is left. */
export function fill(template, values) {
  for (const name of PLACEHOLDERS) if (typeof values?.[name] !== 'string' || values[name] === '') throw new Error(`no value for the placeholder ${name}`)
  const out = String(template).replace(/\{\{([A-Za-z0-9_]+)\}\}/g, (all, name) => (Object.hasOwn(values, name) && typeof values[name] === 'string' ? values[name] : all))
  const left = /\{\{[^{}]*\}\}/.exec(out)
  if (left) throw new Error(`the placeholder ${left[0]} is left in the text`)
  return out
}

// ---------------------------------------------------------------------------------------------------------------------
// With files and git. Git is never started through a shell: its arguments are a list.

const ADDRESS = '200545962+BrandonChurch93@users.noreply.github.com'
const TRAILER = 'Co-authored-by: Perplexity <noreply@perplexity.ai>'
const NAMES = { builder: 'Brandon Church', pc: 'render-pc' }
/** Who commits: the two -c of a side, given on every git line that can make a commit. No configuration is written. */
const ident = (who) => ['-c', `user.name=${NAMES[who]}`, '-c', `user.email=${ADDRESS}`]
// Ruled by the page's owner: beside the two -c the same name and address go into the child's environment on those lines,
// because git hears GIT_AUTHOR_NAME and its like before any -c; so a commit is by its side whatever the machine's environment holds.
const identEnv = (who) => ({ GIT_AUTHOR_NAME: NAMES[who], GIT_AUTHOR_EMAIL: ADDRESS, GIT_COMMITTER_NAME: NAMES[who], GIT_COMMITTER_EMAIL: ADDRESS })
const logOf = (clone, who) => path.join(clone, 'relay', `from-${who}.md`)

/**
 * The one place where git is started. It never asks for a sign in, on a terminal or in a window: a push that has no access
 * fails within its time and is named. `as` names the side on a line that can make a commit.
 * @param {string} cwd
 * @param {string[]} args
 * @param {{ timeout?: number, as?: 'builder' | 'pc' | null }} [options]
 */
export function git(cwd, args, { timeout = 120000, as = null } = {}) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never', ...(as ? identEnv(as) : {}) }
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout, env })
  const err = `${r.stderr ?? ''}${r.error ? `${r.error.message}\n` : ''}`
  return { code: typeof r.status === 'number' ? r.status : 1, out: r.stdout ?? '', err }
}

/** Git's own word for a failure as one line of ASCII, with no sign in of an address in it. */
function why(r) {
  const lines = `${r.err}\n${r.out}`.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const line = lines.find((l) => /^(fatal|error|remote: error|! )/i.test(l)) ?? lines[0] ?? `git ended with code ${r.code}`
  return line.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, '$1').replace(/[^\x20-\x7e]/g, '?').slice(0, 300)
}

/** The branch the clone stands on, or '' when it stands on none. */
export function branchOf(clone) {
  const r = git(clone, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  return r.code === 0 ? r.out.trim() : ''
}

/**
 * `git fetch --quiet origin <branch>`, then a merge of FETCH_HEAD by the side whose word runs. Never `git pull`, never a rebase.
 * A fast forward makes no commit; a merge that is none makes a merge commit of that side, the Builder's with the co-author line.
 * @param {string} clone
 * @param {'builder' | 'pc'} who
 */
export function pull(clone, who) {
  if (!Object.hasOwn(NAMES, who)) return { ok: false, err: 'pull is told the side whose word runs, builder or pc' }
  const branch = branchOf(clone)
  if (!branch) return { ok: false, err: `${clone} stands on no branch` }
  const fetched = git(clone, ['fetch', '--quiet', 'origin', branch])
  if (fetched.code !== 0) return { ok: false, err: why(fetched) }
  const words = ['-m', 'Merge the other side of the channel', ...(who === 'builder' ? ['-m', TRAILER] : [])]
  const merged = git(clone, [...ident(who), 'merge', '--quiet', '--no-edit', ...words, 'FETCH_HEAD'], { as: who })
  // A merge that stopped half way is taken back, so that no later commit closes it with what it left in the files.
  if (merged.code !== 0 && git(clone, ['rev-parse', '--quiet', '--verify', 'MERGE_HEAD']).code === 0) git(clone, ['merge', '--abort'])
  return { ok: merged.code === 0, err: merged.code === 0 ? '' : why(merged) }
}

/** One sentence when a file cannot go with an entry: not there, over the limit, or its name is taken by other bytes. */
function filesProblem(clone, files) {
  const dir = path.join(clone, 'relay', 'files')
  const seen = new Map()
  for (const file of files) {
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return `The file ${file} is not there.`
    const size = fs.statSync(file).size
    if (size > MAX_FILE_BYTES) return `The file ${file} has ${size} bytes, over the limit of ${MAX_FILE_BYTES}.`
    const name = path.basename(file)
    const bytes = fs.readFileSync(file)
    const there = seen.get(name) ?? (fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name)) : null)
    if (there && !there.equals(bytes)) return `A file named ${name} is in relay/files already with other bytes.`
    seen.set(name, bytes)
  }
  return null
}

/**
 * Adds one entry to a side's log, with its files, commits it and pushes it. The commit is made although the push fails.
 * @param {{ clone: string, who: 'builder' | 'pc', text: string, files?: string[], now?: Date, tries?: number }} options
 */
export function say({ clone, who, text, files = [], now = new Date(), tries = 5 }) {
  const none = (error) => ({ n: null, head: null, pushed: false, tries: 0, error })
  const branch = branchOf(clone)
  const log = logOf(clone, who)
  if (!branch || !fs.existsSync(log)) return none(`${clone} is no clone of the channel: ${branch ? `${log} is not there` : 'it stands on no branch'}.`)
  pull(clone, who)
  const problem = bodyProblem(text) ?? filesProblem(clone, files)
  if (problem) return none(problem)
  const had = fs.readFileSync(log, 'utf8')
  // The entry is written with the line ends the log has in this clone, so that it reads whole whatever core.autocrlf is set here.
  const eol = had.includes('\r\n') ? '\r\n' : '\n'
  const n = nextNumber(had, who)
  const added = formatEntry({ who, n, time: mountainTime(now), body: text })
  fs.writeFileSync(log, `${had}${had === '' || had.endsWith('\n') ? '' : eol}${added.replace(/\n/g, eol)}`)
  for (const file of files) {
    const to = path.join(clone, 'relay', 'files', path.basename(file))
    fs.mkdirSync(path.dirname(to), { recursive: true })
    if (!fs.existsSync(to)) fs.copyFileSync(file, to)
  }
  const head = () => git(clone, ['rev-parse', 'HEAD']).out.trim()
  git(clone, ['add', '--', 'relay'])
  const made = git(clone, [...ident(who), 'commit', '--quiet', '-m', `${who} entry ${n}`, ...(who === 'builder' ? ['-m', TRAILER] : [])], { as: who })
  if (made.code !== 0) return { n, head: head(), pushed: false, tries: 0, error: `the entry is in the log but git did not commit it: ${why(made)}` }
  let error = 'no push was tried'
  let tried = 0
  while (tried < tries) {
    tried++
    const pushed = git(clone, ['push', '--quiet', 'origin', `HEAD:${branch}`])
    if (pushed.code === 0) return { n, head: head(), pushed: true, tries: tried, error: null }
    error = why(pushed)
    // A refused push: the other side was first. Its commit is merged in, never a rebase and never a force, and the push is tried again.
    if (tried < tries) pull(clone, who)
  }
  return { n, head: head(), pushed: false, tries: tried, error }
}

/** What stands in a side's log after its entry `after`: the new entries in order, the entries that hold STOP, the half written one, the faults. */
function look(clone, who, after) {
  const file = logOf(clone, who)
  if (!fs.existsSync(file)) return { missing: `${file} is not there`, entries: [], stops: [], open: null, faults: [] }
  const parsed = parseLog(fs.readFileSync(file, 'utf8'), who)
  // "After entry N" is by the place in the file: below the end line of the newest entry in order that is numbered N or lower.
  const from = parsed.entries.reduce((line, e) => (e.inOrder && e.n <= after ? ENDS.get(e) : line), 0)
  const later = parsed.entries.filter((e) => e.line > from)
  const stops = later.filter((e) => e.controls.some((c) => c.kind === 'stop'))
  return { missing: null, entries: later.filter((e) => e.inOrder && e.n > after), stops, open: parsed.open, faults: parsed.faults.filter((f) => f.line > from) }
}

/**
 * Pulls and reads a side's log: the whole entries in order numbered above `after`, the half written entry, the faults after that entry.
 * `pulled` says whether the pull went through; `error` holds its words when it did not (a name beyond the page's four: pc-read prints it).
 * @param {{ clone: string, who: 'builder' | 'pc', after: number }} options
 */
export function readAfter({ clone, who, after }) {
  // The reader is the other side, so a merge commit that the pull has to make is the reader's.
  const pulled = pull(clone, who === 'builder' ? 'pc' : 'builder')
  const seen = look(clone, who, after)
  return { entries: seen.entries, open: seen.open, faults: seen.faults, pulled: pulled.ok && !seen.missing, error: pulled.ok ? seen.missing : pulled.err }
}

/**
 * The word `wait`: blocks until a whole Builder entry in order numbered above `after` is there (NEW) or `seconds` have passed
 * (WAITING). The clock and the sleep are handed in, so a test waits for nothing. Returns what the word prints:
 * `{ state, entries, shown, stops, open, faults, pull, alive, error }`. `entries` are the new ones in order, `shown` those and
 * every whole entry after `after` that holds STOP, `stops` the numbers of these, `pull` the words of the first pull that failed,
 * `alive` what `say` returned for the entry the word added itself.
 */
export async function waitForBuilder({ clone, after, seconds = 540, every = 60, aliveMinutes = 30, now = () => Date.now(), sleep = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  const start = now()
  /** @type {{ state: 'NEW' | 'WAITING' | 'FAIL', entries: any[], shown: any[], stops: number[], open: { n: number, line: number } | null, faults: any[], pull: string | null, alive: ReturnType<typeof say> | null, error: string | null }} */
  const out = { state: 'WAITING', entries: [], shown: [], stops: [], open: null, faults: [], pull: null, alive: null, error: null }
  // The page names no last line for a folder that is no clone of the channel: FAIL, as the other words say it.
  if (!branchOf(clone) || !fs.existsSync(logOf(clone, 'builder'))) return { ...out, state: 'FAIL', error: `${clone} is no clone of the channel.` }
  let known = null
  let aliveAt = 0
  for (;;) {
    if (aliveMinutes > 0) {
      const last = Number(git(clone, ['log', '-1', '--format=%ct', '--', 'relay/from-pc.md']).out.trim()) * 1000
      if (now() - Math.max(last || 0, aliveAt) > aliveMinutes * 60000) {
        // One try in every stretch of aliveMinutes: a failed push ends nothing, the commit goes up with the next push.
        aliveAt = now()
        out.alive = say({ clone, who: 'pc', text: `ALIVE: waiting for a Builder entry after BUILDER ${after}.`, now: new Date(now()) })
      }
    }
    const pulled = pull(clone, 'pc')
    if (!pulled.ok) out.pull ??= pulled.err
    const seen = look(clone, 'builder', after)
    // A STOP is obeyed at once: an entry out of order that holds one and came while the word blocked ends the wait, as WAITING.
    const came = known ? seen.stops.filter((e) => !known.has(e.line)) : []
    known ??= new Set(seen.stops.map((e) => e.line))
    const left = seconds * 1000 - (now() - start)
    if (seen.entries.length || came.length || left <= 0) {
      const shown = [...new Set([...seen.entries, ...seen.stops])].sort((a, b) => a.line - b.line)
      return { ...out, state: seen.entries.length ? 'NEW' : 'WAITING', entries: seen.entries, shown, stops: seen.stops.map((e) => e.n), open: seen.open, faults: seen.faults }
    }
    await sleep(Math.min(every * 1000, left))
  }
}

/**
 * The word `init`: makes in `dir` a repository with one commit on the orphan branch, holding the two texts as they stand in the
 * commit `tool` with their placeholders filled, the two logs with their first line, and vercel.json. `origin` is `repo`.
 * Returns `{ ok, branch, sha, dir, pushed, error }`.
 */
export function makeChannel({ repoDir, tool, repo, branch, renderBranch, partsBranch, dir, push = false }) {
  const fail = (error, sha = null) => ({ ok: false, branch, sha, dir, pushed: false, error })
  if (!/^[0-9a-f]{40}$/.test(String(tool))) return fail('The commit of the tool is named by its 40 characters, lower case.')
  for (const [name, value] of Object.entries({ repo, branch, renderBranch, partsBranch, dir })) {
    if (typeof value !== 'string' || !value.trim()) return fail(`No value for ${name}.`)
  }
  if (fs.existsSync(dir) && (!fs.statSync(dir).isDirectory() || fs.readdirSync(dir).length)) return fail(`The folder ${dir} is there already and is not empty.`)
  const values = { REPO: repo, RELAY_BRANCH: branch, RENDER_BRANCH: renderBranch, PARTS_BRANCH: partsBranch, TOOL_COMMIT: tool }
  const texts = {}
  for (const name of ['README.md', 'KICKOFF.md']) {
    const shown = git(repoDir, ['show', `${tool}:tools/relay/${name}`])
    if (shown.code !== 0) return fail(`tools/relay/${name} cannot be read in the commit ${tool}: ${why(shown)}`)
    try {
      texts[name] = fill(shown.out, values)
    } catch (e) {
      return fail(`tools/relay/${name}: ${e instanceof Error ? e.message : e}.`)
    }
  }
  if (git(repoDir, ['check-ref-format', `refs/heads/${branch}`]).code !== 0) return fail(`${branch} is no name a branch can have.`)
  if (push) {
    // Asked before anything is made: a channel that is on origin already is never made a second time.
    const there = git(repoDir, ['ls-remote', '--heads', repo, `refs/heads/${branch}`])
    if (there.code !== 0) return fail(`origin cannot be asked for the branch: ${why(there)}`)
    if (there.out.split(/\r?\n/).some((l) => l.split('\t')[1] === `refs/heads/${branch}`)) return fail(`The branch ${branch} is on origin already.`)
  }
  fs.mkdirSync(path.join(dir, 'relay'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'relay', 'README.md'), texts['README.md'])
  fs.writeFileSync(path.join(dir, 'relay', 'KICKOFF.md'), texts['KICKOFF.md'])
  fs.writeFileSync(path.join(dir, 'relay', 'from-builder.md'), `${HEADS.builder}\n`)
  fs.writeFileSync(path.join(dir, 'relay', 'from-pc.md'), `${HEADS.pc}\n`)
  fs.writeFileSync(path.join(dir, 'vercel.json'), VERCEL_JSON)
  const steps = [
    ['init', ['init', '--quiet']],
    ['symbolic-ref', ['symbolic-ref', 'HEAD', `refs/heads/${branch}`]],
    ['remote add', ['remote', 'add', 'origin', repo]],
    // The bytes go in as they were written, whatever core.autocrlf is on this machine.
    ['add', ['-c', 'core.autocrlf=false', 'add', '--', 'relay', 'vercel.json']],
    ['commit', [...ident('builder'), 'commit', '--quiet', '-m', `channel ${branch}: the two texts, the two logs, vercel.json`, '-m', TRAILER]],
  ]
  for (const [name, args] of steps) {
    const r = git(dir, args, { as: name === 'commit' ? 'builder' : null })
    if (r.code !== 0) return fail(`git ${name} failed in ${dir}: ${why(r)}`)
  }
  const sha = git(dir, ['rev-parse', 'HEAD']).out.trim()
  if (!push) return { ok: true, branch, sha, dir, pushed: false, error: null }
  const pushed = git(dir, ['push', 'origin', branch])
  if (pushed.code !== 0) return fail(`The channel is made in ${dir} at ${sha}, but the push failed: ${why(pushed)}`, sha)
  return { ok: true, branch, sha, dir, pushed: true, error: null }
}
