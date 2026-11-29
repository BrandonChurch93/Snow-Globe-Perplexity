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

const NAMES = { 'key-tap': 'key', 'ui-level': 'tick of the level change', 'ui-send': 'Send', riser: 'the riser' }

/** The events of an opening that a mix lays, in the order of the cut: the cue, its frame, its class and its file. */
export const openingEvents = (cues) => (cues ?? []).map((c) => ({ cue: c.cue, frame: c.frame, class: c.class ?? null, file: c.file ?? null }))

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

/**
 * Null where the saved cut has the rate, the opening's length, the opening's events and the time of every opening cue
 * that the config gives now, or one line that names the first thing that differs. `fresh` is what `freshOpening` gives.
 */
export function timingDifference(fresh, saved) {
  const has = saved.opening ?? {}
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
  return null
}

/**
 * Holds the saved cut against the cut the config gives now. Throws one plain line on the first difference, before the
 * caller has read a sound or drawn a frame; the caller writes nothing after it, and the hold itself writes nothing.
 * `fresh` is for the tests: what `freshOpening` gives, in place of the one drawn from the source.
 */
export async function holdSavedCut(file = rel('cut', 'CUTLIST.json'), fresh = null) {
  if (!fs.existsSync(file)) throw new Error('cut/CUTLIST.json does not exist. Run npm run cut.')
  const saved = readJson(file)
  const differs = timingDifference(fresh ?? (await freshOpening()), saved)
  if (differs) throw new Error(`cut/CUTLIST.json is not the cut of this config: ${differs}. Run npm run cut, then mix again. Nothing was read, drawn or written.`)
  return saved
}
