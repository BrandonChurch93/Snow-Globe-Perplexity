import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as lib from '../tools/lib/audio.mjs'
import * as finalmix from '../tools/lib/finalmix.mjs'
import { loadConfig } from '../tools/lib/paths.mjs'

// Order 453: the sound of a film whose sections a plan gives (cut/FORM.md, the cut list in version 2). Every sound here
// is made in this file and written to a folder of its own: no kept take of the film is read but in the last test, which
// is passed over where the film's tracks are not in the workspace. Nothing here was heard: each line holds a number.
//
// The points of the order, by the letter each test names:
//   a. a section's track is its `music`, then its season, and never a track named after the word globes;
//   b. sections that follow one another with one track are one run of it, unbroken across the cuts between them;
//   c. the track's bar line lies on the run's first frame, and what is done at a landing is said in numbers;
//   d. the music is thinned under a shake, from the shake's first frame to its landing, and not under a cut;
//   e. several globes shaken at once are laid as one event: lower, a step apart in time, each at its place;
//   f. the crank is laid where the cut list has it, and nowhere else;
//   g. the ambience lies where the cut list has it, and the sections without one are without one.

type Sound = { rate: number; L: Float64Array; R: Float64Array }
type Span = { from: number; to: number }
type Part = { id: string; at: number; fromBar: number; toBar: number; sourceAt: number; seconds: number; barLines: string; firstBarWithMusic: number; lastBarWithMusic: number; thinned: boolean; sections: number; thinnedOver: (Span & { shakes?: number; landings?: number[] })[] }
type Placed = { cue: string; at?: number; from?: number; to?: number; globe?: string; shot?: string; globes?: number; index?: number; sounds?: number; stepMs?: number; groupDb?: number; place?: number; leftOverRightDb?: number }
type Report = {
  seconds: number
  placed: Placed[]
  inputs: Record<string, string>
  skipped: { cue: string; why: string }[]
  music: { source: string; parts: Part[]; without?: { section: number; from: number; to: number; names: string | null; why: string }[]; short?: { id: string; at: number; asked: number; has: number; noMusicFrom: number; noMusicTo: number }[] }
  landings: { at: number[]; beforeDb: number[]; trimsDb: number[]; afterDb: number[]; spreadDb: number; ripples?: { shot: string | null; landings: number[]; matched: number[]; byLevelAlone: number[]; firstMomentDb: (number | null)[] }[] }
  master: { gainDb: number; limiterReductionDb: number; lufs: number; truePeakDb: number; silent: boolean; encoded: { truePeakDb: number } | null }
}
type Mixed = { audio: Sound; music: Sound; report: Report }
type Held = { ceilingDb: number; truePeakWasDb: number; overByDb: number; truePeakDb: number; mostTakenOffDb: number; at: number; from: number; to: number; heldSeconds: number; passes: number }
type GlobeCue = { shot: string; globe: string; xMm: number; globes: number; index: number; delaySeconds: number; gainDb: number; place: number } | null
type Cut = Record<string, unknown>
type Lib = {
  RATE: number
  KEPT: string
  GLOBES: { stepMs: number; spreadMs: number; panMost: number }
  make(n: number, rate?: number): Sound
  encodeWav(a: Sound): Buffer
  decodeFile(file: string): Sound
  lin(db: number): number
  db(x: number): number
  levelDb(a: Sound, from?: number, to?: number): number
  loudness(a: Sound): number
  truePeak(a: Sound): number
  classOf(id: string): string
  readJson(file: string): unknown
  panGains(place: number): [number, number]
  globeCues(cut: Cut): GlobeCue[]
  sectionMusic(sec: Record<string, unknown>): string | null
  shakeWindows(cut: Cut): (Span & { first?: number; landing?: number })[]
  thinnedSpans(cut: Cut): (Span & { first?: number; landing?: number; shot?: string; shakes?: { first: number; landing: number }[]; landings?: number[] })[]
  globeLandings(cut: Cut): number[]
  RIPPLE: { matched: string }
  matchedGlobeLandings(cut: Cut, which?: string): number[]
  mixFilm(o: { cut: Cut; which?: string; candidate?: string; keptDir?: string; mapsDir?: string; target?: number; rippleMatch?: string }): Mixed
  centre(a: Sound): { audio: Sound; movedDb: number }
  parseWav(b: Buffer): Sound
  sha256(b: Buffer): string
  HOLD: { roomDb: number; countedFromDb: number }
  holdUnder(a: Sound, ceilingDb: number): { audio: Sound; held: Held | null }
}
const A = lib as unknown as Lib
const config = loadConfig() as { audio: { filmLoudnessLufs: number; truePeakDb: number }; film: { defaultBpm: number; beatsPerBar: number; fps: number }; seasons: string[] }
const rate = A.RATE
const fps = config.film.fps
const bar = (config.film.beatsPerBar * 60) / config.film.defaultBpm
const FB = Math.round(bar * fps) // the frames of a bar
const SB = Math.round(bar * rate) // the samples of a bar
const sampleOf = (frame: number): number => Math.round((frame * rate) / fps)
const SLOW = 300000
const RISE = Math.round(0.002 * rate) // the samples over which a piece of music rises
const BEAT = Math.round((bar / config.film.beatsPerBar) * rate)
// "The same samples": the stem against the kept file times the one gain of the film, to a millionth of a millionth of
// full scale. On the machine these were written on the difference was exact zero.
const EXACT = 1e-12

let dir = ''
let kept = ''
let maps = ''

// A track of whole bars: bar k sounds at `levels[k]`, a tone with a slow swell so that no two samples of it repeat, and
// `lead` seconds of nothing stand before its first bar line. Both channels are the same, so the mix centres nothing.
const LEAD = 0.25
const trackOf = (levels: number[], hz: number, lead = 0, tail = 0.5): Sound => {
  const a = A.make(Math.round((lead + levels.length * bar + tail) * rate), rate)
  const from = Math.round(lead * rate)
  for (let i = from; i < a.L.length; i++) {
    const t = (i - from) / rate
    const k = Math.min(levels.length - 1, Math.floor(t / bar))
    const v = levels[k]! * (Math.sin(2 * Math.PI * hz * t) + 0.4 * Math.sin(2 * Math.PI * 2.31 * hz * t + 1)) * (0.75 + 0.25 * Math.sin(2 * Math.PI * 0.37 * t))
    a.L[i] = v
    a.R[i] = v
  }
  return a
}
// A click of 2 ms that begins on its first sample.
const CLICK = Math.round(0.002 * rate)
const click = (hz: number, amp: number): Sound => {
  const a = A.make(CLICK, rate)
  for (let i = 0; i < CLICK; i++) {
    const v = amp * Math.cos((2 * Math.PI * hz * i) / rate) * Math.exp(-i / (CLICK / 3))
    a.L[i] = v
    a.R[i] = v
  }
  return a
}
const noise = (seconds: number, amp: number, seed: number): Sound => {
  const a = A.make(Math.round(seconds * rate), rate)
  let s = seed >>> 0
  let l = 0
  let r = 0
  const next = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2147483648 - 1
  }
  for (let i = 0; i < a.L.length; i++) {
    l += 0.08 * (next() - l)
    r += 0.08 * (next() - r)
    a.L[i] = amp * l * 4
    a.R[i] = amp * r * 4
  }
  return a
}
const write = (to: string, id: string, a: Sound): void => {
  fs.writeFileSync(path.join(to, `${id}.wav`), A.encodeWav(a))
  fs.writeFileSync(path.join(to, `${id}.json`), JSON.stringify({ id, class: A.classOf(id) }))
}
const folder = (name: string, ids: string[]): string => {
  const to = path.join(dir, name)
  fs.mkdirSync(to, { recursive: true })
  for (const id of ids) for (const ext of ['wav', 'json']) fs.copyFileSync(path.join(kept, `${id}.${ext}`), path.join(to, `${id}.${ext}`))
  return to
}

// A cut list as the cut tool writes one for a plan, from sections given in bars.
type Sec = { season: string; music?: string; bars: number; shot?: string }
const cutFrom = (secs: Sec[], more: Cut = {}): Cut => {
  let f = 0
  const sections = secs.map((s) => {
    const first = f
    f += s.bars * FB
    return { season: s.season, first, last: f - 1, from: first / fps, to: f / fps, bars: s.bars, ...(s.music !== undefined ? { music: s.music } : {}), ...(s.shot ? { shot: s.shot } : {}) }
  })
  return {
    version: 2,
    plan: 'trial',
    source: 'default-grid',
    fps,
    bpm: config.film.defaultBpm,
    beatsPerBar: config.film.beatsPerBar,
    frameCount: f,
    seconds: f / fps,
    barLines: Array.from({ length: f / FB }, (_, k) => k * FB),
    sections,
    shakes: [],
    landings: [],
    globes: [],
    cues: [],
    ambience: [],
    opening: { frameCount: 90, seconds: 1.5, cues: [] },
    ...more,
  }
}
const at = (frame: number): number => frame / fps
const XS = [-341, -101, 139, 379]
const IDS = ['one', 'two', 'three', 'four']
const SEASONS = ['winter', 'spring', 'summer', 'fall']
const row = (first: number, last: number, shake: { first: number; landing: number } | null, order = [0, 1, 2, 3]) => ({
  shot: 'row',
  first,
  last,
  music: 'fall',
  ambience: null,
  globes: order.map((k) => ({ id: IDS[k]!, season: SEASONS[k]!, xMm: XS[k]!, zMm: 550, shake: shake ? { to: SEASONS[(k + 1) % 4]!, ...shake } : null })),
})

// The plan of these tests, the shape of the film's first plan in ten bars: winter 2 bars, spring 2, fall 2, then two
// `globes` shots under fall's track, a line of 1 bar and a row of 3. Two shakes between the seasons, and in the row four
// globes shaken at once from frame 1152 to their landing on 1296, one bar before the film's end.
const SHAKES = [
  { shot: 'shake-1', from: 'winter', to: 'spring', first: FB, landing: 2 * FB },
  { shot: 'shake-2', from: 'spring', to: 'fall', first: 3 * FB, landing: 4 * FB },
]
const FOUR = { first: 8 * FB, landing: 9 * FB }
const planCut = (more: Cut = {}): Cut =>
  cutFrom(
    [
      { season: 'winter', music: 'winter', bars: 2 },
      { season: 'spring', music: 'spring', bars: 2 },
      { season: 'fall', music: 'fall', bars: 2 },
      { season: 'globes', music: 'fall', bars: 1, shot: 'line' },
      { season: 'globes', music: 'fall', bars: 3, shot: 'row' },
    ],
    {
      shakes: SHAKES,
      landings: [2 * FB, 4 * FB],
      globes: [
        { shot: 'line', first: 6 * FB, last: 7 * FB - 1, music: 'fall', ambience: null, globes: IDS.map((id, k) => ({ id, season: SEASONS[k]!, xMm: -240 + 160 * k, zMm: 700 - 220 * k, shake: null })) },
        row(7 * FB, 10 * FB - 1, FOUR),
      ],
      cues: [
        { cue: 'music-box', frame: 0, at: 0, optional: true },
        { cue: 'lift', frame: FB, at: at(FB) },
        { cue: 'shake-spring', frame: FB, at: at(FB) },
        { cue: 'land-spring', frame: 2 * FB, at: at(2 * FB) },
        { cue: 'glass-clink', frame: 2 * FB, at: at(2 * FB) },
        { cue: 'lift', frame: 3 * FB, at: at(3 * FB) },
        { cue: 'shake-fall', frame: 3 * FB, at: at(3 * FB) },
        { cue: 'land-fall', frame: 4 * FB, at: at(4 * FB) },
        { cue: 'glass-clink', frame: 4 * FB, at: at(4 * FB) },
        ...IDS.flatMap((globe, k) => [
          { cue: 'lift', frame: FOUR.first, at: at(FOUR.first), globe },
          { cue: `shake-${SEASONS[(k + 1) % 4]!}`, frame: FOUR.first, at: at(FOUR.first), globe },
        ]),
        ...IDS.flatMap((globe, k) => [
          { cue: `land-${SEASONS[(k + 1) % 4]!}`, frame: FOUR.landing, at: at(FOUR.landing), globe },
          { cue: 'glass-clink', frame: FOUR.landing, at: at(FOUR.landing), globe },
        ]),
      ],
      ambience: [
        { cue: 'amb-winter', from: 0, to: at(2 * FB), fadeIn: 0, fadeOut: bar },
        { cue: 'amb-spring', from: at(FB), to: at(4 * FB), fadeIn: bar, fadeOut: bar },
        { cue: 'amb-fall', from: at(3 * FB), to: at(6 * FB), fadeIn: bar, fadeOut: bar / 4 },
      ],
      ...more,
    },
  )

// Order 482, R1 and R2. The same plan with the row shaken as a ripple: the four globes one after another from left to
// right, 36 frames apart, each for one bar, so that each begins before the one before it has landed. The first begins
// on frame 1044 and the last lands on frame 1296, the landing of the four at once: a span of 252 frames, 4.2 s.
const RIPPLE = IDS.map((_, k) => ({ first: 7 * FB + 36 * (k + 1), landing: 8 * FB + 36 * (k + 1) }))
const rippleCut = (more: Cut = {}): Cut => {
  const base = planCut()
  const shot = row(7 * FB, 10 * FB - 1, null)
  return planCut({
    globes: [(base.globes as unknown[])[0], { ...shot, globes: shot.globes.map((g, k) => ({ ...g, shake: { to: SEASONS[(k + 1) % 4]!, ...RIPPLE[k]! } })) }],
    cues: [
      ...(base.cues as { globe?: string }[]).filter((c) => c.globe === undefined),
      ...IDS.flatMap((globe, k) => [
        { cue: 'lift', frame: RIPPLE[k]!.first, at: at(RIPPLE[k]!.first), globe },
        { cue: `shake-${SEASONS[(k + 1) % 4]!}`, frame: RIPPLE[k]!.first, at: at(RIPPLE[k]!.first), globe },
        { cue: `land-${SEASONS[(k + 1) % 4]!}`, frame: RIPPLE[k]!.landing, at: at(RIPPLE[k]!.landing), globe },
        { cue: 'glass-clink', frame: RIPPLE[k]!.landing, at: at(RIPPLE[k]!.landing), globe },
      ]),
    ],
    ...more,
  })
}

// How far the stem lies from the track at one gain, over samples [from, to) of the film: the largest difference.
// `src` is the track's sample that lies on the film's sample `begin`.
const apart = (stem: Sound, track: Sound, gain: number, begin: number, src: number, from: number, to: number): number => {
  let most = 0
  for (let i = from; i < to; i++) most = Math.max(most, Math.abs(stem.L[i]! - track.L[src + i - begin]! * gain), Math.abs(stem.R[i]! - track.R[src + i - begin]! * gain))
  return most
}
const peakOf = (x: Float64Array, from: number, n: number): number => {
  let top = 0
  for (let i = Math.max(0, from); i < Math.min(x.length, from + n); i++) top = Math.max(top, Math.abs(x[i]!))
  return top
}
const part = (m: Mixed, id: string): Part => m.report.music.parts.find((p) => p.id === id)!
const trackFile = (to: string, id: string): Sound => A.decodeFile(path.join(to, `${id}.wav`))

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-mix-'))
  kept = path.join(dir, 'kept')
  maps = path.join(dir, 'maps')
  fs.mkdirSync(kept)
  fs.mkdirSync(maps)
  // Winter's first two bars hold next to nothing, as the film's winter track begins: its first bar with music is 2.
  write(kept, 'music-winter', trackOf([0.0005, 0.0005, 0.3, 0.3, 0.3, 0.3], 220))
  // Spring's first bar line lies 0.25 s into its file, and its map says so.
  write(kept, 'music-spring', trackOf([0.3, 0.3, 0.3, 0.3, 0.3, 0.3], 277, LEAD))
  fs.writeFileSync(path.join(maps, 'music-spring.json'), JSON.stringify({ barLines: Array.from({ length: 6 }, (_, k) => LEAD + k * bar) }))
  write(kept, 'music-summer', trackOf([0.3, 0.3, 0.3, 0.3], 330))
  write(kept, 'music-fall', trackOf([0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3], 147))
  // A file under the name the old mix asked for. No mix may read it.
  write(kept, 'music-globes', trackOf([0.3, 0.3, 0.3, 0.3], 500))
  write(kept, 'lift', click(3000, 0.05))
  write(kept, 'glass-clink', click(5000, 0.05))
  write(kept, 'music-box', click(1500, 0.05))
  write(kept, 'amb-winter', noise(6, 0.2, 7))
  write(kept, 'amb-spring', noise(6, 0.2, 11))
  write(kept, 'amb-fall', noise(6, 0.2, 13))
  for (const [k, s] of SEASONS.entries()) write(kept, `shake-${s}`, noise(2.2, 0.25, 31 + k))
  for (const [k, s] of SEASONS.entries()) write(kept, `land-${s}`, noise(0.6, 0.3, 51 + k))
})

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('the music of a plan (order 453, points a to d)', () => {
  let music = ''
  let one: Mixed
  let gain = 1
  beforeAll(() => {
    music = folder('music', ['music-winter', 'music-spring', 'music-summer', 'music-fall', 'music-globes'])
    one = A.mixFilm({ cut: planCut(), candidate: 'four-tracks', keptDir: music, mapsDir: maps })
    gain = A.lin(one.report.master.gainDb)
  }, SLOW)

  it('a: a section names its track in `music`, then by its season, and no word but a season of the config names one', () => {
    expect(A.sectionMusic({ season: 'globes', music: 'fall' })).toBe('music-fall')
    expect(A.sectionMusic({ season: 'winter' })).toBe('music-winter')
    expect(A.sectionMusic({ season: 'winter', music: 'spring' })).toBe('music-spring')
    expect(A.sectionMusic({ season: 'globes' })).toBeNull()
    expect(A.sectionMusic({ season: 'globes', music: 'globes' })).toBeNull()
    expect(A.sectionMusic({ season: 'fall', music: 'one-piece' })).toBeNull()
    expect(A.sectionMusic({})).toBeNull()
    for (const s of config.seasons) expect(A.sectionMusic({ season: 'globes', music: s })).toBe(`music-${s}`)
  })

  it('a: the two `globes` sections play the track their `music` names, and the file named after the word globes is never read', () => {
    expect(one.report.music.parts.map((p) => p.id)).toEqual(['music-winter', 'music-spring', 'music-fall'])
    // The folder holds a file under that name, and the mix has not opened it. The cues are skipped: this folder holds music alone.
    expect(fs.existsSync(path.join(music, 'music-globes.wav'))).toBe(true)
    expect(Object.keys(one.report.inputs).sort()).toEqual(['music-fall', 'music-spring', 'music-winter'])
    expect(one.report.skipped.map((s) => s.cue).filter((c) => /^music-(?!box$)/.test(c))).toEqual([])
    expect(one.report.music.without).toBeUndefined()
    // The stem sounds under both shots: each of their bars holds the level of a bar of fall's own section.
    const level = (frame: number): number => A.levelDb(one.music, sampleOf(frame) + RISE, sampleOf(frame + FB))
    for (const frame of [6 * FB, 7 * FB]) expect(Math.abs(level(frame) - level(5 * FB)), `the bar from frame ${frame}`).toBeLessThan(1.5)
  })

  it('a: a section that names a season other than its own plays that season, and a `globes` section without `music` has none and is named', () => {
    const cut = cutFrom([
      { season: 'winter', music: 'spring', bars: 2 },
      { season: 'globes', bars: 1, shot: 'line' },
      { season: 'fall', bars: 2 },
    ])
    // A folder without a file named after the word globes: the mix does not ask for one, so it misses none.
    const plain = folder('plain', ['music-winter', 'music-spring', 'music-summer', 'music-fall'])
    const m = A.mixFilm({ cut, candidate: 'four-tracks', keptDir: plain, mapsDir: maps })
    expect(m.report.music.parts.map((p) => [p.id, p.at, p.sections])).toEqual([['music-spring', 0, 1], ['music-fall', at(3 * FB), 1]])
    expect(Object.keys(m.report.inputs).sort()).toEqual(['music-fall', 'music-spring'])
    expect(m.report.skipped).toEqual([])
    expect(m.report.music.without).toEqual([{ section: 1, from: at(2 * FB), to: at(3 * FB), names: 'globes', why: '"globes" is no season of the film: no track is asked for' }])
    expect(peakOf(m.music.L, sampleOf(2 * FB), SB)).toBe(0)
    expect(peakOf(m.music.L, sampleOf(3 * FB), SB)).toBeGreaterThan(0.01)
  }, SLOW)

  it('b: a run of sections with one track is as long as its bars, begins on its first frame and plays the kept file on, sample after sample, across the cuts inside it', () => {
    const fall = part(one, 'music-fall')
    const track = trackFile(music, 'music-fall')
    const begin = sampleOf(4 * FB)
    const src = Math.round(fall.sourceAt * rate)
    expect(fall.at).toBe(at(4 * FB))
    // The samples first. Around the cut onto the line (frame 864) and the cut onto the row (frame 1008) the stem is
    // the kept file at one gain, 50 ms before and 50 ms after: the track's own time runs on through both.
    for (const cutFrame of [6 * FB, 7 * FB]) expect(apart(one.music, track, gain, begin, src, sampleOf(cutFrame) - 2400, sampleOf(cutFrame) + 2400), `the cut on frame ${cutFrame}`).toBeLessThan(EXACT)
    // And so it is from the end of its rise to the first frame of the four globes' shake, 4 bars and 2 ms on.
    expect(apart(one.music, track, gain, begin, src, begin + RISE, sampleOf(FOUR.first))).toBeLessThan(EXACT)
    // After the landing the same file goes on where its own time has come to, not from an earlier bar.
    expect(apart(one.music, track, gain, begin, src, sampleOf(FOUR.landing) + RISE, one.music.L.length - BEAT)).toBeLessThan(EXACT)
    expect(peakOf(one.music.L, begin + RISE, 5 * SB)).toBeGreaterThan(0.05)
    // The record says the same. Six bars from frame 576 to the film's end, through fall's section and both shots: one
    // part, not three, and each run as many bars as its sections have.
    expect(fall.sections).toBe(3)
    expect(fall.seconds).toBeCloseTo(6 * bar, 9)
    expect(fall.toBar - fall.fromBar + 1).toBe(6)
    expect(part(one, 'music-winter').toBar - part(one, 'music-winter').fromBar + 1).toBe(2)
    expect(part(one, 'music-spring').seconds).toBeCloseTo(2 * bar, 9)
  })

  it('b: a run that is longer than what its track holds plays the file to its last sample, then nothing, and the record says from where', () => {
    // Summer's file holds four bars and half a second. Six bars are asked of it, and it is the film's last run.
    const cut = cutFrom([{ season: 'winter', bars: 2 }, { season: 'summer', bars: 3 }, { season: 'globes', music: 'summer', bars: 3, shot: 'row' }], { globes: [row(5 * FB, 8 * FB - 1, null)] })
    const m = A.mixFilm({ cut, candidate: 'four-tracks', keptDir: music, mapsDir: maps })
    const g = A.lin(m.report.master.gainDb)
    const track = trackFile(music, 'music-summer')
    const has = track.L.length / rate
    const begin = sampleOf(2 * FB)
    expect(has).toBeLessThan(6 * bar)
    // The whole file from its first bar line, at one gain, to its last sample: no bar of it is played twice, none is
    // stretched and no other file is laid after it. From there to the film's end the stem is exact zero.
    expect(apart(m.music, track, g, begin, 0, begin + RISE, begin + track.L.length)).toBeLessThan(EXACT)
    expect(peakOf(m.music.L, begin + track.L.length, m.music.L.length)).toBe(0)
    expect(peakOf(m.music.R, begin + track.L.length, m.music.L.length)).toBe(0)
    expect(m.report.music.short).toEqual([{ id: 'music-summer', at: at(2 * FB), asked: Math.round(6 * bar * 1000) / 1000, has: Math.round(has * 1000) / 1000, noMusicFrom: Math.round((at(2 * FB) + has) * 1000) / 1000, noMusicTo: at(8 * FB) }])
    const summer = part(m, 'music-summer')
    expect([summer.fromBar, summer.sourceAt, summer.sections, summer.seconds]).toEqual([0, 0, 2, Math.round(has * 1000) / 1000])
    // A run that its track covers names no such thing.
    expect(one.report.music.short).toBeUndefined()
  }, SLOW)

  it("c: every run begins on a bar line of the film with a bar line of its track, and the film's last run ends on the track's last bar with music", () => {
    for (const p of one.report.music.parts) expect(Number.isInteger(Math.round((p.at / bar) * 1e6) / 1e6), `${p.id} at ${p.at} s`).toBe(true)
    const winter = part(one, 'music-winter')
    const spring = part(one, 'music-spring')
    const fall = part(one, 'music-fall')
    // Winter: its first bar with music, as in the film of today. Spring: its first bar line, which its map puts 0.25 s
    // into the file. Fall, the last run: the six bars that end on its last bar with music.
    expect([winter.fromBar, winter.toBar, winter.sourceAt, winter.firstBarWithMusic, winter.barLines]).toEqual([2, 3, 2 * bar, 2, 'grid'])
    expect([spring.fromBar, spring.toBar, spring.sourceAt, spring.firstBarWithMusic, spring.barLines]).toEqual([0, 1, LEAD, 0, 'map'])
    expect([fall.fromBar, fall.toBar, fall.sourceAt, fall.lastBarWithMusic]).toEqual([2, 7, 2 * bar, 7])
    // The samples say the same: the stem on spring's first frame is the track from 0.25 s on, bar line on bar line.
    const track = trackFile(music, 'music-spring')
    const begin = sampleOf(2 * FB)
    expect(apart(one.music, track, gain, begin, Math.round(LEAD * rate), begin + RISE, sampleOf(3 * FB))).toBeLessThan(EXACT)
    expect(apart(one.music, trackFile(music, 'music-winter'), gain, 0, 2 * SB, RISE, sampleOf(FB))).toBeLessThan(EXACT)
  })

  it('c: at a landing the track that ends has fallen to nothing on the sample before, and what follows begins on the landing with nothing and is whole 2 ms later', () => {
    // The two landings between the seasons, where one track ends and another begins, and the landing of the four
    // globes, where fall's track ends its thinning and goes on. The track's sample that lies on a landing is counted
    // from the record of the run that plays there: its first second in the file and its first second in the film.
    const joins: [number, string][] = [
      [2 * FB, 'music-spring'],
      [4 * FB, 'music-fall'],
      [FOUR.landing, 'music-fall'],
    ]
    for (const [frame, id] of joins) {
      const s = sampleOf(frame)
      const track = trackFile(music, id)
      const run = part(one, id)
      const src = Math.round(run.sourceAt * rate) + s - Math.round(run.at * rate)
      const whole = peakOf(track.L, src, SB) * gain
      // The last 2 ms before the landing: under a thousandth of the track's own peak, and the last sample under a
      // hundred thousandth of it.
      expect(peakOf(one.music.L, s - RISE, RISE) / whole, `before frame ${frame}`).toBeLessThan(1e-3)
      expect(Math.abs(one.music.L[s - 1]!) / whole, `the sample before frame ${frame}`).toBeLessThan(1e-5)
      // The landing's own sample is nothing, the rise is under the track, and from 2 ms on it is the track.
      expect(one.music.L[s], `frame ${frame}`).toBe(0)
      for (let i = 1; i < RISE; i++) expect(Math.abs(one.music.L[s + i]!)).toBeLessThanOrEqual(Math.abs(track.L[src + i]! * gain))
      expect(apart(one.music, track, gain, s, src, s + RISE, s + 4800), `after frame ${frame}`).toBeLessThan(EXACT)
    }
  })

  it('d: the music is thinned from the first frame of a shake to its landing, the four globes among them, and the record names each span', () => {
    const spans: [number, number, string, number, number][] = [
      [FB, 2 * FB, 'music-winter', 0, 2 * SB],
      [3 * FB, 4 * FB, 'music-spring', sampleOf(2 * FB), Math.round(LEAD * rate)],
      [FOUR.first, FOUR.landing, 'music-fall', sampleOf(4 * FB), 2 * SB],
    ]
    for (const [first, landing, id, begin, src] of spans) {
      const track = trackFile(music, id)
      const a = sampleOf(first)
      const b = sampleOf(landing)
      const own = (from: number, to: number): number => {
        let e = 0
        for (let i = from; i < to; i++) e += (track.L[src + i - begin]! * gain) ** 2
        return 10 * Math.log10(e / (to - from))
      }
      // The half second before the shake is the track itself, and the shake's first sample is too.
      expect(apart(one.music, track, gain, begin, src, Math.max(begin + RISE, a - rate / 2), a), `before frame ${first}`).toBeLessThan(EXACT)
      // Then it thins: by its last quarter it stands more than 9 dB under the track, and it ends on nothing.
      const quarter = Math.round((b - a) / 4)
      expect(A.levelDb(one.music, b - quarter, b) - own(b - quarter, b), `the last quarter of the shake from frame ${first}`).toBeLessThan(-9)
      expect(A.levelDb(one.music, a + quarter, a + 2 * quarter) - own(a + quarter, a + 2 * quarter)).toBeLessThan(-1.5)
    }
    // The bar before each cut is no shake: the stem there is the track, as loud as the track is.
    const fall = trackFile(music, 'music-fall')
    for (const cutFrame of [6 * FB, 7 * FB]) expect(apart(one.music, fall, gain, sampleOf(4 * FB), 2 * SB, sampleOf(cutFrame - FB) + RISE, sampleOf(cutFrame)), `the bar before the cut on frame ${cutFrame}`).toBeLessThan(EXACT)
    expect(one.report.music.parts.map((p) => [p.id, p.thinned, p.thinnedOver])).toEqual([
      ['music-winter', true, [{ from: at(FB), to: at(2 * FB) }]],
      ['music-spring', true, [{ from: at(3 * FB), to: at(4 * FB) }]],
      ['music-fall', true, [{ from: at(FOUR.first), to: at(FOUR.landing) }]],
    ])
  })

  it('d: nothing is done to the music at a cut, and a shake of half a bar thins half a bar', () => {
    // Two sections with a hard cut between them and no shake in the cut list: winter plays to its last sample.
    const hard = A.mixFilm({ cut: cutFrom([{ season: 'fall', bars: 2 }, { season: 'spring', bars: 2 }]), candidate: 'four-tracks', keptDir: music, mapsDir: maps })
    const g = A.lin(hard.report.master.gainDb)
    expect(apart(hard.music, trackFile(music, 'music-fall'), g, 0, 0, RISE, sampleOf(2 * FB))).toBeLessThan(EXACT)
    expect(hard.music.L[sampleOf(2 * FB)]).toBe(0)
    expect(apart(hard.music, trackFile(music, 'music-spring'), g, sampleOf(2 * FB), Math.round(LEAD * rate) + (6 - 2) * SB, sampleOf(2 * FB) + RISE, hard.music.L.length - BEAT)).toBeLessThan(EXACT)
    expect(hard.report.music.parts.map((p) => [p.id, p.thinned, p.thinnedOver])).toEqual([['music-fall', false, []], ['music-spring', false, []]])
    // The same two sections with a shake over the second half of fall's last bar.
    const half = 2 * FB - FB / 2
    const short = A.mixFilm({ cut: cutFrom([{ season: 'fall', bars: 2 }, { season: 'spring', bars: 2 }], { shakes: [{ shot: 'shake-1', first: half, landing: 2 * FB }], landings: [2 * FB] }), candidate: 'four-tracks', keptDir: music, mapsDir: maps })
    const gs = A.lin(short.report.master.gainDb)
    expect(apart(short.music, trackFile(music, 'music-fall'), gs, 0, 0, RISE, sampleOf(half))).toBeLessThan(EXACT)
    expect(Math.abs(short.music.L[sampleOf(2 * FB) - 1]!)).toBeLessThan(1e-6)
    expect(short.report.music.parts[0]!.thinnedOver).toEqual([{ from: at(half), to: at(2 * FB) }])
  }, SLOW)

  it('d: the shakes of a cut list are read from `shakes` and from the globes, each span once, and a cut list that names neither keeps the old rule', () => {
    expect(A.shakeWindows(planCut())).toEqual([
      { from: at(FB), to: at(2 * FB), first: FB, landing: 2 * FB },
      { from: at(3 * FB), to: at(4 * FB), first: 3 * FB, landing: 4 * FB },
      { from: at(FOUR.first), to: at(FOUR.landing), first: FOUR.first, landing: FOUR.landing },
    ])
    expect(A.globeLandings(planCut())).toEqual([FOUR.landing])
    expect(A.shakeWindows(cutFrom([{ season: 'winter', bars: 2 }, { season: 'spring', bars: 2 }]))).toEqual([])
    // Made before shakes were written into the cut list: the last bar of every section but the last.
    const old = cutFrom([{ season: 'winter', bars: 2 }, { season: 'spring', bars: 3 }, { season: 'fall', bars: 2 }])
    delete old.shakes
    delete old.globes
    expect(A.shakeWindows(old)).toEqual([{ from: bar, to: 2 * bar }, { from: 4 * bar, to: 5 * bar }])
    expect(A.globeLandings(old)).toEqual([])
  })
})

describe('several globes shaken at once (order 453, point e)', () => {
  const places = [-0.5, -1 / 6, 1 / 6, 0.5]

  it('each of four comes down by 6.02 dB, sounds 12 ms after the one to its left and lies at its place in the row', () => {
    expect(A.GLOBES).toEqual({ stepMs: 12, spreadMs: 36, panMost: 0.5 })
    const cut = planCut()
    const cues = cut.cues as { cue: string; frame: number; globe?: string }[]
    const laid = A.globeCues(cut)
    expect(laid.length).toBe(cues.length)
    for (const [i, c] of cues.entries()) {
      const g = laid[i]!
      if (c.globe === undefined) {
        expect(g, `${c.cue} on frame ${c.frame}`).toBeNull()
        continue
      }
      const k = IDS.indexOf(c.globe)
      expect([g!.shot, g!.globe, g!.xMm, g!.globes, g!.index], `${c.cue} of ${c.globe}`).toEqual(['row', c.globe, XS[k], 4, k])
      expect(g!.gainDb).toBeCloseTo(-10 * Math.log10(4), 9)
      expect(g!.gainDb).toBeCloseTo(-6.0206, 4)
      expect(g!.delaySeconds).toBeCloseTo(k * 0.012, 12)
      expect(g!.place).toBeCloseTo(places[k]!, 12)
    }
    // Sixteen cues of globes: four lifts and four shakes on the first frame, four landings and four clinks on the landing.
    expect(laid.filter((g) => g !== null).length).toBe(16)
  })

  it('the order is the order the globes stand in from the left, whatever order the cut list holds them in', () => {
    const turned = planCut({ globes: [row(7 * FB, 10 * FB - 1, FOUR, [2, 0, 3, 1])] })
    const laid = A.globeCues(turned)
    const cues = turned.cues as { cue: string; globe?: string }[]
    for (const [i, c] of cues.entries()) if (c.globe !== undefined) expect([laid[i]!.index, laid[i]!.xMm], c.globe).toEqual([IDS.indexOf(c.globe), XS[IDS.indexOf(c.globe)]])
  })

  it('two at once come down by 3.01 dB, one alone by nothing, and more than four still sound within 36 ms', () => {
    const lifts = (frames: number[]): Cut => planCut({ globes: [row(7 * FB, 10 * FB - 1, null)], cues: IDS.map((globe, k) => ({ cue: 'lift', frame: frames[k]!, at: at(frames[k]!), globe })) })
    // The two on the left on one frame, the two on the right on another: each pair is an event of two, at its places.
    const pairs = A.globeCues(lifts([8 * FB, 8 * FB, 8 * FB + 30, 8 * FB + 30]))
    expect(pairs.map((g) => [g!.globes, g!.index, Math.round(g!.delaySeconds * 1000)])).toEqual([[2, 0, 0], [2, 1, 12], [2, 0, 0], [2, 1, 12]])
    for (const [k, g] of pairs.entries()) {
      expect(g!.gainDb).toBeCloseTo(-10 * Math.log10(2), 9)
      expect(g!.place).toBeCloseTo(places[k]!, 12)
    }
    // Each on a frame of its own: its level and its frame as they are, and its place.
    const alone = A.globeCues(lifts([8 * FB, 8 * FB + 10, 8 * FB + 20, 8 * FB + 30]))
    expect(alone.map((g) => [g!.globes, g!.index, g!.delaySeconds, g!.gainDb])).toEqual([[1, 0, 0, 0], [1, 0, 0, 0], [1, 0, 0, 0], [1, 0, 0, 0]])
    expect(alone.map((g) => Math.round(g!.place * 1e6) / 1e6)).toEqual(places.map((p) => Math.round(p * 1e6) / 1e6))
    // Seven in a row: 6 ms apart, the last 36 ms after the first, each 8.45 dB down.
    const seven = Array.from({ length: 7 }, (_, k) => ({ id: `g${k}`, season: 'winter', xMm: -360 + 120 * k, zMm: 550, shake: null }))
    const many = A.globeCues({ ...planCut(), globes: [{ shot: 'row', first: 7 * FB, last: 10 * FB - 1, globes: seven }], cues: seven.map((x) => ({ cue: 'lift', frame: 8 * FB, at: at(8 * FB), globe: x.id })) })
    expect(many.map((g) => Math.round(g!.delaySeconds * 1e6) / 1e6)).toEqual([0, 0.006, 0.012, 0.018, 0.024, 0.03, 0.036])
    for (const g of many) expect(g!.gainDb).toBeCloseTo(-10 * Math.log10(7), 9)
    expect(many.map((g) => Math.round(g!.place * 1e6) / 1e6)).toEqual([-0.5, -0.333333, -0.166667, 0, 0.166667, 0.333333, 0.5])
    // A cue whose globe the cut list does not hold, and a cut list without a `globes` shot: laid as every cue is.
    expect(A.globeCues({ ...planCut(), cues: [{ cue: 'lift', frame: 8 * FB, at: at(8 * FB), globe: 'five' }] })).toEqual([null])
    expect(A.globeCues({ cues: [{ cue: 'lift', frame: 8, at: 1 }] })).toEqual([null])
  })

  it('a place moves a sound between the channels and takes nothing from its energy', () => {
    expect(A.panGains(0)).toEqual([1, 1])
    for (const p of [-1, -0.5, -1 / 6, 1 / 6, 0.5, 1]) {
      const [l, r] = A.panGains(p)
      expect(l * l + r * r).toBeCloseTo(2, 12)
      expect(A.panGains(-p)[0]).toBeCloseTo(r, 12)
      expect(Math.sign(Math.round((r - l) * 1e9))).toBe(Math.sign(p))
    }
    expect(A.db(A.panGains(-0.5)[0] / A.panGains(-0.5)[1])).toBeCloseTo(7.656, 3)
    expect(A.db(A.panGains(-1 / 6)[0] / A.panGains(-1 / 6)[1])).toBeCloseTo(2.3, 2)
  })

  // The mix itself, read from its samples. The kept sounds are a lift and a clink of 2 ms each and one bed that ends
  // before the first of them, so every click stands alone in silence and can be read by its own peak. One lift alone
  // on frame 144 is the measure: the four of frame 1152 are read against it in the same film.
  describe('in a mixed film', () => {
    let m: Mixed
    // The same film with the seasons' two clinks laid DOWN dB lower (order 482, S2): there the landing of the four
    // begins DOWN dB over the seasons' before any trim, so the matching of the landings has work to do.
    let quiet: Mixed
    const DOWN = 5
    const single = sampleOf(FB)
    const four = sampleOf(FOUR.first)
    const step = Math.round(0.012 * rate)
    // One click of the film, read from its samples: the level of its two peaks together, and left over right.
    const clickAt = (x: Mixed, from: number): { level: number; leftOverRightDb: number } => {
      const l = peakOf(x.audio.L, from, CLICK)
      const r = peakOf(x.audio.R, from, CLICK)
      return { level: Math.sqrt((l * l + r * r) / 2), leftOverRightDb: A.db(l / r) }
    }
    beforeAll(() => {
      const clicks = folder('clicks', ['lift', 'glass-clink', 'amb-winter'])
      const cut = planCut({ ambience: [{ cue: 'amb-winter', from: 0, to: 2, fadeIn: 0, fadeOut: 0.2 }] })
      m = A.mixFilm({ cut, candidate: 'blockout', keptDir: clicks, mapsDir: maps })
      const cues = (cut.cues as { cue: string; globe?: string }[]).map((c) => (c.cue === 'glass-clink' && c.globe === undefined ? { ...c, gainDb: -DOWN } : c))
      quiet = A.mixFilm({ cut: { ...cut, cues }, candidate: 'blockout', keptDir: clicks, mapsDir: maps })
    }, SLOW)

    it('four lifts on one frame are four clicks, each 6.02 dB under one lift alone, 12 ms apart from left to right, the first on the first sample of the frame', () => {
      const L = m.audio.L
      const R = m.audio.R
      const alone = peakOf(L, single, CLICK)
      expect(alone).toBeGreaterThan(0.001)
      expect(peakOf(R, single, CLICK)).toBeCloseTo(alone, 9)
      // Nothing before the frame, the first click on its first sample, and nothing between two clicks.
      expect(peakOf(L, four - 4800, 4800)).toBe(0)
      expect(L[four]).not.toBe(0)
      const wantDb = [7.656, 2.3, -2.3, -7.656]
      for (let k = 0; k < 4; k++) {
        const l = peakOf(L, four + k * step, CLICK)
        const r = peakOf(R, four + k * step, CLICK)
        expect(A.db(Math.sqrt((l * l + r * r) / 2) / alone), `globe ${IDS[k]!}`).toBeCloseTo(-6.0206, 2)
        expect(A.db(l / r), `globe ${IDS[k]!}, left over right`).toBeCloseTo(wantDb[k]!, 2)
        expect(peakOf(L, four + k * step + CLICK, step - CLICK), `after globe ${IDS[k]!}`).toBe(0)
        expect(peakOf(R, four + k * step + CLICK, step - CLICK), `after globe ${IDS[k]!}`).toBe(0)
      }
      // No channel of any of the four reaches the peak of the one alone.
      expect(A.db(Math.max(peakOf(L, four, 4 * step), peakOf(R, four, 4 * step)) / alone)).toBeLessThan(-3)
    })

    it('the four together carry the energy of one, where four of one file on one sample stood 12.04 dB over it', () => {
      const window = Math.round(0.05 * rate)
      const event = A.levelDb(m.audio, four, four + window) - A.levelDb(m.audio, single, single + window)
      expect(event).toBeGreaterThan(-0.05)
      expect(event).toBeLessThan(0.05)
    })

    it('the record names each globe of the event: its place in the row, its step, its level and where it sounds', () => {
      const lifts = m.report.placed.filter((p) => p.cue === 'lift')
      expect(lifts.slice(0, 2).map((p) => [p.at, p.globe])).toEqual([[at(FB), undefined], [at(3 * FB), undefined]])
      expect(lifts.slice(2).map((p) => [p.at, p.globe, p.shot, p.globes, p.index, p.stepMs, p.groupDb, p.place, p.sounds, p.leftOverRightDb])).toEqual([
        [at(FOUR.first), 'one', 'row', 4, 0, 0, -6.021, -0.5, at(FOUR.first), 7.656],
        [at(FOUR.first), 'two', 'row', 4, 1, 12, -6.021, -0.1667, Math.round((at(FOUR.first) + 0.012) * 1e5) / 1e5, 2.3],
        [at(FOUR.first), 'three', 'row', 4, 2, 24, -6.021, 0.1667, Math.round((at(FOUR.first) + 0.024) * 1e5) / 1e5, -2.3],
        [at(FOUR.first), 'four', 'row', 4, 3, 36, -6.021, 0.5, Math.round((at(FOUR.first) + 0.036) * 1e5) / 1e5, -7.656],
      ])
      const clinks = m.report.placed.filter((p) => p.cue === 'glass-clink' && p.globe !== undefined)
      expect(clinks.map((p) => [p.at, p.globe, p.stepMs, p.groupDb])).toEqual(IDS.map((id, k) => [at(FOUR.landing), id, 12 * k, -6.021]))
      // The four clinks of the landing lie on the landing's frame and the three steps after it.
      for (let k = 0; k < 4; k++) expect(peakOf(m.audio.L, sampleOf(FOUR.landing) + k * step, CLICK), IDS[k]!).toBeGreaterThan(0)
      expect(peakOf(m.audio.L, sampleOf(FOUR.landing) + 4 * step, 4800)).toBe(0)
      // Order 482, S2. What the record names is what the film holds, read from its samples. Each lift and each clink of
      // the four against one of its kind alone in the same film (the lift of frame 144, the clink of frame 288): its
      // level is the record's `groupDb`, with the difference of the two landings' trims for a clink, since a trim lies
      // on the first 50 ms of a landing; its channels stand as `leftOverRightDb` says; and its first sample is the
      // sample of `sounds`, with nothing between it and the click before it.
      const trims = m.report.landings.trimsDb
      expect(m.report.landings.at).toEqual([at(2 * FB), at(4 * FB), at(FOUR.landing)])
      for (const [cue, aloneFrame, list, trimDb] of [['lift', FB, lifts.slice(2), 0], ['glass-clink', 2 * FB, clinks, trims[2]! - trims[0]!]] as const) {
        const alone = clickAt(m, sampleOf(aloneFrame))
        expect(alone.level, `one ${cue} alone`).toBeGreaterThan(0.001)
        expect(alone.leftOverRightDb, `one ${cue} alone, left over right`).toBeCloseTo(0, 6)
        expect(list.length, cue).toBe(4)
        for (const p of list) {
          const s0 = Math.round(p.sounds! * rate)
          const read = clickAt(m, s0)
          expect(A.db(read.level / alone.level), `${cue} of ${p.globe!}, level under one alone`).toBeCloseTo(p.groupDb! + trimDb, 1)
          expect(read.leftOverRightDb, `${cue} of ${p.globe!}, left over right`).toBeCloseTo(p.leftOverRightDb!, 2)
          expect(m.audio.L[s0], `${cue} of ${p.globe!}, the sample of \`sounds\``).not.toBe(0)
          expect(peakOf(m.audio.L, s0 - (step - CLICK), step - CLICK), `before the ${cue} of ${p.globe!}`).toBe(0)
          expect(peakOf(m.audio.R, s0 - (step - CLICK), step - CLICK), `before the ${cue} of ${p.globe!}`).toBe(0)
        }
      }
    })

    it("the landing of the four is matched with the seasons' landings, and the film holds its loudness and its peak", () => {
      expect(m.report.landings.at).toEqual([at(2 * FB), at(4 * FB), at(FOUR.landing)])
      expect(m.report.landings.spreadDb).toBeLessThanOrEqual(1)
      expect(Math.abs(A.loudness(m.audio) - config.audio.filmLoudnessLufs)).toBeLessThan(0.5)
      expect(A.db(A.truePeak(m.audio))).toBeLessThanOrEqual(config.audio.truePeakDb)
      expect(m.report.master.encoded!.truePeakDb).toBeLessThanOrEqual(config.audio.truePeakDb)
      // Order 482, S2. The same read from the samples: the first 50 ms of the three landings, at most 1 dB apart.
      const frames = [2 * FB, 4 * FB, FOUR.landing]
      const open = (x: Mixed): number[] => frames.map((f) => A.levelDb(x.audio, sampleOf(f), sampleOf(f) + Math.round(0.05 * rate)))
      const spread = (v: number[]): number => Math.max(...v) - Math.min(...v)
      expect(spread(open(m))).toBeLessThanOrEqual(1)
      // And in the film whose seasons' clinks are laid DOWN dB lower, where the matching has work to do. As laid, the
      // landing of the four begins DOWN dB over the seasons'. In the film the three begin alike.
      expect(quiet.report.landings.at).toEqual(frames.map(at))
      expect(spread(open(quiet))).toBeLessThanOrEqual(1)
      // The trims that did it, read from the samples against the lift of frame 144, which lies at no landing and
      // takes none (the made lift and the made clink have one peak): the seasons' clink is DOWN dB under the lift as
      // laid and each clink of the four 6.02 dB under it, and what the film holds over that is the landing's trim.
      const lift = clickAt(quiet, single).level
      const season = [2 * FB, 4 * FB].map((f) => A.db(clickAt(quiet, sampleOf(f)).level / lift) + DOWN)
      const ofFour = [0, 1, 2, 3].map((k) => A.db(clickAt(quiet, sampleOf(FOUR.landing) + k * step).level / lift) + 10 * Math.log10(4))
      for (const t of season) expect(t).toBeGreaterThan(1)
      for (const t of ofFour) expect(t).toBeLessThan(-1)
      for (const t of ofFour) expect(season[0]! - t).toBeGreaterThan(DOWN - 1)
      for (const t of ofFour) expect(season[0]! - t).toBeLessThan(DOWN + 1)
      // The record says the same trims.
      expect(quiet.report.landings.trimsDb[0]).toBeCloseTo(season[0]!, 1)
      expect(quiet.report.landings.trimsDb[1]).toBeCloseTo(season[1]!, 1)
      for (const t of ofFour) expect(quiet.report.landings.trimsDb[2]).toBeCloseTo(t, 1)
      expect(Math.abs(A.loudness(quiet.audio) - config.audio.filmLoudnessLufs)).toBeLessThan(0.5)
      expect(A.db(A.truePeak(quiet.audio))).toBeLessThanOrEqual(config.audio.truePeakDb)
    })
  })

  it('with shakes, landings and music under them the film of the plan holds its loudness and its peak, and its landings begin alike', () => {
    const m = A.mixFilm({ cut: planCut(), candidate: 'four-tracks', keptDir: kept, mapsDir: maps })
    // The bar of the four globes' shake against the bar of one globe's: the four are not four times one.
    const bars = [FB, 3 * FB, FOUR.first].map((f) => A.levelDb(m.audio, sampleOf(f), sampleOf(f + FB)))
    expect(Math.abs(bars[2]! - (bars[0]! + bars[1]!) / 2)).toBeLessThan(3)
    expect(m.report.skipped).toEqual([])
    expect(Math.abs(A.loudness(m.audio) - config.audio.filmLoudnessLufs)).toBeLessThan(0.5)
    expect(A.db(A.truePeak(m.audio))).toBeLessThanOrEqual(config.audio.truePeakDb)
    expect(m.report.master.encoded).not.toBeNull()
    expect(m.report.master.encoded!.truePeakDb).toBeLessThanOrEqual(config.audio.truePeakDb)
    expect(m.report.landings.at).toEqual([at(2 * FB), at(4 * FB), at(FOUR.landing)])
    expect(m.report.landings.spreadDb).toBeLessThanOrEqual(1)
    // Order 482, S2. Both read from the samples.
    // The landings begin alike: the first 50 ms of each, at most 1 dB apart.
    const open = [2 * FB, 4 * FB, FOUR.landing].map((f) => A.levelDb(m.audio, sampleOf(f), sampleOf(f) + Math.round(0.05 * rate)))
    expect(Math.max(...open) - Math.min(...open)).toBeLessThanOrEqual(1)
    // The four are as one: the same film with one globe of the row shaken alone, on the same frames, is the measure.
    // Each film's bar of the row's shake is read against its own two bars of the seasons' shakes, since each film has
    // its own gain. The four shaken at once stand within 1.5 dB of the one alone (MEASURED here: 0.26 dB under it,
    // and 3.4 dB over it where each of the four is laid at the level of one alone).
    const cues = (planCut().cues as { globe?: string }[]).filter((c) => c.globe === undefined || c.globe === IDS[0])
    const shot = row(7 * FB, 10 * FB - 1, null)
    const alone = planCut({ cues, globes: [{ ...shot, globes: shot.globes.map((g, k) => (k === 0 ? { ...g, shake: { to: SEASONS[1]!, ...FOUR } } : g)) }] })
    const ref = A.mixFilm({ cut: alone, candidate: 'four-tracks', keptDir: kept, mapsDir: maps })
    expect(ref.report.placed.filter((p) => p.globe !== undefined).map((p) => [p.cue, p.globe, p.globes, p.groupDb])).toEqual([['lift', 'one', 1, 0], ['shake-spring', 'one', 1, 0], ['land-spring', 'one', 1, 0], ['glass-clink', 'one', 1, 0]])
    const over = (x: Mixed): number => {
      const b = [FB, 3 * FB, FOUR.first].map((f) => A.levelDb(x.audio, sampleOf(f), sampleOf(f + FB)))
      return b[2]! - (b[0]! + b[1]!) / 2
    }
    expect(Math.abs(over(m) - over(ref))).toBeLessThan(1.5)
  }, SLOW)
})

describe('the crank and the beds of a plan (order 453, points f and g)', () => {
  let m: Mixed
  beforeAll(() => {
    m = A.mixFilm({ cut: planCut(), candidate: 'blockout', keptDir: folder('beds', ['music-box', 'amb-winter', 'amb-spring', 'amb-fall']), mapsDir: maps })
  }, SLOW)

  it('f: the crank is laid once, on frame 0, and the film has none at its end', () => {
    expect(m.report.placed.filter((p) => p.cue === 'music-box')).toEqual([{ cue: 'music-box', at: 0 }])
    expect(peakOf(m.audio.L, 0, CLICK)).toBeGreaterThan(0)
  })

  it('g: each bed lies from its first second to its last as the cut list gives them, and the two `globes` shots have none', () => {
    expect(m.report.placed.filter((p) => p.cue.startsWith('amb-'))).toEqual([
      { cue: 'amb-winter', from: 0, to: at(2 * FB) },
      { cue: 'amb-spring', from: at(FB), to: at(4 * FB) },
      { cue: 'amb-fall', from: at(3 * FB), to: at(6 * FB) },
    ])
    // With no music and no cue under them, the film from the first frame of the line to its end is exact silence.
    expect(peakOf(m.audio.L, sampleOf(6 * FB), m.audio.L.length)).toBe(0)
    expect(peakOf(m.audio.R, sampleOf(6 * FB), m.audio.L.length)).toBe(0)
    expect(A.levelDb(m.audio, sampleOf(5 * FB), sampleOf(5 * FB) + rate)).toBeGreaterThan(-60)
  })
})

// The plans whose cut lists are in the repo, mixed from the film's own kept tracks where they are in the workspace.
describe("a plan's own cut list under the film's kept tracks", () => {
  const file = path.join('cut', 'trial-451', 'CUTLIST.json')
  const here = fs.existsSync(file) && config.seasons.every((s) => fs.existsSync(path.join(A.KEPT, `music-${s}.wav`)))
  it.skipIf(!here)('the trial of order 451 mixes by the same rules: bars as the cut list says, bar line on bar line, thinned under its shakes alone', () => {
    const cut = A.readJson(file) as Cut & { plan: string; fps: number; sections: { from: number; to: number; bars: number; music: string }[]; shakes: { first: number; landing: number }[] }
    const m = A.mixFilm({ cut, candidate: 'four-tracks' })
    const parts = m.report.music.parts
    expect(parts.map((p) => p.id)).toEqual(cut.sections.map((s) => `music-${s.music}`))
    for (const [k, p] of parts.entries()) {
      const sec = cut.sections[k]!
      expect([p.at, p.toBar - p.fromBar + 1, p.sections], p.id).toEqual([sec.from, sec.bars, 1])
      expect(p.thinnedOver).toEqual(cut.shakes.filter((s) => s.landing / cut.fps > sec.from && s.landing / cut.fps <= sec.to).map((s) => ({ from: s.first / cut.fps, to: s.landing / cut.fps })))
    }
    expect(m.report.music.without).toBeUndefined()
    expect(m.report.music.short).toBeUndefined()
    expect(Object.keys(m.report.inputs)).not.toContain('music-globes')
    expect(Math.abs(A.loudness(m.audio) - config.audio.filmLoudnessLufs)).toBeLessThan(0.5)
    expect(A.db(A.truePeak(m.audio))).toBeLessThanOrEqual(config.audio.truePeakDb)
    // Order 482, S2. The same read from the samples of the music alone. Each run is its kept track, centred as the
    // mix centres it, at the film's one gain, with the track's bar line `fromBar` on the run's first sample: the bar
    // line as the track's map gives it where the mix read a map, and the grid's where it did not. So it is from 2 ms
    // after the run's first sample and after each landing (a piece rises over 2 ms) to the first frame of the next
    // shake, and to the run's end, the film's last beat left out, where the whole film fades. Under a shake it is not:
    // over the second half of each shake the music lies more than 3 dB under the track.
    const gain = A.lin(m.report.master.gainDb)
    const mapsHere = path.join('out', 'work', 'audio', 'maps')
    let read = 0
    for (const p of parts) {
      const track = A.centre(A.decodeFile(path.join(A.KEPT, `${p.id}.wav`))).audio
      const mapFile = path.join(mapsHere, `${p.id}.json`)
      const line = p.barLines === 'map' ? (A.readJson(mapFile) as { barLines: number[] }).barLines[p.fromBar]! : p.fromBar * bar
      const src = Math.round(line * rate)
      const begin = Math.round(p.at * rate)
      const end = Math.min(Math.round((p.at + p.seconds) * rate), m.music.L.length - BEAT)
      let from = begin + RISE
      for (const w of p.thinnedOver) {
        const first = Math.round(w.from * rate)
        const landing = Math.round(w.to * rate)
        if (first > from) {
          expect(apart(m.music, track, gain, begin, src, from, first), `${p.id}, from ${from / rate} s to the shake at ${w.from} s`).toBeLessThan(EXACT)
          read += first - from
        }
        const half = Math.round((first + landing) / 2)
        expect(A.levelDb(m.music, half, landing) - (A.levelDb(track, src + half - begin, src + landing - begin) + m.report.master.gainDb), `${p.id}, under the shake that lands at ${w.to} s`).toBeLessThan(-3)
        from = landing + RISE
      }
      if (end > from) {
        expect(apart(m.music, track, gain, begin, src, from, end), `${p.id}, from ${from / rate} s to ${end / rate} s`).toBeLessThan(EXACT)
        read += end - from
      }
      expect(peakOf(m.music.L, begin + RISE, end - begin - RISE), p.id).toBeGreaterThan(0.001)
    }
    // More than three quarters of the film were read so (MEASURED: 0.818 of its samples).
    expect(read / m.music.L.length).toBeGreaterThan(0.75)
  }, SLOW)
})

// The film's own kept takes of the lift and of the landing's clink, where they are in the workspace, laid by the
// numbers of `globeCues` and `panGains` for two, three and four globes of a row and read against one take alone.
// MEASURED on the takes of order 453: the clink is one ringing tone near 2,497 Hz and 12 ms is 30 of its periods, so
// its copies meet in phase and four of them read 4.99 dB over one; four of the lift read 0.44 dB over one. The bound
// that holds for every sound is 10 log10(n) dB over one. That the event does not fall under one take alone holds for
// these takes at this step, and this test says so if a new take or a new step ends it.
describe("the film's kept lift and clink for several globes at once (order 453, point e)", () => {
  const ids = ['lift', 'glass-clink']
  const here = ids.every((id) => fs.existsSync(path.join(A.KEPT, `${id}.wav`)))
  const energy = (a: { L: Float64Array; R: Float64Array }): number => {
    let e = 0
    for (let i = 0; i < a.L.length; i++) e += a.L[i]! * a.L[i]! + a.R[i]! * a.R[i]!
    return e
  }
  // Order 482, S2. The bounds are read twice: from a sum made here by the numbers of `globeCues` and `panGains`, as
  // before, and from the samples of a mixed film, so that a mix that does not lay those numbers is red. One film for
  // each take: the take alone on frame 60, then two, three and four globes of a row with the take on one frame each,
  // two seconds apart, with no music and no bed. The film is mixed 26 dB under the film's own loudness so that its
  // limiter has nothing to take down (the record says 0 dB), and each event of several is read against the one alone
  // in the same film. The film's level over one is the sum's within 0.1 dB: the mix centres its bus, by 0.13 dB for
  // the clink (MEASURED), and the sum made here does not.
  it.skipIf(!here)('two, three and four of them read between one alone and 10 log10 n dB over it, in level and in peak', () => {
    const to = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-globes-'))
    try {
      for (const id of ids) fs.copyFileSync(path.join(A.KEPT, `${id}.wav`), path.join(to, `${id}.wav`))
      for (const id of ids) {
        const one = A.decodeFile(path.join(A.KEPT, `${id}.wav`))
        const len = one.L.length
        const total = len + Math.round(0.05 * rate)
        const peakOne = Math.max(peakOf(one.L, 0, len), peakOf(one.R, 0, len))
        expect(peakOne, id).toBeGreaterThan(0)
        // The film.
        const frameOf = (n: number): number => 180 + 120 * (n - 2)
        const shots = [2, 3, 4].map((n) => ({ shot: `row-of-${n}`, first: frameOf(n) - 60, last: frameOf(n) + 59, globes: IDS.slice(0, n).map((globe, k) => ({ id: globe, season: SEASONS[k]!, xMm: XS[k]!, zMm: 550, shake: null })) }))
        const filmCues = [{ cue: id, frame: 60, at: at(60) }, ...shots.flatMap((shot, j) => shot.globes.map((g) => ({ cue: id, frame: frameOf(j + 2), at: at(frameOf(j + 2)), globe: g.id })))]
        const m = A.mixFilm({ cut: cutFrom([{ season: 'winter', bars: 4 }], { globes: shots, cues: filmCues }), candidate: 'blockout', keptDir: to, mapsDir: maps, target: config.audio.filmLoudnessLufs - 26 })
        expect(m.report.skipped, id).toEqual([])
        expect(m.report.master.limiterReductionDb, id).toBe(0)
        expect(m.report.placed.map((p) => [p.cue, p.globes ?? 1, p.groupDb ?? 0])).toEqual([[id, 1, 0], ...[2, 3, 4].flatMap((n) => Array.from({ length: n }, () => [id, n, Math.round(-10 * Math.log10(n) * 1000) / 1000]))])
        const window = (frame: number): { L: Float64Array; R: Float64Array } => ({ L: m.audio.L.slice(sampleOf(frame), sampleOf(frame) + total), R: m.audio.R.slice(sampleOf(frame), sampleOf(frame) + total) })
        const filmOne = window(60)
        const filmPeakOne = Math.max(peakOf(filmOne.L, 0, total), peakOf(filmOne.R, 0, total))
        expect(filmPeakOne, id).toBeGreaterThan(0)
        // Nothing sounds between two events of the film: each window holds its own event alone.
        for (const frame of [60, frameOf(2), frameOf(3)]) expect(peakOf(m.audio.L, sampleOf(frame) + total, sampleOf(frame + 120) - sampleOf(frame) - total), `${id}, after frame ${frame}`).toBe(0)
        for (const n of [2, 3, 4]) {
          const standing = IDS.slice(0, n).map((globe, k) => ({ id: globe, season: SEASONS[k]!, xMm: XS[k]!, zMm: 550, shake: null }))
          const cut = { ...planCut(), globes: [{ shot: 'row', first: 7 * FB, last: 10 * FB - 1, globes: standing }], cues: standing.map((g) => ({ cue: id, frame: 8 * FB, at: at(8 * FB), globe: g.id })) }
          const laid = A.globeCues(cut)
          expect(laid.map((g) => g!.globes), `${n} of ${id}`).toEqual(standing.map(() => n))
          const sum = { L: new Float64Array(total), R: new Float64Array(total) }
          for (const g of laid) {
            const from = Math.round(g!.delaySeconds * rate)
            const [l, r] = A.panGains(g!.place)
            const gain = 10 ** (g!.gainDb / 20)
            for (let i = 0; i < len; i++) {
              sum.L[from + i] = sum.L[from + i]! + one.L[i]! * gain * l
              sum.R[from + i] = sum.R[from + i]! + one.R[i]! * gain * r
            }
          }
          const most = 10 * Math.log10(n) + 0.1
          const level = 10 * Math.log10(energy(sum) / energy(one))
          expect(level, `${n} of ${id}, level over one`).toBeLessThanOrEqual(most)
          expect(level, `${n} of ${id}, level over one`).toBeGreaterThanOrEqual(-1)
          const peak = A.db(Math.max(peakOf(sum.L, 0, total), peakOf(sum.R, 0, total)) / peakOne)
          expect(peak, `${n} of ${id}, peak over one`).toBeLessThanOrEqual(most)
          // The same event in the film, against the one alone in the film.
          const event = window(frameOf(n))
          const filmLevel = 10 * Math.log10(energy(event) / energy(filmOne))
          expect(filmLevel, `${n} of ${id} in the film, level over one`).toBeLessThanOrEqual(most)
          expect(filmLevel, `${n} of ${id} in the film, level over one`).toBeGreaterThanOrEqual(-1)
          expect(Math.abs(filmLevel - level), `${n} of ${id}, the film against the sum`).toBeLessThan(0.1)
          expect(A.db(Math.max(peakOf(event.L, 0, total), peakOf(event.R, 0, total)) / filmPeakOne), `${n} of ${id} in the film, peak over one`).toBeLessThanOrEqual(most)
        }
      }
    } finally {
      fs.rmSync(to, { recursive: true, force: true })
    }
  }, SLOW)
})

// Order 482, S3. The music alone is written beside the film (`mixOne` of tools/lib/finalmix.mjs) under the ceiling the
// film is held under, `audio.truePeakDb` of the config. Two films of four bars of one made track, the second with one
// short loud place in its second bar. The film's own limiter takes that place down in the film; the music alone is
// the track at the film's one gain, and there the place stands over the ceiling.
describe('the music alone is written under the ceiling of the film (order 482, S3)', () => {
  type One = { record: { sha256: string; musicStem: { file: string; sha256: string; held?: Held } | null }; lines: string[] }
  const F = finalmix as unknown as { mixOne(o: { cut: Cut; cutFile: string; name: string; which: string; candidate: string; out: string; stem: string; keptDir: string; mapsDir: string; measure: (file: string) => { lufs: number; lra: number; truePeakDb: number } }): One }
  const ceiling = config.audio.truePeakDb
  // Seconds into the track and into the film: the track has the film's four bars, so the run begins on its first bar.
  const loudAt = bar + 0.5
  const film = (name: string, loud: number): { one: One; m: Mixed; out: string; stem: string } => {
    const to = path.join(dir, name)
    fs.mkdirSync(to, { recursive: true })
    const track = trackOf([0.1, 0.1, 0.1, 0.1], 220)
    const n = Math.round(0.03 * rate)
    for (let i = 0; i < n; i++) {
      const v = loud * Math.sin((2 * Math.PI * 997 * i) / rate) * Math.sin((Math.PI * i) / n) ** 2
      track.L[Math.round(loudAt * rate) + i] += v
      track.R[Math.round(loudAt * rate) + i] += 0.8 * v
    }
    write(to, 'music-winter', track)
    const cut = cutFrom([{ season: 'winter', music: 'winter', bars: 4 }])
    const cutFile = path.join(to, 'CUTLIST.json')
    fs.writeFileSync(cutFile, JSON.stringify(cut))
    const out = path.join(to, 'film-b.wav')
    const stem = path.join(to, 'music.wav')
    const one = F.mixOne({ cut, cutFile, name: 'film-b', which: 'b', candidate: 'four-tracks', out, stem, keptDir: to, mapsDir: maps, measure: () => ({ lufs: config.audio.filmLoudnessLufs, lra: 1, truePeakDb: ceiling }) })
    return { one, m: A.mixFilm({ cut, candidate: 'four-tracks', keptDir: to, mapsDir: maps }), out, stem }
  }

  it('under the ceiling the file is the music as the mix gives it, byte for byte, and the record says nothing of a hold', () => {
    const { one, m, out, stem } = film('stem-under', 0)
    const was = A.db(A.truePeak(m.music))
    expect(was).toBeLessThan(ceiling - 3)
    expect(was).toBeGreaterThan(-20)
    const file = fs.readFileSync(stem)
    expect(file.equals(A.encodeWav(m.music))).toBe(true)
    expect(one.record.musicStem).toEqual({ file: 'music.wav', sha256: A.sha256(file) })
    expect(one.lines.filter((l) => l.includes('music alone'))).toEqual([`  music alone: ${path.relative(process.cwd(), stem).split(path.sep).join('/')}`])
    expect(A.holdUnder(m.music, ceiling)).toEqual({ audio: m.music, held: null })
    expect(A.holdUnder(m.music, ceiling).audio).toBe(m.music)
    // The film is the mix's own bytes, whatever is done to the music alone.
    expect(fs.readFileSync(out).equals(A.encodeWav(m.audio))).toBe(true)
    expect(one.record.sha256).toBe(A.sha256(A.encodeWav(m.audio)))
  }, SLOW)

  it('over the ceiling the file is held at it, the record says by how much it stood over, and nothing else of the music is changed', () => {
    const { one, m, out, stem } = film('stem-over', 0.3)
    // As the mix gives it the music alone stands over the ceiling, and over full scale: written so, its file would be cut off.
    const was = A.db(A.truePeak(m.music))
    expect(was).toBeGreaterThan(ceiling + 1)
    expect(was).toBeLessThan(ceiling + 9)
    const file = fs.readFileSync(stem)
    const mixed = A.encodeWav(m.music)
    expect(file.equals(mixed)).toBe(false)
    const held = A.parseWav(file)
    const asMixed = A.parseWav(mixed)
    // Held at the ceiling: under it, and by less than a tenth of a decibel.
    const now = A.db(A.truePeak(held))
    expect(now).toBeLessThanOrEqual(ceiling)
    expect(now).toBeGreaterThan(ceiling - 0.1)
    // The record: that it was held, how far it stood over, and where.
    const h = one.record.musicStem!.held!
    expect(one.record.musicStem).toEqual({ file: 'music.wav', sha256: A.sha256(file), held: h })
    expect(h.ceilingDb).toBe(ceiling)
    expect(h.truePeakWasDb).toBeCloseTo(was, 3)
    expect(h.overByDb).toBeCloseTo(was - ceiling, 3)
    expect(h.truePeakDb).toBeCloseTo(now, 2)
    expect(h.mostTakenOffDb).toBeGreaterThanOrEqual(h.overByDb)
    expect(h.mostTakenOffDb).toBeLessThan(h.overByDb + 0.5)
    expect(h.from).toBeGreaterThan(loudAt - 0.005)
    expect(h.at).toBeGreaterThan(loudAt)
    expect(h.at).toBeLessThan(loudAt + 0.03)
    expect(h.to).toBeGreaterThan(h.at)
    expect(h.to).toBeLessThan(loudAt + 1)
    expect(h.heldSeconds).toBeCloseTo(h.to - h.from, 3)
    expect(one.lines.find((l) => l.includes('music alone'))).toBe(`  music alone: ${path.relative(process.cwd(), stem).split(path.sep).join('/')}, held under the film's ceiling of ${ceiling} dB: its true peak was ${h.truePeakWasDb} dB, ${h.overByDb} dB over, and is ${h.truePeakDb} dB; the limiter took off at most ${h.mostTakenOffDb} dB, over ${h.heldSeconds} s between ${h.from} s and ${h.to} s, and nothing else of it was changed`)
    // Nothing else changes. Up to 5 ms before the first place the limiter takes down, the file is the mix's own bytes.
    const before = 44 + Math.round((h.from - 0.005) * rate) * 6
    expect(before).toBeGreaterThan(44 + rate * 6)
    expect(file.subarray(0, before).equals(mixed.subarray(0, before))).toBe(true)
    // Every sample is the mix's own at one gain for both channels: never more than it was, never less than what the
    // record says was taken off at most, and outside the span the record names (it is written to a tenth of a
    // millisecond) within the HOLD.countedFromDb of the rule. The mix's own samples are read as the mix gives them,
    // since its file would cut off the ones over full scale.
    const step = 1 / 8388607
    const least = A.lin(-h.mostTakenOffDb - 0.005)
    const outside = A.lin(-A.HOLD.countedFromDb)
    const span = [Math.round((h.from - 0.0001) * rate), Math.round((h.to + 0.0001) * rate)] as const
    let touched = 0
    const wrong: string[] = []
    for (let i = 0; i < held.L.length && wrong.length < 5; i++) {
      for (const [x, y] of [[held.L[i]!, m.music.L[i]!], [held.R[i]!, m.music.R[i]!]] as const) {
        if (Math.abs(x - y) > step) touched++
        if (Math.sign(x) * Math.sign(y) < 0 && Math.abs(y) > step) wrong.push(`sample ${i} has turned its sign: ${x} for ${y}`)
        if (Math.abs(x) > Math.abs(y) + step) wrong.push(`sample ${i} is more than it was: ${x} for ${y}`)
        if (Math.abs(x) < Math.abs(y) * least - step) wrong.push(`sample ${i} is taken down by more than the record says: ${x} for ${y}`)
        if ((i < span[0] || i > span[1]) && Math.abs(x) < Math.abs(y) * outside - step) wrong.push(`sample ${i}, outside the span the record names, is taken down: ${x} for ${y}`)
      }
      // One gain for both channels: the two are in the proportion they were in, so no tone and no place is changed.
      const [l, r] = [m.music.L[i]!, m.music.R[i]!]
      if (Math.abs(l) > 0.05 && Math.abs(r) > 0.05 && Math.abs(held.L[i]! / l - held.R[i]! / r) > 5e-5) wrong.push(`sample ${i}: left is at ${held.L[i]! / l} of what it was and right at ${held.R[i]! / r}`)
    }
    expect(wrong).toEqual([])
    expect(touched).toBeGreaterThan(0)
    // The level of the music away from the place is what it was: the bar before it and the two bars after it.
    for (const [from, to] of [[0, bar], [2 * bar, 4 * bar]] as const) expect(A.levelDb(held, Math.round(from * rate), Math.round(to * rate)) - A.levelDb(asMixed, Math.round(from * rate), Math.round(to * rate))).toBeCloseTo(0, 3)
    // The film is the mix's own bytes: the hold is laid on the music alone.
    expect(fs.readFileSync(out).equals(A.encodeWav(m.audio))).toBe(true)
    expect(one.record.sha256).toBe(A.sha256(A.encodeWav(m.audio)))
    expect(A.db(A.truePeak(m.audio))).toBeLessThanOrEqual(ceiling)
  }, SLOW)
})

// Order 482, R1. One thinning under a ripple. The music of the plan with the row shaken as a ripple (RIPPLE above) and
// of the plan with the four shaken at once, from one folder of made tracks that holds music alone, so that the stem is
// read against fall's made track. Fall's run begins on frame 576 with the track's bar 2.
describe('the music under a ripple of globes is thinned once (order 482, R1)', () => {
  let folderOfMusic = ''
  let ripple: Mixed
  let atOnce: Mixed
  let track: Sound
  const begin = sampleOf(4 * FB)
  const src = 2 * SB
  const first = RIPPLE[0]!.first
  const last = RIPPLE[3]!.landing
  // By how many dB the music lies under its track over the samples [from, to) of a film: 0 where it is whole.
  const under = (x: Mixed, from: number, to: number): number => A.levelDb(x.music, from, to) - (A.levelDb(track, src + from - begin, src + to - begin) + x.report.master.gainDb)
  beforeAll(() => {
    folderOfMusic = folder('ripple-music', ['music-winter', 'music-spring', 'music-summer', 'music-fall'])
    track = trackFile(folderOfMusic, 'music-fall')
    ripple = A.mixFilm({ cut: rippleCut(), candidate: 'four-tracks', keptDir: folderOfMusic, mapsDir: maps })
    atOnce = A.mixFilm({ cut: planCut(), candidate: 'four-tracks', keptDir: folderOfMusic, mapsDir: maps })
  }, SLOW)

  it('shakes of one shot that follow one another before the one before has landed are one span, from the first frame of the first to the last landing', () => {
    expect([first, last]).toEqual([1044, 1296])
    expect(A.thinnedSpans(rippleCut())).toEqual([
      { from: at(FB), to: at(2 * FB), first: FB, landing: 2 * FB },
      { from: at(3 * FB), to: at(4 * FB), first: 3 * FB, landing: 4 * FB },
      { from: at(first), to: at(last), first, landing: last, shot: 'row', shakes: RIPPLE, landings: RIPPLE.map((r) => r.landing) },
    ])
    // The shakes themselves are told as they were: the ripple is four of them.
    expect(A.shakeWindows(rippleCut()).length).toBe(6)
    // Globes shaken at once are one shake (D5), and a cut list without a ripple gives what it always gave.
    expect(A.thinnedSpans(planCut())).toEqual(A.shakeWindows(planCut()))
    expect(A.thinnedSpans(planCut()).map((w) => Object.keys(w))).toEqual([['from', 'to', 'first', 'landing'], ['from', 'to', 'first', 'landing'], ['from', 'to', 'first', 'landing']])
    const old = cutFrom([{ season: 'winter', bars: 2 }, { season: 'spring', bars: 3 }, { season: 'fall', bars: 2 }])
    delete old.shakes
    delete old.globes
    expect(A.thinnedSpans(old)).toEqual([{ from: bar, to: 2 * bar }, { from: 4 * bar, to: 5 * bar }])
    // A globe that is lifted on the frame on which the one before it lands does not begin before that landing: two
    // globes shaken so, and a third that begins one frame before the second lands, are a shake and a ripple of two.
    const shot = row(7 * FB, 10 * FB - 1, null)
    const steps = [{ first: 7 * FB, landing: 7 * FB + 72 }, { first: 7 * FB + 72, landing: 7 * FB + 144 }, { first: 7 * FB + 143, landing: 7 * FB + 215 }]
    const stepped = planCut({ globes: [{ ...shot, globes: shot.globes.slice(0, 3).map((g, k) => ({ ...g, shake: { to: SEASONS[k + 1]!, ...steps[k]! } })) }], cues: [] })
    expect(A.thinnedSpans(stepped).slice(2)).toEqual([
      { from: at(steps[0]!.first), to: at(steps[0]!.landing), first: steps[0]!.first, landing: steps[0]!.landing },
      { from: at(steps[1]!.first), to: at(steps[2]!.landing), first: steps[1]!.first, landing: steps[2]!.landing, shot: 'row', shakes: steps.slice(1), landings: [steps[1]!.landing, steps[2]!.landing] },
    ])
    // Two shots are never one span: each shot's globes are told alone.
    const two = planCut({ globes: [{ ...shot, shot: 'left', globes: shot.globes.slice(0, 1).map((g) => ({ ...g, shake: { to: 'spring', ...steps[1]! } })) }, { ...shot, shot: 'right', globes: shot.globes.slice(1, 2).map((g) => ({ ...g, shake: { to: 'summer', ...steps[2]! } })) }], cues: [] })
    expect(A.thinnedSpans(two).slice(2).map((w) => [w.first, w.landing, w.shakes])).toEqual([[steps[1]!.first, steps[1]!.landing, undefined], [steps[2]!.first, steps[2]!.landing, undefined]])
  })

  it('the record names the one span with its four shakes and its landings', () => {
    expect(ripple.report.music.parts.map((p) => [p.id, p.thinned, p.thinnedOver])).toEqual([
      ['music-winter', true, [{ from: at(FB), to: at(2 * FB) }]],
      ['music-spring', true, [{ from: at(3 * FB), to: at(4 * FB) }]],
      ['music-fall', true, [{ from: at(first), to: at(last), shakes: 4, landings: RIPPLE.map((r) => at(r.landing)) }]],
    ])
    expect(part(ripple, 'music-fall').sourceAt).toBe(2 * bar)
  })

  it('the music is whole to the first frame of the first globe, falls from there without a step up at any landing before the last, is nothing at the last landing and whole 2 ms after it', () => {
    const gain = A.lin(ripple.report.master.gainDb)
    const a = sampleOf(first)
    const b = sampleOf(last)
    // Whole before: the track's own samples at the film's one gain, from the run's rise to the first globe's first frame.
    expect(apart(ripple.music, track, gain, begin, src, begin + RISE, a)).toBeLessThan(EXACT)
    // From there it falls. Read every 18 frames, over 20 ms: no reading stands over the one before it.
    const window = Math.round(0.02 * rate)
    const marks = Array.from({ length: (last - first) / 18 }, (_, k) => sampleOf(first + 18 * k))
    const fall = marks.map((s0) => under(ripple, s0, s0 + window))
    expect(fall[0]!).toBeGreaterThan(-0.5)
    for (let k = 1; k < fall.length; k++) expect(fall[k]!, `frame ${first + 18 * k} against frame ${first + 18 * (k - 1)}`).toBeLessThan(fall[k - 1]! + 0.25)
    expect(fall[fall.length - 1]!).toBeLessThan(-9)
    // Nothing steps up at a landing before the last: the 20 ms after it are not over the 20 ms before it, and the
    // music has not fallen to nothing there (it lies less than 6 dB under where it lay 18 frames earlier, and the
    // landing's own sample is not nothing). Before the last landing it has: the track that ends falls to nothing.
    for (const r of RIPPLE.slice(0, 3)) {
      const s0 = sampleOf(r.landing)
      const before = under(ripple, s0 - window, s0)
      const after = under(ripple, s0, s0 + window)
      expect(after, `after the landing on frame ${r.landing}`).toBeLessThan(before + 0.25)
      expect(after, `after the landing on frame ${r.landing}`).toBeGreaterThan(before - 0.25)
      expect(before, `before the landing on frame ${r.landing}`).toBeGreaterThan(under(ripple, sampleOf(r.landing - 18), sampleOf(r.landing - 18) + window) - 6)
      expect(ripple.music.L[s0], `frame ${r.landing}`).not.toBe(0)
    }
    const whole = peakOf(track.L, src + b - begin, SB) * gain
    expect(peakOf(ripple.music.L, b - RISE, RISE) / whole).toBeLessThan(1e-3)
    expect(Math.abs(ripple.music.L[b - 1]!) / whole).toBeLessThan(1e-5)
    expect(ripple.music.L[b]).toBe(0)
    // Whole after it, as under every shake: from 2 ms after the last landing the track's own samples, to the film's last beat.
    expect(apart(ripple.music, track, gain, begin, src, b + RISE, ripple.music.L.length - BEAT)).toBeLessThan(EXACT)
  })

  it('the fall is the curve of one shake drawn out over the span: at each share of the span the music lies as far under its track as under one shake', () => {
    // The film with the four shaken at once has one shake of one bar over the same track. At the same share of the
    // way, read over one twentieth of each span, the two lie within 0.5 dB of each other (MEASURED: within 0.16 dB).
    const shares = [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.85]
    const at2 = (x: Mixed, from: number, to: number, share: number): number => {
      const n = sampleOf(to) - sampleOf(from)
      const s0 = sampleOf(from) + Math.round((share - 0.025) * n)
      return under(x, s0, s0 + Math.round(0.05 * n))
    }
    const drawn = shares.map((t) => at2(ripple, first, last, t))
    const one = shares.map((t) => at2(atOnce, FOUR.first, FOUR.landing, t))
    for (const [k, t] of shares.entries()) expect(drawn[k]! - one[k]!, `at ${t} of the span`).toBeGreaterThan(-0.5)
    for (const [k, t] of shares.entries()) expect(drawn[k]! - one[k]!, `at ${t} of the span`).toBeLessThan(0.5)
    // And it is a fall: about 3 dB by a quarter of the way, 6 dB by half and 9 dB by three quarters, and more by the
    // tone that the rising corner takes off.
    expect(drawn[1]!).toBeLessThan(-2.5)
    expect(drawn[3]!).toBeLessThan(-5.5)
    expect(drawn[5]!).toBeLessThan(-8.5)
    // The four at once are thinned as they were (D5): one shake, from frame 1152 to frame 1296, and whole before it.
    expect(part(atOnce, 'music-fall').thinnedOver).toEqual([{ from: at(FOUR.first), to: at(FOUR.landing) }])
    expect(apart(atOnce.music, track, A.lin(atOnce.report.master.gainDb), begin, src, begin + RISE, sampleOf(FOUR.first))).toBeLessThan(EXACT)
  })
})

// Order 482, R2. One landing for the matching. The plan with the row shaken as a ripple (RIPPLE above): its globes land
// on frames 1188, 1224, 1260 and 1296, each alone on its frame. Only the last is matched with the film's other
// landings over its first 50 ms. The three before it are laid by the level rule alone and take no trim.
describe("of a ripple's landings only the last is matched with the film's other landings (order 482, R2)", () => {
  const DOWN = 5
  const LANDS = RIPPLE.map((r) => r.landing)
  const last = LANDS[3]!
  const OPEN = Math.round(0.05 * rate)
  let clicks = ''
  // The film of clicks with the seasons' two clinks laid DOWN dB lower, so that the matching has work to do: as laid,
  // each clink of the ripple begins DOWN dB over the seasons'. `ruled` is the mix as ruled, `all` the other way.
  let ruled: Mixed
  let all: Mixed
  const clickAt = (x: Mixed, from: number): number => {
    const l = peakOf(x.audio.L, from, CLICK)
    const r = peakOf(x.audio.R, from, CLICK)
    return Math.sqrt((l * l + r * r) / 2)
  }
  const open = (x: Mixed, frame: number): number => A.levelDb(x.audio, sampleOf(frame), sampleOf(frame) + OPEN)
  const spread = (v: number[]): number => Math.max(...v) - Math.min(...v)
  // What a clink of the film holds over its level as laid, read against the lift of frame 144, which lies at no
  // landing and takes no trim (the made lift and the made clink have one peak): the trim of its landing.
  const trimOf = (x: Mixed, frame: number, laidDb: number): number => A.db(clickAt(x, sampleOf(frame)) / clickAt(x, sampleOf(FB))) - laidDb
  const quietCut = (): Cut => {
    const cut = rippleCut({ ambience: [{ cue: 'amb-winter', from: 0, to: 2, fadeIn: 0, fadeOut: 0.2 }] })
    return { ...cut, cues: (cut.cues as { cue: string; globe?: string }[]).map((c) => (c.cue === 'glass-clink' && c.globe === undefined ? { ...c, gainDb: -DOWN } : c)) }
  }
  beforeAll(() => {
    clicks = folder('ripple-clicks', ['lift', 'glass-clink', 'amb-winter'])
    ruled = A.mixFilm({ cut: quietCut(), candidate: 'blockout', keptDir: clicks, mapsDir: maps })
    all = A.mixFilm({ cut: quietCut(), candidate: 'blockout', keptDir: clicks, mapsDir: maps, rippleMatch: 'all' })
  }, SLOW)

  it("the landings of a ripple before its last are not among the matched landings; a shake's own landing and the landing of globes shaken at once are", () => {
    expect(A.RIPPLE.matched).toBe('last')
    expect(LANDS).toEqual([1188, 1224, 1260, 1296])
    expect(A.matchedGlobeLandings(rippleCut())).toEqual([last])
    expect(A.matchedGlobeLandings(rippleCut(), 'all')).toEqual(LANDS)
    // The landings themselves are told as they were.
    expect(A.globeLandings(rippleCut())).toEqual(LANDS)
    // Globes shaken at once land on one frame, and it is matched (D4).
    expect(A.matchedGlobeLandings(planCut())).toEqual([FOUR.landing])
    expect(A.matchedGlobeLandings(planCut())).toEqual(A.globeLandings(planCut()))
    // A shake alone and then a ripple of two in one shot: the landing of the one alone and the ripple's last.
    const shot = row(7 * FB, 10 * FB - 1, null)
    const steps = [{ first: 7 * FB, landing: 7 * FB + 72 }, { first: 7 * FB + 72, landing: 7 * FB + 144 }, { first: 7 * FB + 143, landing: 7 * FB + 215 }]
    const stepped = planCut({ globes: [{ ...shot, globes: shot.globes.slice(0, 3).map((g, k) => ({ ...g, shake: { to: SEASONS[k + 1]!, ...steps[k]! } })) }], cues: [] })
    expect(A.globeLandings(stepped)).toEqual([7 * FB + 72, 7 * FB + 144, 7 * FB + 215])
    expect(A.matchedGlobeLandings(stepped)).toEqual([7 * FB + 72, 7 * FB + 215])
    // A season's landing is matched whatever lands with it: where a ripple's early landing falls on a frame of the
    // cut list's `landings`, the mix still matches that frame.
    const onSeason = { ...rippleCut(), landings: [2 * FB, 4 * FB, LANDS[1]!] }
    const m = A.mixFilm({ cut: onSeason, candidate: 'blockout', keptDir: clicks, mapsDir: maps })
    expect(m.report.landings.at).toEqual([at(2 * FB), at(4 * FB), at(LANDS[1]!), at(last)])
  }, SLOW)

  it("the last landing takes its trim with the seasons' landings, and the three before it stand as the level rule lays them: one clink alone, with no trim", () => {
    // Read from the samples first. The first three: the level of one clink alone, to 0.01 dB. No trim lies on them.
    for (const f of LANDS.slice(0, 3)) expect(trimOf(ruled, f, 0), `the clink of frame ${f}, over one clink alone`).toBeCloseTo(0, 2)
    // The last and the seasons' two take trims, and the three matched landings begin alike: at most 1 dB apart.
    const trims = [trimOf(ruled, 2 * FB, -DOWN), trimOf(ruled, 4 * FB, -DOWN), trimOf(ruled, last, 0)]
    expect(trims[0]!).toBeGreaterThan(1)
    expect(trims[1]!).toBeGreaterThan(1)
    expect(trims[2]!).toBeLessThan(-1)
    expect(spread([2 * FB, 4 * FB, last].map((f) => open(ruled, f)))).toBeLessThanOrEqual(1)
    // So the three before the last begin over it by its trim, here more than 1 dB: they are not matched.
    for (const f of LANDS.slice(0, 3)) expect(open(ruled, f) - open(ruled, last), `frame ${f} over the last landing`).toBeCloseTo(-trims[2]!, 1)
    // The record says the same: the three matched landings and their trims, and each globe of the ripple alone on its
    // frame, so that the level rule takes nothing off it.
    expect(ruled.report.landings.at).toEqual([at(2 * FB), at(4 * FB), at(last)])
    for (const [k, t] of trims.entries()) expect(ruled.report.landings.trimsDb[k]).toBeCloseTo(t, 1)
    expect(ruled.report.landings.spreadDb).toBeLessThanOrEqual(1)
    const clinks = ruled.report.placed.filter((p) => p.cue === 'glass-clink' && p.globe !== undefined)
    expect(clinks.map((p) => [p.at, p.globe, p.globes, p.stepMs, p.groupDb])).toEqual(IDS.map((id, k) => [at(LANDS[k]!), id, 1, 0, 0]))
    expect(Math.abs(A.loudness(ruled.audio) - config.audio.filmLoudnessLufs)).toBeLessThan(0.5)
    expect(A.db(A.truePeak(ruled.audio))).toBeLessThanOrEqual(config.audio.truePeakDb)
  })

  it('the record names the ripple: its landings, the one that is matched, the three laid by the level rule alone, and the first 50 ms of all four as the film holds them', () => {
    const r = ruled.report.landings.ripples!
    expect(r.length).toBe(1)
    expect(r[0]!.shot).toBe('row')
    expect(r[0]!.landings).toEqual(LANDS.map(at))
    expect(r[0]!.matched).toEqual([at(last)])
    expect(r[0]!.byLevelAlone).toEqual(LANDS.slice(0, 3).map(at))
    expect(r[0]!.firstMomentDb).toEqual(LANDS.map((f) => Math.round(open(ruled, f) * 100) / 100))
    // The other way says so too: every landing matched, none by the level rule alone.
    const o = all.report.landings.ripples!
    expect(o.length).toBe(1)
    expect(o[0]!.matched).toEqual(LANDS.map(at))
    expect(o[0]!.byLevelAlone).toEqual([])
    expect(o[0]!.firstMomentDb).toEqual(LANDS.map((f) => Math.round(open(all, f) * 100) / 100))
  })

  it('the other way, for the measuring: with every landing of the ripple matched, the first three take the trim of the last', () => {
    expect(all.report.landings.at).toEqual([at(2 * FB), at(4 * FB), ...LANDS.map(at)])
    const four = LANDS.map((f) => trimOf(all, f, 0))
    for (const [k, t] of four.entries()) expect(t, `the clink of frame ${LANDS[k]!}`).toBeLessThan(-1)
    for (const [k, t] of four.entries()) expect(all.report.landings.trimsDb[2 + k], `the clink of frame ${LANDS[k]!}`).toBeCloseTo(t, 1)
    expect(spread([2 * FB, 4 * FB, ...LANDS].map((f) => open(all, f)))).toBeLessThanOrEqual(1)
  })

  it('a film without a ripple is the same film both ways, and its record says nothing of a ripple', () => {
    const cut = planCut({ ambience: [{ cue: 'amb-winter', from: 0, to: 2, fadeIn: 0, fadeOut: 0.2 }] })
    const a = A.mixFilm({ cut, candidate: 'blockout', keptDir: clicks, mapsDir: maps })
    const b = A.mixFilm({ cut, candidate: 'blockout', keptDir: clicks, mapsDir: maps, rippleMatch: 'all' })
    expect(a.report.landings.at).toEqual([at(2 * FB), at(4 * FB), at(FOUR.landing)])
    expect('ripples' in a.report.landings).toBe(false)
    expect('ripples' in b.report.landings).toBe(false)
    expect(A.sha256(A.encodeWav(b.audio))).toBe(A.sha256(A.encodeWav(a.audio)))
    expect(b.report.landings).toEqual(a.report.landings)
  }, SLOW)

  it("in the film of the made tracks the ripple's last landing begins as the seasons' landings do, and the film holds its loudness and its peak", () => {
    const m = A.mixFilm({ cut: rippleCut(), candidate: 'four-tracks', keptDir: kept, mapsDir: maps })
    expect(m.report.skipped).toEqual([])
    expect(m.report.landings.at).toEqual([at(2 * FB), at(4 * FB), at(last)])
    expect(m.report.landings.spreadDb).toBeLessThanOrEqual(1)
    expect(spread([2 * FB, 4 * FB, last].map((f) => open(m, f)))).toBeLessThanOrEqual(1)
    expect(m.report.landings.ripples!.map((r) => [r.shot, r.matched, r.byLevelAlone])).toEqual([['row', [at(last)], LANDS.slice(0, 3).map(at)]])
    expect(m.report.landings.ripples![0]!.firstMomentDb).toEqual(LANDS.map((f) => Math.round(open(m, f) * 100) / 100))
    expect(Math.abs(A.loudness(m.audio) - config.audio.filmLoudnessLufs)).toBeLessThan(0.5)
    expect(A.db(A.truePeak(m.audio))).toBeLessThanOrEqual(config.audio.truePeakDb)
    expect(m.report.master.encoded!.truePeakDb).toBeLessThanOrEqual(config.audio.truePeakDb)
  }, SLOW)
})

// Order 482, R3. Level, time and place of a ripple stay as the code has them (globeCues): each globe of a ripple is
// alone on its frames, so the level rule takes nothing off it, no step in time lies on it, and it lies where it stands
// in its row by `xMm`. Read in the film of clicks with the row shaken as a ripple (RIPPLE above), in its record and in
// its samples: each lift of the four against the lift of frame 144 and each clink against the clink of frame 288, which
// are one of their kind alone, in the middle.
describe('each globe of a ripple is alone on its frames and keeps its level, its frame and its place (order 482, R3)', () => {
  let m: Mixed
  const PLACES = [-0.5, -0.1667, 0.1667, 0.5]
  const LEFT_OVER_RIGHT = [7.656, 2.3, -2.3, -7.656]
  // Globes that are shaken at once sound within 36 ms of their frame, one after another (D4). A globe alone has no step.
  const SPREAD = Math.round(0.036 * rate)
  const NOTHING = Math.round(0.1 * rate)
  const clickAt = (from: number): { level: number; leftOverRightDb: number } => {
    const l = peakOf(m.audio.L, from, CLICK)
    const r = peakOf(m.audio.R, from, CLICK)
    return { level: Math.sqrt((l * l + r * r) / 2), leftOverRightDb: A.db(l / r) }
  }
  beforeAll(() => {
    const clicks = folder('ripple-alone', ['lift', 'glass-clink', 'amb-winter'])
    m = A.mixFilm({ cut: rippleCut({ ambience: [{ cue: 'amb-winter', from: 0, to: 2, fadeIn: 0, fadeOut: 0.2 }] }), candidate: 'blockout', keptDir: clicks, mapsDir: maps })
  }, SLOW)

  it('the record names each lift and each clink of a ripple as one of one on its own frame, with no step and nothing taken off, at the place of its globe in the row', () => {
    const told = (cue: string): unknown[][] => m.report.placed.filter((p) => p.cue === cue && p.globe !== undefined).map((p) => [p.at, p.globe, p.shot, p.globes, p.index, p.stepMs, p.groupDb, p.place, p.sounds, p.leftOverRightDb])
    expect(told('lift')).toEqual(IDS.map((id, k) => [at(RIPPLE[k]!.first), id, 'row', 1, 0, 0, 0, PLACES[k]!, at(RIPPLE[k]!.first), LEFT_OVER_RIGHT[k]!]))
    expect(told('glass-clink')).toEqual(IDS.map((id, k) => [at(RIPPLE[k]!.landing), id, 'row', 1, 0, 0, 0, PLACES[k]!, at(RIPPLE[k]!.landing), LEFT_OVER_RIGHT[k]!]))
  })

  it('in the samples of the film each has the level of one of its kind alone, begins on the first sample of its own frame with nothing before it and no second click after it, and lies left or right as its globe stands', () => {
    // Of the film's landings three are matched and carry a trim on their first 50 ms: the seasons' two and the
    // ripple's last (R2). So a clink is read against the clink of frame 288 with the difference of the trims.
    expect(m.report.landings.at).toEqual([at(2 * FB), at(4 * FB), at(RIPPLE[3]!.landing)])
    const trims = m.report.landings.trimsDb
    const kinds = [
      { cue: 'lift', alone: FB, frames: RIPPLE.map((r) => r.first), overDb: [0, 0, 0, 0], digits: 2 },
      { cue: 'clink', alone: 2 * FB, frames: RIPPLE.map((r) => r.landing), overDb: [-trims[0]!, -trims[0]!, -trims[0]!, trims[2]! - trims[0]!], digits: 1 },
    ]
    for (const kind of kinds) {
      const alone = clickAt(sampleOf(kind.alone))
      expect(alone.level, `one ${kind.cue} alone`).toBeGreaterThan(0.001)
      expect(alone.leftOverRightDb, `one ${kind.cue} alone, left over right`).toBeCloseTo(0, 6)
      for (const [k, frame] of kind.frames.entries()) {
        const s0 = sampleOf(frame)
        const read = clickAt(s0)
        // Level: that of one alone. Nothing is taken off a globe that is alone on its frame.
        expect(A.db(read.level / alone.level), `the ${kind.cue} of ${IDS[k]!}, over one alone`).toBeCloseTo(kind.overDb[k]!, kind.digits)
        // Place: left over right as the globe stands in the row, the leftmost to the left.
        expect(read.leftOverRightDb, `the ${kind.cue} of ${IDS[k]!}, left over right`).toBeCloseTo(LEFT_OVER_RIGHT[k]!, 2)
        // Time: the first sample of its own frame, nothing in the 100 ms before it, and no second click after it.
        expect(m.audio.L[s0], `the ${kind.cue} of ${IDS[k]!}, the first sample of frame ${frame}`).not.toBe(0)
        for (const ch of [m.audio.L, m.audio.R]) {
          expect(peakOf(ch, s0 - NOTHING, NOTHING), `before the ${kind.cue} of ${IDS[k]!}`).toBe(0)
          expect(peakOf(ch, s0 + CLICK, SPREAD), `after the ${kind.cue} of ${IDS[k]!}`).toBe(0)
        }
      }
    }
  })
})

// Order 482, the beds. A plan gives each globes shot the bed of the season before it, and the cut's rule is that a bed
// which two shots that follow each other share runs on through the cut without a fade: the cut tool writes one entry
// for it. Here fall's bed comes up under spring's last bar, as the tool lays it, and lies to the film's end: under fall,
// under the line and under the row, whose globes are shaken as a ripple (RIPPLE above). The folder holds that bed
// alone, so that the film is read against the bed's file. The film is mixed 26 dB under the film's loudness, where the
// limiter takes nothing off and the master is one gain.
describe('a bed that shots share runs on through the cut (order 482, the beds)', () => {
  let m: Mixed
  let file: Sound
  let gain: [number, number] = [0, 0]
  const begin = sampleOf(3 * FB) // the bed's first sample
  const whole = sampleOf(4 * FB) // where it has come up
  const CUTS = [6 * FB, 7 * FB] // the first frames of the line and of the row
  const last = RIPPLE[3]!.landing
  // The reach of a landing's trim: from 2 ms before the landing to 300 ms after it. 10 ms and 310 ms clear it.
  const BEFORE = Math.round(0.01 * rate)
  const AFTER = Math.round(0.31 * rate)
  // How far the film lies from the bed's file laid end to end, its sample `first` on the film's sample `from0`, at the
  // gain of each channel: the largest difference over the samples [from, to), each times `shape` where one is given.
  const off = (from: number, to: number, from0 = begin, shape: (i: number) => number = () => 1): number => {
    const len = file.L.length
    let most = 0
    for (let i = from; i < to; i++) {
      const k = (i - from0) % len
      most = Math.max(most, Math.abs(m.audio.L[i]! - file.L[k]! * gain[0] * shape(i)), Math.abs(m.audio.R[i]! - file.R[k]! * gain[1] * shape(i)))
    }
    return most
  }
  beforeAll(() => {
    const beds = folder('bed-alone', ['amb-fall'])
    file = trackFile(beds, 'amb-fall')
    const base = rippleCut()
    const cut = {
      ...base,
      globes: (base.globes as Cut[]).map((g) => ({ ...g, ambience: 'fall' })),
      ambience: [
        { cue: 'amb-winter', from: 0, to: at(2 * FB), fadeIn: 0, fadeOut: bar },
        { cue: 'amb-spring', from: at(FB), to: at(4 * FB), fadeIn: bar, fadeOut: bar },
        { cue: 'amb-fall', from: at(3 * FB), to: at(10 * FB), fadeIn: bar, fadeOut: 0 },
      ],
    }
    m = A.mixFilm({ cut, candidate: 'blockout', keptDir: beds, mapsDir: maps, target: config.audio.filmLoudnessLufs - 26 })
    // The gain of each channel is read in fall's own shot, over one second that ends a bar before the first cut.
    const a = sampleOf(5 * FB) - rate
    const sum = [0, 0, 0, 0]
    for (let i = a; i < a + rate; i++) {
      const k = (i - begin) % file.L.length
      sum[0]! += m.audio.L[i]! * file.L[k]!
      sum[1]! += file.L[k]! * file.L[k]!
      sum[2]! += m.audio.R[i]! * file.R[k]!
      sum[3]! += file.R[k]! * file.R[k]!
    }
    gain = [sum[0]! / sum[1]!, sum[2]! / sum[3]!]
  }, SLOW)

  it('the bed of the season before a globes shot is one unbroken run of its file through the cut, with no fade and no new start', () => {
    expect(m.report.master.limiterReductionDb).toBe(0)
    expect(m.report.placed.filter((p) => p.cue.startsWith('amb-'))).toEqual([{ cue: 'amb-fall', from: at(3 * FB), to: at(10 * FB) }])
    expect(gain[0]).toBeGreaterThan(0)
    expect(gain[1]).toBeGreaterThan(0)
    const total = m.audio.L.length
    expect(total).toBe(sampleOf(10 * FB))
    const peak = Math.max(peakOf(file.L, 0, file.L.length) * gain[0], peakOf(file.R, 0, file.R.length) * gain[1])
    expect(peak).toBeGreaterThan(1e-4)
    // One run. From where the bed has come up to the ripple's last landing the film is the bed's file laid end to end
    // from the bed's first sample, at the gain it has in fall's own shot: through both cuts, sample for sample.
    expect(off(whole + AFTER, sampleOf(last) - BEFORE)).toBeLessThan(EXACT)
    // No fade at a cut: the 20 ms before it and the 20 ms after it are that run at that gain.
    const near = Math.round(0.02 * rate)
    for (const f of CUTS) expect(off(sampleOf(f) - near, sampleOf(f)), `the 20 ms before frame ${f}`).toBeLessThan(EXACT)
    for (const f of CUTS) expect(off(sampleOf(f), sampleOf(f) + near), `the 20 ms after frame ${f}`).toBeLessThan(EXACT)
    // No new start at a cut: the file laid anew from the cut's first sample is far from the film there.
    for (const f of CUTS) expect(off(sampleOf(f), sampleOf(f) + rate, sampleOf(f)), `the file begun anew on frame ${f}`).toBeGreaterThan(0.05 * peak)
    // The file is 6 s long and the run 16.8 s: its ends meet 6 s and 12 s after the bed's first sample, inside fall's
    // shot and inside the row, and on no cut.
    expect(file.L.length).toBe(6 * rate)
    expect(CUTS.map((f) => ((sampleOf(f) - begin) % file.L.length) / rate)).toEqual([1.2, 3.6])
    // Under the shaken globes nothing is taken off the bed: from the first globe's first frame to the last landing it
    // is the same run at the same gain, through the three landings that take no trim (R2).
    expect(off(sampleOf(RIPPLE[0]!.first), sampleOf(last) - BEFORE)).toBeLessThan(EXACT)
    // After the last landing, the one that is matched, the run goes on to the film's last beat.
    expect(off(sampleOf(last) + AFTER, total - BEAT)).toBeLessThan(EXACT)
    // At the film's end the bed has no fade of its own (`fadeOut` 0): over the last beat it is the same run under the
    // fade that the whole film takes there, and the film's last sample is next to nothing.
    const fade = (i: number): number => Math.sin((Math.PI / 2) * ((total - 1 - i + 0.5) / BEAT))
    expect(off(total - BEAT, total, begin, fade)).toBeLessThan(EXACT)
    expect(Math.abs(m.audio.L[total - 1]!)).toBeLessThan(1e-4 * peak)
  })
})
