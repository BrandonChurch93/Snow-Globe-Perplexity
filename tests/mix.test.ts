import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { spawnSync } from 'node:child_process'
import * as lib from '../tools/lib/audio.mjs'
import * as cutcheckLib from '../tools/lib/cutcheck.mjs'
import * as finalmixLib from '../tools/lib/finalmix.mjs'
import { loadConfig } from '../tools/lib/paths.mjs'
import { openingPlan } from '../src/film/opening'
import { timingDifference as pictureDifference, type PackState } from '../src/film/openingPack'

type Sound = { rate: number; L: Float64Array; R: Float64Array }
type Measured = { seconds: number; lufs: number; lufsMeasure: string; soundLufs: number | null; offsetDb: number | null; soundSeconds: number; truePeakDb: number; silenceFrontSeconds: number; events: number; spectrum: { centroidHz: number } }
type Level = { measure: string; measuredAs: string; seconds: number; beforeLufs: number; afterLufs: number; targetLufs: number; truePeakDb: number }
type Kept = { audio: Sound; steps: string[]; gainDb: number; level: Level; loop: { seconds: number; seam: { ratio: number; levelStepDb: number } } | null }
type Ends = { ratio: number; levelStepDb: number; secondStepDb: number }
type Heard = { periodSeconds: number; seamSeconds: number; meanDb: number; seamDb: number; quartersDb: number[]; startAloneDb: number; tailAloneDb: number }
type Loop = { id: string; audio: Sound; loopStart: number; loopSeconds: number; gain: number; seam: Ends | null; heard: Heard; bars?: number; periodSeconds?: number; tailSeconds?: number; fromBar?: number; toBar?: number; leadSeconds?: number; centredByDb?: number; turnedSeconds?: number }
type ShakeOfPack = { id: string; class: string; trimDb: number; stepDb: number; appDb: number; riseMs: number; gain: number }
type Plan = { sprite: { audio: Sound | null; entries: Record<string, { start: number; seconds: number; gain: number }> }; loops: Loop[]; notes: string[]; laid: { id: string; state: string }[]; shakes: ShakeOfPack[]; trimsDb: Record<string, number> }
type KeyCue = { cue: string; frame: number; at: number; class: string; file: string; shift?: number }
type LaidKey = { index: number; cue: string; frame: number; sample: number; class: string; file: string; samples: number }
type Span = { cue: string; from: number; to: number }
type Tick = { frame: number; at: number; sample: number; file: string; truePeakDb: number }
type SendRead = { frame: number; at: number; sample: number; file: string; loudestLufs: number; windowFrom: number | null; truePeakDb: number; alone: boolean }
type LevelChange = { cue: string; presses: number; laid: number; gainDb: number; ticks: Tick[]; wanted: { truePeakDb: number; withinDb: number }; inside: boolean }
type StepTick = Tick & { alone: boolean; with?: string[]; togetherTruePeakDb?: number; limited: boolean }
type BuildSteps = { frames: string; steps: number; laid: number; gainDb: number; ticks: StepTick[]; wanted: { truePeakDb: number; withinDb: number }; inside: boolean }
type SendReport = { cue: string; presses: number; laid: number; ownTakeLaid: number; gainDb: number; sends: SendRead[]; wanted: { lufs: number; withinLu: number; maxTruePeakDb: number; windowSeconds: number; hopSeconds: number }; inside: boolean }
type TypingLevel = {
  from: number
  to: number
  alone: boolean
  shortTermLufs: number
  truePeakDb: number
  peakAt: number
  peakKey: { frame: number; file: string } | null
  leftOverRightDb: number
  send: { at: number; truePeakDb: number; overKeysDb: number } | null
  inside: boolean
}
type Mixed = {
  audio: Sound
  music: Sound
  report: {
    seconds: number
    openingSeconds: number
    placed: { cue: string; at?: number; frame?: number; sample?: number; class?: string; file?: string; downDb?: number; riseMs?: number }[]
    laid: { cue: string; state: string; kept: boolean; times: number }[]
    typing: { keys: number; taps: number; withoutKey: number; keysWithoutTap: number; largestOffsetSamples: number; files: Record<string, number>; sameFileTwice: number; gainDb: number; level: TypingLevel | null }
    levelChange: LevelChange
    buildSteps: BuildSteps
    send: SendReport
    inputs: Record<string, string>
    skipped: { cue: string; why: string }[]
    music: { source: string; parts: { id: string; fromBar?: number; toBar?: number; centredByDb?: number }[] }
    landings: { at: number[]; beforeDb: number[]; trimsDb: number[]; afterDb: number[]; spreadDb: number }
    channels: { leftOverRightDb: number }
    master: { gainDb: number; lufs: number; truePeakDb: number; silent: boolean; encoded: { truePeakDb: number; roomDb: number } | null }
  }
}
type Cut = Record<string, unknown>
type Lib = {
  RATE: number
  TYPING: { cue: string; send: string; dir: string; gainDb: number; shortTermLufs: number; withinLu: number; maxTruePeakDb: number; windowSeconds: number; hopSeconds: number }
  PRESSES: { level: { cue: string; gainDb: number; truePeakDb: number; withinDb: number }; send: { cue: string; gainDb: number; lufs: number; withinLu: number; maxTruePeakDb: number; windowSeconds: number; hopSeconds: number } }
  STEPS: { name: string; frames: string; class: string; file: string; gainDb: number; truePeakDb: number; withinDb: number }
  stepDoneFrames(opening: unknown): number[]
  round(x: number, n?: number): number | null
  keyNames(): string[]
  setNames(): string[]
  cueFiles(cue: string): string[]
  layKeys(cues: KeyCue[], o: { fps: number; length: number; rate?: number; dir?: string }): { mono: Float64Array; placed: LaidKey[]; missing: string[]; inputs: Record<string, string> }
  shortTermMax(a: Sound, from?: number, to?: number, windowSeconds?: number, hopSeconds?: number): { lufs: number; from: number | null }
  typingLevel(a: Sound, keys: LaidKey[], spans?: Span[]): TypingLevel | null
  PEAK_MARGIN_DB: number
  LOUDNESS_BLOCK: number
  SHORT_CREST_DB: number
  MEASURES: Record<string, string>
  loudnessOf(a: Sound): { lufs: number; measure: string; seconds: number }
  cueSeconds(id: string): number | null
  planPack(o: { keptDir: string; mapsDir: string; laidDir?: string }): Plan
  APP_SEAM: { music: number; ambience: number }
  APP_SEAM_SHARE: number
  LAID_STATE: string
  SHAKE: { downDb: number; riseMs: number; moreDb: number; more: string[] }
  APP_TRIM_DB: Record<string, number>
  isShake(id: string): boolean
  shakeStepDb(id: string): number
  spriteSound(id: string, cls: string, a: Sound): { audio: Sound; gain: number; shake: Omit<ShakeOfPack, 'id'> | null } | null
  laidDirOf(keptDir: string): string
  readLaid(dir: string): { id: string; file: string | null; record: Record<string, unknown> }[]
  laidSound(id: string, dir: string): { file: string; audio: Sound; record: Record<string, unknown> } | null
  buildLaid(recipe: Record<string, unknown>, o: { keptDir?: string }): { audio: Sound; source: Record<string, unknown> }
  heardSeam(body: Sound, seamSeconds: number): Heard
  riseIn(a: Sound, seconds: number): Sound
  make(n: number, rate?: number): Sound
  seconds(a: Sound): number
  db(x: number): number
  lin(d: number): number
  encodeWav(a: Sound): Buffer
  parseWav(b: Buffer): Sound
  loudness(a: Sound): number
  truePeak(a: Sound): number
  peak(a: Sound): number
  slice(a: Sound, from: number, to?: number): Sound
  measure(a: Sound): Measured
  classOf(id: string): string
  levelOf(cls: string): number
  keepChain(a: Sound, cls: string, options?: Record<string, unknown>): Kept
  master(a: Sound, target: number, ceilingDb: number): { audio: Sound; lufs: number; truePeakDb: number; passes: number; reductionDb: number }
  mixFilm(o: { cut: Cut; which?: string; candidate?: string; keptDir?: string; laidDir?: string; mapsDir?: string; skip?: string[]; gains?: Record<string, number> }): Mixed
  sha256(b: Buffer): string
  KEPT: string
  levelDb(a: Sound, from?: number, to?: number): number
  channelsDb(a: Sound, from?: number, to?: number): number
  centre(a: Sound, most?: number): { audio: Sound; movedDb: number }
  musicBars(a: Sound, lines: number[]): { first: number; last: number; lastWhole: number; medianDb: number }
  loopEnds(a: Sound): Ends
  turnLoop(a: Sound): { audio: Sound; turnedSeconds: number; seam: Ends }
  encodedTruePeak(a: Sound): number | null
  encodedCopy(a: Sound): Sound | null
  giveWay(a: Sound, ceilingDb: number): { audio: Sound; encodedDb: number | null; places: { at: number; db: number }[] }
  layTogether(recipe: Record<string, unknown>, o: { takesDir: string; keptDir: string }): { audio: Sound; sha256: string; layers: { underMainDb: number; gainDb: number; levelDb: number; seconds: number; source: Record<string, unknown> }[] }
  MADE_UNDER_DB: number
  readJson(file: string): unknown
}

const A = lib as unknown as Lib
const config = loadConfig() as { audio: { filmLoudnessLufs: number; truePeakDb: number; sampleRate: number; candidates: string[] }; film: { defaultBpm: number; beatsPerBar: number; fps: number }; seasons: string[] }
const rate = A.RATE
let dir = ''
let kept = ''
let maps = ''

const tone = (hz: number, seconds: number, amp: number, lead = 0, decay = 0): Sound => {
  const a = A.make(Math.round((seconds + lead) * rate), rate)
  const from = Math.round(lead * rate)
  for (let i = from; i < a.L.length; i++) {
    const t = (i - from) / rate
    const env = decay > 0 ? Math.exp(-t / decay) : 1
    const v = amp * env * Math.sin(2 * Math.PI * hz * t)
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
  const next = () => {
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

const burst = (total: number, lead: number, length: number, peakDb: number, seed: number): Sound => {
  const a = A.make(Math.round(total * rate), rate)
  const from = Math.round(lead * rate)
  const n = Math.round(length * rate)
  let s = seed >>> 0
  const x = new Float64Array(a.L.length)
  for (let i = 0; i < n; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    x[from + i] = (s / 2147483648 - 1) * Math.exp((-5 * i) / n)
  }
  const k = 1 / (1 + (2 * Math.PI * 6000) / rate)
  let y = x
  for (let pass = 0; pass < 2; pass++) {
    const o = new Float64Array(y.length)
    for (let i = 1; i < y.length; i++) o[i] = k * (o[i - 1]! + y[i]! - y[i - 1]!)
    y = o
  }
  let top = 0
  for (const v of y) top = Math.max(top, Math.abs(v))
  const g = A.lin(peakDb) / top
  for (let i = 0; i < y.length; i++) {
    a.L[i] = y[i]! * g
    a.R[i] = y[i]! * g
  }
  return a
}

const plus = (a: Sound, f: (i: number) => number): Sound => {
  const o = A.make(a.L.length, rate)
  for (let i = 0; i < a.L.length; i++) {
    const v = f(i)
    o.L[i] = a.L[i]! + v
    o.R[i] = a.R[i]! + v
  }
  return o
}

const padTo = (a: Sound, seconds: number): Sound => {
  const o = A.make(Math.round(seconds * rate), rate)
  o.L.set(a.L)
  o.R.set(a.R)
  return o
}

const keep = (id: string, source: Sound): Kept => {
  const k = A.keepChain(source, A.classOf(id))
  fs.writeFileSync(path.join(kept, `${id}.wav`), A.encodeWav(k.audio))
  return k
}

const bar = (config.film.beatsPerBar * 60) / config.film.defaultBpm
const cutOf = (): Cut => ({
  source: 'default-grid',
  bpm: config.film.defaultBpm,
  beatsPerBar: config.film.beatsPerBar,
  fps: config.film.fps,
  seconds: 4 * bar,
  frameCount: Math.round(4 * bar * config.film.fps),
  opening: { frameCount: 90, seconds: 1.5, cues: [{ cue: 'key-tap', frame: 12, at: 0.2 }, { cue: 'key-tap', frame: 30, at: 0.5 }, { cue: 'riser', frame: 40, at: 0.6 }] },
  cues: [
    { cue: 'lift', frame: 0, at: bar },
    { cue: 'shake-spring', frame: 0, at: bar },
    { cue: 'land-spring', frame: 0, at: 2 * bar },
    { cue: 'glass-clink', frame: 0, at: 2 * bar },
    { cue: 'land-summer', frame: 0, at: 3 * bar },
  ],
  ambience: [
    { cue: 'amb-winter', from: 0, to: 2 * bar, fadeIn: 0, fadeOut: bar },
    { cue: 'amb-spring', from: bar, to: 4 * bar, fadeIn: bar, fadeOut: 0 },
  ],
  sections: [
    { season: 'winter', from: 0, to: 2 * bar },
    { season: 'spring', from: 2 * bar, to: 4 * bar },
  ],
})

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mix-test-'))
  kept = path.join(dir, 'kept')
  maps = path.join(dir, 'maps')
  fs.mkdirSync(kept)
  fs.mkdirSync(maps)
  keep('lift', tone(330, 0.4, 0.3, 0.12, 0.12))
  keep('shake-spring', noise(2.2, 0.4, 3))
  keep('land-spring', tone(70, 1.1, 0.8, 0, 0.25))
  keep('glass-clink', tone(2400, 0.25, 0.5, 0, 0.06))
  keep('key-tap', tone(1500, 0.08, 0.4, 0, 0.02))
  keep('amb-winter', noise(24, 0.2, 7))
  keep('music-winter', tone(220, 6 * bar, 0.4))
  keep('music-spring', tone(277, 6 * bar, 0.4))
})

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('audio library', () => {
  it('writes the same WAV bytes for the same samples and reads them back', () => {
    const a = tone(440, 0.25, 0.5)
    const one = A.encodeWav(a)
    const two = A.encodeWav(a)
    expect(one.equals(two)).toBe(true)
    const back = A.parseWav(one)
    expect(back.rate).toBe(rate)
    expect(back.L.length).toBe(a.L.length)
    let worst = 0
    for (let i = 0; i < a.L.length; i++) worst = Math.max(worst, Math.abs(back.L[i]! - a.L[i]!))
    expect(worst).toBeLessThanOrEqual(1 / 8388608)
    expect(A.encodeWav(back).equals(one)).toBe(true)
  })

  it('measures a 1 kHz tone at -23 dB as -23 LUFS', () => {
    const a = tone(1000, 5, A.lin(-23))
    expect(Math.abs(A.loudness(a) + 23)).toBeLessThan(0.1)
    expect(Math.abs(A.db(A.truePeak(a)) + 23)).toBeLessThan(0.1)
    const twice = tone(1000, 5, A.lin(-17))
    expect(Math.abs(A.loudness(twice) - A.loudness(a) - 6)).toBeLessThan(0.05)
  })

  it('measures a take: length, silence in front, peak and where its energy sits', () => {
    const m = A.measure(tone(330, 0.5, 0.25, 0.12, 0.15))
    expect(m.seconds).toBeCloseTo(0.62, 2)
    expect(Math.abs(m.silenceFrontSeconds - 0.12)).toBeLessThan(0.01)
    expect(m.events).toBe(1)
    expect(Math.abs(m.truePeakDb - A.db(0.25))).toBeLessThan(0.3)
  })

  it('brings each class of sound to the level its table gives', () => {
    for (const id of ['amb-winter', 'ui-tick', 'lift', 'glass-clink', 'land-fall', 'shake-summer']) {
      const cls = A.classOf(id)
      const source = cls === 'ambience' ? noise(24, 0.3, 11) : cls === 'impact' ? noise(1.4, 0.3, 5) : tone(900, 0.35, 0.2, 0.1, 0.1)
      const k = A.keepChain(source, cls)
      expect(Math.abs(A.loudness(k.audio) - A.levelOf(cls))).toBeLessThan(0.15)
      expect(A.db(A.truePeak(k.audio))).toBeLessThanOrEqual(config.audio.truePeakDb)
      if (cls !== 'ambience') expect(A.measure(k.audio).silenceFrontSeconds).toBeLessThan(0.03)
    }
    expect(A.levelOf('ambience')).toBeLessThan(A.levelOf('interface'))
    expect(A.levelOf('interface')).toBeLessThan(A.levelOf(A.classOf('lift')))
    expect(A.levelOf(A.classOf('glass-clink'))).toBeLessThan(A.levelOf(A.classOf('land-winter')))
    expect(A.classOf('shake-winter')).toBe(A.classOf('land-winter'))
  })

  it('makes an ambience into a loop with no step at its seam', () => {
    const k = A.keepChain(noise(24, 0.3, 19), 'ambience')
    expect(k.loop).not.toBeNull()
    expect(k.loop!.seconds).toBeCloseTo(A.seconds(k.audio), 3)
    expect(k.loop!.seam.ratio).toBeLessThan(4)
    expect(Math.abs(k.loop!.seam.levelStepDb)).toBeLessThan(3)
  })

  it('holds the true peak under the ceiling while it reaches the loudness', () => {
    const a = noise(6, 0.05, 23)
    for (let k = 0; k < 6; k++) {
      const at = Math.round((0.5 + k * 0.9) * rate)
      for (let i = 0; i < 2400; i++) {
        const v = 0.9 * Math.exp(-i / 400) * Math.sin((2 * Math.PI * 90 * i) / rate)
        a.L[at + i] = a.L[at + i]! + v
        a.R[at + i] = a.R[at + i]! + v
      }
    }
    const m = A.master(a, config.audio.filmLoudnessLufs, config.audio.truePeakDb)
    expect(Math.abs(A.loudness(m.audio) - config.audio.filmLoudnessLufs)).toBeLessThan(0.5)
    expect(A.db(A.truePeak(m.audio))).toBeLessThanOrEqual(config.audio.truePeakDb)
    expect(m.reductionDb).toBeGreaterThan(0)
  })
})

describe('sounds shorter than the loudness block', () => {
  const tickTake = (): Sound => burst(0.48, 0.15, 0.11, -8, 41)
  const landing = (): Kept => {
    const body = tone(70, 1.1, 0.8, 0.05, 0.25)
    const air = noise(1.15, 0.05, 13)
    return A.keepChain(plus(body, (i) => air.L[i] ?? 0), 'impact', { capSeconds: A.cueSeconds('land-winter') })
  }

  it('measures a 60 ms and a 100 ms burst over their own length and says so', () => {
    for (const length of [0.06, 0.1]) {
      const alone = burst(length, 0, length, -8, 17)
      const found = A.loudnessOf(alone)
      expect(found.measure).toBe('own-length')
      expect(Number.isFinite(found.lufs)).toBe(true)
      expect(found.seconds).toBeCloseTo(length, 3)
      const twice = A.make(alone.L.length * 2, rate)
      twice.L.set(alone.L)
      twice.L.set(alone.L, alone.L.length)
      twice.R.set(alone.R)
      twice.R.set(alone.R, alone.R.length)
      expect(Math.abs(A.loudnessOf(twice).lufs - found.lufs)).toBeLessThan(0.3)
      const m = A.measure(burst(0.48, 0.15, length, -8, 17))
      expect(m.lufsMeasure).toBe('gated')
      expect(Number.isFinite(m.lufs)).toBe(true)
      expect(Number.isFinite(m.soundLufs)).toBe(true)
      expect(m.soundLufs!).toBeGreaterThan(m.lufs)
    }
    expect(A.loudnessOf(tone(1000, A.LOUDNESS_BLOCK + 0.1, 0.1)).measure).toBe('gated')
    expect(A.loudnessOf(A.make(2400, rate)).lufs).toBe(-Infinity)
  })

  it('keeps a 60 ms and a 100 ms burst at the level of their class', () => {
    for (const [id, length] of [['ui-tick', 0.06], ['key-tap', 0.1]] as const) {
      const cls = A.classOf(id)
      const k = A.keepChain(burst(0.48, 0.15, length, -8, 29), cls, { capSeconds: A.cueSeconds(id) })
      const found = A.loudnessOf(k.audio)
      expect(found.measure).toBe('own-length')
      expect(Math.abs(found.lufs - A.levelOf(cls))).toBeLessThan(0.15)
      expect(k.level.measure).toBe('own-length')
      expect(k.level.afterLufs).toBeCloseTo(A.levelOf(cls), 1)
      expect(k.steps.join(' ')).toContain(A.MEASURES['own-length']!)
      expect(A.seconds(k.audio)).toBeLessThanOrEqual(A.cueSeconds(id)! + 0.001)
      expect(A.seconds(k.audio)).toBeGreaterThan(length * 0.6)
      expect(A.measure(k.audio).lufsMeasure).toBe('own-length')
    }
    const long = A.keepChain(noise(1.4, 0.3, 5), 'impact')
    expect(long.level.measure).toBe('gated')
    expect(long.steps.join(' ')).toContain(A.MEASURES.gated!)
  })

  it('keeps the tick of a take like the real one: 0.15 s of silence, a 0.11 s burst, silence to 0.48 s', () => {
    const cap = A.cueSeconds('ui-tick')
    const clean = A.keepChain(tickTake(), 'interface', { capSeconds: cap })
    expect(Math.abs(A.loudnessOf(clean.audio).lufs - A.levelOf('interface'))).toBeLessThan(0.15)
    expect(A.seconds(clean.audio)).toBeCloseTo(cap!, 3)
    const cases: [string, Sound][] = [
      ['a constant offset', plus(tickTake(), () => A.lin(-55))],
      ['a 30 Hz rumble', plus(tickTake(), (i) => A.lin(-50) * Math.sin((2 * Math.PI * 30 * i) / rate))],
      ['a hiss in front', plus(tickTake(), (i) => A.lin(-58) * Math.sin(i * 1.7) * Math.sin(i * 0.37))],
      ['a small click at the very start', plus(tickTake(), (i) => (i < 48 ? A.lin(-40) * (i % 2 ? 1 : -1) : 0))],
    ]
    for (const [name, take] of cases) {
      const k = A.keepChain(take, 'interface', { capSeconds: cap })
      expect(Math.abs(k.gainDb - clean.gainDb), name).toBeLessThan(0.6)
      expect(Math.abs(A.loudnessOf(k.audio).lufs - A.levelOf('interface')), name).toBeLessThan(0.15)
      expect(A.db(A.peak(k.audio)), name).toBeGreaterThan(A.db(A.peak(clean.audio)) - 1)
    }
    const m = A.measure(cases[0]![1])
    expect(m.offsetDb).toBeCloseTo(-55, 0)
    expect(Math.abs(m.silenceFrontSeconds - 0.15)).toBeLessThan(0.011)
    expect(m.soundSeconds).toBeLessThan(0.13)
    expect(A.measure(tickTake()).offsetDb).toBeNull()
    expect(() => A.keepChain(A.make(4800, rate), 'interface')).toThrow()
  })

  it('never brings an interface tick out louder than a landing', () => {
    const land = landing()
    const landLufs = A.loudness(land.audio)
    expect(Math.abs(landLufs - A.levelOf('impact'))).toBeLessThan(0.15)
    for (const [id, length] of [['ui-tick', 0.06], ['key-tap', 0.1], ['ui-tick', 0.11]] as const) {
      const k = A.keepChain(burst(0.48, 0.15, length, -8, 31), 'interface', { capSeconds: A.cueSeconds(id) })
      expect(A.loudnessOf(k.audio).lufs).toBeLessThan(landLufs)
      expect(A.loudness(padTo(k.audio, A.LOUDNESS_BLOCK))).toBeLessThan(landLufs)
      expect(A.loudness(padTo(k.audio, 1.2))).toBeLessThan(landLufs)
      expect(A.db(A.truePeak(k.audio))).toBeLessThan(A.db(A.truePeak(land.audio)))
      expect(A.db(A.truePeak(k.audio))).toBeLessThanOrEqual(A.levelOf('interface') + A.SHORT_CREST_DB + 0.01)
    }
    const click = A.make(Math.round(0.06 * rate), rate)
    for (let i = 0; i < click.L.length; i++) {
      const v = i >= 480 && i < 483 ? (i % 2 ? 0.7 : -0.7) : 0.007 * Math.sin(i * 0.9)
      click.L[i] = v
      click.R[i] = v
    }
    const sharp = A.keepChain(click, 'interface', { capSeconds: A.cueSeconds('ui-tick') })
    expect(A.db(A.truePeak(sharp.audio))).toBeLessThanOrEqual(A.levelOf('interface') + A.SHORT_CREST_DB + 0.01)
    expect(A.loudnessOf(sharp.audio).lufs).toBeLessThanOrEqual(A.levelOf('interface') + 0.01)
    expect(sharp.steps.join(' ')).toContain('short sound')
  })

  it('packs and mixes a 0.08 s cue without a loudness call failing', () => {
    const short = path.join(dir, 'short')
    fs.mkdirSync(short, { recursive: true })
    for (const [id, length] of [['ui-tick', 0.06], ['key-tap', 0.1]] as const) {
      const k = A.keepChain(burst(0.48, 0.15, length, -8, 37), A.classOf(id), { capSeconds: A.cueSeconds(id) })
      fs.writeFileSync(path.join(short, `${id}.wav`), A.encodeWav(k.audio))
      fs.writeFileSync(path.join(short, `${id}.json`), JSON.stringify({ id, class: A.classOf(id) }))
    }
    const plan = A.planPack({ keptDir: short, mapsDir: maps })
    expect(Object.keys(plan.sprite.entries).sort()).toEqual(['key-tap', 'ui-tick'])
    expect(plan.notes).toEqual([])
    expect(plan.sprite.entries['ui-tick']!.seconds).toBeLessThanOrEqual(0.081)
    expect(plan.sprite.entries['ui-tick']!.gain).toBeGreaterThan(0)
    expect(plan.sprite.entries['ui-tick']!.gain).toBeLessThan(1)
    expect(A.peak(plan.sprite.audio!)).toBeGreaterThan(0)
    const cut = { ...cutOf(), cues: [{ cue: 'ui-tick', frame: 0, at: bar }], ambience: [], opening: { frameCount: 90, seconds: 1.5, cues: [{ cue: 'key-tap', frame: 12, at: 0.2 }, { cue: 'key-tap', frame: 30, at: 0.5 }] } }
    for (const which of ['b', 'a']) {
      const one = A.mixFilm({ cut, which, candidate: 'blockout', keptDir: short, mapsDir: maps })
      const two = A.mixFilm({ cut, which, candidate: 'blockout', keptDir: short, mapsDir: maps })
      expect(one.report.skipped).toEqual([])
      expect(one.report.master.silent).toBe(false)
      expect(Number.isFinite(one.report.master.lufs)).toBe(true)
      expect(A.db(A.truePeak(one.audio))).toBeLessThanOrEqual(config.audio.truePeakDb)
      expect(A.encodeWav(one.audio).equals(A.encodeWav(two.audio))).toBe(true)
    }
  })
})

describe('mix', () => {
  it('is byte equal when made twice from the same inputs', () => {
    const one = A.mixFilm({ cut: cutOf(), candidate: 'blockout', keptDir: kept, mapsDir: maps })
    const two = A.mixFilm({ cut: cutOf(), candidate: 'blockout', keptDir: kept, mapsDir: maps })
    const a = A.encodeWav(one.audio)
    const b = A.encodeWav(two.audio)
    expect(a.length).toBe(b.length)
    expect(a.equals(b)).toBe(true)
    expect(A.sha256(a)).toBe(A.sha256(b))
    expect(JSON.stringify(one.report)).toBe(JSON.stringify(two.report))
  })

  it('changes when an input changes', () => {
    const one = A.encodeWav(A.mixFilm({ cut: cutOf(), candidate: 'blockout', keptDir: kept, mapsDir: maps }).audio)
    const two = A.encodeWav(A.mixFilm({ cut: cutOf(), candidate: 'blockout', keptDir: kept, mapsDir: maps, gains: { lift: -6 } }).audio)
    expect(one.equals(two)).toBe(false)
  })

  it('skips a cue with no kept file, names it, and carries no music in the blockout', () => {
    const m = A.mixFilm({ cut: cutOf(), candidate: 'blockout', keptDir: kept, mapsDir: maps })
    const skipped = m.report.skipped.map((s) => s.cue)
    expect(skipped).toContain('land-summer')
    expect(skipped).toContain('amb-spring')
    expect(skipped).not.toContain('lift')
    expect(m.report.placed.map((p) => p.cue)).toEqual(expect.arrayContaining(['lift', 'shake-spring', 'land-spring', 'glass-clink', 'amb-winter']))
    expect(m.report.music.source).toBe('none')
    expect(A.peak(m.music)).toBe(0)
    const left = A.mixFilm({ cut: cutOf(), candidate: 'blockout', keptDir: kept, mapsDir: maps, skip: ['lift'] })
    expect(left.report.skipped.find((s) => s.cue === 'lift')?.why).toContain('--skip')
  })

  it('lands on the loudness of the film with the peak under its limit', () => {
    for (const candidate of ['blockout', 'four-tracks']) {
      const m = A.mixFilm({ cut: cutOf(), candidate, keptDir: kept, mapsDir: maps })
      expect(A.seconds(m.audio)).toBeCloseTo(4 * bar, 3)
      expect(Math.abs(A.loudness(m.audio) - config.audio.filmLoudnessLufs)).toBeLessThan(1)
      expect(A.db(A.truePeak(m.audio))).toBeLessThanOrEqual(config.audio.truePeakDb)
      expect(m.report.master.silent).toBe(false)
    }
  })

  it('lays one track for each season of the cut and is still byte equal twice', () => {
    expect(config.audio.candidates).toContain('four-tracks')
    const one = A.mixFilm({ cut: cutOf(), candidate: 'four-tracks', keptDir: kept, mapsDir: maps })
    const two = A.mixFilm({ cut: cutOf(), candidate: 'four-tracks', keptDir: kept, mapsDir: maps })
    expect(one.report.music.parts.map((p) => p.id)).toEqual(['music-winter', 'music-spring'])
    expect(A.peak(one.music)).toBeGreaterThan(0)
    expect(A.encodeWav(one.audio).equals(A.encodeWav(two.audio))).toBe(true)
    expect(A.encodeWav(one.music).equals(A.encodeWav(two.music))).toBe(true)
  })

  it('moves everything after the opening by its length in film A', () => {
    const b = A.mixFilm({ cut: cutOf(), which: 'b', candidate: 'blockout', keptDir: kept, mapsDir: maps })
    const a = A.mixFilm({ cut: cutOf(), which: 'a', candidate: 'blockout', keptDir: kept, mapsDir: maps })
    expect(a.report.openingSeconds).toBe(1.5)
    expect(A.seconds(a.audio)).toBeCloseTo(A.seconds(b.audio) + 1.5, 3)
    expect(a.report.placed.filter((p) => p.cue === 'key-tap').length).toBe(2)
    expect(b.report.placed.filter((p) => p.cue === 'key-tap').length).toBe(0)
    // A sound kept under the name key-tap is laid as every kept cue is: at the time of its cue and at its own level, the
    // second as the first. The hand of decision 144, which moved each repeat a few milliseconds and turned it down, is
    // gone with decision 330, where every key of the film names its own file ("the keys of the opening", below).
    const taps = a.report.placed.filter((p) => p.cue === 'key-tap')
    expect(taps.map((p) => p.at)).toEqual([0.2, 0.5])
    expect(taps.every((p) => p.downDb === undefined && p.file === undefined)).toBe(true)
    const tap = Math.round(0.08 * rate)
    const [one, two] = [0.2, 0.5].map((t) => A.levelDb(a.audio, Math.round(t * rate), Math.round(t * rate) + tap))
    expect(Number.isFinite(one!)).toBe(true)
    expect(two!).toBeCloseTo(one!, 1)
    expect(a.report.skipped.map((s) => s.cue)).toContain('riser')
    const liftA = a.report.placed.find((p) => p.cue === 'lift')!.at!
    const liftB = b.report.placed.find((p) => p.cue === 'lift')!.at!
    expect(liftA - liftB).toBeCloseTo(1.5, 4)
  })

  it('is silent, and says so, when nothing is kept', () => {
    const empty = path.join(dir, 'empty')
    fs.mkdirSync(empty, { recursive: true })
    const m = A.mixFilm({ cut: cutOf(), candidate: 'blockout', keptDir: empty, mapsDir: maps })
    expect(m.report.master.silent).toBe(true)
    expect(A.peak(m.audio)).toBe(0)
    expect(m.report.placed.length).toBe(0)
  })
})

// The faults the fresh review measured in the film's sound, built into four small tracks:
// a count-in before the winter music and a last bar that only rings out, a spring track that leans left,
// a summer track of plucked notes, a fall track that fades in.
const BARS = 12
const sing = (i: number, hz: number[]): number => hz.reduce((sum, f, k) => sum + Math.sin((2 * Math.PI * f * i) / rate + k) / (k + 1), 0)
const track = (f: (b: number, t: number, i: number) => [number, number], tail = 1.4): Sound => {
  const a = A.make(Math.round(((BARS - 1) * bar + tail) * rate), rate)
  for (let i = 0; i < a.L.length; i++) {
    const at = i / rate
    const b = Math.min(BARS - 1, Math.floor(at / bar))
    const [l, r] = f(b, at - b * bar, i)
    a.L[i] = l
    a.R[i] = r
  }
  return a
}
const winterLike = (): Sound =>
  track((b, t, i) => {
    const pad = 0.11 * sing(i, [220, 277, 330, 880, 1760]) * (1 + 0.2 * Math.sin(i / 9000))
    if (b === 0) {
      const u = t % 0.3
      const tick = u < 0.02 ? 0.12 * Math.sin((2 * Math.PI * 3000 * i) / rate) : 0
      return [tick, tick]
    }
    if (b === 1 && t < 0.3) return [pad * 0.02, pad * 0.02]
    if (b >= BARS - 2) {
      const v = 0.3 * sing(i, [220, 277, 330, 880]) * Math.exp(-(t + (b - (BARS - 2)) * bar) / 0.45)
      return [v, v]
    }
    return [pad, pad * 0.95]
  })
const pluckLike = (amp: number, decay: number, left: number, right: number, hz: number[]): Sound =>
  track((b, t, i) => {
    const beat = t % (bar / 4)
    const v = amp * Math.exp(-beat / decay) * sing(i, [hz[(b + Math.floor(t / (bar / 4))) % hz.length]!, 1320, 2640]) + 0.01 * sing(i, [330, 990])
    return [v * left, v * right]
  }, bar - 0.01)
const fallLike = (): Sound =>
  track((b, t, i) => {
    const pad = 0.12 * sing(i, [147, 233, 311, 932, 1870]) * (1 + 0.25 * Math.sin(i / 7000))
    if (b === 0) return [pad * (t / bar) ** 2, pad * (t / bar) ** 2]
    if (b >= BARS - 2) return [pad * Math.exp(-(t + (b - (BARS - 2)) * bar) / 0.3), pad * Math.exp(-(t + (b - (BARS - 2)) * bar) / 0.3)]
    return [pad, pad]
  })
const PER = 3
const SLOW = 300000
const filmCut = (): Cut => {
  const seasons = ['winter', 'spring', 'summer', 'fall', 'winter']
  const sections = seasons.map((season, k) => ({ season, from: k * PER * bar, to: (k + 1) * PER * bar }))
  const landings = sections.slice(1).map((sec) => Math.round(sec.from * config.film.fps))
  return {
    source: 'default-grid',
    bpm: config.film.defaultBpm,
    beatsPerBar: config.film.beatsPerBar,
    fps: config.film.fps,
    seconds: seasons.length * PER * bar,
    frameCount: Math.round(seasons.length * PER * bar * config.film.fps),
    landings,
    opening: { frameCount: 90, seconds: 1.5, cues: [{ cue: 'key-tap', frame: 12, at: 0.2 }] },
    cues: sections.slice(1).flatMap((sec) => [
      { cue: 'lift', at: sec.from - bar },
      { cue: `shake-${sec.season}`, at: sec.from - bar },
      { cue: `land-${sec.season}`, at: sec.from },
      { cue: 'glass-clink', at: sec.from },
    ]),
    ambience: sections.map((sec, k) => ({ cue: `amb-${sec.season}`, from: Math.max(0, sec.from - bar), to: sec.to, fadeIn: k ? bar : 0, fadeOut: k < seasons.length - 1 ? bar : 0 })),
    sections,
  }
}
const zeroRuns = (a: Sound, from = 0): { inside: number; atTheEnd: number } => {
  const bytes = A.parseWav(A.encodeWav(a))
  let run = 0
  let inside = 0
  for (let i = from; i < bytes.L.length; i++) {
    if (bytes.L[i] === 0 && bytes.R[i] === 0) run++
    else {
      inside = Math.max(inside, run)
      run = 0
    }
  }
  return { inside: inside / rate, atTheEnd: run / rate }
}
const filmNumbers = (m: Mixed, cut: Cut, offset = 0) => {
  const sections = cut.sections as { from: number; to: number }[]
  const at = (t: number): number => Math.round((t + offset) * rate)
  const landings = sections.slice(1).map((sec) => sec.from)
  const holds = sections.map((sec, k) => A.levelDb(m.audio, at(sec.from + bar / 2), at((k < sections.length - 1 ? sec.to - bar : sec.to) - bar / 4)))
  const open = landings.map((t) => A.levelDb(m.audio, at(t), at(t + 0.05)))
  const before = landings.map((t) => A.levelDb(m.audio, at(t - 0.2), at(t)))
  return { holds, open, before, firstSecond: A.levelDb(m.audio, at(0), at(1)), channels: A.channelsDb(m.audio), zeros: zeroRuns(m.audio, at(0)), lastHalfSecond: A.levelDb(m.audio, m.audio.L.length - rate / 2, m.audio.L.length), lastMoment: A.levelDb(m.audio, m.audio.L.length - 48, m.audio.L.length), momentBefore: A.levelDb(m.audio, m.audio.L.length - 4800, m.audio.L.length - 2400) }
}
const expectFilm = (n: ReturnType<typeof filmNumbers>, m: Mixed): void => {
  // (a) the last bar rings to the last sample and the fade ends on it
  expect(n.zeros.atTheEnd).toBeLessThan(0.001)
  expect(n.lastHalfSecond).toBeGreaterThan(-70)
  expect(n.lastMoment).toBeLessThan(n.momentBefore)
  // (b) no run of exact zero inside the body of the film, and no shake bar runs down to nothing
  expect(n.zeros.inside).toBeLessThan(0.002)
  for (const v of n.before) expect(v).toBeGreaterThan(-62)
  // (c) the four landings start alike
  expect(Math.max(...n.open) - Math.min(...n.open)).toBeLessThanOrEqual(2)
  // (d) the music is there from frame 0 of the body
  expect(Math.abs(n.firstSecond - Math.min(...n.holds))).toBeLessThan(6)
  expect(Math.abs(n.firstSecond - Math.max(...n.holds))).toBeLessThan(6)
  // (e) centred, at the film's loudness, under the ceiling as a wav and as the film's encoded sound
  expect(Math.abs(n.channels)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(A.loudness(m.audio) - config.audio.filmLoudnessLufs)).toBeLessThan(0.5)
  expect(A.db(A.truePeak(m.audio))).toBeLessThanOrEqual(config.audio.truePeakDb)
  expect(m.report.master.encoded).not.toBeNull()
  expect(m.report.master.encoded!.truePeakDb).toBeLessThanOrEqual(config.audio.truePeakDb)
}

describe('the film mix, by number', () => {
  let film = ''
  let one: Mixed
  beforeAll(() => {
    film = path.join(dir, 'film')
    fs.mkdirSync(film, { recursive: true })
    for (const id of ['lift', 'glass-clink', 'shake-spring', 'key-tap', 'amb-winter']) fs.copyFileSync(path.join(kept, `${id}.wav`), path.join(film, `${id}.wav`))
    const write = (id: string, a: Sound): void => {
      fs.writeFileSync(path.join(film, `${id}.wav`), A.encodeWav(a))
      fs.writeFileSync(path.join(film, `${id}.json`), JSON.stringify({ id, class: A.classOf(id) }))
    }
    write('music-winter', winterLike())
    write('music-spring', pluckLike(0.3, 0.25, 1, 0.4, [523, 659, 784, 988]))
    write('music-summer', pluckLike(0.45, 0.12, 1, 1, [392, 494, 587, 740]))
    write('music-fall', fallLike())
    one = A.mixFilm({ cut: filmCut(), candidate: 'four-tracks', keptDir: film, mapsDir: maps })
  }, SLOW)

  it('chooses the bars of each track by what they hold', () => {
    const lines = Array.from({ length: BARS - 1 }, (_, i) => i * bar)
    const winter = A.musicBars(winterLike(), lines)
    expect(winter.first).toBe(2)
    expect(winter.last).toBe(BARS - 2)
    expect(A.musicBars(fallLike(), lines).first).toBe(1)
    expect(A.musicBars(pluckLike(0.45, 0.12, 1, 1, [392]), lines).first).toBe(0)
    const parts = one.report.music.parts
    expect(parts.map((p) => p.id)).toEqual(['music-winter', 'music-spring', 'music-summer', 'music-fall', 'music-winter'])
    expect(parts[0]!.fromBar).toBe(2)
    expect(parts[3]!.fromBar).toBe(1)
    expect(parts[4]!.toBar).toBe(BARS - 2)
    expect(Math.abs(parts[1]!.centredByDb!)).toBeGreaterThan(6)
  })

  it('holds the numbers of the review: the end, the shake bars, the landings, frame 0, the channels and the peak', () => {
    expectFilm(filmNumbers(one, filmCut()), one)
    expect(one.report.landings.spreadDb).toBeLessThanOrEqual(2)
    expect(Math.max(...one.report.landings.beforeDb) - Math.min(...one.report.landings.beforeDb)).toBeGreaterThan(2)
  })

  // These mix a whole film and read its encoded copy, which is slow while the machine renders: the time allowed is long.
  it('holds them in film A too', () => {
    const a = A.mixFilm({ cut: filmCut(), which: 'a', candidate: 'four-tracks', keptDir: film, mapsDir: maps })
    expectFilm(filmNumbers(a, filmCut(), 1.5), a)
  }, SLOW)

  it('gives the same bytes and the same report twice', () => {
    const two = A.mixFilm({ cut: filmCut(), candidate: 'four-tracks', keptDir: film, mapsDir: maps })
    expect(A.encodeWav(one.audio).equals(A.encodeWav(two.audio))).toBe(true)
    expect(JSON.stringify(one.report)).toBe(JSON.stringify(two.report))
  }, SLOW)

  it('centres a track that leans to one side and keeps its two channels apart', () => {
    const lean = pluckLike(0.3, 0.25, 1, 0.4, [523, 659])
    expect(A.channelsDb(lean)).toBeGreaterThan(7)
    const c = A.centre(lean)
    expect(Math.abs(A.channelsDb(c.audio))).toBeLessThan(0.01)
    expect(Math.abs(A.levelDb(c.audio) - A.levelDb(lean))).toBeLessThan(0.01)
    expect(A.centre(c.audio).audio).toBe(c.audio)
  })

  const filmIsHere = config.seasons.every((s) => fs.existsSync(path.join(A.KEPT, `music-${s}.wav`))) && fs.existsSync('cut/CUTLIST.json')
  for (const which of ['b', 'a']) {
    it.skipIf(!filmIsHere)(`holds them on film ${which.toUpperCase()} itself when its tracks are in the workspace`, () => {
      const cut = A.readJson('cut/CUTLIST.json') as Cut
      const m = A.mixFilm({ cut, which, candidate: 'four-tracks' })
      expectFilm(filmNumbers(m, cut, which === 'a' ? Number((cut.opening as { seconds: number }).seconds) : 0), m)
      // Decisions 144 and 330: one sound for each key of the cut list and none without a key, each beginning on the
      // sample of its own frame with the file its key names, and nothing sounds before the first cue of the opening.
      const cues = which === 'a' ? (cut.opening as { cues: KeyCue[] }).cues : []
      const keys = cues.filter((c) => c.cue === 'key-tap')
      const t = m.report.typing
      expect(t.keys).toBe(keys.length)
      expect(t.withoutKey).toBe(0)
      expect(t.largestOffsetSamples).toBe(0)
      if (keys.length && !m.report.skipped.some((s) => s.cue === 'key-tap')) {
        expect(t.taps).toBe(keys.length)
        expect(t.keysWithoutTap).toBe(0)
        expect(t.sameFileTwice).toBe(0)
        expect(Object.keys(t.files).sort()).toEqual(A.keyNames().sort())
        const taps = m.report.placed.filter((p) => p.cue === 'key-tap')
        expect(taps.map((p) => [p.sample, p.file])).toEqual(keys.map((k) => [(k.frame * rate) / Number(cut.fps), k.file]))
        // Ruling 335: the first cue of the opening is the first tick of the level change, where it was the first key.
        // Nothing sounds before the first cue, whichever it is.
        const first = Math.min(...cues.map((c) => Number(c.at)))
        expect(A.peak(A.slice(m.audio, 0, Math.round(first * rate)))).toBe(0)
        // The level of decision 330, read in the finished film: the loudest three seconds of the typing on a short term
        // meter, no key's true peak over the limit, both channels alike, and Send over the keys.
        const level = t.level!
        expect(level.alone).toBe(true)
        expect(Math.abs(level.shortTermLufs - A.TYPING.shortTermLufs)).toBeLessThanOrEqual(A.TYPING.withinLu)
        expect(level.truePeakDb).toBeLessThanOrEqual(A.TYPING.maxTruePeakDb)
        expect(level.inside).toBe(true)
        expect(level.leftOverRightDb).toBe(0)
        if (level.send) expect(level.send.truePeakDb).toBeGreaterThanOrEqual(level.truePeakDb)
        // Decision 333: the limit is 0 samples. From the sample of its first key to the end of its last key the film is
        // the files of the set, each added from the sample of its own frame, times one number; one key a sample late is
        // another sound. (Ruling 335: the stretch begins at the first key, since the two ticks sound before it.)
        const start = (keys[0]!.frame * rate) / Number(cut.fps)
        const end = Math.round(level.to * rate)
        const sum = (late = -1): Float64Array => {
          const out = new Float64Array(end)
          for (const [i, k] of keys.entries()) {
            const x = A.parseWav(fs.readFileSync(path.join(A.KEPT, A.TYPING.dir, `${k.file}.wav`))).L
            const from = (k.frame * rate) / Number(cut.fps) + (i === late ? 1 : 0)
            for (let j = 0; j < x.length && from + j < end; j++) out[from + j]! += x[j]!
          }
          return out
        }
        const far = (b: Float64Array, gain: number): number => {
          let worst = 0
          for (let i = start; i < end; i++) worst = Math.max(worst, Math.abs(m.audio.L[i]! - gain * b[i]!))
          return worst
        }
        const laidAs = sum()
        let fit = 0
        let power = 0
        for (let i = start; i < end; i++) {
          fit += m.audio.L[i]! * laidAs[i]!
          power += laidAs[i]! * laidAs[i]!
        }
        const gain = fit / power
        expect(Math.abs(A.db(gain) - (t.gainDb + m.report.master.gainDb))).toBeLessThan(0.002)
        expect(far(laidAs, gain)).toBeLessThan(1e-9)
        for (const late of [0, keys.length >> 1, keys.length - 1]) expect(far(sum(late), gain)).toBeGreaterThan(1e-5)
      }
      // Ruling 335: a tick on each of the two presses of the level change and the Send of the set on the press of Send.
      // Each is the file its cue names, from the sample of its frame, times the one gain of its cue, the same in both
      // channels; the film's own kept Send is laid 0 times. The levels asked are read in the finished film.
      const presses = cues.filter((c) => c.cue === A.PRESSES.level.cue || c.cue === A.PRESSES.send.cue)
      const lc = m.report.levelChange
      const sn = m.report.send
      expect(lc.presses).toBe(which === 'a' ? 2 : 0)
      expect(sn.presses).toBe(which === 'a' ? 1 : 0)
      expect(sn.ownTakeLaid).toBe(0)
      expect(m.report.placed.filter((p) => p.cue === A.PRESSES.send.cue && p.file === undefined)).toEqual([])
      if (presses.length && !m.report.skipped.some((x) => x.cue === A.PRESSES.level.cue || x.cue === A.PRESSES.send.cue)) {
        expect(lc.laid).toBe(2)
        expect(sn.laid).toBe(1)
        expect(lc.ticks.map((k) => [k.frame, k.sample, k.file])).toEqual(presses.filter((c) => c.cue === A.PRESSES.level.cue).map((c) => [c.frame, (c.frame * rate) / Number(cut.fps), c.file]))
        expect(sn.sends.map((k) => [k.frame, k.sample, k.file])).toEqual(presses.filter((c) => c.cue === A.PRESSES.send.cue).map((c) => [c.frame, (c.frame * rate) / Number(cut.fps), c.file]))
        for (const k of lc.ticks) expect(Math.abs(k.truePeakDb - A.PRESSES.level.truePeakDb), `the tick on frame ${k.frame}`).toBeLessThanOrEqual(A.PRESSES.level.withinDb)
        expect(lc.inside).toBe(true)
        for (const k of sn.sends) {
          expect(Math.abs(k.loudestLufs - A.PRESSES.send.lufs)).toBeLessThanOrEqual(A.PRESSES.send.withinLu)
          expect(k.truePeakDb).toBeLessThan(A.PRESSES.send.maxTruePeakDb)
          expect(k.alone).toBe(true)
        }
        expect(sn.inside).toBe(true)
        for (const c of presses) {
          const x = A.parseWav(fs.readFileSync(path.join(A.KEPT, A.TYPING.dir, `${c.file}.wav`))).L
          const from = (c.frame * rate) / Number(cut.fps)
          expect(Number.isInteger(from), c.cue).toBe(true)
          let fit = 0
          let power = 0
          for (let j = 0; j < x.length; j++) {
            fit += m.audio.L[from + j]! * x[j]!
            power += x[j]! * x[j]!
          }
          const gain = fit / power
          const asked = (c.cue === A.PRESSES.level.cue ? lc.gainDb : sn.gainDb) + m.report.master.gainDb
          expect(Math.abs(A.db(gain) - asked), `${c.cue} on frame ${c.frame}`).toBeLessThan(0.002)
          let worst = 0
          let late = 0
          for (let j = 0; j < x.length; j++) {
            worst = Math.max(worst, Math.abs(m.audio.L[from + j]! - gain * x[j]!))
            late = Math.max(late, Math.abs(m.audio.L[from + j + 1]! - gain * x[j]!))
            expect(m.audio.R[from + j]).toBe(m.audio.L[from + j])
          }
          expect(worst, `${c.cue} on frame ${c.frame}`).toBeLessThan(1e-9)
          expect(late, `${c.cue} on frame ${c.frame}, one sample late`).toBeGreaterThan(1e-5)
        }
      }
    }, SLOW)
  }
})

describe("the app's loops, by number", () => {
  // The seam of src/audio/index.ts: one bar for music, 1.5 s for ambience, never more than a quarter of the loop.
  const seamOf = (l: Loop): number => Math.min(A.classOf(l.id) === 'music' ? bar : 1.5, l.loopSeconds * 0.25)
  // What the app sounds from a loop of the pack: each pass starts one seam before the pass in front of it ends, rises
  // over that seam as a sine while the other falls as a cosine, and the first pass starts at full level.
  const played = (l: Loop, passes: number): { audio: Sound; period: number; seam: number } => {
    const from = Math.round(l.loopStart * rate)
    const n = Math.round(l.loopSeconds * rate)
    const seam = Math.round(seamOf(l) * rate)
    const period = n - seam
    const out = A.make(period * passes + seam, rate)
    for (let p = 0; p < passes; p++) {
      for (let i = 0; i < n; i++) {
        let g = 1
        if (p > 0 && i < seam) g = Math.sin(((i + 0.5) / seam) * (Math.PI / 2))
        if (i >= period) g = Math.cos(((i - period + 0.5) / seam) * (Math.PI / 2))
        out.L[p * period + i] += l.audio.L[from + i]! * g
        out.R[p * period + i] += l.audio.R[from + i]! * g
      }
    }
    return { audio: out, period, seam }
  }
  const expectEnds = (l: Loop): void => {
    const from = Math.round(l.loopStart * rate)
    const body: Sound = { rate, L: l.audio.L.slice(from, from + Math.round(l.loopSeconds * rate)), R: l.audio.R.slice(from, from + Math.round(l.loopSeconds * rate)) }
    expect(A.seconds(l.audio)).toBeCloseTo(l.loopSeconds + 2 * l.loopStart, 3)
    // By the tool's own number and by the app's passes played here: the level through the cross against the loop's mean.
    const heard = A.heardSeam(body, seamOf(l))
    expect(heard.periodSeconds, `${l.id}: the heard period`).toBeCloseTo(l.loopSeconds - seamOf(l), 3)
    expect(Math.abs(heard.seamDb), `${l.id}: the level through the app's cross against the loop's mean`).toBeLessThanOrEqual(3)
    expect(l.heard.seamDb).toBeCloseTo(heard.seamDb, 1)
    const p = played(l, 3)
    expect(p.period / rate).toBeCloseTo(heard.periodSeconds, 3)
    let apart = 0
    for (let i = 0; i < p.period; i++) apart = Math.max(apart, Math.abs(p.audio.L[p.period + i]! - p.audio.L[2 * p.period + i]!))
    expect(apart, `${l.id}: the second pass and the third sound alike, sample for sample`).toBeLessThan(1e-9)
    const mean = A.levelDb(p.audio, p.period, 2 * p.period)
    expect(Math.abs(A.levelDb(p.audio, p.period, p.period + p.seam) - mean), `${l.id}: the crossed part as played`).toBeLessThanOrEqual(3)
    if (A.classOf(l.id) === 'music') {
      // A music loop is the track itself: its bars and then the track's own next bar for the cross. Nothing is wrapped.
      expect(l.seam).toBeNull()
      expect(l.bars).toBe(l.toBar! - l.fromBar! + 1)
      expect(l.tailSeconds!).toBeCloseTo(bar, 2)
      expect(l.periodSeconds!, `${l.id}: heard every ${l.bars} bars`).toBeCloseTo(l.bars! * bar, 2)
      expect(heard.periodSeconds).toBeCloseTo(l.periodSeconds!, 3)
      // No bar of the played loop falls out of the level of the others.
      for (let b = 0; b < l.bars!; b++) {
        const at = p.period + Math.round((b * p.period) / l.bars!)
        expect(Math.abs(A.levelDb(p.audio, at, at + Math.round(p.period / l.bars!)) - mean), `${l.id}: bar ${b} of the played loop`).toBeLessThanOrEqual(9)
      }
    } else {
      const ends = A.loopEnds(body)
      expect(Math.abs(ends.secondStepDb), `${l.id}: the last second against the first`).toBeLessThanOrEqual(3)
      expect(Math.abs(ends.levelStepDb), `${l.id}: the last 50 ms against the first`).toBeLessThanOrEqual(3)
      expect(ends.ratio, `${l.id}: the step across the seam against a usual step`).toBeLessThan(4)
    }
  }

  it('crosses a loop as the app does', () => {
    const src = fs.readFileSync(path.join(path.dirname(A.KEPT), '..', 'src', 'audio', 'index.ts'), 'utf8')
    expect(Number(/const AMB_SEAM = ([\d.]+)/.exec(src)?.[1])).toBe(A.APP_SEAM.ambience)
    expect(Number(/const SEAM_SHARE = ([\d.]+)/.exec(src)?.[1])).toBe(A.APP_SEAM_SHARE)
    expect(src).toContain("Math.min(kind === 'music' ? barSeconds : AMB_SEAM, loopSeconds * SEAM_SHARE)")
    // Each pass begins one seam before the last one ends. Only the first pass of a landing is entered part of the way in.
    expect(src).toContain('const from = first ? enter : 0')
    expect(src).toContain('voice.next = t + length - from - seam')
    expect(A.APP_SEAM.music).toBeCloseTo(bar, 9)
  })

  it('gives every music loop its bars and the bar after them, heard as that many bars at one level', () => {
    const pack = path.join(dir, 'film')
    const crickets = A.make(Math.round(18.5 * rate), rate)
    for (let i = 0; i < crickets.L.length; i++) {
      const v = (((i / rate) % 0.4 < 0.25 ? 0.05 : 0.008) * Math.sin((2 * Math.PI * 4200 * i) / rate)) / (1 + 0.3 * Math.sin((2 * Math.PI * i) / crickets.L.length))
      crickets.L[i] = v
      crickets.R[i] = v
    }
    fs.writeFileSync(path.join(pack, 'amb-summer.wav'), A.encodeWav(crickets))
    fs.writeFileSync(path.join(pack, 'amb-summer.json'), JSON.stringify({ id: 'amb-summer', class: 'ambience' }))
    fs.writeFileSync(path.join(pack, 'amb-winter.json'), JSON.stringify({ id: 'amb-winter', class: 'ambience' }))
    const plan = A.planPack({ keptDir: pack, mapsDir: maps })
    expect(plan.notes).toEqual([])
    expect(plan.loops.map((l) => l.id).sort()).toEqual(['amb-summer', 'amb-winter', 'music-fall', 'music-spring', 'music-summer', 'music-winter'])
    for (const l of plan.loops) expectEnds(l)
    // The winter track counts in over bar 0 and only rings out from bar 10: the loop is eight bars of the music itself
    // and the bar the app crosses over its start is music too, so neither the count nor the ring is ever heard.
    const winter = plan.loops.find((l) => l.id === 'music-winter')!
    expect(winter.bars).toBe(8)
    expect(winter.fromBar).toBeGreaterThanOrEqual(1)
    expect(winter.toBar! + 1).toBeLessThan(BARS - 2)
    expect(winter.loopSeconds).toBeCloseTo(9 * bar, 2)
    expect(winter.loopSeconds - seamOf(winter)).toBeCloseTo(8 * bar, 2)
    const spring = plan.loops.find((l) => l.id === 'music-spring')!
    const from = Math.round(spring.loopStart * rate)
    expect(Math.abs(A.channelsDb(spring.audio, from, from + Math.round(spring.loopSeconds * rate)))).toBeLessThanOrEqual(0.5)
    const again = A.planPack({ keptDir: pack, mapsDir: maps })
    for (const [k, l] of plan.loops.entries()) expect(A.encodeWav(l.audio).equals(A.encodeWav(again.loops[k]!.audio))).toBe(true)
  })

  it('turns an ambience that pulses so that its ends fall in a level place', () => {
    const a = A.make(Math.round(6 * rate), rate)
    for (let i = 0; i < a.L.length; i++) {
      const v = ((i / rate) % 0.5 < 0.2 ? 0.1 : 0.01) * Math.sin((2 * Math.PI * 3000 * i) / rate)
      a.L[i] = v
      a.R[i] = v
    }
    expect(Math.abs(A.loopEnds(a).levelStepDb)).toBeGreaterThan(3)
    const t = A.turnLoop(a)
    expect(t.turnedSeconds).toBeGreaterThan(0)
    expect(Math.abs(t.seam.levelStepDb)).toBeLessThanOrEqual(1.5)
    expect(Math.abs(t.seam.secondStepDb)).toBeLessThanOrEqual(1.5)
    expect(Math.abs(A.levelDb(t.audio) - A.levelDb(a))).toBeLessThan(0.001)
    const level = A.keepChain(noise(24, 0.3, 19), 'ambience').audio
    expect(A.turnLoop(level).turnedSeconds).toBe(0)
  })

  it.skipIf(!config.seasons.every((s) => fs.existsSync(path.join(A.KEPT, `music-${s}.wav`))))('holds on the loops of the app itself when its tracks are in the workspace', () => {
    const plan = (A.planPack as unknown as () => Plan)()
    expect(plan.loops.length).toBeGreaterThanOrEqual(4)
    for (const l of plan.loops) expectEnds(l)
  })
})

describe('the encoded copy of the mix', () => {
  // A quiet bed with three hard bursts cut flat at the ceiling: the encoder throws peaks above them.
  const hard = (): Sound => {
    const a = tone(330, 3, A.lin(-30))
    const top = A.lin(config.audio.truePeakDb - 0.2)
    for (const at of [0.5, 1.4, 2.3]) {
      const from = Math.round(at * rate)
      for (let i = 0; i < Math.round(0.06 * rate); i++) {
        const v = Math.max(-top, Math.min(top, 1.6 * top * (Math.sin((2 * Math.PI * 900 * i) / rate) + 0.5 * Math.sin((2 * Math.PI * 3100 * i) / rate))))
        a.L[from + i] = v
        a.R[from + i] = -v * 0.9
      }
    }
    return a
  }

  it('comes back in step with the wav', () => {
    const a = tone(440, 1.5, 0.3)
    for (let i = 0; i < a.L.length; i++) a.R[i] = a.L[i]! * (i < rate / 2 ? 0.1 : 1)
    const back = A.encodedCopy(a)!
    expect(back.L.length).toBe(a.L.length)
    let worst = 0
    for (let i = rate / 4; i < a.L.length - rate / 4; i++) worst = Math.max(worst, Math.abs(back.L[i]! - a.L[i]!))
    expect(worst).toBeLessThan(0.02)
  })

  it('makes the wav give way only where the copy stands over the limit', () => {
    const a = hard()
    const ceiling = config.audio.truePeakDb
    expect(A.db(A.truePeak(a))).toBeLessThanOrEqual(ceiling + 0.3)
    expect(A.encodedTruePeak(a)!).toBeGreaterThan(ceiling)
    const fit = A.giveWay(a, ceiling)
    expect(fit.places.length).toBeGreaterThan(0)
    expect(fit.encodedDb!).toBeLessThanOrEqual(ceiling)
    expect(A.encodedTruePeak(fit.audio)!).toBeLessThanOrEqual(ceiling)
    for (const p of fit.places) expect([0.5, 1.4, 2.3].some((t) => p.at > t - 0.02 && p.at < t + 0.09)).toBe(true)
    // the bed between the bursts is the same sample for sample
    for (const t of [0.2, 1.0, 1.9, 2.7]) {
      const i = Math.round(t * rate)
      expect(fit.audio.L[i]).toBe(a.L[i])
    }
    const again = A.giveWay(a, ceiling)
    expect(A.encodeWav(again.audio).equals(A.encodeWav(fit.audio))).toBe(true)
  })

  it('leaves a mix alone whose copy is under the limit', () => {
    const a = tone(440, 1, 0.3)
    const fit = A.giveWay(a, config.audio.truePeakDb)
    expect(fit.places).toEqual([])
    expect(fit.audio).toBe(a)
  })
})

describe('laying sounds together', () => {
  let takes = ''
  const recipe = (underMade: number): Record<string, unknown> => ({
    cue: 'shake-summer',
    seconds: 2.6,
    layers: [
      { kept: 'shake-spring', cents: -70 },
      { take: 1, underDb: 8, at: 0.2, lowCutHz: 800, fadeInMs: 5, fadeOutMs: 60 },
      { made: 'noise', fromHz: 3000, toHz: 9000, seconds: 1, seed: 5, underDb: underMade, at: 0.4, fadeInMs: 100, fadeOutMs: 300 },
      { made: 'tone', hz: 110, seconds: 1.2, underDb: underMade + 2, at: 1, fadeInMs: 50, fadeOutMs: 400 },
    ],
  })
  beforeAll(() => {
    takes = path.join(dir, 'takes')
    fs.mkdirSync(path.join(takes, 'shake-summer'), { recursive: true })
    fs.writeFileSync(path.join(takes, 'shake-summer', 'take-1.wav'), A.encodeWav(burst(1.2, 0.1, 0.9, -6, 29)))
  })

  it('gives the same bytes from the same recipe, each layer at its level under the main one', () => {
    const one = A.layTogether(recipe(14), { takesDir: takes, keptDir: kept })
    const two = A.layTogether(recipe(14), { takesDir: takes, keptDir: kept })
    expect(one.sha256).toBe(two.sha256)
    expect(A.encodeWav(one.audio).equals(A.encodeWav(two.audio))).toBe(true)
    expect(A.seconds(one.audio)).toBeCloseTo(2.6, 3)
    expect(one.layers.map((l) => l.underMainDb)).toEqual([0, 8, 14, 16])
    const main = one.layers[0]!.levelDb
    expect(one.layers[1]!.levelDb).toBeCloseTo(main - 8, 1)
    expect(one.layers[2]!.levelDb).toBeCloseTo(main - 14, 1)
    expect(one.layers[3]!.levelDb).toBeCloseTo(main - 16, 1)
    expect(one.layers[0]!.source).toMatchObject({ kept: 'shake-spring' })
    expect(one.layers[1]!.source).toMatchObject({ cue: 'shake-summer', take: 1 })
    expect(one.layers[2]!.source).toEqual({ made: 'noise' })
    const other = A.layTogether({ ...recipe(14), layers: (recipe(14).layers as Record<string, unknown>[]).map((l, k) => (k === 1 ? { ...l, underDb: 9 } : l)) }, { takesDir: takes, keptDir: kept })
    expect(other.sha256).not.toBe(one.sha256)
  })

  it('refuses a made layer nearer than 12 dB to the main layer, or as the main layer', () => {
    expect(A.MADE_UNDER_DB).toBe(12)
    expect(() => A.layTogether(recipe(11.9), { takesDir: takes, keptDir: kept })).toThrow(/quiet support/)
    expect(() => A.layTogether({ cue: 'amb-fall', layers: [{ made: 'tone', hz: 110, seconds: 2 }] }, { takesDir: takes, keptDir: kept })).toThrow(/main/)
    expect(() => A.layTogether({ cue: 'shake-summer', layers: [{ kept: 'shake-spring' }, { take: 9, underDb: 6 }] }, { takesDir: takes, keptDir: kept })).toThrow(/not in this workspace/)
  })
})

// Decision 141 of kit/PROGRESS.md. Where every allowed take of a cue is used and none is kept, the nearest right sound
// may be laid in its place. It is not a kept take: its record lies in laid/ beside the kept folder and never in it, its
// cue stays open, and every report names it as laid and not kept.
describe('sounds laid by decision 141', () => {
  let ownKept = ''
  let ownLaid = ''
  const water = (): string => `${A.LAID_STATE}, the water of shake-spring`
  const lay = (id: string, recipe: Record<string, unknown>, state = A.LAID_STATE, to = ownLaid): void => {
    const built = A.buildLaid(recipe, { keptDir: ownKept })
    fs.writeFileSync(path.join(to, `${id}.wav`), A.encodeWav(built.audio))
    fs.writeFileSync(path.join(to, `${id}.json`), JSON.stringify({ id, state, kept: false, recipe }))
  }
  const typed = (): Cut => ({
    ...cutOf(),
    opening: { frameCount: 90, seconds: 1.5, cues: Array.from({ length: 6 }, (_, k) => ({ cue: 'key-tap', frame: 6 + 12 * k, at: 0.1 + 0.2 * k })) },
    cues: [...(cutOf().cues as Record<string, unknown>[]), { cue: 'shake-summer', frame: 0, at: 3 * bar }],
  })
  beforeAll(() => {
    const own = path.join(dir, 'own')
    ownKept = path.join(own, 'kept')
    ownLaid = path.join(own, 'laid')
    fs.mkdirSync(ownKept, { recursive: true })
    fs.mkdirSync(ownLaid, { recursive: true })
    for (const n of fs.readdirSync(kept)) if (!n.startsWith('key-tap')) fs.copyFileSync(path.join(kept, n), path.join(ownKept, n))
    lay('shake-summer', { borrow: { kept: 'shake-spring', cents: -110 } }, water())
  })

  it('builds a borrow at its pitch, the same bytes twice', () => {
    expect(A.laidDirOf(ownKept)).toBe(ownLaid)
    const spring = A.parseWav(fs.readFileSync(path.join(ownKept, 'shake-spring.wav')))
    const low = A.buildLaid({ borrow: { kept: 'shake-spring', cents: -110 } }, { keptDir: ownKept })
    const again = A.buildLaid({ borrow: { kept: 'shake-spring', cents: -110 } }, { keptDir: ownKept })
    const high = A.buildLaid({ borrow: { kept: 'shake-spring', cents: 40 } }, { keptDir: ownKept })
    expect(A.encodeWav(low.audio).equals(A.encodeWav(again.audio))).toBe(true)
    expect(A.seconds(low.audio) / A.seconds(spring)).toBeCloseTo(2 ** (110 / 1200), 3)
    expect(A.seconds(high.audio) / A.seconds(spring)).toBeCloseTo(2 ** (-40 / 1200), 3)
    expect(low.source).toMatchObject({ kept: 'shake-spring' })
    expect(() => A.buildLaid({ borrow: { kept: 'shake-nowhere', cents: 0 } }, { keptDir: ownKept })).toThrow(/not in this workspace/)
    expect(() => A.buildLaid({}, { keptDir: ownKept })).toThrow(/recipe.borrow/)
    // The set of presses of decision 141 left the build with decision 330: a recipe of that kind is refused.
    expect(() => A.buildLaid({ set: { cue: 'key-tap', take: 7, windows: [[0.1, 0.2]], pressDb: -30 } }, { keptDir: ownKept })).toThrow(/recipe.borrow/)
    const l = A.laidSound('shake-summer', ownLaid)!
    expect(A.encodeWav(l.audio).equals(A.encodeWav(low.audio))).toBe(true)
    expect(l.record).toMatchObject({ id: 'shake-summer', state: water(), kept: false })
  })

  it('lets a kept take win over a laid sound and never counts a laid sound as kept', () => {
    // The laid folder both/ holds a laid key press beside the laid shake. The folder kept/ of this file holds a kept key
    // press, so there nothing of the laid one is used; where no key press is kept, the laid one plays and is named as laid.
    const both = path.join(dir, 'both-laid')
    fs.mkdirSync(both, { recursive: true })
    for (const n of fs.readdirSync(ownLaid)) fs.copyFileSync(path.join(ownLaid, n), path.join(both, n))
    lay('key-tap', { borrow: { kept: 'glass-clink', cents: 0 } }, A.LAID_STATE, both)
    const m = A.mixFilm({ cut: typed(), which: 'a', candidate: 'blockout', keptDir: kept, laidDir: both, mapsDir: maps })
    const taps = m.report.placed.filter((p) => p.cue === 'key-tap')
    expect(taps.length).toBe(6)
    expect(m.report.laid.map((l) => l.cue)).toEqual(['shake-summer'])
    expect(m.report.laid.every((l) => l.kept === false && l.state.startsWith(A.LAID_STATE))).toBe(true)
    const laidOnly = A.mixFilm({ cut: typed(), which: 'a', candidate: 'blockout', keptDir: ownKept, laidDir: both, mapsDir: maps })
    expect(laidOnly.report.laid.find((l) => l.cue === 'key-tap')).toEqual({ cue: 'key-tap', state: A.LAID_STATE, kept: false, times: 6 })
    expect(laidOnly.report.skipped.map((s) => s.cue)).not.toContain('key-tap')
    expect(A.encodeWav(laidOnly.audio).equals(A.encodeWav(m.audio))).toBe(false)
    // With no laid folder the cue is silent and named, as it was before the decision.
    const none = A.mixFilm({ cut: typed(), which: 'a', candidate: 'blockout', keptDir: ownKept, laidDir: path.join(dir, 'nothing-laid'), mapsDir: maps })
    expect(none.report.skipped.map((s) => s.cue)).toEqual(expect.arrayContaining(['key-tap', 'shake-summer']))
    expect(none.report.laid).toEqual([])
    // A record whose state does not begin with the words of the decision is not a laid sound.
    const odd = path.join(dir, 'odd-laid')
    fs.mkdirSync(odd, { recursive: true })
    fs.copyFileSync(path.join(ownLaid, 'shake-summer.wav'), path.join(odd, 'shake-summer.wav'))
    fs.writeFileSync(path.join(odd, 'shake-summer.json'), JSON.stringify({ id: 'shake-summer', state: 'kept', recipe: { borrow: { kept: 'shake-spring', cents: -110 } } }))
    expect(A.laidSound('shake-summer', odd)).toBeNull()
    expect(A.readLaid(odd)).toEqual([])
  })

  it('places a borrowed shake in the film and in the pack as laid', () => {
    const m = A.mixFilm({ cut: typed(), which: 'b', candidate: 'blockout', keptDir: ownKept, mapsDir: maps })
    expect(m.report.placed.map((p) => p.cue)).toContain('shake-summer')
    expect(m.report.skipped.map((s) => s.cue)).not.toContain('shake-summer')
    expect(m.report.laid).toEqual([{ cue: 'shake-summer', state: water(), kept: false, times: 1 }])
    const without = A.mixFilm({ cut: typed(), which: 'b', candidate: 'blockout', keptDir: ownKept, laidDir: path.join(dir, 'nothing-laid'), mapsDir: maps })
    expect(A.encodeWav(m.audio).equals(A.encodeWav(without.audio))).toBe(false)
    const plan = A.planPack({ keptDir: ownKept, mapsDir: maps })
    expect(plan.laid).toEqual([{ id: 'shake-summer', state: water() }])
    const laid = A.parseWav(fs.readFileSync(path.join(ownLaid, 'shake-summer.wav')))
    expect(plan.sprite.entries['shake-summer']!.seconds).toBeCloseTo(A.seconds(laid), 3)
    expect(plan.sprite.entries['key-tap']).toBeUndefined()
    // A laid shake takes the film's step and its rise in the pack as a kept one does (decision 146).
    expect(plan.shakes.map((s) => s.id)).toEqual(['shake-summer'])
    expect(plan.shakes[0]).toMatchObject({ stepDb: A.shakeStepDb('shake-summer'), appDb: A.APP_TRIM_DB.impact! + A.shakeStepDb('shake-summer'), riseMs: A.SHAKE.riseMs, gain: plan.sprite.entries['shake-summer']!.gain })
    expect(Object.keys(A.planPack({ keptDir: ownKept, laidDir: path.join(dir, 'nothing-laid'), mapsDir: maps }).sprite.entries)).not.toContain('shake-summer')
  })

  // Decision 142: in its own bar the shake was called too loud or abrupt against the music, so the film brings every
  // shake down and lets it rise from nothing, kept or laid alike.
  it('brings every shake of the film down and lets it rise over its first moment', () => {
    expect(A.SHAKE.downDb).toBe(3)
    expect(A.SHAKE.riseMs).toBe(30)
    const m = A.mixFilm({ cut: typed(), which: 'b', candidate: 'blockout', keptDir: ownKept, mapsDir: maps })
    const shakes = m.report.placed.filter((p) => p.cue.startsWith('shake-'))
    expect(shakes.map((p) => p.cue)).toEqual(['shake-spring', 'shake-summer'])
    for (const p of shakes) {
      expect(p.downDb).toBe(-(A.SHAKE.downDb + (A.SHAKE.more.includes(p.cue) ? A.SHAKE.moreDb : 0)))
      expect(p.riseMs).toBe(A.SHAKE.riseMs)
    }
    expect(m.report.placed.find((p) => p.cue === 'lift')!.downDb).toBeUndefined()
    const a = noise(1, 0.3, 11)
    const before = Float64Array.from(a.L)
    const r = A.riseIn(a, 0.03)
    const n = Math.round(0.03 * rate)
    expect(a.L).toEqual(before)
    expect(A.levelDb(r, 0, n >> 2)).toBeLessThan(A.levelDb(a, 0, n >> 2) - 12)
    expect(A.levelDb(r, n >> 1, n)).toBeGreaterThan(A.levelDb(a, n >> 1, n) - 3)
    for (let i = n; i < a.L.length; i += 997) expect(r.L[i]).toBe(a.L[i])
  })
})

// Decision 330 of kit/PROGRESS.md: the keys of film A's opening are the files of another film's set (audio/kept/typing),
// one for each character, each from the exact sample of the frame its character appears on, all at one gain and the same
// in both channels. The cut list names the class and the file of each key; the mix lays what it names and nothing else.
describe('the keys of the opening (decision 330)', () => {
  const names = A.keyNames()
  const fps = config.film.fps
  const frames = [12, 15, 17, 20, 23, 25, 31, 34, 36, 39, 41, 44]
  const fileAt = ['key-0', 'key-1', 'key-2', 'space-0', 'key-3', 'key-4', 'space-1', 'key-5', 'key-6', 'key-7', 'key-0', 'space-0']
  const sampleOf = (frame: number): number => (frame * rate) / fps
  const keyCues = (): KeyCue[] => frames.map((frame, i) => ({ cue: 'key-tap', frame, at: Math.round((frame / fps) * 1e4) / 1e4, class: fileAt[i]!.split('-')[0]!, file: fileAt[i]! }))
  const cutKeys = (cues: Record<string, unknown>[] = keyCues()): Cut => ({ ...cutOf(), opening: { frameCount: 90, seconds: 1.5, cues: [...cues, { cue: 'ui-send', frame: 60, at: 1 }, { cue: 'riser', frame: 70, at: 1.1667 }] } })
  let keysKept = ''
  let typing = ''
  // A mono 16 bit wav as the files of the set are: 44 bytes of header, then the samples.
  const monoWav = (x: Float64Array, hz = rate): Buffer => {
    const b = Buffer.alloc(44 + 2 * x.length)
    b.write('RIFF', 0, 'ascii')
    b.writeUInt32LE(36 + 2 * x.length, 4)
    b.write('WAVEfmt ', 8, 'ascii')
    b.writeUInt32LE(16, 16)
    b.writeUInt16LE(1, 20)
    b.writeUInt16LE(1, 22)
    b.writeUInt32LE(hz, 24)
    b.writeUInt32LE(2 * hz, 28)
    b.writeUInt16LE(2, 32)
    b.writeUInt16LE(16, 34)
    b.write('data', 36, 'ascii')
    b.writeUInt32LE(2 * x.length, 40)
    for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(x[i]! * 32767), 44 + 2 * i)
    return b
  }
  // Ten presses of 60 ms, each with its own tone and its own level, each loud from its first sample on. They are longer
  // than the gap between two keys, as the files of the set are, so a key begins inside the one before it.
  const PRESS = 0.06
  const press = (k: number): Float64Array => Float64Array.from({ length: Math.round(PRESS * rate) }, (_, i) => (0.05 + 0.01 * k) * Math.cos((2 * Math.PI * (1000 + 300 * k) * i) / rate) * Math.exp(-i / (0.01 * rate)))
  const TICK = 0.02
  const SENT = 0.12
  const fileOf = (name: string): Float64Array => A.parseWav(fs.readFileSync(path.join(typing, `${name}.wav`))).L
  // The keys as this file lays them, without the library: each file added from the sample of its frame. With late set,
  // that one key begins one sample after its frame.
  const sumOf = (length: number, late = -1): Float64Array => {
    const out = new Float64Array(length)
    for (const [i, f] of frames.entries()) {
      const x = fileOf(fileAt[i]!)
      const from = sampleOf(f) + (i === late ? 1 : 0)
      for (let j = 0; j < x.length; j++) out[from + j]! += x[j]!
    }
    return out
  }
  const farthest = (a: Float64Array, b: Float64Array, gain: number, to: number): number => {
    let worst = 0
    for (let i = 0; i < to; i++) worst = Math.max(worst, Math.abs(a[i]! - gain * b[i]!))
    return worst
  }
  const copyOf = (to: string, leave: (name: string) => boolean = () => false): string => {
    const out = path.join(dir, to)
    fs.mkdirSync(path.join(out, A.TYPING.dir), { recursive: true })
    for (const n of fs.readdirSync(keysKept)) if (fs.statSync(path.join(keysKept, n)).isFile()) fs.copyFileSync(path.join(keysKept, n), path.join(out, n))
    for (const n of fs.readdirSync(typing)) if (!leave(n)) fs.copyFileSync(path.join(typing, n), path.join(out, A.TYPING.dir, n))
    return out
  }

  beforeAll(() => {
    keysKept = path.join(dir, 'keys-kept')
    typing = path.join(keysKept, A.TYPING.dir)
    fs.mkdirSync(typing, { recursive: true })
    for (const n of fs.readdirSync(kept)) if (!n.startsWith('key-tap') && fs.statSync(path.join(kept, n)).isFile()) fs.copyFileSync(path.join(kept, n), path.join(keysKept, n))
    names.forEach((name, k) => fs.writeFileSync(path.join(typing, `${name}.wav`), monoWav(press(k))))
    // Ruling 335: the tick of the level change and the Send of the set, each with its own tone, loud from its first sample on.
    fs.writeFileSync(path.join(typing, 'step-0.wav'), monoWav(Float64Array.from({ length: Math.round(TICK * rate) }, (_, i) => 0.5 * Math.cos((2 * Math.PI * 2200 * i) / rate) * Math.exp(-i / (0.004 * rate)))))
    fs.writeFileSync(path.join(typing, 'send-0.wav'), monoWav(Float64Array.from({ length: Math.round(SENT * rate) }, (_, i) => 0.4 * Math.cos((2 * Math.PI * 520 * i) / rate) * Math.exp(-i / (0.03 * rate)))))
    fs.writeFileSync(path.join(keysKept, 'ui-send.wav'), A.encodeWav(A.keepChain(tone(700, 0.2, 0.5, 0, 0.03), A.classOf('ui-send')).audio))
  })

  it('names the files of the set from the config: eight keys and two space bars', () => {
    expect(names).toEqual(['key-0', 'key-1', 'key-2', 'key-3', 'key-4', 'key-5', 'key-6', 'key-7', 'space-0', 'space-1'])
    expect(A.TYPING).toMatchObject({ cue: 'key-tap', send: 'ui-send', dir: 'typing', shortTermLufs: -30, withinLu: 1.5, maxTruePeakDb: -14, windowSeconds: 3 })
    expect(Number.isFinite(A.TYPING.gainDb)).toBe(true)
  })

  // Decision 333: the limit is 0 samples. The sound of the keys is each file from the sample of its own frame and nothing
  // else; with one key a single sample late it is another sound, so a key that begins off its character fails here.
  it('lays each key from the exact sample of its frame, as its file is, and sums two that overlap', () => {
    const length = Math.round(1.5 * rate)
    const laid = A.layKeys(keyCues(), { fps, length, dir: typing })
    expect(laid.missing).toEqual([])
    expect(laid.placed.map((k) => [k.index, k.frame, k.sample, k.class, k.file])).toEqual(frames.map((f, i) => [i, f, sampleOf(f), fileAt[i]!.split('-')[0], fileAt[i]]))
    expect(frames.every((f) => Number.isInteger(sampleOf(f)))).toBe(true)
    for (const [i] of frames.entries()) {
      const x = fileOf(fileAt[i]!)
      expect(laid.placed[i]!.samples).toBe(x.length)
      expect(x[0]).not.toBe(0)
      expect(x.length).toBeGreaterThan(sampleOf(2))
    }
    expect(farthest(laid.mono, sumOf(length), 1, length)).toBe(0)
    for (const late of [0, 5, frames.length - 1]) expect(farthest(laid.mono, sumOf(length, late), 1, length)).toBeGreaterThanOrEqual(Math.abs(fileOf(fileAt[late]!)[0]!))
    for (let i = 0; i < sampleOf(frames[0]!); i++) expect(laid.mono[i]).toBe(0)
    expect(Object.keys(laid.inputs).sort()).toEqual([...new Set(fileAt)].map((n) => `typing:${n}`).sort())
    expect(laid.inputs['typing:key-0']).toBe(A.sha256(fs.readFileSync(path.join(typing, 'key-0.wav'))))
    // A key one frame after another begins inside it: there the two are summed, sample for sample.
    const [first, second] = keyCues()
    const near = A.layKeys([first!, { ...second!, frame: first!.frame + 1 }], { fps, length, dir: typing })
    const a = fileOf(first!.file)
    const b = fileOf(second!.file)
    const step = rate / fps
    expect(a.length).toBeGreaterThan(step)
    for (let j = 0; j < a.length - step; j++) expect(near.mono[sampleOf(first!.frame) + step + j]).toBe(a[step + j]! + b[j]!)
    // The same cues give the same sound, and a cut with no key gives silence.
    expect(A.layKeys(keyCues(), { fps, length, dir: typing }).mono).toEqual(laid.mono)
    expect(A.layKeys([], { fps, length, dir: typing })).toMatchObject({ placed: [], missing: [] })
  })

  it('puts them in film A at one gain, the same in both channels, and gives the same bytes twice', () => {
    const one = A.mixFilm({ cut: cutKeys(), which: 'a', candidate: 'blockout', keptDir: keysKept, mapsDir: maps })
    const two = A.mixFilm({ cut: cutKeys(), which: 'a', candidate: 'blockout', keptDir: keysKept, mapsDir: maps })
    expect(A.encodeWav(one.audio).equals(A.encodeWav(two.audio))).toBe(true)
    expect(JSON.stringify(one.report)).toBe(JSON.stringify(two.report))
    const taps = one.report.placed.filter((p) => p.cue === 'key-tap')
    expect(taps.map((p) => [p.frame, p.sample, p.class, p.file])).toEqual(frames.map((f, i) => [f, sampleOf(f), fileAt[i]!.split('-')[0], fileAt[i]]))
    expect(one.report.skipped.map((s) => s.cue)).not.toContain('key-tap')
    // Nothing sounds before the first key. From there to Send the finished film is the files of the set, each from the
    // sample of its own frame, times one number, whatever the file, in both channels (decision 333: the limit is 0
    // samples). With any one key a single sample late the film is no longer that sum.
    const first = sampleOf(frames[0]!)
    const to = sampleOf(60)
    expect(A.peak(A.slice(one.audio, 0, first))).toBe(0)
    const g = one.audio.L[first]! / fileOf(fileAt[0]!)[0]!
    expect(farthest(one.audio.L, sumOf(to), g, to)).toBeLessThan(1e-12)
    for (const [late] of frames.entries()) expect(farthest(one.audio.L, sumOf(to, late), g, to)).toBeGreaterThan(0.99 * g * Math.abs(fileOf(fileAt[late]!)[0]!))
    for (let i = 0; i < to; i++) expect(one.audio.R[i]).toBe(one.audio.L[i])
    // That number is the gain of the typing and the gain of the master, and nothing else.
    expect(Math.abs(A.db(g) - (A.TYPING.gainDb + one.report.master.gainDb))).toBeLessThan(0.002)
    const louder = A.mixFilm({ cut: cutKeys(), which: 'a', candidate: 'blockout', keptDir: keysKept, mapsDir: maps, gains: { 'key-tap': 3 } })
    expect(louder.report.typing.gainDb).toBeCloseTo(A.TYPING.gainDb + 3, 3)
  })

  it('says in the report what was laid and what the typing reads in the finished film', () => {
    const m = A.mixFilm({ cut: cutKeys(), which: 'a', candidate: 'blockout', keptDir: keysKept, mapsDir: maps })
    const t = m.report.typing
    expect(t).toMatchObject({ keys: 12, taps: 12, withoutKey: 0, keysWithoutTap: 0, largestOffsetSamples: 0, sameFileTwice: 0, gainDb: A.TYPING.gainDb })
    expect(t.files).toEqual({ 'key-0': 2, 'key-1': 1, 'key-2': 1, 'space-0': 2, 'key-3': 1, 'key-4': 1, 'space-1': 1, 'key-5': 1, 'key-6': 1, 'key-7': 1 })
    const level = t.level!
    expect(level.from).toBeCloseTo(frames[0]! / fps, 4)
    expect(level.to).toBeCloseTo(frames[frames.length - 1]! / fps + PRESS, 4)
    // In that stretch nothing but the keys sounds, both channels are one, and the peak lies under the loudest file.
    expect(level.alone).toBe(true)
    expect(level.leftOverRightDb).toBe(0)
    expect(level.peakKey).toEqual({ frame: 31, file: 'space-1' })
    expect(level.peakAt).toBeCloseTo(31 / fps, 4)
    expect(Number.isFinite(level.shortTermLufs)).toBe(true)
    const stretch = A.slice(m.audio, sampleOf(frames[0]!), sampleOf(frames[frames.length - 1]!) + Math.round(PRESS * rate))
    expect(Math.abs(level.truePeakDb - A.db(A.truePeak(stretch)))).toBeLessThan(0.05)
    // Send is read where its cue lies, against the keys.
    expect(level.send!.at).toBeCloseTo(1, 4)
    expect(level.send!.overKeysDb).toBeCloseTo(level.send!.truePeakDb - level.truePeakDb, 2)
    expect(level.inside).toBe(Math.abs(level.shortTermLufs - A.TYPING.shortTermLufs) <= A.TYPING.withinLu && level.truePeakDb <= A.TYPING.maxTruePeakDb)
    // A sound that lies over the typing is named: the stretch is then not the keys alone.
    const over = A.mixFilm({ cut: cutKeys([...keyCues(), { cue: 'ui-send', frame: 30, at: 0.5 }]), which: 'a', candidate: 'blockout', keptDir: keysKept, mapsDir: maps })
    expect(over.report.typing.level!.alone).toBe(false)
  })

  it('lays no key in film B, none that --skip leaves out, and none whose file is not in the workspace', () => {
    const b = A.mixFilm({ cut: cutKeys(), which: 'b', candidate: 'blockout', keptDir: keysKept, mapsDir: maps })
    expect(b.report.typing).toMatchObject({ keys: 0, taps: 0, withoutKey: 0, keysWithoutTap: 0, largestOffsetSamples: 0, files: {}, sameFileTwice: 0, level: null })
    expect(b.report.placed.some((p) => p.cue === 'key-tap')).toBe(false)
    const skipped = A.mixFilm({ cut: cutKeys(), which: 'a', candidate: 'blockout', keptDir: keysKept, mapsDir: maps, skip: ['key-tap'] })
    expect(skipped.report.typing).toMatchObject({ keys: 12, taps: 0, withoutKey: 0, keysWithoutTap: 12, level: null })
    expect(skipped.report.skipped.find((s) => s.cue === 'key-tap')?.why).toContain('--skip')
    expect(A.peak(A.slice(skipped.audio, 0, sampleOf(60)))).toBe(0)
    // One file gone: its keys are silent and named, every other key is laid where it was.
    const short = copyOf('keys-one-gone', (n) => n === 'key-0.wav')
    const some = A.mixFilm({ cut: cutKeys(), which: 'a', candidate: 'blockout', keptDir: short, mapsDir: maps })
    expect(some.report.typing).toMatchObject({ keys: 12, taps: 10, withoutKey: 0, keysWithoutTap: 2 })
    expect(some.report.skipped.find((s) => s.cue === 'key-tap')?.why).toBe('no kept file')
    expect(some.report.placed.filter((p) => p.cue === 'key-tap').map((p) => p.file)).toEqual(fileAt.filter((n) => n !== 'key-0'))
    expect(A.peak(A.slice(some.audio, 0, sampleOf(frames[1]!)))).toBe(0)
    // No file of the set at all, as in a workspace that never had them: the film is made and the typing is silent.
    const none = A.mixFilm({ cut: cutKeys(), which: 'a', candidate: 'blockout', keptDir: copyOf('keys-all-gone', () => true), mapsDir: maps })
    expect(none.report.typing).toMatchObject({ keys: 12, taps: 0, keysWithoutTap: 12, level: null })
    expect(none.report.master.silent).toBe(false)
  })

  // Ruling 335 of kit/PROGRESS.md: a tick on each of the two presses of the level change and the Send of the set on the
  // press of Send, laid as the keys are laid: the file as it is, mono, from the exact sample of its press frame, at the
  // one gain of its cue. The film's own kept Send is laid 0 times, also where the file of the set is not there.
  it('lays a tick on each press of the level change and the Send of the set on the press of Send, and the own Send 0 times', () => {
    const pressFrames = [3, 8]
    const sendFrame = 60
    const cues = (): Record<string, unknown>[] => [
      ...pressFrames.map((frame) => ({ cue: 'ui-level', frame, at: Math.round((frame / fps) * 1e4) / 1e4, class: 'step', file: 'step-0' })),
      ...keyCues(),
      { cue: 'ui-send', frame: sendFrame, at: 1, class: 'send', file: 'send-0' },
      { cue: 'riser', frame: 70, at: 1.1667 },
    ]
    const cutPresses = (): Cut => ({ ...cutOf(), opening: { frameCount: 90, seconds: 1.5, cues: cues() } })
    expect(fs.existsSync(path.join(keysKept, 'ui-send.wav'))).toBe(true)
    const m = A.mixFilm({ cut: cutPresses(), which: 'a', candidate: 'blockout', keptDir: keysKept, mapsDir: maps })
    const again = A.mixFilm({ cut: cutPresses(), which: 'a', candidate: 'blockout', keptDir: keysKept, mapsDir: maps })
    expect(A.encodeWav(m.audio).equals(A.encodeWav(again.audio))).toBe(true)
    const lc = m.report.levelChange
    const sn = m.report.send
    expect(lc).toMatchObject({ cue: 'ui-level', presses: 2, laid: 2, gainDb: A.PRESSES.level.gainDb, wanted: { truePeakDb: -12, withinDb: 0.5 } })
    expect(lc.ticks.map((k) => [k.frame, k.sample, k.file])).toEqual(pressFrames.map((f) => [f, sampleOf(f), 'step-0']))
    expect(sn).toMatchObject({ cue: 'ui-send', presses: 1, laid: 1, ownTakeLaid: 0, gainDb: A.PRESSES.send.gainDb, wanted: { lufs: -32, withinLu: 1, maxTruePeakDb: -6, windowSeconds: 0.4, hopSeconds: 0.05 } })
    expect(sn.sends.map((k) => [k.frame, k.sample, k.file])).toEqual([[sendFrame, sampleOf(sendFrame), 'send-0']])
    expect(m.report.placed.filter((p) => p.cue === 'ui-level').map((p) => [p.frame, p.sample, p.class, p.file])).toEqual(pressFrames.map((f) => [f, sampleOf(f), 'step', 'step-0']))
    expect(m.report.placed.filter((p) => p.cue === 'ui-send').map((p) => [p.frame, p.sample, p.class, p.file])).toEqual([[sendFrame, sampleOf(sendFrame), 'send', 'send-0']])
    expect(m.report.skipped.map((s) => s.cue)).not.toEqual(expect.arrayContaining(['ui-level']))
    expect(m.report.skipped.map((s) => s.cue)).not.toEqual(expect.arrayContaining(['ui-send']))
    // The film was made from the two files of the set and not from the kept take of Send, though that take lies there.
    expect(Object.keys(m.report.inputs)).toEqual(expect.arrayContaining(['typing:step-0', 'typing:send-0']))
    expect(Object.keys(m.report.inputs)).not.toContain('ui-send')
    // The keys are laid as they were: the same frames, samples and files, at the same gain.
    expect(m.report.typing).toMatchObject({ keys: 12, taps: 12, withoutKey: 0, keysWithoutTap: 0, largestOffsetSamples: 0, gainDb: A.TYPING.gainDb })
    // Nothing sounds before the first tick. Each tick is its file from the sample of its press frame times one number,
    // the same number for both, in both channels; between the two and up to the first key nothing sounds; one sample
    // late it is another sound. That number is the gain of the cue and of the master and nothing else.
    const tick = fileOf('step-0')
    const sent = fileOf('send-0')
    expect(tick.length).toBe(Math.round(TICK * rate))
    expect(A.peak(A.slice(m.audio, 0, sampleOf(pressFrames[0]!)))).toBe(0)
    const gTick = m.audio.L[sampleOf(pressFrames[0]!)]! / tick[0]!
    expect(Math.abs(A.db(gTick) - (A.PRESSES.level.gainDb + m.report.master.gainDb))).toBeLessThan(0.002)
    for (const f of pressFrames) {
      const from = sampleOf(f)
      expect(Number.isInteger(from)).toBe(true)
      let worst = 0
      let late = 0
      for (let j = 0; j < tick.length; j++) {
        worst = Math.max(worst, Math.abs(m.audio.L[from + j]! - gTick * tick[j]!))
        late = Math.max(late, Math.abs(m.audio.L[from + j + 1]! - gTick * tick[j]!))
        expect(m.audio.R[from + j]).toBe(m.audio.L[from + j])
      }
      expect(worst).toBeLessThan(1e-12)
      expect(late).toBeGreaterThan(0.1 * gTick * Math.abs(tick[0]!))
    }
    expect(A.peak(A.slice(m.audio, sampleOf(pressFrames[0]!) + tick.length, sampleOf(pressFrames[1]!)))).toBe(0)
    expect(A.peak(A.slice(m.audio, sampleOf(pressFrames[1]!) + tick.length, sampleOf(frames[0]!)))).toBe(0)
    // Send: the file of the set from the sample of the press of Send, times the one gain of its cue and the master's.
    const at = sampleOf(sendFrame)
    const gSend = m.audio.L[at]! / sent[0]!
    expect(Math.abs(A.db(gSend) - (A.PRESSES.send.gainDb + m.report.master.gainDb))).toBeLessThan(0.002)
    let worst = 0
    let late = 0
    for (let j = 0; j < sent.length; j++) {
      worst = Math.max(worst, Math.abs(m.audio.L[at + j]! - gSend * sent[j]!))
      late = Math.max(late, Math.abs(m.audio.L[at + j + 1]! - gSend * sent[j]!))
      expect(m.audio.R[at + j]).toBe(m.audio.L[at + j])
    }
    expect(worst).toBeLessThan(1e-12)
    expect(late).toBeGreaterThan(0.01 * gSend * Math.abs(sent[0]!))
    expect(A.peak(A.slice(m.audio, sampleOf(frames[frames.length - 1]!) + Math.round(PRESS * rate), at))).toBe(0)
    // A gain given for the cue moves that cue alone.
    const louder = A.mixFilm({ cut: cutPresses(), which: 'a', candidate: 'blockout', keptDir: keysKept, mapsDir: maps, gains: { 'ui-level': 2 } })
    expect(louder.report.levelChange.gainDb).toBeCloseTo(A.PRESSES.level.gainDb + 2, 3)
    expect(louder.report.send.gainDb).toBe(A.PRESSES.send.gainDb)
    expect(louder.report.typing.gainDb).toBe(A.TYPING.gainDb)
    // The two files of the set gone, the kept take of Send still there: the presses are silent and named, and the own
    // Send is not laid in the place of the file its cue names.
    const gone = A.mixFilm({ cut: cutPresses(), which: 'a', candidate: 'blockout', keptDir: copyOf('presses-gone', (n) => n === 'step-0.wav' || n === 'send-0.wav'), mapsDir: maps })
    expect(gone.report.levelChange).toMatchObject({ presses: 2, laid: 0, ticks: [] })
    expect(gone.report.send).toMatchObject({ presses: 1, laid: 0, ownTakeLaid: 0, sends: [] })
    expect(gone.report.skipped.find((s) => s.cue === 'ui-level')?.why).toBe('no kept file')
    expect(gone.report.skipped.find((s) => s.cue === 'ui-send')?.why).toBe('no kept file')
    expect(gone.report.placed.some((p) => p.cue === 'ui-send' || p.cue === 'ui-level')).toBe(false)
    expect(A.peak(A.slice(gone.audio, 0, sampleOf(frames[0]!)))).toBe(0)
    expect(A.peak(A.slice(gone.audio, sampleOf(frames[frames.length - 1]!) + Math.round(PRESS * rate), sampleOf(70)))).toBe(0)
    expect(Object.keys(gone.report.inputs)).not.toContain('ui-send')
    // Left out by --skip, they are silent and named so.
    const skipped = A.mixFilm({ cut: cutPresses(), which: 'a', candidate: 'blockout', keptDir: keysKept, mapsDir: maps, skip: ['ui-level', 'ui-send'] })
    expect(skipped.report.levelChange.laid).toBe(0)
    expect(skipped.report.send).toMatchObject({ laid: 0, ownTakeLaid: 0 })
    expect(skipped.report.skipped.find((s) => s.cue === 'ui-send')?.why).toContain('--skip')
    // Film B has no opening: no tick and no Send.
    const b = A.mixFilm({ cut: cutPresses(), which: 'b', candidate: 'blockout', keptDir: keysKept, mapsDir: maps })
    expect(b.report.levelChange).toMatchObject({ presses: 0, laid: 0, ticks: [], inside: true })
    expect(b.report.send).toMatchObject({ presses: 0, laid: 0, ownTakeLaid: 0, sends: [], inside: true })
    // A cut whose Send names no file, as cut lists were before the ruling, still lays the kept take: the cut list of
    // the film names the file (tests/cut.test.ts holds that), so in the film the own take is laid 0 times.
    const old = A.mixFilm({ cut: cutKeys(), which: 'a', candidate: 'blockout', keptDir: keysKept, mapsDir: maps })
    expect(old.report.send).toMatchObject({ presses: 1, laid: 0, ownTakeLaid: 1 })
    expect(Object.keys(old.report.inputs)).toContain('ui-send')
  })

  // Decisions 435 and 437. The build screen of the opening was silent. The step-0 of the set lies on each frame on
  // which a step ticks off, in film A alone, as the ticks of the level change lie: the file as it is, mono, from the
  // exact sample of its frame, one gain for all of them. Those frames are the frames of `opening.steps` of the cut from
  // the second on, then `opening.lastDone`: the cut names frames there and no cue. Nothing lies on the first frame of
  // `opening.steps`, on which the first line comes and no step is done. Here two ticks sound alone and two lie in the
  // riser, which begins on the frame of the third, as in the film. This test is red if a tick is missing, if one is
  // laid twice, or if one lies on another frame: the opening is held, sample by sample, against the same opening
  // without the ticks plus the file once from the sample of each frame.
  // The level (decision 437): `truePeakDb` of each tick is its own true peak in the finished film, here one number for
  // the four, in the riser or out of it. A tick in the riser names it and keeps the film's reading of all together
  // beside its own. `inside` judges the own reading and no other.
  it('lays a tick on each frame on which a step ticks off, once, on its exact sample and on no other frame, reads each by its own true peak, and lays none in film B (decisions 435 and 437)', () => {
    const pressFrames = [3, 8]
    const steps = [68, 70, 76, 82]
    const lastDone = 88
    const riserFrame = 82
    const frameCount = 96
    // The frames on which a step ticks off, by the form the picture reads them by (src/film/openingPack.ts).
    const stepFrames = [...steps.slice(1), lastDone]
    const cutSteps = (named: number[] | null = steps, done: number | null = lastDone): Cut => ({
      ...cutOf(),
      opening: {
        frameCount,
        seconds: frameCount / fps,
        ...(named ? { steps: named } : {}),
        ...(done === null ? {} : { lastDone: done }),
        cues: [
          ...pressFrames.map((frame) => ({ cue: 'ui-level', frame, at: Math.round((frame / fps) * 1e4) / 1e4, class: 'step', file: 'step-0' })),
          ...keyCues(),
          { cue: 'ui-send', frame: 60, at: 1, class: 'send', file: 'send-0' },
          { cue: 'riser', frame: riserFrame, at: Math.round((riserFrame / fps) * 1e4) / 1e4 },
        ],
      },
    })
    // The sounds of this file hold no riser. One is kept here, long enough that the last two ticks lie in it, as in the film.
    const stepsKept = copyOf('steps-kept')
    fs.writeFileSync(path.join(stepsKept, 'riser.wav'), A.encodeWav(A.keepChain(tone(300, 0.3, 0.3), A.classOf('riser')).audio))
    const mix = (o: { cut?: Cut; which?: string; skip?: string[]; gains?: Record<string, number> } = {}): Mixed =>
      A.mixFilm({ cut: o.cut ?? cutSteps(), which: o.which ?? 'a', candidate: 'blockout', keptDir: stepsKept, mapsDir: maps, ...(o.skip ? { skip: o.skip } : {}), ...(o.gains ? { gains: o.gains } : {}) })
    // The name is the handle of --skip and --gain and stays; `frames` says which frames they are.
    expect(A.STEPS).toMatchObject({ name: 'opening.steps', class: 'step', file: 'step-0', truePeakDb: -12, withinDb: 0.5 })
    expect(A.STEPS.frames).toBe('the frames on which a build step ticks off: opening.steps of the cut list from the second on, then opening.lastDone')
    expect(A.cueFiles(A.STEPS.name)).toEqual(['step-0'])
    expect(A.stepDoneFrames((cutSteps() as { opening: unknown }).opening)).toEqual(stepFrames)
    expect(stepFrames).toEqual([70, 76, 82, 88])
    expect(Number.isInteger((frameCount * rate) / fps)).toBe(true)
    const m = mix()
    const without = mix({ skip: [A.STEPS.name] })
    // The record: as many ticks as steps tick off, one on each of those frames, in their order, each on the first
    // sample of its frame, each the one file. One is on the frame of `opening.lastDone`, none is on the first frame of
    // `opening.steps`, and none is a cue of the cut list.
    const bs = m.report.buildSteps
    expect(bs).toMatchObject({ frames: A.STEPS.frames, steps: stepFrames.length, laid: stepFrames.length, gainDb: A.STEPS.gainDb, wanted: { truePeakDb: -12, withinDb: 0.5 } })
    expect(bs.ticks.length).toBe(stepFrames.length)
    expect(bs.ticks.map((k) => [k.frame, k.sample, k.file])).toEqual(stepFrames.map((f) => [f, sampleOf(f), 'step-0']))
    expect(stepFrames.every((f) => Number.isInteger(sampleOf(f)))).toBe(true)
    expect(bs.ticks.filter((k) => k.frame === lastDone).length).toBe(1)
    expect(bs.ticks.some((k) => k.frame === steps[0])).toBe(false)
    expect(bs.ticks.map((k) => k.alone)).toEqual([true, true, false, false])
    expect(bs.ticks.map((k) => k.with)).toEqual([undefined, undefined, ['riser'], ['riser']])
    expect(m.report.placed.some((p) => p.cue === 'riser')).toBe(true)
    expect(m.report.placed.some((p) => p.cue === A.STEPS.name)).toBe(false)
    expect(m.report.placed.map((p) => [p.cue, p.frame, p.sample, p.file])).toEqual(without.report.placed.map((p) => [p.cue, p.frame, p.sample, p.file]))
    expect(m.report.skipped.some((x) => x.cue === A.STEPS.name)).toBe(false)
    expect(Object.keys(m.report.inputs)).toContain('typing:step-0')
    // What was there stands: the two ticks of the level change, Send and the keys, on the same frames at the same gains.
    expect(m.report.levelChange).toMatchObject({ presses: 2, laid: 2, gainDb: A.PRESSES.level.gainDb })
    expect(m.report.levelChange.ticks.map((k) => [k.frame, k.sample])).toEqual(pressFrames.map((f) => [f, sampleOf(f)]))
    expect(m.report.send).toMatchObject({ presses: 1, laid: 1, ownTakeLaid: 0, gainDb: A.PRESSES.send.gainDb })
    expect(m.report.typing).toMatchObject({ keys: 12, taps: 12, withoutKey: 0, keysWithoutTap: 0, largestOffsetSamples: 0, gainDb: A.TYPING.gainDb })
    // The sound. Each film's own gain is read on the first tick of the level change, which both films carry: the first
    // sample of the file times the gain of that cue and of the master. With each film divided by its own gain, the
    // opening with the ticks less the opening without them is the file from the sample of each frame, once, in both
    // channels, and nothing anywhere else.
    const tick = fileOf('step-0')
    const sent = fileOf('send-0')
    expect(tick.length).toBe(Math.round(TICK * rate))
    const opening = sampleOf(frameCount)
    const first = sampleOf(pressFrames[0]!)
    const own = (x: Mixed): number => x.audio.L[first]! / tick[0]!
    const stepOverLevel = A.lin(A.STEPS.gainDb - A.PRESSES.level.gainDb)
    const farFrom = (x: Mixed, on: number[]): number => {
      const want = new Float64Array(opening)
      for (const f of on) for (let j = 0; j < tick.length; j++) want[sampleOf(f) + j]! += stepOverLevel * tick[j]!
      const gx = own(x)
      const g0 = own(without)
      let worst = 0
      for (let i = 0; i < opening; i++) worst = Math.max(worst, Math.abs(x.audio.L[i]! / gx - without.audio.L[i]! / g0 - want[i]!), Math.abs(x.audio.R[i]! / gx - without.audio.R[i]! / g0 - want[i]!))
      return worst
    }
    const loud = stepOverLevel * Math.abs(tick[0]!)
    expect(farFrom(m, stepFrames)).toBeLessThan(1e-9)
    // The same film is far from one with a tick missing, with one laid twice, with one on another frame, with none,
    // with one more on the first frame of `opening.steps`, and from the film of decision 435, whose ticks lay on the
    // frames of `opening.steps` themselves: one on the first of them and none on `opening.lastDone`.
    for (const missing of [0, 1, 2, 3]) expect(farFrom(m, stepFrames.filter((_, i) => i !== missing)), `without tick ${missing + 1}`).toBeGreaterThan(0.99 * loud)
    for (const twice of [0, 1, 2, 3]) expect(farFrom(m, [...stepFrames, stepFrames[twice]!]), `with tick ${twice + 1} twice`).toBeGreaterThan(0.99 * loud)
    expect(farFrom(m, [steps[0]!, ...stepFrames])).toBeGreaterThan(0.99 * loud)
    expect(farFrom(m, steps)).toBeGreaterThan(0.99 * loud)
    expect(farFrom(m, stepFrames.map((f, i) => (i === 1 ? f + 1 : f)))).toBeGreaterThan(0.99 * loud)
    expect(farFrom(m, [])).toBeGreaterThan(0.99 * loud)
    expect(farFrom(without, [])).toBe(0)
    // Each tick that sounds alone is its file from the first sample of its frame times one number, the same for all,
    // in both channels: the gain of the build steps and of the master. One sample late it is another sound. Between
    // Send and the first tick, and between two ticks that sound alone, nothing sounds: so nothing lies on the first
    // frame of `opening.steps`, which lies after the end of Send and a tick's length or more before the first tick.
    const g = own(m) * stepOverLevel
    expect(Math.abs(A.db(g) - (A.STEPS.gainDb + m.report.master.gainDb))).toBeLessThan(0.002)
    for (const f of stepFrames.slice(0, 2)) {
      const from = sampleOf(f)
      let worst = 0
      let late = 0
      for (let j = 0; j < tick.length; j++) {
        worst = Math.max(worst, Math.abs(m.audio.L[from + j]! - g * tick[j]!))
        late = Math.max(late, Math.abs(m.audio.L[from + j + 1]! - g * tick[j]!))
        expect(m.audio.R[from + j]).toBe(m.audio.L[from + j])
      }
      expect(worst, `the tick on frame ${f}`).toBeLessThan(1e-12)
      expect(late, `the tick on frame ${f}, one sample late`).toBeGreaterThan(0.1 * g * Math.abs(tick[0]!))
    }
    expect(sampleOf(steps[0]!)).toBeGreaterThanOrEqual(sampleOf(60) + sent.length)
    expect(sampleOf(steps[0]!) + tick.length).toBeLessThanOrEqual(sampleOf(stepFrames[0]!))
    expect(A.peak(A.slice(m.audio, sampleOf(60) + sent.length, sampleOf(stepFrames[0]!)))).toBe(0)
    expect(A.peak(A.slice(m.audio, sampleOf(stepFrames[0]!) + tick.length, sampleOf(stepFrames[1]!)))).toBe(0)
    expect(A.peak(A.slice(m.audio, sampleOf(stepFrames[1]!) + tick.length, sampleOf(stepFrames[2]!)))).toBe(0)
    // The level (decision 437). The limiter is not at work on a tick here, so each tick's own samples in the finished
    // film are the film less the film without the ticks, each at its own gain. `truePeakDb` is the true peak of those
    // samples: one number for the four, in the riser or out of it. Where a tick sounds alone the film itself reads
    // that number over the tick's samples and the record keeps no second reading. In the riser the film reads another,
    // and the record keeps it beside the own one, with the riser's name.
    const pad = 64
    const tpOver = (a: Sound, from: number): number => A.db(A.truePeak(A.slice(a, from - pad, from + tick.length + pad)))
    const ownOnly = A.make(opening, rate)
    for (let i = 0; i < opening; i++) {
      ownOnly.L[i] = m.audio.L[i]! - (without.audio.L[i]! * own(m)) / own(without)
      ownOnly.R[i] = m.audio.R[i]! - (without.audio.R[i]! * own(m)) / own(without)
    }
    expect(bs.ticks.map((k) => k.limited)).toEqual([false, false, false, false])
    expect(new Set(bs.ticks.map((k) => k.truePeakDb)).size).toBe(1)
    for (const k of bs.ticks) {
      expect(Math.abs(k.truePeakDb - tpOver(ownOnly, k.sample)), `the own true peak of the tick on frame ${k.frame}`).toBeLessThan(0.001)
      const together = tpOver(m.audio, k.sample)
      if (k.alone) {
        expect(Math.abs(k.truePeakDb - together), `the tick on frame ${k.frame}, alone`).toBeLessThan(0.001)
        expect('togetherTruePeakDb' in k || 'with' in k, `the tick on frame ${k.frame}, alone`).toBe(false)
      } else {
        expect(Math.abs(k.togetherTruePeakDb! - together), `the tick on frame ${k.frame}, in the riser`).toBeLessThan(0.001)
        expect(Math.abs(k.togetherTruePeakDb! - k.truePeakDb), `the tick on frame ${k.frame}, in the riser`).toBeGreaterThan(A.STEPS.withinDb)
      }
    }
    // `inside` judges the own reading and no other. With the gain moved so that the own true peak is the -12 dB of the
    // rule, the four are inside, though the film reads outside the band over the two that lie in the riser. A decibel
    // further the own reading is outside the band, and so are they.
    expect(bs.inside).toBe(bs.ticks.every((k) => Math.abs(k.truePeakDb - A.STEPS.truePeakDb) <= A.STEPS.withinDb))
    const toTheRule = A.STEPS.truePeakDb - bs.ticks[0]!.truePeakDb
    const fit = mix({ gains: { [A.STEPS.name]: toTheRule } }).report.buildSteps
    for (const k of fit.ticks) expect(Math.abs(k.truePeakDb - A.STEPS.truePeakDb), `the tick on frame ${k.frame}`).toBeLessThan(0.1)
    expect(fit.ticks.filter((k) => !k.alone).length).toBe(2)
    for (const k of fit.ticks.filter((x) => !x.alone)) expect(Math.abs(k.togetherTruePeakDb! - A.STEPS.truePeakDb), `the tick on frame ${k.frame}, all together`).toBeGreaterThan(A.STEPS.withinDb)
    expect(fit.inside).toBe(true)
    const off = mix({ gains: { [A.STEPS.name]: toTheRule + 1 } }).report.buildSteps
    for (const k of off.ticks) expect(Math.abs(k.truePeakDb - A.STEPS.truePeakDb), `the tick on frame ${k.frame}`).toBeGreaterThan(A.STEPS.withinDb)
    expect(off.inside).toBe(false)
    // The count follows the cut. Three steps: two frames from the second on and the frame the last is done on, three
    // ticks. Steps and no `opening.lastDone`: the mix lays what the cut can name, the frames from the second on, and
    // the gate of the final mix refuses that film (held below, with the gate). A cut that names no step, as cut lists
    // were before decision 435, carries no tick, though it names `opening.lastDone`, and is the film without them.
    const three = mix({ cut: cutSteps(steps.slice(0, 3)) })
    expect(three.report.buildSteps).toMatchObject({ steps: 3, laid: 3 })
    expect(three.report.buildSteps.ticks.map((k) => [k.frame, k.sample])).toEqual([steps[1]!, steps[2]!, lastDone].map((f) => [f, sampleOf(f)]))
    const noLast = mix({ cut: cutSteps(steps, null) })
    expect(noLast.report.buildSteps).toMatchObject({ steps: 3, laid: 3 })
    expect(noLast.report.buildSteps.ticks.map((k) => [k.frame, k.sample])).toEqual(steps.slice(1).map((f) => [f, sampleOf(f)]))
    expect([A.stepDoneFrames({ steps, lastDone }), A.stepDoneFrames({ steps }), A.stepDoneFrames({ lastDone }), A.stepDoneFrames({ steps: [], lastDone }), A.stepDoneFrames(undefined)]).toEqual([stepFrames, steps.slice(1), [], [], []])
    const old = mix({ cut: cutSteps(null) })
    expect(old.report.buildSteps).toMatchObject({ steps: 0, laid: 0, ticks: [], inside: true })
    expect(A.encodeWav(old.audio).equals(A.encodeWav(without.audio))).toBe(true)
    // Left out by --skip they are silent and named so, and the ticks of the level change stay; a gain given under
    // their name moves them alone.
    expect(without.report.buildSteps).toMatchObject({ steps: stepFrames.length, laid: 0, ticks: [] })
    expect(without.report.skipped.find((x) => x.cue === A.STEPS.name)?.why).toContain('--skip')
    expect(without.report.levelChange.laid).toBe(2)
    const louder = mix({ gains: { [A.STEPS.name]: 2 } })
    expect(louder.report.buildSteps.gainDb).toBeCloseTo(A.STEPS.gainDb + 2, 3)
    expect(louder.report.levelChange.gainDb).toBe(A.PRESSES.level.gainDb)
    expect(louder.report.send.gainDb).toBe(A.PRESSES.send.gainDb)
    expect(louder.report.typing.gainDb).toBe(A.TYPING.gainDb)
    // Film B has no opening: it carries no tick, and it is the same film whether the cut names build steps or not.
    const b = mix({ which: 'b' })
    expect(b.report.buildSteps).toMatchObject({ steps: 0, laid: 0, ticks: [], inside: true })
    expect(A.encodeWav(b.audio).equals(A.encodeWav(mix({ which: 'b', cut: cutSteps(null) }).audio))).toBe(true)
    // Under the name of the build steps only the file of their rule may be asked for.
    expect(() => A.layKeys([{ cue: A.STEPS.name, frame: 3, at: 0.05, class: 'key', file: 'key-0' }], { fps, length: 4800, dir: typing })).toThrow('the build steps ask for the sound key-0 of class key')
  }, SLOW)

  // Order 446. A tick's own true peak is read from that tick laid by itself. Before, the ticks of the build steps were
  // read from one sound of them all, so of two ticks whose samples meet each would have read the two together as its
  // own, and neither named the other. Here one cut names two ticks one frame apart, the second beginning before the
  // first has ended, and another names two on one frame; the other ticks of each film have no tick near them. The
  // limiter is not at work on any of them, so a tick alone as the finished film carries it is its file times the gain
  // of the build steps and of the master, and each tick reads the true peak of that: one number for the four of a
  // film. A tick that lies in another names the build steps in `with` and keeps the film's reading of all together.
  it('reads each tick of the build steps by itself where two of them lie in the same samples, and names the other tick (order 446)', () => {
    const frameCount = 96
    const pressFrames = [3, 8]
    const cutWith = (steps: number[], lastDone: number): Cut => ({
      ...cutOf(),
      opening: {
        frameCount,
        seconds: frameCount / fps,
        steps,
        lastDone,
        cues: [...pressFrames.map((frame) => ({ cue: 'ui-level', frame, at: Math.round((frame / fps) * 1e4) / 1e4, class: 'step', file: 'step-0' })), ...keyCues(), { cue: 'ui-send', frame: 60, at: 1, class: 'send', file: 'send-0' }],
      },
    })
    const mix = (steps: number[], lastDone: number): Mixed => A.mixFilm({ cut: cutWith(steps, lastDone), which: 'a', candidate: 'blockout', keptDir: keysKept, mapsDir: maps })
    const tick = fileOf('step-0')
    const opening = sampleOf(frameCount)
    const pad = 64
    const tpOver = (a: Sound, from: number): number => A.db(A.truePeak(A.slice(a, from - pad, from + tick.length + pad)))
    // The film's gain on a tick of a build step, read on the first tick of the level change as the test above reads it,
    // and ticks at that gain from the first sample of each frame named, with nothing else.
    const gainOf = (x: Mixed): number => (x.audio.L[sampleOf(pressFrames[0]!)]! / tick[0]!) * A.lin(A.STEPS.gainDb - A.PRESSES.level.gainDb)
    const ticksOn = (x: Mixed, on: number[]): Sound => {
      const o = A.make(opening, rate)
      const g = gainOf(x)
      for (const f of on) {
        for (let j = 0; j < tick.length; j++) {
          o.L[sampleOf(f) + j]! += g * tick[j]!
          o.R[sampleOf(f) + j]! += g * tick[j]!
        }
      }
      return o
    }
    // A tick is longer than a frame, so ticks one frame apart meet; eight frames apart they are out of the meter's reach.
    expect(tick.length).toBeGreaterThan(sampleOf(1))
    expect(tick.length + 2 * pad).toBeLessThan(sampleOf(8))
    const held = (x: Mixed, frames: number[], meet: number[]): void => {
      const bs = x.report.buildSteps
      expect(bs.ticks.map((k) => k.frame)).toEqual(frames)
      expect(bs.ticks.map((k) => k.limited)).toEqual(frames.map(() => false))
      // Its own: the one tick at the film's gain, and one number for the four.
      for (const k of bs.ticks) expect(Math.abs(k.truePeakDb - tpOver(ticksOn(x, [k.frame]), k.sample)), `the own true peak of the tick on frame ${k.frame}`).toBeLessThan(0.001)
      expect(new Set(bs.ticks.map((k) => k.truePeakDb)).size).toBe(1)
      expect(bs.inside).toBe(Math.abs(bs.ticks[0]!.truePeakDb - A.STEPS.truePeakDb) <= A.STEPS.withinDb)
      for (const k of bs.ticks) {
        const film = tpOver(x.audio, k.sample)
        if (meet.includes(k.frame)) {
          // The other tick is named, and the reading of all together is the film's, which is the two ticks' there.
          expect(k.alone, `frame ${k.frame}`).toBe(false)
          expect(k.with, `frame ${k.frame}`).toEqual([A.STEPS.name])
          expect(Math.abs(k.togetherTruePeakDb! - film), `frame ${k.frame}`).toBeLessThan(0.001)
          expect(Math.abs(k.togetherTruePeakDb! - tpOver(ticksOn(x, frames.filter((f) => meet.includes(f))), k.sample)), `frame ${k.frame}`).toBeLessThan(0.001)
        } else {
          expect(k.alone, `frame ${k.frame}`).toBe(true)
          expect('togetherTruePeakDb' in k || 'with' in k, `frame ${k.frame}`).toBe(false)
          expect(Math.abs(k.truePeakDb - film), `frame ${k.frame}`).toBeLessThan(0.001)
        }
      }
    }
    // One frame apart: the second begins in the last samples of the first. Each names the other and reads its own.
    // Over the samples of the second the two together read another number than the tick alone, by more than the
    // record's last digit: that number was the second tick's "own" while the ticks were read from one sound of them all.
    const near = mix([64, 70, 71, 80], 88)
    held(near, [70, 71, 80, 88], [70, 71])
    const second = near.report.buildSteps.ticks[1]!
    expect(Math.abs(second.togetherTruePeakDb! - second.truePeakDb)).toBeGreaterThan(0.01)
    // On one frame: the two together read twice the one, 6.02 dB over it, and each still reads the one.
    const same = mix([64, 70, 80, 80], 88)
    held(same, [70, 80, 80, 88], [80])
    for (const k of same.report.buildSteps.ticks.slice(1, 3)) expect(Math.abs(k.togetherTruePeakDb! - k.truePeakDb - A.db(2)), `frame ${k.frame}`).toBeLessThan(0.001)
  }, SLOW)

  it('refuses a key the set does not hold, a file of another class, a key with no frame and a file at another rate', () => {
    const length = Math.round(1.5 * rate)
    const [first] = keyCues()
    expect(() => A.layKeys([{ ...first!, file: 'key-8' }], { fps, length, dir: typing })).toThrow(/intro\.typing\.files names/)
    expect(() => A.layKeys([{ ...first!, class: 'space' }], { fps, length, dir: typing })).toThrow(/intro\.typing\.files names/)
    expect(() => A.layKeys([{ ...first!, class: 'send', file: 'send-0' }], { fps, length, dir: typing })).toThrow(/intro\.typing\.files names/)
    // Ruling 335: a press that is not a key names the one file of its own press and no other, and a key never names it.
    expect(A.cueFiles('key-tap')).toEqual(names)
    expect([A.cueFiles('ui-level'), A.cueFiles('ui-send')]).toEqual([['step-0'], ['send-0']])
    expect(A.setNames()).toEqual([...names, 'step-0', 'send-0'])
    expect(() => A.layKeys([{ ...first!, cue: 'ui-level', class: 'key', file: 'key-0' }], { fps, length, dir: typing })).toThrow(/intro\.presses names step-0/)
    expect(() => A.layKeys([{ ...first!, cue: 'ui-level', class: 'send', file: 'send-0' }], { fps, length, dir: typing })).toThrow(/intro\.presses names step-0/)
    expect(() => A.layKeys([{ ...first!, cue: 'ui-send', class: 'step', file: 'step-0' }], { fps, length, dir: typing })).toThrow(/intro\.presses names send-0/)
    expect(() => A.layKeys([{ ...first!, cue: 'ui-send', class: 'step', file: 'send-0' }], { fps, length, dir: typing })).toThrow(/intro\.presses names send-0/)
    expect(() => A.layKeys([{ ...first!, frame: 12.5 }], { fps, length, dir: typing })).toThrow(/has no frame/)
    const slow = copyOf('keys-other-rate')
    fs.writeFileSync(path.join(slow, A.TYPING.dir, 'key-0.wav'), monoWav(press(0), 44100))
    expect(() => A.layKeys(keyCues(), { fps, length, dir: path.join(slow, A.TYPING.dir) })).toThrow(/never resampled/)
    expect(() => A.mixFilm({ cut: cutKeys(), which: 'a', candidate: 'blockout', keptDir: slow, mapsDir: maps })).toThrow(/never resampled/)
  })

  it('reads the loudest three seconds as a short term meter does', () => {
    // A sine of 997 Hz at full scale in both channels reads 0 LUFS on the meter of BS.1770, and -23 dB under it reads -23.
    const full = tone(997, 4, 1)
    expect(Math.abs(A.shortTermMax(full).lufs)).toBeLessThan(0.1)
    expect(Math.abs(A.shortTermMax(tone(997, 4, A.lin(-23))).lufs + 23)).toBeLessThan(0.1)
    expect(Math.abs(A.shortTermMax(full).lufs - A.loudness(full))).toBeLessThan(0.1)
    // A loud three seconds between quiet ones is found where it lies, and only the stretch asked for is read.
    const a = A.make(Math.round(10 * rate), rate)
    for (let i = 0; i < a.L.length; i++) {
      const t = i / rate
      const v = (t >= 4 && t < 7 ? A.lin(-20) : A.lin(-40)) * Math.sin(2 * Math.PI * 997 * t)
      a.L[i] = v
      a.R[i] = v
    }
    const loud = A.shortTermMax(a)
    expect(Math.abs(loud.lufs + 20)).toBeLessThan(0.1)
    expect(Math.abs(loud.from! / rate - 4)).toBeLessThanOrEqual(A.TYPING.hopSeconds)
    expect(Math.abs(A.shortTermMax(a, 0, Math.round(3.5 * rate)).lufs + 40)).toBeLessThan(0.1)
    // A stretch shorter than the window is read as one window that ends where the stretch ends: half the window full,
    // half empty, is 3 dB under the tone.
    const half = A.shortTermMax(tone(997, 1.5, A.lin(-20)))
    expect(Math.abs(half.lufs + 23)).toBeLessThan(0.15)
    expect(A.shortTermMax(A.make(Math.round(4 * rate), rate)).lufs).toBe(-Infinity)
  })

  it('keeps the set out of the pack of the app', () => {
    // The pack takes the kept sounds that have a record. Two of them get one here; the set lies in its folder beside them.
    const pack = copyOf('keys-pack')
    for (const id of ['lift', 'glass-clink']) fs.writeFileSync(path.join(pack, `${id}.json`), JSON.stringify({ id, class: A.classOf(id) }))
    // Ruling 335: the folder holds the tick and the Send of the set beside the keys, twelve files, and none is packed.
    expect(fs.readdirSync(path.join(pack, A.TYPING.dir)).sort()).toEqual(A.setNames().map((n) => `${n}.wav`).sort())
    const plan = A.planPack({ keptDir: pack, mapsDir: maps, laidDir: path.join(dir, 'nothing-laid') })
    const packed = Object.keys(plan.sprite.entries)
    expect(packed.sort()).toEqual(['glass-clink', 'lift'])
    for (const n of [...A.setNames(), 'key-tap', 'ui-level', 'typing']) expect(packed).not.toContain(n)
    expect(plan.loops.map((l) => l.id)).toEqual([])
    expect(plan.laid).toEqual([])
  })

  // The record of the set is tracked; its files are not (every wav under audio/ is git-ignored). Where the files are in
  // the workspace they are the bytes the record names.
  it('records the twelve files of the set: name, class, bytes, sha256, and no credit of this project', () => {
    type SetFile = { name: string; class: string; use: string; cue: string; bytes: number; sha256: string; sampleRate: number; channels: number; bits: number; samples: number; prompt: string; sourceLine: number }
    const set = A.readJson(path.join(A.KEPT, A.TYPING.dir, 'set.json')) as { decision: number; ruling: number; source: { commit: string; folder: string }; credits: { spentInThisProject: number }; files: SetFile[] }
    expect(set.decision).toBe(330)
    expect(set.ruling).toBe(335)
    expect(set.credits.spentInThisProject).toBe(0)
    expect(set.source.commit).toMatch(/^[0-9a-f]{40}$/)
    expect(set.files.map((f) => f.name)).toEqual([...names, 'send-0', 'step-0'].map((n) => `${n}.wav`))
    // Ruling 335: all twelve are laid (ten were, with two carried), each on its cue: the keys, Send, the level change.
    // Decision 435: step-0 is laid in two places and its use names both, so its use is that sentence where it was the
    // one word; the other eleven say the word as they did. Each of the twelve is held to its exact text. Decision 437:
    // the sentence names the frames on which the steps tick off, where it named the frames of opening.steps.
    const stepUse = 'laid: on each of the two presses of the level change (cue ui-level, ruling 335) and for each of the four build steps on the frame on which the step ticks off (the frames of opening.steps in cut/CUTLIST.json from the second on, then opening.lastDone; decisions 435 and 437)'
    expect(set.files.map((f) => [f.name, f.use])).toEqual(set.files.map((f) => [f.name, f.name === 'step-0.wav' ? stepUse : 'laid']))
    expect(set.files.map((f) => f.cue)).toEqual([...names.map(() => 'key-tap'), 'ui-send', 'ui-level'])
    expect(set.files.map((f) => f.name.replace(/\.wav$/, '')).sort()).toEqual(A.setNames().sort())
    for (const f of set.files) expect(A.cueFiles(f.cue), f.name).toContain(f.name.replace(/\.wav$/, ''))
    expect(A.cueFiles(A.STEPS.name)).toEqual(['step-0'])
    // The twelve files as they came, byte for byte: the record names these bytes and these sha256 and no others.
    const came: [string, number, string][] = [
      ['key-0.wav', 10666, 'f6a48e630da7581a4ad5add806ac60b9c29a4a2d8cacfae9826d926232c28c69'],
      ['key-1.wav', 13484, '740862d612ece1f31d7c415d46d3d41b495ffc24c33342eb1d1d96dd940ef55d'],
      ['key-2.wav', 13484, '9ea21aac9b845e09889c6fa73e2e58ca97cddce75848ad7cd277f4f2fe17d14c'],
      ['key-3.wav', 13484, '25ca6465e9396b09f2192d1be67a810e04c08db14decb959b88f77f0d2cdd4c3'],
      ['key-4.wav', 13484, '5ac84cb48854ab231da1fa310380058dde4e91a74e45ea9160abac8301a63538'],
      ['key-5.wav', 13484, 'a8d2d3d87f19e7a0671b0350343efa985b5325c6af525b1a906119961ea57619'],
      ['key-6.wav', 13484, '7380ba77f7bab4b0777eb3d0d2b2449c97df635ab6c7040c3060d22193fa3909'],
      ['key-7.wav', 13484, '856689c2b410ca98ebeb78ca95e6fdd1300e393bb629e6658fa16808c32bc112'],
      ['space-0.wav', 17324, 'e107f52a654d47632fd409f21753395c593d0dcf101b508e29365eced315889a'],
      ['space-1.wav', 17324, '05b37f49c89a4273e85959b35b4393f7a3d865dcb43e5761f277ac4de0f76b0a'],
      ['send-0.wav', 25004, '0ad9a092db3681b605c4cc67c80fe12cc79ca101c651e8cbe73860fd5fe5443a'],
      ['step-0.wav', 8684, '2b01b940b141de9e1997dd02c999fe13e3b6c594749e151c52128b0554d1b647'],
    ]
    expect(set.files.map((f) => [f.name, f.bytes, f.sha256])).toEqual(came)
    for (const f of set.files) {
      expect(f.name.startsWith(`${f.class}-`)).toBe(true)
      expect([f.sampleRate, f.channels, f.bits]).toEqual([rate, 1, 16])
      expect(f.bytes).toBe(44 + 2 * f.samples)
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(f.prompt.length).toBeGreaterThan(20)
      expect(f.sourceLine).toBeGreaterThanOrEqual(89)
      expect(f.sourceLine).toBeLessThanOrEqual(100)
      const file = path.join(A.KEPT, A.TYPING.dir, f.name)
      if (!fs.existsSync(file)) continue
      const bytes = fs.readFileSync(file)
      expect(bytes.length).toBe(f.bytes)
      expect(A.sha256(bytes)).toBe(f.sha256)
    }
    // No take of the ledger is one of these files, so the sum of credits of this project does not hold them.
    const ledger = A.readJson('audio/RECORDS.json') as { takes: { cue: string; sha256: string }[]; typing?: { files: number; creditsSpentInThisProject: number } }
    expect(ledger.takes.some((t) => set.files.some((f) => f.sha256 === t.sha256))).toBe(false)
    expect(ledger.typing).toMatchObject({ files: 12, laid: 12, carried: 0, creditsSpentInThisProject: 0 })
    // The film's own Send leaves the mix as the presses of decision 141 did: its record stays in the ledger.
    const own = (A.readJson('audio/RECORDS.json') as { kept: { cue: string; file: string; sha256: string }[] }).kept.find((k) => k.cue === 'ui-send')
    expect(own).toMatchObject({ cue: 'ui-send', file: 'audio/kept/ui-send.wav' })
    expect(own!.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(set.files.some((f) => f.sha256 === own!.sha256)).toBe(false)
  })

  // The level of decision 330 in the finished film A itself. The wav is git-ignored, so this runs where the film has been
  // mixed: only when audio/final/film-a.wav is the file its tracked record names. Run npm run mix -- --final first.
  const finalWav = path.join('audio', 'final', 'film-a.wav')
  const finalRecord = path.join('audio', 'final', 'film-a.json')
  const finalIsHere = fs.existsSync(finalWav) && fs.existsSync(finalRecord) && fs.existsSync('cut/CUTLIST.json') && A.sha256(fs.readFileSync(finalWav)) === (A.readJson(finalRecord) as { sha256: string }).sha256
  it.skipIf(!finalIsHere)('holds the level of the typing in audio/final/film-a.wav itself when the mixed film is in the workspace', () => {
    const cut = A.readJson('cut/CUTLIST.json') as { fps: number; opening: { cues: KeyCue[] } }
    const record = A.readJson(finalRecord) as { typing: Mixed['report']['typing']; levelChange: LevelChange; send: SendReport; master: { gainDb: number }; inputs: Record<string, string> }
    const set = A.readJson(path.join(A.KEPT, A.TYPING.dir, 'set.json')) as { files: { name: string; samples: number }[] }
    const film = A.parseWav(fs.readFileSync(finalWav))
    expect(film.rate).toBe(rate)
    const keys = cut.opening.cues.filter((c) => c.cue === 'key-tap')
    expect(keys.length).toBeGreaterThan(0)
    const laid = keys.map((k, index) => ({ index, cue: k.cue, frame: k.frame, sample: (k.frame * rate) / cut.fps, class: k.class, file: k.file, samples: set.files.find((f) => f.name === `${k.file}.wav`)!.samples }))
    expect(laid.every((k) => Number.isInteger(k.sample))).toBe(true)
    const send = cut.opening.cues.find((c) => c.cue === 'ui-send')!
    const sendFrom = Math.round(send.at * rate)
    const level = A.typingLevel(film, laid, [{ cue: 'ui-send', from: sendFrom, to: sendFrom + set.files.find((f) => f.name === `${send.file}.wav`)!.samples }])!
    // The loudest three seconds of the typing at -30 LUFS short term within 1.5, and no key's true peak over -14 dBTP.
    expect(Math.abs(level.shortTermLufs - A.TYPING.shortTermLufs)).toBeLessThanOrEqual(A.TYPING.withinLu)
    expect(level.truePeakDb).toBeLessThanOrEqual(A.TYPING.maxTruePeakDb)
    expect(level.inside).toBe(true)
    // Mono: the two channels of the stretch are one. Send does not lie under the loudest key.
    expect(level.leftOverRightDb).toBe(0)
    for (let i = laid[0]!.sample; i < laid[laid.length - 1]!.sample; i += 7) expect(film.R[i]).toBe(film.L[i])
    expect(level.send!.truePeakDb).toBeGreaterThanOrEqual(level.truePeakDb)
    // Nothing sounds before the first cue of the opening (ruling 335: that is the first tick of the level change, where
    // it was the first key). Decision 333, the limit is 0 samples: where the files of the set are in the workspace, the
    // film from its first key on is their sum from the samples of the frames of the cut list, times one number, to
    // within the steps of its 24 bits, and with one key a sample late it is not.
    const firstCue = Math.min(...cut.opening.cues.map((c) => (c.frame * rate) / cut.fps))
    expect(A.peak(A.slice(film, 0, firstCue))).toBe(0)
    const start = laid[0]!.sample
    const end = Math.round(level.to * rate)
    if (laid.every((k) => fs.existsSync(path.join(A.KEPT, A.TYPING.dir, `${k.file}.wav`)))) {
      const sum = (late = -1): Float64Array => {
        const out = new Float64Array(end)
        for (const [i, k] of laid.entries()) {
          const x = A.parseWav(fs.readFileSync(path.join(A.KEPT, A.TYPING.dir, `${k.file}.wav`))).L
          const from = k.sample + (i === late ? 1 : 0)
          for (let j = 0; j < x.length && from + j < end; j++) out[from + j]! += x[j]!
        }
        return out
      }
      const far = (b: Float64Array, gain: number): number => {
        let worst = 0
        for (let i = start; i < end; i++) worst = Math.max(worst, Math.abs(film.L[i]! - gain * b[i]!))
        return worst
      }
      const laidAs = sum()
      let fit = 0
      let power = 0
      for (let i = start; i < end; i++) {
        fit += film.L[i]! * laidAs[i]!
        power += laidAs[i]! * laidAs[i]!
      }
      const gain = fit / power
      expect(Math.abs(A.db(gain) - record.typing.gainDb - record.master.gainDb)).toBeLessThan(0.002)
      expect(far(laidAs, gain)).toBeLessThan(2 / 8388608)
      for (const late of [0, laid.length >> 1, laid.length - 1]) expect(far(sum(late), gain)).toBeGreaterThan(1e-5)
    }
    // Ruling 335, read in the file itself. A tick on each of the two presses of the level change: the true peak of each
    // at -12.0 dBTP within 0.5. Send is the Send of the set: its loudest 400 ms, moved in steps of 50 ms with the
    // BS.1770 weighting, at -32.0 LUFS within 1.0, and its true peak under -6 dBTP. The film's own Send is laid 0 times.
    const ticks = cut.opening.cues.filter((c) => c.cue === A.PRESSES.level.cue)
    expect(ticks.map((c) => [c.class, c.file])).toEqual([['step', 'step-0'], ['step', 'step-0']])
    expect([send.class, send.file]).toEqual(['send', 'send-0'])
    const samplesOf = (name: string): number => set.files.find((f) => f.name === `${name}.wav`)!.samples
    const pad = 64
    for (const [i, c] of ticks.entries()) {
      const from = (c.frame * rate) / cut.fps
      expect(Number.isInteger(from)).toBe(true)
      const tp = A.db(A.truePeak(A.slice(film, from - pad, from + samplesOf(c.file) + pad)))
      expect(Math.abs(tp - A.PRESSES.level.truePeakDb), `the tick on frame ${c.frame}`).toBeLessThanOrEqual(A.PRESSES.level.withinDb)
      expect(record.levelChange.ticks[i]).toMatchObject({ frame: c.frame, sample: from, file: c.file })
      expect(Math.abs(record.levelChange.ticks[i]!.truePeakDb - tp)).toBeLessThan(0.01)
    }
    expect(record.levelChange).toMatchObject({ presses: 2, laid: 2, gainDb: A.PRESSES.level.gainDb, inside: true })
    const sendAt = (send.frame * rate) / cut.fps
    const win = Math.round(A.PRESSES.send.windowSeconds * rate)
    const hop = Math.round(A.PRESSES.send.hopSeconds * rate)
    const loudest = A.shortTermMax(film, Math.floor((sendAt - win) / hop) * hop, sendAt + samplesOf(send.file) + win, A.PRESSES.send.windowSeconds, A.PRESSES.send.hopSeconds)
    expect(Math.abs(loudest.lufs - A.PRESSES.send.lufs)).toBeLessThanOrEqual(A.PRESSES.send.withinLu)
    const sendPeak = A.db(A.truePeak(A.slice(film, sendAt - pad, sendAt + samplesOf(send.file) + pad)))
    expect(sendPeak).toBeLessThan(A.PRESSES.send.maxTruePeakDb)
    expect(record.send).toMatchObject({ presses: 1, laid: 1, ownTakeLaid: 0, gainDb: A.PRESSES.send.gainDb, inside: true })
    expect(record.send.sends[0]).toMatchObject({ frame: send.frame, sample: sendAt, file: send.file, alone: true })
    expect(Math.abs(record.send.sends[0]!.loudestLufs - loudest.lufs)).toBeLessThan(0.01)
    expect(Math.abs(record.send.sends[0]!.truePeakDb - sendPeak)).toBeLessThan(0.01)
    // The own Send is not among the files the film was made from; the two files of the set are.
    expect(Object.keys(record.inputs)).not.toContain('ui-send')
    expect(Object.keys(record.inputs)).toEqual(expect.arrayContaining(['typing:step-0', 'typing:send-0']))
    // Where the files are in the workspace, each tick and Send is its file from the sample of its press frame, times
    // the one gain of its cue and the master's, in both channels, to within the steps of the file's 24 bits.
    for (const c of [...ticks, send]) {
      const file = path.join(A.KEPT, A.TYPING.dir, `${c.file}.wav`)
      if (!fs.existsSync(file)) continue
      const x = A.parseWav(fs.readFileSync(file)).L
      const from = (c.frame * rate) / cut.fps
      let fit = 0
      let power = 0
      for (let j = 0; j < x.length; j++) {
        fit += film.L[from + j]! * x[j]!
        power += x[j]! * x[j]!
      }
      const gain = fit / power
      const asked = (c.cue === A.PRESSES.level.cue ? record.levelChange.gainDb : record.send.gainDb) + record.master.gainDb
      expect(Math.abs(A.db(gain) - asked), `${c.cue} on frame ${c.frame}`).toBeLessThan(0.002)
      let worst = 0
      let late = 0
      for (let j = 0; j < x.length; j++) {
        worst = Math.max(worst, Math.abs(film.L[from + j]! - gain * x[j]!))
        late = Math.max(late, Math.abs(film.L[from + j + 1]! - gain * x[j]!))
        expect(film.R[from + j]).toBe(film.L[from + j])
      }
      expect(worst, `${c.cue} on frame ${c.frame}`).toBeLessThan(2 / 8388608)
      expect(late, `${c.cue} on frame ${c.frame}, one sample late`).toBeGreaterThan(1e-5)
    }
    // The tracked record says what the file holds.
    expect(record.typing.taps).toBe(keys.length)
    expect(Math.abs(record.typing.level!.shortTermLufs - level.shortTermLufs)).toBeLessThan(0.01)
    expect(Math.abs(record.typing.level!.truePeakDb - level.truePeakDb)).toBeLessThan(0.01)
    expect(record.typing.level!.peakKey).toEqual(level.peakKey)
  }, SLOW)

  // Decisions 435 and 437, read in the file itself. A tick on each frame on which a step ticks off in the cut and on no
  // other: the frames of `opening.steps` from the second on, then `opening.lastDone`. From the end of Send to the
  // riser nothing sounds but the ticks that lie there, so nothing lies on the first frame of `opening.steps`. Each
  // tick is held by its own true peak, -12.0 dBTP within 0.5, the band of the level change's ticks; over a tick that
  // sounds alone the film itself reads that number, and over one that lies in the riser the film reads what the record
  // keeps as the reading of all together. Where the file of the set is in the workspace: each tick that sounds alone
  // is that file from the first sample of its frame times the one gain of the build steps and the master's; the own
  // true peak the record names for every tick is the true peak of the file at that gain; and each tick that lies in
  // the riser is found there by its sample to sample steps, which the low riser hardly has: they fit the file at the
  // gain of the others, and with the file taken away at that gain hardly a step is left. So that tick too lies once,
  // at the gain of the others. Film B's record names none.
  it.skipIf(!finalIsHere)('holds a tick on each frame on which a step ticks off in audio/final/film-a.wav itself, each inside its band by its own true peak, and none in film B (decisions 435 and 437)', () => {
    const cut = A.readJson('cut/CUTLIST.json') as { fps: number; opening: { steps: number[]; lastDone: number; cues: KeyCue[] } }
    const record = A.readJson(finalRecord) as { buildSteps: BuildSteps; levelChange: LevelChange; master: { gainDb: number } }
    const set = A.readJson(path.join(A.KEPT, A.TYPING.dir, 'set.json')) as { files: { name: string; samples: number }[] }
    const film = A.parseWav(fs.readFileSync(finalWav))
    const steps = cut.opening.steps
    expect(steps.length).toBe((loadConfig() as { intro: { steps: string[] } }).intro.steps.length)
    expect(steps.length).toBeGreaterThan(0)
    // The frames on which a step ticks off, by the form the picture reads them by (src/film/openingPack.ts).
    const done = [...steps.slice(1), cut.opening.lastDone]
    expect(done).not.toContain(steps[0])
    const n = set.files.find((f) => f.name === `${A.STEPS.file}.wav`)!.samples
    const riser = cut.opening.cues.find((c) => c.cue === 'riser')!
    const send = cut.opening.cues.find((c) => c.cue === 'ui-send')!
    const riserAt = Math.round(riser.at * rate)
    const bs = record.buildSteps
    expect(bs).toMatchObject({ frames: A.STEPS.frames, steps: done.length, laid: done.length, gainDb: A.STEPS.gainDb, wanted: { truePeakDb: A.STEPS.truePeakDb, withinDb: A.STEPS.withinDb }, inside: true })
    expect(bs.ticks.length).toBe(done.length)
    expect(bs.ticks.map((t) => [t.frame, t.sample, t.file])).toEqual(done.map((f) => [f, (f * rate) / cut.fps, A.STEPS.file]))
    expect(bs.ticks.filter((t) => t.frame === cut.opening.lastDone).length).toBe(1)
    expect(bs.ticks.some((t) => t.frame === steps[0])).toBe(false)
    // The gain is the one of the level change's ticks, which are the same file: the two read alike in the film.
    expect(bs.gainDb).toBe(record.levelChange.gainDb)
    const pad = 64
    for (const [i, f] of done.entries()) {
      const from = (f * rate) / cut.fps
      expect(Number.isInteger(from)).toBe(true)
      const t = bs.ticks[i]!
      // The own true peak is inside the band, for every tick.
      expect(Math.abs(t.truePeakDb - A.STEPS.truePeakDb), `the tick on frame ${f}`).toBeLessThanOrEqual(A.STEPS.withinDb)
      // A tick is named alone where no other sound lies in its samples: every one that ends before the riser begins.
      expect(t.alone, `the tick on frame ${f}`).toBe(from + n <= riserAt)
      // What the film itself reads over the tick's samples: the own true peak where the tick sounds alone, and what
      // the record keeps as the reading of all together where it lies in the riser.
      const tp = A.db(A.truePeak(A.slice(film, from - pad, from + n + pad)))
      if (t.alone) {
        expect(Math.abs(t.truePeakDb - tp), `the record of the tick on frame ${f}`).toBeLessThan(0.01)
        expect('with' in t || 'togetherTruePeakDb' in t, `the record of the tick on frame ${f}`).toBe(false)
      } else {
        expect(t.with, `the record of the tick on frame ${f}`).toEqual(['riser'])
        expect(Math.abs(t.togetherTruePeakDb! - tp), `the record of the tick on frame ${f}, all together`).toBeLessThan(0.01)
      }
    }
    expect(bs.ticks.filter((t) => t.alone).length).toBeGreaterThan(0)
    expect(bs.ticks.filter((t) => !t.alone).length).toBeGreaterThan(0)
    expect(bs.ticks.find((t) => t.frame === cut.opening.lastDone)!.alone).toBe(false)
    // From the end of Send to the riser nothing sounds but the ticks: no tick lies on another frame there, and none
    // on the first frame of `opening.steps`, which lies in that stretch before the first tick.
    let last = (send.frame * rate) / cut.fps + set.files.find((f) => f.name === `${send.file}.wav`)!.samples
    expect((steps[0]! * rate) / cut.fps).toBeGreaterThanOrEqual(last)
    expect((steps[0]! * rate) / cut.fps + n).toBeLessThanOrEqual(bs.ticks[0]!.sample)
    for (const t of bs.ticks.filter((k) => k.alone)) {
      expect(t.sample).toBeGreaterThanOrEqual(last)
      expect(A.peak(A.slice(film, last, t.sample)), `before the tick on frame ${t.frame}`).toBe(0)
      expect(A.peak(A.slice(film, t.sample, t.sample + n)), `the tick on frame ${t.frame}`).toBeGreaterThan(0)
      last = t.sample + n
    }
    expect(A.peak(A.slice(film, last, riserAt))).toBe(0)
    const file = path.join(A.KEPT, A.TYPING.dir, `${A.STEPS.file}.wav`)
    if (fs.existsSync(file)) {
      const x = A.parseWav(fs.readFileSync(file)).L
      expect(x.length).toBe(n)
      let one = 0
      for (const t of bs.ticks.filter((k) => k.alone)) {
        let fit = 0
        let power = 0
        for (let j = 0; j < n; j++) {
          fit += film.L[t.sample + j]! * x[j]!
          power += x[j]! * x[j]!
        }
        const gain = fit / power
        one = gain
        expect(Math.abs(A.db(gain) - (bs.gainDb + record.master.gainDb)), `the tick on frame ${t.frame}`).toBeLessThan(0.002)
        let worst = 0
        let late = 0
        for (let j = 0; j < n; j++) {
          worst = Math.max(worst, Math.abs(film.L[t.sample + j]! - gain * x[j]!))
          late = Math.max(late, Math.abs(film.L[t.sample + j + 1]! - gain * x[j]!))
          expect(film.R[t.sample + j]).toBe(film.L[t.sample + j])
        }
        expect(worst, `the tick on frame ${t.frame}`).toBeLessThan(2 / 8388608)
        expect(late, `the tick on frame ${t.frame}, one sample late`).toBeGreaterThan(1e-5)
      }
      // The own true peak of the record, for every tick: the true peak of the file at the gain the ticks that sound
      // alone are laid at.
      const alone = A.make(n + 2 * pad, rate)
      for (let j = 0; j < n; j++) alone.L[pad + j] = alone.R[pad + j] = one * x[j]!
      const ownPeak = A.db(A.truePeak(alone))
      expect(Math.abs(ownPeak - A.STEPS.truePeakDb)).toBeLessThanOrEqual(A.STEPS.withinDb)
      for (const t of bs.ticks) expect(Math.abs(t.truePeakDb - ownPeak), `the own true peak of the tick on frame ${t.frame}`).toBeLessThan(0.002)
      // A tick that lies in the riser, by the steps from one sample to the next, which a tick has and the low riser
      // hardly has. The film's steps over the tick's samples fit the file's at the gain of the others, within 0.01 dB.
      // With the file taken away at that gain the largest step left is 30 dB or more under the file's own largest. With
      // the tick missing or laid twice the fit is off by the whole tick, and a step as large as the file's is left.
      const step = (a: Float64Array, j: number): number => a[j + 1]! - a[j]!
      let fileStep = 0
      for (let j = 0; j < n - 1; j++) fileStep = Math.max(fileStep, Math.abs(one * step(x, j)))
      for (const t of bs.ticks.filter((k) => !k.alone)) {
        for (const side of [film.L, film.R]) {
          const at = side.subarray(t.sample, t.sample + n)
          let fit = 0
          let power = 0
          let left = 0
          let leftWithout = 0
          let leftTwice = 0
          for (let j = 0; j < n - 1; j++) {
            fit += step(at, j) * step(x, j)
            power += step(x, j) * step(x, j)
            left = Math.max(left, Math.abs(step(at, j) - one * step(x, j)))
            leftWithout = Math.max(leftWithout, Math.abs(step(at, j)))
            leftTwice = Math.max(leftTwice, Math.abs(step(at, j) - 2 * one * step(x, j)))
          }
          expect(Math.abs(A.db(fit / power) - A.db(one)), `the gain of the tick on frame ${t.frame}`).toBeLessThan(0.01)
          expect(A.db(left), `under the tick on frame ${t.frame}`).toBeLessThan(A.db(fileStep) - 30)
          expect(A.db(leftWithout), `the tick on frame ${t.frame} left in`).toBeGreaterThan(A.db(fileStep) - 1)
          expect(A.db(leftTwice), `the tick on frame ${t.frame} taken away twice`).toBeGreaterThan(A.db(fileStep) - 1)
        }
      }
    }
    // Film B has no opening, and its record names no tick.
    const b = A.readJson(path.join('audio', 'final', 'film-b.json')) as { buildSteps: BuildSteps }
    expect(b.buildSteps).toMatchObject({ steps: 0, laid: 0, ticks: [], inside: true })
  }, SLOW)

  // Order 352, M3 and M2 c. The final mix writes beside its files and moves them into place only when its gate has
  // passed: the twelve carried files are the bytes their record names; every key of the prompt, the two ticks and Send
  // are placed on the frames the cut names; the film's own Send take is not loaded; and the three level checks of film
  // A are inside the meters' own limits. A refusal leaves the old final files, their records and the ledger byte for
  // byte. The stand-in: the sounds of this file with a record of the set, the opening of the tracked cut (its frames
  // and its file names) over the short body of this file, and old final files planted in the folder.
  // Decisions 435 and 437 add one thing the gate holds: a tick of a build step on each frame on which a step ticks off
  // in the cut (`opening.steps` from the second on, then `opening.lastDone`) and on no other, once each, from the file
  // of the build steps, and each inside its limit by its own true peak.
  describe('the gate of the final mix (order 352)', () => {
    type Film = { record: Mixed['report'] & { sha256: string; file: string }; lines: string[]; drops: string[]; ledger: [string, { sha256: string }] }
    type FinalArgs = { cut: Cut; cutFile: string; candidate: string; dir: string; keptDir: string; mapsDir: string; ledgerFile: string; gains?: Record<string, number>; skip?: string[]; measure: (file: string) => { lufs: number; lra: number; truePeakDb: number } }
    const F = finalmixLib as unknown as {
      Refusal: new (m: string) => Error
      besideOf(f: string): string
      carriedProblem(o: { keptDir: string }): string | null
      gateProblem(report: Mixed['report'], cut: Cut): string | null
      stepsProblem(report: Mixed['report'], cut: Cut): string | null
      finalMix(o: FinalArgs): Film[]
    }
    const C = cutcheckLib as unknown as { openingDifference(fresh: Record<string, unknown>[], saved: Record<string, unknown>[]): string | null }
    const realCut = A.readJson('cut/CUTLIST.json') as { opening: { frameCount: number; seconds: number; steps: number[]; lastDone: number; cues: (KeyCue & Record<string, unknown>)[] } }
    const prompt = (loadConfig() as { intro: { prompt: string } }).intro.prompt
    const gateCut = (): Cut => ({ ...cutOf(), opening: JSON.parse(JSON.stringify(realCut.opening)) as Cut })
    const measure = (): { lufs: number; lra: number; truePeakDb: number } => ({ lufs: -16, lra: 5, truePeakDb: -1 })
    const OLD: Record<string, string> = { 'film-a.wav': 'the old film A', 'film-a.json': '{ "old": "a" }\n', 'film-b.wav': 'the old film B', 'film-b.json': '{ "old": "b" }\n', 'music.wav': 'the old music alone' }
    const OLD_LEDGER = '{\n  "version": 1,\n  "takes": [],\n  "kept": [],\n  "pack": null,\n  "mixes": { "audio/final/film-a.wav": { "sha256": "old" } }\n}\n'
    let gains: Record<string, number> = {}
    let setKept = ''
    let n = 0
    // A stand-in of the workspace with the old final files in it. `change` is given the folder of the kept sounds.
    const standIn = (change: (keptDir: string) => void = () => {}): FinalArgs & { root: string } => {
      const root = path.join(dir, `final-${n++}`)
      const keptDir = path.join(root, 'audio', 'kept')
      fs.mkdirSync(path.join(keptDir, A.TYPING.dir), { recursive: true })
      for (const f of fs.readdirSync(setKept)) if (fs.statSync(path.join(setKept, f)).isFile()) fs.copyFileSync(path.join(setKept, f), path.join(keptDir, f))
      for (const f of fs.readdirSync(path.join(setKept, A.TYPING.dir))) fs.copyFileSync(path.join(setKept, A.TYPING.dir, f), path.join(keptDir, A.TYPING.dir, f))
      change(keptDir)
      const final = path.join(root, 'audio', 'final')
      fs.mkdirSync(final, { recursive: true })
      for (const [name, text] of Object.entries(OLD)) fs.writeFileSync(path.join(final, name), text)
      fs.writeFileSync(path.join(root, 'audio', 'RECORDS.json'), OLD_LEDGER)
      fs.mkdirSync(path.join(root, 'cut'), { recursive: true })
      fs.writeFileSync(path.join(root, 'cut', 'CUTLIST.json'), JSON.stringify(gateCut()))
      return { root, cut: gateCut(), cutFile: path.join(root, 'cut', 'CUTLIST.json'), candidate: 'blockout', dir: final, keptDir, mapsDir: maps, ledgerFile: path.join(root, 'audio', 'RECORDS.json'), gains, measure }
    }
    // After a refusal: every old file as it was, the ledger as it was, and nothing left beside them.
    const untouched = (s: { root: string; dir: string; ledgerFile: string }): void => {
      expect(fs.readdirSync(s.dir).sort()).toEqual(Object.keys(OLD).sort())
      for (const [name, text] of Object.entries(OLD)) expect(fs.readFileSync(path.join(s.dir, name), 'utf8'), name).toBe(text)
      expect(fs.readFileSync(s.ledgerFile, 'utf8')).toBe(OLD_LEDGER)
    }
    const refused = (s: FinalArgs): string => {
      try {
        F.finalMix(s)
      } catch (e) {
        expect(e).toBeInstanceOf(F.Refusal)
        return (e as Error).message
      }
      return 'the final mix was not refused'
    }

    beforeAll(() => {
      // The record of the set, as audio/kept/typing/set.json names it: each file and its sha256.
      setKept = copyOf('gate-kept')
      const record = { files: A.setNames().map((name) => ({ name: `${name}.wav`, sha256: A.sha256(fs.readFileSync(path.join(setKept, A.TYPING.dir, `${name}.wav`))) })) }
      fs.writeFileSync(path.join(setKept, A.TYPING.dir, 'set.json'), JSON.stringify(record))
      // The sounds of this file are not the carried ones, so their gains are found here as those were found in the
      // film: each cue is moved by what its own meter reads off its own target, until all three read inside. Decision
      // 435: so are the ticks of the build steps, a fourth, by the middle of what the four read.
      gains = {}
      for (let pass = 0; pass < 8; pass++) {
        const r = A.mixFilm({ cut: gateCut(), which: 'a', candidate: 'blockout', keptDir: setKept, mapsDir: maps, gains }).report
        if (r.typing.level!.inside && r.levelChange.inside && r.buildSteps.inside && r.send.inside) break
        const stepPeaks = r.buildSteps.ticks.map((t) => t.truePeakDb)
        gains = {
          'key-tap': (gains['key-tap'] ?? 0) + A.TYPING.shortTermLufs - r.typing.level!.shortTermLufs,
          'ui-level': (gains['ui-level'] ?? 0) + A.PRESSES.level.truePeakDb - Math.max(...r.levelChange.ticks.map((t) => t.truePeakDb)),
          'ui-send': (gains['ui-send'] ?? 0) + A.PRESSES.send.lufs - r.send.sends[0]!.loudestLufs,
          [A.STEPS.name]: (gains[A.STEPS.name] ?? 0) + A.STEPS.truePeakDb - (Math.max(...stepPeaks) + Math.min(...stepPeaks)) / 2,
        }
      }
    }, SLOW)

    it('passes a film whose carried files, placed events and levels are right, and only then replaces the final files', () => {
      const s = standIn()
      expect(F.carriedProblem({ keptDir: s.keptDir })).toBeNull()
      const films = F.finalMix(s)
      expect(films.map((f) => f.record.file)).toEqual(['film-b.wav', 'film-a.wav'])
      const a = films[1]!.record
      expect(F.gateProblem(a, s.cut)).toBeNull()
      expect(a.placed.filter((p) => p.cue === 'key-tap').length).toBe(prompt.length)
      expect(a.placed.filter((p) => p.cue === 'ui-level').length).toBe(2)
      expect(a.placed.filter((p) => p.cue === 'ui-send' && p.file === 'send-0').length).toBe(1)
      expect([a.typing.level!.inside, a.levelChange.inside, a.send.inside, a.send.ownTakeLaid]).toEqual([true, true, true, 0])
      // Decisions 435 and 437: a tick of a build step on each frame on which a step ticks off in the cut, and each
      // inside its limit.
      const doneFrames = [...realCut.opening.steps.slice(1), realCut.opening.lastDone]
      expect(F.stepsProblem(a, s.cut)).toBeNull()
      expect(a.buildSteps).toMatchObject({ frames: A.STEPS.frames, steps: doneFrames.length, laid: doneFrames.length, inside: true })
      expect(a.buildSteps.ticks.map((t) => [t.frame, t.file])).toEqual(doneFrames.map((f) => [f, A.STEPS.file]))
      expect(films[0]!.record.buildSteps).toMatchObject({ steps: 0, laid: 0, ticks: [], inside: true })
      // The new files are in place, each the bytes its record names; the blockout has no music, so the old stem went.
      for (const f of films) expect(A.sha256(fs.readFileSync(path.join(s.dir, f.record.file)))).toBe(f.record.sha256)
      expect(fs.readdirSync(s.dir).sort()).toEqual(['film-a.json', 'film-a.wav', 'film-b.json', 'film-b.wav'])
      expect((JSON.parse(fs.readFileSync(path.join(s.dir, 'film-a.json'), 'utf8')) as { sha256: string }).sha256).toBe(a.sha256)
      const ledger = JSON.parse(fs.readFileSync(s.ledgerFile, 'utf8')) as { mixes: Record<string, { sha256: string }> }
      expect(Object.values(ledger.mixes).map((m) => m.sha256)).toEqual(expect.arrayContaining([a.sha256, films[0]!.record.sha256]))
    }, SLOW)

    it('refuses a carried file that is missing, before a sound is read, and leaves the old final files and records', () => {
      const s = standIn((keptDir) => fs.rmSync(path.join(keptDir, A.TYPING.dir, 'key-3.wav')))
      let read = 0
      const line = refused({ ...s, measure: () => (read++, measure()) })
      expect(line).toContain('typing/key-3.wav is not there')
      expect(line.split('\n').length).toBe(1)
      expect(read).toBe(0)
      untouched(s)
    })

    it('refuses a carried file with wrong bytes, and names the sha256 it has and the one its record names', () => {
      const s = standIn((keptDir) => {
        const file = path.join(keptDir, A.TYPING.dir, 'send-0.wav')
        const bytes = fs.readFileSync(file)
        bytes[bytes.length - 1] = bytes[bytes.length - 1]! ^ 1
        fs.writeFileSync(file, bytes)
      })
      const line = refused(s)
      const has = A.sha256(fs.readFileSync(path.join(s.keptDir, A.TYPING.dir, 'send-0.wav')))
      const named = A.sha256(fs.readFileSync(path.join(setKept, A.TYPING.dir, 'send-0.wav')))
      expect(has).not.toBe(named)
      expect(line).toContain('typing/send-0.wav is not the file its record names')
      expect(line).toContain(has)
      expect(line).toContain(named)
      untouched(s)
      // A record that names eleven files, or a set with no record, is refused too.
      const short = standIn((keptDir) => {
        const file = path.join(keptDir, A.TYPING.dir, 'set.json')
        const record = JSON.parse(fs.readFileSync(file, 'utf8')) as { files: { name: string }[] }
        fs.writeFileSync(file, JSON.stringify({ files: record.files.filter((f) => f.name !== 'step-0.wav') }))
      })
      expect(refused(short)).toContain('names 11 files where the opening lays 12 (it does not name step-0.wav)')
      untouched(short)
      const none = standIn((keptDir) => fs.rmSync(path.join(keptDir, A.TYPING.dir, 'set.json')))
      expect(refused(none)).toContain('the record of the carried files is not there')
      untouched(none)
    })

    it('refuses a level out of its band: the ticks, the typing, Send, each by the limits its own meter gave', () => {
      const out: [string, number, RegExp][] = [
        ['ui-level', 3, /^the ticks of the level change read -[\d.]+ and -[\d.]+ dB true peak, outside their limits \(-12 dB within 0\.5\)$/],
        ['key-tap', 4, /^the typing's loudest 3 seconds read -[\d.]+ LUFS short term with a true peak of -[\d.]+ dB, outside its limits \(-30 LUFS within 1\.5, no peak over -14 dB\)$/],
        ['ui-send', -3, /^Send reads -[\d.]+ LUFS over its loudest 0\.4 s with a true peak of -[\d.]+ dB, outside its limits \(-32 LUFS within 1, the peak under -6 dB\)$/],
        // Decisions 435 and 437: the ticks of the build steps, each by its own true peak, by the same band as the ticks
        // of the level change.
        [A.STEPS.name, 3, /^the ticks of the build steps read -[\d.]+, -[\d.]+, -[\d.]+, -[\d.]+ dB true peak of their own, outside their limits \(-12 dB within 0\.5\)$/],
      ]
      for (const [cue, by, said] of out) {
        const s = standIn()
        const line = refused({ ...s, gains: { ...gains, [cue]: (gains[cue] ?? 0) + by } })
        expect(line, cue).toMatch(said)
        untouched(s)
      }
    }, SLOW)

    it('refuses a key, a tick or Send that is not placed on the frame the cut names, and the own Send take', () => {
      const s = standIn()
      expect(refused({ ...s, skip: ['ui-send'] })).toMatch(/^Send \(send-0 on frame \d+\) is not placed: 0 of 1 Send are placed on the frames the cut names$/)
      untouched(s)
      // The film as it passes, then the same report with a tick or the keys taken out of what was placed, held against
      // a cut with one key a frame later or with a key less, and with the own take loaded or laid.
      const report = A.mixFilm({ cut: s.cut, which: 'a', candidate: 'blockout', keptDir: s.keptDir, mapsDir: maps, gains }).report
      expect(F.gateProblem(report, s.cut)).toBeNull()
      const without = (cue: string, keep = 0): Mixed['report'] => ({ ...report, placed: report.placed.filter((p, i, all) => p.cue !== cue || all.slice(0, i).filter((q) => q.cue === cue).length < keep) })
      expect(F.gateProblem(without('ui-level', 1), s.cut)).toMatch(/^tick of the level change 2 \(step-0 on frame \d+\) is not placed: 1 of 2 ticks of the level change are placed on the frames the cut names$/)
      expect(F.gateProblem(without('key-tap'), s.cut)).toMatch(new RegExp(`^key 1 \\((key|space)-\\d on frame \\d+\\) is not placed: 0 of ${prompt.length} keys are placed on the frames the cut names$`))
      const moved = gateCut() as { opening: { cues: { cue: string; frame: number }[] } }
      const fifth = moved.opening.cues.filter((c) => c.cue === 'key-tap')[4]!
      fifth.frame += 1
      expect(F.gateProblem(report, moved)).toBe(`key 5 (${(fifth as unknown as KeyCue).file} on frame ${fifth.frame}) is not placed: ${prompt.length - 1} of ${prompt.length} keys are placed on the frames the cut names`)
      const fewer = gateCut() as { opening: { cues: { cue: string }[] } }
      fewer.opening.cues.splice(10, 1)
      expect(F.gateProblem(report, fewer)).toBe(`the cut names ${prompt.length - 1} keys in the opening, and the opening has ${prompt.length}`)
      const other = gateCut() as { opening: { cues: { cue: string; file: string }[] } }
      other.opening.cues.find((c) => c.cue === 'ui-send')!.file = 'send-1'
      expect(F.gateProblem(report, other)).toMatch(/^Send \(send-1 on frame \d+\) is placed as send-0, not as the file the cut names$/)
      expect(F.gateProblem({ ...report, inputs: { ...report.inputs, 'ui-send': 'the own take' } }, s.cut)).toBe("the film's own Send take is loaded (ui-send), and the opening lays send-0 of the carried set alone")
      expect(F.gateProblem({ ...report, send: { ...report.send, ownTakeLaid: 1 } }, s.cut)).toBe("the film's own Send take is laid 1 times, and the opening lays send-0 of the carried set alone")
      // The three level checks are the meters' own answers: a film that reads outside is refused whatever else holds.
      expect(F.gateProblem({ ...report, levelChange: { ...report.levelChange, inside: false } }, s.cut)).toMatch(/^the ticks of the level change read /)
      expect(F.gateProblem({ ...report, typing: { ...report.typing, level: { ...report.typing.level!, inside: false } } }, s.cut)).toMatch(/^the typing's loudest 3 seconds read /)
      expect(F.gateProblem({ ...report, send: { ...report.send, inside: false } }, s.cut)).toMatch(/^Send reads /)
      expect(F.gateProblem({ ...report, typing: { ...report.typing, level: null } }, s.cut)).toBe('the typing could not be read in the finished film A (the mix is silent)')
      // Decisions 435 and 437. A tick of a build step on each frame on which a step ticks off in the cut and on no
      // other, once each: the film with them left out is refused, and so is the report with one missing, one twice,
      // one on another frame (the first frame of `opening.steps` is one), one a sample off, one of another file, a
      // cut with a step moved, a step less or no frame on which the last step is done, and a level outside.
      const steps = realCut.opening.steps
      const done = [...steps.slice(1), realCut.opening.lastDone]
      const many = `${done.length} ticks of the build steps are placed on the frames the cut names`
      expect(steps.length).toBe(4)
      expect(done.length).toBe(4)
      const left = standIn()
      expect(refused({ ...left, skip: [A.STEPS.name] })).toBe(`tick of a build step 1 (step-0 on frame ${done[0]}) is not placed: 0 of ${many}`)
      untouched(left)
      const ticks = report.buildSteps.ticks
      expect(ticks.map((t) => t.frame)).toEqual(done)
      const withTicks = (t: StepTick[]): Mixed['report'] => ({ ...report, buildSteps: { ...report.buildSteps, ticks: t, laid: t.length } })
      expect(F.stepsProblem(report, s.cut)).toBeNull()
      expect(F.gateProblem(withTicks(ticks.filter((_, i) => i !== 2)), s.cut)).toBe(`tick of a build step 3 (step-0 on frame ${done[2]}) is not placed: 3 of ${many}`)
      expect(F.gateProblem(withTicks([...ticks, ticks[1]!]), s.cut)).toBe(`tick of a build step 2 (step-0 on frame ${done[1]}) is placed 2 times`)
      // The first frame of `opening.steps`, on which the first line comes and no step is done, is no frame of the rule:
      // a fifth tick there is refused, and so are the four as decision 435 laid them, one there and none on
      // `opening.lastDone`.
      expect(F.gateProblem(withTicks([...ticks, { ...ticks[3]!, frame: steps[0]! }]), s.cut)).toBe(`a tick of a build step is placed on frame ${steps[0]}, which is no frame on which a step ticks off in the cut (${done.join(', ')})`)
      expect(F.gateProblem(withTicks([{ ...ticks[0]!, frame: steps[0]! }, ...ticks.slice(0, 3)]), s.cut)).toBe(`tick of a build step 4 (step-0 on frame ${done[3]}) is not placed: 3 of ${many}`)
      expect(F.gateProblem(withTicks(ticks.map((t, i) => (i === 0 ? { ...t, sample: t.sample + 1 } : t))), s.cut)).toBe(`tick of a build step 1 (step-0 on frame ${done[0]}) begins on sample ${ticks[0]!.sample + 1}, not on the first sample of its frame (${ticks[0]!.sample})`)
      expect(F.gateProblem(withTicks(ticks.map((t, i) => (i === 3 ? { ...t, file: 'key-0' } : t))), s.cut)).toBe(`tick of a build step 4 (step-0 on frame ${done[3]}) is placed as key-0, not as the file of the build steps`)
      expect(F.gateProblem({ ...report, buildSteps: { ...report.buildSteps, laid: 3 } }, s.cut)).toBe('4 ticks of the build steps are placed (the report counts 3 for 4 steps), and the cut names 4')
      const stepMoved = gateCut() as { opening: { steps: number[] } }
      stepMoved.opening.steps[1]! += 1
      expect(F.gateProblem(report, stepMoved)).toBe(`tick of a build step 1 (step-0 on frame ${steps[1]! + 1}) is not placed: 3 of ${many}`)
      const lastMoved = gateCut() as { opening: { lastDone: number } }
      lastMoved.opening.lastDone += 1
      expect(F.gateProblem(report, lastMoved)).toBe(`tick of a build step 4 (step-0 on frame ${done[3]! + 1}) is not placed: 3 of ${many}`)
      // Nothing is laid on the first frame of `opening.steps`, so the gate holds nothing to it.
      const firstMoved = gateCut() as { opening: { steps: number[] } }
      firstMoved.opening.steps[0]! += 1
      expect(F.gateProblem(report, firstMoved)).toBeNull()
      const stepLess = gateCut() as { opening: { steps: number[] } }
      stepLess.opening.steps.pop()
      expect(F.gateProblem(report, stepLess)).toBe('the cut names 3 build steps in the opening, and the opening has 4')
      // A cut that names the steps and no frame on which the last is done: the mix lays the three ticks it can name,
      // and the gate refuses the film, here in the final mix itself, which leaves every old file as it was.
      const lastLess = gateCut() as { opening: { lastDone?: number } }
      delete lastLess.opening.lastDone
      const noLast = 'the cut names 4 build steps in the opening and no frame on which the last of them is done (opening.lastDone), so the last check mark has no tick'
      expect(F.gateProblem(report, lastLess)).toBe(noLast)
      const lastLeft = standIn()
      expect(refused({ ...lastLeft, cut: lastLess })).toBe(noLast)
      untouched(lastLeft)
      expect(F.gateProblem({ ...report, buildSteps: { ...report.buildSteps, inside: false } }, s.cut)).toMatch(/^the ticks of the build steps read -[\d.]+, -[\d.]+, -[\d.]+, -[\d.]+ dB true peak of their own, outside their limits \(-12 dB within 0\.5\)$/)
      // Decision 437: the gate judges each tick's own true peak. A tick that lies in another sound passes with a
      // reading of all together far outside the band, as long as its own is inside and the other sound is named. With
      // its own reading outside the band it is refused, though the record says inside. One that does not sound alone
      // and names no other sound, or keeps no reading of all together, is refused.
      const inRiser = (more: Partial<StepTick>): Mixed['report'] => withTicks(ticks.map((t, i) => (i === 3 ? { ...t, alone: false, with: ['riser'], togetherTruePeakDb: -6.6, ...more } : t)))
      expect(F.gateProblem(inRiser({}), s.cut)).toBeNull()
      expect(F.gateProblem(inRiser({ truePeakDb: -11.49 }), s.cut)).toMatch(/^the ticks of the build steps read -[\d.]+, -[\d.]+, -[\d.]+, -11\.49 dB true peak of their own, outside their limits \(-12 dB within 0\.5\)$/)
      expect(F.gateProblem(inRiser({ truePeakDb: -12.51 }), s.cut)).toMatch(/^the ticks of the build steps read -[\d.]+, -[\d.]+, -[\d.]+, -12\.51 dB true peak of their own, outside their limits \(-12 dB within 0\.5\)$/)
      const unnamed = `the tick of a build step on frame ${done[3]} does not sound alone, and the report names no other sound there or no true peak of all together`
      expect(F.gateProblem(inRiser({ togetherTruePeakDb: undefined }), s.cut)).toBe(unnamed)
      expect(F.gateProblem(inRiser({ with: [] }), s.cut)).toBe(unnamed)
      const bare = Object.fromEntries(Object.entries(report).filter(([k]) => k !== 'buildSteps')) as unknown as Mixed['report']
      expect(F.gateProblem(bare, s.cut)).toBe('the report of film A names no ticks of the build steps')
    }, SLOW)

    // The tool itself, as it is run: an exit code that is not 0, one line, and nothing replaced.
    const tool = (root: string): { status: number | null; out: string; err: string[] } => {
      const r = spawnSync(process.execPath, ['tools/mix.mjs', '--final', '--candidate', 'blockout', '--stand-in', root], { encoding: 'utf8' })
      return { status: r.status, out: r.stdout, err: r.stderr.split('\n').filter((l) => l !== '') }
    }

    it('the tool refuses a saved cut with one key moved before it reads a sound, and writes nothing', () => {
      const s = standIn()
      const saved = JSON.parse(JSON.stringify(A.readJson('cut/CUTLIST.json'))) as { opening: { cues: (KeyCue & Record<string, unknown>)[] } }
      const keys = saved.opening.cues.filter((c) => c.cue === 'key-tap')
      const was = keys[6]!.frame
      keys[6]!.frame = was + 1
      fs.writeFileSync(s.cutFile, JSON.stringify(saved))
      const r = tool(s.root)
      expect(r.status).toBe(1)
      expect(r.out).toBe('')
      expect(r.err).toEqual([`cut/CUTLIST.json is not the cut of this config: key 7 of the opening is on frame ${was + 1}, class ${keys[6]!.class}, file ${keys[6]!.file} in the saved cut, and on frame ${was}, class ${keys[6]!.class}, file ${keys[6]!.file} in the cut the config gives. Run npm run cut, then mix again. Nothing was read, drawn or written.`])
      untouched(s)
      // The same rule on every event of the opening the mix lays: a tick, Send, the riser, a file, a class, a count.
      const fresh = realCut.opening.cues
      const changed = (f: (cues: (KeyCue & Record<string, unknown>)[]) => void): string | null => {
        const cues = JSON.parse(JSON.stringify(fresh)) as (KeyCue & Record<string, unknown>)[]
        f(cues)
        return C.openingDifference(fresh, cues)
      }
      expect(changed(() => {})).toBeNull()
      expect(changed((c) => void (c.find((e) => e.cue === 'ui-level')!.frame += 1))).toMatch(/^tick of the level change 1 of the opening is on frame \d+, class step, file step-0 in the saved cut, and on frame \d+, class step, file step-0 in the cut the config gives$/)
      expect(changed((c) => void (c.find((e) => e.cue === 'ui-send')!.frame -= 1))).toMatch(/^Send of the opening is on frame \d+, class send, file send-0 in the saved cut, and on frame \d+/)
      expect(changed((c) => void (c.find((e) => e.cue === 'riser')!.frame += 2))).toMatch(/^the riser of the opening is on frame \d+ in the saved cut, and on frame \d+ in the cut the config gives$/)
      expect(changed((c) => void (c.filter((e) => e.cue === 'key-tap')[83]!.file = 'key-0x'))).toMatch(/^key 84 of the opening is on frame \d+, class \w+, file key-0x in the saved cut/)
      expect(changed((c) => void (c.find((e) => e.cue === 'ui-send')!.class = 'key'))).toMatch(/^Send of the opening is on frame \d+, class key, file send-0 in the saved cut/)
      expect(changed((c) => void c.pop())).toMatch(/^the saved cut holds 87 events in the opening and the config gives 88: the riser on frame \d+ is not in it$/)
    }, SLOW)

    it('the tool refuses the final mix with one line and an exit code of 1 where a carried file is missing', () => {
      const s = standIn((keptDir) => fs.rmSync(path.join(keptDir, A.TYPING.dir, 'space-1.wav')))
      fs.writeFileSync(s.cutFile, fs.readFileSync('cut/CUTLIST.json'))
      const r = tool(s.root)
      expect(r.status).toBe(1)
      expect(r.out).toBe('')
      expect(r.err.length).toBe(1)
      expect(r.err[0]).toMatch(/^the final mix is refused: .*typing\/space-1\.wav is not there: the opening lays the 12 carried files, each as .*set\.json names it\. Nothing in audio\/final\/ and no record was replaced\.$/)
      untouched(s)
    }, SLOW)

    // Order 365, rulings B, C and D. B: the hold of the saved cut also compares the rate, the length of the opening and
    // the time of every opening cue, exactly. C: one lock for the final destination, so two final mixes never stage
    // and publish at once. D: the ledger is written beside and moved, and a marker beside the finals says where a
    // publication stopped, for the next run to find.
    describe('a saved cut held in full, one final mix at a time, and a publication that says where it stopped (order 365)', () => {
      type More = FinalArgs & { moved?: (file: string) => void; say?: (line: string) => void }
      type Fresh = { fps: number; plan: { fps: number; frameCount: number; seconds: number; steps: number[]; lastDone: number }; cues: (KeyCue & Record<string, unknown>)[] }
      type SavedCut = { fps: number; opening: { fps: number; frameCount: number; seconds: number; steps?: number[]; lastDone?: number; cues: (KeyCue & Record<string, unknown>)[] } }
      type Marker = { time: string; pid: number; files: { staged: string; final: string; sha256: string }[]; drops: string[] }
      const G = finalmixLib as unknown as { finalMix(o: More): Film[]; LOCK_NAME: string; MARKER_NAME: string; leftByADeadRun(lock: unknown): boolean }
      const K = cutcheckLib as unknown as { freshOpening(): Promise<Fresh>; timingDifference(fresh: Fresh, saved: SavedCut): string | null }
      const savedCut = (): SavedCut => JSON.parse(fs.readFileSync('cut/CUTLIST.json', 'utf8')) as SavedCut
      const shaOf = (file: string): string => A.sha256(fs.readFileSync(file))
      // Every path under a folder: a folder with its time of modification, a file with its size, its time and its sha256.
      const listing = (root: string, folders = true): string[] => {
        const out: string[] = []
        const walk = (at: string): void => {
          for (const name of fs.readdirSync(at).sort()) {
            const full = path.join(at, name)
            const st = fs.statSync(full)
            if (st.isDirectory()) {
              if (folders) out.push(`${path.relative(root, full)}/ ${st.mtimeMs}`)
              walk(full)
            } else out.push(`${path.relative(root, full)} ${st.size} ${st.mtimeMs} ${shaOf(full)}`)
          }
        }
        walk(root)
        return out
      }
      const toolWith = (root: string, more: string[] = []): { status: number | null; signal: string | null; out: string[]; err: string[] } => {
        const r = spawnSync(process.execPath, ['tools/mix.mjs', '--final', '--candidate', 'blockout', '--stand-in', root, ...more], { encoding: 'utf8' })
        const lines = (t: string): string[] => t.split('\n').filter((l) => l !== '')
        return { status: r.status, signal: r.signal, out: lines(r.stdout), err: lines(r.stderr) }
      }
      const published = (s: FinalArgs, films: Film[]): void => {
        for (const f of films) expect(shaOf(path.join(s.dir, f.record.file)), f.record.file).toBe(f.record.sha256)
        expect(fs.readdirSync(s.dir).sort()).toEqual(['film-a.json', 'film-a.wav', 'film-b.json', 'film-b.wav'])
        expect((JSON.parse(fs.readFileSync(path.join(s.dir, 'film-a.json'), 'utf8')) as { sha256: string }).sha256).toBe(films[1]!.record.sha256)
        const ledger = JSON.parse(fs.readFileSync(s.ledgerFile, 'utf8')) as { mixes: Record<string, { sha256: string }> }
        expect(Object.values(ledger.mixes).map((m) => m.sha256)).toEqual(expect.arrayContaining(films.map((f) => f.record.sha256)))
        expect(fs.readdirSync(path.dirname(s.ledgerFile)).filter((n) => n.includes('.new.'))).toEqual([])
      }
      const HELD = /^the final mix is refused: another final mix holds .*final-mix\.lock \(process \d+ on this machine, since [\dT:.Z-]+\), so this run mixed and wrote nothing; if that run is gone, take that file away and run the final mix again\. Nothing in audio\/final\/ and no record was replaced\.$/

      // B, each alone, through the tool as it is run.
      it('the tool refuses a saved cut at 59 frames a second with nothing else changed, and writes nothing', () => {
        const s = standIn()
        const saved = savedCut()
        expect(saved.fps).toBe(config.film.fps)
        saved.fps = 59
        fs.writeFileSync(s.cutFile, JSON.stringify(saved))
        const before = listing(s.root)
        const r = toolWith(s.root)
        expect(r.status).toBe(1)
        expect(r.out).toEqual([])
        expect(r.err).toEqual([`cut/CUTLIST.json is not the cut of this config: the saved cut is at 59 frames a second, and the config gives ${config.film.fps}. Run npm run cut, then mix again. Nothing was read, drawn or written.`])
        expect(listing(s.root)).toEqual(before)
      }, SLOW)

      it('the tool refuses a saved cut with the riser 0.2 s late and nothing else changed, and writes nothing', () => {
        const s = standIn()
        const saved = savedCut()
        const riser = saved.opening.cues.find((c) => c.cue === 'riser')!
        const was = riser.at
        riser.at = Math.round((was + 0.2) * 1e4) / 1e4
        fs.writeFileSync(s.cutFile, JSON.stringify(saved))
        const before = listing(s.root)
        const r = toolWith(s.root)
        expect(r.status).toBe(1)
        expect(r.out).toEqual([])
        expect(r.err).toEqual([`cut/CUTLIST.json is not the cut of this config: the riser of the opening (frame ${riser.frame}) is at ${riser.at} s in the saved cut, and at ${was} s in the cut the config gives. Run npm run cut, then mix again. Nothing was read, drawn or written.`])
        expect(listing(s.root)).toEqual(before)
      }, SLOW)

      it('holds the rate, the length of the opening and the time of every opening cue, exactly', async () => {
        const fresh = await K.freshOpening()
        expect(fresh.cues.length).toBe(prompt.length + 4)
        expect(K.timingDifference(fresh, savedCut())).toBeNull()
        const changed = (f: (c: SavedCut) => void): string | null => {
          const c = savedCut()
          f(c)
          return K.timingDifference(fresh, c)
        }
        const fps = config.film.fps
        expect(changed((c) => void (c.fps = 59))).toBe(`the saved cut is at 59 frames a second, and the config gives ${fps}`)
        expect(changed((c) => void (c.opening.fps = 59))).toBe(`the opening of the saved cut is at 59 frames a second, and the config gives ${fps}`)
        expect(changed((c) => void (c.opening.seconds += 0.2))).toMatch(/^the opening of the saved cut lasts [\d.]+ s \(\d+ frames\), and the config gives [\d.]+ s \(\d+ frames\)$/)
        expect(changed((c) => void (c.opening.frameCount += 1))).toMatch(/^the opening of the saved cut lasts /)
        // Every one of the cues, each alone, by the smallest step the saved cut can hold (a ten thousandth of a second,
        // under five samples at the mix's rate) and by a part of a sample: the times are compared exactly.
        for (const by of [0.0001, 1 / rate / 4]) {
          for (let i = 0; i < fresh.cues.length; i++) {
            const line = changed((c) => void (c.opening.cues[i]!.at += by))
            expect(line, `cue ${i}`).toMatch(/ of the opening \(frame \d+\) is at [\d.]+ s in the saved cut, and at [\d.]+ s in the cut the config gives$/)
          }
        }
        expect(changed((c) => void (c.opening.cues.find((e) => e.cue === 'ui-send')!.at -= 0.05))).toMatch(/^Send of the opening \(frame \d+\) is at /)
        expect(changed((c) => void (c.opening.cues.filter((e) => e.cue === 'ui-level')[1]!.at += 0.05))).toMatch(/^tick of the level change 2 of the opening \(frame \d+\) is at /)
        expect(changed((c) => void (c.opening.cues.filter((e) => e.cue === 'key-tap')[83]!.at += 0.05))).toMatch(/^key 84 of the opening \(frame \d+\) is at /)
        // A frame that differs is still named first, in the words of order 352.
        expect(changed((c) => void (c.opening.cues.find((e) => e.cue === 'riser')!.frame += 2))).toMatch(/^the riser of the opening is on frame \d+ in the saved cut, and on frame \d+ in the cut the config gives$/)
      }, SLOW)

      // Order 446, on decision 437. The mix lays a tick on each frame on which a build step ticks off, and it reads
      // those frames from the saved cut: `opening.steps` from the second on, then `opening.lastDone`. They are no cues,
      // so the hold compares them with the plan the source draws now, as it compares the cues: `steps` count for count
      // and frame for frame, `lastDone` as the one frame it is. The frames are read from the cut and the plan and are
      // typed nowhere, but for the case the reviewer of order 444 measured: the saved `lastDone` alone, 714 made 720.
      it('holds the frames of the build steps and the frame on which the last of them is done, each alone (order 446)', async () => {
        const fresh = await K.freshOpening()
        const steps = fresh.plan.steps
        const last = fresh.plan.lastDone
        expect(steps.length).toBe((loadConfig() as { intro: { steps: string[] } }).intro.steps.length)
        expect(steps.length).toBeGreaterThan(1)
        expect(Number.isInteger(last)).toBe(true)
        // The saved cut as it is committed has the plan's frames, and the hold passes it.
        expect(savedCut().opening.steps).toEqual(steps)
        expect(savedCut().opening.lastDone).toBe(last)
        expect(K.timingDifference(fresh, savedCut())).toBeNull()
        // The frames the mix lays its ticks on. Whenever a change of the saved cut moves one of them, the hold has a line.
        const ticksOf = (c: SavedCut): string => JSON.stringify(A.stepDoneFrames(c.opening))
        const changed = (f: (c: SavedCut) => void): string | null => {
          const c = savedCut()
          f(c)
          const line = K.timingDifference(fresh, c)
          if (ticksOf(c) !== ticksOf(savedCut())) expect(line, `the ticks would lie on ${ticksOf(c)}`).not.toBeNull()
          return line
        }
        const LAST = 'the last check mark of the build steps (opening.lastDone) is'
        // The reviewer's case, with its own frames.
        expect(last).toBe(714)
        expect(changed((c) => void (c.opening.lastDone = 720))).toBe(`${LAST} on frame 720 in the saved cut, and on frame 714 in the cut the config gives`)
        // The same by one frame, later and earlier.
        for (const by of [1, -1]) expect(changed((c) => void (c.opening.lastDone = last + by))).toBe(`${LAST} on frame ${last + by} in the saved cut, and on frame ${last} in the cut the config gives`)
        // One frame of the steps alone, each in turn, later and earlier: the first too, on which no tick lies.
        for (const [i, frame] of steps.entries()) {
          for (const by of [1, -1]) expect(changed((c) => void (c.opening.steps![i] = frame + by)), `step ${i + 1}`).toBe(`build step ${i + 1} of the opening is on frame ${frame + by} in the saved cut, and on frame ${frame} in the cut the config gives`)
        }
        // One step fewer, one step more, and the first one gone.
        const counts = (has: number): string => `the saved cut holds ${has} build steps in the opening and the config gives ${steps.length}`
        expect(changed((c) => void c.opening.steps!.pop())).toBe(`${counts(steps.length - 1)}: build step ${steps.length} on frame ${steps.at(-1)} is not in it`)
        expect(changed((c) => void c.opening.steps!.push(last))).toBe(`${counts(steps.length + 1)}: build step ${steps.length + 1} on frame ${last} is not in the config's cut`)
        expect(changed((c) => void c.opening.steps!.shift())).toBe(`build step 1 of the opening is on frame ${steps[1]} in the saved cut, and on frame ${steps[0]} in the cut the config gives`)
        expect(changed((c) => void (c.opening.steps = []))).toBe(`${counts(0)}: build step 1 on frame ${steps[0]} is not in it`)
        // The steps absent, the frame of the last check mark absent, and both.
        const none = `the saved cut holds no list of build steps in the opening (opening.steps), and the config gives ${steps.length}, on frames ${steps.join(', ')}`
        expect(changed((c) => void delete c.opening.steps)).toBe(none)
        expect(changed((c) => void delete c.opening.lastDone)).toBe(`${LAST} on no frame in the saved cut, and on frame ${last} in the cut the config gives`)
        expect(
          changed((c) => {
            delete c.opening.steps
            delete c.opening.lastDone
          }),
        ).toBe(none)
        // What is no list and what is no number is not the plan's either, and the line says what the saved cut has.
        expect(changed((c) => void ((c.opening as { steps?: unknown }).steps = steps.length))).toBe(none)
        expect(changed((c) => void ((c.opening as { steps?: unknown }).steps = steps.map((f, i) => (i === 1 ? null : f))))).toBe(`build step 2 of the opening is on no frame in the saved cut, and on frame ${steps[1]} in the cut the config gives`)
        expect(changed((c) => void ((c.opening as { lastDone?: unknown }).lastDone = String(last)))).toBe(`${LAST} on frame "${last}" in the saved cut, and on frame ${last} in the cut the config gives`)
        expect(changed((c) => void ((c.opening as { lastDone?: unknown }).lastDone = null))).toBe(`${LAST} on no frame in the saved cut, and on frame ${last} in the cut the config gives`)
        // The first difference is the one named: what the hold compared before comes before the steps, and the steps
        // come before the frame of the last check mark.
        expect(
          changed((c) => {
            c.opening.lastDone = last + 6
            c.opening.cues.find((e) => e.cue === 'riser')!.at += 0.05
          }),
        ).toMatch(/^the riser of the opening \(frame \d+\) is at /)
        expect(
          changed((c) => {
            c.opening.lastDone = last + 6
            c.opening.steps![1]! += 1
          }),
        ).toBe(`build step 2 of the opening is on frame ${steps[1]! + 1} in the saved cut, and on frame ${steps[1]} in the cut the config gives`)
      }, SLOW)

      // The reviewer's case of order 444 through the tool as it is run. The stand-in is one whose final mix passes its
      // gate: the gains its sounds need are typed after --gain, and with the cut the source gives the command publishes
      // both films. With the saved `lastDone` alone moved from 714 to 720 the same command stops at the hold with its
      // one line, before a sound is read, and every final file and the ledger keep their bytes and their times. Before
      // order 446 that command exited 0 and published a fourth tick six frames after its check mark.
      it("the tool refuses a saved cut whose last check mark is six frames late with nothing else changed, where the same command with the source's cut passes the gate and publishes (order 446)", () => {
        const typed = Object.keys(gains).length ? ['--gain', Object.entries(gains).map(([cue, db]) => `${cue}=${db}`).join(',')] : []
        const s = standIn()
        const saved = JSON.parse(fs.readFileSync(s.cutFile, 'utf8')) as SavedCut
        expect(saved.opening.lastDone).toBe(714)
        saved.opening.lastDone = 720
        fs.writeFileSync(s.cutFile, JSON.stringify(saved))
        const before = listing(s.root)
        const r = toolWith(s.root, typed)
        expect(r.err).toEqual(['cut/CUTLIST.json is not the cut of this config: the last check mark of the build steps (opening.lastDone) is on frame 720 in the saved cut, and on frame 714 in the cut the config gives. Run npm run cut, then mix again. Nothing was read, drawn or written.'])
        expect(r.out).toEqual([])
        expect(r.status).toBe(1)
        expect(listing(s.root)).toEqual(before)
        untouched(s)
        // The same stand-in and the same command with the cut the source gives: the hold passes, the gate passes and
        // the films are published, the ticks of the build steps on the plan's frames. So the refusal is the hold's.
        fs.writeFileSync(s.cutFile, JSON.stringify(gateCut()))
        const ok = toolWith(s.root, typed)
        expect(ok.err).toEqual([])
        expect(ok.status).toBe(0)
        expect(ok.out.at(-1)).toMatch(/^ {2}the gate of the final mix passed: /)
        const film = JSON.parse(fs.readFileSync(path.join(s.dir, 'film-a.json'), 'utf8')) as Mixed['report'] & { sha256: string }
        expect(film.buildSteps.ticks.map((t) => t.frame)).toEqual(A.stepDoneFrames(realCut.opening))
        expect(shaOf(path.join(s.dir, 'film-a.wav'))).toBe(film.sha256)
      }, SLOW)

      // Order 446. What is typed after --skip and --gain reaches the final mix, held here by what the tool does and not
      // by how its text is spelled. The stand-in's sounds need the gains found above to read inside their bands: with
      // none typed the gate refuses the film and nothing is replaced, and with them typed the same command publishes.
      // The published records then name the skip and the gains as they were typed, the mix has left the skipped cue
      // out for that reason, and each gain of the set is the rule's gain plus the one typed.
      it('the skips and the gains typed on the command line reach the final mix and both published records (order 446)', () => {
        const names = Object.keys(gains)
        expect(names).toEqual(expect.arrayContaining(['key-tap', 'ui-level', 'ui-send', A.STEPS.name]))
        const skipped = 'glass-clink'
        expect((gateCut() as { cues: { cue: string }[] }).cues.some((c) => c.cue === skipped)).toBe(true)
        const gainText = Object.entries(gains).map(([cue, db]) => `${cue}=${db}`).join(',')
        const s = standIn()
        const bare = toolWith(s.root, ['--skip', skipped])
        expect(bare.status).toBe(1)
        expect(bare.out).toEqual([])
        expect(bare.err.length).toBe(1)
        expect(bare.err[0]).toMatch(/^the final mix is refused: the typing's loudest 3 seconds read .* outside its limits \(.*\)\. Nothing in audio\/final\/ and no record was replaced\.$/)
        untouched(s)
        const r = toolWith(s.root, ['--skip', skipped, '--gain', gainText])
        expect(r.err).toEqual([])
        expect(r.status).toBe(0)
        type Published = Mixed['report'] & { args: { skip: string[]; gains: Record<string, number>; music: string | null }; sha256: string }
        const read = (name: string): Published => JSON.parse(fs.readFileSync(path.join(s.dir, name), 'utf8')) as Published
        for (const name of ['film-a.json', 'film-b.json']) {
          const film = read(name)
          expect(film.args, name).toEqual({ skip: [skipped], gains, music: null })
          expect(film.skipped.filter((x) => x.cue === skipped).map((x) => x.why), name).toEqual(['left out by --skip'])
          expect(film.placed.some((x) => x.cue === skipped), name).toBe(false)
          expect(shaOf(path.join(s.dir, name.replace('.json', '.wav'))), name).toBe(film.sha256)
        }
        const a = read('film-a.json')
        expect(a.typing.gainDb).toBeCloseTo(A.TYPING.gainDb + gains['key-tap']!, 3)
        expect(a.levelChange.gainDb).toBeCloseTo(A.PRESSES.level.gainDb + gains['ui-level']!, 3)
        expect(a.send.gainDb).toBeCloseTo(A.PRESSES.send.gainDb + gains['ui-send']!, 3)
        expect(a.buildSteps.gainDb).toBeCloseTo(A.STEPS.gainDb + gains[A.STEPS.name]!, 3)
        // The same film through the library with the same skip and the same gains: the published record is its record.
        const lib = A.mixFilm({ cut: gateCut(), which: 'a', candidate: 'blockout', keptDir: s.keptDir, mapsDir: maps, skip: [skipped], gains }).report
        expect(a.placed.map((x) => [x.cue, x.sample])).toEqual(lib.placed.map((x) => [x.cue, x.sample]))
        expect(a.buildSteps.ticks.map((t) => [t.frame, t.truePeakDb])).toEqual(lib.buildSteps.ticks.map((t) => [t.frame, t.truePeakDb]))
      }, SLOW)

      it('the hold of the saved cut comes before the final mix and its gate on every path of the tools', () => {
        const mix = fs.readFileSync(path.join('tools', 'mix.mjs'), 'utf8')
        // Order 446: the tool's text is read with any spacing between its words (`\s*` where a space or a line end may
        // stand), so a reformatted tool is the same tool to this test.
        const count = (text: string, re: RegExp): number => [...text.matchAll(re)].length
        const hold = mix.search(/\bconst\s+cut\s*=\s*await\s+holdSavedCut\(\s*cutFile\s*\)/)
        const final = mix.search(/\bfilms\s*=\s*finalMix\(/)
        expect(hold).toBeGreaterThan(-1)
        expect(final).toBeGreaterThan(hold)
        // One call of the final mix in the tool, with the cut the hold gave back, and no other use of the gate's file.
        expect(count(mix, /\bfinalMix\s*\(/g)).toBe(1)
        expect(mix.slice(0, hold)).not.toMatch(/process\.argv\.slice\(2\)[\s\S]*mixOne\(/)
        const others = [...fs.readdirSync('tools').map((n) => path.join('tools', n)), ...fs.readdirSync(path.join('tools', 'lib')).map((n) => path.join('tools', 'lib', n))].filter((f) => f.endsWith('.mjs') && f !== path.join('tools', 'mix.mjs') && f !== path.join('tools', 'lib', 'finalmix.mjs'))
        expect(others.length).toBeGreaterThan(20)
        for (const f of others) expect(fs.readFileSync(f, 'utf8'), f).not.toContain('finalmix.mjs')
        // The tool hands the final mix the skips and the gains of the command line as they are: each is made once, from
        // the arguments, is changed nowhere after, and is given to the final mix by its own name; the stand-in's part
        // of the call names its three places and nothing else, and without a stand-in that part is empty. So the `args`
        // of the film's record, which the tests of decision 436 hold to no skip and no gain, are what the film was
        // mixed with. Read from the tool's text, with no sound file.
        // Order 446: what the tool does with them is held by the test above, through the command line. These lines
        // keep what a run cannot show, that neither is changed on any path, and they no longer rest on the tool's
        // spacing: `forwards` gives the statements a text fails, and it is itself held below, against the tool's text
        // spaced another way (none failed) and against the tool's text with one change put in (one failed, each time).
        const forwards = (text: string): string[] => {
          const failed: string[] = []
          const calls = [...text.matchAll(/\bfilms\s*=\s*finalMix\(\s*\{\s*cut\s*,\s*cutFile\s*,\s*candidate\s*,\s*musicFile\s*,\s*skip\s*,\s*gains\s*,\s*\.\.\.\(\s*standIn\s*\?\s*\{([^{}]*)\}\s*:\s*\{\s*\}\s*\)\s*,?\s*\}\s*\)(?=[ \t]*\r?\n)/g)]
          if (calls.length !== 1 || count(text, /\bfinalMix\s*\(/g) !== 1) failed.push('one call of the final mix, with skip and gains by their own names')
          else if ([...calls[0]![1]!.matchAll(/(\w+)\s*:/g)].map((m) => m[1]).join(', ') !== 'dir, keptDir, ledgerFile') failed.push("the stand-in's part names its three places and nothing else")
          if (count(text, /\bconst\s+skip\s*=\s*\(\s*text\(\s*'skip'\s*\)\s*\?\?\s*''\s*\)\s*\.split\(\s*','\s*\)\s*\.filter\(\s*Boolean\s*\)/g) !== 1) failed.push('skip is made once, from --skip')
          if (count(text, /\bconst\s+gains\s*=\s*Object\.fromEntries\(/g) !== 1) failed.push('gains is made once, from --gain')
          if (count(text, /\b(?:const|let|var)\s+(?:skip|gains)\b/g) !== 2) failed.push('each is declared once')
          if (/(?<!\bconst\s+)\b(?:skip|gains)\s*(?:=[^=>]|\[[^\]]*\]\s*=[^=]|\.\w+\s*=[^=>]|\.(?:push|splice|pop|shift|unshift|sort|reverse|fill)\()/.test(text)) failed.push('neither is changed after it is made')
          if (/Object\.assign\(\s*(?:skip|gains)\b|delete\s+(?:skip|gains)\b|\b(?:let|var)\s+(?:skip|gains)\b/.test(text)) failed.push('neither can be changed after it is made')
          return failed
        }
        expect(forwards(mix)).toEqual([])
        // The same tool spaced another way: three spaces for one, and a line end after every opening bracket, before
        // every closing one and after every comma that no quote follows. The spelling the test read before is gone
        // from that text, and no statement fails.
        const respaced = mix
          .replace(/ /g, '   ')
          .replace(/([{(])/g, '$1\n')
          .replace(/([})])/g, '\n$1')
          .replace(/,(?!')/g, ',\n')
        expect(respaced).not.toContain('films = finalMix({ cut, cutFile,')
        expect(respaced).not.toContain("const skip = (text('skip') ?? '').split(',').filter(Boolean)")
        expect(forwards(respaced)).toEqual([])
        // One change put in before the call, or in the call itself: each fails a statement.
        const before = (line: string): string => mix.replace(/\n([ \t]*)films\s*=\s*finalMix\(/, (whole: string, pad: string) => `\n${pad}${line}${whole}`)
        for (const line of ["skip.push('ui-send')", 'skip.length = 0', "skip[0] = 'riser'", 'skip.splice(0)', 'gains.music = -3', "gains['key-tap'] = 0", 'skip = []', 'gains = {}', 'Object.assign(gains, { music: -3 })', 'delete gains.music', 'let skip = []']) {
          const changed = before(line)
          expect(changed, line).toContain(line)
          expect(forwards(changed), line).not.toEqual([])
        }
        const inCall = (from: RegExp, to: string): string[] => {
          const changed = mix.replace(from, to)
          expect(changed, to).not.toBe(mix)
          return forwards(changed)
        }
        expect(inCall(/musicFile,\s*skip,\s*gains,/, 'musicFile, skip: [], gains,')).toEqual(['one call of the final mix, with skip and gains by their own names'])
        expect(inCall(/musicFile,\s*skip,\s*gains,/, 'musicFile, skip, gains: {},')).toEqual(['one call of the final mix, with skip and gains by their own names'])
        expect(inCall(/musicFile,\s*skip,\s*gains,/, 'musicFile, gains,')).toEqual(['one call of the final mix, with skip and gains by their own names'])
        expect(inCall(/\(standIn\s*\?\s*\{\s*dir:/, '(standIn ? { skip: [], dir:')).toEqual(["the stand-in's part names its three places and nothing else"])
        // The call is the whole of its statement: nothing follows its closing bracket on the line.
        expect(inCall(/(\{\s*\}\s*\)\s*\}\s*\))([ \t]*\r?\n)/, '$1.slice(0)$2')).toEqual(['one call of the final mix, with skip and gains by their own names'])
        // The gate takes its rate from the cut it is given, the one the hold passed.
        const gate = fs.readFileSync(path.join('tools', 'lib', 'finalmix.mjs'), 'utf8')
        expect(gate).toMatch(/\bconst\s+problem\s*=\s*gateProblem\(\s*films\[1\]\.record\s*,\s*cut\s*\)/)
      })

      // C: two runs on one destination at the same time, in both orders. The second run is the tool as it is run, in a
      // process of its own, started while the first holds the lock with a file already staged.
      it('a run started while a passing run holds the lock exits 1 with one line and changes no byte and no time; the passing run publishes its own', () => {
        const s = standIn()
        let other = { status: null as number | null, signal: null as string | null, out: [''], err: [''] }
        let before: string[] = []
        let after: string[] = []
        let asked = 0
        const films = G.finalMix({
          ...s,
          measure: () => {
            if (asked++ === 0) {
              before = listing(s.root)
              // The run the gate would refuse for a missing Send.
              other = toolWith(s.root, ['--skip', 'ui-send'])
              after = listing(s.root)
            }
            return measure()
          },
        })
        expect(asked).toBe(2)
        expect(other.status).toBe(1)
        expect(other.out).toEqual([])
        expect(other.err.length).toBe(1)
        expect(other.err[0]).toMatch(HELD)
        expect(after).toEqual(before)
        expect(before.some((l) => l.includes(G.LOCK_NAME))).toBe(true)
        expect(before.some((l) => l.includes('film-b.new.wav'))).toBe(true)
        published(s, films)
      }, SLOW)

      it('a passing run started while a run the gate refuses holds the lock exits 1 and changes nothing; the refused run publishes nothing, and then the passing run publishes its own', () => {
        const s = standIn()
        let other = { status: null as number | null, signal: null as string | null, out: [''], err: [''] }
        let inner = ''
        let before: string[] = []
        let after: string[] = []
        let asked = 0
        const line = refused({
          ...s,
          skip: ['ui-send'],
          measure: () => {
            if (asked++ === 0) {
              before = listing(s.root)
              // The tool as it is run, with nothing skipped, in a process of its own.
              other = toolWith(s.root)
              // And the very run that passes at the end of this test, with the same meter, in this process: the tool's
              // own meter would not pass the sounds of a stand-in, so this is the run that is known to pass.
              inner = refused(s)
              after = listing(s.root)
            }
            return measure()
          },
        })
        expect(line).toMatch(/^Send \(send-0 on frame \d+\) is not placed: 0 of 1 Send are placed on the frames the cut names$/)
        expect(other.status).toBe(1)
        expect(other.out).toEqual([])
        expect(other.err.length).toBe(1)
        expect(other.err[0]).toMatch(HELD)
        expect(inner).toMatch(/^another final mix holds .*final-mix\.lock \(process \d+ on this machine, since [\dT:.Z-]+\), so this run mixed and wrote nothing; if that run is gone, take that file away and run the final mix again$/)
        expect(after).toEqual(before)
        expect(before.some((l) => l.includes('film-b.new.wav'))).toBe(true)
        // Nothing the refused run staged stands published, and it gave the lock back.
        untouched(s)
        expect(listing(s.root).filter((l) => l.includes('.new.') || l.includes('final-mix.'))).toEqual([])
        published(s, G.finalMix(s))
      }, SLOW)

      it('gives the lock back on an error too, and a second run in the same process is refused as any other', () => {
        const s = standIn()
        let inner = ''
        expect(() =>
          G.finalMix({
            ...s,
            measure: () => {
              inner = refused(s)
              throw new Error('the meter broke (a test said so)')
            },
          }),
        ).toThrow('the meter broke (a test said so)')
        expect(inner).toMatch(/^another final mix holds .*final-mix\.lock \(process \d+ on this machine, since /)
        untouched(s)
        published(s, G.finalMix(s))
      }, SLOW)

      it('takes over a lock left by a run that died with one printed line, and holds a lock that is live, of another machine or unreadable', () => {
        const dead = spawnSync(process.execPath, ['-e', '']).pid
        const lockOf = (s: FinalArgs): string => path.join(s.dir, G.LOCK_NAME)
        const here = os.hostname()
        expect(G.leftByADeadRun({ pid: dead, start: '1', host: here, since: 'then' })).toBe(true)
        expect(G.leftByADeadRun({ pid: dead, start: '1', host: 'another-machine', since: 'then' })).toBe(false)
        expect(G.leftByADeadRun({ pid: process.pid, start: null, host: here, since: 'then' })).toBe(false)
        expect(G.leftByADeadRun(null)).toBe(false)
        expect(G.leftByADeadRun({ host: here })).toBe(false)
        // A process of that number that started at another moment is not the run that made the lock (Linux tells).
        if (fs.existsSync('/proc/self/stat')) expect(G.leftByADeadRun({ pid: process.pid, start: '1', host: here, since: 'then' })).toBe(true)
        const s = standIn()
        fs.writeFileSync(lockOf(s), `${JSON.stringify({ pid: dead, start: '1', host: here, since: '2026-11-28T00:00:00.000Z' })}\n`)
        const said: string[] = []
        const films = G.finalMix({ ...s, say: (l) => said.push(l) })
        expect(said.length).toBe(1)
        expect(said[0]).toMatch(new RegExp(`final-mix\\.lock was left by a final mix that no longer runs on this machine \\(process ${dead}, since 2026-11-28T00:00:00\\.000Z\\): this run takes the lock over$`))
        published(s, films)
        for (const [text, who] of [
          [`${JSON.stringify({ pid: dead, start: '1', host: 'another-machine', since: 'then' })}\n`, `process ${dead} on another machine \\(another-machine\\), since then`],
          [`${JSON.stringify({ pid: process.pid, start: null, host: here, since: 'then' })}\n`, `process ${process.pid} on this machine, since then`],
          ['', 'a run that has not said who it is'],
        ] as const) {
          const t = standIn()
          fs.writeFileSync(lockOf(t), text)
          const before = listing(t.root)
          const none: string[] = []
          expect(refused({ ...t, say: (l: string) => none.push(l) } as More)).toMatch(new RegExp(`^another final mix holds .*final-mix\\.lock \\(${who}\\), so this run mixed and wrote nothing; if that run is gone, take that file away and run the final mix again$`))
          expect(none).toEqual([])
          expect(listing(t.root)).toEqual(before)
          expect(fs.readFileSync(lockOf(t), 'utf8')).toBe(text)
        }
      }, SLOW)

      // D: the ledger is staged and moved as the finals are, under a marker that is there for the moves and no longer.
      it('writes the ledger beside and moves it last, with the marker there from the first move to the last', () => {
        const s = standIn()
        const marker = path.join(s.dir, G.MARKER_NAME)
        const staged = F.besideOf(s.ledgerFile)
        const seen: string[] = []
        let named = null as Marker | null
        const films = G.finalMix({
          ...s,
          moved: (f) => {
            seen.push(path.basename(f))
            expect(fs.existsSync(marker), f).toBe(true)
            named ??= JSON.parse(fs.readFileSync(marker, 'utf8')) as Marker
            if (f === s.ledgerFile) return
            // Until its own move the ledger is the old one, whole, with the new one beside it.
            expect(fs.readFileSync(s.ledgerFile, 'utf8')).toBe(OLD_LEDGER)
            expect(JSON.parse(fs.readFileSync(staged, 'utf8'))).toMatchObject({ mixes: { 'audio/final/film-a.wav': { sha256: 'old' } } })
          },
        })
        expect(seen).toEqual(['film-b.wav', 'film-b.json', 'film-a.wav', 'film-a.json', 'RECORDS.json'])
        // The marker named every staged file with the sha256 it was published with, and the stem the new mix has not.
        expect(named!.files.map((f) => [f.staged, f.final])).toEqual([['film-b.new.wav', 'film-b.wav'], ['film-b.new.json', 'film-b.json'], ['film-a.new.wav', 'film-a.wav'], ['film-a.new.json', 'film-a.json'], ['../RECORDS.new.json', '../RECORDS.json']])
        for (const f of named!.files) expect(shaOf(path.resolve(s.dir, f.final)), f.final).toBe(f.sha256)
        expect(named!.drops).toEqual(['music.wav'])
        expect(fs.existsSync(marker)).toBe(false)
        published(s, films)
      }, SLOW)

      it('a run killed after its first move is found by the next run, which mixes nothing and says what stands', () => {
        const s = standIn()
        const marker = path.join(s.dir, G.MARKER_NAME)
        // The run that dies: a process of its own, killed as its first file has taken its place.
        const code = [
          "import fs from 'node:fs'",
          "import { finalMix } from './tools/lib/finalmix.mjs'",
          'const a = JSON.parse(process.env.FINAL_MIX_ARGS)',
          "finalMix({ ...a, cut: JSON.parse(fs.readFileSync(a.cutFile, 'utf8')), measure: () => ({ lufs: -16, lra: 5, truePeakDb: -1 }), moved: () => process.kill(process.pid, 'SIGKILL') })",
        ].join('\n')
        const { cut: _cut, measure: _measure, root: _root, ...plain } = s
        const died = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: { ...process.env, FINAL_MIX_ARGS: JSON.stringify(plain) } })
        expect([died.status, died.signal]).toEqual([null, 'SIGKILL'])
        // What it left: the new film B in place, every other final and the ledger old, the old stem gone, the rest
        // staged beside, the marker, and its lock.
        const named = JSON.parse(fs.readFileSync(marker, 'utf8')) as Marker
        expect(named.files.map((f) => f.final)).toEqual(['film-b.wav', 'film-b.json', 'film-a.wav', 'film-a.json', '../RECORDS.json'])
        expect(shaOf(path.join(s.dir, 'film-b.wav'))).toBe(named.files[0]!.sha256)
        for (const name of ['film-b.json', 'film-a.wav', 'film-a.json']) expect(fs.readFileSync(path.join(s.dir, name), 'utf8'), name).toBe(OLD[name])
        expect(fs.readFileSync(s.ledgerFile, 'utf8')).toBe(OLD_LEDGER)
        for (const f of named.files.slice(1)) expect(shaOf(path.resolve(s.dir, f.staged)), f.staged).toBe(f.sha256)
        expect(fs.existsSync(path.join(s.dir, 'music.wav'))).toBe(false)
        expect((JSON.parse(fs.readFileSync(path.join(s.dir, G.LOCK_NAME), 'utf8')) as { pid: number }).pid).toBe(died.pid)
        // The next run, the tool as it is run: it takes the dead run's lock over with one line, finds the marker, and
        // stops with one line. No file changes but the lock, which it gave back.
        const before = listing(s.root, false)
        const next = toolWith(s.root)
        expect(next.status).toBe(1)
        expect(next.out.length).toBe(1)
        expect(next.out[0]).toMatch(new RegExp(`final-mix\\.lock was left by a final mix that no longer runs on this machine \\(process ${died.pid}, since [\\dT:.Z-]+\\): this run takes the lock over$`))
        expect(next.err.length).toBe(1)
        const stands = 'film-b.wav: the new one stands; film-b.json: the old one stands, the new one is beside it as film-b.new.json; film-a.wav: the old one stands, the new one is beside it as film-a.new.wav; film-a.json: the old one stands, the new one is beside it as film-a.new.json; ../RECORDS.json: the old one stands, the new one is beside it as ../RECORDS.new.json; music.wav: taken away, as the new mix has none'
        // Order 370, ruling 5: the two ways, told apart. Each file is named as the tool names it, from the repo's root.
        const at = (name: string): string => path.relative(process.cwd(), path.resolve(s.dir, name)).split(path.sep).join('/')
        const discard = `One, discard: remove ${at(G.MARKER_NAME)}, ${at('film-b.new.json')}, ${at('film-a.new.wav')}, ${at('film-a.new.json')} and ${at('../RECORDS.new.json')}, then run the final mix again, which makes every final anew`
        const byHand = `Two, finish by hand, in this order: ${named.files
          .slice(1)
          .map((f) => `check that the sha256 of ${at(f.staged)} is ${f.sha256}, then move it onto ${at(f.final)}`)
          .join('; ')}; remove ${at(G.MARKER_NAME)}`
        const mend = `This tool finishes nothing by itself: a person takes one of two ways. ${discard}. ${byHand}`
        expect(next.err[0]).toBe(`the final mix is refused: a publication of the final mix was interrupted (marker ${at(G.MARKER_NAME)}, written ${named.time}), so this run mixed nothing: ${stands}. ${mend}. Nothing in audio/final/ and no record was replaced.`)
        expect(listing(s.root, false)).toEqual(before.filter((l) => !l.includes(G.LOCK_NAME)))
        // And the run after that, with no lock to take over: the same line, and still nothing changed.
        const again = refused(s)
        expect(again).toBe(next.err[0]!.slice('the final mix is refused: '.length, -'. Nothing in audio/final/ and no record was replaced.'.length))
        expect(listing(s.root, false)).toEqual(before.filter((l) => !l.includes(G.LOCK_NAME)))
        // A person takes the marker and the files beside away, and the final mix makes every final anew.
        fs.rmSync(marker)
        for (const f of named.files) fs.rmSync(path.resolve(s.dir, f.staged), { force: true })
        published(s, G.finalMix(s))
      }, SLOW)

      // Order 453, point h. The cut list of a plan (cut/FORM.md: one that names its `plan`) is mixed by the tools that
      // mix the film: the same hold of its opening, the same mix, the same gate, under the same lock. Its files go to
      // a folder of their own inside the destination, named after the plan, so the film's finals and the film's lines
      // of the ledger stay what they were. The config's film is mixed without --cut, as before. And the three things
      // the reviewer of order 446 asked of the hold: a saved file that is no cut list is one plain line, a gain
      // written into a cue of the saved opening is a difference, and the line names a plan's file as a plan's.
      describe("the cut list of a plan through the tools of the final mix, and what the hold now refuses in a plain line (order 453)", () => {
        type Under = { dir: string; ledgerFile: string; again?: string; say?: (line: string) => void }
        type Record2 = { sha256: string; file: string; cutlist: Record<string, unknown> }
        const P = finalmixLib as unknown as {
          planName(cut: unknown): string | null
          underFinalLock<T>(work: (replace: (change: (ledger: { mixes: Record<string, unknown> }) => void) => void) => T, o: Under): T
        }
        const S = cutcheckLib as unknown as { shapeDifference(saved: unknown): string | null; holdSavedCut(file: string, fresh?: Fresh | null): Promise<unknown>; timingDifference(fresh: Fresh, saved: unknown): string | null }
        const at = (file: string): string => path.relative(process.cwd(), file).split(path.sep).join('/')
        const typed = (): string[] => (Object.keys(gains).length ? ['--gain', Object.entries(gains).map(([cue, db]) => `${cue}=${db}`).join(',')] : [])
        const NEW = ['film-a.json', 'film-a.wav', 'film-b.json', 'film-b.wav']
        // A stand-in with the cut list of a plan beside the film's own: the same cut, with the plan's name in it.
        const withPlan = (name: unknown = 'trial-1'): FinalArgs & { root: string; planCut: Cut; planFile: string; own: string } => {
          const s = standIn()
          const planCut = { ...gateCut(), plan: name } as Cut
          const planFile = path.join(s.root, 'cut', 'trial-1', 'CUTLIST.json')
          fs.mkdirSync(path.dirname(planFile), { recursive: true })
          fs.writeFileSync(planFile, JSON.stringify(planCut))
          return { ...s, planCut, planFile, own: path.join(s.dir, 'trial-1') }
        }
        const plainOf = (s: FinalArgs & { root: string; planCut: Cut; planFile: string; own: string }): FinalArgs => {
          const { root: _root, planCut: _planCut, planFile: _planFile, own: _own, ...plain } = s
          return plain
        }
        // The film's own finals, each the old file it was.
        const filmStands = (s: { dir: string }): void => {
          for (const [name, text] of Object.entries(OLD)) expect(fs.readFileSync(path.join(s.dir, name), 'utf8'), name).toBe(text)
        }
        const refusal = (run: () => unknown): string => {
          try {
            run()
          } catch (e) {
            expect(e).toBeInstanceOf(F.Refusal)
            return (e as Error).message
          }
          return 'it was not refused'
        }

        it("a plan's cut list is mixed into a folder named after the plan and gated as the film is, and the film's finals and its line of the ledger stand", () => {
          const s = withPlan()
          const films = F.finalMix({ ...plainOf(s), cut: s.planCut, cutFile: s.planFile })
          expect(films.map((f) => f.record.file)).toEqual(['film-b.wav', 'film-a.wav'])
          expect(F.gateProblem(films[1]!.record, s.planCut)).toBeNull()
          // The plan's films, each the bytes its record names, in the plan's folder, and the film's finals as they were.
          expect(fs.readdirSync(s.own).sort()).toEqual(NEW)
          for (const f of films) expect(shaOf(path.join(s.own, f.record.file)), f.record.file).toBe(f.record.sha256)
          expect(fs.readdirSync(s.dir).sort()).toEqual([...Object.keys(OLD), 'trial-1'].sort())
          filmStands(s)
          // Each record names the plan, the file its cut list was read from and that file's sha256.
          for (const f of films) expect((f.record as unknown as Record2).cutlist, f.record.file).toMatchObject({ plan: 'trial-1', file: at(s.planFile), sha256: shaOf(s.planFile) })
          // The ledger: the film's line as it was, and a line of its own for each of the plan's two films.
          const ledger = (): Record<string, { sha256: string }> => (JSON.parse(fs.readFileSync(s.ledgerFile, 'utf8')) as { mixes: Record<string, { sha256: string }> }).mixes
          expect(Object.keys(ledger()).sort()).toEqual(['audio/final/film-a.wav', at(path.join(s.own, 'film-a.wav')), at(path.join(s.own, 'film-b.wav'))].sort())
          expect(ledger()['audio/final/film-a.wav']).toEqual({ sha256: 'old' })
          expect(ledger()[at(path.join(s.own, 'film-a.wav'))]!.sha256).toBe(films[1]!.record.sha256)
          expect(ledger()[at(path.join(s.own, 'film-b.wav'))]!.sha256).toBe(films[0]!.record.sha256)
          // Then the film's own final mix, from the film's cut list: its finals are replaced, its record names no plan,
          // and the plan's four files and two lines are what they were.
          const kept2 = NEW.map((n) => shaOf(path.join(s.own, n)))
          const own = F.finalMix(plainOf(s))
          expect(fs.readdirSync(s.dir).sort()).toEqual([...NEW, 'trial-1'].sort())
          for (const f of own) expect(shaOf(path.join(s.dir, f.record.file)), f.record.file).toBe(f.record.sha256)
          for (const f of own) expect(Object.keys((f.record as unknown as Record2).cutlist).sort(), f.record.file).toEqual(['frameCount', 'seconds', 'sha256', 'source'])
          expect(NEW.map((n) => shaOf(path.join(s.own, n)))).toEqual(kept2)
          expect(ledger()[at(path.join(s.own, 'film-a.wav'))]!.sha256).toBe(films[1]!.record.sha256)
          // The same cut under another name mixes the same samples: the plan's name moves the files and nothing in them.
          expect(own.map((f) => f.record.sha256)).toEqual(films.map((f) => f.record.sha256))
        }, SLOW)

        it("the tool mixes a plan's cut list with --cut FILE, says the plan and the file, and leaves the film's finals", () => {
          const s = withPlan()
          const r = toolWith(s.root, [...typed(), '--cut', s.planFile])
          expect(r.err).toEqual([])
          expect(r.status).toBe(0)
          expect(r.out[0]).toBe(`the cut list of plan trial-1: ${at(s.planFile)}`)
          expect(r.out.at(-1)).toMatch(/^ {2}the gate of the final mix passed: /)
          expect(fs.readdirSync(s.own).sort()).toEqual(NEW)
          expect(fs.readdirSync(s.dir).sort()).toEqual([...Object.keys(OLD), 'trial-1'].sort())
          filmStands(s)
          const film = JSON.parse(fs.readFileSync(path.join(s.own, 'film-a.json'), 'utf8')) as Record2
          expect(shaOf(path.join(s.own, 'film-a.wav'))).toBe(film.sha256)
          expect(film.cutlist).toMatchObject({ plan: 'trial-1', file: at(s.planFile), sha256: shaOf(s.planFile) })
        }, SLOW)

        it('the tool refuses --cut with a file that names no plan, a cut list of the film that names one, and a name that is no folder, each before a sound is read', () => {
          const s = withPlan('../x')
          const before = listing(s.root)
          const one = (more: string[], line: string): void => {
            const r = toolWith(s.root, [...typed(), ...more])
            expect(r.err, more.join(' ')).toEqual([line])
            expect(r.out, more.join(' ')).toEqual([])
            expect(r.status, more.join(' ')).toBe(1)
            expect(listing(s.root), more.join(' ')).toEqual(before)
          }
          // The film's own cut list handed to --cut: it names no plan.
          one(['--cut', s.cutFile], `${at(s.cutFile)} names no plan (its "plan" is null, and a plan's name is small letters, digits and hyphens, the first no hyphen, at most 64 of them): --cut is for the cut list of a plan, and the config's film is mixed without it. Nothing was read or written.`)
          // A plan whose name would climb out of the folder of the finals.
          one(['--cut', s.planFile], `${at(s.planFile)} names no plan (its "plan" is "../x", and a plan's name is small letters, digits and hyphens, the first no hyphen, at most 64 of them): --cut is for the cut list of a plan, and the config's film is mixed without it. Nothing was read or written.`)
          one(['--cut'], '--cut takes a file: the cut list of a plan, as npm run cut -- --plan writes it')
          one(['--cut', path.join(s.root, 'cut', 'none.json')], `no such file: ${path.join(s.root, 'cut', 'none.json')}`)
          // The library says the same where it is called with such a cut, and leaves every file.
          expect(refusal(() => F.finalMix({ ...plainOf(s), cut: s.planCut, cutFile: s.planFile }))).toBe('the cut list names a plan whose name is no folder\'s ("../x"): a plan\'s name is small letters, digits and hyphens, the first no hyphen, at most 64 of them')
          untouched(s)
          // A plan's cut list at the place of the film's own, mixed without --cut.
          fs.writeFileSync(s.cutFile, JSON.stringify({ ...gateCut(), plan: 'trial-1' }))
          const then = listing(s.root)
          const r = toolWith(s.root, typed())
          expect(r.err).toEqual([`${at(s.cutFile)} names a plan ("trial-1"): the film's own cut list names none. A plan's cut list is mixed with --cut FILE. Nothing was read or written.`])
          expect([r.status, r.out]).toEqual([1, []])
          expect(listing(s.root)).toEqual(then)
        }, SLOW)

        it("the name of a plan is what the cut's tool takes as the id of a plan, small letters, digits and hyphens, the first no hyphen, and at most 64 of them", async () => {
          // The rule of the cut's tool, so that every plan it cuts can be mixed. tools/cut.mjs reads the file of a plan
          // with readPlan of tools/lib/drawn.mjs, and that reader refuses an id that is not small letters, digits and
          // hyphens, the first no hyphen. The reader itself is asked which ids it takes, with the file of a plan that
          // holds an id and no shot. No text of the cut's tool is read: the place of the rule's words moved once (the
          // cut's order 461, point 5-4, out of tools/cut.mjs), and what the tool takes did not.
          const { readPlan } = (await import('../tools/lib/drawn.mjs')) as unknown as { readPlan: (file: string) => { plan: { id: unknown } } }
          expect(typeof readPlan).toBe('function')
          const planOfOneId = path.join(dir, 'plan-of-one-id.json')
          const taken = (id: unknown): boolean => {
            fs.writeFileSync(planOfOneId, JSON.stringify({ id, shots: [] }))
            try {
              return readPlan(planOfOneId).plan.id === id
            } catch {
              return false
            }
          }
          for (const good of ['cine-1', 'trial-451', 'a', '7', 'a-b-c', 'a--b', 'a-', 'x'.repeat(64)]) {
            expect(taken(good), good).toBe(true)
            expect(P.planName({ plan: good }), good).toBe(good)
          }
          // What the cut's tool refuses is no name of a plan here either. One bound is the mix's own: a name is a
          // folder's, so it has at most 64 characters, and a longer id, which the cut's tool takes, is refused here
          // in a plain line.
          const long = 'x'.repeat(65)
          for (const bad of ['', '../x', 'a/b', 'a\\b', '.', '..', 'A', 'cine_1', '-a', '-', 'a b', 'a.b', 'a\n', long, null, 7, true, ['cine-1'], { id: 'cine-1' }]) {
            expect(P.planName({ plan: bad }), JSON.stringify(bad)).toBeNull()
            expect(taken(bad), JSON.stringify(bad)).toBe(bad === long)
          }
          expect(P.planName({})).toBeNull()
          expect(P.planName(null)).toBeNull()
          expect(P.planName(gateCut())).toBeNull()
        }, SLOW)

        it("a plan's publication that was interrupted stops the film's final mix, the plan's own, another plan's and a candidate's, and changes nothing", () => {
          const s = withPlan()
          // The run that dies: the plan's final mix in a process of its own, killed as its first file has taken its place.
          const code = [
            "import fs from 'node:fs'",
            "import { finalMix } from './tools/lib/finalmix.mjs'",
            'const a = JSON.parse(process.env.FINAL_MIX_ARGS)',
            "finalMix({ ...a, cut: JSON.parse(fs.readFileSync(a.cutFile, 'utf8')), measure: () => ({ lufs: -16, lra: 5, truePeakDb: -1 }), moved: () => process.kill(process.pid, 'SIGKILL') })",
          ].join('\n')
          const { cut: _cut, measure: _measure, ...plain } = plainOf(s)
          const died = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: { ...process.env, FINAL_MIX_ARGS: JSON.stringify({ ...plain, cutFile: s.planFile }) } })
          expect([died.status, died.signal]).toEqual([null, 'SIGKILL'])
          // Its marker lies in the plan's folder and not beside the film's finals; its lock is the destination's own.
          const marker = path.join(s.own, G.MARKER_NAME)
          expect(fs.existsSync(marker)).toBe(true)
          expect(fs.existsSync(path.join(s.dir, G.MARKER_NAME))).toBe(false)
          expect((JSON.parse(fs.readFileSync(path.join(s.dir, G.LOCK_NAME), 'utf8')) as { pid: number }).pid).toBe(died.pid)
          expect(fs.existsSync(path.join(s.own, G.LOCK_NAME))).toBe(false)
          const named = JSON.parse(fs.readFileSync(marker, 'utf8')) as Marker
          expect(named.files.map((f) => f.final)).toEqual(['film-b.wav', 'film-b.json', 'film-a.wav', 'film-a.json', '../../RECORDS.json'])
          filmStands(s)
          expect(fs.readFileSync(s.ledgerFile, 'utf8')).toBe(OLD_LEDGER)
          // The film's final mix, the tool as it is run: it takes the dead run's lock over, finds the plan's marker and
          // stops with one line that names it. No file changes but the lock, which it gave back.
          const before = listing(s.root, false)
          const next = toolWith(s.root, typed())
          expect(next.status).toBe(1)
          expect(next.err.length).toBe(1)
          const start = `a publication of the final mix was interrupted (marker ${at(marker)}, written ${named.time}), so this run mixed nothing: film-b.wav: the new one stands; `
          expect(next.err[0]!.startsWith(`the final mix is refused: ${start}`)).toBe(true)
          expect(next.err[0]!.endsWith('. Nothing in audio/final/ and no record was replaced.')).toBe(true)
          const after = before.filter((l) => !l.includes(G.LOCK_NAME))
          expect(listing(s.root, false)).toEqual(after)
          // The plan's own next run, another plan's, and a candidate's way to the ledger: the same marker, the same stop.
          const quiet = { say: (): void => {} }
          for (const cut of [s.planCut, { ...gateCut(), plan: 'trial-2' } as Cut, gateCut()]) {
            const line = refusal(() => G.finalMix({ ...plainOf(s), ...quiet, cut, cutFile: s.planFile }))
            expect(line.startsWith(start), String((cut as { plan?: string }).plan)).toBe(true)
            expect(listing(s.root, false)).toEqual(after)
          }
          let ran = 0
          expect(refusal(() => P.underFinalLock(() => void ran++, { dir: s.dir, ledgerFile: s.ledgerFile, ...quiet })).startsWith(start)).toBe(true)
          expect(ran).toBe(0)
          expect(listing(s.root, false)).toEqual(after)
          // A person takes the marker and the files beside away: the film is mixed anew, and then the plan.
          fs.rmSync(marker)
          for (const f of named.files) fs.rmSync(path.resolve(s.own, f.staged), { force: true })
          const film = G.finalMix({ ...plainOf(s), ...quiet })
          for (const f of film) expect(shaOf(path.join(s.dir, f.record.file)), f.record.file).toBe(f.record.sha256)
          const plan = G.finalMix({ ...plainOf(s), ...quiet, cut: s.planCut, cutFile: s.planFile })
          for (const f of plan) expect(shaOf(path.join(s.own, f.record.file)), f.record.file).toBe(f.record.sha256)
          expect(fs.readdirSync(s.own).sort()).toEqual(NEW)
        }, SLOW)

        // The reviewer's first SHOULD on order 446. Before this order each of these was an error of the language.
        it('a saved file that is no cut list is one plain line of the hold, whatever it holds', async () => {
          // First through the tool as it is run: an exit code of 1, the one line, nothing on the other stream, nothing
          // written. Before this order the first of these said: Cannot read properties of null (reading 'opening').
          const s = standIn()
          const tail = 'Run npm run cut, then mix again. Nothing was read, drawn or written.'
          const held = (text: string, line: string | RegExp): void => {
            fs.writeFileSync(s.cutFile, text)
            const before = listing(s.root)
            const r = toolWith(s.root, typed())
            expect(r.err.length, text.slice(0, 40)).toBe(1)
            if (typeof line === 'string') expect(r.err[0], text.slice(0, 40)).toBe(line)
            else expect(r.err[0], text.slice(0, 40)).toMatch(line)
            expect([r.status, r.out], text.slice(0, 40)).toEqual([1, []])
            expect(listing(s.root), text.slice(0, 40)).toEqual(before)
          }
          held('null', `cut/CUTLIST.json is not the cut of this config: the saved file holds no cut list: its JSON is null. ${tail}`)
          const noList = savedCut() as unknown as { opening: { cues: unknown } }
          noList.opening.cues = { riser: 1 }
          held(JSON.stringify(noList), `cut/CUTLIST.json is not the cut of this config: the opening of the saved cut holds no list of cues: its "cues" is an object. ${tail}`)
          held('{ "fps": 60, "opening": ', /^cut\/CUTLIST\.json is not the cut of this config: the saved file cannot be read as JSON \(.+\)\. Run npm run cut, then mix again\. Nothing was read, drawn or written\.$/)
          // Then every shape by itself.
          expect(S.shapeDifference(savedCut())).toBeNull()
          expect(S.shapeDifference(null)).toBe('the saved file holds no cut list: its JSON is null')
          expect(S.shapeDifference([])).toBe('the saved file holds no cut list: its JSON is a list')
          expect(S.shapeDifference('cut')).toBe('the saved file holds no cut list: its JSON is a text')
          expect(S.shapeDifference(7)).toBe('the saved file holds no cut list: its JSON is a number')
          expect(S.shapeDifference({})).toBe('the saved cut holds no opening: its "opening" is not there')
          expect(S.shapeDifference({ opening: null })).toBe('the saved cut holds no opening: its "opening" is null')
          expect(S.shapeDifference({ opening: [] })).toBe('the saved cut holds no opening: its "opening" is a list')
          expect(S.shapeDifference({ opening: {} })).toBe('the opening of the saved cut holds no list of cues: its "cues" is not there')
          expect(S.shapeDifference({ opening: { cues: {} } })).toBe('the opening of the saved cut holds no list of cues: its "cues" is an object')
          expect(S.shapeDifference({ opening: { cues: 'none' } })).toBe('the opening of the saved cut holds no list of cues: its "cues" is a text')
          expect(S.shapeDifference({ opening: { cues: null } })).toBe('the opening of the saved cut holds no list of cues: its "cues" is null')
          expect(S.shapeDifference({ opening: { cues: [{ cue: 'riser' }, null] } })).toBe("entry 2 of the opening's cues in the saved cut is no cue: it is null")
          expect(S.shapeDifference({ opening: { cues: [7] } })).toBe("entry 1 of the opening's cues in the saved cut is no cue: it is a number")
          // The comparison itself gives the same lines and throws nothing, called with any of them.
          const fresh = await K.freshOpening()
          for (const odd of [null, [], 7, {}, { opening: null }, { opening: {} }, { opening: { cues: {} } }, { opening: { cues: [null] } }]) expect(S.timingDifference(fresh, odd), JSON.stringify(odd)).toBe(S.shapeDifference(odd))
        }, SLOW)

        // The reviewer's second SHOULD on order 446. The mix lays a cue at the gain its entry carries, and the hold did
        // not look at that gain: a riser with a gain written into the saved cut passed and was mixed that much louder.
        it('a gain written into a cue of the saved opening is a difference: on the riser, on a key, on a tick and on Send', async () => {
          const fresh = await K.freshOpening()
          const changed = (f: (c: SavedCut) => void): string | null => {
            const c = savedCut()
            f(c)
            return K.timingDifference(fresh, c)
          }
          expect(changed(() => {})).toBeNull()
          const riser = savedCut().opening.cues.find((c) => c.cue === 'riser')!
          const no = 'in the saved cut, and no gain of its own (gainDb) in the cut the config gives'
          expect(changed((c) => void (c.opening.cues.find((e) => e.cue === 'riser')!.gainDb = 6))).toBe(`the riser of the opening (frame ${riser.frame}) carries a gain of its own of 6 dB (gainDb) ${no}`)
          expect(changed((c) => void (c.opening.cues.find((e) => e.cue === 'riser')!.gainDb = 0))).toBe(`the riser of the opening (frame ${riser.frame}) carries a gain of its own of 0 dB (gainDb) ${no}`)
          expect(changed((c) => void (c.opening.cues.find((e) => e.cue === 'riser')!.gainDb = '6'))).toBe(`the riser of the opening (frame ${riser.frame}) carries a gain of its own of "6" dB (gainDb) ${no}`)
          expect(changed((c) => void (c.opening.cues.filter((e) => e.cue === 'key-tap')[4]!.gainDb = -3))).toMatch(/^key 5 of the opening \(frame \d+\) carries a gain of its own of -3 dB \(gainDb\) in the saved cut, and no gain of its own \(gainDb\) in the cut the config gives$/)
          expect(changed((c) => void (c.opening.cues.filter((e) => e.cue === 'ui-level')[1]!.gainDb = 1.5))).toMatch(/^tick of the level change 2 of the opening \(frame \d+\) carries a gain of its own of 1\.5 dB \(gainDb\) in the saved cut/)
          expect(changed((c) => void (c.opening.cues.find((e) => e.cue === 'ui-send')!.gainDb = -1))).toMatch(/^Send of the opening \(frame \d+\) carries a gain of its own of -1 dB \(gainDb\) in the saved cut/)
          // A frame that differs is still named first, and so is a time.
          expect(changed((c) => void Object.assign(c.opening.cues.find((e) => e.cue === 'riser')!, { gainDb: 6, frame: riser.frame + 2 }))).toMatch(/^the riser of the opening is on frame \d+ in the saved cut, and on frame \d+ in the cut the config gives$/)
          // Through the tool as it is run, with the gains typed that let this stand-in pass its gate: the riser 6 dB up
          // and nothing else changed. Before this order the command exited 0 and published that film.
          const s = standIn()
          const saved = savedCut()
          saved.opening.cues.find((c) => c.cue === 'riser')!.gainDb = 6
          fs.writeFileSync(s.cutFile, JSON.stringify(saved))
          const before = listing(s.root)
          const r = toolWith(s.root, typed())
          expect(r.err).toEqual([`cut/CUTLIST.json is not the cut of this config: the riser of the opening (frame ${riser.frame}) carries a gain of its own of 6 dB (gainDb) ${no}. Run npm run cut, then mix again. Nothing was read, drawn or written.`])
          expect([r.status, r.out]).toEqual([1, []])
          expect(listing(s.root)).toEqual(before)
          untouched(s)
        }, SLOW)

        it("the hold names a plan's file as the plan's and says how such a file is made again", async () => {
          const fresh = await K.freshOpening()
          const s = standIn()
          const file = path.join(s.root, 'cut', 'trial-1', 'CUTLIST.json')
          fs.mkdirSync(path.dirname(file), { recursive: true })
          const good = { ...savedCut(), plan: 'trial-1' }
          fs.writeFileSync(file, JSON.stringify(good))
          await expect(S.holdSavedCut(file, fresh)).resolves.toMatchObject({ plan: 'trial-1' })
          const late = JSON.parse(JSON.stringify(good)) as SavedCut
          const riser = late.opening.cues.find((c) => c.cue === 'riser')!
          riser.frame += 2
          fs.writeFileSync(file, JSON.stringify(late))
          await expect(S.holdSavedCut(file, fresh)).rejects.toThrow(`the cut list of plan "trial-1" is not the cut of this config: the riser of the opening is on frame ${riser.frame} in the saved cut, and on frame ${riser.frame - 2} in the cut the config gives. Run npm run cut -- --plan with the plan's file, then mix again. Nothing was read, drawn or written.`)
          // The film's own file is named as before.
          fs.writeFileSync(s.cutFile, JSON.stringify({ ...late, plan: undefined }))
          await expect(S.holdSavedCut(s.cutFile, fresh)).rejects.toThrow(`cut/CUTLIST.json is not the cut of this config: the riser of the opening is on frame ${riser.frame} in the saved cut, and on frame ${riser.frame - 2} in the cut the config gives. Run npm run cut, then mix again. Nothing was read, drawn or written.`)
        }, SLOW)
      })

      // Order 370, rulings 2 to 6.
      describe('the lock given back whatever the cleanup does, a record that is not trusted, a folder that is closed, the two ways on, and the other writer of the ledger (order 370)', () => {
        type Ledger = { mixes: Record<string, unknown> }
        type Under = { dir: string; ledgerFile: string; again?: string; say?: (line: string) => void }
        const H = finalmixLib as unknown as { lockProblem(lock: unknown): string | null; underFinalLock<T>(work: (replace: (change: (ledger: Ledger) => void) => void) => T, o: Under): T }
        const at = (file: string): string => path.relative(process.cwd(), file).split(path.sep).join('/')
        const lockOf = (s: { dir: string }): string => path.join(s.dir, G.LOCK_NAME)
        const quiet = (s: FinalArgs): More => ({ ...s, say: () => {} })
        const refusal = (run: () => unknown): string => {
          try {
            run()
          } catch (e) {
            expect(e).toBeInstanceOf(F.Refusal)
            return (e as Error).message
          }
          return 'it was not refused'
        }
        // A run killed as its first file has taken its place, as in the test above: what it left, and what its marker named.
        const killed = (): { s: FinalArgs & { root: string }; marker: string; named: Marker } => {
          const s = standIn()
          const code = [
            "import fs from 'node:fs'",
            "import { finalMix } from './tools/lib/finalmix.mjs'",
            'const a = JSON.parse(process.env.FINAL_MIX_ARGS)',
            "finalMix({ ...a, cut: JSON.parse(fs.readFileSync(a.cutFile, 'utf8')), measure: () => ({ lufs: -16, lra: 5, truePeakDb: -1 }), moved: () => process.kill(process.pid, 'SIGKILL') })",
          ].join('\n')
          const { cut: _cut, measure: _measure, root: _root, ...plain } = s
          const died = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: { ...process.env, FINAL_MIX_ARGS: JSON.stringify(plain) } })
          expect([died.status, died.signal]).toEqual([null, 'SIGKILL'])
          const marker = path.join(s.dir, G.MARKER_NAME)
          return { s, marker, named: JSON.parse(fs.readFileSync(marker, 'utf8')) as Marker }
        }

        // Ruling 2. The reviewer's case: a folder stands where film B is staged, so the write fails and the cleanup after it too.
        it('a folder at a staged name: the run ends with its first error, one line names what is left, and no lock is left', () => {
          const s = standIn()
          const staged = path.join(s.dir, 'film-b.new.wav')
          fs.mkdirSync(staged)
          fs.writeFileSync(path.join(staged, 'kept.txt'), 'not the tool to remove')
          const said: string[] = []
          let thrown: unknown = null
          try {
            G.finalMix({ ...s, say: (l) => said.push(l) })
          } catch (e) {
            thrown = e
          }
          // No lock is left, and the old finals and the ledger are as they were; the folder is not the tool's to remove.
          expect(fs.existsSync(lockOf(s))).toBe(false)
          expect(fs.readdirSync(s.dir).sort()).toEqual([...Object.keys(OLD), 'film-b.new.wav'].sort())
          for (const [name, text] of Object.entries(OLD)) expect(fs.readFileSync(path.join(s.dir, name), 'utf8'), name).toBe(text)
          expect(fs.readFileSync(s.ledgerFile, 'utf8')).toBe(OLD_LEDGER)
          expect(fs.readFileSync(path.join(staged, 'kept.txt'), 'utf8')).toBe('not the tool to remove')
          // The first error is the write that met the folder (an open), not the cleanup that met it after (an rm).
          expect(thrown).toBeInstanceOf(Error)
          expect(thrown).not.toBeInstanceOf(F.Refusal)
          expect((thrown as NodeJS.ErrnoException).code).toBe('EISDIR')
          expect((thrown as NodeJS.ErrnoException).syscall).toBe('open')
          const line = `the final mix could not take away ${at(staged)} (a folder, which this tool does not take away): it is left on disk beside the finals. Take it away by hand before the next final mix`
          expect(said).toEqual([line])
          // The tool as it is run: that line, the first error, an exit code of 1, and again no lock.
          const r = toolWith(s.root)
          expect(r.status).toBe(1)
          expect(r.out).toEqual([line])
          expect(r.err.join('\n')).toMatch(/EISDIR: illegal operation on a directory, open /)
          expect(r.err.join('\n')).not.toMatch(/Path is a directory|ERR_FS_EISDIR/)
          expect(fs.existsSync(lockOf(s))).toBe(false)
          expect(fs.readdirSync(s.dir).sort()).toEqual([...Object.keys(OLD), 'film-b.new.wav'].sort())
          expect(fs.readFileSync(s.ledgerFile, 'utf8')).toBe(OLD_LEDGER)
          // With the folder taken away by hand, the final mix runs as ever.
          fs.rmSync(staged, { recursive: true })
          published(s, G.finalMix(s))
        }, SLOW)

        // Ruling 3.
        it('a lock whose record cannot be trusted counts as held: a start that is not a well formed number, a field that is missing', () => {
          const dead = spawnSync(process.execPath, ['-e', '']).pid
          const here = os.hostname()
          const good = { pid: dead, start: '1', host: here, since: '2026-11-29T00:00:00.000Z' }
          const start = 'the start of its process is not a well formed number'
          // Through the final mix. The reviewer's case first: a process that runs, its start written as a number.
          for (const [lock, why] of [
            [{ pid: process.pid, start: 12345, host: here, since: good.since }, start],
            [{ pid: dead, start: 'another moment', host: here, since: good.since }, start],
            [{ pid: dead, host: here, since: good.since }, 'it does not name the start of its process'],
          ] as const) {
            const t = standIn()
            const text = `${JSON.stringify(lock)}\n`
            fs.writeFileSync(lockOf(t), text)
            const before = listing(t.root)
            const none: string[] = []
            expect(refused({ ...t, say: (l: string) => none.push(l) } as More)).toBe(`another final mix holds ${at(lockOf(t))} (a record that cannot be trusted: ${why}), so this run mixed and wrote nothing; if that run is gone, take that file away and run the final mix again`)
            expect(none).toEqual([])
            expect(listing(t.root)).toEqual(before)
            expect(fs.readFileSync(lockOf(t), 'utf8')).toBe(text)
          }
          // The record itself, case by case.
          expect(H.lockProblem(good)).toBeNull()
          expect(H.lockProblem({ ...good, start: null })).toBeNull()
          expect(G.leftByADeadRun(good)).toBe(true)
          const bad: [Record<string, unknown>, string][] = [
            [{ ...good, start: 'another moment' }, start],
            [{ ...good, start: 12345 }, start],
            [{ ...good, start: '12 345' }, start],
            [{ ...good, start: '-5' }, start],
            [{ ...good, start: '1e3' }, start],
            [{ ...good, start: '' }, start],
            [{ ...good, start: undefined }, start],
            [{ pid: dead, host: here, since: good.since }, 'it does not name the start of its process'],
            [{ pid: dead, start: '1', since: good.since }, 'it does not name its machine'],
            [{ pid: dead, start: '1', host: here }, 'it does not name its time'],
            [{ start: '1', host: here, since: good.since }, 'it does not name its process'],
            [{ host: here }, 'it does not name its process, the start of its process, its time'],
            [{ ...good, pid: String(dead) }, 'its process is not a whole number'],
            [{ ...good, pid: 0 }, 'its process is not a whole number'],
            [{ ...good, host: '' }, 'its machine is not a name'],
            [{ ...good, since: 5 }, 'its time is not written'],
          ]
          for (const [lock, why] of bad) {
            expect(H.lockProblem(lock), JSON.stringify(lock)).toBe(why)
            // Held where its process is gone, and held where the process it names runs.
            expect(G.leftByADeadRun(lock), JSON.stringify(lock)).toBe(false)
            const live = { ...lock, pid: process.pid }
            if (H.lockProblem(live) !== null) expect(G.leftByADeadRun(live), JSON.stringify(live)).toBe(false)
          }
          for (const lock of [null, 5, 'text', [good]]) {
            expect(H.lockProblem(lock)).toBe('it is not a record')
            expect(G.leftByADeadRun(lock)).toBe(false)
          }
        }, SLOW)

        // Ruling 4. A folder that a mode closes is open to the system's first user and on Windows, so the case cannot be made there.
        it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a folder of the finals that cannot be written gives one plain line, an exit code of 1 and no stack', () => {
          const s = standIn()
          fs.chmodSync(s.dir, 0o555)
          try {
            const before = listing(s.root)
            const line = `the folder ${at(s.dir)} cannot be written (EACCES), so the lock final-mix.lock could not be made in it and this run mixed and wrote nothing; make that folder writable for the user who runs the mix, then run the final mix again`
            const r = toolWith(s.root)
            expect(r.status).toBe(1)
            expect(r.out).toEqual([])
            expect(r.err).toEqual([`the final mix is refused: ${line}. Nothing in audio/final/ and no record was replaced.`])
            expect(refused(s)).toBe(line)
            expect(listing(s.root)).toEqual(before)
          } finally {
            fs.chmodSync(s.dir, 0o755)
          }
          published(s, G.finalMix(s))
        }, SLOW)

        // Ruling 5, the second way: the moves are finished by hand exactly as the line says them.
        it('the second way of an interrupted publication: each staged file checked against the marker and moved as the line says, and the finals are the new ones', () => {
          const { s, marker, named } = killed()
          const line = refused(quiet(s))
          const lead = 'Two, finish by hand, in this order: '
          expect(line).toContain(lead)
          const steps = line.slice(line.indexOf(lead) + lead.length).split('; ')
          expect(steps.length).toBe(named.files.length)
          for (const step of steps.slice(0, -1)) {
            const m = /^check that the sha256 of (.+) is ([0-9a-f]{64}), then move it onto (.+)$/.exec(step)
            expect(m, step).not.toBeNull()
            expect(shaOf(m![1]!), step).toBe(m![2])
            fs.renameSync(m![1]!, m![3]!)
          }
          expect(steps.at(-1)).toBe(`remove ${at(marker)}`)
          fs.rmSync(marker)
          // Every final is the one the marker named, the ledger among them; nothing is staged, and no marker and no lock is left.
          for (const f of named.files) expect(shaOf(path.resolve(s.dir, f.final)), f.final).toBe(f.sha256)
          expect(listing(s.root).filter((l) => l.includes('.new.') || l.includes('final-mix.'))).toEqual([])
          expect(fs.readdirSync(s.dir).sort()).toEqual(['film-a.json', 'film-a.wav', 'film-b.json', 'film-b.wav'])
          published(s, G.finalMix(s))
        }, SLOW)

        // Ruling 5: every staged file that is on disk is named, also one whose final already matches; a staged file that
        // is not the marker's closes the second way; and so does a marker that cannot be read.
        it('names every staged file still on disk, also one whose final already matches, and closes the second way where a staged file cannot be trusted', () => {
          const { s, marker, named } = killed()
          const name = (n: string): string => at(path.resolve(s.dir, n))
          // The reviewer's case: film B is the new one already, and a file of the same bytes is staged beside it.
          fs.copyFileSync(path.join(s.dir, 'film-b.wav'), path.join(s.dir, 'film-b.new.wav'))
          const before = listing(s.root, false).filter((l) => !l.includes(G.LOCK_NAME))
          const one = refused(quiet(s))
          expect(one).toContain('so this run mixed nothing: film-b.wav: the new one stands, and film-b.new.wav is still beside it; film-b.json: the old one stands, the new one is beside it as film-b.new.json; ')
          expect(one).toContain(`One, discard: remove ${name(G.MARKER_NAME)}, ${name('film-b.new.wav')}, ${name('film-b.new.json')}, ${name('film-a.new.wav')}, ${name('film-a.new.json')} and ${name('../RECORDS.new.json')}, then run the final mix again, which makes every final anew. `)
          expect(one).toContain(`Two, finish by hand, in this order: remove ${name('film-b.new.wav')}, whose final ${name('film-b.wav')} already is the new one; check that the sha256 of ${name('film-b.new.json')} is ${named.files[1]!.sha256}, then move it onto ${name('film-b.json')}; `)
          expect(one.endsWith(`; remove ${name(G.MARKER_NAME)}`)).toBe(true)
          expect(listing(s.root, false)).toEqual(before)
          // A staged film A of other bytes, and its staged record gone: the second way is closed, and the line says why.
          fs.writeFileSync(path.join(s.dir, 'film-a.new.wav'), 'not the staged film A')
          fs.rmSync(path.join(s.dir, 'film-a.new.json'))
          const two = refused(quiet(s))
          expect(two).toContain('film-a.wav: the old one stands, film-a.new.wav beside it is not the file the marker names; film-a.json: the old one stands, the new one is not beside it; ')
          expect(two).toContain(`One, discard: remove ${name(G.MARKER_NAME)}, ${name('film-b.new.wav')}, ${name('film-b.new.json')}, ${name('film-a.new.wav')} and ${name('../RECORDS.new.json')}, then run the final mix again, which makes every final anew. `)
          expect(two.endsWith(`Two, finish by hand, is closed here: ${name('film-a.new.wav')} is not the file the marker names (its sha256 is ${shaOf(path.join(s.dir, 'film-a.new.wav'))}, the marker names ${named.files[2]!.sha256}); ${name('film-a.new.json')} is not on disk`)).toBe(true)
          expect(two).not.toContain('Two, finish by hand, in this order')
          // A marker that cannot be read: the staged files are found by their names, and only the first way is open.
          fs.writeFileSync(marker, '{ "files": [')
          const three = refused(quiet(s))
          expect(three).toBe(`a publication of the final mix was interrupted, and its marker ${name(G.MARKER_NAME)} cannot be read, so this run mixed nothing. This tool finishes nothing by itself: a person takes one of two ways. One, discard: remove ${name(G.MARKER_NAME)}, ${name('film-a.new.wav')}, ${name('film-b.new.json')}, ${name('film-b.new.wav')} and ${name('../RECORDS.new.json')}, then run the final mix again, which makes every final anew. Two, finish by hand, is closed here: without the marker no staged file can be checked`)
          // The first way, taken as the line says: every file it names is removed, and the final mix makes every final anew.
          const lead = 'One, discard: remove '
          const names = three.slice(three.indexOf(lead) + lead.length, three.indexOf(', then run the final mix again')).split(/, | and /)
          expect(names.length).toBe(5)
          for (const n of names) fs.rmSync(n)
          expect(listing(s.root).filter((l) => l.includes('.new.') || l.includes('final-mix.'))).toEqual([])
          published(s, G.finalMix(s))
        }, SLOW)

        // Ruling 6: the helper the candidate mix writes its line of the ledger through.
        it('another writer of the ledger works under the lock and replaces the ledger by a move; held, or after an interrupted publication, it is refused before it works', () => {
          const s = standIn()
          const o = { dir: s.dir, ledgerFile: s.ledgerFile, again: 'run the mix again', say: () => {} }
          // A second name of the old ledger: a ledger written in place would change what this name reads; one moved into place does not.
          const second = path.join(s.root, 'the-ledger-as-it-was.json')
          fs.linkSync(s.ledgerFile, second)
          let during: string[] = []
          const got = H.underFinalLock((replace) => {
            during = fs.readdirSync(s.dir)
            replace((ledger) => void (ledger.mixes['audio/mix/blockout.wav'] = { sha256: 'new' }))
            return 'worked'
          }, o)
          expect(got).toBe('worked')
          expect(during).toContain(G.LOCK_NAME)
          expect(fs.existsSync(lockOf(s))).toBe(false)
          expect(JSON.parse(fs.readFileSync(s.ledgerFile, 'utf8'))).toEqual({ version: 1, takes: [], kept: [], pack: null, mixes: { 'audio/final/film-a.wav': { sha256: 'old' }, 'audio/mix/blockout.wav': { sha256: 'new' } } })
          expect(fs.readFileSync(second, 'utf8')).toBe(OLD_LEDGER)
          expect(fs.existsSync(F.besideOf(s.ledgerFile))).toBe(false)
          expect(fs.readdirSync(s.dir).sort()).toEqual(Object.keys(OLD).sort())
          // Work that throws gives the lock back and leaves the ledger.
          const was = fs.readFileSync(s.ledgerFile, 'utf8')
          expect(() =>
            H.underFinalLock(() => {
              throw new Error('the work broke (a test said so)')
            }, o),
          ).toThrow('the work broke (a test said so)')
          expect(fs.existsSync(lockOf(s))).toBe(false)
          expect(fs.readFileSync(s.ledgerFile, 'utf8')).toBe(was)
          // Under a held lock: refused before the work is called, and no byte and no time changed.
          const t = standIn()
          const held = `${JSON.stringify({ pid: process.pid, start: null, host: os.hostname(), since: 'then' })}\n`
          fs.writeFileSync(lockOf(t), held)
          let worked = 0
          let before = listing(t.root)
          expect(refusal(() => H.underFinalLock(() => worked++, { ...o, dir: t.dir, ledgerFile: t.ledgerFile }))).toBe(`another final mix holds ${at(lockOf(t))} (process ${process.pid} on this machine, since then), so this run mixed and wrote nothing; if that run is gone, take that file away and run the mix again`)
          expect(worked).toBe(0)
          expect(listing(t.root)).toEqual(before)
          expect(fs.readFileSync(lockOf(t), 'utf8')).toBe(held)
          // After an interrupted publication: refused too, and the staged ledger of that publication is not written over.
          fs.rmSync(lockOf(t))
          fs.writeFileSync(path.join(t.dir, G.MARKER_NAME), JSON.stringify({ time: 'then', files: [{ staged: '../RECORDS.new.json', final: '../RECORDS.json', sha256: A.sha256(Buffer.from('the staged ledger')) }], drops: [] }))
          fs.writeFileSync(F.besideOf(t.ledgerFile), 'the staged ledger')
          before = listing(t.root, false)
          expect(refusal(() => H.underFinalLock(() => worked++, { ...o, dir: t.dir, ledgerFile: t.ledgerFile }))).toMatch(/^a publication of the final mix was interrupted \(marker .*final-mix\.publishing\.json, written then\), so this run mixed nothing: \.\.\/RECORDS\.json: the old one stands, the new one is beside it as \.\.\/RECORDS\.new\.json\. This tool finishes nothing by itself: a person takes one of two ways\. One, discard: /)
          expect(worked).toBe(0)
          expect(listing(t.root, false)).toEqual(before)
          expect(fs.readFileSync(F.besideOf(t.ledgerFile), 'utf8')).toBe('the staged ledger')
        }, SLOW)

        it('the candidate mix of the tool goes through that helper, and no other writer of the ledger is in it', () => {
          const mix = fs.readFileSync(path.join('tools', 'mix.mjs'), 'utf8')
          expect(mix).toContain('m = underFinalLock(')
          expect(mix).toContain('replaceLedger((ledger) => void (ledger.mixes[mixed.ledger[0]] = mixed.ledger[1]))')
          expect(mix).not.toMatch(/writeLedger|readLedger|writeJson/)
          // The mix of the candidate stands inside the work that runs under the lock.
          expect(mix.indexOf('const mixed = mixOne(')).toBeGreaterThan(mix.indexOf('m = underFinalLock('))
          expect(mix.split('mixOne(').length - 1).toBe(1)
        })

        // Order 378. What the reading of order 370's mend left open, all three in tools/lib/finalmix.mjs.
        describe('what the cleanup says cannot throw, a start with a zero in front, and what is no file at a staged name (order 378)', () => {
          // A mode closes nothing to the system's first user, and Windows has no such modes: such a case cannot be made there.
          const noModes = process.platform === 'win32' || process.getuid?.() === 0
          const since = '2026-11-29T00:00:00.000Z'
          const oldStand = (s: { dir: string; ledgerFile: string }): void => {
            for (const [name, text] of Object.entries(OLD)) expect(fs.readFileSync(path.join(s.dir, name), 'utf8'), name).toBe(text)
            expect(fs.readFileSync(s.ledgerFile, 'utf8')).toBe(OLD_LEDGER)
          }
          // The final mix of the library in a process of its own, as the tool runs it: nothing catches what it throws.
          const alone = (s: FinalArgs & { root: string }): { status: number | null; out: string[]; err: string[] } => {
            const code = [
              "import fs from 'node:fs'",
              "import { finalMix } from './tools/lib/finalmix.mjs'",
              'const a = JSON.parse(process.env.FINAL_MIX_ARGS)',
              "finalMix({ ...a, cut: JSON.parse(fs.readFileSync(a.cutFile, 'utf8')), measure: () => ({ lufs: -16, lra: 5, truePeakDb: -1 }) })",
            ].join('\n')
            const { cut: _cut, measure: _measure, root: _root, ...plain } = s
            const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', env: { ...process.env, FINAL_MIX_ARGS: JSON.stringify(plain) } })
            const lines = (t: string): string[] => t.split('\n').filter((l) => l !== '')
            return { status: r.status, out: lines(r.stdout), err: lines(r.stderr) }
          }

          // Ruling 1 (a). The reviewer's probe: the ledger's staged name is a link that leads into a folder this user cannot
          // enter, the folder the link stands in cannot be written, and the folder of the finals can.
          it.skipIf(noModes)("a link at a staged name that leads where this user cannot enter: the run ends with the write's own error, one line names the link, and no lock is left", () => {
            for (const how of ['in this process', 'in a process of its own'] as const) {
              const s = standIn()
              const audio = path.dirname(s.ledgerFile)
              const link = path.join(audio, 'RECORDS.new.json')
              const closedTo = `${s.root}-closed`
              fs.mkdirSync(closedTo)
              fs.symlinkSync(path.join(closedTo, 'inside.json'), link)
              fs.chmodSync(closedTo, 0o000)
              fs.chmodSync(audio, 0o555)
              try {
                // The write's own error, word for word: the same open made here, with no final mix around it.
                let own = 'the open did not fail'
                try {
                  fs.writeFileSync(link, '')
                } catch (e) {
                  own = (e as Error).message
                }
                expect(own, how).toBe(`EACCES: permission denied, open '${link}'`)
                const line = `the final mix could not take away ${at(link)} (a link, which could not be removed: EACCES): it is left on disk. Take it away by hand before the next final mix`
                if (how === 'in this process') {
                  const said: string[] = []
                  let thrown: unknown = null
                  try {
                    G.finalMix({ ...s, say: (l) => said.push(l) })
                  } catch (e) {
                    thrown = e
                  }
                  expect(thrown).toBeInstanceOf(Error)
                  expect(thrown).not.toBeInstanceOf(F.Refusal)
                  expect((thrown as Error).message).toBe(own)
                  expect((thrown as NodeJS.ErrnoException).syscall).toBe('open')
                  expect(said).toEqual([line])
                } else {
                  const r = alone(s)
                  expect(r.status).toBe(1)
                  expect(r.out).toEqual([line])
                  expect(r.err.filter((l) => l.startsWith('Error: '))).toEqual([`Error: ${own}`])
                  expect(r.err.join('\n')).toMatch(/syscall: 'open'/)
                  expect(r.err.join('\n')).not.toMatch(/, stat '|syscall: 'stat'/)
                }
                // No lock is left, the old finals and the ledger are as they were, and the link stands where it stood.
                expect(fs.existsSync(lockOf(s)), how).toBe(false)
                expect(fs.readdirSync(s.dir).sort(), how).toEqual(Object.keys(OLD).sort())
                oldStand(s)
                expect(fs.lstatSync(link).isSymbolicLink(), how).toBe(true)
                expect(fs.readdirSync(audio).sort(), how).toEqual(['RECORDS.json', 'RECORDS.new.json', 'final', 'kept'])
              } finally {
                fs.chmodSync(audio, 0o755)
                fs.chmodSync(closedTo, 0o755)
              }
              // With the link taken away by hand, the final mix runs as ever.
              fs.rmSync(link)
              published(s, G.finalMix(s))
            }
          }, SLOW)

          // Ruling 1 (b). Two leftovers, the first of which made the old words throw: both are named in the one line.
          it.skipIf(noModes)('two leftovers, the first a link that cannot be looked through: every staged path is tried, both are named in the one line, and the first error ends the run', () => {
            const s = standIn()
            const first = path.join(s.dir, 'film-b.new.wav')
            const second = path.join(s.dir, 'film-b.new.json')
            const closedTo = `${s.root}-closed`
            fs.mkdirSync(closedTo)
            const said: string[] = []
            let thrown: unknown = null
            let calls = 0
            try {
              try {
                G.finalMix({
                  ...s,
                  say: (l) => said.push(l),
                  // As film B's staged file is measured, the first thing the run does once it is written: a link takes its
                  // place, a folder stands where the record of film B is staged next, and the folder takes no more changes.
                  measure: (file) => {
                    const m = s.measure(file)
                    if (calls++ === 0) {
                      expect(file).toBe(first)
                      fs.rmSync(first)
                      fs.symlinkSync(path.join(closedTo, 'inside.wav'), first)
                      fs.mkdirSync(second)
                      fs.chmodSync(closedTo, 0o000)
                      fs.chmodSync(s.dir, 0o555)
                    }
                    return m
                  },
                })
              } catch (e) {
                thrown = e
              }
              // The first error: the write of film B's record met the folder. Not the look the cleanup took at the link.
              expect(thrown).toBeInstanceOf(Error)
              expect((thrown as NodeJS.ErrnoException).code).toBe('EISDIR')
              expect((thrown as NodeJS.ErrnoException).syscall).toBe('open')
              expect((thrown as NodeJS.ErrnoException).path).toBe(second)
              expect(calls).toBe(1)
              // The lock stands in the folder that takes no changes, so its own line follows: nothing here throws either.
              expect(said).toEqual([
                `the final mix could not take away ${at(first)} (a link, which could not be removed: EACCES), ${at(second)} (a folder, which this tool does not take away): they are left on disk beside the finals. Take them away by hand before the next final mix`,
                `the lock ${at(lockOf(s))} could not be taken away (EACCES): it is left on disk. Take that file away by hand`,
              ])
              expect(fs.lstatSync(first).isSymbolicLink()).toBe(true)
              expect(fs.lstatSync(second).isDirectory()).toBe(true)
            } finally {
              fs.chmodSync(s.dir, 0o755)
              fs.chmodSync(closedTo, 0o755)
            }
            oldStand(s)
            // With the three taken away by hand, as the two lines say, the final mix runs as ever.
            fs.rmSync(first)
            fs.rmdirSync(second)
            fs.rmSync(lockOf(s))
            published(s, G.finalMix(s))
          }, SLOW)

          // Order 386, part 2. The look at a leftover fails itself: the folder the ledger's staged name stands in cannot be
          // searched, so the removal fails and nothing can be learned about what stands there. This holds the guard
          // around that look: without it the look's own error would end the run in place of the write's.
          it.skipIf(noModes)("a staged name in a folder that cannot be searched: the look at it fails too, the run still ends with the write's own error, one line names the stage with the removal's own reason, and no lock is left", () => {
            for (const how of ['in this process', 'in a process of its own'] as const) {
              const made = standIn()
              // The ledger in a folder of its own, apart from the finals and their lock, so that it alone is closed.
              const apart = `${made.root}-ledger`
              fs.mkdirSync(apart)
              const s = { ...made, ledgerFile: path.join(apart, 'RECORDS.json') }
              fs.renameSync(made.ledgerFile, s.ledgerFile)
              const stage = path.join(apart, 'RECORDS.new.json')
              const before = listing(s.root, false)
              fs.chmodSync(apart, 0o000)
              try {
                // The write's own error and the look's, word for word: both made here, with no final mix around them.
                const errorOf = (work: () => void): string => {
                  try {
                    work()
                  } catch (e) {
                    return (e as Error).message
                  }
                  return 'it did not fail'
                }
                const own = errorOf(() => fs.writeFileSync(stage, ''))
                expect(own, how).toBe(`EACCES: permission denied, open '${stage}'`)
                expect(errorOf(() => fs.lstatSync(stage)), how).toBe(`EACCES: permission denied, lstat '${stage}'`)
                const line = `the final mix could not take away ${at(stage)} (it could not be removed: EACCES): it is left on disk. Take it away by hand before the next final mix`
                if (how === 'in this process') {
                  const said: string[] = []
                  let thrown: unknown = null
                  try {
                    G.finalMix({ ...s, say: (l) => said.push(l) })
                  } catch (e) {
                    thrown = e
                  }
                  expect(thrown).toBeInstanceOf(Error)
                  expect(thrown).not.toBeInstanceOf(F.Refusal)
                  expect((thrown as Error).message).toBe(own)
                  expect((thrown as NodeJS.ErrnoException).syscall).toBe('open')
                  expect(said).toEqual([line])
                } else {
                  const r = alone(s)
                  expect(r.status).toBe(1)
                  expect(r.out).toEqual([line])
                  expect(r.err.filter((l) => l.startsWith('Error: '))).toEqual([`Error: ${own}`])
                  expect(r.err.join('\n')).toMatch(/syscall: 'open'/)
                  expect(r.err.join('\n')).not.toMatch(/, lstat '|syscall: 'lstat'/)
                }
                // No lock is left, and nothing stands beside the old finals.
                expect(fs.existsSync(lockOf(s)), how).toBe(false)
                expect(fs.readdirSync(s.dir).sort(), how).toEqual(Object.keys(OLD).sort())
              } finally {
                fs.chmodSync(apart, 0o755)
              }
              // Nothing else changed: the old finals, the ledger alone in its folder, every other file as it was.
              oldStand(s)
              expect(fs.readdirSync(apart), how).toEqual(['RECORDS.json'])
              expect(listing(s.root, false), how).toEqual(before)
              // With the folder open again, the final mix runs as ever.
              published(s, G.finalMix(s))
            }
          }, SLOW)

          // Ruling 1, the search. The file of a takeover is removed in a finally: where that fails, the refusal stands.
          it('a takeover file that cannot be taken away does not take the place of the refusal: one line names it, and it is left on disk', () => {
            const s = standIn()
            const lock = lockOf(s)
            const over = `${lock}.takeover`
            const dead = spawnSync(process.execPath, ['-e', '']).pid
            const here = os.hostname()
            fs.writeFileSync(lock, `${JSON.stringify({ pid: dead, start: '1', host: here, since })}\n`)
            const other = `${JSON.stringify({ pid: process.pid, start: '1', host: here, since: '2026-11-29T00:00:01.000Z' })}\n`
            const real = fs.rmSync
            const said: string[] = []
            // As this run takes the dead lock away another run makes its own, and the takeover file then cannot be removed.
            const spy = vi.spyOn(fs, 'rmSync').mockImplementation((p, o) => {
              if (p === over) throw Object.assign(new Error(`EACCES: permission denied, unlink '${over}'`), { code: 'EACCES', syscall: 'unlink', path: over })
              real(p, o)
              if (p === lock) fs.writeFileSync(lock, other)
            })
            try {
              expect(refused({ ...s, say: (l: string) => said.push(l) } as More)).toBe(`another final mix holds ${at(lock)} (process ${process.pid} on this machine, since 2026-11-29T00:00:01.000Z), so this run mixed and wrote nothing; if that run is gone, take that file away and run the final mix again`)
            } finally {
              spy.mockRestore()
            }
            expect(said).toEqual([`the takeover file ${at(over)} could not be taken away (EACCES): it is left on disk. Take that file away by hand: while it stands, no final mix takes over a lock that a dead run left`])
            expect(fs.existsSync(over)).toBe(true)
            expect(fs.readFileSync(lock, 'utf8')).toBe(other)
            expect(fs.readdirSync(s.dir).sort()).toEqual([...Object.keys(OLD), G.LOCK_NAME, `${G.LOCK_NAME}.takeover`].sort())
            oldStand(s)
          }, SLOW)

          // Ruling 1: a line that cannot be said is lost, and the error of the run is not.
          it('a line of the cleanup that cannot be said takes the place of no error: the run ends with its first error and the lock is given back', () => {
            const s = standIn()
            fs.mkdirSync(path.join(s.dir, 'film-b.new.wav'))
            let thrown: unknown = null
            try {
              G.finalMix({
                ...s,
                say: () => {
                  throw new Error('this line could not be said')
                },
              })
            } catch (e) {
              thrown = e
            }
            expect((thrown as NodeJS.ErrnoException).code).toBe('EISDIR')
            expect((thrown as NodeJS.ErrnoException).syscall).toBe('open')
            expect(fs.existsSync(lockOf(s))).toBe(false)
            expect(fs.readdirSync(s.dir).sort()).toEqual([...Object.keys(OLD), 'film-b.new.wav'].sort())
            oldStand(s)
          }, SLOW)

          // Ruling 1, the search. The line of a lock that could not be taken away is said from a catch: where the lock
          // stays and that line cannot be said either, the refusal of the run is the one that ends it.
          it('a lock that cannot be taken away and its line that cannot be said take the place of no refusal: the run ends as it would have', () => {
            const s = standIn()
            const lock = lockOf(s)
            const marker = path.join(s.dir, G.MARKER_NAME)
            fs.writeFileSync(marker, 'not a marker')
            const real = fs.rmSync
            const tried: string[] = []
            let thrown: unknown = null
            const spy = vi.spyOn(fs, 'rmSync').mockImplementation((p, o) => {
              if (p === lock) throw Object.assign(new Error(`EACCES: permission denied, unlink '${lock}'`), { code: 'EACCES', syscall: 'unlink', path: lock })
              real(p, o)
            })
            try {
              G.finalMix({
                ...s,
                say: (l) => {
                  tried.push(l)
                  throw new Error('this line could not be said')
                },
              })
            } catch (e) {
              thrown = e
            } finally {
              spy.mockRestore()
            }
            // The refusal the run had: a marker that cannot be read. Not the line that could not be said.
            expect(thrown).toBeInstanceOf(F.Refusal)
            expect((thrown as Error).message).toContain(`its marker ${at(marker)} cannot be read, so this run mixed nothing`)
            expect(tried).toEqual([`the lock ${at(lock)} could not be taken away (EACCES): it is left on disk. Take that file away by hand`])
            expect(fs.readdirSync(s.dir).sort()).toEqual([...Object.keys(OLD), G.LOCK_NAME, G.MARKER_NAME].sort())
            oldStand(s)
          }, SLOW)

          // Ruling 2. The reviewer's case: the start of a process that still runs here, written with a zero in front.
          it('a start with a zero in front is not a start this tool writes: the lock of a run that still runs is held and not taken over', () => {
            const here = os.hostname()
            const mine = ((): string => {
              try {
                const t = fs.readFileSync(`/proc/${process.pid}/stat`, 'utf8')
                return t.slice(t.lastIndexOf(')') + 2).split(' ')[19] ?? '4242'
              } catch {
                return '4242'
              }
            })()
            expect(mine).toMatch(/^(0|[1-9][0-9]*)$/)
            const why = 'the start of its process is not a well formed number'
            const s = standIn()
            const text = `${JSON.stringify({ pid: process.pid, start: `0${mine}`, host: here, since })}\n`
            fs.writeFileSync(lockOf(s), text)
            const before = listing(s.root)
            const line = `another final mix holds ${at(lockOf(s))} (a record that cannot be trusted: ${why}), so this run mixed and wrote nothing; if that run is gone, take that file away and run the final mix again`
            const none: string[] = []
            expect(refused({ ...s, say: (l: string) => none.push(l) } as More)).toBe(line)
            expect(none).toEqual([])
            // The tool as it is run: exit 1, one plain line, nothing changed.
            const r = toolWith(s.root)
            expect(r.status).toBe(1)
            expect(r.out).toEqual([])
            expect(r.err).toEqual([`the final mix is refused: ${line}. Nothing in audio/final/ and no record was replaced.`])
            expect(listing(s.root)).toEqual(before)
            expect(fs.readFileSync(lockOf(s), 'utf8')).toBe(text)
            // The record itself. The one form the writer writes: digits with no zero in front, or the one digit 0.
            const dead = spawnSync(process.execPath, ['-e', '']).pid
            const good = { pid: dead, start: '1', host: here, since }
            for (const start of ['0', '1', '10', '907', mine]) expect(H.lockProblem({ ...good, start }), start).toBeNull()
            for (const start of ['00', '01', '010', '0907', `0${mine}`, `00${mine}`]) {
              for (const pid of [dead, process.pid]) {
                expect(H.lockProblem({ ...good, pid, start }), start).toBe(why)
                expect(G.leftByADeadRun({ ...good, pid, start }), start).toBe(false)
              }
            }
            fs.rmSync(lockOf(s))
            published(s, G.finalMix(s))
          }, SLOW)

          // Order 386, part 1. A start that the system's counter cannot hold is not a start this tool wrote, and it proves
          // nothing: the lock of a run that still runs is held. The counter is an unsigned count of 64 bits.
          it("a start larger than the system's counter can hold is not a start this tool writes: the lock of a run that still runs is held and not taken over", () => {
            const here = os.hostname()
            const mine = ((): string | null => {
              try {
                const t = fs.readFileSync(`/proc/${process.pid}/stat`, 'utf8')
                return t.slice(t.lastIndexOf(')') + 2).split(' ')[19] ?? null
              } catch {
                return null
              }
            })()
            const most = '18446744073709551615'
            const oneMore = '18446744073709551616'
            const nines = '9'.repeat(40)
            const digits21 = '100000000000000000000'
            expect(BigInt(most)).toBe(2n ** 64n - 1n)
            expect(BigInt(oneMore) - BigInt(most)).toBe(1n)
            expect(digits21).toHaveLength(21)
            expect(mine).not.toBe(most)
            const why = 'the start of its process is not a well formed number'
            const s = standIn()
            // The tool as it is run, then the library. For each start the counter cannot give: exit 1, the held line,
            // nothing changed, and the lock of the process that still runs stands as it was written.
            for (const start of [nines, oneMore, digits21]) {
              const text = `${JSON.stringify({ pid: process.pid, start, host: here, since })}\n`
              fs.writeFileSync(lockOf(s), text)
              const before = listing(s.root)
              const line = `another final mix holds ${at(lockOf(s))} (a record that cannot be trusted: ${why}), so this run mixed and wrote nothing; if that run is gone, take that file away and run the final mix again`
              const r = toolWith(s.root)
              expect(r.out, start).toEqual([])
              expect(r.err, start).toEqual([`the final mix is refused: ${line}. Nothing in audio/final/ and no record was replaced.`])
              expect(r.status, start).toBe(1)
              const none: string[] = []
              expect(refused({ ...s, say: (l: string) => none.push(l) } as More), start).toBe(line)
              expect(none, start).toEqual([])
              expect(listing(s.root), start).toEqual(before)
              expect(fs.readFileSync(lockOf(s), 'utf8'), start).toBe(text)
            }
            // The record itself, weighed as a whole number. Not as a float: the largest count and the one after it are
            // one float. Not as a text: nineteen nines stand after the largest count as texts, and 21 digits before it.
            const dead = spawnSync(process.execPath, ['-e', '']).pid
            const good = { pid: dead, start: '1', host: here, since }
            for (const start of [most, '18446744073709551614', '9'.repeat(19), '10000000000000000000']) {
              expect(H.lockProblem({ ...good, start }), start).toBeNull()
              expect(G.leftByADeadRun({ ...good, start }), start).toBe(true)
            }
            for (const start of [oneMore, '18446744073709551617', '9'.repeat(20), digits21, nines, '9'.repeat(400)]) {
              for (const pid of [dead, process.pid]) {
                expect(H.lockProblem({ ...good, pid, start }), start).toBe(why)
                expect(G.leftByADeadRun({ ...good, pid, start }), start).toBe(false)
              }
            }
            // The largest count is in form, so it is weighed as every start is. Where the system gives a start for this
            // process it is another one, so the record is a dead run's whose number was given again; where it gives none,
            // nothing is proved and the lock is held.
            expect(G.leftByADeadRun({ ...good, pid: process.pid, start: most })).toBe(mine !== null)
            // And through the final mix: a lock with the largest count, left by a process that is gone, is taken over.
            fs.writeFileSync(lockOf(s), `${JSON.stringify({ ...good, start: most })}\n`)
            const said: string[] = []
            const films = G.finalMix({ ...s, say: (l: string) => said.push(l) })
            expect(said).toEqual([`${at(lockOf(s))} was left by a final mix that no longer runs on this machine (process ${dead}, since ${since}): this run takes the lock over`])
            expect(fs.existsSync(lockOf(s))).toBe(false)
            published(s, films)
          }, SLOW)

          // Ruling 3. What stands at a staged name or at a final's name and is no file that can be read closes the second
          // way with its name and why, is named in the first way, and throws nothing.
          it('a folder or a link in place of a needed stage, or a folder in place of a final: the second way is closed with its name and why, the first way names it, and nothing is moved or removed', () => {
            const person = 'a folder, which this tool does not take away: a person has to'
            const files = (s: { root: string }): string[] => listing(s.root, false).filter((l) => !l.includes(G.LOCK_NAME))
            // A folder in place of a needed stage, the reviewer's case.
            {
              const { s, marker } = killed()
              const name = (n: string): string => at(path.resolve(s.dir, n))
              const stage = path.join(s.dir, 'film-a.new.wav')
              fs.rmSync(stage)
              fs.mkdirSync(stage)
              const before = files(s)
              const line = refused(quiet(s))
              expect(line).toContain('; film-a.wav: the old one stands, film-a.new.wav beside it is a folder, not a file; ')
              expect(line).toContain(`One, discard: remove ${name(G.MARKER_NAME)}, ${name('film-b.new.json')}, ${name('film-a.new.wav')} (${person}), ${name('film-a.new.json')} and ${name('../RECORDS.new.json')}, then run the final mix again, which makes every final anew. `)
              expect(line.endsWith(`. Two, finish by hand, is closed here: ${name('film-a.new.wav')} is a folder, not a file`)).toBe(true)
              // The tool as it is run: that one line, an exit code of 1, no stack.
              const r = toolWith(s.root)
              expect(r.status).toBe(1)
              expect(r.out).toEqual([])
              expect(r.err).toEqual([`the final mix is refused: ${line}. Nothing in audio/final/ and no record was replaced.`])
              expect(files(s)).toEqual(before)
              expect(fs.existsSync(marker)).toBe(true)
              expect(fs.readdirSync(stage)).toEqual([])
              expect(fs.existsSync(lockOf(s))).toBe(false)
            }
            // A folder in place of a final: a staged file moved onto it would land inside it.
            {
              const { s, marker } = killed()
              const name = (n: string): string => at(path.resolve(s.dir, n))
              const final = path.join(s.dir, 'film-a.wav')
              fs.rmSync(final)
              fs.mkdirSync(final)
              const before = files(s)
              const line = refused(quiet(s))
              expect(line).toContain('; film-a.wav: it is a folder, not a file, the new one is beside it as film-a.new.wav; ')
              expect(line).toContain(`One, discard: remove ${name(G.MARKER_NAME)}, ${name('film-b.new.json')}, ${name('film-a.new.wav')}, ${name('film-a.new.json')}, ${name('../RECORDS.new.json')} and ${name('film-a.wav')} (${person}), then run the final mix again, which makes every final anew. `)
              expect(line.endsWith(`. Two, finish by hand, is closed here: ${name('film-a.wav')} is a folder, not a file`)).toBe(true)
              expect(files(s)).toEqual(before)
              expect(fs.existsSync(marker)).toBe(true)
              expect(fs.readdirSync(final)).toEqual([])
            }
            // A link that leads nowhere in place of a needed stage: it is on disk, and it is no file.
            {
              const { s, marker } = killed()
              const name = (n: string): string => at(path.resolve(s.dir, n))
              const stage = path.join(s.dir, 'film-a.new.json')
              fs.rmSync(stage)
              fs.symlinkSync(path.join(s.root, 'nowhere.json'), stage)
              const names = fs.readdirSync(s.dir).filter((n) => n !== G.LOCK_NAME).sort()
              const line = refused(quiet(s))
              expect(line).toContain('; film-a.json: the old one stands, film-a.new.json beside it is a link, not a file; ')
              expect(line).toContain(`One, discard: remove ${name(G.MARKER_NAME)}, ${name('film-b.new.json')}, ${name('film-a.new.wav')}, ${name('film-a.new.json')} (a link) and ${name('../RECORDS.new.json')}, then run the final mix again, which makes every final anew. `)
              expect(line.endsWith(`. Two, finish by hand, is closed here: ${name('film-a.new.json')} is a link, not a file`)).toBe(true)
              expect(fs.readdirSync(s.dir).sort()).toEqual(names)
              expect(fs.existsSync(marker)).toBe(true)
              expect(fs.lstatSync(stage).isSymbolicLink()).toBe(true)
              expect(fs.existsSync(path.join(s.root, 'nowhere.json'))).toBe(false)
            }
          }, SLOW)

          it.skipIf(noModes)('a needed stage that cannot be read: the second way is closed with its name and why, the first way names it, and nothing is moved or removed', () => {
            const { s, marker } = killed()
            const name = (n: string): string => at(path.resolve(s.dir, n))
            const files = (): string[] => listing(s.root, false).filter((l) => !l.includes(G.LOCK_NAME))
            const stage = path.join(s.dir, 'film-a.new.wav')
            const before = files()
            fs.chmodSync(stage, 0o000)
            try {
              const line = refused(quiet(s))
              expect(line).toContain('; film-a.wav: the old one stands, film-a.new.wav beside it cannot be read (EACCES); ')
              expect(line).toContain(`One, discard: remove ${name(G.MARKER_NAME)}, ${name('film-b.new.json')}, ${name('film-a.new.wav')} (a file that cannot be read: EACCES), ${name('film-a.new.json')} and ${name('../RECORDS.new.json')}, then run the final mix again, which makes every final anew. `)
              expect(line.endsWith(`. Two, finish by hand, is closed here: ${name('film-a.new.wav')} cannot be read (EACCES)`)).toBe(true)
              const r = toolWith(s.root)
              expect(r.status).toBe(1)
              expect(r.out).toEqual([])
              expect(r.err).toEqual([`the final mix is refused: ${line}. Nothing in audio/final/ and no record was replaced.`])
            } finally {
              fs.chmodSync(stage, 0o644)
            }
            expect(files()).toEqual(before)
            expect(fs.existsSync(marker)).toBe(true)
          }, SLOW)
        })
      })
    })
  })
})

// Decision 436 of kit/PROGRESS.md. The sound files are not in git. Where they are missing, the two tests above that read
// audio/final/film-a.wav are skipped, and the tests on made-up sounds take each gain from its own rule, so a gain
// changed in tools/lib/audio.mjs with no new final mix passed every test that ran there. These tests read no sound
// file. They hold each rule of the opening against three tracked files: the record of the shipped mix,
// audio/final/film-a.json, which names the gain each sound was laid at and what the finished film read there, the cut
// list, and the record of the carried set, audio/kept/typing/set.json, which names the sha256 of each file the mix may
// lay. The gain of the rule is the gain of the record. The record names one sound on each frame the cut names,
// from the first sample of that frame, and none on another frame. What the record read lies inside the limit the rule
// asks. The mix was made with no gain given by hand and nothing left out, from the files the set's record names. So a
// changed gain is red here until the film is mixed again and its record is committed.
// The limit: these hold the record, not the wav. That the wav reads what its record says is held by the two tests
// above, where the wav lies in the workspace, and by the gate of the final mix.
describe('the gains of the opening held against the record of the shipped mix, with no sound file read (decision 436)', () => {
  type ShippedCut = { fps: number; opening: { steps: number[]; lastDone: number; cues: KeyCue[] } }
  type Shipped = {
    args: { skip: string[]; gains: Record<string, number> }
    placed: { cue: string; frame?: number; sample?: number; file?: string }[]
    typing: {
      keys: number
      taps: number
      withoutKey: number
      keysWithoutTap: number
      largestOffsetSamples: number
      files: Record<string, number>
      sameFileTwice: number
      gainDb: number
      level: { shortTermLufs: number; truePeakDb: number; wanted: { shortTermLufs: number; withinLu: number; maxTruePeakDb: number }; inside: boolean }
    }
    levelChange: LevelChange
    buildSteps: BuildSteps
    send: SendReport
    inputs: Record<string, string>
  }
  const shipped = (): Shipped => A.readJson(path.join('audio', 'final', 'film-a.json')) as Shipped
  const shippedCut = (): ShippedCut => A.readJson('cut/CUTLIST.json') as ShippedCut
  const ofSet = (name: string): string | undefined => (A.readJson(path.join(A.KEPT, A.TYPING.dir, 'set.json')) as { files: { name: string; sha256: string }[] }).files.find((f) => f.name === `${name}.wav`)?.sha256
  const how = (rule: string, entry: string): string => `${rule} of tools/lib/audio.mjs against ${entry} of audio/final/film-a.json: after a change of the gain the film is mixed again (npm run mix -- --final) and its record committed`
  // The record holds a gain as the mix writes it, rounded to three decimals (`round(gainDb, 3)` in
  // tools/lib/audio.mjs), and a sample as the mix and its gate find it from a frame (`Math.round((frame * rate) / fps)`).
  // These tests take both by the same forms. A rule's gain with more than three decimals is red by itself, since the
  // record could not tell it from its neighbours: so the rounding lets no changed gain through.
  const recorded = (gainDb: number, rule: string): number | null => {
    const held = A.round(gainDb, 3)
    expect(held, `${rule} of tools/lib/audio.mjs has more decimals than the three its record holds`).toBe(gainDb)
    return held
  }
  const firstSample = (frame: number, cut: ShippedCut): number => Math.round((frame * rate) / cut.fps)
  // The mix as it was run: nothing left out and no gain given by hand, so each gain the record names is the gain of
  // its rule on that day. And each file it laid is the file the set's record names.
  const madeByTheRules = (record: Shipped, files: string[]): void => {
    expect(record.args.skip).toEqual([])
    expect(record.args.gains).toEqual({})
    expect(files.length).toBeGreaterThan(0)
    for (const name of files) {
      expect(ofSet(name), name).toMatch(/^[0-9a-f]{64}$/)
      expect(record.inputs[`typing:${name}`], name).toBe(ofSet(name))
    }
  }

  it('holds the gain of the build steps: the gain of the rule is the gain the record names, with one tick on each frame on which a step ticks off and each inside its band by its own true peak', () => {
    const cut = shippedCut()
    const record = shipped()
    const steps = cut.opening.steps
    // The frames on which a step ticks off (decision 437), by the form the picture reads them by.
    const done = [...steps.slice(1), cut.opening.lastDone]
    const bs = record.buildSteps
    expect(steps.length).toBeGreaterThan(0)
    expect(Number.isInteger(cut.opening.lastDone)).toBe(true)
    expect(done).not.toContain(steps[0])
    expect(recorded(A.STEPS.gainDb, 'STEPS.gainDb'), how('STEPS.gainDb', 'buildSteps.gainDb')).toBe(bs.gainDb)
    madeByTheRules(record, [A.STEPS.file])
    // One tick on each frame on which a step ticks off and on no other, from the first sample of its frame: so one on
    // `opening.lastDone` and none on the first frame of `opening.steps`.
    expect(bs).toMatchObject({ frames: A.STEPS.frames, steps: done.length, laid: done.length, wanted: { truePeakDb: A.STEPS.truePeakDb, withinDb: A.STEPS.withinDb }, inside: true })
    expect(bs.ticks.map((t) => [t.frame, t.sample, t.file])).toEqual(done.map((f) => [f, firstSample(f, cut), A.STEPS.file]))
    // What the finished film carries of each tick, its own true peak, lies inside the band of the rule. A tick that
    // does not sound alone names the other sound and keeps the film's reading of all together, which the band does not
    // hold; one that sounds alone keeps neither. Each says whether the limiter was at work in its samples.
    for (const t of bs.ticks) {
      expect(Math.abs(t.truePeakDb - A.STEPS.truePeakDb), `the tick on frame ${t.frame}`).toBeLessThanOrEqual(A.STEPS.withinDb)
      expect(typeof t.limited, `the tick on frame ${t.frame}`).toBe('boolean')
      if (t.alone) expect('with' in t || 'togetherTruePeakDb' in t, `the tick on frame ${t.frame}`).toBe(false)
      else {
        expect(t.with?.length, `the tick on frame ${t.frame}`).toBeGreaterThan(0)
        expect(Number.isFinite(t.togetherTruePeakDb), `the tick on frame ${t.frame}`).toBe(true)
      }
    }
    // A tick that begins on the riser's frame or after it lies in the riser and names it.
    const riser = cut.opening.cues.find((c) => c.cue === 'riser')!
    for (const t of bs.ticks.filter((k) => k.frame >= riser.frame)) expect(t.with, `the tick on frame ${t.frame}`).toEqual(['riser'])
  })

  // Decision 437. The picture gives a step its check mark on a frame, and the mix lays the tick on that frame. Both
  // read the frames from the opening of the same cut list by one form: `opening.steps` from the second on, then
  // `opening.lastDone`. Here the frames the mix lays (stepDoneFrames) are handed to the picture's own judge
  // (timingDifference of src/film/openingPack.ts, which holds what each drawn frame of the opening shows against the
  // plan). Frames that show a step done from each frame the mix lays a tick on are the film's opening. Frames that
  // show it from the frames of `opening.steps`, on which decision 435 laid the ticks, are not, and neither are frames
  // without the last. So a change of the picture's form without the mix's, or of the mix's without the picture's, is
  // red here. No sound file is read.
  it('lays the ticks of the build steps on the frames on which the picture gives a step its check mark: one on opening.lastDone, none on the first frame of opening.steps (decision 437)', () => {
    const cut = shippedCut()
    const plan = openingPlan()
    const intro = (loadConfig() as { intro: { reasoning: string; reasoningFrom: string } }).intro
    // The cut list names the frames the picture's plan names.
    expect(cut.fps).toBe(plan.fps)
    expect(cut.opening.steps).toEqual(plan.steps)
    expect(cut.opening.lastDone).toBe(plan.lastDone)
    const laid = A.stepDoneFrames(cut.opening)
    expect(laid).toEqual([...cut.opening.steps.slice(1), cut.opening.lastDone])
    expect(laid.length).toBe(cut.opening.steps.length)
    expect(laid.filter((f) => f === cut.opening.lastDone).length).toBe(1)
    expect(laid).not.toContain(cut.opening.steps[0])
    expect(laid.every((f, i) => Number.isInteger(f) && (i === 0 || f > laid[i - 1]!))).toBe(true)
    // What each frame of the opening shows, as the pack of the drawn frames says it, with one more step done from each
    // of the frames `doneFrom` on. The menu's opacity is not compared by the judge.
    const upTo = (marks: number[], frame: number): number => marks.filter((f) => f <= frame).length
    const states = (doneFrom: number[]): PackState[] =>
      Array.from({ length: plan.frameCount }, (_, i) => {
        const build = i >= plan.build.first
        return { screen: build ? 'build' : 'prompt', typed: upTo(plan.keyTaps, i), level: build ? null : i < plan.reasoning.choose ? intro.reasoningFrom : intro.reasoning, menu: 0, sent: i >= plan.send, pressed: i === plan.send, lines: upTo(plan.steps, i), done: upTo(doneFrom, i) }
      })
    expect(pictureDifference(states(laid), plan)).toBeNull()
    expect(pictureDifference(states(cut.opening.steps), plan)).toBe(`on frame ${cut.opening.steps[0]} the pack shows steps done 1, and the film's opening has steps done 0 there`)
    expect(pictureDifference(states(laid.slice(0, -1)), plan)).toBe(`on frame ${cut.opening.lastDone} the pack shows steps done ${laid.length - 1}, and the film's opening has steps done ${laid.length} there`)
    // The record of the shipped mix names a tick on each of those frames and on no other.
    expect(shipped().buildSteps.ticks.map((t) => t.frame)).toEqual(laid)
  })

  it("holds the gain of the level change's ticks in the same manner: one tick on each press the cut names, each read inside its band", () => {
    const cut = shippedCut()
    const record = shipped()
    const presses = cut.opening.cues.filter((c) => c.cue === A.PRESSES.level.cue)
    const lc = record.levelChange
    expect(presses.length).toBeGreaterThan(0)
    expect(recorded(A.PRESSES.level.gainDb, 'PRESSES.level.gainDb'), how('PRESSES.level.gainDb', 'levelChange.gainDb')).toBe(lc.gainDb)
    madeByTheRules(record, presses.map((c) => c.file))
    expect(lc).toMatchObject({ cue: A.PRESSES.level.cue, presses: presses.length, laid: presses.length, wanted: { truePeakDb: A.PRESSES.level.truePeakDb, withinDb: A.PRESSES.level.withinDb }, inside: true })
    expect(lc.ticks.map((t) => [t.frame, t.sample, t.file])).toEqual(presses.map((c) => [c.frame, firstSample(c.frame, cut), c.file]))
    for (const t of lc.ticks) expect(Math.abs(t.truePeakDb - A.PRESSES.level.truePeakDb), `the tick on frame ${t.frame}`).toBeLessThanOrEqual(A.PRESSES.level.withinDb)
  })

  it('holds the gain of Send in the same manner: the one Send on the frame the cut names, read inside its band and under its peak', () => {
    const cut = shippedCut()
    const record = shipped()
    const presses = cut.opening.cues.filter((c) => c.cue === A.PRESSES.send.cue)
    const sn = record.send
    const rule = A.PRESSES.send
    expect(presses.length).toBe(1)
    expect(recorded(rule.gainDb, 'PRESSES.send.gainDb'), how('PRESSES.send.gainDb', 'send.gainDb')).toBe(sn.gainDb)
    madeByTheRules(record, presses.map((c) => c.file))
    expect(sn).toMatchObject({ cue: rule.cue, presses: 1, laid: 1, ownTakeLaid: 0, wanted: { lufs: rule.lufs, withinLu: rule.withinLu, maxTruePeakDb: rule.maxTruePeakDb, windowSeconds: rule.windowSeconds, hopSeconds: rule.hopSeconds }, inside: true })
    expect(sn.sends.map((s) => [s.frame, s.sample, s.file])).toEqual(presses.map((c) => [c.frame, firstSample(c.frame, cut), c.file]))
    for (const s of sn.sends) {
      expect(Math.abs(s.loudestLufs - rule.lufs), `Send on frame ${s.frame}`).toBeLessThanOrEqual(rule.withinLu)
      expect(s.truePeakDb, `Send on frame ${s.frame}`).toBeLessThan(rule.maxTruePeakDb)
    }
  })

  it('holds the gain of the keys in the same manner: one tap on each key the cut names, the typing read inside its band and under its peak', () => {
    const cut = shippedCut()
    const record = shipped()
    const keys = cut.opening.cues.filter((c) => c.cue === A.TYPING.cue)
    const ty = record.typing
    expect(keys.length).toBeGreaterThan(0)
    expect(recorded(A.TYPING.gainDb, 'TYPING.gainDb'), how('TYPING.gainDb', 'typing.gainDb')).toBe(ty.gainDb)
    const times: Record<string, number> = {}
    for (const k of keys) times[k.file] = (times[k.file] ?? 0) + 1
    madeByTheRules(record, Object.keys(times))
    expect(ty).toMatchObject({ keys: keys.length, taps: keys.length, withoutKey: 0, keysWithoutTap: 0, largestOffsetSamples: 0, sameFileTwice: 0, files: times })
    expect(Object.keys(ty.files).sort()).toEqual(Object.keys(times).sort())
    expect(record.placed.filter((p) => p.cue === A.TYPING.cue).map((p) => [p.frame, p.sample, p.file])).toEqual(keys.map((k) => [k.frame, firstSample(k.frame, cut), k.file]))
    expect(ty.level).toMatchObject({ wanted: { shortTermLufs: A.TYPING.shortTermLufs, withinLu: A.TYPING.withinLu, maxTruePeakDb: A.TYPING.maxTruePeakDb }, inside: true })
    expect(Math.abs(ty.level.shortTermLufs - A.TYPING.shortTermLufs)).toBeLessThanOrEqual(A.TYPING.withinLu)
    expect(ty.level.truePeakDb).toBeLessThanOrEqual(A.TYPING.maxTruePeakDb)
  })
})

// Decision 146 of kit/PROGRESS.md: the app keeps the film's distances between every sound that plays in a shake, at
// its own lower level. Touch and impact take the music's trim, as the ambience did; a shake takes the film's own step
// on top, from the one constant SHAKE, and rises over its first moment in the sprite's own audio.
describe("the app's pack keeps the film's balance of a shake", () => {
  // Decided by listening (audio/RECIPE.md, decision 146): the press's tick and the chime stay at their kept level,
  // and since the uniform step every class sounds 0.5 dB lower, these two with the rest, so no distance moved.
  const UNIFORM_STEP_DB = -0.5
  const INTERFACE_DB = UNIFORM_STEP_DB
  let own = ''
  let plan: Plan
  const keptOf = (id: string): Sound => A.parseWav(fs.readFileSync(path.join(own, `${id}.wav`)))
  // What the app sounds of one entry: its stretch of the sprite at the entry's gain.
  const cutOut = (p: Plan, id: string): Sound => {
    const e = p.sprite.entries[id]!
    const from = Math.round(e.start * rate)
    const n = Math.round(e.seconds * rate)
    const o = A.make(n, rate)
    for (let i = 0; i < n; i++) {
      o.L[i] = p.sprite.audio!.L[from + i]! * e.gain
      o.R[i] = p.sprite.audio!.R[from + i]! * e.gain
    }
    return o
  }
  const played = (id: string): Sound => cutOut(plan, id)
  const riseSamples = (): number => Math.round((A.SHAKE.riseMs / 1000) * rate)

  beforeAll(() => {
    own = path.join(dir, 'balance')
    fs.mkdirSync(own, { recursive: true })
    for (const n of fs.readdirSync(kept)) fs.copyFileSync(path.join(kept, n), path.join(own, n))
    const put = (id: string, source: Sound, options?: Record<string, unknown>): void => fs.writeFileSync(path.join(own, `${id}.wav`), A.encodeWav(A.keepChain(source, A.classOf(id), options).audio))
    put('shake-fall', noise(2.2, 0.4, 5))
    // A track long enough for the app's loop of music, and steady, so any stretch of it has the level of the whole.
    put('music-winter', tone(220, 12 * bar, 0.4))
    put('ui-tick', burst(0.48, 0.15, 0.06, -8, 37), { capSeconds: A.cueSeconds('ui-tick') })
    // The pack holds what has a record, so each sound of this folder gets one.
    for (const n of fs.readdirSync(own)) {
      const id = path.basename(n, '.wav')
      if (n.endsWith('.wav')) fs.writeFileSync(path.join(own, `${id}.json`), JSON.stringify({ id, class: A.classOf(id) }))
    }
    plan = A.planPack({ keptDir: own, mapsDir: maps, laidDir: path.join(dir, 'nothing-laid') })
  })

  it('trims touch and impact as the music and the ambience, and takes the step of a shake from the one rule of the film', () => {
    expect(A.APP_TRIM_DB.music).toBe(-8 + UNIFORM_STEP_DB)
    for (const cls of ['ambience', 'touch', 'impact']) expect(A.APP_TRIM_DB[cls], cls).toBe(A.APP_TRIM_DB.music)
    expect(A.APP_TRIM_DB.interface).toBe(INTERFACE_DB)
    for (const season of config.seasons) {
      const id = `shake-${season}`
      expect(A.isShake(id), id).toBe(true)
      expect(A.shakeStepDb(id), id).toBe(-(A.SHAKE.downDb + (A.SHAKE.more.includes(id) ? A.SHAKE.moreDb : 0)))
    }
    expect(A.shakeStepDb('shake-spring')).toBe(-3)
    expect(A.shakeStepDb('shake-fall')).toBe(-6)
    for (const id of ['lift', 'glass-clink', 'land-spring', 'ui-tick', 'music-box', 'amb-winter', 'music-winter']) {
      expect(A.isShake(id), id).toBe(false)
      expect(A.shakeStepDb(id), id).toBe(0)
    }
    // The film asks the same rule: what its report says it took off each shake is that step.
    const cut = { ...cutOf(), cues: [...(cutOf().cues as Record<string, unknown>[]), { cue: 'shake-fall', frame: 0, at: 3 * bar }] }
    const m = A.mixFilm({ cut, which: 'b', candidate: 'blockout', keptDir: own, mapsDir: maps, laidDir: path.join(dir, 'nothing-laid') })
    const shakes = m.report.placed.filter((p) => A.isShake(p.cue))
    expect(shakes.map((p) => p.cue).sort()).toEqual(['shake-fall', 'shake-spring'])
    for (const p of shakes) expect(p.downDb, p.cue).toBe(A.shakeStepDb(p.cue))
  })

  it('sounds the lift, the clink and the landing 8.5 dB under their kept level, a shake 11.5 and the shake of fall 14.5', () => {
    const under = (id: string, from = 0): number => A.levelDb(played(id), from) - A.levelDb(keptOf(id), from)
    expect(under('lift')).toBeCloseTo(-8.5, 1)
    expect(under('glass-clink')).toBeCloseTo(-8.5, 1)
    expect(under('land-spring')).toBeCloseTo(-8.5, 1)
    expect(under('shake-spring', riseSamples())).toBeCloseTo(-11.5, 1)
    expect(under('shake-fall', riseSamples())).toBeCloseTo(-14.5, 1)
    expect(under('ui-tick')).toBeCloseTo(INTERFACE_DB, 1)
    // So the distances inside a shake are the film's: there the lift lies at its kept level and a shake 3 dB (fall 6)
    // under its own, and here the lift sounds 3 dB (fall 6) over the shake by the same measure.
    expect(under('lift') - under('shake-spring', riseSamples())).toBeCloseTo(-A.shakeStepDb('shake-spring'), 1)
    expect(under('lift') - under('shake-fall', riseSamples())).toBeCloseTo(-A.shakeStepDb('shake-fall'), 1)
    expect(under('glass-clink') - under('lift')).toBeCloseTo(0, 1)
    // The loops sound at the music's trim under their kept level, as before the decision: these two are steady, so
    // any stretch of them has the level of the whole.
    for (const l of plan.loops) {
      const from = Math.round(l.loopStart * rate)
      const sounded = A.levelDb(l.audio, from, from + Math.round(l.loopSeconds * rate)) + A.db(l.gain)
      expect(sounded - A.levelDb(keptOf(l.id)), l.id).toBeGreaterThan(A.APP_TRIM_DB.music! - 0.5)
      expect(sounded - A.levelDb(keptOf(l.id)), l.id).toBeLessThan(A.APP_TRIM_DB.music! + 0.5)
    }
  })

  it('lets a shake rise from nothing in the sprite itself and leaves every other sound as it was kept', () => {
    const k = keptOf('shake-spring')
    const n = riseSamples()
    const p = played('shake-spring')
    const down = A.lin(A.APP_TRIM_DB.impact! + A.shakeStepDb('shake-spring'))
    // The film's own rise, sample for sample, and after it the kept sound at the app's level.
    const risen = A.riseIn(k, A.SHAKE.riseMs / 1000)
    for (let i = 0; i < k.L.length; i += 53) expect(p.L[i]!).toBeCloseTo(risen.L[i]! * down, 4)
    for (let i = n; i < k.L.length; i += 997) expect(p.L[i]!).toBeCloseTo(k.L[i]! * down, 4)
    expect(A.levelDb(p, 0, n >> 2)).toBeLessThan(A.levelDb(k, 0, n >> 2) + A.db(down) - 12)
    const one = A.spriteSound('shake-spring', 'impact', k)!
    expect(one.shake).toEqual({ class: 'impact', trimDb: A.APP_TRIM_DB.impact, stepDb: -3, appDb: -11.5, riseMs: A.SHAKE.riseMs, gain: one.gain })
    expect(one.gain).toBe(plan.sprite.entries['shake-spring']!.gain)
    const lift = keptOf('lift')
    // Every copy in the sprite has its peak at one height, a shake's after its rise, so each gain puts back what sounds.
    expect(A.db(A.peak(one.audio))).toBeCloseTo(A.db(A.peak(A.spriteSound('lift', 'touch', lift)!.audio)), 6)
    const sounded = played('lift')
    for (let i = 0; i < lift.L.length; i += 97) expect(sounded.L[i]!).toBeCloseTo(lift.L[i]! * A.lin(A.APP_TRIM_DB.touch!), 4)
    expect(A.spriteSound('lift', 'touch', lift)!.shake).toBeNull()
    expect(A.spriteSound('lift', 'touch', A.make(64, rate))).toBeNull()
  })

  it('says in the plan what the gain of each shake is made of', () => {
    expect(plan.trimsDb).toEqual({ ...A.APP_TRIM_DB })
    expect(plan.shakes.map((s) => s.id).sort()).toEqual(['shake-fall', 'shake-spring'])
    for (const s of plan.shakes) {
      expect(s).toMatchObject({ class: 'impact', trimDb: A.APP_TRIM_DB.impact, stepDb: A.shakeStepDb(s.id), appDb: A.APP_TRIM_DB.impact! + A.shakeStepDb(s.id), riseMs: A.SHAKE.riseMs })
      expect(s.gain).toBe(plan.sprite.entries[s.id]!.gain)
    }
    expect(plan.shakes.find((s) => s.id === 'shake-fall')!.appDb).toBe(-14.5)
    expect(plan.shakes.find((s) => s.id === 'shake-spring')!.appDb).toBe(-11.5)
  })

  it('rests on the app playing an entry at its gain and making the stir from the entry of the shake', () => {
    const src = fs.readFileSync(path.join(path.dirname(A.KEPT), '..', 'src', 'audio', 'index.ts'), 'utf8')
    // An entry sounds at its gain times what the call asks, so the step in the gain is the step that sounds.
    expect(src).toContain('const level = entry.gain * (o.gain ?? 1)')
    // The stir is the shake's own entry, slowed and low-passed, at a share of its gain: it follows the entry.
    expect(src).toMatch(/play\(CUE\.shake\(season\), \{ gain: /)
  })

  const real = config.seasons.every((s) => fs.existsSync(path.join(A.KEPT, `music-${s}.wav`)))
  it.skipIf(!real)("holds in the app's own pack, with room over the highest sum a shake can reach, since the app has no limiter", () => {
    const pack = (A.planPack as unknown as () => Plan)()
    expect(pack.trimsDb).toEqual({ ...A.APP_TRIM_DB })
    expect(pack.shakes.map((s) => s.id).sort()).toEqual(config.seasons.map((s) => `shake-${s}`).sort())
    for (const s of pack.shakes) {
      expect(s.appDb, s.id).toBe(A.APP_TRIM_DB.impact! + A.shakeStepDb(s.id))
      expect(s.gain, s.id).toBe(pack.sprite.entries[s.id]!.gain)
      // A shake is over before the bar it is played in: the landing's sounds never meet it.
      expect(pack.sprite.entries[s.id]!.seconds, s.id).toBeLessThan(bar)
    }
    // The highest a loop sounds in the app: its passes crossed as the app crosses them, at its gain.
    const seamOf = (l: Loop): number => Math.min(A.classOf(l.id) === 'music' ? bar : A.APP_SEAM.ambience, l.loopSeconds * A.APP_SEAM_SHARE)
    const top = (id: string): number => {
      const l = pack.loops.find((x) => x.id === id)!
      const from = Math.round(l.loopStart * rate)
      const n = Math.round(l.loopSeconds * rate)
      const seam = Math.round(seamOf(l) * rate)
      const period = n - seam
      const out = A.make(period * 2 + seam, rate)
      for (let p = 0; p < 2; p++) {
        for (let i = 0; i < n; i++) {
          let g = l.gain
          if (p > 0 && i < seam) g *= Math.sin(((i + 0.5) / seam) * (Math.PI / 2))
          if (i >= period) g *= Math.cos(((i - period + 0.5) / seam) * (Math.PI / 2))
          out.L[p * period + i] += l.audio.L[from + i]! * g
          out.R[p * period + i] += l.audio.R[from + i]! * g
        }
      }
      return A.truePeak(out)
    }
    const tops = Object.fromEntries(pack.loops.map((l) => [l.id, top(l.id)]))
    const together = (...ids: string[]): number => {
      const parts = ids.map((id) => cutOut(pack, id))
      const o = A.make(Math.max(...parts.map((x) => x.L.length)), rate)
      for (const x of parts) {
        for (let i = 0; i < x.L.length; i++) {
          o.L[i] += x.L[i]!
          o.R[i] += x.R[i]!
        }
      }
      return A.truePeak(o)
    }
    // The button and the device's motion go to the next season; a season's chip goes from any season to any other
    // (bridge.goTo in src/ui/index.ts). So every pair is asked, twelve of them.
    let pairs = 0
    for (const before of config.seasons) {
      for (const to of config.seasons) {
        if (to === before) continue
        pairs++
        // Through the bar of the shake: the old music and the old ambience (let go, at most their own highest), the
        // new ambience coming in (at most its own highest), and what begins with the shake summed as it falls: the
        // lift, the shake and the press's tick. A loose bound, since the three loops are taken at their highest at
        // once: -1.7 dB at the worst (summer into spring) and -2.35 dB at the worst to the next season (spring into
        // summer) when it was written. The tight one of decision 146, with the old music at every place of its round
        // as the app lets it go, lies 0.3 to 2.3 dB lower (-2.94 dB at the worst). What a visitor lays on top of a
        // shake (one more press, a stir) is not in this sum: see audio/RECIPE.md, decision 146.
        const inBar = tops[`music-${before}`]! + tops[`amb-${before}`]! + tops[`amb-${to}`]! + together('lift', `shake-${to}`, 'ui-tick')
        expect(A.db(inBar), `the shake from ${before} into ${to}`).toBeLessThan(-1)
        // From the landing: the new music at its own highest (wherever a landing enters the loop), the new ambience
        // and the clink.
        const landing = tops[`music-${to}`]! + tops[`amb-${to}`]! + together('glass-clink')
        expect(A.db(landing), `the landing into ${to}`).toBeLessThan(-1)
      }
    }
    expect(pairs).toBe(config.seasons.length * (config.seasons.length - 1))
    // On top of a shake a visitor can press once more and stir. The engine keeps a gap between interface cues and
    // the tick is over inside that gap, so two presses never sound together and a second press adds one tick at
    // most. With that the tight sum of the last job of decision 146 stays under -1 dBFS (audio/RECIPE.md). That sum
    // takes minutes and is not run here.
    const engine = fs.readFileSync(path.join(path.dirname(A.KEPT), '..', 'src', 'audio', 'index.ts'), 'utf8')
    const gap = Number(/^const INTERFACE_GAP = ([\d.]+)$/m.exec(engine)?.[1])
    expect(gap).toBe(0.1)
    expect(pack.sprite.entries['ui-tick']!.seconds).toBeLessThan(gap)
    expect(engine).toMatch(/if \(now - lastInterface < INTERFACE_GAP\) return false/)
  })
})

// Order 482, S1. The records of a plan's final mix (audio/final/PLAN/film-b.json and film-a.json, and the plan's lines
// in the ledger) are committed only when the plan and the cut list they name are in the repo, and by the head that
// mixed them. The records of plan cine-1 named a cut list under out/work/, which no clone holds, and an engine that
// was not their head's: they were removed, and their two lines of the ledger with them.
// The first test reads what git tracks and not what lies in the folder: the mix writes a plan's records beside its
// wavs on the machine that mixes, and they are no part of the repo until they are committed. It holds the plan, the
// cut list and the ledger. It does not hold the head: a record's engine hash goes stale with the next change of the
// source, so a test of it would be red on every commit after the mix. That part of the rule is kept by whoever commits.
describe("the records of a plan's final mix that the repo holds (order 482, S1)", () => {
  type PlanRecord = { sha256?: string; cutlist?: { sha256?: string; plan?: string; file?: string } }
  const sha = (b: Buffer): string => A.sha256(b)
  // What is wrong with the plans' records among `tracked`, the files of the repo, in words: nothing where the rule holds.
  const problems = (tracked: string[], read: (file: string) => Buffer, ledger: Record<string, { sha256: string }>): string[] => {
    const out: string[] = []
    const has = new Set(tracked)
    const json = (file: string): Record<string, unknown> | null => {
      try {
        const v = JSON.parse(read(file).toString('utf8')) as unknown
        return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
      } catch {
        return null
      }
    }
    const plans = tracked.filter((f) => f.startsWith('cut/') && f.endsWith('.json')).map((f) => ({ f, v: json(f) })).filter((p) => p.v !== null && Array.isArray(p.v.shots) && typeof p.v.id === 'string')
    for (const file of tracked) {
      const m = /^audio\/final\/([^/]+)\/(film-[ab])\.json$/.exec(file)
      if (!m) continue
      const plan = m[1]!
      const r = json(file) as PlanRecord | null
      const c = r?.cutlist
      if (!c || c.plan !== plan) {
        out.push(`${file} does not name the plan ${plan} whose folder it lies in`)
        continue
      }
      if (!plans.some((p) => p.v!.id === plan)) out.push(`${file} is the record of plan ${plan}, and no file under cut/ in the repo is a plan with that id`)
      if (typeof c.file !== 'string' || !has.has(c.file)) out.push(`${file} names the cut list ${String(c.file)}, which is not a file of the repo`)
      else if (sha(read(c.file)) !== c.sha256) out.push(`${file} names the cut list ${c.file} with sha256 ${String(c.sha256)}, and the file in the repo has ${sha(read(c.file))}`)
    }
    for (const [key, line] of Object.entries(ledger)) {
      const m = /^audio\/final\/([^/]+)\/(film-[ab])\.wav$/.exec(key)
      if (!m) continue
      const record = `audio/final/${m[1]!}/${m[2]!}.json`
      if (!has.has(record)) out.push(`the ledger has a line for ${key}, and its record ${record} is not in the repo`)
      else if ((json(record) as PlanRecord | null)?.sha256 !== line.sha256) out.push(`the ledger's line for ${key} and its record ${record} name two films`)
    }
    return out
  }

  const ls = spawnSync('git', ['ls-files', '-z', '--', 'audio/final', 'cut'], { encoding: 'utf8', maxBuffer: 1 << 26 })
  const tracked = ls.status === 0 && ls.stdout.length > 0 ? ls.stdout.split('\0').filter(Boolean) : null

  it.skipIf(tracked === null)('each names a plan and a cut list that are files of the repo, the cut list with the sha256 the record names, and the ledger has a line for a plan only beside its record', () => {
    const here = tracked!.filter((f) => fs.existsSync(f))
    const ledger = (A.readJson(path.join('audio', 'RECORDS.json')) as { mixes: Record<string, { sha256: string }> }).mixes
    expect(problems(here, (f) => fs.readFileSync(f), ledger)).toEqual([])
    // The film's own two records are tracked and are no plan's: the rule does not reach them.
    expect(here).toEqual(expect.arrayContaining(['audio/final/film-a.json', 'audio/final/film-b.json']))
  })

  it('a record is refused that names a cut list outside the repo, a cut list of other bytes, a plan with no file, or another plan, and a line of the ledger without its record', () => {
    const cutlist = Buffer.from(JSON.stringify({ version: 2, plan: 'trial' }))
    const record = (over: Record<string, unknown> = {}): Buffer => Buffer.from(JSON.stringify({ sha256: 'film', cutlist: { sha256: sha(cutlist), plan: 'trial', file: 'cut/trial/CUTLIST.json', ...over } }))
    const files: Record<string, Buffer> = {
      'cut/TRIAL.json': Buffer.from(JSON.stringify({ id: 'trial', shots: [] })),
      'cut/trial/CUTLIST.json': cutlist,
      'audio/final/trial/film-b.json': record(),
      'audio/final/film-b.json': Buffer.from(JSON.stringify({ sha256: 'own', cutlist: { sha256: 'x' } })),
    }
    const ask = (set: Record<string, Buffer>, ledger: Record<string, { sha256: string }> = {}): string[] => problems(Object.keys(set), (f) => set[f]!, ledger)
    // As the rule asks: the plan, its cut list and its record in the repo, and the ledger's line beside the record.
    expect(ask(files, { 'audio/final/trial/film-b.wav': { sha256: 'film' }, 'audio/final/film-b.wav': { sha256: 'own' } })).toEqual([])
    // As cine-1's records were: the cut list at a place of the machine that mixed it.
    expect(ask({ ...files, 'audio/final/trial/film-b.json': record({ file: 'out/work/t453/trial/CUTLIST.json' }) })).toEqual(['audio/final/trial/film-b.json names the cut list out/work/t453/trial/CUTLIST.json, which is not a file of the repo'])
    expect(ask({ ...files, 'cut/trial/CUTLIST.json': Buffer.from('{}') })[0]).toMatch(/^audio\/final\/trial\/film-b\.json names the cut list cut\/trial\/CUTLIST\.json with sha256 [0-9a-f]{64}, and the file in the repo has [0-9a-f]{64}$/)
    const noPlan = { ...files }
    delete noPlan['cut/TRIAL.json']
    expect(ask(noPlan)).toEqual(['audio/final/trial/film-b.json is the record of plan trial, and no file under cut/ in the repo is a plan with that id'])
    expect(ask({ ...files, 'audio/final/trial/film-b.json': record({ plan: 'other' }) })).toEqual(['audio/final/trial/film-b.json does not name the plan trial whose folder it lies in'])
    const noRecord = { ...files }
    delete noRecord['audio/final/trial/film-b.json']
    expect(ask(noRecord, { 'audio/final/trial/film-b.wav': { sha256: 'film' } })).toEqual(['the ledger has a line for audio/final/trial/film-b.wav, and its record audio/final/trial/film-b.json is not in the repo'])
    expect(ask(files, { 'audio/final/trial/film-b.wav': { sha256: 'another' } })).toEqual(["the ledger's line for audio/final/trial/film-b.wav and its record audio/final/trial/film-b.json name two films"])
  })
})
