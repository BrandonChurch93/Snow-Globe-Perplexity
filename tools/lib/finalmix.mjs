import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readJson, rel, writeJson } from './paths.mjs'
import { engineHash, fileSha, sha256 } from './hashes.mjs'
import { AUDIO, KEPT, LEDGER, PRESSES, RATE, STEPS, TYPING, cfg, encodeWav, ffmpegLoudness, holdUnder, mixFilm, peak, setNames, stepDoneFrames } from './audio.mjs'

// The mix of one film as `npm run mix` makes it, and the gate of the final mix (order 352, M3).
//
// The final mix used to write as it went: a film with keys missing, with the film's own Send where the set's belongs or
// with a level outside its band took the place of the last good one, and the record said so only to someone who read it.
// Now the final mix writes beside its files (film-a.new.wav beside film-a.wav, and so on) and moves the new ones into
// place only when every check has passed:
//   1. before a sound is read: the carried files of the opening are in the workspace, each with the sha256 its record
//      names (audio/kept/typing/set.json);
//   2. in the finished film A: every key, both ticks of the level change and Send are placed on the frames the cut
//      names, from the files it names; the film's own Send take is neither loaded nor laid; and the three level checks
//      of the opening are inside their limits. The limits are the meters' own (TYPING and PRESSES in audio.mjs): the
//      gate reads the answer each meter gave (`inside`) and the limits it gave it against (`wanted`), and holds no
//      number of its own;
//   3. decisions 435 and 437, in the finished film A: one tick of a build step on each frame on which a step ticks off
//      (`opening.steps` of the cut from the second on, then `opening.lastDone`) and on no other frame, from the file of
//      STEPS, each from the first sample of its frame, and each inside its limit by its own true peak.
// A check that fails throws a Refusal with one plain line; the files written beside are taken away, and the old final
// files, their records and the ledger are as they were. A blockout or a candidate mix is a diagnostic and is not gated.
//
// Order 365, rulings C and D. One final mix at a time on one destination, and a publication that says where it stopped:
//   C. a lock (final-mix.lock in the folder of the finals) is taken before anything is staged and held through the
//      gate, the moves into place, the ledger and the cleanup. It is given back on a pass, a refusal and an error
//      alike. A run that finds it held stops with one line and writes nothing. The lock is made by an exclusive create
//      and records the process, its start as the system counts it, the machine and the time. It counts as left by a run
//      that died only when it names this machine and that process no longer runs here (no process has its number, or
//      the one that has it started at another moment); then it is taken over with one printed line, one run at a time.
//      A lock of another machine, or one that cannot be read, counts as held: a person takes it away.
//      The names beside stay the same for every run (film-a.new.wav and so on): under the lock one run stages at a time.
//   D. the ledger is written beside itself and moved into place, as the finals are. Before the first move a marker
//      (final-mix.publishing.json beside the finals) names every staged file with its sha256; it goes after the last
//      move, which is the ledger's. A run that finds a marker does not mix: it stops with one line that names the
//      marker and says for each final whether the new or the old one stands. Finishing the moves is left to a person:
//      this tool does not finish them by itself.
//
// Order 370, rulings 2 to 6:
//   2. the lock is given back in a finally of its own. A staged file that cannot be taken away is said in one line that
//      names it, stops neither the others nor the return of the lock, and the run ends with its first error.
//   3. a lock whose record cannot be trusted (a field missing, a process start that is not a well formed number) counts
//      as held, as one that cannot be read does.
//   4. a folder of the finals that cannot be written is one plain line, a Refusal, and no stack.
//   5. the line of an interrupted publication names every staged file still on disk and tells two ways apart: discard
//      (which files to remove, then mix again) and finish by hand (which staged file goes where, each checked first
//      against the sha256 the marker names). The tool still finishes nothing by itself.
//   6. what else writes a mix's line to the ledger (a candidate, tools/mix.mjs) does it through underFinalLock below:
//      under this lock, after the same look for a marker, with the ledger written beside and moved.
//
// Order 378, the rest of rulings 2, 3 and 5:
//   1. nothing inside a cleanup throws out of it. What a leftover is, is learned without following a link and inside a
//      guard of its own; every staged path is tried; one line names every leftover; a line that cannot be said is lost
//      and the error of the run is not. The same holds for the takeover file and for the return of the lock.
//   2. a start is well formed only as the writer writes it: digits with no zero in front, or the one digit 0.
//   3. what stands at a staged name or at a final's name and is no ordinary file that can be read (a folder, a link, a
//      file without leave to read) throws nothing: it closes the second way with its name and why, and the first way
//      names it too.

const show = (f) => path.relative(rel(), f).split(path.sep).join('/')

export class Refusal extends Error {}

// Order 453. The name of the plan a cut list was made from, or null: the cut list of the config's film names none. The
// name is the folder a plan's mixes are written to, so it is what the cut's tool takes as the id of a plan
// (tools/cut.mjs): small letters, digits and hyphens, the first no hyphen, and nothing else: no dot, no slash, no name
// that climbs out of the folder. Here it is at most 64 of them as well.
const PLAN_NAME = /^[a-z0-9][a-z0-9-]*$/
export const planName = (cut) => (typeof cut?.plan === 'string' && cut.plan.length <= 64 && PLAN_NAME.test(cut.plan) ? cut.plan : null)

/** The same file beside itself: film-a.wav as film-a.new.wav, film-a.json as film-a.new.json. */
export const besideOf = (f) => f.replace(/\.(wav|json)$/, '.new.$1')

// One film mixed and written. `side` says where each file is written (itself, or beside itself for the final mix);
// nothing is taken away and no ledger is written here: the caller gets the old stem to drop and the ledger's line.
export function mixOne({ cut, cutFile, name, which, candidate, musicFile = null, out, stem = null, skip = [], gains = {}, keptDir = null, mapsDir = null, measure = ffmpegLoudness, side = (f) => f }) {
  const lines = []
  const drops = []
  const t0 = Date.now()
  const r = mixFilm({ cut, which, candidate, musicFile, skip, gains, ...(keptDir ? { keptDir } : {}), ...(mapsDir ? { mapsDir } : {}) })
  const bytes = encodeWav(r.audio)
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(side(out), bytes)
  const hash = sha256(bytes)
  const measured = measure(side(out))
  let stemSha = null
  let stemHeld = null
  if (stem && peak(r.music) > 0) {
    // Order 482, S3: the music alone is written under the film's ceiling. Under it the bytes are the mix's own, as they
    // always were; over it the places that stand over are taken down and the record says so (`holdUnder`).
    const under = holdUnder(r.music, cfg.audio.truePeakDb)
    const sb = encodeWav(under.audio)
    fs.writeFileSync(side(stem), sb)
    stemSha = sha256(sb)
    stemHeld = under.held
  } else if (stem) drops.push(stem)
  const record = {
    name,
    file: path.basename(out),
    which,
    candidate,
    args: { skip, gains, music: musicFile ? show(musicFile) : null },
    cutlist: { sha256: fileSha(cutFile), source: cut.source ?? null, seconds: cut.seconds, frameCount: cut.frameCount, ...(planName(cut) ? { plan: planName(cut), file: show(cutFile) } : {}) },
    ...r.report,
    measuredByFfmpeg: measured,
    sha256: hash,
    musicStem: stemSha ? { file: path.basename(stem), sha256: stemSha, ...(stemHeld ? { held: stemHeld } : {}) } : null,
    engineHash: engineHash(),
    time: new Date().toISOString(),
  }
  writeJson(side(out.replace(/\.wav$/, '.json')), record)
  const entry = { sha256: hash, lufs: measured.lufs, truePeakDb: measured.truePeakDb, candidate, which, time: record.time }
  const m = r.report.master
  lines.push(`${show(out)} · film ${which.toUpperCase()}, ${r.report.seconds} s${r.report.openingSeconds ? `, of which the opening is ${r.report.openingSeconds} s` : ''}, ${((Date.now() - t0) / 1000).toFixed(1)} s to mix`)
  lines.push(`  placed: ${r.report.placed.length} cues and ambience beds · music: ${r.report.music.source}${r.report.music.end ? `, ${r.report.music.end}` : ''}`)
  if (r.report.skipped.length) lines.push(`  skipped: ${r.report.skipped.map((s) => `${s.cue} (${s.why})`).join(', ')}`)
  if (r.report.laid?.length) lines.push(`  laid by decision 141, not kept, the cue open: ${r.report.laid.map((l) => `${l.cue} (${l.times} ${l.times === 1 ? 'time' : 'times'})`).join(', ')}`)
  const ty = r.report.typing
  if (ty && (ty.keys || ty.taps)) {
    lines.push(`  typing: ${ty.taps} key sounds for ${ty.keys} keys, ${ty.withoutKey ? `${ty.withoutKey} WITHOUT A KEY` : 'none without a key'}${ty.keysWithoutTap ? `, ${ty.keysWithoutTap} KEYS WITH NO SOUND` : ''}; each begins on the sample of its own frame (the furthest ${ty.largestOffsetSamples} samples off), ${Object.keys(ty.files).length} files, the same file twice in a row ${ty.sameFileTwice} times, at ${ty.gainDb} dB before the master`)
    const lv = ty.level
    if (lv) lines.push(`  typing in the finished film, ${lv.from} s to ${lv.to} s${lv.alone ? ', where nothing else sounds' : ''}: the loudest three seconds ${lv.shortTermLufs} LUFS short term (wanted ${lv.wanted.shortTermLufs} within ${lv.wanted.withinLu}), true peak ${lv.truePeakDb} dB (limit ${lv.wanted.maxTruePeakDb})${lv.send ? `, Send ${lv.send.truePeakDb} dB, ${lv.send.overKeysDb} dB over the keys` : ''}${lv.inside ? '' : ' · OUTSIDE WHAT IS ASKED'}`)
  }
  const lc = r.report.levelChange
  if (lc && lc.presses) lines.push(`  level change: ${lc.laid} ticks for ${lc.presses} presses at ${lc.gainDb} dB before the master${lc.ticks.length ? `; in the finished film ${lc.ticks.map((t) => `frame ${t.frame} (${t.at} s) true peak ${t.truePeakDb} dB`).join(', ')} (wanted ${lc.wanted.truePeakDb} within ${lc.wanted.withinDb})` : ''}${lc.inside && lc.laid === lc.presses ? '' : ' · OUTSIDE WHAT IS ASKED'}`)
  const bs = r.report.buildSteps
  if (bs && bs.steps) lines.push(`  build steps: ${bs.laid} ticks for ${bs.steps} steps ticked off, at ${bs.gainDb} dB before the master${bs.ticks.length ? `; in the finished film ${bs.ticks.map((t) => `frame ${t.frame} (${t.at} s) own true peak ${t.truePeakDb} dB${t.alone ? '' : `, ${t.togetherTruePeakDb} dB together with ${t.with.join(' and ')}`}`).join(', ')} (the own true peak wanted ${bs.wanted.truePeakDb} within ${bs.wanted.withinDb})` : ''}${bs.inside && bs.laid === bs.steps ? '' : ' · OUTSIDE WHAT IS ASKED'}`)
  const sn = r.report.send
  if (sn && sn.presses) lines.push(`  Send: ${sn.laid} of the set for ${sn.presses} ${sn.presses === 1 ? 'press' : 'presses'} at ${sn.gainDb} dB before the master, the film's own take laid ${sn.ownTakeLaid} times${sn.sends.length ? `; in the finished film ${sn.sends.map((s) => `${s.file} on frame ${s.frame} (${s.at} s)${s.alone ? ', where nothing else sounds' : ''}: the loudest ${sn.wanted.windowSeconds} s ${s.loudestLufs} LUFS (wanted ${sn.wanted.lufs} within ${sn.wanted.withinLu}), true peak ${s.truePeakDb} dB (under ${sn.wanted.maxTruePeakDb})`).join(', ')}` : ''}${sn.inside && sn.laid === sn.presses ? '' : ' · OUTSIDE WHAT IS ASKED'}`)
  if (m.silent) lines.push('  the mix is silent: nothing was placed')
  else {
    lines.push(`  level: ${m.gainDb} dB of gain, the limiter took off at most ${m.limiterReductionDb} dB, ${m.passes} passes`)
    lines.push(`  measured by ffmpeg: ${measured.lufs} LUFS (wanted ${cfg.audio.filmLoudnessLufs}), true peak ${measured.truePeakDb} dB (limit ${cfg.audio.truePeakDb}), range ${measured.lra} LU`)
    if (m.encoded) {
      const gave = m.encoded.gaveWay ?? []
      lines.push(`  as ${m.encoded.codec} at ${m.encoded.kbps} kbit/s: true peak ${m.encoded.truePeakDb} dB; ${gave.length ? `the wav gives way in ${gave.length} place${gave.length === 1 ? '' : 's'} of 5 ms where the encoder overshoots (${gave.slice(0, 6).map((g) => `${g.db} dB at ${g.at} s`).join(', ')}${gave.length > 6 ? ', ...' : ''})` : 'the encoder overshoots nowhere'}${m.encoded.roomDb ? `, and the whole film stays ${m.encoded.roomDb} dB lower under the limit` : ''}`)
    }
    const parts = r.report.music.parts.filter((p) => p.fromBar !== undefined)
    if (parts.length) lines.push(`  music: ${parts.map((p) => `${p.id} bars ${p.fromBar} to ${p.toBar}${p.sections > 1 ? ` through ${p.sections} sections` : ''}${p.centredByDb ? `, centred by ${p.centredByDb} dB` : ''}`).join(' · ')}`)
    // Order 453: what the cut list of a plan can ask that the film's never did, each said in a line of its own.
    for (const w of r.report.music.without ?? []) lines.push(`  no music from ${w.from} s to ${w.to} s: ${w.why}`)
    for (const sh of r.report.music.short ?? []) lines.push(`  ${sh.id} is shorter than its place: ${sh.asked} s are asked of it from ${sh.at} s on and it holds ${sh.has} s from that bar to its end, so the film has no music from ${sh.noMusicFrom} s to ${sh.noMusicTo} s`)
    const together = new Map()
    for (const p of r.report.placed) if (p.globes > 1) together.set(`${p.shot} ${p.at}`, [...(together.get(`${p.shot} ${p.at}`) ?? []), p])
    for (const list of together.values()) {
      const each = [...new Map(list.map((p) => [p.globe, p])).values()].sort((x, y) => x.index - y.index)
      lines.push(`  ${each.length} globes at once at ${list[0].at} s (${[...new Set(list.map((p) => p.cue))].join(', ')}): each globe's cues ${-list[0].groupDb} dB under one globe's, from left to right ${each.map((p) => `${p.globe} after ${p.stepMs} ms at place ${p.place}`).join(', ')}`)
    }
    const l = r.report.landings
    if (l.at.length > 1) lines.push(`  landings, first ${l.firstMomentSeconds * 1000} ms: ${l.afterDb.join(', ')} dB (${l.spreadDb} dB apart; ${l.beforeDb.join(', ')} before trims of ${l.trimsDb.join(', ')} dB)`)
    lines.push(`  left over right: ${r.report.channels.leftOverRightDb} dB`)
  }
  if (stemSha) lines.push(`  music alone: ${show(stem)}${stemHeld ? `, held under the film's ceiling of ${stemHeld.ceilingDb} dB: its true peak was ${stemHeld.truePeakWasDb} dB, ${stemHeld.overByDb} dB over, and is ${stemHeld.truePeakDb} dB; the limiter took off at most ${stemHeld.mostTakenOffDb} dB, over ${stemHeld.heldSeconds} s between ${stemHeld.from} s and ${stemHeld.to} s, and nothing else of it was changed` : ''}`)
  lines.push(`  sha256 ${hash}`)
  return { record, lines, drops, ledger: [show(out), entry] }
}

/** The carried files of the opening against their record: null, or one line. Only the record and the files are read. */
export function carriedProblem({ keptDir = KEPT } = {}) {
  const dir = path.join(keptDir, TYPING.dir)
  const file = path.join(dir, 'set.json')
  if (!fs.existsSync(file)) return `the record of the carried files is not there (${show(file)})`
  const files = readJson(file).files ?? []
  const asked = setNames().map((n) => `${n}.wav`)
  const lacking = asked.filter((n) => !files.some((f) => f.name === n))
  if (lacking.length || files.length !== asked.length) return `${show(file)} names ${files.length} files where the opening lays ${asked.length}${lacking.length ? ` (it does not name ${lacking.join(', ')})` : ''}`
  for (const f of files) {
    const wav = path.join(dir, f.name)
    if (!fs.existsSync(wav)) return `${show(wav)} is not there: the opening lays the ${asked.length} carried files, each as ${show(file)} names it`
    const has = fileSha(wav)
    if (has !== f.sha256) return `${show(wav)} is not the file its record names: its sha256 is ${has}, and ${show(file)} names ${f.sha256}`
  }
  return null
}

// What the opening lays from the set and how many of each: a key for every character of the prompt, the two presses of
// the level change (the control, then the level), and Send.
const LAID = () => [
  { cue: TYPING.cue, one: 'key', many: 'keys', count: cfg.intro.prompt.length },
  { cue: PRESSES.level.cue, one: 'tick of the level change', many: 'ticks of the level change', count: 2 },
  { cue: PRESSES.send.cue, one: 'Send', many: 'Send', count: 1 },
]

/**
 * Decisions 435 and 437. The ticks of the build steps in film A's report against the frames on which a step ticks off in
 * the cut (stepDoneFrames: `opening.steps` from the second on, then `opening.lastDone`): null, or one line. As many
 * steps as the config has and a frame on which the last is done; one tick on each of those frames and none on another,
 * the first frame of `opening.steps` too; each the file of STEPS from the first sample of its frame; each tick's own
 * true peak inside the limit, by the meter's answer and by the readings themselves; and, where another sound lies in a
 * tick's samples, its name and the reading of all together in the report.
 */
export function stepsProblem(report, cut, rate = RATE) {
  const named = cut.opening?.steps ?? []
  const count = (cfg.intro.steps ?? []).length
  const many = 'ticks of the build steps'
  if (named.length !== count) return `the cut names ${named.length} build steps in the opening, and the opening has ${count}`
  if (!Number.isInteger(cut.opening?.lastDone)) return `the cut names ${count} build steps in the opening and no frame on which the last of them is done (opening.lastDone), so the last check mark has no tick`
  const frames = stepDoneFrames(cut.opening)
  const bs = report.buildSteps
  if (!bs) return 'the report of film A names no ticks of the build steps'
  const ticks = bs.ticks ?? []
  for (const [i, frame] of frames.entries()) {
    const what = `tick of a build step ${i + 1} (${STEPS.file} on frame ${frame})`
    const on = ticks.filter((t) => t.frame === frame)
    if (!on.length) return `${what} is not placed: ${frames.filter((f) => ticks.some((t) => t.frame === f)).length} of ${count} ${many} are placed on the frames the cut names`
    if (on.length > 1) return `${what} is placed ${on.length} times`
    if (on[0].file !== STEPS.file) return `${what} is placed as ${on[0].file}, not as the file of the build steps`
    if (on[0].sample !== Math.round((frame * rate) / cut.fps)) return `${what} begins on sample ${on[0].sample}, not on the first sample of its frame (${Math.round((frame * rate) / cut.fps)})`
  }
  const off = ticks.find((t) => !frames.includes(t.frame))
  if (off) return `a tick of a build step is placed on frame ${off.frame}, which is no frame on which a step ticks off in the cut (${frames.join(', ')})`
  if (ticks.length !== count || bs.laid !== count || bs.steps !== count) return `${ticks.length} ${many} are placed (the report counts ${bs.laid} for ${bs.steps} steps), and the cut names ${count}`
  const within = (t) => Number.isFinite(t.truePeakDb) && Math.abs(t.truePeakDb - STEPS.truePeakDb) <= STEPS.withinDb
  if (bs.inside !== true || !ticks.every(within)) return `the ticks of the build steps read ${ticks.map((t) => t.truePeakDb).join(', ')} dB true peak of their own, outside their limits (${bs.wanted?.truePeakDb} dB within ${bs.wanted?.withinDb})`
  const bare = ticks.find((t) => t.alone !== true && !(Array.isArray(t.with) && t.with.length && Number.isFinite(t.togetherTruePeakDb)))
  if (bare) return `the tick of a build step on frame ${bare.frame} does not sound alone, and the report names no other sound there or no true peak of all together`
  return null
}

/** Film A's report against the cut and against the meters' own answers: null, or one line. */
export function gateProblem(report, cut, rate = RATE) {
  const cues = cut.opening?.cues ?? []
  for (const w of LAID()) {
    const named = cues.filter((c) => c.cue === w.cue)
    const placed = (report.placed ?? []).filter((p) => p.cue === w.cue && p.file !== undefined)
    if (named.length !== w.count) return `the cut names ${named.length} ${w.many} in the opening, and the opening has ${w.count}`
    for (const [i, c] of named.entries()) {
      const what = `${w.one}${w.count > 1 ? ` ${i + 1}` : ''} (${c.file ?? 'no file'} on frame ${c.frame})`
      const p = placed.find((q) => q.frame === c.frame)
      if (!p) return `${what} is not placed: ${named.filter((d) => placed.some((q) => q.frame === d.frame)).length} of ${w.count} ${w.many} are placed on the frames the cut names`
      if (p.file !== c.file || p.class !== c.class) return `${what} is placed as ${p.file}, not as the file the cut names`
      if (p.sample !== Math.round((c.frame * rate) / cut.fps)) return `${what} begins on sample ${p.sample}, not on the first sample of its frame (${Math.round((c.frame * rate) / cut.fps)})`
    }
    if (placed.length !== w.count) return `${placed.length} ${w.many} are placed, and the cut names ${w.count}`
  }
  const send = report.send
  const own = Object.keys(report.inputs ?? {}).filter((k) => k === PRESSES.send.cue || k === `laid:${PRESSES.send.cue}`)
  if (!send || send.ownTakeLaid !== 0) return `the film's own Send take is laid ${send?.ownTakeLaid ?? 'an unknown number of'} times, and the opening lays ${cfg.intro.presses.send} of the carried set alone`
  if (own.length) return `the film's own Send take is loaded (${own.join(', ')}), and the opening lays ${cfg.intro.presses.send} of the carried set alone`
  const ty = report.typing?.level
  if (!ty) return 'the typing could not be read in the finished film A (the mix is silent)'
  if (ty.inside !== true) return `the typing's loudest ${TYPING.windowSeconds} seconds read ${ty.shortTermLufs} LUFS short term with a true peak of ${ty.truePeakDb} dB, outside its limits (${ty.wanted.shortTermLufs} LUFS within ${ty.wanted.withinLu}, no peak over ${ty.wanted.maxTruePeakDb} dB)`
  const lc = report.levelChange
  if (!lc || lc.inside !== true) return `the ticks of the level change read ${(lc?.ticks ?? []).map((t) => t.truePeakDb).join(' and ')} dB true peak, outside their limits (${lc?.wanted.truePeakDb} dB within ${lc?.wanted.withinDb})`
  const steps = stepsProblem(report, cut, rate)
  if (steps) return steps
  if (send.inside !== true) return `Send reads ${send.sends.map((s) => `${s.loudestLufs} LUFS over its loudest ${send.wanted.windowSeconds} s with a true peak of ${s.truePeakDb} dB`).join(' and ')}, outside its limits (${send.wanted.lufs} LUFS within ${send.wanted.withinLu}, the peak under ${send.wanted.maxTruePeakDb} dB)`
  return null
}

export const LOCK_NAME = 'final-mix.lock'
export const MARKER_NAME = 'final-mix.publishing.json'

// Order 378, ruling 2. The one form a start is written and read in: the digits the system gives, with no zero in front
// unless it is the one digit 0. A start in any other form is not one this tool wrote.
const START_FORM = /^(0|[1-9][0-9]*)$/

// Order 386, part 1. The system counts a start in an unsigned count of 64 bits (proc(5), field 22: `starttime %llu`),
// so it gives none larger than this one. Digits that say more are not a start this tool wrote, and they prove nothing
// about the process they name. A start is weighed as a whole number of any size, never as a float and never as a text:
// with no zero in front, more digits than the largest count has are a larger number, and as many are compared whole.
const START_MOST = 18446744073709551615n
const inForm = (start) => typeof start === 'string' && START_FORM.test(start) && start.length <= String(START_MOST).length && BigInt(start) <= START_MOST

// The start of a process as the system counts it (Linux: field 22 of /proc/PID/stat), or null where it cannot be read
// or is not in that one form.
const startOf = (pid) => {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
    const start = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? null
    return inForm(start) ? start : null
  } catch {
    return null
  }
}

const runsHere = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code !== 'ESRCH'
  }
}

const LOCK_FIELDS = { pid: 'its process', start: 'the start of its process', host: 'its machine', since: 'its time' }

/**
 * Order 370, ruling 3. Null where a lock's record is one a final mix writes: a process (a whole number), its start (the
 * digits the system gives, or null on a machine that gives none), a machine and a time. Else what is wrong, in a few words.
 * Order 378, ruling 2: the digits of a start have no zero in front, as the writer writes them; "0123" is not "123".
 * Order 386, part 1: and they say no more than the system's counter can hold; forty nines are not a start.
 */
export function lockProblem(lock) {
  if (lock === null || typeof lock !== 'object' || Array.isArray(lock)) return 'it is not a record'
  const missing = Object.keys(LOCK_FIELDS).filter((k) => !Object.hasOwn(lock, k))
  if (missing.length) return `it does not name ${missing.map((k) => LOCK_FIELDS[k]).join(', ')}`
  if (!Number.isInteger(lock.pid) || lock.pid < 1) return 'its process is not a whole number'
  if (lock.start !== null && !inForm(lock.start)) return 'the start of its process is not a well formed number'
  if (typeof lock.host !== 'string' || lock.host === '') return 'its machine is not a name'
  if (typeof lock.since !== 'string' || lock.since === '') return 'its time is not written'
  return null
}

/** True only where the lock's record can be trusted, names this machine, and the process it names no longer runs here. */
export function leftByADeadRun(lock) {
  if (lockProblem(lock) !== null || lock.host !== os.hostname()) return false
  if (!runsHere(lock.pid)) return true
  const now = startOf(lock.pid)
  return lock.start !== null && now !== null && now !== lock.start
}

// Order 378, ruling 1. A line said from a catch or a finally: where it cannot be said it is lost, and nothing is thrown,
// so the run ends with the error or the refusal it had.
const sayQuietly = (say, line) => {
  try {
    say(line)
  } catch {
    // the line is lost; the error of the run is not
  }
}

// Order 378, ruling 1. What could not be taken away, in a few words, learned without following a link and inside a guard
// of its own. Where nothing can be learned, the removal's own error code stands for it.
const leftoverWords = (file, e) => {
  const code = e?.code ?? 'an error'
  let st = null
  try {
    st = fs.lstatSync(file, { throwIfNoEntry: false }) ?? null
  } catch {
    st = null
  }
  if (st?.isDirectory()) return 'a folder, which this tool does not take away'
  if (st?.isSymbolicLink()) return `a link, which could not be removed: ${code}`
  if (st?.isFile()) return `a file, which could not be removed: ${code}`
  return `it could not be removed: ${code}`
}

// Takes the lock of the final destination or throws a Refusal with one line. Gives back the function that returns it.
// `again` is what the line tells the reader to run once the way is free.
function takeLock(dir, say, again = 'run the final mix again') {
  const file = path.join(dir, LOCK_NAME)
  const text = `${JSON.stringify({ pid: process.pid, start: startOf(process.pid), host: os.hostname(), since: new Date().toISOString() })}\n`
  // Order 370, ruling 4: a folder that cannot be written is a refusal in one plain line, not an error with a stack.
  const closed = (e) => (['EACCES', 'EPERM', 'EROFS'].includes(e.code) ? new Refusal(`the folder ${show(dir)} cannot be written (${e.code}), so the lock ${LOCK_NAME} could not be made in it and this run mixed and wrote nothing; make that folder writable for the user who runs the mix, then ${again}`) : e)
  const create = (f) => {
    try {
      fs.writeFileSync(f, text, { flag: 'wx' })
      return true
    } catch (e) {
      if (e.code !== 'EEXIST') throw closed(e)
      return false
    }
  }
  const read = () => {
    try {
      return fs.readFileSync(file, 'utf8')
    } catch {
      return null
    }
  }
  const heldLine = (was) => {
    let lock = null
    try {
      lock = JSON.parse(was ?? '')
    } catch {
      lock = null
    }
    // Order 370, ruling 3: a record that cannot be trusted is not read out as if it could: the line says what is wrong.
    const wrong = lock === null ? null : lockProblem(lock)
    const who = lock === null ? 'a run that has not said who it is' : wrong ? `a record that cannot be trusted: ${wrong}` : `process ${lock.pid} on ${lock.host === os.hostname() ? 'this machine' : `another machine (${lock.host})`}, since ${lock.since}`
    return { lock, line: `another final mix holds ${show(file)} (${who}), so this run mixed and wrote nothing; if that run is gone, take that file away and ${again}` }
  }
  try {
    fs.mkdirSync(dir, { recursive: true })
  } catch (e) {
    throw closed(e)
  }
  if (!create(file)) {
    const was = read()
    const { lock, line } = heldLine(was)
    if (!leftByADeadRun(lock)) throw new Refusal(line)
    // One run at a time takes a dead lock over: the second file is made by an exclusive create too.
    const over = `${file}.takeover`
    if (!create(over)) throw new Refusal(`another final mix is taking ${show(file)} over (${show(over)} is there), so this run mixed and wrote nothing; if no run is, take that file away and ${again}`)
    try {
      if (read() !== was) throw new Refusal(heldLine(read()).line)
      fs.rmSync(file, { force: true })
      if (!create(file)) throw new Refusal(heldLine(read()).line)
    } finally {
      // Order 378, ruling 1: a takeover file that cannot be taken away is said in one line and takes the place of no
      // refusal and of no error.
      try {
        fs.rmSync(over, { force: true })
      } catch (e) {
        sayQuietly(say, `the takeover file ${show(over)} could not be taken away (${e.code ?? 'an error'}): it is left on disk. Take that file away by hand: while it stands, no final mix takes over a lock that a dead run left`)
      }
    }
    say(`${show(file)} was left by a final mix that no longer runs on this machine (process ${lock.pid}, since ${lock.since}): this run takes the lock over`)
  }
  // Order 370, ruling 2: the return of the lock never throws, so the run ends with its own first error. A lock that
  // could not be taken away is said in one line; the next run finds it left by a run that no longer runs.
  return () => {
    try {
      if (read() === text) fs.rmSync(file, { force: true })
    } catch (e) {
      sayQuietly(say, `the lock ${show(file)} could not be taken away (${e.code ?? e.message}): it is left on disk. Take that file away by hand`)
    }
  }
}

// Order 378, ruling 3. What stands at a name, learned without a throw and without following a link: null where nothing
// stands, { sha } for an ordinary file that can be read, else { odd, as }: what it is, as the line says it of a path
// (odd) and beside a path in the first way (as).
const standsAt = (file) => {
  let st
  try {
    st = fs.lstatSync(file, { throwIfNoEntry: false })
  } catch (e) {
    const code = e.code ?? 'an error'
    return { odd: `cannot be looked at (${code})`, as: `it cannot be looked at: ${code}` }
  }
  if (!st) return null
  if (st.isDirectory()) return { odd: 'is a folder, not a file', as: 'a folder, which this tool does not take away: a person has to' }
  if (st.isSymbolicLink()) return { odd: 'is a link, not a file', as: 'a link' }
  if (!st.isFile()) return { odd: 'is not an ordinary file', as: 'not an ordinary file' }
  try {
    return { sha: fileSha(file) }
  } catch (e) {
    const code = e.code ?? 'an error'
    return { odd: `cannot be read (${code})`, as: `a file that cannot be read: ${code}` }
  }
}

// What a marker says of a publication that was interrupted, for each final: whether the new or the old one stands.
// Order 370, ruling 5: the line names every staged file that is still on disk, also one whose final already matches,
// and tells two ways apart. One, discard: the marker and every staged file are removed, each named, and the final mix
// is run again. Two, finish by hand: which staged file goes onto which final, each checked first against the sha256
// the marker names for it. Where a staged file is missing or is not the one the marker names, the second way is closed
// and the line says why. This tool takes neither way by itself.
// Order 378, ruling 3: what stands at a staged name or at a final's name is looked at without a throw (standsAt). What
// is no ordinary file that can be read closes the second way with its name and why, and the first way names it too.
function interruptedLine(markerFile, ledgerFile) {
  const dir = path.dirname(markerFile)
  let marker = null
  try {
    marker = readJson(markerFile)
  } catch {
    marker = null
  }
  const named = marker && Array.isArray(marker.files) && marker.files.every((f) => f && typeof f.staged === 'string' && typeof f.final === 'string' && typeof f.sha256 === 'string') ? marker.files : null
  const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0])
  // What stands at each name, looked at once.
  const looked = new Map()
  const at = (f) => {
    if (!looked.has(f)) looked.set(f, standsAt(f))
    return looked.get(f)
  }
  // Every staged file on disk: those the marker names, and any other under the names a final mix stages beside.
  let besideNames = []
  try {
    besideNames = fs.readdirSync(dir).filter((n) => /\.new\.(wav|json)$/.test(n)).sort().map((n) => path.join(dir, n))
  } catch {
    besideNames = []
  }
  const staged = [...new Set([...(named ?? []).map((f) => path.resolve(dir, f.staged)), ...besideNames, besideOf(ledgerFile)])].filter((f) => at(f) !== null)
  // A final's name at which no file stands (a folder, a link) is in the way of the next publication too.
  const oddFinals = [...new Set((named ?? []).map((f) => path.resolve(dir, f.final)))].filter((f) => at(f)?.odd && !staged.includes(f))
  const shown = (f) => `${show(f)}${at(f)?.odd ? ` (${at(f).as})` : ''}`
  const discard = `One, discard: remove ${list([show(markerFile), ...[...staged, ...oddFinals].map(shown)])}, then run the final mix again, which makes every final anew`
  const ways = 'This tool finishes nothing by itself: a person takes one of two ways'
  if (!named) return `a publication of the final mix was interrupted, and its marker ${show(markerFile)} cannot be read, so this run mixed nothing. ${ways}. ${discard}. Two, finish by hand, is closed here: without the marker no staged file can be checked`
  const steps = []
  const closed = []
  const stands = named.map((f) => {
    const final = path.resolve(dir, f.final)
    const beside = path.resolve(dir, f.staged)
    const has = at(final)
    const waiting = at(beside)
    if (has?.sha === f.sha256) {
      if (waiting === null) return `${f.final}: the new one stands`
      steps.push(`remove ${show(beside)}, whose final ${show(final)} already is the new one`)
      return `${f.final}: the new one stands, and ${f.staged} is still beside it${waiting.sha === f.sha256 ? '' : waiting.odd ? `, which ${waiting.odd}` : ', which is not the file the marker names'}`
    }
    // No file stands at the final's name: nothing can be moved onto it by hand.
    if (has?.odd) closed.push(`${show(final)} ${has.odd}`)
    if (waiting?.sha === f.sha256) {
      if (!has?.odd) steps.push(`check that the sha256 of ${show(beside)} is ${f.sha256}, then move it onto ${show(final)}`)
    } else closed.push(waiting === null ? `${show(beside)} is not on disk` : waiting.odd ? `${show(beside)} ${waiting.odd}` : `${show(beside)} is not the file the marker names (its sha256 is ${waiting.sha}, the marker names ${f.sha256})`)
    const waits = waiting === null ? 'the new one is not beside it' : waiting.sha === f.sha256 ? `the new one is beside it as ${f.staged}` : waiting.odd ? `${f.staged} beside it ${waiting.odd}` : `${f.staged} beside it is not the file the marker names`
    return `${f.final}: ${has === null ? 'none stands' : has.odd ? `it ${has.odd}` : 'the old one stands'}, ${waits}`
  })
  const dropped = (Array.isArray(marker.drops) ? marker.drops : []).map((d) => {
    const there = at(path.resolve(dir, d)) !== null
    if (there) steps.unshift(`remove ${show(path.resolve(dir, d))}, which the new mix does not have`)
    return `${d}: ${there ? 'the old one stands, and the new mix has none' : 'taken away, as the new mix has none'}`
  })
  const byHand = closed.length ? `Two, finish by hand, is closed here: ${closed.join('; ')}` : `Two, finish by hand, in this order: ${[...steps, `remove ${show(markerFile)}`].join('; ')}`
  return `a publication of the final mix was interrupted (marker ${show(markerFile)}, written ${marker.time}), so this run mixed nothing: ${[...stands, ...dropped].join('; ')}. ${ways}. ${discard}. ${byHand}`
}

// Order 453. The markers a run looks for before it mixes: the one of the film's publication, and the one of every plan's,
// which lies in the plan's folder inside the destination. Every final mix and every candidate writes to the one ledger,
// so a publication that was interrupted stops them all, the film's and each plan's, until a person has taken a way.
const markersOf = (dir) => {
  let plans = []
  try {
    plans = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && PLAN_NAME.test(d.name)).map((d) => path.join(dir, d.name, MARKER_NAME)).sort()
  } catch {
    plans = []
  }
  return [path.join(dir, MARKER_NAME), ...plans].filter((m) => fs.existsSync(m))
}

/** The ledger as a mix reads it: the file's own lines over an empty ledger. */
const ledgerOf = (ledgerFile) => ({ version: 1, takes: [], kept: [], pack: null, mixes: {}, ...(fs.existsSync(ledgerFile) ? readJson(ledgerFile) : {}) })

// Order 370, ruling 6. What else writes a mix's line to the ledger does it here: `work` runs under the lock of the final
// destination, after the same look for a marker the final mix takes, and is given the one way the ledger is replaced
// outside a publication: read, changed, written beside itself and moved into place. A run that finds the lock held or
// a publication interrupted gets a Refusal before `work` is called, so it has mixed and written nothing.
export function underFinalLock(work, { dir = path.join(AUDIO, 'final'), ledgerFile = LEDGER, again = 'run the final mix again', say = (line) => console.log(line) } = {}) {
  const giveBack = takeLock(dir, say, again)
  try {
    const interrupted = markersOf(dir)[0]
    if (interrupted) throw new Refusal(interruptedLine(interrupted, ledgerFile))
    return work((change) => {
      const ledger = ledgerOf(ledgerFile)
      change(ledger)
      const staged = besideOf(ledgerFile)
      writeJson(staged, ledger)
      fs.renameSync(staged, ledgerFile)
    })
  } finally {
    giveBack()
  }
}

// The final mix: under the lock of its destination, film B, then film A, each written beside its file; then the gate;
// then, and only then, the marker, the moves into place (the ledger's last) and the marker gone. A Refusal leaves
// audio/final/ and the ledger as they were. `moved` is for the tool's own tests: it is called after each move.
//
// Order 453. The cut list of a plan (one that names its plan) is mixed by the same steps into a folder of its own inside
// the destination, named after the plan: audio/final/PLAN/film-b.wav, film-a.wav, music.wav and their records. So the
// mix of a plan never takes the place of the film's finals or of another plan's, whoever calls. The lock is the
// destination's own, the one the film's final mix and the candidates take, for a plan's mix writes its lines to the
// same ledger: one final mix at a time, the film's or a plan's. Its marker lies in the plan's folder, and the marker
// of any publication that was interrupted, the film's or a plan's, stops every run (markersOf).
export function finalMix({ cut, cutFile, candidate, musicFile = null, skip = [], gains = {}, dir = path.join(AUDIO, 'final'), keptDir = null, mapsDir = null, ledgerFile = LEDGER, measure = ffmpegLoudness, moved = () => {}, say = (line) => console.log(line) }) {
  const plan = planName(cut)
  if (plan === null && cut?.plan !== undefined) throw new Refusal(`the cut list names a plan whose name is no folder's (${JSON.stringify(cut.plan)}): a plan's name is small letters, digits and hyphens, the first no hyphen, at most 64 of them`)
  const base = dir
  if (plan) dir = path.join(base, plan)
  const giveBack = takeLock(base, say)
  // Order 370, ruling 2: the lock is given back in a finally of its own, whatever the mix, the gate, the moves or the
  // cleanup inside did.
  try {
    const beside = []
    let publishing = false
    try {
      const markerFile = path.join(dir, MARKER_NAME)
      const interrupted = markersOf(base)[0]
      if (interrupted) throw new Refusal(interruptedLine(interrupted, ledgerFile))
      const carried = carriedProblem(keptDir ? { keptDir } : {})
      if (carried) throw new Refusal(carried)
      const side = (f) => {
        const s = besideOf(f)
        if (s === f) throw new Error(`${show(f)} has no name beside itself: a final file or the ledger ends in .wav or .json`)
        if (!beside.some((b) => b[0] === s)) beside.push([s, f])
        return s
      }
      const films = [
        { name: 'film-b', which: 'b', out: path.join(dir, 'film-b.wav'), stem: path.join(dir, 'music.wav') },
        { name: 'film-a', which: 'a', out: path.join(dir, 'film-a.wav'), stem: null },
      ].map((f) => mixOne({ ...f, cut, cutFile, candidate, musicFile, skip, gains, keptDir, mapsDir, measure, side }))
      const problem = gateProblem(films[1].record, cut)
      if (problem) throw new Refusal(problem)
      // Every check has passed. The ledger is staged as the finals are, and the marker names every staged file.
      const drops = films.flatMap((m) => m.drops).filter((f) => !beside.some((b) => b[1] === f))
      const ledger = ledgerOf(ledgerFile)
      for (const m of films) ledger.mixes[m.ledger[0]] = m.ledger[1]
      writeJson(side(ledgerFile), ledger)
      const near = (f) => path.relative(dir, f).split(path.sep).join('/')
      writeJson(markerFile, { what: 'a publication of the final mix: each staged file takes the place of its final, in this order', pid: process.pid, time: new Date().toISOString(), files: beside.map(([s, f]) => ({ staged: near(s), final: near(f), sha256: fileSha(s) })), drops: drops.map(near) })
      publishing = true
      // A stem the new mix does not have goes, then each new file takes the place of the old, the ledger last.
      for (const f of drops) fs.rmSync(f, { force: true })
      for (const [s, f] of beside) {
        fs.renameSync(s, f)
        moved(f)
      }
      fs.rmSync(markerFile)
      publishing = false
      return films
    } finally {
      // A publication that stopped in its moves keeps its marker and what is still staged, for the next run to find.
      // Every other run takes away what it staged, each path on its own. One that cannot be taken away (a folder that
      // stands at a staged name is not this tool's to remove) is said in one line that names it; it stops neither the
      // others nor the return of the lock, and it does not take the place of the error the run ends with.
      // Order 378, ruling 1: nothing here throws. Every staged path is tried, whatever came of the ones before it; what
      // a leftover is, is learned without following a link (leftoverWords); the one line names every leftover.
      if (!publishing) {
        const left = []
        for (const [s] of beside) {
          try {
            fs.rmSync(s, { force: true })
          } catch (e) {
            left.push([s, `${show(s)} (${leftoverWords(s, e)})`])
          }
        }
        if (left.length) {
          const one = left.length === 1
          const where = left.every(([s]) => path.dirname(path.resolve(s)) === path.resolve(dir)) ? ' beside the finals' : ''
          sayQuietly(say, `the final mix could not take away ${left.map((l) => l[1]).join(', ')}: ${one ? 'it is' : 'they are'} left on disk${where}. Take ${one ? 'it' : 'them'} away by hand before the next final mix`)
        }
      }
    }
  } finally {
    giveBack()
  }
}
