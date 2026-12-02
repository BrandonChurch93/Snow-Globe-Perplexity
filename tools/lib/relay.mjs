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
