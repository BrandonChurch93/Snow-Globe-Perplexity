import fs from 'node:fs'
import { loadConfig, readJson, rel } from './paths.mjs'
import { withSource } from './source.mjs'

// Order 352, M2 b. cut/CUTLIST.json is a saved copy of the cut, and the mix lays the opening's sounds on the frames it
// names. The picture never reads that file: the page draws the opening from the config. So a saved cut from an older
// config would put the sounds of one timing under the pictures of another, with nothing to say so. The cut is a pure
// function of the config, so the mix and the film tools draw its opening fresh (the source's own `openingPlan` and
// `openingCues`, the functions `cutList` calls) and hold the saved cut against it before a sound is read or a frame is
// drawn: the frame, the class and the file of every key, of the two ticks of the level change and of Send, and the
// frame of the riser. A difference stops the run with one plain line.
//
// Order 365, ruling A: the source is loaded without the page's config (tools/lib/source.mjs), so the hold writes
// nothing, whether it passes or refuses. Ruling B: the hold also compares the rate of the saved cut, the length of its
// opening and the time of every opening cue (see `timingDifference`).
//
// Order 446, on decision 437: the mix of film A lays a tick on each frame on which a build step ticks off, and it reads
// those frames from the saved cut as well: `opening.steps` from the second on, then `opening.lastDone`. They are no
// cues, so none of the comparisons above held them, and the gate of the final mix reads the same saved frames. So the
// hold also compares `opening.steps` and `opening.lastDone` with the plan the source draws now (see `timingDifference`).

const NAMES = { 'key-tap': 'key', 'ui-level': 'tick of the level change', 'ui-send': 'Send', riser: 'the riser' }

// Order 453, on the reviewer's words about order 446 (its SHOULD 2). The mix lays a cue at the gain its entry carries
// (`gainDb`; mixFilm's gainOf in tools/lib/audio.mjs), and a cue of the opening that is not of the carried set, the
// riser, is laid by that rule. The source gives no cue of the opening a gain of its own, so a saved riser with a
// `gainDb` written into it passed the hold and was mixed that much louder or softer. The gain is now one of the things
// an event is: it is compared for every cue of the opening, of the set or not, and one that differs is a difference.

/** The events of an opening that a mix lays, in the order of the cut: the cue, its frame, its class, its file and its gain. */
export const openingEvents = (cues) => (Array.isArray(cues) ? cues : []).map((c) => ({ cue: c?.cue, frame: c?.frame, class: c?.class ?? null, file: c?.file ?? null, gainDb: c?.gainDb ?? null }))

/** The opening as the source draws it from the config now, at film.fps: the rate, the plan and the cues. */
export async function freshOpening() {
  const fps = loadConfig().film.fps
  return withSource(['/src/film/cut.ts', '/src/film/opening.ts'], (cut, opening) => ({ fps, plan: opening.openingPlan(fps), cues: cut.openingCues(fps) }))
}

/** The opening's cues as the source draws them from the config now, at film.fps. */
export const freshOpeningCues = async () => (await freshOpening()).cues

const nth = (list, i) => {
  const same = list.slice(0, i + 1).filter((e) => e.cue === list[i].cue).length
  const name = NAMES[list[i].cue] ?? `the cue ${list[i].cue}`
  return list[i].cue === 'key-tap' || list[i].cue === 'ui-level' ? `${name} ${same}` : name
}
const said = (e) => `frame ${e.frame}${e.file ? `, class ${e.class}, file ${e.file}` : ''}`
const gainSaid = (g) => (g === null ? 'no gain of its own (gainDb)' : `a gain of its own of ${typeof g === 'number' ? g : JSON.stringify(g)} dB (gainDb)`)

/** Null where the saved cut's opening is the fresh one's, or one line that names the first event that differs. */
export function openingDifference(fresh, saved) {
  const a = openingEvents(fresh)
  const b = openingEvents(saved)
  const n = Math.max(a.length, b.length)
  for (let i = 0; i < n; i++) {
    const want = a[i]
    const has = b[i]
    if (!has) return `the saved cut holds ${b.length} events in the opening and the config gives ${a.length}: ${nth(a, i)} on ${said(want)} is not in it`
    if (!want) return `the saved cut holds ${b.length} events in the opening and the config gives ${a.length}: ${nth(b, i)} on ${said(has)} is not in the config's cut`
    if (want.cue !== has.cue) return `event ${i + 1} of the opening is ${nth(b, i)} on ${said(has)} in the saved cut, and ${nth(a, i)} on ${said(want)} in the cut the config gives`
    if (want.frame !== has.frame || want.class !== has.class || want.file !== has.file) return `${nth(a, i)} of the opening is on ${said(has)} in the saved cut, and on ${said(want)} in the cut the config gives`
    if (want.gainDb !== has.gainDb) return `${nth(a, i)} of the opening (frame ${want.frame}) carries ${gainSaid(has.gainDb)} in the saved cut, and ${gainSaid(want.gainDb)} in the cut the config gives`
  }
  return null
}

// Order 365, ruling B. The mix takes three more things from the saved cut than the frames: its rate (a key's first
// sample is frame * rate / fps, and the gate of the final mix reads the same fps), the length of the opening (where
// film A's body begins) and the time of a cue that is not of the set (the riser is laid at its time). So the hold
// compares them too, with the plan and the cues the source draws now.
//
// Times are compared exactly, not within a part of a sample. The saved file is the JSON of the same pure function: the
// source rounds every time it saves to four decimal places, a JSON number reads back as the very number that was
// written, and the fresh value here is made and rounded by the same code. So a saved cut of this config is equal to
// the last bit, and any difference at all says the file is not that cut. A margin would only let a changed time
// through, to be rounded to some sample by the mix.
const saved4 = (seconds) => Math.round(seconds * 1e4) / 1e4 // as `round` of src/film/cut.ts rounds what cutList saves

// Order 446, on decision 437. The mix takes two more things from the opening of the saved cut: `steps`, the frame on
// which each step of the build screen comes on, and `lastDone`, the frame on which the last of them is done. A step
// ticks off on the frame on which the next one comes on, and the last one on `lastDone` (src/film/openingPack.ts), and
// on each of those frames the mix lays a tick (stepDoneFrames in tools/lib/audio.mjs). The picture draws its check
// marks from the config, so a saved frame that is not the source's puts a tick beside its check mark: a saved
// `lastDone` of 720 where the source gives 714 passed the hold and the gate, and the final mix published a fourth tick
// six frames late. So the hold compares both with the plan the source draws now: `steps` count for count and frame for
// frame, the first step too, on which no tick lies, and `lastDone` as the one frame it is. They are whole frames and
// are compared exactly, as the times above are. A saved cut that lacks one of them where the plan has it differs.
const onFrame = (f) => (f === undefined || f === null ? 'on no frame' : `on frame ${typeof f === 'number' ? f : JSON.stringify(f)}`)
const onFrames = (list) => `on frame${list.length === 1 ? '' : 's'} ${list.map((f) => (typeof f === 'number' ? f : JSON.stringify(f))).join(', ')}`

/** Null where the saved opening has the plan's `steps` and `lastDone`, or one line that names the first that differs. */
function stepsDifference(plan, has) {
  const want = Array.isArray(plan.steps) ? plan.steps : null
  const saw = Array.isArray(has.steps) ? has.steps : null
  if (want && !saw) return `the saved cut holds no list of build steps in the opening (opening.steps), and the config gives ${want.length}${want.length ? `, ${onFrames(want)}` : ''}`
  if (saw && !want) return `the saved cut holds ${saw.length} build steps in the opening (opening.steps)${saw.length ? `, ${onFrames(saw)}` : ''}, and the config gives no list of them`
  const counts = `the saved cut holds ${saw?.length} build steps in the opening and the config gives ${want?.length}`
  for (let i = 0; i < Math.max(want?.length ?? 0, saw?.length ?? 0); i++) {
    if (i >= saw.length) return `${counts}: build step ${i + 1} ${onFrame(want[i])} is not in it`
    if (i >= want.length) return `${counts}: build step ${i + 1} ${onFrame(saw[i])} is not in the config's cut`
    if (saw[i] !== want[i]) return `build step ${i + 1} of the opening is ${onFrame(saw[i])} in the saved cut, and ${onFrame(want[i])} in the cut the config gives`
  }
  const last = has.lastDone ?? null
  const wantLast = plan.lastDone ?? null
  if (last !== wantLast) return `the last check mark of the build steps (opening.lastDone) is ${onFrame(last)} in the saved cut, and ${onFrame(wantLast)} in the cut the config gives`
  return null
}

/**
 * Null where the saved cut has the rate, the opening's length, the opening's events, the time of every opening cue,
 * the frames of the build steps and the frame on which the last of them is done that the config gives now, or one line
 * that names the first thing that differs. `fresh` is what `freshOpening` gives.
 */
export function timingDifference(fresh, saved) {
  const shape = shapeDifference(saved)
  if (shape) return shape
  const has = saved.opening
  if (saved.fps !== fresh.fps) return `the saved cut is at ${saved.fps} frames a second, and the config gives ${fresh.fps}`
  if (has.fps !== fresh.plan.fps) return `the opening of the saved cut is at ${has.fps} frames a second, and the config gives ${fresh.plan.fps}`
  const seconds = saved4(fresh.plan.seconds)
  if (has.frameCount !== fresh.plan.frameCount || has.seconds !== seconds) return `the opening of the saved cut lasts ${has.seconds} s (${has.frameCount} frames), and the config gives ${seconds} s (${fresh.plan.frameCount} frames)`
  const events = openingDifference(fresh.cues, has.cues)
  if (events) return events
  for (const [i, want] of fresh.cues.entries()) {
    const at = has.cues[i].at
    if (at !== want.at) return `${nth(fresh.cues, i)} of the opening (frame ${want.frame}) is at ${at} s in the saved cut, and at ${want.at} s in the cut the config gives`
  }
  return stepsDifference(fresh.plan, has)
}

// Order 453, on the reviewer's words about order 446 (its SHOULD 1). A saved file that is no cut list at all gave an
// error of the language with a stack: JSON that cannot be read, a root that is null, a list or a bare value, an
// opening whose `cues` is no list or holds something that is no cue. Each is now one plain line of the hold, like every
// other difference, and the run that asked reads, draws and writes nothing.
const kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'a list' : typeof v === 'object' ? 'an object' : typeof v === 'string' ? 'a text' : `a ${typeof v}`)

/** Null where the saved file holds a cut list whose opening can be compared, or one line that says what it holds. */
export function shapeDifference(saved) {
  if (saved === null || typeof saved !== 'object' || Array.isArray(saved)) return `the saved file holds no cut list: its JSON is ${kind(saved)}`
  const has = saved.opening
  if (has === null || typeof has !== 'object' || Array.isArray(has)) return `the saved cut holds no opening: its "opening" is ${has === undefined ? 'not there' : kind(has)}`
  if (!Array.isArray(has.cues)) return `the opening of the saved cut holds no list of cues: its "cues" is ${has.cues === undefined ? 'not there' : kind(has.cues)}`
  const odd = has.cues.findIndex((c) => c === null || typeof c !== 'object' || Array.isArray(c))
  if (odd >= 0) return `entry ${odd + 1} of the opening's cues in the saved cut is no cue: it is ${kind(has.cues[odd])}`
  return null
}

/**
 * Holds the saved cut against the cut the config gives now. Throws one plain line on the first difference, before the
 * caller has read a sound or drawn a frame; the caller writes nothing after it, and the hold itself writes nothing.
 * `fresh` is for the tests: what `freshOpening` gives, in place of the one drawn from the source.
 * Order 453: the cut list of a plan is held the same way, for its opening is the film's own. A saved cut that names
 * its plan is called by it in the line, and the line says how such a file is made again.
 */
export async function holdSavedCut(file = rel('cut', 'CUTLIST.json'), fresh = null) {
  if (!fs.existsSync(file)) throw new Error('cut/CUTLIST.json does not exist. Run npm run cut.')
  let saved
  try {
    saved = readJson(file)
  } catch (e) {
    throw new Error(`cut/CUTLIST.json is not the cut of this config: the saved file cannot be read as JSON (${String(e?.message ?? e).split('\n')[0]}). Run npm run cut, then mix again. Nothing was read, drawn or written.`)
  }
  const ofPlan = saved !== null && typeof saved === 'object' && typeof saved.plan === 'string'
  const name = ofPlan ? `the cut list of plan ${JSON.stringify(saved.plan)}` : 'cut/CUTLIST.json'
  const remake = ofPlan ? "Run npm run cut -- --plan with the plan's file" : 'Run npm run cut'
  const differs = shapeDifference(saved) ?? timingDifference(fresh ?? (await freshOpening()), saved)
  if (differs) throw new Error(`${name} is not the cut of this config: ${differs}. ${remake}, then mix again. Nothing was read, drawn or written.`)
  return saved
}
