import fs from 'node:fs'
import { createServer } from 'vite'
import { loadConfig, readJson, rel } from './paths.mjs'

// Order 352, M2 b. cut/CUTLIST.json is a saved copy of the cut, and the mix lays the opening's sounds on the frames it
// names. The picture never reads that file: the page draws the opening from the config. So a saved cut from an older
// config would put the sounds of one timing under the pictures of another, with nothing to say so. The cut is a pure
// function of the config, so the mix and the film tools draw its opening fresh (the source's own `openingCues`, the
// function `cutList` calls, loaded through Vite as tools/lib/grids.mjs loads the layout) and hold the saved cut against
// it before a sound is read or a frame is drawn: the frame, the class and the file of every key, of the two ticks of the
// level change and of Send, and the frame of the riser. A difference stops the run with one plain line.

const NAMES = { 'key-tap': 'key', 'ui-level': 'tick of the level change', 'ui-send': 'Send', riser: 'the riser' }

/** The events of an opening that a mix lays, in the order of the cut: the cue, its frame, its class and its file. */
export const openingEvents = (cues) => (cues ?? []).map((c) => ({ cue: c.cue, frame: c.frame, class: c.class ?? null, file: c.file ?? null }))

/** The opening's cues as the source draws them from the config now, at film.fps. */
export async function freshOpeningCues() {
  const server = await createServer({ configFile: rel('vite.config.ts'), root: rel(), server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] } })
  try {
    const { openingCues } = await server.ssrLoadModule('/src/film/cut.ts')
    return openingCues(loadConfig().film.fps)
  } finally {
    await server.close()
  }
}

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

/**
 * Holds the saved cut against the cut the config gives now. Throws one plain line on the first difference, before the
 * caller has read a sound or drawn a frame; the caller writes nothing after it.
 */
export async function holdSavedCut(file = rel('cut', 'CUTLIST.json'), fresh = null) {
  if (!fs.existsSync(file)) throw new Error('cut/CUTLIST.json does not exist. Run npm run cut.')
  const saved = readJson(file)
  const differs = openingDifference(fresh ?? (await freshOpeningCues()), saved.opening?.cues)
  if (differs) throw new Error(`cut/CUTLIST.json is not the cut of this config: ${differs}. Run npm run cut, then mix again. Nothing was read, drawn or written.`)
  return saved
}
