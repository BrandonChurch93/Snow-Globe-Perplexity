// The channel's tool: the rules of the two logs and the git lines. Held to tools/relay/SPEC.md, which fixes every name here.
// Node built ins only, and one import from the repository that the page's owner allows: the helper that keeps the machine awake.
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
