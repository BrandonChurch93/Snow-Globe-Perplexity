// The words of the render at 3840 x 2160: pin, test, approve, render and check. tools/handoff.mjs calls them;
// tools/lib/handoff-film.mjs holds their rules. Every picture is drawn by tools/animatic.mjs and every film is encoded,
// joined and proven by tools/final.mjs, both as they stand at the pin.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { rel, readJson, writeJson } from './paths.mjs'
import { engineHash } from './hashes.mjs'
import * as L from './handoff.mjs'
import * as X from './handoff-machine.mjs'
import * as W from './handoff-work.mjs'
import * as F from './handoff-film.mjs'
import * as R from './relay.mjs'
import { CARD_ENV, browserTemp, stopVerifiedTree } from './handoff-processes.mjs'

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

/** The GO render entries that answered a verdict on this head: the yes of a failed short test, and the lift of a render that was held. */
export function builderAnswers(ctx, state, head) {
  const yes = readOr(record(ctx, 'approve-render.json'))
  const hold = readOr(record(ctx, 'render-hold.json'))
  return [yes?.head === head ? yes.entry : null, hold?.head === head ? R.answered(state, 'render', hold.builderLast) : null]
}

/** The last Builder entry that a step has read, by the two logs as they stand in the clone (F.builderRead). */
export function builderRead(b, pin, answered = []) {
  let pc = []
  try {
    pc = R.parseLog(fs.readFileSync(path.join(b.clone, 'relay', 'from-pc.md'), 'utf8'), 'pc').entries.filter((e) => e.inOrder)
  } catch {}
  return F.builderRead({ builder: b.state, pc, pin, answered })
}

/** One short question to GitHub before the channel is read: '' when it answers, else what went wrong. */
export function channelAnswers(clone, { git = R.git, seconds = F.CHANNEL_ASK_SECONDS } = {}) {
  const r = git(clone, ['ls-remote', '--quiet', '--heads', 'origin'], { timeout: seconds * 1000 })
  return r.code === 0 ? '' : firstLine(String(r.err ?? '').trim() || String(r.out ?? '').trim() || `git ended with the code ${r.code}`)
}

/**
 * When the render's worker reads the channel. Each call gives '' when it is not time, 'read', or 'silent' when GitHub
 * gave no answer to the one short question: then nothing more is asked this time, and the pause grows.
 * @param {{ asks: () => string, note?: (line: string) => void, now?: () => number }} with
 */
export function channelGate({ asks, note = () => {}, now = Date.now }) {
  let last = now()
  let unanswered = 0
  return (border = false) => {
    if (!F.channelDue({ since: (now() - last) / 1000, unanswered, border })) return ''
    last = now()
    let silent
    try {
      silent = asks()
    } catch (e) {
      silent = firstLine(e)
    }
    if (!silent) {
      unanswered = 0
      return 'read'
    }
    unanswered += 1
    note(`GitHub gave no answer this time (${silent}). Nothing more is asked now, the channel is read again in ${F.channelPause(unanswered) / 60} minutes, and the render goes on`)
    return 'silent'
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
  if (!kept?.pass) return { why: `no check of the pin has passed in this checkout. Run this line first: ${X.toolLine('pin --expect <the 40 characters of the RENDER PIN entry>')}`, ...now, pin: '' }
  const v = F.pinVerdict({ expect: kept.expect, ...now })
  return { why: v.pass ? '' : `the check of the pin does not pass now: ${v.sentence}`, ...now, pin: kept.expect }
}

// ---------------------------------------------------------------------------------------------------------------------
// approve: the yes for the render and for the sending is the kickoff, or a Builder entry

/** A line of the tool that names the channel clone, whole. */
const relayLine = (words, clone) => X.toolLine(`${words} --relay ${L.lineWord(clone)}`)

export async function approve(ctx, { checkout = readCheckout, builder = builderNow } = {}) {
  const a = argsOf(ctx)
  const what = String(a.what)
  const now = checkout()
  const b = builder(a.relay)
  if (b.problem) return { pass: false, refused: true, why: b.problem }
  const kept = readOr(record(ctx, what === 'render' ? 'test.json' : 'check.json'))
  if (kept?.state && kept.head && kept.head !== now.head) return { pass: false, refused: true, why: `the record of the ${what === 'render' ? 'short test' : 'check of the files'} was made on ${kept.head} and the head is ${now.head}. Run this line again: ${relayLine(what === 'render' ? 'test' : 'check', b.clone)}` }
  const got = F.approval({ what, verdict: kept, stop: R.stoppedFor(b.state, what), answer: kept?.builderLast === null || kept?.builderLast === undefined ? null : R.answered(b.state, what, kept.builderLast), line: (word) => relayLine(word, b.clone) })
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
  if (not) return `${not}. Run this line first: ${relayLine(`approve ${what}`, b.clone)}`
  const stop = R.stoppedFor(b.state, what)
  return stop ? `BUILDER ${stop.n} says STOP for ${what}, and no later Builder entry says GO ${what}: write an entry and wait` : ''
}

// ---------------------------------------------------------------------------------------------------------------------
// what test, render and check share

const pad6 = (i) => String(i).padStart(6, '0')
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0)
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d
const dB = (x) => (x === Infinity ? 'identical' : `${Number(x).toFixed(2)} dB`)
const firstLine = (e) => String(e?.message ?? e).split('\n')[0]
const DRAW_LINE = /^pass \d+ of \d+, frame (\d+) \((\d+) of (\d+)\): ([\d.]+) s,/
const PIECE_RECORD = /^(piece|opening)-(\d{6})-(\d{6})\.[a-z0-9]+\.json$/
const floorOf = (mode) => (mode.small ? F.FLOOR_SMALL_DB : F.FLOOR_DB)
const takeAt = (takes, frame) => takes.find((t) => frame >= t.first && frame <= t.last)
const planPath = (marks) => rel(...String(marks.planFile).split('/'))
const frameFile = (dir, i) => path.join(dir, `frame-${pad6(i)}.png`)
export const filmName = (marks, key, mode) => (mode.small ? marks.films[key].name.replace(`${marks.width}x${marks.height}`, `${mode.format.width}x${mode.format.height} (tool test)`) : marks.films[key].name)

/** The pictures of a folder that are drawn and recorded, each with the seconds it took. */
export function framesThere(dir, first, last) {
  const out = new Map()
  const kept = readOr(path.join(dir, 'frames.json'))
  if (!kept?.frames) return out
  for (let i = first; i <= last; i++) if (kept.frames[i] && fs.existsSync(frameFile(dir, i))) out.set(i, Number(kept.frames[i].seconds) || 0)
  return out
}

/** The film's draw tool refuses a folder another engine, plan, size or browser drew into: such a folder is removed here. */
function freshFolder(ctx, dir, { marks, mode, browser }) {
  const kept = readOr(path.join(dir, 'frames.json'))
  if (!kept) return
  if (kept.engineHash === marks.engine && kept.planSha256 === marks.planSha256 && kept.tier === mode.tier && kept.format === mode.format.id && String(kept.browser ?? '').endsWith(` ${browser}`)) return
  ctx.say(`${W.short(dir)} holds pictures of another engine, plan, size or browser (${kept.browser}): it is removed, and its pictures are drawn again`)
  fs.rmSync(dir, { recursive: true, force: true })
}

/** The records of the pieces in a folder. */
function piecesIn(dir) {
  let names = []
  try {
    names = fs.readdirSync(dir)
  } catch {}
  return names
    .filter((n) => PIECE_RECORD.test(n))
    .map((n) => ({ file: path.join(dir, n.slice(0, -5)), ...readOr(path.join(dir, n), {}) }))
    .filter((r) => r.psnr && Number.isInteger(r.first) && Number.isInteger(r.last))
    .sort((a, b) => a.first - b.first)
}

/** What must stand before anything is drawn: the pin, the build for the finals' engine and a passed doctor on this head. */
function standing(ctx, { checkout = readCheckout, builder = builderNow } = {}) {
  if (ctx.T.standInDraw && !ctx.T.small) return { refuse: "the stand in of the draw tool is a switch of the tool's own tests at their small size alone: no film is made of its pictures" }
  const a = argsOf(ctx)
  const stand = pinStands(ctx, { checkout })
  if (stand.why) return { refuse: stand.why }
  const marks = stand.marks
  const built = readOr(rel('dist', 'build.json'))
  if (built?.engineHash !== marks.engine) return { refuse: `the build is not made for the engine of the finals (${marks.engine}). Run this line first: ${X.toolLine('setup')}` }
  const doctor = readOr(record(ctx, 'ended.json'))?.doctor
  if (!(doctor?.state === 'PASS' && (!doctor.head || doctor.head === stand.head))) return { refuse: `the doctor has not passed on this head. Run this line first: ${X.toolLine('doctor')}` }
  let b = null
  if (a.relay) {
    b = builder(a.relay)
    if (b.problem) return { refuse: b.problem }
  }
  return { a, stand, marks, b }
}

/** The machine made ready for pictures: the tools on the path, Chrome's switches, the machine kept awake, and what draws. */
async function machineReady(ctx, mode) {
  X.readTools()
  const switches = W.setChromeSwitches(ctx)
  // the child that keeps the machine awake has its temp folder in the clone, beside Chrome's
  const awake = await X.keepAwake(process.pid, { temp: path.join(browserTemp(ctx.H, 'win32'), 'awake') })
  let seen
  try {
    seen = await W.readRenderer(mode)
  } catch (e) {
    awake.stop()
    return { why: `Chrome could not be started to read what draws: ${firstLine(e)}` }
  }
  let cards = []
  try {
    cards = X.readMachine().cards
  } catch {}
  const verdict = L.drawVerdict({ renderer: seen.renderer, cards, allowSoftware: ctx.T.software })
  ctx.say(`browser    ${mode.local ? 'Google Chrome' : "the pinned browser of the tool's own tests"} ${seen.browser}, with ${switches.join(' ')}`)
  ctx.say(`draws on   ${seen.renderer}`)
  if (!verdict.ok) {
    awake.stop()
    return { why: verdict.why }
  }
  if (verdict.software) ctx.say(`NOTE       ${verdict.why}`)
  return { why: '', switches, awake, browser: seen.browser, renderer: seen.renderer, cards, verdict }
}

/** The film's own draw tool, for the pictures first to last of the cut, into a folder. */
function drawChild(ctx, { marks, mode, dir, first, last, onPicture = null, onStart = null }) {
  const args = ['--plan', planPath(marks), '--format', mode.format.id, '--tier', mode.tier, '--step', '1', '--coarse', '1', '--join', 'no', '--first', String(first), '--last', String(last), '--frames', dir]
  const heard = (l) => {
    const m = DRAW_LINE.exec(l)
    if (m) onPicture?.(Number(m[1]), Number(m[4]))
  }
  return W.runTool(ctx, ctx.T.standInDraw ? 'lib/handoff-stand-in-draw.mjs' : 'animatic.mjs', args, heard, { silent: F.DRAW_SILENT_SECONDS, onStart })
}

/** The film's own encoder at the rate of this render, for the pieces of the pictures first to last. */
function encodeChild(ctx, { marks, mode, rate, dir, first, last, out = null, onStart = null }) {
  const args = ['--rate', String(rate), '--piece', '--plan', planPath(marks), '--fps', String(mode.fps), '--format', mode.format.id, '--tier', mode.tier, '--frames', dir, '--first', String(first), '--last', String(last), '--floor', String(floorOf(mode)), ...(out ? ['--out', out] : [])]
  return W.runTool(ctx, 'lib/handoff-run.mjs', args, null, { silent: F.ENCODE_SILENT_SECONDS, onStart })
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * Raw pixels, held against their size before anything reads them: the count of bytes must be width x height x
 * channels. What reads raw pixels takes a buffer that is longer than it was told without a word and gives a damaged
 * picture with the right size, so every place of this file that reads or composes raw pixels asks here first.
 * @template {{ length: number }} T
 * @param {T} data
 * @param {number} width
 * @param {number} height
 * @param {number} channels
 * @param {string} what the name of the picture, for the one line of the error
 * @returns {T} the same bytes
 */
export function rawPixels(data, width, height, channels, what) {
  for (const [name, n] of /** @type {[string, number][]} */ ([['width', width], ['height', height], ['count of channels', channels]])) {
    if (!Number.isInteger(n) || n < 1) throw new Error(`${what}: its ${name} is ${n}, and that is no count`)
  }
  const want = width * height * channels
  const bytes = data?.length
  if (bytes !== want) throw new Error(`${what}: ${bytes ?? 'no'} bytes of raw pixels, and ${width} x ${height} with ${channels} channels are ${want}`)
  return data
}

/**
 * What a pipeline of sharp gives as raw pixels of 3 channels at one size. The size and the channels are read from
 * what came out and are not taken on trust: what composes gives 4 channels where the picture it began with had 3.
 */
async function rgbOut(pipeline, width, height, what) {
  const { data, info } = await pipeline.removeAlpha().raw().toBuffer({ resolveWithObject: true })
  if (info.width !== width || info.height !== height || info.channels !== 3) throw new Error(`${what}: it came out as ${info.width} x ${info.height} with ${info.channels} channels, and ${width} x ${height} with 3 channels were wanted`)
  return rawPixels(data, width, height, 3, what)
}

/**
 * One sheet of the short test as raw pixels: for each of its reference pictures the reference beside what this
 * machine drew, at `scale` of the tiles' full size of 960 x 540.
 * @param {{ label: string, pairs: { ref: Buffer, here: Buffer, w: number, h: number, label: string }[] }[]} items
 */
async function sheetPicture(sharp, items, title, scale) {
  const TW = Math.round(960 * scale)
  const TH = Math.round(540 * scale)
  const PAD = 12
  const BAR = Math.max(22, Math.round(44 * scale))
  const width = PAD * 3 + TW * 2
  const parts = []
  let y = PAD
  const text = (label, top, size = 24) => parts.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width - PAD * 2}" height="${BAR}"><text x="0" y="${Math.round(BAR * 0.68)}" font-family="Arial, Helvetica, sans-serif" font-size="${Math.max(11, Math.round(size * scale))}" fill="#f2f2f2">${esc(label)}</text></svg>`), left: PAD, top })
  text(title, y, 28)
  y += BAR
  text(items.length ? 'left: the reference          right: what this machine drew' : 'no reference picture of this sheet was drawn and read back', y, 20)
  y += BAR
  const tile = async (rgb, w, h, what) => {
    rawPixels(rgb, w, h, 3, what)
    return w === TW && h === TH ? rgb : rgbOut(sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).resize(TW, TH, { fit: 'contain', background: '#101010' }), TW, TH, what)
  }
  for (const it of items) {
    text(it.label, y)
    y += BAR
    for (const pair of it.pairs) {
      parts.push({ input: await tile(pair.ref, pair.w, pair.h, `the reference of ${it.label} (${pair.label})`), raw: { width: TW, height: TH, channels: 3 }, left: PAD, top: y })
      parts.push({ input: await tile(pair.here, pair.w, pair.h, `what was drawn here of ${it.label} (${pair.label})`), raw: { width: TW, height: TH, channels: 3 }, left: PAD * 2 + TW, top: y })
      y += TH
      text(pair.label, y, 18)
      y += Math.round(BAR * 0.8)
    }
    y += PAD
  }
  const height = y + PAD
  // what composes gives 4 channels, so the 3 of the sheet are asked for and read from what came out
  return { data: await rgbOut(sharp({ create: { width, height, channels: 3, background: '#101010' } }).composite(parts), width, height, `the sheet ${title}`), width, height }
}

const SHEET_QUALITIES = [82, 74, 66, 58, 50, 42, 34]
const SHEET_SCALES = [1, 0.75, 0.5]
/**
 * The sheets of the short test: F.TEST_SHEETS files, each with an equal share of the reference pictures in the order
 * of the film. Each is made to fit into an entry of the channel: by the quality of the JPEG first, by smaller tiles
 * after that. The names and the count are the same at every run, so that one line of the guide sends them.
 * @param {{ label: string, pairs: { ref: Buffer, here: Buffer, w: number, h: number, label: string }[] }[]} items
 * @returns {Promise<{ file: string, bytes: number, width: number, height: number, quality: number, scale: number, pictures: number }[]>}
 */
export async function testSheets(items, dir, title, most = R.MAX_FILE_BYTES) {
  const sharp = (await import('sharp')).default
  fs.mkdirSync(dir, { recursive: true })
  const share = Math.ceil(items.length / F.TEST_SHEETS)
  const out = []
  for (let n = 0; n < F.TEST_SHEETS; n++) {
    const file = path.join(dir, F.testSheetName(n + 1))
    const mine = items.slice(n * share, (n + 1) * share)
    let made = null
    for (const scale of SHEET_SCALES) {
      const whole = await sheetPicture(sharp, mine, `${title}, sheet ${n + 1} of ${F.TEST_SHEETS}`, scale)
      for (const quality of SHEET_QUALITIES) {
        await sharp(rawPixels(whole.data, whole.width, whole.height, 3, `the sheet ${path.basename(file)}`), { raw: { width: whole.width, height: whole.height, channels: 3 } }).jpeg({ quality, chromaSubsampling: '4:2:0', mozjpeg: true }).toFile(file)
        made = { file, bytes: fs.statSync(file).size, width: whole.width, height: whole.height, quality, scale, pictures: mine.length }
        if (made.bytes <= most) break
      }
      if (made.bytes <= most) break
    }
    out.push(made)
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------------
// test: the reference pictures of the finals drawn here and held against the committed ones, two stretches drawn,
// encoded and held to the floor, the pace, the forecast, the room and the sheets for the Builder's eye

async function rgbOf(sharp, file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

export async function shortTest(ctx, { checkout = readCheckout, builder = builderNow } = {}) {
  if (ctx.T.standInDraw) return { pass: false, refused: true, why: "the short test holds what the film's own draw tool draws on this machine against the finals: it does not run with the stand in of the tool's own tests" }
  const s = standing(ctx, { checkout, builder })
  if (s.refuse) return { pass: false, refused: true, why: s.refuse }
  const { marks, stand, b } = s
  const mode = W.modeOf(ctx, marks)
  const small = mode.small
  const size = `${mode.format.width} x ${mode.format.height}`
  const rows = []
  const look = []
  const row = (check, found, wanted, pass) => rows.push({ check, found, wanted, pass })
  const fail = (check, found, wanted, why) => rows.push({ check, found, wanted, pass: false, why })
  const out = { pass: false, why: '', rows, look, state: 'FAIL', time: '', head: stand.head, pin: stand.pin, builderLast: b ? b.state.last : null, small, rate: null, secondsPerPicture: null, pace: null, encodeSecondsPerPicture: null, pngBytes: null, renderer: '', browser: '', refs: [], weakest: null, forecast: null, where: [] }
  const T = path.join(ctx.H, 'test')
  let awake = null
  let card = null
  const done = (why) => {
    awake?.stop()
    try {
      card?.stop()
    } catch {}
    ctx.heartbeat = null
    ctx.heartbeatLine = null
    fs.rmSync(path.join(T, 'open.json'), { force: true })
    out.pass = rows.every((r) => r.pass !== false)
    out.state = out.pass ? 'PASS' : 'FAIL'
    out.why = out.pass ? why : rows.filter((r) => r.pass === false).map((r) => r.why ?? `${r.check}: ${r.found}`).join('. ')
    out.time = new Date().toISOString()
    return out
  }
  ctx.say(`the short test at ${size}, tier ${mode.tier}${small ? " (the small size of the tool's own tests: no film is made this way)" : ''}`)

  const ready = await machineReady(ctx, mode)
  if (ready.why) {
    fail('what draws', ready.why, 'the graphics card of this machine', ready.why)
    return done('')
  }
  awake = ready.awake
  out.renderer = ready.renderer
  out.browser = ready.browser
  if (ready.verdict.look) look.push(ready.verdict.look)
  const wanted = L.wantedCard(ready.cards)
  row('what draws', `${ready.renderer}, Chrome ${ready.browser}`, wanted ? `the ${wanted.vendor} card (${wanted.name})` : 'a graphics card, not software', ready.verdict.software ? null : true)

  const sharp = (await import('sharp')).default
  const D = await import('./drawn.mjs')
  const list = await D.planCut(D.readPlan(planPath(marks)).plan)
  const refs = readOr(path.join(F.REFS_DIR, 'refs.json'))
  if (!refs?.frames?.length) {
    fail('the references', 'render/film/refs/refs.json is not there or is not whole', `${F.REF_FRAMES.length} reference pictures of the finals`, 'the reference pictures of the finals are not in this checkout (render/film/refs): the checkout is damaged or not at the pin')
    return done('')
  }

  // the folder of the test is carried on after a stop and made anew after a verdict
  const open = readOr(path.join(T, 'open.json'))
  if (!(open?.head === stand.head && open.browser === ready.browser && open.format === mode.format.id)) fs.rmSync(T, { recursive: true, force: true })
  fs.mkdirSync(T, { recursive: true })
  writeJson(path.join(T, 'open.json'), { head: stand.head, browser: ready.browser, format: mode.format.id, time: new Date().toISOString() })
  const refsDir = path.join(T, 'refs-frames')
  const stretchDir = path.join(T, 'stretch-frames')
  const stretches = small ? F.TEST_STRETCHES_SMALL : F.TEST_STRETCHES
  const globesMore = small ? 1 : F.GLOBES_MORE
  const beat = { done: 0, total: 0, phase: 'the reference pictures', pace: 0 }
  const moreOf = (frame) => {
    const take = takeAt(list.takes, frame)
    return take.kind === 'globes' && frame + globesMore <= take.last ? globesMore : 0
  }
  beat.total = F.REF_FRAMES.reduce((n, f) => n + 1 + moreOf(f), 0) + stretches.reduce((n, st) => n + st.last - st.first + 1, 0)
  ctx.heartbeatLine = () => L.heartbeatLine({ done: beat.done, total: beat.total, secondsAFrame: beat.pace, leftSeconds: beat.pace * (beat.total - beat.done), phase: beat.phase })
  ctx.heartbeat = () => ({ framesDone: beat.done, line: ctx.heartbeatLine() })

  let failures = 0
  /** Draws the pictures first to last into a folder; what is there already is not drawn again. One failure is tried again, a second one ends the test. */
  const draw = async (dir, first, last) => {
    const count = last - first + 1
    const before = framesThere(dir, first, last)
    beat.done += before.size
    if (before.size === count) return { ok: true, got: before, r: null, start: null }
    for (;;) {
      let drew = 0
      const r = await drawChild(ctx, {
        marks,
        mode,
        dir,
        first,
        last,
        onPicture: (_, seconds) => {
          drew += seconds
          beat.done++
          beat.pace = seconds
        },
      })
      const got = framesThere(dir, first, last)
      if (r.code === 0 && got.size === count) return { ok: true, got, r, start: before.size ? null : Math.max(0, r.seconds - drew) }
      failures++
      ctx.say(`the draw tool ended with code ${r.code} on the pictures ${first} to ${last}: ${W.whyOf(r)}`)
      if (failures >= 2) return { ok: false, got, r, start: null }
      ctx.say('it is tried once more')
    }
  }

  // 1. the reference pictures, each in a run of the draw tool of its own
  const refFloor = ctx.T.floorsHigh ? 99 : small ? F.REF_FLOOR_SMALL_DB : F.REF_FLOOR_DB
  if (ctx.T.floorsHigh) look.push(`the test switch floors-high is set: the reference pictures are asked for ${refFloor} dB, which no picture reaches, so the failure below is made by the tool's own test and says nothing about this machine`)
  const globes = {}
  const items = []
  for (const frame of F.REF_FRAMES) {
    const take = takeAt(list.takes, frame)
    const more = moreOf(frame)
    const d = await draw(refsDir, frame, frame + more)
    if (!d.ok) {
      fail(`reference ${frame}`, 'not drawn', "drawn by the film's own draw tool", `the picture ${frame} could not be drawn: ${W.whyOf(d.r)}`)
      return done('')
    }
    if (more) globes[take.id] = round(mean([...d.got].filter(([f]) => f !== frame).map(([, seconds]) => seconds)))
    const ref = refs.frames.find((r) => r.frame === frame)
    const refFile = path.join(F.REFS_DIR, String(ref?.file ?? 'none'))
    if (!ref || !fs.existsSync(refFile) || L.sha256File(refFile) !== ref.sha256) {
      fail(`reference ${frame}`, 'its file is not there or is not the committed one', 'the committed reference picture', `the reference picture of frame ${frame} is not in this checkout as it was committed (render/film/refs): the checkout is damaged or not at the pin`)
      continue
    }
    let here = await rgbOf(sharp, frameFile(refsDir, frame))
    let want = await rgbOf(sharp, refFile)
    const flat = L.pictureProblem(here.data, here.width, here.height)
    if (here.width === want.width * 2 && here.height === want.height * 2) here = L.half(here.data, here.width, here.height)
    else if (want.width === here.width * 2 && want.height === here.height * 2) want = L.half(want.data, want.width, want.height)
    if (here.width !== want.width || here.height !== want.height) {
      fail(`reference ${frame}`, `drawn at a size that is neither the reference's nor twice or half of it (${here.width} x ${here.height} against ${want.width} x ${want.height})`, 'a picture of the size of the film', `the picture ${frame} came back at a size the reference cannot be held against`)
      continue
    }
    const p = L.psnr(here.data, want.data)
    const coarse = L.coarsePsnr(here.data, want.data, here.width, here.height)
    const db = p.psnr === Infinity ? 99 : round(p.psnr)
    out.refs.push({ frame, take: take.id, db, coarseDb: coarse === Infinity ? 99 : round(coarse), maxDiff: p.maxDiff })
    const found = `${dB(p.psnr)} from the reference at half size (${dB(coarse)} by blocks of 8 x 8), take ${take.id}`
    if (flat) fail(`reference ${frame}`, flat, 'a picture that is not flat', `the picture ${frame} came back wrong: ${flat}`)
    else if (db >= refFloor) row(`reference ${frame}`, found, `${refFloor} dB or more`, true)
    else fail(`reference ${frame}`, found, `${refFloor} dB or more`, `the picture ${frame} is ${dB(p.psnr)} from the reference of the finals, under ${refFloor} dB`)
    const pairs = [{ ref: want.data, here: here.data, w: here.width, h: here.height, label: 'the whole picture' }]
    if (here.width >= 1920 && here.height >= 1080) {
      // the quarter of the picture that differs most, at the scale of the reference
      const w = here.width >> 1
      const h = here.height >> 1
      let worst = null
      for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) {
        const box = { x, y, w, h }
        const a = L.crop(here.data, here.width, box)
        const c = L.crop(want.data, want.width, box)
        const q = L.psnr(a, c).psnr
        if (!worst || q < worst.q) worst = { q, a, c, x, y }
      }
      pairs.push({ ref: worst.c, here: worst.a, w, h, label: `the quarter that differs most (from ${worst.x}, ${worst.y} of the half size picture): ${dB(worst.q)}` })
    }
    const tiny = async (rgb, w, h, what) => {
      rawPixels(rgb, w, h, 3, what)
      return w === 960 && h === 540 ? rgb : rgbOut(sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).resize(960, 540, { fit: 'contain', background: '#101010' }), 960, 540, what)
    }
    // a picture that cannot be made small for the sheets is left off them with a line: the verdict is made by the numbers above
    try {
      for (const pair of pairs) {
        pair.ref = await tiny(pair.ref, pair.w, pair.h, `the reference of frame ${frame} (${pair.label})`)
        pair.here = await tiny(pair.here, pair.w, pair.h, `what was drawn here of frame ${frame} (${pair.label})`)
        pair.w = 960
        pair.h = 540
      }
      items.push({ frame, db, label: `frame ${frame}, take ${take.id}: ${dB(p.psnr)} from the reference at half size`, pairs })
    } catch (e) {
      look.push(`frame ${frame} is not on the sheets: ${firstLine(e)}`)
    }
  }

  // 2. two stretches, each in one run of the draw tool, with the card's load read beside them
  beat.phase = 'the stretches'
  card = X.watchCard()
  const byKind = {}
  const all = []
  const starts = []
  const pngSizes = []
  for (const st of stretches) {
    const d = await draw(stretchDir, st.first, st.last)
    if (!d.ok) {
      fail(`pictures ${st.first} to ${st.last}`, 'not drawn', "drawn by the film's own draw tool", `the pictures ${st.first} to ${st.last} could not be drawn: ${W.whyOf(d.r)}`)
      return done('')
    }
    if (d.start !== null) starts.push(d.start)
    for (const [f, seconds] of d.got) {
      pngSizes.push(fs.statSync(frameFile(stretchDir, f)).size)
      // the first picture of a run pays for what the page sets up
      if (f === st.first) continue
      const kind = takeAt(list.takes, f).kind
      ;(byKind[kind] ??= []).push(seconds)
      all.push(seconds)
    }
  }
  const load = card.stop()
  const loadSaid = L.loadVerdict(load, { wantNvidia: wanted?.vendor === 'NVIDIA', found: card.found, why: load.why })
  card = null
  row('card load', loadSaid.text, 'noted: the card is busy while pictures are drawn', null)
  if (loadSaid.look) look.push(loadSaid.look)
  const pace = { single: round(mean(all)), byKind: Object.fromEntries(Object.entries(byKind).map(([k, v]) => [k, round(mean(v))])), globes }
  const startEach = round(mean(starts), 1)
  out.pace = pace
  out.secondsPerPicture = pace.single
  out.pngBytes = Math.round(mean(pngSizes))
  const globesSaid = Object.entries(globes).map(([id, v]) => `${v} s in take ${id}`).join(', ')
  row('the pace', `${pace.single} s a picture over ${all.length} pictures (${Object.entries(pace.byKind).map(([k, v]) => `${k} ${v} s`).join(', ')})${globesSaid ? `; pictures of several globes ${globesSaid}` : ''}; a run of the draw tool starts in ${startEach} s; a picture is ${(out.pngBytes / 1e6).toFixed(1)} MB as a PNG`, 'measured here', null)

  // 3. the stretches encoded as the render encodes, from the first rate up while the weakest picture lies under 37 dB
  beat.phase = 'the encode of the stretches'
  const floor = floorOf(mode)
  const wantPictures = stretches.reduce((n, st) => n + st.last - st.first + 1, 0)
  let rate = F.RATES[0]
  let weakest = null
  let each = 0
  for (;;) {
    const dir = path.join(T, `pieces-${rate}`)
    let seconds = 0
    let last = null
    for (const st of stretches) {
      last = await encodeChild(ctx, { marks, mode, rate, dir: stretchDir, first: st.first, last: st.last, out: dir })
      seconds += last.seconds
    }
    const made = piecesIn(dir)
    const pictures = made.reduce((n, p) => n + p.last - p.first + 1, 0)
    if (pictures !== wantPictures) {
      fail('the encode', `${pictures} of ${wantPictures} pictures encoded at ${small ? "the preview's rate" : `${rate} Mbit/s`}`, 'every picture of the stretches encoded', `the encoder did not make the pieces of the test at ${small ? "the preview's rate" : `${rate} Mbit/s`}: ${W.whyOf(last)}`)
      return done('')
    }
    weakest = made.reduce((w, p) => (!w || p.psnr.leastDb < w.db ? { db: p.psnr.leastDb, frame: p.psnr.leastFrame } : w), null)
    each = round(Math.max(seconds, made.reduce((n, p) => n + (Number(p.encodeSeconds) || 0), 0)) / pictures, 3)
    ctx.say(`at ${small ? "the preview's rate" : `${rate} Mbit/s`} the weakest of ${pictures} pictures is ${weakest.db} dB from its source (frame ${weakest.frame}); ${each} s a picture for the encode`)
    const next = F.rateAfter(rate, weakest.db)
    if (small || !next.again) break
    ctx.say(`that is under ${F.RATE_WANTS_DB} dB: the stretches are encoded again at ${next.rate} Mbit/s`)
    rate = next.rate
  }
  out.rate = rate
  out.expectedBytes = Object.fromEntries(Object.keys(marks.films).map((key) => [key, small ? null : F.expectedBytes(marks, key, rate)]))
  out.weakest = weakest
  out.encodeSecondsPerPicture = each
  const rateSaid = `at ${small ? "the preview's rate" : `${rate} Mbit/s`} the weakest of ${wantPictures} pictures is ${weakest.db} dB from its source (frame ${weakest.frame})`
  if (weakest.db >= floor) row('the encode', rateSaid, `${floor} dB or more for every picture${small ? '' : `; the rate is the first of ${F.RATES.join(', ')} Mbit/s at which the weakest picture is ${F.RATE_WANTS_DB} dB or more`}`, true)
  else fail('the encode', rateSaid, `${floor} dB or more for every picture`, `${rateSaid}, under the floor of ${floor} dB${small ? '' : `, and ${rate} Mbit/s is the highest rate of the render`}`)

  if (!small) row('the size of the films', Object.keys(marks.films).map((key) => `${marks.films[key].name}: about ${(out.expectedBytes[key] / 1e6).toFixed(0)} MB`).join('; '), `worked out from ${rate} Mbit/s for the pictures, 320 kbit/s for the sound and the length of each film`, null)

  // 4. the forecast and the room
  const chunks = list.takes.reduce((n, t) => n + Math.ceil((t.last - t.first + 1) / F.chunkSize(F.paceOf(t, pace))), 0)
  const fc = F.forecast({ takes: list.takes, pace, encodePictures: marks.cut.pictures, encodeSecondsPerPicture: each, drawMoreSeconds: chunks * startEach, moreSeconds: marks.opening.pictures * F.OPENING_SECONDS_A_PICTURE + F.JOIN_SECONDS })
  out.forecast = { seconds: fc.seconds, hours: fc.hours, drawSeconds: fc.drawSeconds, encodeSeconds: fc.encodeSeconds, chunks, startSeconds: startEach, endsAt: fc.endsAt.toISOString() }
  row('the forecast', `about ${L.hoursText(fc.seconds)} for the whole render: ${L.hoursText(fc.drawSeconds)} to draw ${marks.cut.pictures} pictures in ${chunks} chunks, ${L.hoursText(fc.encodeSeconds)} to encode them in ${F.ENCODE_LANES} lanes beside the drawing, then the opening and the two films`, 'a forecast from what was measured here', null)
  const room = W.roomPlan(ctx, mode, marks, { pngBytes: out.pngBytes, rate })
  const free = X.freeBytes(rel())
  const freeSaid = `${L.gb(free).toFixed(1)} GB free on the drive of the clone`
  const roomSaid = `${L.gb(room.left + room.spare).toFixed(1)} GB: the render at its fullest ${L.gb(room.need).toFixed(1)} GB, ${L.gb(room.there).toFixed(1)} GB of it on the drive already, and ${L.gb(room.spare).toFixed(1)} GB to spare`
  if (free >= room.left + room.spare) row('free disk', freeSaid, roomSaid, true)
  else fail('free disk', freeSaid, roomSaid, `${freeSaid}, and the render needs ${L.gb(room.left + room.spare).toFixed(1)} GB at its fullest. Nothing is deleted from here to make room: write an entry with this report and wait for a Builder entry`)

  // 5. the sheets: every reference beside what was drawn here, and of the three weakest the quarter that differs most
  const weak = [...items].sort((a, c) => a.db - c.db).slice(0, 3).map((it) => it.frame)
  for (const it of items) if (!weak.includes(it.frame)) it.pairs.length = 1
  try {
    const sheets = await testSheets(items, T, `Snow Globe Seasons, the short test at ${size} on ${ready.renderer}`.slice(0, 120))
    out.sheets = sheets.map((s) => ({ name: path.basename(s.file), bytes: s.bytes, width: s.width, height: s.height, quality: s.quality, scale: s.scale, pictures: s.pictures }))
    out.where = sheets.map((s, i) => ({ label: `SHEET ${i + 1} OF ${sheets.length}`, path: s.file }))
    for (const s of sheets) ctx.say(`a sheet: ${W.short(s.file)}, ${s.pictures} reference pictures, ${s.width} x ${s.height}, ${(s.bytes / 1e6).toFixed(2)} MB at quality ${s.quality}${s.scale < 1 ? `, its tiles at ${s.scale} of their size` : ''}`)
    for (const s of sheets.filter((x) => x.bytes > R.MAX_FILE_BYTES)) look.push(`the sheet ${path.basename(s.file)} has ${s.bytes} bytes at its smallest and a file of the channel has at most ${R.MAX_FILE_BYTES}: it cannot go into an entry`)
  } catch (e) {
    look.push(`the sheets could not be made: ${firstLine(e)}`)
  }
  const refLeast = out.refs.reduce((w, r) => (!w || r.db < w.db ? r : w), null)
  return done(`the short test passed: ${out.refs.length} reference pictures at ${refFloor} dB or more (the weakest ${refLeast?.db} dB, frame ${refLeast?.frame}), ${all.length + stretches.length} pictures drawn at ${pace.single} s a picture and encoded at ${small ? "the preview's rate" : `${rate} Mbit/s`} with the weakest at ${weakest.db} dB, about ${L.hoursText(fc.seconds)} for the whole render, ${L.gb(free).toFixed(0)} GB free`)
}

// ---------------------------------------------------------------------------------------------------------------------
// render: the cut drawn in chunks and encoded piece by piece beside the drawing, then the opening and the two films.
// A piece is whole when its record holds the floor; its pictures are removed then. What is whole is never made again.

export async function fullRender(ctx, { checkout = readCheckout, builder = builderNow, asks = channelAnswers } = {}) {
  const s = standing(ctx, { checkout, builder })
  if (s.refuse) return { pass: false, refused: true, why: s.refuse }
  const { a, marks, stand } = s
  if (!s.b) return { pass: false, refused: true, why: 'render is followed by --relay and the folder of the channel clone' }
  const not = yesStands(ctx, 'render', stand.head, s.b)
  if (not) return { pass: false, refused: true, why: not }
  const hold = readOr(record(ctx, 'render-hold.json'))
  const answered = builderAnswers(ctx, s.b.state, stand.head)
  if (hold?.head === stand.head) {
    if (R.answered(s.b.state, 'render', hold.builderLast) === null) return { pass: false, refused: true, why: `the render ended at ${hold.time} with this: ${hold.why}. No whole Builder entry after BUILDER ${hold.builderLast} says GO render: write an entry with the report and wait` }
    fs.rmSync(record(ctx, 'render-hold.json'), { force: true })
  }
  const mode = W.modeOf(ctx, marks)
  const small = mode.small
  const floor = floorOf(mode)
  const test = readOr(record(ctx, 'test.json'))
  const raised = readOr(record(ctx, 'render-rate.json'))
  let rate = Math.max(F.RATES.includes(test?.rate) ? test.rate : F.RATES[0], raised?.head === stand.head && F.RATES.includes(raised.rate) ? raised.rate : 0)
  const look = []
  let b = s.b
  const sounds = {}
  for (const key of ['with-prompt', 'without-prompt']) {
    sounds[key] = rel(...String(marks.films[key].sound).split('/'))
    if (!fs.existsSync(sounds[key]) || L.sha256File(sounds[key]) !== marks.films[key].soundSha256) return { pass: false, why: `the sound of the film ${key} (${marks.films[key].sound}) is not in this checkout as the finals had it: the checkout is damaged or not at the pin` }
  }
  ctx.say(`the render at ${mode.format.width} x ${mode.format.height}, tier ${mode.tier}, ${small ? "the preview's rate (the small size of the tool's own tests: no film is made this way)" : `${rate} Mbit/s`}`)
  const ready = await machineReady(ctx, mode)
  if (ready.why) return { pass: false, why: ready.why }
  if (ready.verdict.look) look.push(ready.verdict.look)
  const movedWhy = (now) => `Chrome is ${now || 'not readable'} now, and the short test and the pictures so far are of Chrome ${test?.browser ?? ready.browser}: a film is drawn by one Chrome. Run the short test again, then approve render, then this line; the pieces made stay`
  if (test?.browser && test.browser !== ready.browser) {
    ready.awake.stop()
    return { pass: false, why: movedWhy(ready.browser) }
  }

  const D = await import('./drawn.mjs')
  const P = await import('./pieces.mjs')
  const { plan } = D.readPlan(planPath(marks))
  const list = await D.planCut(plan)
  const spans = P.pieceSpans({ takes: list.takes, frameCount: list.frameCount, step: 1, fps: mode.fps })
  const total = list.frameCount
  const openingPictures = list.opening?.frameCount ?? marks.opening.pictures
  const PIECES = spans.length + Math.ceil(openingPictures / F.PIECE_MOST)
  const cutDir = P.piecesDir(plan.id, mode.format.id, mode.tier, mode.fps)
  const openingDir = P.piecesDir('opening', mode.format.id, mode.tier, mode.fps)
  const pieceFile = (sp) => path.join(cutDir, P.pieceName('cut', sp.first, sp.last))
  const kept = (sp) => readOr(`${pieceFile(sp)}.json`)
  const holds = (r, sp) => !!r && r.first === sp.first && r.last === sp.last && r.engineHash === marks.engine && (small || r.settings?.mbps === rate) && fs.existsSync(pieceFile(sp))
  const proven = (sp) => {
    const r = kept(sp)
    return holds(r, sp) && r.psnr?.leastDb >= floor
  }
  const spanDir = (sp) => path.join(ctx.H, 'frames', `cut-${pad6(sp.first)}-${pad6(sp.last)}`)
  const openingProven = () =>
    piecesIn(openingDir)
      .filter((p) => p.track === 'opening' && p.engineHash === marks.engine && p.psnr.leastDb >= floor && (small || p.settings?.mbps === rate) && fs.existsSync(p.file))
      .reduce((n, p) => n + p.last - p.first + 1, 0) === openingPictures

  // what is known of the pace: the short test's measures, then this render's own, take by take
  const pace = { single: Number(test?.pace?.single ?? test?.secondsPerPicture) || 0, byKind: { ...(test?.pace?.byKind ?? {}) }, globes: { ...(test?.pace?.globes ?? {}) }, byTake: {} }
  const encodeEach = Number(test?.encodeSecondsPerPicture) || 0
  const startEach = Number(test?.forecast?.startSeconds) || 0
  const have = new Uint8Array(total)
  const whole = new Set()
  const kids = new Map()
  const lanes = new Map()
  let phase = 'the cut'
  let fault = ''
  let stopSeen = null
  let raiseStop = () => {}
  const stopSignal = new Promise((resolve) => (raiseStop = resolve))
  let entryAt = Date.now()
  let entryTime = null
  const onStart = (c) => kids.set(c.pid, c)
  const count = () => have.reduce((n, v) => n + v, 0)
  const cast = () => {
    const chunksLeft = spans.reduce((n, sp) => n + (whole.has(sp.first) ? 0 : Math.ceil((sp.last - sp.first + 1) / F.chunkSize(F.paceOf(takeAt(list.takes, sp.first), pace)))), 0)
    const toEncode = spans.reduce((n, sp) => n + (whole.has(sp.first) ? 0 : sp.last - sp.first + 1), 0)
    return F.forecast({ takes: list.takes, drawn: (i) => have[i] === 1, pace, encodePictures: toEncode, encodeSecondsPerPicture: encodeEach, drawMoreSeconds: chunksLeft * startEach, moreSeconds: (phase === 'the films' ? 0 : openingPictures * F.OPENING_SECONDS_A_PICTURE) + F.JOIN_SECONDS })
  }
  const paceNow = () => {
    const seen = Object.values(pace.byTake)
    return round(seen.length ? seen[seen.length - 1] : pace.single)
  }
  const piecesDone = () => whole.size + (phase === 'the films' ? PIECES - spans.length : 0)
  const progress = () => {
    const fc = cast()
    try {
      writeJson(record(ctx, 'render.json'), { job: process.env.HANDOFF_JOB ?? null, builderLast: b.state.last, done: count(), total, piecesDone: piecesDone(), pieces: PIECES, time: new Date().toISOString(), rate, secondsPerPicture: paceNow(), endsAt: fc.endsAt.toISOString(), entryTime, phase })
    } catch (e) {
      ctx.note(`render.json could not be written this time: ${firstLine(e)}`)
    }
    return fc
  }
  const gate = channelGate({ asks: () => asks(s.b.clone), note: (line) => ctx.note(line) })
  /** The channel read as it stands now: a STOP is seen here, and every 30 minutes an entry says where the render stands. */
  const readChannel = (border = true) => {
    try {
      const turn = gate(border)
      if (!turn) return stopSeen
      if (turn === 'silent') {
        progress()
        return stopSeen
      }
      const now = builder(a.relay)
      if (now.problem) ctx.note(`the channel could not be read this time: ${now.problem}`)
      else b = now
      const fc = progress()
      const stop = R.stoppedFor(b.state, 'render')
      if (stop && !stopSeen) {
        stopSeen = stop
        raiseStop(stop)
      }
      if (!stop && Date.now() - entryAt >= (ctx.T.entry ? ctx.T.entry * 1000 : F.ENTRY_MINUTES * 60000)) {
        let said
        ctx.beat?.()
        try {
          said = R.say({ clone: b.clone, who: 'pc', text: F.progressEntry({ builderN: builderRead(b, stand.pin, answered), time: R.mountainTime(), done: count(), total, piecesDone: piecesDone(), pieces: PIECES, secondsPerPicture: paceNow(), ends: fc.seconds > 0 ? R.mountainTime(fc.endsAt) : '' }), tries: 1, patience: 20000 })
        } catch (e) {
          said = { error: firstLine(e), pushed: false, n: 0 }
        }
        if (said.error || !said.pushed) ctx.note(`the entry of the half hour could not be written this time (${said.error || 'not pushed'}): it is tried again at the next reading of the channel`)
        else {
          entryAt = Date.now()
          entryTime = new Date().toISOString()
          ctx.say(`PC ${said.n} is in the channel: where the render stands`)
        }
      }
    } catch (e) {
      ctx.note(`the channel could not be read this time: ${firstLine(e)}`)
    }
    return stopSeen
  }
  const ticker = setInterval(() => readChannel(false), 15000)
  ctx.heartbeatLine = () => {
    const fc = cast()
    return L.heartbeatLine({ done: count(), total, secondsAFrame: paceNow(), leftSeconds: fc.seconds, phase: `${phase}, ${piecesDone()} of ${PIECES} pieces whole` })
  }
  ctx.heartbeat = () => ({ framesDone: count(), line: ctx.heartbeatLine() })
  const base = () => ({ look, head: stand.head, pin: stand.pin, rate, builderLast: b.state.last, done: count(), total, piecesDone: piecesDone(), pieces: PIECES })
  const end = async (pass, why, more = {}) => {
    clearInterval(ticker)
    if (!pass) {
      for (const k of kids.values()) stopVerifiedTree(k)
      X.stopLeftBrowsers(ctx.H)
      await Promise.allSettled([...lanes.values()])
    }
    progress()
    ready.awake.stop()
    ctx.heartbeat = null
    ctx.heartbeatLine = null
    return { pass, why, ...base(), ...more }
  }
  const stopped = () => end(false, `BUILDER ${stopSeen.n} says STOP: the render ended here, with ${count()} of ${total} pictures of the cut drawn and ${piecesDone()} of ${PIECES} pieces whole. Nothing finished is lost. Write an entry with this report and wait for a Builder entry. After one says GO render, run this line again: ${relayLine('render', s.b.clone)}`)
  const lane = (p) => Promise.race([p, stopSignal])

  /** One piece encoded from its drawn pictures; a crash of the encoder is tried once more. Its pictures go when it holds the floor. */
  const encode = (sp, { keep = false } = {}) => {
    const run = (async () => {
      for (let n = 1; ; n++) {
        let kid = null
        const r = await encodeChild(ctx, { marks, mode, rate, dir: spanDir(sp), first: sp.first, last: sp.last, onStart: (c) => ((kid = c), onStart(c)) })
        if (kid) kids.delete(kid.pid)
        if (stopSeen || fault) return
        const made = kept(sp)
        if (holds(made, sp)) {
          if (made.psnr?.leastDb >= floor) {
            whole.add(sp.first)
            ctx.say(`piece ${sp.first} to ${sp.last} is whole: its weakest picture is ${made.psnr.leastDb} dB from its source (frame ${made.psnr.leastFrame})`)
            if (!keep) fs.rmSync(spanDir(sp), { recursive: true, force: true })
          }
          return
        }
        if (n >= 2) {
          fault = `the encoder ended twice on the piece ${sp.first} to ${sp.last}: ${W.whyOf(r)}`
          return
        }
        ctx.say(`the encoder ended with code ${r.code} on the piece ${sp.first} to ${sp.last} (${W.whyOf(r)}): it is tried once more`)
      }
    })().finally(() => lanes.delete(sp.first))
    lanes.set(sp.first, run)
  }
  /** The piece that lies under the floor at this rate, with its numbers, or null. */
  const under = (list2) => {
    for (const sp of list2) {
      const r = kept(sp)
      if (holds(r, sp) && !(r.psnr?.leastDb >= floor)) return { sp, db: r.psnr?.leastDb, frame: r.psnr?.leastFrame }
    }
    return null
  }

  let chunksDrawn = 0
  /** The pictures of one piece drawn chunk by chunk; the channel is read at every border. Gives 'stop', 'fail' or ''. */
  const drawSpan = async (sp) => {
    const take = takeAt(list.takes, sp.first)
    const dir = spanDir(sp)
    freshFolder(ctx, dir, { marks, mode, browser: ready.browser })
    for (const [i] of framesThere(dir, sp.first, sp.last)) have[i] = 1
    for (const c of F.chunkPlan([sp], () => F.chunkSize(F.paceOf(take, pace)))) {
      const size = c.last - c.first + 1
      if (framesThere(dir, c.first, c.last).size === size) continue
      if (readChannel()) return 'stop'
      if (fault) return 'fail'
      for (let n = 1; ; n++) {
        let kid = null
        const r = await drawChild(ctx, { marks, mode, dir, first: c.first, last: c.last, onPicture: (i) => (have[i] = 1), onStart: (k) => ((kid = k), onStart(k)) })
        if (kid) kids.delete(kid.pid)
        const got = framesThere(dir, c.first, c.last)
        for (const [i] of got) have[i] = 1
        if (r.code === 0 && got.size === size) break
        let now = ''
        try {
          now = (await W.readRenderer(mode)).browser
        } catch {}
        if (now !== ready.browser) {
          fault = movedWhy(now)
          return 'fail'
        }
        if (n >= 2) {
          fault = `the draw tool ended twice on the pictures ${c.first} to ${c.last}: ${W.whyOf(r)}`
          return 'fail'
        }
        ctx.say(`the draw tool ended with code ${r.code} on the pictures ${c.first} to ${c.last} (${W.whyOf(r)}): it is tried once more`)
      }
      chunksDrawn++
      const seconds = [...framesThere(dir, sp.first, sp.last).values()].filter((v) => v > 0)
      if (seconds.length) {
        pace.byTake[take.id] = round(mean(seconds))
        pace.scale = F.paceScale(list.takes, pace)
      }
      if (ctx.T.browserMoved && chunksDrawn === 1) {
        fault = movedWhy("another version (said by a switch of the tool's own tests)")
        return 'fail'
      }
    }
    return ''
  }
  const freeLane = async () => {
    while (lanes.size >= F.ENCODE_LANES && !stopSeen && !fault) await lane(Promise.race([...lanes.values()]))
  }
  const drained = async () => {
    while (lanes.size && !stopSeen && !fault) await lane(Promise.race([...lanes.values()]))
  }
  const room = W.roomPlan(ctx, mode, marks)
  const free = X.freeBytes(rel())
  if (free < room.left + room.spare) return end(false, `${L.gb(free).toFixed(1)} GB are free on the drive of the clone, and what is still to do of the render needs ${L.gb(room.left + room.spare).toFixed(1)} GB at its fullest. Nothing is deleted from here to make room: write an entry with this report and wait for a Builder entry`)

  for (const sp of spans) {
    if (!proven(sp)) continue
    whole.add(sp.first)
    for (let i = sp.first; i <= sp.last; i++) have[i] = 1
    fs.rmSync(spanDir(sp), { recursive: true, force: true })
  }
  if (whole.size) ctx.say(`${whole.size} of ${spans.length} pieces of the cut are whole already: they are not made again`)

  // 1. the pieces that hold the weakest pictures of the finals, first: where one lies under the floor, the rate goes up
  // and they are encoded again from the pictures that are still there
  const probes = spans.filter((sp) => F.WEAK_FRAMES.some((f) => f >= sp.first && f <= sp.last))
  const rest = spans.filter((sp) => !probes.includes(sp))
  if (probes.some((sp) => !whole.has(sp.first))) {
    phase = 'the cut, its hardest pieces first'
    for (;;) {
      for (const sp of probes) {
        if (whole.has(sp.first)) continue
        const how = await drawSpan(sp)
        if (how === 'stop') return stopped()
        if (how === 'fail') return end(false, fault)
        await freeLane()
        if (stopSeen) return stopped()
        if (fault) return end(false, fault)
        encode(sp, { keep: true })
      }
      await drained()
      if (stopSeen) return stopped()
      if (fault) return end(false, fault)
      const low = under(probes)
      if (!low) break
      const next = small ? null : F.RATES[F.RATES.indexOf(rate) + 1]
      if (!next) {
        const why = `the piece ${low.sp.first} to ${low.sp.last} holds a picture ${low.db} dB from its source (frame ${low.frame}), under the floor of ${floor} dB, at ${small ? "the preview's rate" : `${rate} Mbit/s, the highest rate of the render`}`
        writeJson(record(ctx, 'render-hold.json'), { head: stand.head, builderLast: b.state.last, why, time: new Date().toISOString() })
        return end(false, `${why}. Its pictures are kept. Write an entry with this report and wait for a Builder entry`)
      }
      ctx.say(`the piece ${low.sp.first} to ${low.sp.last} holds a picture ${low.db} dB from its source (frame ${low.frame}), under the floor of ${floor} dB at ${rate} Mbit/s: the render goes on at ${next} Mbit/s, and the pieces made so far are encoded again from their pictures`)
      rate = next
      writeJson(record(ctx, 'render-rate.json'), { head: stand.head, rate, why: `piece ${low.sp.first} to ${low.sp.last}: ${low.db} dB at frame ${low.frame}`, time: new Date().toISOString() })
      for (const sp of probes) whole.delete(sp.first)
    }
    for (const sp of probes) fs.rmSync(spanDir(sp), { recursive: true, force: true })
  }

  // 2. the other pieces in their order: one is drawn while at most two wait for their encode
  phase = 'the cut'
  for (const sp of rest) {
    if (whole.has(sp.first)) continue
    const how = await drawSpan(sp)
    if (how === 'stop') return stopped()
    if (how === 'fail') return end(false, fault)
    await freeLane()
    if (stopSeen) return stopped()
    if (fault) return end(false, fault)
    encode(sp)
  }
  await drained()
  if (stopSeen) return stopped()
  if (fault) return end(false, fault)
  const low = under(spans)
  if (low) {
    const next = small ? null : F.RATES[F.RATES.indexOf(rate) + 1]
    const why = `the piece ${low.sp.first} to ${low.sp.last} holds a picture ${low.db} dB from its source (frame ${low.frame}), under the floor of ${floor} dB at ${small ? "the preview's rate" : `${rate} Mbit/s`}`
    if (next) writeJson(record(ctx, 'render-rate.json'), { head: stand.head, rate: next, why, time: new Date().toISOString() })
    writeJson(record(ctx, 'render-hold.json'), { head: stand.head, builderLast: b.state.last, why, time: new Date().toISOString() })
    return end(false, `${why}. A film has one rate for all its pieces${next ? `: after a Builder entry says GO render, this line makes every piece again at ${next} Mbit/s, and the pictures of the pieces that were whole are drawn again` : ', and this is the highest rate of the render'}. Write an entry with this report and wait for a Builder entry`)
  }
  const missing = spans.filter((sp) => !whole.has(sp.first))
  if (missing.length) return end(false, `${missing.length} pieces of the cut are not whole after their encode, the first ${missing[0].first} to ${missing[0].last}: a fault of the tool. Write an entry with this report and wait for a Builder entry`)

  // 3. the opening: its pictures are held against the pack to the pixel by the film's own tool
  phase = 'the opening'
  if (readChannel()) return stopped()
  if (!openingProven()) {
    if (!small) {
      const to = rel('out', 'work', 'opening', 'master')
      fs.mkdirSync(to, { recursive: true })
      for (const name of ['manifest.json', 'opening.bin']) {
        const from = path.join(F.PACK_DIR, name)
        if (!fs.existsSync(from)) return end(false, `the pack of the opening for ${mode.format.width} x ${mode.format.height} is not in this checkout (render/film/opening/${name}): the checkout is damaged or not at the pin`)
        if (!fs.existsSync(path.join(to, name)) || fs.statSync(path.join(to, name)).size !== fs.statSync(from).size || L.sha256File(path.join(to, name)) !== L.sha256File(from)) fs.copyFileSync(from, path.join(to, name))
      }
    }
    const args = ['--rate', String(rate), '--opening', '--plan', planPath(marks), '--fps', String(mode.fps), '--format', mode.format.id, '--tier', mode.tier, '--frames', path.join(ctx.H, 'frames', 'opening'), '--floor', String(floor)]
    for (let n = 1; ; n++) {
      // the second try draws the opening in software: its pictures must be the pack's to the pixel, and a card may round another way
      const env = n === 1 ? null : Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== CARD_ENV))
      let kid = null
      const r = await lane(W.runTool(ctx, 'lib/handoff-run.mjs', args, null, { silent: F.OPENING_SILENT_SECONDS, env, onStart: (c) => ((kid = c), onStart(c)) }))
      if (stopSeen) return stopped()
      if (kid) kids.delete(kid.pid)
      if (openingProven()) break
      if (n >= 2) return end(false, `the opening was not made in two tries, the second in software: ${W.whyOf(r)}`)
      ctx.say(`the opening was not made on the card (${W.whyOf(r)}): it is tried once more in software, where its pictures are the pack's to the pixel`)
      look.push(`the opening was drawn in software after a first try on the card did not give the pack's pictures: ${W.whyOf(r)}`)
    }
    fs.rmSync(path.join(ctx.H, 'frames', 'opening'), { recursive: true, force: true })
  }

  // 4. the two films
  phase = 'the films'
  const films = []
  for (const [key, withOpening] of [['with-prompt', true], ['without-prompt', false]]) {
    if (readChannel()) return stopped()
    const name = filmName(marks, key, mode)
    const file = path.join(ctx.H, 'films', name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    let kid = null
    const r = await lane(W.runTool(ctx, 'lib/handoff-run.mjs', ['--rate', String(rate), '--join', '--plan', planPath(marks), '--fps', String(mode.fps), '--format', mode.format.id, '--tier', mode.tier, ...(withOpening ? ['--opening'] : []), '--sound', sounds[key], '--out', file], null, { silent: F.ENCODE_SILENT_SECONDS, onStart: (c) => ((kid = c), onStart(c)) }))
    if (stopSeen) return stopped()
    if (kid) kids.delete(kid.pid)
    if (r.code !== 0 || !fs.existsSync(file)) return end(false, `the film "${name}" was not joined: ${W.whyOf(r)}`)
    films.push({ key, name, path: file, bytes: fs.statSync(file).size })
    ctx.say(`joined: ${name}, ${(films[films.length - 1].bytes / 1e6).toFixed(1)} MB`)
  }
  return end(true, `the render is whole: ${total} pictures of the cut in ${spans.length} pieces and the opening in ${PIECES - spans.length}, every picture ${floor} dB or more from its source, joined at ${small ? "the preview's rate" : `${rate} Mbit/s`} into "${films[0].name}" (${(films[0].bytes / 1e6).toFixed(1)} MB) and "${films[1].name}" (${(films[1].bytes / 1e6).toFixed(1)} MB). The next line is the check of the files: ${relayLine('check', s.b.clone)}${ctx.T.standInDraw ? ". The pictures of the cut came from the stand in of the tool's own tests: these two files are no film" : ''}`, { films, where: films.map((f) => ({ label: f.key === 'with-prompt' ? 'THE FILM WITH THE PROMPT' : 'THE FILM WITHOUT THE PROMPT', path: f.path })) })
}

// ---------------------------------------------------------------------------------------------------------------------
// check: both films proven by the film's own tool and decoded whole here; its record is what the sending tool reads

export async function check(ctx, { checkout = readCheckout, builder = builderNow } = {}) {
  const s = standing(ctx, { checkout, builder })
  if (s.refuse) return { pass: false, refused: true, why: s.refuse }
  const { marks, stand, b } = s
  const mode = W.modeOf(ctx, marks)
  const floor = floorOf(mode)
  const rows = []
  const row = (check, found, wanted, pass) => rows.push({ check, found, wanted, pass })
  const fail = (check, found, wanted, why) => rows.push({ check, found, wanted, pass: false, why })
  X.readTools()
  const E = await import('./encode.mjs')
  const drawn = readOr(record(ctx, 'render.json'))
  const rateOf = (film) => [film?.settings?.mbps, drawn?.rate].find((r) => F.RATES.includes(r)) ?? F.RATES[0]
  let rate = rateOf(null)
  const files = []
  const pictures = {}
  let done = 0
  ctx.heartbeatLine = () => `heartbeat: the check of the files, ${done} of 2 films read whole`
  ctx.heartbeat = () => ({ framesDone: done, line: ctx.heartbeatLine() })
  for (const key of ['with-prompt', 'without-prompt']) {
    const name = filmName(marks, key, mode)
    const file = path.join(ctx.H, 'films', name)
    const want = marks.films[key].pictures
    if (!fs.existsSync(file)) {
      fail(name, 'is not there', 'the film the render joined', `the film "${name}" is not in ${W.short(path.dirname(file))}: the render has not ended with PASS`)
      continue
    }
    const film = readOr(`${file}.json`)
    if (key === 'with-prompt') rate = rateOf(film)
    const sound = marks.films[key].soundSha256
    if (film?.engineHash === stand.engine && film?.planSha256 === stand.planSha256 && film?.sound?.sha256 === sound) row(`${key}: its record names this pin's engine, plan and sound`, `engine ${film.engineHash}, plan ${film.planSha256}, sound ${film.sound.sha256}`, 'the engine and the plan of the pin, the sound of the delivered final', true)
    else fail(`${key}: its record names this pin's engine, plan and sound`, film ? `engine ${film.engineHash}, plan ${film.planSha256}, sound ${film.sound?.sha256 ?? 'none'}` : 'no record lies beside the film', `engine ${stand.engine}, plan ${stand.planSha256}, sound ${sound}`, `"${name}" was not joined from this pin's engine, plan and sound`)
    const r = await W.runTool(ctx, 'lib/handoff-run.mjs', ['--rate', String(rateOf(film)), '--proof', '--plan', planPath(marks), '--film', file, '--floor', String(floor)], null, { silent: F.ENCODE_SILENT_SECONDS })
    const proof = readOr(`${file}.proof.json`)
    const bytes = fs.statSync(file).size
    const sum = L.sha256File(file)
    if (r.code === 0 && proof?.ok && proof.sha256 === sum) row(`${key}: the proof of the film's own tool`, `${proof.rows?.length ?? 0} checks, all passed`, 'every check of tools/final.mjs --proof', true)
    else fail(`${key}: the proof of the film's own tool`, r.code === 0 ? 'its record is not of this file' : `ended with code ${r.code}`, 'every check of tools/final.mjs --proof', `the proof of "${name}" did not pass: ${W.whyOf(r)}`)
    let p = null
    try {
      p = E.probe(file)
    } catch (e) {
      fail(`${key}: read whole`, firstLine(e), 'a film ffprobe reads', `"${name}" cannot be read: ${firstLine(e)}`)
    }
    if (p) {
      const sizeOk = p.width === mode.format.width && p.height === mode.format.height && p.fps === mode.fps
      const found = `${p.width} x ${p.height}, ${p.fps} pictures a second, ${p.frames} pictures, ${p.seconds.toFixed(3)} s, ${p.codec} ${p.pixFmt}, ${p.mbps} Mbit/s, ${bytes} bytes${p.audio ? `, sound ${p.audio.codec} ${p.audio.sampleRate} Hz ${p.audio.channels} channels` : ', NO SOUND'}`
      const wanted = `${mode.format.width} x ${mode.format.height}, ${mode.fps} pictures a second, ${want} pictures, ${(want / mode.fps).toFixed(3)} s, with its sound`
      if (sizeOk && p.frames === want && p.audio && Math.abs(p.seconds - want / mode.fps) <= 0.05) row(`${key}: size, rate and counts`, found, wanted, true)
      else fail(`${key}: size, rate and counts`, found, wanted, `"${name}" is not the film that was asked: ${found}, where ${wanted} is wanted`)
      const d = E.decodedHashes(file)
      const late = d.frames.findIndex((f, i) => Math.round(f.pts * d.timeBase * mode.fps) !== i)
      if (d.ok && d.frames.length === want && late < 0) row(`${key}: every picture decoded, each at its time`, `${d.frames.length} pictures, each ${(1000 / mode.fps).toFixed(3)} ms after the one before`, `${want} pictures, none missing, none twice, none late`, true)
      else fail(`${key}: every picture decoded, each at its time`, !d.ok ? `the decoder wrote: ${d.errors.join(' / ') || 'an error'}` : d.frames.length !== want ? `${d.frames.length} pictures decoded` : `picture ${late} is not at its time`, `${want} pictures, none missing, none twice, none late`, `"${name}" does not decode as ${want} pictures each at its time`)
      pictures[key] = d.frames.map((f) => f.hash)
    }
    files.push({ name, path: file, bytes, sha256: sum })
    done++
  }
  const cut = marks.cut.pictures
  if (pictures['with-prompt'] && pictures['without-prompt']) {
    const tail = pictures['with-prompt'].slice(-cut)
    const other = pictures['without-prompt']
    const off = tail.length === other.length ? tail.findIndex((h, i) => h !== other[i]) : 0
    const wanted = `the last ${cut} pictures of the film with the prompt are the ${cut} pictures of the film without it, each by the sum of its decoded picture`
    if (tail.length === cut && other.length === cut && off < 0) row('the one film against the other', `${cut} pictures, each the same`, wanted, true)
    else fail('the one film against the other', tail.length === other.length ? `picture ${off} of the cut differs` : `${tail.length} against ${other.length} pictures`, wanted, 'the cut in the film with the prompt is not the cut in the film without it')
  }
  ctx.heartbeat = null
  ctx.heartbeatLine = null
  const pass = rows.length > 0 && rows.every((r) => r.pass !== false)
  const kept = F.checkRecord({ pass, pin: stand.pin, engine: stand.engine, planSha256: stand.planSha256, files, rows, time: new Date().toISOString(), rate, builderLast: b ? b.state.last : null })
  const ok = kept.verdict === 'PASS'
  const why = ok
    ? `both films are whole and proven: ${files.map((f) => `"${f.name}", ${f.bytes} bytes, SHA-256 ${f.sha256}`).join('; ')}. The record for the sending is ${W.short(record(ctx, 'check.json'))}`
    : rows.filter((r) => r.pass === false).map((r) => r.why ?? `${r.check}: ${r.found}`).join('. ') || 'the record of the files is not whole'
  return { ...kept, pass: ok, why, head: stand.head, small: mode.small, where: files.map((f, i) => ({ label: i === 0 ? 'THE FILM WITH THE PROMPT' : 'THE FILM WITHOUT THE PROMPT', path: f.path })) }
}
