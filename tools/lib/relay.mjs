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
