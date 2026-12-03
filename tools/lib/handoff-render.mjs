// The words of the render at 3840 x 2160: pin, test, approve, render and check. tools/handoff.mjs calls them;
// tools/lib/handoff-film.mjs holds their rules. Every picture is drawn by tools/animatic.mjs and every film is encoded,
// joined and proven by tools/final.mjs, both as they stand at the pin.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { rel, readJson, writeJson } from './paths.mjs'
import { engineHash } from './hashes.mjs'
import * as F from './handoff-film.mjs'
import * as R from './relay.mjs'

export const readOr = (file, fallback = null) => {
  try {
    return readJson(file)
  } catch {
    return fallback
  }
}
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex')
const gitOut = (args) => {
  const r = spawnSync('git', args, { cwd: rel(), encoding: 'utf8', windowsHide: true })
  return r.status === 0 ? r.stdout : null
}
const record = (ctx, name) => path.join(ctx.H, name)
const keep = (ctx, name, value) => {
  fs.mkdirSync(ctx.H, { recursive: true })
  writeJson(record(ctx, name), value)
}
const argsOf = (ctx) => /** @type {{ word: string, what: string | null, relay: string | null, expect: string | null, worker: boolean }} */ (F.filmArgs([ctx.cmd, ...ctx.args]))

/** What the check of the pin holds against the pin and the film's marks, read from this checkout. */
export function readCheckout(marks = F.readMarks()) {
  const head = (gitOut(['rev-parse', 'HEAD']) ?? '').trim()
  const status = gitOut(['status', '--porcelain'])
  const dirty = status === null ? ['git status could not be read'] : status.split(/\r?\n/).filter(Boolean)
  let engine = ''
  let planSha256 = ''
  try {
    engine = engineHash()
  } catch {}
  try {
    planSha256 = sha256(JSON.stringify(JSON.parse(fs.readFileSync(rel(...String(marks.planFile).split('/')), 'utf8'))))
  } catch {}
  return { head, dirty, engine, planSha256, marks }
}

/** The Builder's log as it stands on GitHub now, or as it stands in the clone when GitHub cannot be reached. */
export function builderNow(clone) {
  const dir = path.resolve(String(clone ?? ''))
  const not = clone ? R.channelProblem(dir) : 'no channel clone was named with --relay'
  if (not) return { problem: not, state: null, clone: dir, pulled: false, pullError: '' }
  const pulled = R.pull(dir, 'pc')
  try {
    const state = R.builderState(fs.readFileSync(path.join(dir, 'relay', 'from-builder.md'), 'utf8'))
    return { problem: '', state, clone: dir, pulled: pulled.ok, pullError: pulled.ok ? '' : String(pulled.err ?? '') }
  } catch (e) {
    return { problem: `the Builder's log cannot be read in ${dir}: ${e.message}`, state: null, clone: dir, pulled: pulled.ok, pullError: '' }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// pin

export async function pin(ctx, { checkout = readCheckout } = {}) {
  const a = argsOf(ctx)
  const now = checkout()
  const v = F.pinVerdict({ expect: a.expect ?? undefined, ...now })
  keep(ctx, 'pin.json', { pass: v.pass, expect: a.expect, head: now.head, engine: now.engine, planSha256: now.planSha256, differs: v.differs, time: new Date().toISOString() })
  return { pass: v.pass, why: v.sentence }
}

/** Nothing is drawn without a passed check of the pin for the very head the checkout stands on; the check is run again. */
export function pinStands(ctx, { checkout = readCheckout } = {}) {
  const kept = readOr(record(ctx, 'pin.json'))
  const now = checkout()
  if (!kept?.pass) return { why: 'no check of the pin has passed in this checkout. Run this line first: node tools/handoff.mjs pin --expect <the 40 characters of the RENDER PIN entry>', ...now, pin: '' }
  const v = F.pinVerdict({ expect: kept.expect, ...now })
  return { why: v.pass ? '' : `the check of the pin does not pass now: ${v.sentence}`, ...now, pin: kept.expect }
}

// ---------------------------------------------------------------------------------------------------------------------
// approve: what was Brandon's typed yes is the kickoff, or a Builder entry

export async function approve(ctx, { checkout = readCheckout, builder = builderNow } = {}) {
  const a = argsOf(ctx)
  const what = String(a.what)
  const now = checkout()
  const b = builder(a.relay)
  if (b.problem) return { pass: false, refused: true, why: b.problem }
  const kept = readOr(record(ctx, what === 'render' ? 'test.json' : 'check.json'))
  if (kept?.state && kept.head && kept.head !== now.head) return { pass: false, refused: true, why: `the record of the ${what === 'render' ? 'short test' : 'check of the files'} was made on ${kept.head} and the head is ${now.head}: run node tools/handoff.mjs ${what === 'render' ? 'test' : 'check'} again` }
  const got = F.approval({ what, verdict: kept, stop: R.stoppedFor(b.state, what), answer: kept?.builderLast === null || kept?.builderLast === undefined ? null : R.answered(b.state, what, kept.builderLast) })
  const unread = b.pulled ? '' : ` The channel could not be read from GitHub (${b.pullError || 'no reason given'}): the log as it stands in the clone was read`
  if (!got.ok) return { pass: false, why: `${got.why}.${unread}`.replace(/\.\.$/, '.').replace(/\.$/, '') }
  const yes = F.approvalRecord({ what, got, verdict: kept, head: now.head, time: new Date().toISOString() })
  keep(ctx, `approve-${what}.json`, yes)
  ctx.say(`the yes for ${what}: by the ${got.by === 'kickoff' ? 'kickoff' : `Builder entry ${got.entry}`}`)
  return { pass: true, why: `${got.why}. Recorded in approve-${what}.json: the yes for ${what} came by the ${got.by === 'kickoff' ? 'kickoff' : `Builder entry ${got.entry}`}${unread ? `.${unread}` : ''}` }
}

/** The yes a word needs before it runs, read again against the Builder's log as it stands now. */
export function yesStands(ctx, what, head, b) {
  const kept = readOr(record(ctx, what === 'render' ? 'test.json' : 'check.json'))
  const not = F.approvalStands(readOr(record(ctx, `approve-${what}.json`)), kept, head)
  if (not) return `${not}. Run this line first: node tools/handoff.mjs approve ${what} --relay ${b.clone}`
  const stop = R.stoppedFor(b.state, what)
  return stop ? `BUILDER ${stop.n} says STOP for ${what}, and no later Builder entry says GO ${what}: write an entry and wait` : ''
}
