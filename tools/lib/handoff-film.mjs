// The rules of the render at 3840 x 2160, with nothing that reads the machine: the film's marks, the check of the pin,
// the chunks, the rate, who approves a step, the forecast, the record of the files and the step the records stand at.
import { rel, readJson } from './paths.mjs'

export const FILM_DIR = rel('render', 'film')
export const MARKS_FILE = rel('render', 'film', 'MARKS.json')
export const REFS_DIR = rel('render', 'film', 'refs')
export const PACK_DIR = rel('render', 'film', 'opening')
export const HEX40 = /^[0-9a-f]{40}$/
export const HEX64 = /^[0-9a-f]{64}$/
export const RATES = [50, 65, 80]
export const FLOOR_DB = 36
export const RATE_WANTS_DB = 37
export const CHUNK = 30
export const CHUNK_SECONDS = 240
export const CHUNK_MOST = 240
export const ENTRY_MINUTES = 30
export const REF_FRAMES = [0, 500, 1098, 1500, 1728, 2268, 2800, 2952, 3300, 3744, 4200, 4607]
export const TEST_PICTURES = 120
export const STEPS = { render: 'render', send: 'send' }

export const readMarks = (file = MARKS_FILE) => {
  try {
    return readJson(file)
  } catch {
    return null
  }
}

export function marksProblems(m) {
  if (!m || typeof m !== 'object') return ['render/film/MARKS.json is not there or is not JSON']
  const out = []
  if (!HEX64.test(String(m.planSha256))) out.push('planSha256 is not 64 characters of a sum')
  if (!HEX64.test(String(m.cutSha256))) out.push('cutSha256 is not 64 characters of a sum')
  if (!/^[0-9a-f]{16}$/.test(String(m.engine))) out.push('engine is not a mark of 16 characters')
  if (!m.planFile || !m.plan || !m.tier || !m.format) out.push('plan, planFile, tier or format is not named')
  if (!(m.fps > 0 && m.width > 0 && m.height > 0)) out.push('fps, width or height is not a number above 0')
  if (!(m.cut?.pictures > 0 && m.opening?.pictures > 0)) out.push('the pictures of the cut or of the opening are not counted')
  for (const key of ['with-prompt', 'without-prompt']) {
    const f = m.films?.[key]
    if (!f?.name || !(f.pictures > 0) || !f.sound || !HEX64.test(String(f.soundSha256))) out.push(`the film ${key} lacks its name, its pictures, its sound or the sum of its sound`)
  }
  if (!out.length && m.films['with-prompt'].pictures !== m.cut.pictures + m.opening.pictures) out.push('the film with the prompt is not the opening and the cut together')
  if (!out.length && m.films['without-prompt'].pictures !== m.cut.pictures) out.push('the film without the prompt is not the cut')
  return out
}

/**
 * The check that must pass before anything is drawn. One line says what differs.
 * @param {{ expect?: string, head: string, dirty?: string[], engine: string, planSha256: string, marks: any }} given
 */
export function pinVerdict({ expect, head, dirty = [], engine, planSha256, marks }) {
  const differs = []
  const bad = marksProblems(marks)
  if (!HEX40.test(String(expect ?? ''))) differs.push(`the pin given with --expect is not the 40 characters of a commit${expect ? `: ${expect}` : ''}`)
  else if (head !== expect) differs.push(`the head is ${head || 'not readable'} and the pin is ${expect}`)
  if (dirty.length) differs.push(`the tree is not clean: ${dirty.length} ${dirty.length === 1 ? 'path' : 'paths'} changed or new, the first ${dirty[0].trim()}`)
  if (bad.length) differs.push(`the film's marks are not whole: ${bad.join('; ')}`)
  else {
    if (engine !== marks.engine) differs.push(`the engine mark worked out here is ${engine || 'not readable'} and the finals' is ${marks.engine}`)
    if (planSha256 !== marks.planSha256) differs.push(`the plan hash worked out here is ${planSha256 || 'not readable'} and the finals' is ${marks.planSha256}`)
  }
  const pass = differs.length === 0
  return { pass, differs, sentence: pass ? `pin ${head} engine ${engine} plan ${planSha256}` : differs.join('; ') }
}

/** Pictures a chunk: 30, more on a card that draws them in under four minutes, fewer where 30 would take over eight. */
export function chunkSize(secondsPerPicture) {
  const s = Number(secondsPerPicture)
  if (!(s > 0)) return CHUNK
  if (s * CHUNK > 480) return Math.max(2, Math.floor(480 / s))
  return Math.max(CHUNK, Math.min(CHUNK_MOST, Math.floor(CHUNK_SECONDS / s)))
}

/** The chunks of the cut in order: none crosses the border of a piece, so a piece is whole when its last chunk ends. */
export function chunkPlan(spans, size = CHUNK) {
  const out = []
  spans.forEach((span, piece) => {
    for (let first = span.first; first <= span.last; first += size) out.push({ piece, first, last: Math.min(span.last, first + size - 1), ends: first + size > span.last })
  })
  return out
}

/** The rate after a test encode: the next higher one while the weakest picture lies under 37 dB. */
export function rateAfter(rate, weakestDb) {
  const at = RATES.indexOf(rate)
  if (at < 0) throw new Error(`${rate} Mbit/s is no rate of the render: ${RATES.join(', ')}`)
  if (weakestDb >= RATE_WANTS_DB || at === RATES.length - 1) return { rate, again: false, pass: weakestDb >= FLOOR_DB }
  return { rate: RATES[at + 1], again: true, pass: false }
}

const NAMES = { render: ['short test', 'test', 'test.json'], send: ['check of the files', 'check', 'check.json'] }

/**
 * Who says yes to the render or to the sending. The kickoff is the owner's word for the whole job where the tool's own
 * verdict passed; after a failed verdict a whole Builder entry with GO for the step, written after it, holds as his word.
 * @param {{ what: string, verdict: { state?: string, builderLast?: number | null, time?: string } | null, stop: { n: number } | null, answer: number | null }} given
 */
export function approval({ what, verdict, stop, answer }) {
  const n = NAMES[what]
  if (!n) return { ok: false, by: null, entry: null, why: `approve takes render or send, not ${what}` }
  if (!verdict?.state) return { ok: false, by: null, entry: null, why: `there is no record of the ${n[0]} (${n[2]}): run node tools/handoff.mjs ${n[1]} first` }
  if (stop) return { ok: false, by: null, entry: stop.n, why: `BUILDER ${stop.n} says STOP for ${what}, and no later Builder entry says GO ${what}: write an entry and wait` }
  if (verdict.state === 'PASS') return { ok: true, by: 'kickoff', entry: null, why: `the ${n[0]} passed, and the kickoff is the owner's word for the whole job` }
  if (answer !== null && answer !== undefined) return { ok: true, by: 'builder', entry: answer, why: `the ${n[0]} did not pass, and BUILDER ${answer} says GO ${what} after it` }
  if (verdict.builderLast === null || verdict.builderLast === undefined) return { ok: false, by: null, entry: null, why: `the ${n[0]} did not pass and was run without --relay, so no Builder entry can be held against it: run node tools/handoff.mjs ${n[1]} again with --relay` }
  return { ok: false, by: null, entry: null, why: `the ${n[0]} did not pass, and no whole Builder entry after BUILDER ${verdict.builderLast} says GO ${what}: write an entry with the evidence and wait` }
}

export const approvalRecord = ({ what, got, verdict, head, time }) => ({ what, by: got.by, entry: got.entry, why: got.why, verdict: verdict.state, verdictTime: verdict.time ?? null, builderLast: verdict.builderLast ?? null, head, time })

/** A yes holds for the verdict it was given for, on the head it was given on. */
export function approvalStands(record, verdict, head) {
  if (!record) return 'no yes is recorded'
  if (record.head !== head) return `the yes was recorded on ${record.head} and the head is ${head}`
  if ((record.verdictTime ?? null) !== (verdict?.time ?? null)) return 'the yes was recorded for an earlier verdict'
  return ''
}

export function forecast({ left, secondsPerPicture, encodeSecondsPerPicture = 0, now = Date.now() }) {
  const seconds = Math.max(0, left) * (Number(secondsPerPicture) || 0) + Math.max(0, left) * (Number(encodeSecondsPerPicture) || 0) * 0.25
  return { seconds: Math.round(seconds), hours: Math.round(seconds / 360) / 10, endsAt: new Date(now + seconds * 1000) }
}

/** What the render holds on the drive at its fullest: the pictures of two pieces, every piece and both films. */
export function roomNeed({ pngBytes, pieceMost, rate, marks }) {
  const film = (pictures) => ((rate * 1e6 + 320e3) / 8) * (pictures / marks.fps)
  const pictures = 2 * pieceMost * pngBytes
  const pieces = film(marks.cut.pictures + marks.opening.pictures)
  const films = film(marks.films['with-prompt'].pictures) + film(marks.films['without-prompt'].pictures)
  return { pictures, pieces, films, all: Math.round((pictures + pieces + films) * 1.1) }
}

export const expectedBytes = (marks, key, rate = RATES[0]) => Math.round(((rate * 1e6 + 320e3) / 8) * (marks.films[key].pictures / marks.fps))

export function progressEntry({ builderN, time, done, total, piecesDone, pieces, secondsPerPicture, ends, state = 'RENDER GOES ON' }) {
  const pace = secondsPerPicture > 0 ? `${Math.round(secondsPerPicture * 10) / 10} s a picture` : 'no picture timed yet'
  return `After BUILDER ${builderN}. ${time}, ${state}. ${done} of ${total} pictures of the cut drawn, ${pace}, ${piecesDone} of ${pieces} pieces encoded and held to the floor. ${ends ? `It expects to end at about ${ends}.` : 'No hour to name yet.'}`
}

/** The record the sending tool reads: the verdict, the pin, both marks and each film with its bytes and its sum. */
export function checkRecord({ pass, pin, engine, planSha256, files, rows = [], time, rate = null, builderLast = null }) {
  const whole = files.length === 2 && files.every((f) => f.name && f.path && f.bytes > 0 && HEX64.test(String(f.sha256)))
  return { verdict: pass && whole && HEX40.test(String(pin)) ? 'PASS' : 'FAIL', state: pass && whole && HEX40.test(String(pin)) ? 'PASS' : 'FAIL', pin, engine, planSha256, rate, files: files.map(({ name, path, bytes, sha256 }) => ({ name, path, bytes, sha256 })), rows, builderLast, time }
}

/**
 * The step the records stand at, and the line that is next.
 * @param {{ head: string, pin: any, ended?: Record<string, any>, test?: any, check?: any, approvals?: { render?: any, send?: any }, relay?: string }} r
 */
export function statusPlan({ head, pin, ended = {}, test = null, check = null, approvals = {}, relay = '<the channel clone>' }) {
  const here = (r) => r && (!r.head || r.head === head)
  const passed = (word) => here(ended[word]) && ended[word].state === 'PASS'
  const steps = [
    { step: 7, word: 'pin', done: Boolean(pin?.pass && pin.head === head), line: 'node tools/handoff.mjs pin --expect <the 40 characters of the RENDER PIN entry>' },
    { step: 8, word: 'setup', done: passed('setup'), line: 'node tools/handoff.mjs setup' },
    { step: 8, word: 'doctor', done: passed('doctor'), line: 'node tools/handoff.mjs doctor' },
    { step: 9, word: 'test', done: Boolean(here(test) && test.state), line: `node tools/handoff.mjs test --relay ${relay}` },
    { step: 10, word: 'approve render', done: !approvalStands(approvals.render, test, head), line: `node tools/handoff.mjs approve render --relay ${relay}` },
    { step: 11, word: 'render', done: passed('render'), line: `node tools/handoff.mjs render --relay ${relay}` },
    { step: 12, word: 'check', done: Boolean(here(check) && check.state), line: `node tools/handoff.mjs check --relay ${relay}` },
    { step: 13, word: 'approve send', done: !approvalStands(approvals.send, check, head), line: `node tools/handoff.mjs approve send --relay ${relay}` },
  ]
  const next = steps.find((s) => !s.done)
  const lines = steps.map((s) => `${s.done ? 'done' : s === next ? 'NEXT' : '    '}  step ${String(s.step).padStart(2)}  ${s.word}`)
  if (!next) return { step: 14, word: 'send', line: 'the sending tool of the SEND TOOLS entry, by the lines of the channel README', lines: [...lines, 'NEXT  step 14  send'] }
  return { step: next.step, word: next.word, line: next.line, lines }
}

export const WORDS = ['pin', 'setup', 'doctor', 'test', 'approve', 'render', 'check', 'status']
export const USAGE = 'The lines of this tool: pin --expect <the 40 characters of the pin> | setup | doctor | test [--relay <channel clone>] | approve render --relay <channel clone> | render --relay <channel clone> | check [--relay <channel clone>] | approve send --relay <channel clone> | status'
const SWITCHES = { pin: ['--expect'], test: ['--relay'], approve: ['--relay'], render: ['--relay'], check: ['--relay'] }

/**
 * The words after `node tools/handoff.mjs`. A word or a switch the tool does not know is refused by name.
 * @param {string[]} argv
 * @returns {{ word: string, what: string | null, relay: string | null, expect: string | null, worker: boolean } | { problem: string }}
 */
export function filmArgs(argv) {
  const fail = (why) => ({ problem: `${why}. ${USAGE}. It was given "${argv.join(' ')}"` })
  const word = argv[0]
  if (!word) return fail('no word was given')
  if (!WORDS.includes(word)) return fail(`${word} is no word of this tool`)
  const rest = argv.slice(1).filter((a) => a !== '--worker')
  const worker = rest.length !== argv.length - 1
  const out = { word, what: /** @type {string | null} */ (null), relay: /** @type {string | null} */ (null), expect: /** @type {string | null} */ (null), worker }
  let i = 0
  if (word === 'approve') {
    if (rest[0] !== 'render' && rest[0] !== 'send') return fail('approve is followed by render or send')
    out.what = rest[0]
    i = 1
  }
  const known = SWITCHES[word] ?? []
  for (; i < rest.length; i += 2) {
    const name = rest[i]
    const value = rest[i + 1]
    if (!known.includes(name)) return fail(`${word} does not know ${name}`)
    if (value === undefined || value.startsWith('--')) return fail(`${name} is followed by its value`)
    if ((name === '--expect' ? out.expect : out.relay) !== null) return fail(`${name} was given twice`)
    if (name === '--expect') out.expect = value
    else out.relay = value
  }
  if (word === 'pin' && !out.expect) return fail('pin is followed by --expect and the 40 characters of the pin')
  if ((word === 'approve' || word === 'render') && !out.relay && !worker) return fail(`${word} is followed by --relay and the folder of the channel clone`)
  return out
}
