// The rules of the render at 3840 x 2160, with nothing that reads the machine: the film's marks, the check of the pin,
// the chunks, the rate, who approves a step, the forecast, the record of the files and the step the records stand at.
import { rel, readJson } from './paths.mjs'

export const MARKS_FILE = rel('render', 'film', 'MARKS.json')
export const REFS_DIR = rel('render', 'film', 'refs')
export const PACK_DIR = rel('render', 'film', 'opening')
export const HEX40 = /^[0-9a-f]{40}$/
export const HEX64 = /^[0-9a-f]{64}$/
export const RATES = [50, 65, 80]
export const FLOOR_DB = 36
// the small pictures of the tool's own tests are encoded at the preview's rate, far under the film's
export const FLOOR_SMALL_DB = 20
export const RATE_WANTS_DB = 37
export const CHUNK = 30
export const CHUNK_SECONDS = 240
export const CHUNK_MOST = 240
export const ENTRY_MINUTES = 30
export const REF_FRAMES = [0, 500, 1098, 1500, 1728, 2268, 2800, 2952, 3300, 3744, 4200, 4607]
// two stretches are drawn and encoded: the first landing, across a cut, and the pictures around frame 3317, the
// weakest picture of the delivered finals against its source (38.97 dB at 1920 x 1080 and 20 Mbit/s, by their records)
export const TEST_STRETCHES = [{ first: 1092, last: 1211 }, { first: 3288, last: 3347 }]
export const TEST_STRETCHES_SMALL = [{ first: 1146, last: 1157 }, { first: 3312, last: 3323 }]
export const REF_FLOOR_DB = 30
export const REF_FLOOR_SMALL_DB = 22
/** The sheets of the short test: their count and their names are the same at every run. */
export const TEST_SHEETS = 3
export const testSheetName = (n) => `test-sheet-${n}.jpg`
export const GLOBES_MORE = 5
export const DRAW_SILENT_SECONDS = 1800
export const ENCODE_SILENT_SECONDS = 5400
export const OPENING_SECONDS_A_PICTURE = 2
export const JOIN_SECONDS = 900
export const OPENING_SILENT_SECONDS = 10800
export const CHANNEL_SECONDS = 300
export const CHANNEL_ASK_SECONDS = 20
export const CHANNEL_SECONDS_MOST = 900
/** The seconds between two readings of the channel: 300, and 300 more for each reading in a row that GitHub did not answer, 900 at the most. */
export const channelPause = (unanswered = 0) => Math.min(CHANNEL_SECONDS * (1 + Math.max(0, unanswered)), CHANNEL_SECONDS_MOST)
/** Whether the channel is read now, `since` seconds after the last reading. At a border of the work it is read at once, but not while GitHub gives no answer: then a border waits for the pause as well. */
export const channelDue = ({ since, unanswered = 0, border = false }) => (border && unanswered === 0) || since >= channelPause(unanswered)
// the weakest pictures of the delivered finals against their sources, by the records of their pieces (38.97, 39.51 and
// 39.66 dB at 1920 x 1080 and 20 Mbit/s): the pieces that hold them are made first, and their pictures are kept until
// all of them hold the floor, so that a higher rate, where one is needed, costs an encode and no drawing
export const WEAK_FRAMES = [3317, 2321, 1344]
export const PNG_BYTES = 13e6
export const PIECE_MOST = 720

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

/**
 * The chunks of the cut in order: none crosses the border of a piece, so a piece is whole when its last chunk ends.
 * `size` is a count for every piece, or what gives the count for one piece.
 * @param {{ first: number, last: number }[]} spans
 * @param {number | ((span: { first: number, last: number }, piece: number) => number)} size
 */
export function chunkPlan(spans, size = CHUNK) {
  const out = []
  spans.forEach((span, piece) => {
    const n = Math.max(1, Math.floor(typeof size === 'function' ? size(span, piece) : size))
    for (let first = span.first; first <= span.last; first += n) out.push({ piece, first, last: Math.min(span.last, first + n - 1), ends: first + n > span.last })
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
 * `line` gives the whole line of a word of the tool, as the caller's machine runs it.
 * @param {{ what: string, verdict: { state?: string, builderLast?: number | null, time?: string } | null, stop: { n: number } | null, answer: number | null, line: (word: string) => string }} given
 */
export function approval({ what, verdict, stop, answer, line }) {
  const n = NAMES[what]
  if (!n) return { ok: false, by: null, entry: null, why: `approve takes render or send, not ${what}` }
  if (!verdict?.state) return { ok: false, by: null, entry: null, why: `there is no record of the ${n[0]} (${n[2]}). Run this line first: ${line(n[1])}` }
  if (stop) return { ok: false, by: null, entry: stop.n, why: `BUILDER ${stop.n} says STOP for ${what}, and no later Builder entry says GO ${what}: write an entry and wait` }
  if (verdict.state === 'PASS') return { ok: true, by: 'kickoff', entry: null, why: `the ${n[0]} passed, and the kickoff is the owner's word for the whole job` }
  if (answer !== null && answer !== undefined) return { ok: true, by: 'builder', entry: answer, why: `the ${n[0]} did not pass, and BUILDER ${answer} says GO ${what} after it` }
  if (verdict.builderLast === null || verdict.builderLast === undefined) return { ok: false, by: null, entry: null, why: `the ${n[0]} did not pass and was run without --relay, so no Builder entry can be held against it. Run this line: ${line(n[1])}` }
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

export const ENCODE_LANES = 2
export const SPANS_ON_DRIVE = ENCODE_LANES + 1

/**
 * The seconds a picture of a take costs: the take's own measure where the render has one, else the short test's measure
 * of its kind, else the single picture's. What the short test said is brought to this render's pace by `scale`.
 */
export function paceOf(take, pace) {
  const own = pace.byTake?.[take.id]
  if (own > 0) return own
  const scale = pace.scale > 0 ? pace.scale : 1
  if (take.kind === 'globes' && pace.globes?.[take.id] > 0) return pace.globes[take.id] * scale
  if (pace.byKind?.[take.kind] > 0) return pace.byKind[take.kind] * scale
  return (Number(pace.single) || 0) * scale
}

/** This render's pace against the short test's, over the takes the render has measured itself: 1 where the two agree. */
export function paceScale(takes, pace) {
  let own = 0
  let said = 0
  for (const t of takes) {
    const o = pace.byTake?.[t.id]
    const s = paceOf(t, { single: pace.single, byKind: pace.byKind, globes: pace.globes })
    if (o > 0 && s > 0) {
      own += o
      said += s
    }
  }
  return said > 0 ? own / said : 1
}

/**
 * When the render ends: the pictures are drawn in one lane and encoded in two beside it, so the longer of the two decides.
 * `drawMoreSeconds` is what the draw lane spends beside its pictures: the start of the browser for every chunk.
 * @param {{ takes: { id: string, kind: string, first: number, last: number }[], drawn?: (frame: number) => boolean, pace: { single: number, byTake?: Record<string, number>, byKind?: Record<string, number>, globes?: Record<string, number> }, encodePictures?: number, encodeSecondsPerPicture?: number, drawMoreSeconds?: number, moreSeconds?: number, now?: number }} given
 */
export function forecast({ takes, drawn = () => false, pace, encodePictures = 0, encodeSecondsPerPicture = 0, drawMoreSeconds = 0, moreSeconds = 0, now = Date.now() }) {
  let draw = Math.max(0, drawMoreSeconds)
  let left = 0
  for (const t of takes) {
    const each = paceOf(t, pace)
    for (let i = t.first; i <= t.last; i++) {
      if (drawn(i)) continue
      left++
      draw += each
    }
  }
  const encode = (Math.max(0, encodePictures) * (Number(encodeSecondsPerPicture) || 0)) / ENCODE_LANES
  const seconds = Math.round(Math.max(draw, encode) + moreSeconds)
  return { left, drawSeconds: Math.round(draw), encodeSeconds: Math.round(encode), seconds, hours: Math.round(seconds / 360) / 10, endsAt: new Date(now + seconds * 1000) }
}

/** What the render holds on the drive at its fullest: the pictures of three pieces (one drawn, two waiting for their encode), every piece with its two witness pictures, and both films. */
export function roomNeed({ pngBytes, pieceMost, rate, marks, pieces = 23 }) {
  const film = (pictures) => ((rate * 1e6 + 320e3) / 8) * (pictures / marks.fps)
  const pictures = SPANS_ON_DRIVE * pieceMost * pngBytes
  const witnesses = 2 * pieces * pngBytes
  const made = film(marks.cut.pictures + marks.opening.pictures)
  const films = film(marks.films['with-prompt'].pictures) + film(marks.films['without-prompt'].pictures)
  return { pictures, witnesses, pieces: made, films, all: Math.round((pictures + witnesses + made + films) * 1.1) }
}

export const expectedBytes = (marks, key, rate = RATES[0]) => Math.round(((rate * 1e6 + 320e3) / 8) * (marks.films[key].pictures / marks.fps))

/**
 * The Builder entries that a step has read, counted from the first with no gap. An entry counts when a whole entry of
 * the PC names it or a later one in its first words, After BUILDER N., or when the tool has acted on a control line
 * of it: the RENDER PIN that the check of the pin passed on, the STOP that stands last, the GO render after that
 * STOP, and a GO render that answered a verdict. An entry that only lies in the clone ends the count.
 * @param {{ builder: { last: number, entries: { n: number, controls: { kind: string, role?: string, sha?: string }[] }[], stop: { n: number, index: number } | null, go: Record<string, { n: number, index: number }> }, pc?: { body: string }[], pin?: string | null, answered?: (number | null | undefined)[] }} given
 */
export function builderRead({ builder, pc = [], pin = null, answered = [] }) {
  let named = 0
  for (const e of pc) {
    const n = Number(/^After BUILDER (\d+)\./.exec(String(e.body ?? ''))?.[1])
    if (Number.isInteger(n) && n > named) named = n
  }
  const acted = new Set(answered.filter((n) => Number.isInteger(n)))
  const pinned = pin ? builder.entries.find((e) => e.controls.some((c) => c.kind === 'commit' && c.role === 'render' && c.sha === pin)) : null
  if (pinned) acted.add(pinned.n)
  if (builder.stop) {
    acted.add(builder.stop.n)
    const go = Object.hasOwn(builder.go, 'render') ? builder.go.render : null
    if (go && go.index > builder.stop.index) acted.add(go.n)
  }
  let n = Math.min(named, builder.last)
  while (n < builder.last && acted.has(n + 1)) n++
  return n
}

/** How the line of the render names the Builder entries after `told`, up to `last`. */
export const newBuilderWords = (told, last) => (last - told > 1 ? `BUILDER ${told + 1} to ${last} are new in the channel` : `BUILDER ${last} is new in the channel`)

export function progressEntry({ builderN, time, done, total, piecesDone, pieces, secondsPerPicture, ends, state = 'RENDER GOES ON' }) {
  const pace = secondsPerPicture > 0 ? `${Math.round(secondsPerPicture * 10) / 10} s a picture` : 'no picture timed yet'
  return `After BUILDER ${builderN}. ${time}, ${state}. ${done} of ${total} pictures of the cut drawn, ${pace}, ${piecesDone} of ${pieces} pieces encoded and held to the floor. ${ends ? `It expects to end at about ${ends}.` : 'No hour to name yet.'}`
}

/** The record the sending tool reads: the verdict, the pin, both marks and each film with its bytes and its sum. */
export function checkRecord({ pass, pin, engine, planSha256, files, rows = [], time, rate = null, builderLast = null }) {
  const whole = files.length === 2 && files.every((f) => f.name && f.path && f.bytes > 0 && HEX64.test(String(f.sha256)))
  const bound = HEX40.test(String(pin)) && typeof engine === 'string' && engine !== '' && HEX64.test(String(planSha256))
  const verdict = pass && whole && bound ? 'PASS' : 'FAIL'
  return { verdict, state: verdict, pin, engine, planSha256, rate, files: files.map(({ name, path, bytes, sha256 }) => ({ name, path, bytes, sha256 })), rows, builderLast, time }
}

export const SEND_SECTION = 'Step 14. The sending'
/**
 * The step the records stand at, and the line that is next.
 * `line` gives the whole line of the words it is handed, as the caller's machine runs it.
 * @param {{ head: string, pin: any, ended?: Record<string, any>, test?: any, check?: any, approvals?: { render?: any, send?: any }, relay?: string, line: (words: string) => string }} r
 */
export function statusPlan({ head, pin, ended = {}, test = null, check = null, approvals = {}, relay = '<the channel clone>', line }) {
  const here = (r) => r && (!r.head || r.head === head)
  const passed = (word) => here(ended[word]) && ended[word].state === 'PASS'
  const steps = [
    { step: 7, word: 'pin', done: Boolean(pin?.pass && pin.head === head), line: line('pin --expect <the 40 characters of the RENDER PIN entry>') },
    { step: 8, word: 'setup', done: passed('setup'), line: line('setup') },
    { step: 8, word: 'doctor', done: passed('doctor'), line: line('doctor') },
    { step: 9, word: 'test', done: Boolean(here(test) && test.state), line: line(`test --relay ${relay}`) },
    { step: 10, word: 'approve render', done: !approvalStands(approvals.render, test, head), line: line(`approve render --relay ${relay}`) },
    { step: 11, word: 'render', done: passed('render'), line: line(`render --relay ${relay}`) },
    { step: 12, word: 'check', done: Boolean(here(check) && check.state), line: line(`check --relay ${relay}`) },
    { step: 13, word: 'approve send', done: !approvalStands(approvals.send, check, head), line: line(`approve send --relay ${relay}`) },
  ]
  const next = steps.find((s) => !s.done)
  const lines = steps.map((s) => `${s.done ? 'done' : s === next ? 'NEXT' : '    '}  step ${String(s.step).padStart(2)}  ${s.word}`)
  if (!next) return { step: 14, word: 'send', line: `the line of the sending under "${SEND_SECTION}" of RENDER-ON-YOUR-PC.md, with the 40 characters of the pin in it; a line for the sending in the Builder's own entry rules over it`, lines: [...lines, 'NEXT  step 14  send'] }
  return { step: next.step, word: next.word, line: next.line, lines }
}

export const WORDS = ['pin', 'setup', 'doctor', 'test', 'approve', 'render', 'check', 'status']
/** The words of a call with the folder after --relay made whole: the work in the background and every line the tool names stand in other folders. */
export const wholeArgs = (args, whole) => args.map((a, i) => (args[i - 1] === '--relay' && !a.startsWith('--') ? whole(a) : a))
export const USAGE = 'The lines of this tool: pin --expect <the 40 characters of the pin> | setup | doctor | test [--relay <channel clone>] | approve render --relay <channel clone> | render --relay <channel clone> | check [--relay <channel clone>] | approve send --relay <channel clone> | status'
const SWITCHES = { pin: ['--expect'], test: ['--relay'], approve: ['--relay'], render: ['--relay'], check: ['--relay'] }

/**
 * The words after the file of the tool. A word or a switch the tool does not know is refused by name.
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
