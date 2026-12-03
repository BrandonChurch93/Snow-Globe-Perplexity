// The channel between Claude Code on the render PC and the Builder: the grammar of its two logs and the git lines of
// both sides. Held to tools/relay/SPEC.md. Node built ins, keepAwake and redactRecordText alone: it runs where no package is installed.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { keepAwake } from './handoff-machine.mjs'
import { redactRecordText } from './handoff-record-privacy.mjs'

export { keepAwake }
export const HEADS = { builder: '# From the Builder to Claude Code on the render PC', pc: '# From Claude Code on the render PC to the Builder' }
export const VERCEL_JSON = '{"git":{"deploymentEnabled":false}}\n'
export const MAX_FILE_BYTES = 2000000
export const PLACEHOLDERS = ['REPO', 'RELAY_BRANCH', 'RENDER_BRANCH', 'PARTS_BRANCH', 'TOOL_COMMIT']

const NAME = 'Brandon Church'
const ADDRESS = '200545962+BrandonChurch93@users.noreply.github.com'
const TRAILER = 'Co-authored-by: Perplexity <noreply@perplexity.ai>'
const SIDES = {
  builder: { kind: 'BUILDER', log: 'from-builder.md', other: 'pc', label: 'Builder' },
  pc: { kind: 'PC', log: 'from-pc.md', other: 'builder', label: 'PC' },
}
const HEAD = /^## (BUILDER|PC) ([1-9][0-9]*)(,.*)?$/
const END = /^END OF ENTRY ([1-9][0-9]*)$/
const ALMOST = /^(?:STOP|GO|TOOL COMMIT|RENDER PIN|SEND TOOLS|THE JOB IS DONE)\b/
const ROLES = { 'TOOL COMMIT': 'tool', 'RENDER PIN': 'render', 'SEND TOOLS': 'send' }
const HEX = /^[0-9a-f]{40}$/

const sideOf = (who) => {
  if (!Object.hasOwn(SIDES, who)) throw new Error(`a side of the channel is 'builder' or 'pc', not ${who}`)
  return SIDES[who]
}

function controlOf(raw) {
  const l = String(raw).trim()
  if (l === 'STOP') return { kind: 'stop' }
  if (l === 'THE JOB IS DONE') return { kind: 'done' }
  const go = /^GO ([a-z][a-z0-9-]*)$/.exec(l)
  if (go) return { kind: 'go', step: go[1] }
  const commit = /^(TOOL COMMIT|RENDER PIN|SEND TOOLS) ([0-9a-f]{40})$/.exec(l)
  return commit ? { kind: 'commit', role: ROLES[commit[1]], sha: commit[2] } : null
}

const bodyLines = (body) => {
  const lines = String(body).replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.replace(/\s+$/, ''))
  while (lines.length && !lines[0]) lines.shift()
  while (lines.length && !lines[lines.length - 1]) lines.pop()
  return lines
}

const almost = (line) => ALMOST.test(String(line).trim()) && !controlOf(line)

function meantAsControl(line) {
  if (controlOf(line)) return false
  if (almost(line)) return true
  const bare = String(line).trim().replace(/^[\s>*_`~+#"'([-]+|[\s*_`~.:;,"')\]]+$/g, '').toUpperCase()
  return bare === 'STOP' || bare === 'THE JOB IS DONE' || /^GO [A-Z][A-Z0-9-]*$/.test(bare) || /^(TOOL COMMIT|RENDER PIN|SEND TOOLS) [0-9A-F]{40}$/.test(bare)
}

export const controlsOf = (body) => String(body).split(/\r?\n/).map(controlOf).filter(Boolean)

export function parseLog(text, who) {
  const side = sideOf(who)
  const entries = []
  const faults = []
  let cur = null
  let last = 0
  String(text).split(/\r?\n/).forEach((raw, i) => {
    const l = raw.replace(/\s+$/, '')
    const line = i + 1
    const head = HEAD.exec(l)
    const end = head ? null : END.exec(l)
    if (head) {
      if (cur && !cur.other) faults.push({ line: cur.line, n: cur.n, why: `${side.kind} ${cur.n} at line ${cur.line} has no end line before the next head at line ${line}: it is broken and not acted on.` })
      const n = Number(head[2])
      const other = head[1] !== side.kind
      if (other) faults.push({ line, n, why: `The head at line ${line} is ${head[1]} ${n}, of the other side's kind: it is broken and not acted on.` })
      cur = { n, line, other, head: l, time: head[3] ? head[3].slice(1).trim() : '', body: [] }
    } else if (end) {
      const n = Number(end[1])
      if (!cur) faults.push({ line, n, why: `The end line of entry ${n} at line ${line} has no head before it.` })
      else if (cur.n !== n) {
        if (!cur.other) faults.push({ line, n, why: `The end line at line ${line} says entry ${n} and its head at line ${cur.line} says ${side.kind} ${cur.n}: the entry is broken and not acted on.` })
      } else if (!cur.other) {
        const inOrder = n === last + 1
        const body = bodyLines(cur.body.join('\n')).join('\n')
        const at = cur.line
        if (inOrder) {
          if (who === 'builder') cur.body.forEach((b, j) => {
            if (almost(b)) faults.push({ line: at + 1 + j, n, why: `Line ${at + 1 + j} of BUILDER ${n} begins like a control line and is none, so nothing is done for it: "${b.trim()}".` })
          })
        } else faults.push({ line: at, n, why: `${side.kind} ${n} at line ${at} does not follow ${last ? `${side.kind} ${last}` : 'the head of the log, where the first entry is 1'}: it is out of order and not acted on.` })
        const controls = who === 'builder' ? controlsOf(body).filter((c) => inOrder || c.kind === 'stop') : []
        entries.push({ who, n, time: cur.time, head: cur.head, body, line: at, end: line, lines: [cur.head, ...cur.body, l], index: entries.length, inOrder, controls })
        if (inOrder) last = n
      }
      cur = null
    } else if (cur) cur.body.push(l)
  })
  faults.sort((a, b) => a.line - b.line)
  return { entries, open: cur && !cur.other ? { n: cur.n, line: cur.line } : null, faults }
}

export function builderState(text) {
  const { entries: whole, open, faults } = parseLog(text, 'builder')
  const entries = whole.filter((e) => e.inOrder)
  const state = { last: entries.length ? entries[entries.length - 1].n : 0, entries, stop: null, go: {}, commits: { tool: null, render: null, send: null }, done: null, open, faults }
  for (const e of whole) {
    for (const c of e.controls) {
      if (c.kind === 'stop') state.stop = { n: e.n, index: e.index }
      else if (c.kind === 'go') state.go[c.step] = { n: e.n, index: e.index }
      else if (c.kind === 'commit') state.commits[c.role] = { sha: c.sha, n: e.n }
      else if (c.kind === 'done') state.done = e.n
    }
  }
  return state
}

export function stoppedFor(state, step) {
  if (!state.stop) return null
  const go = Object.hasOwn(state.go, step) ? state.go[step] : null
  return go && go.index > state.stop.index ? null : { n: state.stop.n }
}

export function answered(state, step, afterN) {
  const go = Object.hasOwn(state.go, step) ? state.go[step] : null
  if (!go || go.n <= afterN) return null
  return state.stop && state.stop.index >= go.index ? null : go.n
}

export function mountainTime(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Boise', hour: 'numeric', minute: '2-digit', hour12: true, month: 'long', day: 'numeric' }).formatToParts(date)
    const of = (type) => parts.find((p) => p.type === type).value
    return `${of('hour')}:${of('minute')} ${of('dayPeriod').toUpperCase()} Mountain, ${of('month')} ${of('day')}`
  } catch {
    return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC (this Node knows no time zone)`
  }
}

export function formatEntry({ who, n, time, body }) {
  return `\n## ${sideOf(who).kind} ${n}, ${time}\n\n${bodyLines(body).join('\n')}\n\nEND OF ENTRY ${n}\n`
}

export function nextNumber(text, who) {
  return parseLog(text, who).entries.filter((e) => e.inOrder).length + 1
}

export function bodyProblem(body) {
  const lines = bodyLines(body)
  if (!lines.length) return 'The text of the entry is empty.'
  if (lines.some((l) => l.includes('\0'))) return 'The text of the entry is no plain text: it holds bytes of the value 0.'
  const bad = lines.find((l) => HEAD.test(l.trim()) || END.test(l.trim()))
  return bad === undefined ? null : `The text holds a line that reads as the head or the end of an entry, and such a line would break the log: "${bad.trim()}".`
}

export function fill(template, values) {
  for (const name of PLACEHOLDERS) if (typeof values?.[name] !== 'string' || !values[name]) throw new Error(`the value for {{${name}}} is missing`)
  const out = String(template).replace(/\{\{([A-Z_]+)\}\}/g, (all, name) => (Object.hasOwn(values, name) && typeof values[name] === 'string' ? values[name] : all))
  const left = /\{\{[^}]*\}\}/.exec(out)
  if (left) throw new Error(`the text holds ${left[0]}, which has no value`)
  return out
}

const QUIET = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never', GIT_HTTP_LOW_SPEED_LIMIT: '1000', GIT_HTTP_LOW_SPEED_TIME: '30' }
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
const oneLine = (s) => String(s ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(' | ').replace(/:\/\/[^/@\s]+@/g, '://').slice(0, 400)
const why = (r) => oneLine(r.err) || oneLine(r.out) || `git ended with the code ${r.code}`

function start(cwd, args, timeout, more = {}) {
  for (let i = 0; ; i++) {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 1 << 28, env: { ...process.env, ...more, ...QUIET } })
    const late = r.error && r.error.code === 'ETIMEDOUT'
    const res = { code: r.error ? (late ? 124 : 127) : (r.status ?? 1), out: r.stdout ?? '', err: late ? `git ${args.find((a) => !a.startsWith('-') && !a.includes('=')) ?? ''} gave no answer in ${Math.round(timeout / 1000)} s` : r.error ? `git could not be started: ${r.error.message}` : (r.stderr ?? '') }
    if (res.code === 0 || i >= 5 || !/\.lock'?: File exists/.test(res.err)) return res
    if (!dropOldLock(cwd, res.err)) nap(700)
  }
}

function dropOldLock(cwd, words) {
  const named = /'([^']+\.lock)': File exists/.exec(words)
  if (!named) return false
  try {
    const lock = path.resolve(cwd, named[1])
    const inside = path.relative(path.resolve(cwd, '.git'), lock)
    if (!inside || inside.startsWith('..') || path.isAbsolute(inside) || Date.now() - fs.statSync(lock).mtimeMs < 60000) return false
    fs.rmSync(lock)
    return true
  } catch {
    return false
  }
}

export function git(cwd, args, { timeout = 120000 } = {}) {
  return start(cwd, args, timeout)
}

function gitAs(cwd, args, timeout = 120000) {
  return start(cwd, ['-c', `user.name=${NAME}`, '-c', `user.email=${ADDRESS}`, '-c', 'commit.gpgsign=false', ...args], timeout, { GIT_AUTHOR_NAME: NAME, GIT_AUTHOR_EMAIL: ADDRESS, GIT_COMMITTER_NAME: NAME, GIT_COMMITTER_EMAIL: ADDRESS })
}

export function branchOf(clone) {
  const r = git(clone, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  return r.code === 0 ? r.out.trim() : ''
}

const headOf = (clone) => {
  const r = git(clone, ['rev-parse', '--verify', '--quiet', 'HEAD'])
  return r.code === 0 ? r.out.trim() : ''
}

export function channelProblem(clone) {
  if (typeof clone !== 'string' || !clone || !fs.existsSync(path.join(clone, '.git'))) return `${clone} is no clone of the channel: it holds no .git`
  for (const who of ['builder', 'pc']) if (!fs.existsSync(path.join(clone, 'relay', SIDES[who].log))) return `${clone} is no clone of the channel: it holds no relay/${SIDES[who].log}`
  return branchOf(clone) ? null : `${clone} stands on no branch`
}

export function pull(clone, who) {
  sideOf(who)
  const branch = branchOf(clone)
  if (!branch) return { ok: false, err: `${clone} stands on no branch` }
  const fetched = git(clone, ['fetch', '--quiet', 'origin', branch])
  if (fetched.code !== 0) return { ok: false, err: why(fetched) }
  const merged = gitAs(clone, ['merge', '--ff', '--quiet', '--no-edit', '-m', 'Merge the other side of the channel', '-m', TRAILER, 'FETCH_HEAD'])
  if (merged.code === 0) return { ok: true, err: null }
  git(clone, ['merge', '--abort'])
  return { ok: false, err: why(merged) }
}

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function accountNames(home) {
  const base = String(home ?? '').replace(/[\\/]+$/, '')
  const names = !base || /^[A-Za-z]:$/.test(base) ? [] : [base.split(/[\\/]/).pop()]
  if (home === os.homedir()) {
    try {
      names.push(os.userInfo().username)
    } catch {}
  }
  return [...new Set(names.filter((n) => typeof n === 'string' && n.length > 1))]
}

function withoutUser(text, home) {
  let out = redactRecordText(text, home)
  for (const name of accountNames(home)) out = out.replace(new RegExp(`([\\\\/])${escapeRe(name)}(?![A-Za-z0-9])`, 'gi'), '$1~')
  return out
}

function nameInChannel(file, names = []) {
  let base = path.basename(file)
  for (const name of names) base = base.replace(new RegExp(`(?<![A-Za-z0-9])${escapeRe(name)}(?![A-Za-z0-9])`, 'gi'), 'user')
  return base.replace(/[^A-Za-z0-9._-]/g, '-').replace(/\.+$/, '') || 'file'
}

const lives = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}

function takeTurn(clone, patience) {
  const lock = path.join(git(clone, ['rev-parse', '--absolute-git-dir']).out.trim() || path.join(clone, '.git'), 'relay-say.lock')
  const mark = path.join(lock, 'owner')
  const until = Date.now() + patience
  for (;;) {
    try {
      fs.mkdirSync(lock)
      fs.writeFileSync(mark, `${process.pid}\n`)
      const quietly = (work) => {
        try {
          work()
        } catch {}
      }
      return {
        beat: () => quietly(() => fs.utimesSync(lock, new Date(), new Date())),
        release: () => quietly(() => fs.rmSync(lock, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })),
        error: null,
      }
    } catch (e) {
      if (e.code !== 'EEXIST') return { beat: () => {}, release: () => {}, error: `The turn in this clone could not be taken: ${e.message}` }
    }
    let owner = ''
    let age = 0
    try {
      age = Date.now() - fs.statSync(lock).mtimeMs
      owner = fs.readFileSync(mark, 'utf8').trim()
    } catch {}
    const left = owner ? !lives(Number(owner)) || age > 900000 : age > 5000
    if (left) {
      const aside = `${lock}.${process.pid}.left`
      try {
        fs.renameSync(lock, aside)
        const moved = fs.existsSync(path.join(aside, 'owner')) ? fs.readFileSync(path.join(aside, 'owner'), 'utf8').trim() : ''
        if (moved === owner) fs.rmSync(aside, { recursive: true, force: true })
        else fs.renameSync(aside, lock)
      } catch {}
      continue
    }
    if (Date.now() >= until) return { beat: () => {}, release: () => {}, error: `Another line of the channel's tool is at work in this clone${owner ? ` (process ${owner})` : ''} since ${Math.round(age / 1000)} s, so nothing was added. Run the line again in a minute.` }
    nap(250)
  }
}

function withoutHome(bytes, from, home) {
  const base = String(home ?? '').replace(/[\\/]+$/, '')
  if (!base || /^[A-Za-z]:$/.test(base)) return { bytes }
  const text = bytes.toString('utf8')
  if (!text.includes('\0') && Buffer.from(text, 'utf8').equals(bytes)) {
    const clean = withoutUser(text, home)
    return { bytes: clean === text ? bytes : Buffer.from(clean, 'utf8') }
  }
  const hay = bytes.toString('latin1').toLowerCase()
  const forms = [base, base.replace(/\\/g, '/'), base.replace(/\//g, '\\')].flatMap((f) => [Buffer.from(f, 'utf8'), Buffer.from(f, 'utf16le')]).map((b) => b.toString('latin1').toLowerCase())
  return forms.some((f) => hay.includes(f)) ? { error: `The file ${from} names the folder of the user and is no plain text in UTF-8, so the tool cannot write ~ in its place. Send a copy that does not name it.` } : { bytes }
}

export function say({ clone, who, text, files = [], now = new Date(), tries = 5, patience = 60000, sameWithin = 600000, home = os.homedir() }) {
  const side = sideOf(who)
  const fail = (error) => ({ n: null, head: null, pushed: false, readBack: false, tries: 0, error, files: [], same: false })
  const not = channelProblem(clone)
  if (not) return fail(not)
  const body = who === 'pc' ? withoutUser(String(text), home) : text
  const problem = bodyProblem(body)
  if (problem) return fail(problem)
  const meant = who === 'builder' ? bodyLines(body).find(meantAsControl) : undefined
  if (meant !== undefined) return fail(`The line "${meant.trim()}" reads as a control line and is none, so the PC would do nothing for it. Write the control on a line of its own, in capitals and with nothing around it, or begin the line with another word.`)
  const sent = []
  for (const from of files) {
    let bytes
    try {
      bytes = fs.readFileSync(from)
    } catch {
      return fail(`The file ${from} is not there or cannot be read.`)
    }
    if (who === 'pc') {
      const clean = withoutHome(bytes, from, home)
      if (clean.error) return fail(clean.error)
      bytes = clean.bytes
    }
    if (bytes.length > MAX_FILE_BYTES) return fail(`The file ${from} has ${bytes.length} bytes; a file of the channel has at most ${MAX_FILE_BYTES}.`)
    const base = nameInChannel(from, who === 'pc' ? accountNames(home) : [])
    if (sent.some((s) => s.base.toLowerCase() === base.toLowerCase())) return fail(`Two files of this entry have the name ${base}.`)
    sent.push({ base, bytes })
  }
  const turn = takeTurn(clone, patience)
  if (turn.error) return fail(turn.error)
  try {
    return sayInTurn({ clone, who, side, body, sent, now, tries, sameWithin, fail, beat: turn.beat })
  } finally {
    turn.release()
  }
}

function sayInTurn({ clone, who, side, body, sent, now, tries, sameWithin, fail, beat }) {
  const first = pull(clone, who)
  beat()
  const branch = branchOf(clone)
  const log = `relay/${side.log}`
  const logFile = path.join(clone, 'relay', side.log)
  const kept = git(clone, ['show', `HEAD:${log}`])
  const plain = (t) => t.replace(/\r\n/g, '\n')
  if (kept.code === 0 && !plain(fs.readFileSync(logFile, 'utf8')).startsWith(plain(kept.out))) git(clone, ['checkout', 'HEAD', '--', log])
  const before = fs.readFileSync(logFile, 'utf8')
  const own = parseLog(before, who).entries.filter((e) => e.inOrder)
  const held = kept.code === 0 ? parseLog(kept.out, who).entries.filter((e) => e.inOrder).length : 0
  const origin = first.ok ? 'FETCH_HEAD' : `refs/remotes/origin/${branch}`
  const wanted = bodyLines(body).join('\n')
  const stands = (e, i) => {
    if (e.body !== wanted) return false
    if (i >= held) return true
    const blame = git(clone, ['blame', '--porcelain', '-L', `${e.line},${e.line}`, 'HEAD', '--', log])
    const commit = blame.code === 0 ? /^([0-9a-f]{40}) /.exec(blame.out)?.[1] : null
    if (!commit) return false
    if (git(clone, ['merge-base', '--is-ancestor', commit, origin]).code === 1) return true
    if (e.controls.length && i < own.length - 1) return false
    const at = Number(/^committer-time (\d+)$/m.exec(blame.out)?.[1] ?? 0) * 1000
    return at > 0 && now.getTime() - at < sameWithin
  }
  let twin = null
  for (let i = own.length - 1; i >= 0 && !twin; i -= 1) if (stands(own[i], i)) twin = own[i]
  const same = Boolean(twin)
  const n = twin ? twin.n : own.length + 1
  const dir = path.join(clone, 'relay', 'files')
  for (const s of sent) {
    s.name = `${side.kind}-${n}-${s.base}`
    s.there = fs.existsSync(path.join(dir, s.name))
    if (s.there && !fs.readFileSync(path.join(dir, s.name)).equals(s.bytes)) return fail(`relay/files/${s.name} is there already with other bytes.`)
  }
  const entry = `${before && !before.endsWith('\n') ? '\n' : ''}${formatEntry({ who, n, time: mountainTime(now), body })}`
  const after = same ? before : before + (before.includes('\r\n') ? entry.replace(/\n/g, '\r\n') : entry)
  if (!same) fs.writeFileSync(logFile, after)
  if (sent.length) fs.mkdirSync(dir, { recursive: true })
  for (const s of sent) fs.writeFileSync(path.join(dir, s.name), s.bytes)
  const paths = [log, ...sent.map((s) => `relay/files/${s.name}`)]
  let made = git(clone, ['add', '--', ...paths])
  if (made.code === 0) {
    const staged = git(clone, ['diff', '--cached', '--quiet', '--', ...paths])
    if (staged.code === 1) made = gitAs(clone, ['commit', '--quiet', '-m', `${side.label} entry ${n}`, '-m', TRAILER, '--', ...paths])
    else if (staged.code !== 0 || !same) made = { code: 1, out: '', err: staged.code === 0 ? 'git found nothing to commit' : why(staged) }
  }
  if (made.code !== 0) {
    const mine = !same && fs.readFileSync(logFile, 'utf8') === after
    if (mine) fs.writeFileSync(logFile, before)
    for (const s of sent) if (!s.there) fs.rmSync(path.join(dir, s.name), { force: true })
    git(clone, ['reset', '--quiet', '--', ...paths])
    const cause = why(made)
    return fail(mine ? `The entry could not be committed, and the log is as it was: ${cause}` : same ? `${side.kind} ${n} stands in the log of this clone and could not be committed: ${cause}` : `The entry could not be committed: ${cause}. The log was changed by another hand meanwhile and is left as it stands.`)
  }
  let error = first.err
  let pushed = false
  let t = 0
  while (t < tries) {
    t += 1
    beat()
    const push = git(clone, ['push', '--quiet', 'origin', `HEAD:refs/heads/${branch}`])
    if (push.code === 0) {
      pushed = true
      error = null
      break
    }
    error = why(push)
    if (t >= tries) break
    const stood = headOf(clone)
    if (!pull(clone, who).ok) break
    if (headOf(clone) === stood) nap(1500)
  }
  let readBack = false
  if (pushed) {
    const back = git(clone, ['fetch', '--quiet', 'origin', branch])
    if (back.code !== 0) error = `origin took the push, and the branch could not be fetched from it afterwards: ${why(back)}`
    else if (git(clone, ['rev-list', '--count', 'FETCH_HEAD..HEAD']).out.trim() !== '0') error = 'origin took the push, and the branch fetched from it afterwards does not show this commit'
    else readBack = true
  }
  return { n, head: headOf(clone), pushed, readBack, tries: t, error, files: sent.map((s) => `relay/files/${s.name}`), same }
}

function sendRest(clone) {
  if (git(clone, ['rev-list', '--count', 'FETCH_HEAD..HEAD']).out.trim() === '0') return null
  const push = git(clone, ['push', '--quiet', 'origin', `HEAD:refs/heads/${branchOf(clone)}`])
  return push.code === 0 ? null : why(push)
}

function readLog(clone, who, after) {
  const parsed = parseLog(fs.readFileSync(path.join(clone, 'relay', SIDES[who].log), 'utf8'), who)
  const inOrder = parsed.entries.filter((e) => e.inOrder)
  const at = inOrder.find((e) => e.n === after) ?? (after > 0 ? inOrder[inOrder.length - 1] : null)
  const from = at ? at.end : 0
  return {
    entries: inOrder.filter((e) => e.n > after),
    aside: parsed.entries.filter((e) => !e.inOrder && e.line > from && e.controls.some((c) => c.kind === 'stop')),
    open: parsed.open && parsed.open.line > from ? parsed.open : null,
    faults: parsed.faults.filter((f) => f.line > from),
  }
}

export function readAfter({ clone, who, after }) {
  const reader = sideOf(who).other
  const not = channelProblem(clone)
  if (not) return { entries: [], open: null, faults: [], pulled: false, error: not, unsent: null }
  const pulled = pull(clone, reader)
  const unsent = pulled.ok ? sendRest(clone) : null
  const { entries, open, faults } = readLog(clone, who, after)
  return { entries, open, faults, pulled: pulled.ok, error: pulled.err, unsent }
}

export function lastEntry(clone, who, now = Date.now()) {
  const side = sideOf(who)
  const own = parseLog(fs.readFileSync(path.join(clone, 'relay', side.log), 'utf8'), who).entries.filter((e) => e.inOrder)
  const at = Number(git(clone, ['log', '-1', '--format=%ct', '--', `relay/${side.log}`]).out.trim()) * 1000
  return { n: own.length ? own[own.length - 1].n : 0, minutes: own.length && at > 0 ? Math.max(0, Math.floor((now - at) / 60000)) : null }
}

export const controlLine = (c) => (c.kind === 'stop' ? 'STOP' : c.kind === 'done' ? 'THE JOB IS DONE' : c.kind === 'go' ? `GO ${c.step}` : `${Object.keys(ROLES).find((k) => ROLES[k] === c.role)} ${c.sha}`)

export async function waitForBuilder({ clone, after, seconds = 540, every = 60, aliveMinutes = 30, now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const not = channelProblem(clone)
  if (not) return { code: 1, lines: [`FAIL: ${not}`], from: 0, to: 0, entries: [], stops: [] }
  const lines = []
  const until = now() + seconds * 1000
  const named = { pull: false, push: false }
  let tried = -Infinity
  let known = null
  for (;;) {
    if (aliveMinutes > 0 && now() - tried >= aliveMinutes * 60000) {
      const last = git(clone, ['log', '-1', '--format=%ct', '--', `relay/${SIDES.pc.log}`])
      const at = Number(last.out.trim()) * 1000
      if (last.code === 0 && at > 0 && now() - at > aliveMinutes * 60000) {
        tried = now()
        const alive = say({ clone, who: 'pc', text: `ALIVE: waiting for a Builder entry after BUILDER ${after}.`, now: new Date(now()), sameWithin: Math.min(600000, aliveMinutes * 30000) })
        lines.push(alive.n ? `ALIVE: PC ${alive.n} in ${alive.head}, ${alive.pushed ? 'pushed' : `NOT PUSHED: ${alive.error || 'the push did not go through'}`}` : `ALIVE: no entry was added: ${alive.error}`)
      }
    }
    const pulled = pull(clone, 'pc')
    if (!pulled.ok && !named.pull) {
      named.pull = true
      lines.push(`PULL: ${pulled.err}`)
    }
    const unsent = pulled.ok ? sendRest(clone) : null
    if (unsent && !named.push) {
      named.push = true
      lines.push(`PUSH: ${unsent}`)
    }
    const read = readLog(clone, 'builder', after)
    const key = (e) => `${e.line} ${e.n}`
    const late = known ? read.aside.filter((e) => !known.has(key(e))) : []
    known ??= new Set(read.aside.map(key))
    if (read.entries.length || late.length || now() >= until) {
      const shown = [...read.entries, ...read.aside].sort((a, b) => a.line - b.line)
      for (const e of shown) lines.push(...e.lines, '')
      if (read.open) lines.push(`NOT WHOLE: BUILDER ${read.open.n} at line ${read.open.line}`)
      for (const f of read.faults) lines.push(`OUT OF ORDER: ${f.why}`)
      const stops = shown.filter((e) => e.controls.some((c) => c.kind === 'stop')).map((e) => e.n)
      for (const n of stops) lines.push(`STOP: in BUILDER ${n}`)
      const from = read.entries.length ? read.entries[0].n : 0
      const to = read.entries.length ? read.entries[read.entries.length - 1].n : 0
      lines.push(to ? `NEW: BUILDER ${from} to ${to}` : `WAITING: no whole Builder entry after ${after}`)
      return { code: to ? 0 : 3, lines, from, to, entries: read.entries, stops }
    }
    await sleep(Math.max(0, Math.min(every * 1000, until - now())))
  }
}

export function makeChannel({ repoDir, tool, repo, branch, renderBranch, partsBranch, dir, push = false }) {
  const fail = (error, head = null) => ({ ok: false, head, pushed: false, branch, dir, error })
  if (!HEX.test(String(tool))) return fail('--tool is a commit by its 40 characters, in lower case.')
  for (const [name, value] of Object.entries({ repo, branch, renderBranch, partsBranch, dir })) if (typeof value !== 'string' || !value.trim()) return fail(`The value ${name} is missing.`)
  for (const b of [branch, renderBranch, partsBranch]) if (git(repoDir, ['check-ref-format', '--branch', b]).code !== 0) return fail(`${b} is no name a branch can have.`)
  if (git(repoDir, ['cat-file', '-e', `${tool}^{commit}`]).code !== 0) return fail(`This checkout does not hold the commit ${tool}.`)
  const texts = {}
  for (const name of ['README.md', 'KICKOFF.md']) {
    const shown = git(repoDir, ['show', `${tool}:tools/relay/${name}`])
    if (shown.code !== 0) return fail(`The commit ${tool} holds no tools/relay/${name}.`)
    try {
      texts[name] = fill(shown.out, { REPO: repo, RELAY_BRANCH: branch, RENDER_BRANCH: renderBranch, PARTS_BRANCH: partsBranch, TOOL_COMMIT: tool })
    } catch (e) {
      return fail(`tools/relay/${name} of ${tool}: ${e.message}.`)
    }
  }
  if (fs.existsSync(dir) && (!fs.statSync(dir).isDirectory() || fs.readdirSync(dir).length)) return fail(`${dir} is there already and is not empty.`)
  if (push) {
    const there = git(repoDir, ['ls-remote', '--heads', repo, `refs/heads/${branch}`])
    if (there.code !== 0) return fail(`Origin did not answer, so nothing was made: ${why(there)}`)
    if (there.out.trim()) return fail(`The branch ${branch} is on origin already; a channel is made once.`)
  }
  fs.mkdirSync(path.join(dir, 'relay'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'relay', 'README.md'), texts['README.md'])
  fs.writeFileSync(path.join(dir, 'relay', 'KICKOFF.md'), texts['KICKOFF.md'])
  for (const who of ['builder', 'pc']) fs.writeFileSync(path.join(dir, 'relay', SIDES[who].log), `${HEADS[who]}\n`)
  fs.writeFileSync(path.join(dir, 'vercel.json'), VERCEL_JSON)
  const steps = [
    () => git(dir, ['init', '--quiet']),
    () => git(dir, ['symbolic-ref', 'HEAD', `refs/heads/${branch}`]),
    () => git(dir, ['remote', 'add', 'origin', repo]),
    () => git(dir, ['add', '--', 'relay', 'vercel.json']),
    () => gitAs(dir, ['commit', '--quiet', '-m', `The channel ${branch}, with the tool at ${tool}`, '-m', TRAILER]),
  ]
  for (const step of steps) {
    const r = step()
    if (r.code !== 0) return fail(`The folder ${dir} was begun and the channel was not made: ${why(r)}`)
  }
  const head = headOf(dir)
  if (!push) return { ok: true, head, pushed: false, branch, dir, error: null }
  const pushed = git(dir, ['push', '--quiet', 'origin', `refs/heads/${branch}:refs/heads/${branch}`])
  if (pushed.code !== 0) return fail(`The channel stands in ${dir} at ${head} and was not pushed: ${why(pushed)}`, head)
  return { ok: true, head, pushed: true, branch, dir, error: null }
}
