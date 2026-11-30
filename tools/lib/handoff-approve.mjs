// The approval of the render handoff: Brandon's own word for the full render and for the upload, the build his word
// covers, what of a long run his yes must have seen, the room a render that carries on still needs, and which
// finished chunks count for an approved render. Rules only: nothing here reads the machine or starts anything.
// tools/lib/handoff-work.mjs does the reading and the writing with these rules.
import crypto from 'node:crypto'
import { markShort, packMark, packShort, samePack } from './packid.mjs'

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex')
const gbText = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`
const timeText = (seconds) => (seconds < 90 ? `${Math.round(seconds)} s` : seconds < 5400 ? `${(seconds / 60).toFixed(1)} min` : `${(seconds / 3600).toFixed(1)} h`)

/** The records of an approval, by their file names under out/work/handoff. */
export const APPROVAL_FILES = { render: 'approval-render.json', upload: 'approval-upload.json', asked: 'approval-asked.json', ledger: 'chunk-ledger.json' }
export const APPROVE_KINDS = ['render', 'upload']
/** The line of the handoff file, with the place for his words as the file writes it. */
export const approveLine = (what) => `node tools/handoff.mjs approve ${what} <his words>`

/**
 * What the approve line was given: which yes it is, and Brandon's words. The words are letters, digits and spaces
 * only, so that the line means the same in every terminal and needs no quoting. Every item is split on white
 * space first: words that came inside quotes, as one item, or with a line break between them, are the same words
 * as those that came one by one, and make the same record.
 * @param {string[]} argv the arguments of the tool, beginning with "approve"
 * @returns {{ problem: string } | { what: string, words: string }}
 */
export function approveArgs(argv) {
  const what = argv[1]
  const words = argv.slice(2).flatMap((item) => String(item).split(/\s+/)).filter(Boolean)
  const usage = `The two approve lines are: ${approveLine('render')} and ${approveLine('upload')}, with the words Brandon wrote in the chat in the place of <his words>`
  if (!APPROVE_KINDS.includes(what)) return { problem: `approve wants the word render or the word upload after it, and was given "${argv.slice(1).join(' ')}". ${usage}` }
  if (!words.length) return { problem: `the approve line carries the words Brandon wrote in the chat, copied after "approve ${what}", and it was given none. The agent never writes these words for him. ${usage}` }
  const bad = words.find((w) => !/^[A-Za-z0-9]+$/.test(w))
  if (bad !== undefined) return { problem: `the words after "approve ${what}" are letters, digits and spaces only, and "${bad}" is not: leave out every other sign of what Brandon wrote. ${usage}` }
  return { what, words: words.join(' ') }
}

// ---------------------------------------------------------------------------------------------------------------------
// The build a test passed on.

/** The references and the floors of a stamp, as one short mark: a stamp that compares other pictures or holds other floors has another mark. */
export const stampMark = (stamp) => sha(JSON.stringify({ references: stamp?.references ?? null, floors: stamp?.floors ?? null })).slice(0, 16)

/**
 * The version of the driver of the card that draws, as text. On Windows it is the card's own driver version. On a
 * Mac the driver is a part of the system and has no version of its own, so the system's version and build stand
 * for it. `missing` says that it should have been read and was not.
 * @param {{ platform: string, os?: string, cards?: { name: string, driverVersion?: string, driverDate?: string }[], wanted?: { name: string } | null }} o
 */
export function driverText({ platform, os = '', cards = [], wanted = null }) {
  if (platform === 'darwin') return os ? { text: `a part of the system, ${os}`, missing: false } : { text: 'not read', missing: true }
  if (platform !== 'win32') return { text: 'none is read on this system', missing: false }
  const card = (wanted && cards.find((c) => c.name === wanted.name)) || cards[0] || null
  if (!card || !card.driverVersion) return { text: 'not read', missing: true }
  return { text: `${card.driverVersion}${card.driverDate ? ` of ${card.driverDate}` : ''} (${card.name})`, missing: false }
}

const IDENTITY = {
  engineHash: 'the engine',
  stamp: "the stamp's references and floors",
  calibration: 'the calibration picture kept on this machine',
  renderer: 'the graphics card the page draws on',
  driver: "the card's driver",
  chrome: 'Chrome',
  pack: 'the opening pack',
}
/**
 * What a short test passed on, and what a render must find again: the engine, the stamp's references and floors,
 * the kept calibration picture, the renderer string of the page, the driver's version, Chrome's version and, since
 * order 373, the opening pack the stamp names (the sha256 of both of its files). A test that passed with one pack
 * is no test of a film whose opening comes from another.
 */
export function identityOf({ engineHash, stamp, calibration, renderer, driver, chrome }) {
  return { engineHash: engineHash ?? '', stamp: stampMark(stamp), calibration: calibration ?? '', renderer: renderer ?? '', driver: driver ?? '', chrome: chrome ?? '', pack: packMark(stamp?.opening?.files) }
}
/** What differs between the build a test passed on and the build that is here now, each in a few words. An empty list: the same build. `leave` names the parts that could not be read now: they are not compared. */
export function identityDiff(test, now, leave = []) {
  const out = []
  for (const [k, name] of Object.entries(IDENTITY)) {
    // order 414 a: what could not be read now is not held against the test, and stands for nothing
    if (leave.includes(k)) continue
    // a calibration picture that is not drawn yet is no other picture
    if (k === 'calibration' && (!now?.[k] || !test?.[k])) continue
    const words = (v) => (k === 'pack' ? markShort(v) : v)
    if ((test?.[k] ?? '') !== (now?.[k] ?? '')) out.push(`${name} is now ${words(now?.[k]) || 'not read'}, and the test passed on ${words(test?.[k]) || 'none recorded'}`)
  }
  return out
}
export const BUILD_CHANGED = "the build changed since the test: run step 1's test again, give Brandon its report, stop"
/**
 * Order 410, point 2 e: the first words of that refusal name what changed. Where the opening pack alone is another
 * one than the test passed on, the build is the same, and the sentence does not say that it changed.
 */
export const PACK_CHANGED = BUILD_CHANGED.replace(/^the build/, IDENTITY.pack)
export const BOTH_CHANGED = BUILD_CHANGED.replace(/^the build/, `the build and ${IDENTITY.pack}`)
const OF_THE_PACK = `${IDENTITY.pack} is now `
/** The first words for a list of what differs, as `identityDiff` gives it: the build, the opening pack, or both. */
export function changedHead(diff) {
  const pack = diff.some((d) => String(d).startsWith(OF_THE_PACK))
  const build = diff.some((d) => !String(d).startsWith(OF_THE_PACK))
  return pack && build ? BOTH_CHANGED : pack ? PACK_CHANGED : BUILD_CHANGED
}
/** The refusal of a render whose build or opening pack is not the one the test passed on. */
export const buildChanged = (diff) => `${changedHead(diff)}. What changed: ${diff.join('; ')}`
export const NO_IDENTITY = `${BUILD_CHANGED}. The record of the short test on this machine does not say which build it passed on`

// ---------------------------------------------------------------------------------------------------------------------
// What bears on a long run. Each line has a kind, so that it is known again when its numbers have moved.

/** Whether the Desktop is a folder that a cloud service copies: OneDrive on Windows, iCloud Drive on a Mac. */
export function desktopInCloud({ platform, desktop = '', env = {}, icloudDesktop = false }) {
  if (platform === 'win32') {
    const low = desktop.toLowerCase()
    const roots = [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].filter(Boolean).map((r) => String(r).toLowerCase())
    const inside = roots.some((r) => low === r || low.startsWith(`${r}\\`)) || /\\onedrive( - [^\\]+)?\\/i.test(`${desktop}\\`)
    return inside ? `the Desktop of this machine is inside OneDrive (${desktop}). OneDrive copies what is put there to the cloud and can hold a file while it does: the test film, the sheet of pictures and the four files of the delivery are written there` : ''
  }
  if (platform === 'darwin' && icloudDesktop) return `the Desktop of this Mac is kept in iCloud Drive (${desktop}). iCloud copies what is put there to the cloud and can move a file off the disk: the test film, the sheet of pictures and the four files of the delivery are written there`
  return ''
}

/**
 * Order 430 e: what a LOOK line says of a render that a restart or a sleep stops in the middle (no dot). The guard
 * of the render may refuse the line that is run then, so no LOOK line says as a fact that the line carries on.
 */
export const STOP_KEEPS = 'Nothing finished is lost by that, and the sentence of the stop names the line to run then'

/**
 * The LOOK lines that bear on a render of hours: its hours, the room on the disk, the power, a restart that Windows
 * waits for, a Desktop in a cloud folder, a driver whose version cannot be read, a machine that cannot be kept
 * awake, and a second render of a film that was delivered and cleaned here.
 * @param {{ projectionSeconds?: number | null, tooLongHours?: number, freeBytes?: number | null, needBytes?: number | null, onBattery?: boolean, power?: string, pendingRestart?: string, cloud?: string, driverMissing?: boolean, awakeFailed?: string, again?: string }} [o]
 * @returns {{ kind: string, text: string }[]}
 */
export function longRunLines({ projectionSeconds = null, tooLongHours = 10, freeBytes = null, needBytes = null, onBattery = false, power = '', pendingRestart = '', cloud = '', driverMissing = false, awakeFailed = '', again = '' } = {}) {
  const out = []
  const add = (kind, text) => out.push({ kind, text })
  if (Number.isFinite(projectionSeconds) && projectionSeconds > tooLongHours * 3600) add('hours', `the full render is projected at ${timeText(projectionSeconds)} on this machine, which is more than ${tooLongHours} hours. The machine must stay on, awake and on mains power for all of it`)
  if (Number.isFinite(freeBytes) && Number.isFinite(needBytes) && freeBytes >= needBytes && freeBytes < needBytes * 1.25) add('disk', `the drive of the clone has ${gbText(freeBytes)} free and the render needs ${gbText(needBytes)} at its fullest: it fits with less than a quarter to spare, so anything else that fills this drive during the render can stop it`)
  if (onBattery) add('power', `this machine runs on its battery now (${power}). A render of hours needs mains power: plug it in before the render starts`)
  if (pendingRestart) add('restart', `Windows waits for a restart (${pendingRestart}). A restart in the middle stops the render. ${STOP_KEEPS}. Restart the machine before the render starts`)
  if (cloud) add('cloud', cloud)
  if (driverMissing) add('driver', "the version of the card's driver could not be read on this machine, so the tool cannot see a driver that is updated between the test and the render, or in the middle of the render")
  if (awakeFailed) add('awake', `${awakeFailed}. A machine that goes to sleep stops the render. ${STOP_KEEPS}`)
  if (again) add('again', again)
  return out
}
/**
 * The lines of `now` whose kind is not among `covered`: what is new since a test or since a yes. The line of a film
 * that was rendered and cleaned here is held by its words too, which name the clean: one clean does not cover the next.
 */
export const freshLines = (now = [], covered = []) => now.filter((l) => !covered.some((c) => c.kind === l.kind && (l.kind !== 'again' || c.text === l.text)))
/** The sentence for a film that was rendered, delivered and cleaned here, when the render line is run once more. */
export const againText = (cleanTime) => `the film was rendered, delivered and cleaned on this machine already (the clean passed at ${cleanTime}). The render line would begin the whole film again from nothing`

// ---------------------------------------------------------------------------------------------------------------------
// The yes for the full render.

/**
 * What a yes for the full render covers, as the lines the approve word prints and the record it writes.
 * @param {{ words: string, time: string, machine: string, identity: Record<string, string>, test: { time: string, report: { path: string, sha256: string }, film: { path: string, sha256: string }, sheet: { path: string, sha256: string } }, projection?: { seconds: number, procs: number } | null, disk: { needBytes: number, freeBytes: number }, longRun: { kind: string, text: string }[], look?: string[], small?: boolean }} o
 */
export function renderApproval(o) {
  const look = o.look ?? []
  const record = { what: 'render', words: o.words, time: o.time, machine: o.machine, identity: o.identity, test: o.test, projection: o.projection ?? null, disk: o.disk, longRun: o.longRun, look, small: o.small === true }
  const lines = [
    `WHAT THIS YES COVERS. Brandon's words, as they were copied into the line: "${o.words}"`,
    `  the machine      ${o.machine}`,
    `  the card         ${o.identity.renderer}`,
    `  its driver       ${o.identity.driver}`,
    `  the browser      Chrome ${o.identity.chrome}`,
    `  the engine       ${o.identity.engineHash}, with the stamp's references and floors ${o.identity.stamp}`,
    `  the opening      ${o.identity.pack ? `read from the pack the stamp names: ${markShort(o.identity.pack)}` : 'the stamp names no pack'}`,
    `  the short test   passed, begun at ${o.test.time}`,
    `  its report       ${o.test.report.path}`,
    `                   sha256 ${o.test.report.sha256}`,
    `  the test film    ${o.test.film.path}`,
    `                   sha256 ${o.test.film.sha256}`,
    `  the sheet        ${o.test.sheet.path}`,
    `                   sha256 ${o.test.sheet.sha256}`,
    `  projected        ${o.projection ? `${timeText(o.projection.seconds)} with ${o.projection.procs} ${o.projection.procs === 1 ? 'worker' : 'workers'}` : "no projection: this is a small run of the tool's own tests"}`,
    `  the disk         ${gbText(o.disk.needBytes)} are needed for what is still to do, and ${gbText(o.disk.freeBytes)} are free now`,
    o.longRun.length ? `  still open now and bearing on a run of hours, covered by this yes, ${o.longRun.length}:` : '  still open now   nothing that bears on a run of hours',
    ...o.longRun.map((l) => `    LOOK  ${l.text}`),
    look.length ? `  marked LOOK in the report of the test beside these, for the remote team, ${look.length}:` : '  marked LOOK in the report of the test beside these: nothing',
    ...look.map((l) => `    LOOK  ${l}`),
  ]
  return { record, lines }
}

/**
 * Order 430 f, Two: what a refusal of the render line says of what was drawn, where the refusal can follow the
 * doctor of that line (no dot). The doctor draws one frame of the film as its probe before the records, the disk,
 * the opening pack and the yes are asked. So such a refusal does not say that nothing was drawn: it says that the
 * full render did not start and saved no frame and no film, and that the doctor may have drawn its probe. The
 * refusals that come before the doctor (a stamp that is not whole, a film that is not released) keep their words.
 */
export const NOT_STARTED = 'The full render did not start and saved no new render frames or films. The doctor may have drawn a probe; see the report'

/**
 * Why a render may not start on the approval that is here. An empty list: the approval fits.
 * @param {{ approval: any, machine: string, identity: Record<string, string>, test: { time?: string } | null, reportSha: string, longRun: { kind: string, text: string }[], cleanTime?: string }} o
 */
export function renderApprovalProblems({ approval, machine, identity, test, reportSha, longRun, cleanTime = '' }) {
  const line = approveLine('render')
  if (!approval || approval.what !== 'render') return [`the full render is not approved on this machine. ${NOT_STARTED}. It starts only after Brandon wrote in the chat that the full render may start, and after his words were copied into this line: ${line}`]
  const out = []
  if (approval.machine !== machine) out.push('the yes that is recorded here was given for another machine')
  const diff = identityDiff(approval.identity, identity)
  if (diff.length) out.push(`the yes that is recorded here was given for another build than the one that is here now (${diff.join('; ')})`)
  if (!test || approval.test?.time !== test.time || approval.test?.report?.sha256 !== reportSha) out.push('the short test was run again since his yes, or its report is not the one his yes names')
  if (cleanTime && !(Date.parse(approval.time) > Date.parse(cleanTime))) out.push('his yes was given before the film was rendered, delivered and cleaned here. It covered that render, which is done')
  const fresh = freshLines(longRun, approval.longRun ?? [])
  if (fresh.length) out.push(`this is new since his yes, and his yes does not cover it: ${fresh.map((l) => l.text).join(' | ')}`)
  if (!out.length) return []
  return [`the full render is not started: ${out.join('. ')}. ${NOT_STARTED}. Give Brandon the report of the short test and what is said here. If he says that the full render may start, copy his words into this line, then run the render line again: ${line}`]
}

// ---------------------------------------------------------------------------------------------------------------------
// The yes for the upload.

/**
 * What a yes for the upload covers: the repository by owner and name, that it is private, and the four files.
 * @param {{ words: string, time: string, repo: { owner: string, name: string, slug: string }, isPrivate: boolean, files: { kind: string, name: string, bytes: number, sha256: string }[], deliverTime: string }} o
 */
export function uploadApproval(o) {
  const record = { what: 'upload', words: o.words, time: o.time, repo: { owner: o.repo.owner, name: o.repo.name, slug: o.repo.slug, private: o.isPrivate === true }, files: o.files, deliverTime: o.deliverTime }
  const lines = [
    `WHAT THIS YES COVERS. Brandon's words, as they were copied into the line: "${o.words}"`,
    `  the repository   ${o.repo.slug} (owner ${o.repo.owner}, name ${o.repo.name})`,
    `  it is            ${o.isPrivate ? 'private: GitHub was asked now' : 'NOT private'}`,
    '  who can see it   everyone with write access to that repository can see the draft and its files',
    `  the files, ${o.files.length}:`,
    ...o.files.flatMap((f) => [`    ${f.name}`, `      ${f.bytes} bytes, sha256 ${f.sha256}`]),
    '  with them go a file of sums and one zip of the reports, logs and records of this machine',
    '  the draft is named by the day, the engine, the platform and the graphics card when it is known, not by the name of this computer',
    '  the records can still name the computer, the card, its driver, the browser and folders outside the home folder',
    "  in the records the home folder is written as ~, and the records of Brandon's yes stay on this machine and are not sent",
  ]
  return { record, lines }
}

/**
 * Whether the delivery on record passed, and is the delivery of the very files that passed the check that is on
 * record now. A delivery of an earlier render is no delivery of this one.
 * @param {any} delivered the record of the deliver word
 * @param {any} [checked] the record of the check word; left out, the delivery is taken by its own word
 * @param {any} [pack] the opening pack the stamp names now (the sha256 of its two files)
 */
export function deliveryStands(delivered, checked, pack = /** @type {any} */ (undefined)) {
  if (!delivered?.pass) return false
  // order 373, MUST 2: a delivery of films whose opening came from another pack than the stamp names now is no
  // delivery of this film. `pack` is left out where no stamp names a pack
  if (pack !== undefined && pack !== null && !samePack(delivered.pack, pack)) return false
  if (checked === undefined) return true
  if (!checked?.pass) return false
  if (pack !== undefined && pack !== null && !samePack(checked.pack, pack)) return false
  const files = delivered.files ?? []
  return files.length > 0 && files.every((f) => checked.files?.[f.kind]?.bytes === f.bytes && checked.files?.[f.kind]?.sha256 === f.sha256)
}

/**
 * Order 373, MUST 2, and order 392, SHOULD 5: the sentence the check, the delivery, the clean and the upload end
 * with where the finished work is not of the opening pack the stamp names now. It says what was measured and no
 * more: these words delete nothing. It names the status line and promises of it only what the status says. Why the
 * work is not of this pack is said before it, by the word that measured it.
 */
export const OTHER_PACK = 'Nothing of the render was deleted. Run the status line (node tools/handoff.mjs status): it reads the records and the opening pack of this clone, and says where the work stands and which line comes next, if any.'

/**
 * Order 392, SHOULD 4: what the records of the check and the delivery say of the opening pack the finished work was
 * made with, where that is another one than the stamp names now, or where the check did not pass for the pack of
 * film A. Empty where the records do not say so: then the pack is not the reason, and the word says what it said.
 * A check that did not pass while the stamp named another pack than it names now says nothing of the pack here now.
 * @param {{ checked?: any, delivered?: any, pack?: any }} o the records of the check and the deliver word, and the pack the stamp names now
 */
export function otherPackOfWork({ checked = null, delivered = null, pack = /** @type {any} */ (undefined) }) {
  if (pack === undefined || pack === null) return ''
  const two = (p, none) => `${p ? `another opening pack (${packShort(p)})` : none}, and the stamp of this clone names ${packShort(pack)}`
  if (delivered?.pass === true && !samePack(delivered.pack, pack)) return `the last delivery was of films made with ${two(delivered.pack, 'an opening pack its record does not name')}`
  if (checked?.pass === true && !samePack(checked.pack, pack)) return `the check passed with ${two(checked.pack, 'no opening pack named in its record')}`
  if (checked && checked.pass !== true && typeof checked.otherPack === 'string' && checked.otherPack && samePack(checked.pack, pack)) return `the check did not pass, because ${checked.otherPack}`
  return ''
}

/**
 * Why the upload may not send on the approval that is here. It refuses first while the delivery has not passed.
 * Order 392, SHOULD 4: where the delivery does not stand because the finished work is of another opening pack than
 * the stamp names now, it says so and names the status line, and not the delivery line, which would be refused.
 * @param {{ approval: any, delivered: any, repo: { slug: string } | null, checked?: any, pack?: any }} o
 */
export function uploadApprovalProblems({ approval, delivered, repo, checked, pack = /** @type {any} */ (undefined) }) {
  const line = approveLine('upload')
  if (!deliveryStands(delivered, checked, pack)) {
    const other = otherPackOfWork({ checked, delivered, pack })
    if (other) return [`nothing is sent and no yes for the upload is taken: ${delivered?.pass ? '' : 'the four files are not delivered to the Desktop, and '}${other}. ${OTHER_PACK}`]
  }
  if (!deliveryStands(delivered, checked, pack)) return [`the four files are not delivered to the Desktop yet${delivered?.pass ? ' as they were checked last (the delivery on record is of other files)' : ''}, so nothing is sent and no yes for the upload is taken. Run this line first: node tools/handoff.mjs deliver`]
  if (!approval || approval.what !== 'upload') return [`the upload is not approved on this machine, and nothing is sent. It starts only after Brandon said yes to the question of 2.5, and after his words were copied into this line: ${line}`]
  const out = []
  if (!repo || approval.repo?.slug !== repo.slug) out.push(`his yes names the repository ${approval.repo?.slug ?? 'none'}, and this clone belongs to ${repo?.slug ?? 'no repository the tool knows'}`)
  if (approval.repo?.private !== true) out.push('his yes does not say that the repository is private')
  const now = delivered.files ?? []
  const same = (approval.files ?? []).length === now.length && now.every((f) => (approval.files ?? []).some((a) => a.kind === f.kind && a.bytes === f.bytes && a.sha256 === f.sha256))
  if (!same) out.push('the files that were delivered are not the files his yes names by size and sha256')
  if (!out.length) return []
  return [`the upload is not started, and nothing is sent: ${out.join('. ')}. Ask Brandon the question of 2.5 again. If he says yes, copy his words into this line, then run the upload line again: ${line}`]
}

// ---------------------------------------------------------------------------------------------------------------------
// The room a render still needs.

/**
 * What of the room of a whole render (diskPlan) is still needed when a part of it is done: the chunks that are left,
 * the frames in work while any chunk is left, the films that are not encoded yet with the room to encode them, the
 * copies for the Desktop that are not made yet, and the spare. `desktop` is what the Desktop's own drive must take.
 * @param {{ chunks: number, intermediates: number, inFlight: number, finals: number, encodeRoom: number, spare: number }} plan
 * @param {{ chunksFinished?: number, finalsBytes?: number, deliveredBytes?: number, sameDrive?: boolean }} [done]
 */
export function diskRemaining(plan, { chunksFinished = 0, finalsBytes = 0, deliveredBytes = 0, sameDrive = true } = {}) {
  const leftChunks = Math.max(0, plan.chunks - chunksFinished)
  const intermediates = plan.chunks ? plan.intermediates * (leftChunks / plan.chunks) : 0
  const inFlight = leftChunks ? plan.inFlight : 0
  const finals = Math.max(0, plan.finals - finalsBytes)
  const encodeRoom = finals > 0 ? plan.encodeRoom : 0
  const desktop = Math.max(0, plan.finals - deliveredBytes)
  const copies = sameDrive ? desktop : 0
  return { chunks: plan.chunks, leftChunks, intermediates, inFlight, finals, encodeRoom, copies, desktop, spare: plan.spare, total: intermediates + inFlight + finals + encodeRoom + copies + plan.spare }
}
/** The room the Desktop's own drive must have for what the tool writes there, with a little over. */
export const DESKTOP_SPARE = 256 * 1024 ** 2
/** The words of the wanted room, for a row of the doctor. */
export function remainingText(left) {
  const g = (b) => (b / 1024 ** 3).toFixed(1)
  const head = left.leftChunks === left.chunks ? `${left.chunks} chunks ${g(left.intermediates)}` : `the ${left.leftChunks} of ${left.chunks} chunks that are not on disk yet ${g(left.intermediates)}`
  return `${g(left.total)} GB for what is still to do: ${head}, frames in work ${g(left.inFlight)}, the files still to encode ${g(left.finals)}, room to encode ${g(left.encodeRoom)}, the copies for the Desktop ${g(left.copies)}, spare ${g(left.spare)}`
}

// ---------------------------------------------------------------------------------------------------------------------
// Which finished chunks count.

/**
 * Whether a finished chunk on disk counts for the approved render. It counts only when its record names the build
 * the approved test passed on (the engine, the calibration picture, the renderer string, Chrome's version), when
 * the tool's own ledger says which driver was read before its first frame and that is the test's driver, when its
 * bytes have the sha256 its record names, and when the tool has not rejected this very chunk before. A chunk of
 * the opening is read from the pack and drawn by no card: its bytes and the ledger of rejected chunks are held,
 * and since order 340, addition 2, the build and the pack it was made from (`pack`, the identity of the pack this
 * render reads).
 * @param {{ what: string, record: any, bytesSha: string, identity: Record<string, string>, calibration: string, drawn?: { driver?: string } | null, rejected?: { key: string, time?: string, sha256?: string }[], key: string, allowSoftware?: boolean, pack?: Record<string, string> | null }} o
 * @returns {string} empty when the chunk counts, else why it does not
 */
export function chunkProblem({ what, record, bytesSha, identity, calibration, drawn = null, rejected = [], key, pack = null }) {
  if (!record) return 'it left no record'
  if (rejected.some((r) => r.key === key && r.time === record.time && r.sha256 === record.sha256)) return 'the tool rejected this very chunk before, and a rejected chunk is never taken again'
  if (bytesSha !== record.sha256) return `its bytes are not the ones its record names (sha256 ${String(bytesSha).slice(0, 12)}, the record says ${String(record.sha256).slice(0, 12)})`
  if (what === 'opening') {
    // order 340, addition 2, c: a chunk of the opening is taken again only when it was made by this build from the
    // pack this render reads. A chunk made from another pack, or one whose record names no pack, is drawn again
    if (record.engineHash !== identity.engineHash) return `it was made by engine ${record.engineHash}, and the approved test passed on ${identity.engineHash}`
    if (!samePack(record.pack, pack)) return record.pack ? `it was made from another opening pack (${packShort(record.pack)}) than the one this render reads (${packShort(pack)})` : `its record does not name the opening pack it was made from, and this render reads ${packShort(pack)}`
    return ''
  }
  if (record.engineHash !== identity.engineHash) return `it was drawn by engine ${record.engineHash}, and the approved test passed on ${identity.engineHash}`
  if (!calibration || record.calibration !== calibration) return 'it names another calibration picture than the one the approved test saw'
  if (record.graphics !== identity.renderer) return `it was drawn on "${record.graphics}", and the approved test passed on "${identity.renderer}"`
  const chrome = String(record.browser ?? '').trim().split(/\s+/).pop()
  if (chrome !== identity.chrome) return `it was drawn by browser version ${chrome || 'not recorded'}, and the approved test passed on ${identity.chrome}`
  if (!drawn || typeof drawn.driver !== 'string') return 'the tool holds no record of the driver that was read before its first frame'
  if (drawn.driver !== identity.driver) return `the driver read before its first frame was ${drawn.driver}, and the approved test passed on ${identity.driver}`
  return ''
}

// ---------------------------------------------------------------------------------------------------------------------
// A word whose work was stopped: what the line says, and when its line is not run again.

const RENDER_LINE = 'node tools/handoff.mjs render'
/** The last words of a stop whose line is the next one. */
const carriesPlain = (line) => `Run the same line again and it carries on: ${line}`
/**
 * Order 414 a (2): what the render line does when it is run again cannot be known without a picture: it asks this
 * machine again before it draws. So the stop of a render says that, and does not say as a fact that the line
 * carries on (no dot: the line is its end).
 */
export const RENDER_ASKS_AGAIN = `Run the same line again. It asks this machine again before it draws, and where the machine does not pass it refuses with its reason and draws nothing: ${RENDER_LINE}`
const carriesOn = (line) => (line === RENDER_LINE ? RENDER_ASKS_AGAIN : carriesPlain(line))
/** What stands between the head of a stop that may be run again and its last words. */
const NOTHING_LOST = '. Nothing finished is lost. '
/** The last words of a stop that names no line (no dot: they are its end). */
export const NO_LINE_AGAIN = 'Do not run the line again: stop and give Brandon the report'
/** Order 410, MUST 1: what a stop says before it names the processes on the records that live on and were left. */
export const NOT_ALL_ENDED = 'The tool did not end every process on its records'
/** Order 423 b: the last words of a stop of the render that names the status line (L.STATUS_SAYS ends with them). */
const STATUS_LINE_SAID = 'which line comes next, if any: node tools/handoff.mjs status'

/**
 * Order 405: the sentence of a stop that is on record, as it is said now. A stop is recorded with the words that
 * were true when it was made. Where it is said later and its line would be refused by then (`next` is what
 * L.renderStopNext gives), the words that name the line as the one that carries on give way to `next`. Every other
 * sentence, and every sentence where `next` is empty, is given back as it is, byte for byte, but for two: a stop of
 * the render that was recorded with the words "and it carries on" is said with the words of order 414 a, and
 * (order 423 b) a stop of the render that was recorded with a cause and the status line is said with what is known
 * now, so that it says no cause that is over.
 * @param {string} why the sentence on record
 * @param {{ line: string, next?: string }} now
 */
export function stopSaidNow(why, { line, next = '' }) {
  const text = String(why)
  const now = next || carriesOn(line)
  // a stop of the render that was recorded with the older words is said with the words of order 414 a
  const tail = [carriesOn(line), carriesPlain(line)].find((t) => text.endsWith(t))
  if (tail) return now === tail ? why : `${text.slice(0, -tail.length)}${now}`
  // order 423 b: a stop of the render that ended with the status line says before it the cause that was known when
  // it was recorded. Said later, it says what is known now: the cause of now, or the render line where that line is
  // the next one by now. So no stop says a cause that is over
  const at = text.lastIndexOf(NOTHING_LOST)
  if (line === RENDER_LINE && at >= 0 && text.endsWith(STATUS_LINE_SAID)) return `${text.slice(0, at + NOTHING_LOST.length)}${now}`
  return why
}

/**
 * The words whose stops are held to their frames. The word of the tool's own tests for work that stands still
 * (L.STILL_TEST_WORD) is held to the render's row, so that the row is walked on the command line by a stand-in.
 */
export const stopsByFrames = (cmd) => cmd === 'render' || cmd === 'still-test'

/**
 * What the line says of a word whose work was found gone, or was ended here because it gave no sign of life. Every
 * such stop is a FAIL with a report of its own, and the next line carries on. The tool counts the stops in a row
 * itself: a word that may be run once more is not run a third time, a render is not run again after two stops with
 * no more frames done in between, and an upload not after its third stop in a row.
 * @param {{ cmd: string, stops: number, how: 'gone' | 'silent' | 'still', minutes?: number, line: string, made?: boolean, seconds?: number, last?: string, tools?: { name: string, last?: string, noMove?: boolean }[], next?: string, left?: string }} p
 *   `stops` counts this stop too; `made: false` says that the frames on disk were counted at this stop and at the
 *   stop before, and are no more now than then (a render only, order 418 a);
 *   `next` (order 405) is said in place of the line that carries on, where that line would be refused now;
 *   `tools` (order 410, MUST 5) are the tools that stood still, each with its name and the last line it wrote
 *   itself ('' where it wrote none), and `noMove` (MUST 2) where that line tells of no work and was no move;
 *   `left` (order 430 c; order 410, MUST 1) names each process on the records that lives on and was left, with its
 *   number and why: the stop of every kind names them then and names no line, whatever its count
 * @returns {{ again: boolean, why: string }}
 */
export function stopVerdict({ cmd, stops, how, minutes = 0, line, made = true, seconds = 0, last: said = '', tools = [], next = '', left = '' }) {
  // order 396: work that stood still and was ended by the tool itself. `seconds` is how long nothing moved, `last`
  // the last line the started tool wrote. Order 430 c: the sweep looked at each process until it was gone before
  // this is said; `left` names what lives on and was left, each with its number and why, and then no end is said
  const span = seconds >= 120 ? `${Math.round(seconds / 60)} min` : `${Math.round(seconds)} s`
  const flat = (text, most) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, most)
  const lastLine = flat(said, 240)
  // Order 410, MUST 5: the tool that stood still is named, and the line is its own: the last one that this tool
  // wrote, or the words that it wrote none. A line of a tool that had ended before is never said here. Where more
  // than one tool was at work, each is named with its own. A caller that names no tool gets the words of before
  const named = (Array.isArray(tools) ? tools : []).map((t) => ({ name: flat(t?.name, 160), last: flat(t?.last, 240), noMove: t?.noMove === true })).filter((t) => t.name)
  // Order 410, MUST 2: a tool whose last line tells of no work (it waits for the lock of the clone, or a frame is
  // overdue) did write lines while nothing moved. The sentence says so, and does not say that it wrote no line
  const noLine = named.some((t) => t.noMove && t.last) ? 'no line of the tool it had started but lines that say it waits or that a frame is overdue' : 'no line of the tool it had started'
  const wrote =
    named.length === 1
      ? `The tool that stood still: ${named[0].name}. ${named[0].last ? `The last line that tool wrote: "${named[0].last}"` : 'That tool wrote no line'}`
      : named.length > 1
        ? `The tools that stood still: ${named.map((t) => `${t.name} (${t.last ? `its last line: "${t.last}"` : 'it wrote no line'})`).join('; ')}`
        : `The last line that tool wrote: ${lastLine ? `"${lastLine}"` : 'none'}`
  // order 410, MUST 1 (ruling 2 g): what lives on and was left, with no dot at its end
  const leftSaid = String(left ?? '').replace(/[.\s]+$/, '')
  const still = `it stood still: nothing moved for ${span} (${noLine}, no new frame, no file of the work that grew), ${leftSaid ? `and the tool did not end every process on its records: ${leftSaid}` : 'so the tool ended it and the browsers it had recorded'}. ${wrote}`
  const what = how === 'still' ? still : how === 'silent' ? `it gave no sign of life for ${minutes} min and was ended here` : 'its process is gone (the machine slept or restarted, or the process was ended)'
  // a stop of work that was found gone, or was ended for its silence, names what was left in a sentence of its own
  const head = `"${cmd}" was stopped before it ended: ${what}${leftSaid && how !== 'still' ? `. ${NOT_ALL_ENDED}: ${leftSaid}` : ''}`
  const upload = cmd === 'upload' || cmd === 'upload-test'
  const byFrames = stopsByFrames(cmd)
  const last = byFrames ? stops >= 2 && !made : upload ? stops >= 3 : stops >= 2
  // order 405: `next` is what the stop says in place of the line that carries on, where that line would be refused
  // Order 410, MUST 1 (ruling 2 g): where a process on the records lives on and was left, the stop names it and
  // names no line, so that nothing is carried on beside it. It is not the last stop by its count: the status
  // names the line again once that process lives no more
  if (!last && leftSaid) return { again: true, why: `${head}${NOTHING_LOST}${NO_LINE_AGAIN}` }
  if (!last) return { again: true, why: `${head}${NOTHING_LOST}${next || carriesOn(line)}` }
  const count = byFrames ? `This is stop ${stops} in a row, and no more frames were done since the stop before` : `This is stop ${stops} in a row`
  return { again: false, why: `${head}. ${count}${NOTHING_LOST}${NO_LINE_AGAIN}` }
}
