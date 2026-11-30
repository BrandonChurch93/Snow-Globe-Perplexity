import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { config } from '../src/config'
import { buildCut, cutList, type Plan } from '../src/film/cut'
import { cameraKeys, cutProblems, framePose, loopCamera, poseGap, poseOfRig, rigOf, takeCameras } from '../src/film/moves'
import { planProblems, type ShotRules } from '../src/film/shots'
import { lensById, poseById } from '../src/scene/cameras'
import { passes, pictureOf, stepProblems } from '../tools/lib/drawn.mjs'

const rules: ShotRules = { seasons: config.seasons, cameras: Object.keys(config.cameras), beatsPerBar: config.film.beatsPerBar, globeMm: Math.max(config.globe.sphereDiameterMm, config.globe.baseDiameterMm) }
const fps = config.film.fps
const beat = Math.round((60 / config.film.defaultBpm) * fps)
const bar = beat * config.film.beatsPerBar
const read = (...parts: string[]) => JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'cut', ...parts), 'utf8'))

interface Listed {
  plan?: string
  fps: number
  frameCount: number
  takes: { id: string; shot: string; kind: string; first: number; last: number; bar: number; beat: number; beats: number; cut: boolean; ease?: string }[]
  cuts: { frame: number; bar: number; beat: number; from: string; to: string }[]
  sections: { season: string; bars: number; music: string }[]
  cues: { cue: string; frame: number }[]
}

describe('the trial cut of order 451', () => {
  const plan = read('TRIAL-451.json') as Plan
  const cut = buildCut(null, fps, plan)
  const list = cutList(cut, cameraKeys(cut), loopCamera(), takeCameras(cut)) as unknown as Listed

  it('is a plan in a file of its own that reads without a problem', () => {
    expect(planProblems(plan, rules)).toEqual([])
    expect(cutProblems(cut)).toEqual([])
  })

  it('is winter in 5 bars and spring in 6, as the order lays them out', () => {
    expect(list.sections.map((s) => [s.season, s.bars, s.music])).toEqual([
      ['winter', 5, 'winter'],
      ['spring', 6, 'spring'],
    ])
    expect(list.takes.map((t) => [t.id, t.beats])).toEqual([
      ['winter-pull', 8],
      ['winter-door', 4],
      ['winter-lights', 4],
      ['shake-1', 4],
      ['spring-hero', 4],
      ['spring-pond', 4],
      ['spring-tree', 4],
      ['spring-window', 4],
      ['spring-over', 4],
      ['shake-2', 4],
    ])
    expect(list.frameCount).toBe(11 * bar)
  })

  it('pulls back from the macro camera to the hero camera, shakes from the hero camera, and goes on from it after the landing', () => {
    expect(poseGap(framePose(cut, 0), poseById('macro'))).toBeLessThan(1e-9)
    expect(poseGap(framePose(cut, 2 * bar - 1), poseById('hero'))).toBeLessThan(1e-9)
    for (const f of [4 * bar, 5 * bar - 1, 5 * bar, 10 * bar, 11 * bar - 1]) expect(poseGap(framePose(cut, f), poseById('hero')), `frame ${f}`).toBeLessThan(1e-9)
    expect(list.takes.find((t) => t.id === 'spring-hero')!.cut).toBe(false)
  })

  it('cuts hard on bar lines, and moves the camera inside every close take', () => {
    expect(list.cuts.map((c) => [c.frame, c.from, c.to])).toEqual([
      [2 * bar, 'winter-pull', 'winter-door'],
      [3 * bar, 'winter-door', 'winter-lights'],
      [4 * bar, 'winter-lights', 'shake-1'],
      [6 * bar, 'spring-hero', 'spring-pond'],
      [7 * bar, 'spring-pond', 'spring-tree'],
      [8 * bar, 'spring-tree', 'spring-window'],
      [9 * bar, 'spring-window', 'spring-over'],
      [10 * bar, 'spring-over', 'shake-2'],
    ])
    for (const c of list.cuts) expect([c.frame % bar, c.beat]).toEqual([0, 0])
    for (const t of list.takes.filter((x) => x.kind === 'take')) expect(poseGap(framePose(cut, t.first), framePose(cut, t.last)), t.id).toBeGreaterThan(5)
  })

  it('has its cut list in the repo, written by the tool from the same plan', () => {
    const told = read('trial-451', 'CUTLIST.json') as Listed
    expect(told.plan).toBe('trial-451')
    expect(told.frameCount).toBe(list.frameCount)
    expect(told.takes.map((t) => [t.id, t.shot, t.kind, t.first, t.last, t.bar, t.beat, t.beats, t.cut, t.ease])).toEqual(list.takes.map((t) => [t.id, t.shot, t.kind, t.first, t.last, t.bar, t.beat, t.beats, t.cut, t.ease]))
    expect(told.cuts.map((c) => [c.frame, c.from, c.to])).toEqual(list.cuts.map((c) => [c.frame, c.from, c.to]))
    expect(told.cues).toEqual(list.cues)
  })

  it('carries the lens of a camera a take names as the numbers that camera is named with, not as numbers read back from its pose (order 458)', () => {
    const tail = /-?\d+\.\d{9,}/g
    expect(JSON.stringify(list).match(tail)).toBeNull()
    expect(fs.readFileSync(path.resolve(__dirname, '..', 'cut', 'trial-451', 'CUTLIST.json'), 'utf8').match(tail)).toBeNull()
    for (const id of Object.keys(config.cameras)) {
      const rig = rigOf(id)
      expect([id, rig.apertureMm, rig.focusShiftMm]).toEqual([id, lensById(id).apertureMm, lensById(id).focusShiftMm])
      expect(poseOfRig(rig).focusMm, id).toBe(poseById(id).focusMm)
      expect(poseOfRig(rig).apertureMm, id).toBe(poseById(id).apertureMm)
    }
    const pull = takeCameras(cut).find((t) => t.id === 'winter-pull')!.cameras!
    expect([pull.from.apertureMm, pull.from.focusShiftMm]).toEqual([lensById('macro').apertureMm, lensById('macro').focusShiftMm])
    expect([pull.to.apertureMm, pull.to.focusShiftMm]).toEqual([lensById('hero').apertureMm, lensById('hero').focusShiftMm])
    expect(read('trial-451', 'CUTLIST.json').takes[0].cameras).toEqual(pull)
  })
})

describe('an animatic that is drawn from the cameras of a plan', () => {
  const plan = read('TRIAL-451.json') as Plan
  const cut = buildCut(null, fps, plan)
  const list = cutList(cut, cameraKeys(cut), loopCamera(), takeCameras(cut)) as unknown as Listed
  const takeOf = (f: number) => list.takes.find((t) => f >= t.first && f <= t.last)!

  it('draws the film at a lower rate first, then the last frame of every take, then the frames between, each frame once', () => {
    const order = passes(list, 6, 12) as number[][]
    expect(order[0]).toEqual(Array.from({ length: list.frameCount / 12 }, (_, i) => i * 12))
    expect(order[1]).toEqual(list.takes.map((t) => t.last))
    expect(order[2]!.every((i) => i % 6 === 0 && i % 12 !== 0 && takeOf(i).kind !== 'shake')).toBe(true)
    expect(order[3]!.every((i) => i % 6 === 0 && i % 12 !== 0 && takeOf(i).kind === 'shake')).toBe(true)
    const all = order.flat()
    expect(new Set(all).size).toBe(all.length)
    expect(all.length).toBe(list.frameCount / 6 + list.takes.length)
    for (const t of list.takes) expect(order[0]!.includes(t.first), t.id).toBe(true)
  })

  it('refuses a step that would not draw the first frame of a take', () => {
    expect(stepProblems(list, 6)).toEqual([])
    expect(stepProblems(list, 2)).toEqual([])
    expect((stepProblems(list, 10) as string[])[0]).toMatch(/take winter-door begins on frame 288, which a step of 10 frames does not draw: its cut would not be on its beat line/)
    expect(stepProblems(list, 0)).toEqual(['the step is not a whole number of frames, one or more: 0'])
  })

  it('never shows a frame by the picture of another take, so a held picture does not cross a cut', () => {
    const drawn = (passes(list, 6, 12) as number[][])[0]!
    for (let f = 0; f < list.frameCount; f += 2) {
      const d = pictureOf(list, drawn, f) as number
      expect(takeOf(d).id, `frame ${f}`).toBe(takeOf(f).id)
      expect(d).toBeLessThanOrEqual(f)
      expect(f - d).toBeLessThan(12)
    }
    for (const c of list.cuts) {
      expect(pictureOf(list, drawn, c.frame)).toBe(c.frame)
      expect(takeOf(pictureOf(list, drawn, c.frame - 2) as number).id).toBe(c.from)
    }
    expect(pictureOf(list, [0, 12, 300], 290)).toBe(300)
    expect(pictureOf(list, [0, 12], 290)).toBeNull()
  })
})
