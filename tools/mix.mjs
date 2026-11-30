import fs from 'node:fs'
import path from 'node:path'
import { parseArgs, rel } from './lib/paths.mjs'
import { freeDiskGb } from './lib/browser.mjs'
import { cfg, AUDIO, keptFile } from './lib/audio.mjs'
import { holdSavedCut } from './lib/cutcheck.mjs'
import { Refusal, finalMix, mixOne, planName, underFinalLock } from './lib/finalmix.mjs'

const args = parseArgs(process.argv.slice(2))
const text = (k) => (args[k] !== undefined && args[k] !== true ? String(args[k]) : null)
const show = (f) => path.relative(rel(), f).split(path.sep).join('/')
const fail = (message) => {
  console.error(message)
  process.exit(1)
}

if (args.final !== true && text('candidate') === null) {
  console.log(['npm run mix -- --candidate NAME [--which b|a] [--music FILE] [--skip CUE,CUE] [--gain CUE=DB,music=DB] [--cut FILE]', 'npm run mix -- --final [--candidate NAME | --music FILE] [--skip CUE,CUE] [--gain CUE=DB,music=DB] [--cut FILE]', `NAME is blockout (effects and ambience only) or one of ${cfg.audio.candidates.join(', ')}`, "--cut FILE mixes the cut list of a plan (as npm run cut -- --plan writes it) in place of the film's: its files go to audio/final/PLAN/ or audio/mix/PLAN/"].join('\n'))
  process.exit(2)
}
if (freeDiskGb() < cfg.sandbox.minFreeDiskGb) fail(`only ${freeDiskGb().toFixed(1)} GB of disk is free, under sandbox.minFreeDiskGb`)

// Order 352, M2 b: the saved cut is held against the cut the config gives now, before a sound is read. A saved cut whose
// opening is another's stops the mix here with one line, and nothing is written (tools/lib/cutcheck.mjs).
// Order 365, B: the hold also compares the rate of the saved cut, the length of its opening and the time of every opening
// cue. Every mix below, the final one and its gate among them, takes the cut this line gives back and no other.
// --stand-in DIR is for the tool's own tests of the final mix: the saved cut, the kept sounds, the final files and the
// ledger are DIR's (DIR/cut/CUTLIST.json, DIR/audio/kept, DIR/audio/final, DIR/audio/RECORDS.json), so a test can show a
// refusal without a file of the repo being touched. The config is the repo's, and the stand-in's cut is held against it.
const standIn = text('stand-in') ? path.resolve(text('stand-in')) : null
if (args['stand-in'] !== undefined && (!standIn || args.final !== true || text('candidate') !== 'blockout')) fail("--stand-in DIR is for the tool's own tests: it takes a folder, with --final --candidate blockout")
// Order 453: --cut FILE mixes the cut list of a plan (cut/FORM.md; `npm run cut -- --plan FILE` writes it) by the same
// steps as the film's own: the same hold, the same mix, the same gate. The config's film is mixed without it, from
// cut/CUTLIST.json, as before. A plan's cut list names its plan (`plan`), and that name is the folder its mixes are
// written to: audio/final/PLAN/ for the final mix (tools/lib/finalmix.mjs puts it there) and audio/mix/PLAN/ for a
// candidate, so a plan's mix never takes the place of the film's or of another plan's. A file that names no plan is
// refused before a sound is read. With --stand-in the places are the stand-in's and the cut list is FILE.
const planFile = text('cut') ? path.resolve(text('cut')) : null
if (args.cut !== undefined && !planFile) fail('--cut takes a file: the cut list of a plan, as npm run cut -- --plan writes it')
if (planFile && !fs.existsSync(planFile)) fail(`no such file: ${planFile}`)
const cutFile = planFile ?? (standIn ? path.join(standIn, 'cut', 'CUTLIST.json') : rel('cut', 'CUTLIST.json'))
const cut = await holdSavedCut(cutFile).catch((e) => fail(String(e.message ?? e)))
const plan = planName(cut)
if (planFile && plan === null) fail(`${show(planFile)} names no plan (its "plan" is ${JSON.stringify(cut.plan ?? null)}, and a plan's name is small letters, digits and hyphens, the first no hyphen, at most 64 of them): --cut is for the cut list of a plan, and the config's film is mixed without it. Nothing was read or written.`)
if (!planFile && cut.plan !== undefined) fail(`${show(cutFile)} names a plan (${JSON.stringify(cut.plan)}): the film's own cut list names none. A plan's cut list is mixed with --cut FILE. Nothing was read or written.`)
const skip = (text('skip') ?? '').split(',').filter(Boolean)
const gains = Object.fromEntries(
  (text('gain') ?? '')
    .split(',')
    .filter(Boolean)
    .map((p) => p.split('='))
    .map(([k, v]) => [k, Number(v)]),
)
for (const [k, v] of Object.entries(gains)) if (!Number.isFinite(v)) fail(`--gain ${k} needs a number of dB`)

const hasMusic = (name) => (name === 'one-piece' ? keptFile('music-one-piece') !== null : name === 'four-tracks' ? cfg.seasons.some((s) => keptFile(`music-${s}`) !== null) : false)

function chosen() {
  try {
    const m = /^- Soundtrack chosen:\s*(.+?)\s*$/m.exec(fs.readFileSync(rel('kit', 'PROGRESS.md'), 'utf8'))
    return m ? m[1] : 'none'
  } catch {
    return 'none'
  }
}

function supplied() {
  const dir = path.join(AUDIO, 'supplied')
  if (!fs.existsSync(dir)) return null
  const files = fs
    .readdirSync(dir)
    .filter((n) => /\.(wav|mp3|m4a|flac|aac|ogg)$/i.test(n))
    .map((n) => path.join(dir, n))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs || (a < b ? -1 : 1))
  return files[0] ?? null
}

if (args.final === true) {
  let candidate = text('candidate')
  let musicFile = text('music') ? path.resolve(text('music')) : null
  let why = candidate ? 'named with --candidate' : musicFile ? 'given with --music' : ''
  if (!candidate && !musicFile) {
    const pick = chosen()
    if (cfg.audio.candidates.includes(pick)) {
      candidate = pick
      why = 'the soundtrack chosen in kit/PROGRESS.md'
    } else if (pick === 'his own file' && supplied()) {
      musicFile = supplied()
      why = 'his own file, from audio/supplied/'
    } else {
      candidate = cfg.audio.candidates.find(hasMusic) ?? 'blockout'
      why = candidate === 'blockout' ? 'no music exists, so effects and ambience alone' : `kit/PROGRESS.md names no soundtrack (${pick}), so the first candidate whose music exists`
    }
  }
  if (musicFile && !fs.existsSync(musicFile)) fail(`no such file: ${musicFile}`)
  if (candidate && candidate !== 'blockout' && !musicFile) {
    const stem = path.join(AUDIO, 'mix', ...(plan ? [plan] : []), `${candidate}-music.wav`)
    if (candidate === 'four-tracks' && cut.source !== 'default-grid' && fs.existsSync(stem)) {
      musicFile = stem
      why += ', laid as the one bed the cut was fitted to'
    } else if (!hasMusic(candidate)) why += ', whose music is not in this workspace'
  }
  candidate = candidate ?? 'supplied'
  // Order 352, M3: the final mix writes beside its files and moves them into place only when its gate has passed
  // (tools/lib/finalmix.mjs). A refusal is one line and an exit code of 1, with audio/final/ and the ledger as they were.
  // Order 365, C and D: it runs under the lock of its destination, so a second final mix at the same time stops with
  // one line, and a publication that was interrupted is found by the next run, which mixes nothing.
  let films
  try {
    films = finalMix({ cut, cutFile, candidate, musicFile, skip, gains, ...(standIn ? { dir: path.join(standIn, 'audio', 'final'), keptDir: path.join(standIn, 'audio', 'kept'), ledgerFile: path.join(standIn, 'audio', 'RECORDS.json') } : {}) })
  } catch (e) {
    if (!(e instanceof Refusal)) throw e
    fail(`the final mix is refused: ${e.message}. Nothing in audio/final/${plan ? `${plan}/` : ''} and no record was replaced.`)
  }
  if (plan) console.log(`the cut list of plan ${plan}: ${show(cutFile)}`)
  console.log(`final mix: ${musicFile ? show(musicFile) : candidate} · ${why}`)
  for (const m of films) for (const line of m.lines) console.log(line)
  console.log('  the gate of the final mix passed: the carried files are the ones their record names, every key, both ticks and Send are placed on the frames the cut names, a tick of a build step lies on each frame on which a step ticks off (opening.steps from the second on, then opening.lastDone) and on no other, the film\'s own Send take is not loaded, and the four level checks of film A are inside their limits, the ticks of the build steps each by its own true peak')
} else {
  const candidate = text('candidate')
  if (candidate !== 'blockout' && !cfg.audio.candidates.includes(candidate) && !text('music')) fail(`no such candidate: ${candidate}. Known: blockout, ${cfg.audio.candidates.join(', ')}`)
  const which = text('which') === 'a' ? 'a' : 'b'
  const musicFile = text('music') ? path.resolve(text('music')) : null
  if (musicFile && !fs.existsSync(musicFile)) fail(`no such file: ${musicFile}`)
  const dir = path.join(AUDIO, 'mix', ...(plan ? [plan] : []))
  const base = which === 'a' ? `${candidate}-film-a` : candidate
  // A candidate or the blockout is a diagnostic: it is written as it is mixed and is not gated.
  // Order 370, ruling 6: its line of the ledger is written as the final mix writes its own. The run takes the lock of
  // the final mix before it reads a sound and holds it to the end, and the ledger is written beside itself and moved
  // into place (tools/lib/finalmix.mjs). Beside a final mix, or after a publication that was interrupted, it stops with
  // one line and an exit code of 1, and has mixed and written nothing.
  let m
  try {
    m = underFinalLock(
      (replaceLedger) => {
        const mixed = mixOne({ cut, cutFile, name: base, which, candidate, musicFile, out: path.join(dir, `${base}.wav`), stem: path.join(dir, `${base}-music.wav`), skip, gains })
        for (const f of mixed.drops) fs.rmSync(f, { force: true })
        replaceLedger((ledger) => void (ledger.mixes[mixed.ledger[0]] = mixed.ledger[1]))
        return mixed
      },
      { again: 'run the mix again' },
    )
  } catch (e) {
    if (!(e instanceof Refusal)) throw e
    fail(`the mix is refused: ${e.message}. Nothing in ${show(dir)}/ and no record was replaced.`)
  }
  if (plan) console.log(`the cut list of plan ${plan}: ${show(cutFile)}`)
  for (const line of m.lines) console.log(line)
}
