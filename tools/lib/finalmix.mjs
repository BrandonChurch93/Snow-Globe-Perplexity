import fs from 'node:fs'
import path from 'node:path'
import { readJson, rel, writeJson } from './paths.mjs'
import { engineHash, fileSha, sha256 } from './hashes.mjs'
import { AUDIO, KEPT, LEDGER, PRESSES, RATE, TYPING, cfg, encodeWav, ffmpegLoudness, mixFilm, peak, setNames } from './audio.mjs'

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
//      number of its own.
// A check that fails throws a Refusal with one plain line; the files written beside are taken away, and the old final
// files, their records and the ledger are as they were. A blockout or a candidate mix is a diagnostic and is not gated.

const show = (f) => path.relative(rel(), f).split(path.sep).join('/')

export class Refusal extends Error {}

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
  if (stem && peak(r.music) > 0) {
    const sb = encodeWav(r.music)
    fs.writeFileSync(side(stem), sb)
    stemSha = sha256(sb)
  } else if (stem) drops.push(stem)
  const record = {
    name,
    file: path.basename(out),
    which,
    candidate,
    args: { skip, gains, music: musicFile ? show(musicFile) : null },
    cutlist: { sha256: fileSha(cutFile), source: cut.source ?? null, seconds: cut.seconds, frameCount: cut.frameCount },
    ...r.report,
    measuredByFfmpeg: measured,
    sha256: hash,
    musicStem: stemSha ? { file: path.basename(stem), sha256: stemSha } : null,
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
    if (parts.length) lines.push(`  music: ${parts.map((p) => `${p.id} bars ${p.fromBar} to ${p.toBar}${p.centredByDb ? `, centred by ${p.centredByDb} dB` : ''}`).join(' · ')}`)
    const l = r.report.landings
    if (l.at.length > 1) lines.push(`  landings, first ${l.firstMomentSeconds * 1000} ms: ${l.afterDb.join(', ')} dB (${l.spreadDb} dB apart; ${l.beforeDb.join(', ')} before trims of ${l.trimsDb.join(', ')} dB)`)
    lines.push(`  left over right: ${r.report.channels.leftOverRightDb} dB`)
  }
  if (stemSha) lines.push(`  music alone: ${show(stem)}`)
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
  if (send.inside !== true) return `Send reads ${send.sends.map((s) => `${s.loudestLufs} LUFS over its loudest ${send.wanted.windowSeconds} s with a true peak of ${s.truePeakDb} dB`).join(' and ')}, outside its limits (${send.wanted.lufs} LUFS within ${send.wanted.withinLu}, the peak under ${send.wanted.maxTruePeakDb} dB)`
  return null
}

// The final mix: film B, then film A, each written beside its file; then the gate; then, and only then, the move into
// place and the ledger. A Refusal leaves audio/final/ and the ledger as they were.
export function finalMix({ cut, cutFile, candidate, musicFile = null, skip = [], gains = {}, dir = path.join(AUDIO, 'final'), keptDir = null, mapsDir = null, ledgerFile = LEDGER, measure = ffmpegLoudness }) {
  const carried = carriedProblem(keptDir ? { keptDir } : {})
  if (carried) throw new Refusal(carried)
  const beside = []
  const side = (f) => {
    const s = besideOf(f)
    if (!beside.some((b) => b[0] === s)) beside.push([s, f])
    return s
  }
  try {
    const films = [
      { name: 'film-b', which: 'b', out: path.join(dir, 'film-b.wav'), stem: path.join(dir, 'music.wav') },
      { name: 'film-a', which: 'a', out: path.join(dir, 'film-a.wav'), stem: null },
    ].map((f) => mixOne({ ...f, cut, cutFile, candidate, musicFile, skip, gains, keptDir, mapsDir, measure, side }))
    const problem = gateProblem(films[1].record, cut)
    if (problem) throw new Refusal(problem)
    // Every check has passed. A stem the new mix does not have goes, then each new file takes the place of the old.
    for (const f of films.flatMap((m) => m.drops)) if (!beside.some((b) => b[1] === f)) fs.rmSync(f, { force: true })
    for (const [s, f] of beside.splice(0)) fs.renameSync(s, f)
    const ledger = { version: 1, takes: [], kept: [], pack: null, mixes: {}, ...(fs.existsSync(ledgerFile) ? readJson(ledgerFile) : {}) }
    for (const m of films) ledger.mixes[m.ledger[0]] = m.ledger[1]
    writeJson(ledgerFile, ledger)
    return films
  } finally {
    for (const [s] of beside) fs.rmSync(s, { force: true })
  }
}
