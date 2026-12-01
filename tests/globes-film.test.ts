import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, describe, expect, it } from 'vitest'
import { placedShots, shotTimeline, type PlacedDeps } from '../src/capture/globes'
import { probePose } from '../src/capture/showcase'
import { config, tierEvenFromPx, tierMotion, tierSamples, type CameraGiven, type GlobesShot, type RigGiven } from '../src/config'
import { buildCut, type Cut, type Plan } from '../src/film/cut'
import { framesamples, shutterTravelPx } from '../src/film/motion'
import { JOIN_GAP as CUT_JOIN_GAP, cutProblems, cutsIn, framePose, frameRig, joinsNext, poseGap, poseOfRig, rigGiven } from '../src/film/moves'
import { planProblems, SHAKEN_APART_MM as CUT_APART_MM, type ShotRules } from '../src/film/shots'
import { globePoseAt, prerollSeconds } from '../src/film/timeline'
import type { Pose } from '../src/scene/cameras'
import type { GlobePose } from '../src/shake/table'
import { drawnAnimatic } from '../tools/lib/drawn.mjs'
import { Run } from '../tools/lib/frames.mjs'
import { globesFrame, globesShotAt } from '../tools/lib/globes-film.mjs'
import { bodyColours, rgbOf } from '../tools/lib/globes.mjs'
import { JOINS, JOIN_GAP, SHAKEN_APART_MM, shotLayout } from '../tools/lib/globes-shot.mjs'
import { engineHash } from '../tools/lib/hashes.mjs'
import { Session, formatById, renderBusy } from '../tools/lib/page.mjs'
import { readJson, rel } from '../tools/lib/paths.mjs'

type Any = Record<string, any>
const fps = config.film.fps
const beat = Math.round((60 / config.film.defaultBpm) * fps)
const bar = beat * config.film.beatsPerBar
const W = config.formats.preview.width
const H = config.formats.preview.height
const TIER = 'draft'
const FORMAT = config.formats.preview.id
const sha256 = (data: Buffer): string => crypto.createHash('sha256').update(data).digest('hex')
const frameName = (i: number): string => `frame-${String(i).padStart(6, '0')}.png`
const rules: ShotRules = { seasons: config.seasons, cameras: Object.keys(config.cameras), beatsPerBar: config.film.beatsPerBar, globeMm: Math.max(config.globe.sphereDiameterMm, config.globe.baseDiameterMm) }

const open: Plan['shots'][number] = {
  id: 'open',
  kind: 'hold',
  season: 'winter',
  bars: 2,
  takes: [
    { id: 'pull', beats: 6, shows: 'the pull back from the macro camera', from: 'macro', to: 'hero', ease: 'pull' },
    { id: 'wide', beats: 2, shows: 'the whole globe', camera: 'hero' },
  ],
}
const plan: Plan = {
  id: 'test-globes-film',
  shots: [
    open,
    {
      id: 'pair',
      kind: 'globes',
      bars: 1,
      shows: 'two globes side by side',
      room: 'winter',
      music: 'winter',
      takes: [{ id: 'pair-in', beats: 4, shows: 'toward the two from the front', from: { camera: 'hero', distanceMm: 950, aimHeightMm: 60 }, to: { camera: 'hero', distanceMm: 850, aimHeightMm: 60 }, ease: 'out' }],
      globes: [
        { id: 'left', season: 'winter', xMm: -150, zMm: 0 },
        { id: 'right', season: 'spring', xMm: 150, zMm: 0, shake: { beat: 0 } },
      ],
    },
  ],
}
const plain: Plan = { id: 'test-globes-film-plain', shots: [open] }
/** A piece of a plan out of cut/globes (order 469, ruling 473) set into a film as it is: the file's cameras, and its shot after a hold. */
const piecePlan = (name: string): Plan => {
  const file = readJson(rel('cut', 'globes', `${name}.json`))
  return { id: `test-${name}`, cameras: file.cameras, shots: [open, ...file.shots] }
}
const cut = buildCut(null, fps, plan)
const FIRST = 2 * bar
const FRAME = FIRST + 2 * beat

describe("a globes shot of the film: each globe's own time", () => {
  it('reads both plans without a problem', () => {
    for (const p of [plan, plain]) {
      expect(planProblems(p, rules), p.id).toEqual([])
      expect(cutProblems(buildCut(null, fps, p)), p.id).toEqual([])
    }
    expect(cut.globes.map((g) => [g.shot, g.first, g.last, g.room])).toEqual([['pair', FIRST, FIRST + bar - 1, 'winter']])
  })

  it('rests a globe that is not shaken in its season, as a film begins', () => {
    const shot = cut.globes[0]
    const tl = shotTimeline(cut, shot, shot.globes[0])
    expect(tl.id).toBe('globes-shot-winter-rest')
    expect(tl.startSeason).toBe('winter')
    expect(tl.events.map((e) => [e.id, e.startSec, e.from, e.to])).toEqual([['preroll', 0, 'winter', 'winter']])
  })

  it('lifts a shaken globe on the frame the cut names and lands it on the one it names', () => {
    const shot = cut.globes[0]
    const g = shot.globes[1]
    expect([g.shake!.first, g.shake!.landing, g.shake!.to]).toEqual([FIRST, FIRST + bar, 'summer'])
    const tl = shotTimeline(cut, shot, g)
    expect(tl.id).toBe(`globes-shot-spring-summer-0-${bar}-at-${fps}`)
    expect(tl.startSeason).toBe('spring')
    expect(tl.events.length).toBe(2)
    const e = tl.events[1]
    expect([e.from, e.to, e.seconds]).toEqual(['spring', 'summer', bar / fps])
    expect(e.startSec).toBeCloseTo(prerollSeconds, 12)
    expect(shotTimeline(cut, shot, g)).toBe(tl)
  })

  it('names the time by all that makes it: a later shake is another time, the same shake in another shot is the same', () => {
    const later = JSON.parse(JSON.stringify(plan)) as Plan
    const pair = later.shots[1] as Any
    pair.bars = 2
    pair.takes[0].beats = 8
    pair.globes[1].shake = { beat: 2 }
    const c = buildCut(null, fps, later)
    expect(cutProblems(c)).toEqual([])
    const tl = shotTimeline(c, c.globes[0], c.globes[0].globes[1])
    expect(tl.id).toBe(`globes-shot-spring-summer-${2 * beat}-${bar}-at-${fps}`)
    expect(tl.events[1].startSec).toBeCloseTo(prerollSeconds + (2 * beat) / fps, 12)
    const moved = JSON.parse(JSON.stringify(plan)) as Plan
    ;(moved.shots[0] as Any).bars = 3
    ;(moved.shots[0] as Any).takes[1].beats = 6
    const m = buildCut(null, fps, moved)
    expect(m.globes[0].first).toBe(3 * bar)
    expect(shotTimeline(m, m.globes[0], m.globes[0].globes[1])).toBe(shotTimeline(cut, cut.globes[0], cut.globes[0].globes[1]))
  })

  it('keeps one distance for two globes that move at once, in the cut and in the tool', () => {
    expect(SHAKEN_APART_MM).toBe(CUT_APART_MM)
  })

  it('counts the same two globes as moving at once, in the cut and in the tool: where their shakes begin one bar or less apart, the one on the landing of the other among them', () => {
    const cameras: Record<string, CameraGiven> = { door: rigGiven('door', readJson(rel('cut', 'TRIAL-451.json')).cameras) }
    const shaken = (mm: number, left: number, right: number): GlobesShot => ({
      id: 'pair',
      kind: 'globes',
      bars: 3,
      shows: 'two globes side by side, both shaken',
      room: 'winter',
      music: 'winter',
      takes: [{ id: 'pair-held', beats: 12, shows: 'the two from the door', camera: 'door' }],
      globes: [
        { id: 'left', season: 'winter', xMm: -650, zMm: -200, shake: { beat: left } },
        { id: 'right', season: 'spring', xMm: -650 + mm, zMm: -200, shake: { beat: right } },
      ],
    })
    const bar = config.film.beatsPerBar
    for (const [left, right] of [[0, 0], [0, bar - 1], [0, bar], [bar, 0], [0, bar + 1], [bar + 1, 0], [2, 2 * bar]] as const) {
      for (const mm of [CUT_APART_MM - 1, CUT_APART_MM]) {
        const shot = shaken(mm, left, right)
        const atOnce = Math.abs(left - right) <= bar && mm < CUT_APART_MM
        const said = planProblems({ id: 'test-globes-at-once', cameras, shots: [open, shot] }, rules)
        const tool = (): unknown => shotLayout({ cameras, shots: [shot] }, '')
        expect(said, `${left} ${right} ${mm}`).toEqual(atOnce ? [expect.stringMatching(/^globes shot pair: globes left and right move in the same frames, .* and stand 239 mm apart from axis to axis, nearer than the 240 mm that two globes moving at once keep$/)] : [])
        if (atOnce) expect(tool, `${left} ${right} ${mm}`).toThrow('pair: globes left and right move in the same frames and stand 239 mm apart from axis to axis, nearer than the 240 mm that two globes moving at once keep')
        else expect(tool, `${left} ${right} ${mm}`).not.toThrow()
      }
    }
  })

  it('takes the shot four of order 469 as its file holds it, as the last shot of a film: three takes joined without a cut, and each globe lifted and landed on the beats the file names', () => {
    const lifts: Record<string, number[]> = { v1: [8, 8, 8, 8], v2: [5, 6, 7, 8] }
    const seasons = ['winter', 'spring', 'summer', 'fall']
    for (const way of ['v1', 'v2'] as const) {
      const p = piecePlan(`four-${way}`)
      expect(planProblems(p, rules), way).toEqual([])
      const c = buildCut(null, fps, p)
      expect(cutProblems(c), way).toEqual([])
      const shot = c.globes[0]
      expect([shot.shot, shot.first, shot.last, shot.room], way).toEqual([`four-${way}`, FIRST, FIRST + 4 * bar - 1, 'winter'])
      expect(c.frameCount, way).toBe(shot.last + 1)
      expect(
        shot.globes.map((g) => [g.season, g.shake!.to, (g.shake!.first - shot.first) / beat, (g.shake!.landing - shot.first) / beat]),
        way,
      ).toEqual(seasons.map((season, k) => [season, seasons[(k + 1) % 4], lifts[way][k], lifts[way][k] + 4]))
      expect(Math.max(...shot.globes.map((g) => g.shake!.landing)), way).toBe(shot.last + 1 - 4 * beat)
      for (let k = 1; k < 4; k++) expect(Math.hypot(shot.globes[k].xMm - shot.globes[k - 1].xMm, shot.globes[k].zMm - shot.globes[k - 1].zMm), way).toBeGreaterThanOrEqual(SHAKEN_APART_MM)
      const takes = c.takes.filter((t) => t.shot === shot.shot)
      expect(takes.map((t) => [t.id, (t.first - shot.first) / beat, t.beats]), way).toEqual([
        ['four-gather', 0, 6],
        ['four-lock', 6, 6],
        ['four-end', 12, 4],
      ])
      const index = (id: string): number => c.takes.findIndex((t) => t.id === id)
      expect(takes.map((t) => [joinsNext(c, index(t.id)), cutsIn(c, index(t.id))]), way).toEqual([[true, true], [true, false], [false, false]])
      const step = (f: number): number => framePose(c, f).position.distanceTo(framePose(c, f - 1).position)
      for (let f = shot.first + 1; f <= shot.last; f++) expect(step(f), `${way} ${f}`).toBeGreaterThan(1e-4)
      for (const t of takes.slice(1)) for (const f of [t.first - 1, t.first + 1]) expect(Math.abs(step(f) - step(t.first)), `${way} ${t.id} ${f}`).toBeLessThan(0.01)
      expect(framePose(c, shot.last).position.distanceTo(framePose(c, shot.last - 1).position), way).toBeLessThan(0.01)
      for (const g of shot.globes) {
        const tl = shotTimeline(c, shot, g)
        expect(tl.events[1].startSec, `${way} ${g.id}`).toBeCloseTo(prerollSeconds + (g.shake!.first - shot.first) / fps, 12)
        expect([tl.events[1].from, tl.events[1].to, tl.events[1].seconds], `${way} ${g.id}`).toEqual([g.season, g.shake!.to, bar / fps])
      }
    }
  })

  it('takes the three seen so far as their file holds them: 2 bars in the room of summer on its music, nobody shaken, one linear take between the cameras of the two stills that neither starts nor stops in the shot', () => {
    const p = piecePlan('three-seen')
    expect(planProblems(p, rules)).toEqual([])
    const c = buildCut(null, fps, p)
    expect(cutProblems(c)).toEqual([])
    const shot = c.globes[0]
    expect([shot.shot, shot.first, shot.last, shot.room, shot.music]).toEqual(['three-seen', FIRST, FIRST + 2 * bar - 1, 'summer', 'summer'])
    expect(shot.globes.map((g) => [g.season, g.xMm, g.zMm, g.shake])).toEqual([
      ['winter', -232, 330, null],
      ['spring', -30, 430, null],
      ['summer', 144, 526, null],
    ])
    expect(c.takes.filter((t) => t.shot === shot.shot).map((t) => [t.id, t.first, t.beats])).toEqual([['three-past', FIRST, 8]])
    const file = readJson(rel('cut', 'globes', 'three-seen.json'))
    for (const name of ['three-first', 'three-last']) {
      const given = file.cameras[name]
      const still = readJson(rel('cut', 'globes', `${name}.json`)).camera
      expect([given.aimXMm, given.aimHeightMm, given.aimZMm, given.yawDeg, given.pitchDeg, given.distanceMm, given.fovDeg, given.distanceMm + given.focusShiftMm, given.apertureMm], name).toEqual([...still.aim, still.yawDeg, still.pitchDeg, still.distanceMm, still.fovDeg, still.focus, still.apertureMm])
    }
    const step = (f: number): number => framePose(c, f).position.distanceTo(framePose(c, f - 1).position)
    const [begins, middle, ends] = [step(shot.first + 1), step(shot.first + bar), step(shot.last)]
    expect(begins).toBeGreaterThan(0.5)
    expect(middle / begins).toBeGreaterThan(0.85)
    expect(ends / begins).toBeGreaterThan(0.85)
    expect(Math.max(middle, ends) / begins).toBeLessThan(1.15)
  })
})

describe("the trial tool's camera is the cut's", () => {
  const numbers = (r: Any): number[] => [r.fovDeg, r.distanceMm, r.yawDeg, r.pitchDeg, r.aimHeightMm, r.aimXMm ?? 0, r.aimZMm ?? 0, r.apertureMm, r.focusShiftMm]
  const far = (a: number[], b: number[]): number => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
  const worst = (p: Plan, doc: object): number => {
    const c = buildCut(null, fps, p)
    const shot = c.globes[0]
    const tool = shotLayout(doc, '')
    expect(tool.filmFrames, p.id).toBe(shot.last - shot.first + 1)
    let gap = 0
    for (let f = 0; f < tool.filmFrames; f++) {
      const film = shot.first + f
      for (const beside of [0, config.film.shutterDegrees / 360]) gap = Math.max(gap, far(numbers(tool.rigAt(f + beside)), numbers(frameRig(c, film, (film + beside) / fps))))
      const pose = framePose(c, film)
      const cam = tool.cameraAt(f)
      gap = Math.max(gap, far([...cam.position, ...cam.aim, cam.fovDeg, cam.focusMm, cam.apertureMm], [pose.position.x, pose.position.y, pose.position.z, pose.aim.x, pose.aim.y, pose.aim.z, pose.fovDeg, pose.focusMm, pose.apertureMm]))
    }
    return gap
  }

  it('keeps one gap under which a take goes on into the next, in the cut and in the tool', () => {
    expect(JOIN_GAP).toBe(CUT_JOIN_GAP)
  })

  it('on every frame of the three pieces of order 469, and where the shutter closes on it', () => {
    for (const name of ['four-v1', 'four-v2', 'three-seen']) expect(worst(piecePlan(name), readJson(rel('cut', 'globes', `${name}.json`))), name).toBeLessThan(1e-6)
  })

  it('on every frame of a shot whose takes meet in every way: a move that goes on, a move onto a standing camera, a cut, a take that begins one frame on, a middle camera', () => {
    const at = (over: Partial<RigGiven> = {}): RigGiven => ({ fovDeg: 16, distanceMm: 1500, yawDeg: 0, pitchDeg: 8, aimHeightMm: 70, aimXMm: 0, aimZMm: 300, apertureMm: 2, focusShiftMm: 0, ...over })
    const lock = at({ yawDeg: 14, distanceMm: 1300 })
    const stand = at({ yawDeg: 24, distanceMm: 1200 })
    const shot: GlobesShot = {
      id: 'ways',
      kind: 'globes',
      bars: 6,
      shows: 'every way two takes meet',
      room: 'winter',
      music: 'winter',
      takes: [
        { id: 'ways-on', beats: 4, shows: 'a move that the next take goes on from', from: at(), to: lock, ease: 'inOut' },
        { id: 'ways-via', beats: 4, shows: 'a move past a middle camera onto a camera that stands', from: lock, via: at({ yawDeg: 20, distanceMm: 1250, pitchDeg: 10 }), to: stand },
        { id: 'ways-stand', beats: 4, shows: 'the camera stands, and a cut follows', camera: stand },
        { id: 'ways-older', beats: 4, shows: 'a move that the next take begins one frame on from', from: at({ yawDeg: -10 }), to: at({ yawDeg: 4.3 }) },
        { id: 'ways-cut', beats: 4, shows: 'a move that a cut follows', from: at({ yawDeg: 4.4 }), to: at({ yawDeg: 9, aimXMm: 30 }), ease: 'pull' },
        { id: 'ways-last', beats: 4, shows: 'the last move of the shot', from: at({ yawDeg: 30, pitchDeg: 12 }), to: at({ yawDeg: 26, pitchDeg: 9, focusShiftMm: -40 }), ease: 'in' },
      ],
      globes: [
        { id: 'left', season: 'winter', xMm: -150, zMm: 300 },
        { id: 'right', season: 'spring', xMm: 150, zMm: 300 },
      ],
    }
    const p: Plan = { id: 'test-globes-ways', shots: [open, shot] }
    expect(planProblems(p, rules)).toEqual([])
    const c = buildCut(null, fps, p)
    expect(cutProblems(c)).toEqual([])
    const takes = shot.takes!.map((t) => c.takes.findIndex((x) => x.id === t.id))
    expect(takes.map((i) => joinsNext(c, i))).toEqual([true, true, false, false, false, false])
    expect(takes.map((i) => cutsIn(c, i))).toEqual([true, false, false, true, false, true])
    expect(worst(p, shot)).toBeLessThan(1e-6)
  })

  it('on every frame of a shot whose takes lie within that gap of the next in every way of order 478: a curved take keeps its own frames where the next one stands nearer to where it would be one frame on than to its last camera, and is laid over one frame more where the next begins exactly on its last camera, where the take comes to rest on it, and where the next stands nearer to its last camera', () => {
    const cameras: Record<string, CameraGiven> = { door: rigGiven('door', readJson(rel('cut', 'TRIAL-451.json')).cameras) }
    const door = (yawDeg: number): CameraGiven => ({ camera: 'door', yawDeg })
    const rig = (yawDeg: number) => rigGiven(door(yawDeg), cameras)
    const VIA = 26.933949826388645
    const n = 4 * beat
    const yawOf = (w: number): number => VIA * -4 * w * (w - 1) + 36 * 2 * w * (w - 0.5)
    const [onward, onwardLonger] = [yawOf(n / (n - 1)), yawOf((n + 1) / n)]
    expect(onward).toBeCloseTo(36.0001, 9)
    expect(onwardLonger).toBeCloseTo(36.00011136, 8)
    const [NEARER, PLAIN] = [36.000053, 36.000047]
    const gap = (a: number, b: number): number => poseGap(poseOfRig(rig(a)), poseOfRig(rig(b)))
    expect(gap(36, 36.0001)).toBeCloseTo(0.0001678, 7)
    expect(gap(36, 35.9999)).toBeCloseTo(0.0001678, 7)
    for (const yaw of [36.0001, 35.9999, NEARER, PLAIN]) expect(gap(36, yaw)).toBeLessThan(CUT_JOIN_GAP)
    expect(gap(onward, 36.0001)).toBeLessThan(gap(36, 36.0001) / 1e6)
    expect(gap(onward, 35.9999)).toBeGreaterThan(gap(36, 35.9999))
    expect(gap(onward, NEARER)).toBeLessThan(gap(36, NEARER))
    expect(gap(onwardLonger, NEARER)).toBeGreaterThan(gap(36, NEARER))
    expect(gap(onward, PLAIN)).toBeGreaterThan(gap(36, PLAIN))

    const curved = { beats: 4, from: door(0), via: door(VIA), to: door(36) }
    const shot: GlobesShot = {
      id: 'curved',
      kind: 'globes',
      bars: 12,
      shows: 'one curved take, slow at its end alone, met in every way that lies within the gap',
      room: 'winter',
      music: 'winter',
      takes: [
        { id: 'older', shows: 'the curved take', ...curved },
        { id: 'older-on', beats: 4, shows: 'the camera stands where that take would be one frame on', camera: door(36.0001) },
        { id: 'exact', shows: 'the same take', ...curved },
        { id: 'exact-on', beats: 4, shows: 'a move that begins exactly on its last camera', from: door(36), to: door(30) },
        { id: 'rest', shows: 'the same take, eased to rest on its last camera', ...curved, ease: 'out' },
        { id: 'rest-on', beats: 4, shows: 'the camera stands where the take that did not come to rest would be one frame on', camera: door(36.0001) },
        { id: 'short', shows: 'the same take', ...curved },
        { id: 'short-on', beats: 4, shows: 'the camera stands short of its last camera', camera: door(35.9999) },
        { id: 'nearer', shows: 'the same take', ...curved },
        { id: 'nearer-on', beats: 4, shows: 'the camera stands a little nearer to the way carried one frame on than to its last camera', camera: door(NEARER) },
        { id: 'plain', shows: 'the same take', ...curved },
        { id: 'plain-on', beats: 4, shows: 'the camera stands a little nearer to its last camera than to the way carried one frame on', camera: door(PLAIN) },
      ],
      globes: [
        { id: 'left', season: 'winter', xMm: -650, zMm: -200 },
        { id: 'right', season: 'spring', xMm: -350, zMm: -200 },
      ],
    }
    const p: Plan = { id: 'test-globes-curved', cameras, shots: [open, shot] }
    expect(planProblems(p, rules)).toEqual([])
    const c = buildCut(null, fps, p)
    expect(cutProblems(c)).toEqual([])
    const span = (id: string): number[] => c.takes.filter((t) => t.id === id).flatMap((t) => [t.first, t.last])
    expect([span('older'), span('older-on')]).toEqual([[288, 431], [432, 575]])
    const takes = shot.takes!.map((t) => c.takes.findIndex((x) => x.id === t.id))
    expect(takes.map((i) => joinsNext(c, i))).toEqual([false, false, true, false, true, false, true, false, false, false, true, false])
    expect(takes.map((i) => cutsIn(c, i))).toEqual([true, false, true, false, true, false, true, false, true, false, true, false])
    const doc = { cameras, shots: [shot] }
    expect(worst(p, doc)).toBeLessThan(1e-6)

    const tool = shotLayout(doc, '')
    const first = (id: string): number => shot.takes!.findIndex((t) => t.id === id) * n
    for (const id of ['older', 'nearer']) {
      expect(tool.rigAt(first(id) + n - 1), id).toEqual(rig(36))
      expect(tool.rigAt(first(id) + n / 2).yawDeg, id).toBeCloseTo(yawOf(n / 2 / (n - 1)), 9)
      expect(tool.rigAt(first(id) + n / 2).yawDeg, id).toBeGreaterThan(VIA + 0.1)
    }
    for (const id of ['exact', 'short', 'plain']) {
      expect(tool.rigAt(first(id) + n / 2).yawDeg, id).toBe(VIA)
      expect(tool.rigAt(first(id) + n - 1).yawDeg, id).toBeCloseTo(yawOf((n - 1) / n), 9)
      expect(tool.rigAt(first(id) + n - 1).yawDeg, id).toBeLessThan(36)
    }
    expect(tool.rigAt(first('rest') + n / 2).yawDeg).toBeCloseTo(yawOf(0.75), 9)
    expect(tool.rigAt(first('rest') + n - 1).yawDeg).toBeCloseTo(yawOf(1 - 1 / (n * n)), 9)
    expect(tool.rigAt(first('rest') + n - 1).yawDeg).toBeLessThan(36)
    expect(tool.rigAt(first('exact-on'))).toEqual(rig(36))
    expect([first('older-on'), first('rest-on'), first('short-on'), first('nearer-on'), first('plain-on')].map((f) => tool.rigAt(f).yawDeg)).toEqual([36.0001, 36.0001, 35.9999, NEARER, PLAIN])
    const eye = (f: number): number[] => tool.cameraAt(f).position
    const apart = Math.hypot(...eye(first('older') + n / 2).map((v, i) => v - eye(first('exact') + n / 2)[i]!))
    expect(apart).toBeCloseTo(0.26016, 5)
  })
})

describe('a frame of several globes has one count of samples, the largest of its globes', () => {
  const shutter = config.film.shutterDegrees / 360 / fps
  const wide = config.formats.master
  const travelPx: PlacedDeps['travelPx'] = (from, globe, pose) => shutterTravelPx(from, shutter, globe, pose, wide.width, wide.height)
  const QUICK = FIRST + 102
  /** The page's own parts, with a picture that only writes down what it was asked. */
  const stand = (of = cut) => {
    const drawn: { samples: number; salt: number; even: boolean }[] = []
    const placed = placedShots({
      ready: Promise.resolve(),
      along: () => async () => ({ season: 'winter', beat: null, sinceLanding: 0 }) as never,
      picture: async (_at, _time, _shutter, _pose, samples, salt, travel) => void drawn.push({ samples, salt, even: travel !== undefined }),
      shot: (tier, from, globe, pose) => {
        const px = travelPx(from, globe, pose)
        const even = tierEvenFromPx(tier)
        return { samples: framesamples(tierSamples(tier), tierMotion(tier), () => px), travelPx: px, ...(even !== undefined && px >= even ? { travel: {} } : {}) }
      },
      probe: probePose,
      travelPx,
      shutter,
      setTier: () => undefined,
      cut: () => of,
    })
    return { placed, drawn }
  }
  /** A globe's own travel in a frame, worked out here: its own time, and the frame's camera moved against its place. */
  const own = (k: number, frame: number): number => {
    const shot = cut.globes[0]
    const g = shot.globes[k]
    const tl = shotTimeline(cut, shot, g)
    const t = prerollSeconds + (frame - shot.first) / fps
    const globe = (sec: number): GlobePose => globePoseAt(tl, sec)
    const pose = (sec: number): Pose => {
      const p = framePose(cut, frame, frame / fps + (sec - t))
      p.position.x -= g.xMm
      p.aim.x -= g.xMm
      p.position.z -= g.zMm
      p.aim.z -= g.zMm
      return p
    }
    return travelPx(t, globe, pose)
  }
  const final = (px: number): number => framesamples(tierSamples('final'), tierMotion('final'), () => px)

  it('is asked beforehand as the count of a frame of one globe is, and is null for a frame of one globe', () => {
    const { placed } = stand()
    expect(placed.samples(FIRST - 1, 'final')).toBeNull()
    expect(placed.samples(FIRST + bar, 'final')).toBeNull()
    const [rest, shaken] = [own(0, QUICK), own(1, QUICK)]
    expect(rest).toBeGreaterThan(0)
    expect(shaken).toBeGreaterThan(rest)
    expect(final(rest)).toBe(tierSamples('final'))
    expect(final(shaken)).toBeGreaterThan(tierSamples('final'))
    expect(placed.samples(QUICK, 'final')).toEqual({ samples: final(shaken), travelPx: shaken, even: true })
    expect(placed.samples(QUICK, 'draft')).toEqual({ samples: tierSamples('draft'), travelPx: shaken, even: false })
    expect(placed.samples(QUICK, 'final-40')).toEqual({ samples: 40, travelPx: shaken, even: true })
    expect(placed.samples(QUICK, 'samples-7')).toEqual({ samples: 7, travelPx: shaken, even: false })
  })

  it('draws every globe of the frame with it: the one at rest with the count of the one that is shaken, each with even times by its own travel', async () => {
    const { placed, drawn } = stand()
    const most = final(own(1, QUICK))
    for (const tier of ['final', `final-${most}`]) {
      drawn.length = 0
      await placed.film({ frame: QUICK, globe: 0, tier, room: 'winter', lamps: 'room' })
      await placed.film({ frame: QUICK, globe: 1, tier, room: 'winter', lamps: 'room' })
      expect(drawn, tier).toEqual([
        { samples: most, salt: QUICK + 1, even: false },
        { samples: most, salt: QUICK + 1, even: true },
      ])
    }
    drawn.length = 0
    await placed.film({ frame: QUICK, globe: 0, tier: 'draft', room: 'winter', lamps: 'room' })
    await placed.film({ frame: QUICK, globe: 1, tier: 'samples-7', room: 'winter', lamps: 'room' })
    expect(drawn.map((d) => d.samples)).toEqual([tierSamples('draft'), 7])
  })

  it('says of the shot what the rules are read from: its room, whether a take moves, each globe with its place and its shake, and the camera of the frame', () => {
    const { placed } = stand()
    expect(placed.shot(FIRST - 1)).toBeNull()
    expect(placed.shot(FIRST + bar)).toBeNull()
    const s = placed.shot(FRAME)!
    expect([s.shot, s.first, s.last, s.room, s.moves]).toEqual(['pair', FIRST, FIRST + bar - 1, 'winter', true])
    expect(s.globes).toEqual([
      { id: 'left', season: 'winter', at: [-150, 0], shake: null },
      { id: 'right', season: 'spring', at: [150, 0], shake: { to: 'summer', first: FIRST, landing: FIRST + bar } },
    ])
    const p = framePose(cut, FRAME)
    expect(s.camera).toEqual({ position: [p.position.x, p.position.y, p.position.z], aim: [p.aim.x, p.aim.y, p.aim.z], fovDeg: p.fovDeg, focusMm: p.focusMm, apertureMm: p.apertureMm })
    expect(s.camera.position[2]).toBeLessThan(placed.shot(FIRST)!.camera.position[2])
    const locked = JSON.parse(JSON.stringify(plan)) as Plan
    ;(locked.shots[1] as Any).takes = [{ id: 'pair-still', beats: 4, shows: 'the two from the front', camera: 'hero' }]
    const c = buildCut(null, fps, locked)
    expect(cutProblems(c)).toEqual([])
    expect(stand(c).placed.shot(FRAME)!.moves).toBe(false)
  })

  it('refuses a frame of one globe and a globe the shot does not hold', async () => {
    const { placed, drawn } = stand()
    await expect(placed.film({ frame: FIRST - 1, globe: 0, tier: 'draft' })).rejects.toThrow(`frame ${FIRST - 1} lies in no globes shot`)
    await expect(placed.film({ frame: FIRST, globe: 2, tier: 'draft' })).rejects.toThrow('the globes shot pair holds 2 globes, and globe 2 is asked')
    expect(drawn).toEqual([])
  })
})

describe('the pace and the spread of a globe before a join are measured on the take that goes on into it, as in a frame of one globe (order 478)', () => {
  const shutter = config.film.shutterDegrees / 360 / fps
  type Camera = (sec: number) => Pose
  const back = [0.5, 0.25, 1 / 16, 1e-3]
  const on = [0, 0.25, 0.5, 1]
  const nine = (p: Pose): number[] => [p.position.x, p.position.y, p.position.z, p.aim.x, p.aim.y, p.aim.z, p.fovDeg, p.focusMm, p.apertureMm]
  const apart = (a: Pose, b: Pose): number => Math.max(...nine(a).map((v, i) => Math.abs(v - nine(b)[i])))
  const SAME = 1e-9
  /** The page's own parts, with a shot, a picture and a travel that only write down the camera they were handed. */
  const stand = (of: Cut) => {
    const handed: { pose: Camera; probe: Camera | undefined }[] = []
    const drawn: Camera[] = []
    const counted: Camera[] = []
    const placed = placedShots({
      ready: Promise.resolve(),
      along: () => async () => ({ season: 'winter', beat: null, sinceLanding: 0 }) as never,
      picture: async (_at, _time, _shutter, pose) => void drawn.push(pose),
      shot: (_tier, _from, _globe, pose, probe) => (handed.push({ pose, probe }), { samples: 1, travelPx: 0 }),
      probe: probePose,
      travelPx: (_from, _globe, pose) => (counted.push(pose), 0),
      shutter,
      setTier: () => undefined,
      cut: () => of,
    })
    return { placed, handed, drawn, counted }
  }
  /** The camera of a frame of the film at a time of the film, moved against a globe's place, worked out here. */
  const against = (of: Cut, k: number, frame: number, filmSec: number): Pose => {
    const g = of.globes[0].globes[k]
    const p = framePose(of, frame, filmSec)
    p.position.x -= g.xMm
    p.aim.x -= g.xMm
    p.position.z -= g.zMm
    p.aim.z -= g.zMm
    return p
  }
  /** One globe of one frame, asked of the page's parts: the cameras the shot and the count were handed, and the globe's own time of the frame. Every sample is drawn with the camera the shot was handed first. */
  const ask = async (of: Cut, k: number, frame: number) => {
    const s = stand(of)
    await s.placed.film({ frame, globe: k, tier: 'final', room: 'winter', lamps: 'room' })
    expect([s.handed.length, s.drawn.length, s.counted.length]).toEqual([1, 1, of.globes[0].globes.length])
    expect(s.drawn[0]).toBe(s.handed[0].pose)
    expect(s.handed[0].probe).not.toBe(s.handed[0].pose)
    return { pose: s.handed[0].pose, probe: s.handed[0].probe!, counted: s.counted[k], t: prerollSeconds + (frame - of.globes[0].first) / fps }
  }
  const first = (of: Cut, id: string): number => of.takes.find((t) => t.id === id)!.first

  const cameras: Record<string, CameraGiven> = { door: rigGiven('door', readJson(rel('cut', 'TRIAL-451.json')).cameras) }
  const door = (yawDeg: number): CameraGiven => ({ camera: 'door', yawDeg })
  const made: Plan = {
    id: 'test-globes-probe',
    cameras,
    shots: [
      open,
      {
        id: 'turn',
        kind: 'globes',
        bars: 4,
        shows: 'two globes, the camera round them in takes that meet in three ways',
        room: 'winter',
        music: 'winter',
        takes: [
          { id: 'even', beats: 4, shows: 'round at one pace', from: door(0), to: door(36) },
          { id: 'from-rest', beats: 4, shows: 'on from there, slow at first', from: door(36), to: door(72), ease: 'in' },
          { id: 'older', beats: 4, shows: 'after a cut, a take that the next one stands one frame further on from', from: door(90), via: door(90 + 26.933949826388645), to: door(126) },
          { id: 'older-on', beats: 4, shows: 'the camera stands there', camera: door(126.0001) },
        ],
        globes: [
          { id: 'left', season: 'winter', xMm: -650, zMm: -200 },
          { id: 'right', season: 'spring', xMm: -350, zMm: -200, shake: { beat: 3 } },
        ],
      },
    ],
  }
  const turn = buildCut(null, fps, made)

  it('hands the pace and the spread of each globe, before the first frame of a take that the take before goes on into, the camera of the take before on its longer way, moved against the globe', async () => {
    expect(planProblems(made, rules)).toEqual([])
    expect(cutProblems(turn)).toEqual([])
    expect(['even', 'from-rest', 'older', 'older-on'].map((id) => joinsNext(turn, turn.takes.findIndex((t) => t.id === id)))).toEqual([true, false, false, false])
    expect(['even', 'from-rest', 'older', 'older-on'].map((id) => cutsIn(turn, turn.takes.findIndex((t) => t.id === id)))).toEqual([true, false, true, false])
    const frame = first(turn, 'from-rest')
    expect(frameRig(turn, frame, (frame - 0.5) / fps).yawDeg).toBe(36)
    expect(frameRig(turn, frame - 1, (frame - 0.5) / fps).yawDeg).toBeCloseTo(36 - 18 / (4 * beat), 9)
    for (const k of [0, 1]) {
      const { pose, probe, t } = await ask(turn, k, frame)
      for (const b of back) {
        expect(apart(probe(t - b / fps), against(turn, k, frame - 1, (frame - b) / fps)), `globe ${k}, ${b} of a frame before`).toBeLessThan(SAME)
        expect(apart(pose(t - b / fps), against(turn, k, frame, (frame - b) / fps)), `globe ${k}, ${b} of a frame before`).toBeLessThan(SAME)
      }
      for (const a of on) expect(probe(t + a / fps), `globe ${k}, ${a} of a frame on`).toEqual(pose(t + a / fps))
      expect(apart(probe(t - 0.5 / fps), pose(t - 0.5 / fps))).toBeGreaterThan(0.1)
    }
    const [left, right] = [await ask(turn, 0, frame), await ask(turn, 1, frame)]
    const [a, b] = [left.probe(left.t - 0.5 / fps), right.probe(right.t - 0.5 / fps)]
    expect([b.position.x - a.position.x, b.position.z - a.position.z, b.aim.x - a.aim.x, b.aim.z - a.aim.z].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([-300, 0, -300, 0])
  })

  it('hands them the camera of the frame\'s own take wherever no take goes on over a join: on the first frame of the shot, on a later frame of a joined take, before and after a cut, after a take written the older way, and in a shot of one take', async () => {
    const three = buildCut(null, fps, piecePlan('three-seen'))
    const asked: [string, Cut, number][] = [
      ['the first frame of the shot', turn, first(turn, 'even')],
      ['the second frame of a joined take', turn, first(turn, 'from-rest') + 1],
      ['the last frame before a cut', turn, first(turn, 'older') - 1],
      ['the first frame after a cut', turn, first(turn, 'older')],
      ['the first frame after the older way', turn, first(turn, 'older-on')],
      ['the first frame of three-seen', three, three.globes[0].first],
      ['the second frame of three-seen', three, three.globes[0].first + 1],
    ]
    for (const [name, of, frame] of asked) {
      for (let k = 0; k < of.globes[0].globes.length; k++) {
        const { pose, probe, t } = await ask(of, k, frame)
        for (const b of [...back.map((v) => -v), ...on]) expect(probe(t + b / fps), `${name}, globe ${k}, ${b} of a frame beside it`).toEqual(pose(t + b / fps))
      }
    }
  })

  it('at both joins of the shot four as its two files hold it, and on no other frame of it; every sample is drawn, and the samples are counted, with the camera of the frame\'s own take', async () => {
    for (const name of ['four-v1', 'four-v2']) {
      const c = buildCut(null, fps, piecePlan(name))
      const shot = c.globes[0]
      expect(shot.takes.map((id) => joinsNext(c, c.takes.findIndex((t) => t.id === id))), name).toEqual([true, true, false])
      const joins = [first(c, 'four-lock'), first(c, 'four-end')]
      expect(joins).toEqual([shot.first + 6 * beat, shot.first + 12 * beat])
      let asked = 0
      for (let frame = shot.first; frame <= shot.last; frame++) {
        for (let k = 0; k < shot.globes.length; k++) {
          const { pose, probe, counted, t } = await ask(c, k, frame)
          for (const b of back) {
            const sec = t - b / fps
            const own = against(c, k, frame, (frame - b) / fps)
            expect(apart(pose(sec), own), `${name}, frame ${frame}, globe ${k}`).toBeLessThan(SAME)
            expect(counted(sec), `${name}, frame ${frame}, globe ${k}`).toEqual(pose(sec))
            if (joins.includes(frame)) expect(apart(probe(sec), against(c, k, frame - 1, (frame - b) / fps)), `${name}, frame ${frame}, globe ${k}, ${b} of a frame before`).toBeLessThan(SAME)
            else expect(probe(sec), `${name}, frame ${frame}, globe ${k}, ${b} of a frame before`).toEqual(pose(sec))
          }
          for (const a of on) expect(probe(t + a / fps), `${name}, frame ${frame}, globe ${k}, ${a} of a frame on`).toEqual(pose(t + a / fps))
          if (joins.includes(frame)) expect(apart(probe(t - 0.5 / fps), pose(t - 0.5 / fps)), `${name}, frame ${frame}, globe ${k}`).toBeGreaterThan(1e-4)
          asked++
        }
      }
      expect(asked).toBe(4 * 4 * bar)
    }
  })

  it('by the page itself: the globes of a shot are handed the camera that a frame of one globe is handed', () => {
    const page = fs.readFileSync(rel('src', 'capture', 'showcase.ts'), 'utf8')
    expect(page).toContain('    shot,\n    probe: probePose,\n')
    const globes = fs.readFileSync(rel('src', 'capture', 'globes.ts'), 'utf8')
    expect(globes).toContain('const probe = (sec: number): Pose => moved(deps.probe(cut, frame, filmTime(sec)))')
    expect(globes).toContain('const f = deps.shot(spec.tier, t, globe, pose, probe)')
    expect(globes).toContain('deps.picture(at, t, deps.shutter, pose, count(cut, shot, spec.frame, spec.tier).samples, spec.frame + 1, f.travel)')
    expect(globes).toContain('deps.travelPx(o.t, o.globe, o.pose)')
  })
})

const picture = async (k: number): Promise<Buffer> => {
  const data = Buffer.alloc(W * H * 3)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) data[(y * W + x) * 3 + c] = (x * (k + 1) + y * (c + 2) + 37 * k) % 256
  return sharp(data, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer()
}

interface Fake {
  calls: string[]
  page: Any
  session: Any
}

/** A page and a session that draw nothing: the page's calls are written down, and every picture is one made here. */
async function fake(shots: Any[], placedShot: Any | null): Promise<Fake> {
  const calls: string[] = []
  const pictures = await Promise.all([0, 1, 2, 3, 4].map(picture))
  let grabbed = 0
  const state = { season: 'winter', beat: null, sinceLanding: 0, globe: { heightMm: 0, tiltDeg: [0, 0] } }
  let diagnostic = 'none'
  let samples = 0
  const showcase = {
    film: () => (calls.push('film'), { shots }),
    setDiagnostic: (d: string) => void (diagnostic = d),
    renderFilmFrame: async (i: number, t: string) => void calls.push(`renderFilmFrame ${i} ${t}`),
    renderLoopFrame: async (i: number, t: string) => void calls.push(`renderLoopFrame ${i} ${t}`),
    dev: {
      timings: () => ({ samples }),
      parts: () => (calls.push('parts'), [{ name: 'glass', color: 0x102030 }, { name: 'base', color: 0x405060 }]),
      sanity: () => (calls.push('sanity'), { invalid: 3, pixels: W * H, first: { x: 5, y: 6, channel: 'r', kind: 'nan' } }),
      placed: {
        shot: (i: number) => (calls.push(`placed.shot ${i}`), placedShot),
        film: async (call: Any) => {
          samples += 2
          calls.push(`placed.film ${diagnostic} ${JSON.stringify(call)}`)
          return { ...state, season: placedShot!.globes[call.globe].season }
        },
      },
    },
  }
  const page = {
    evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => {
      const g = globalThis as Any
      const before = g.window
      g.window = { showcase }
      try {
        return await fn(arg)
      } finally {
        if (before === undefined) delete g.window
        else g.window = before
      }
    },
  }
  const session = { grab: async () => (calls.push('grab'), pictures[grabbed++ % pictures.length]), grabStage: async () => (calls.push('grabStage'), pictures[0]) }
  return { calls, page, session }
}

const track = (kind: string): Any => ({ kind, name: kind === 'film' ? 'film-b' : kind, tier: TIER, format: formatById(FORMAT) })
const shotsOf = (c: typeof cut): Any[] => c.spans.map((s) => ({ id: s.shot.id, kind: s.shot.kind, first: s.first, last: s.last }))

describe('a frame of the film: which frames are laid together', () => {
  it('finds the globes shot a frame lies in, and none for a frame of one globe', () => {
    const shots = shotsOf(cut)
    expect(globesShotAt(shots, FIRST - 1)).toBe(null)
    expect(globesShotAt(shots, FIRST)!.id).toBe('pair')
    expect(globesShotAt(shots, FIRST + bar - 1)!.id).toBe('pair')
    expect(globesShotAt(shots, FIRST + bar)).toBe(null)
    expect(globesShotAt(shotsOf(buildCut(null, fps, plain)), FIRST)).toBe(null)
  })

  it('draws a film without a globes shot by the calls it was drawn by: the frame, then the picture, and the bytes as they came', async () => {
    const f = await fake(shotsOf(buildCut(null)), null)
    const run = new Run(f.session, { looks: false, say: () => {} })
    const first = await run.frame(track('film'), f.page, 7)
    const second = await run.frame(track('film'), f.page, 9)
    expect(f.calls).toEqual(['film', 'renderFilmFrame 7 draft', 'grab', 'renderFilmFrame 9 draft', 'grab'])
    expect(sha256(first)).toBe(sha256(await picture(0)))
    expect(sha256(second)).toBe(sha256(await picture(1)))
    expect(await run.sanity(f.page)).toEqual({ invalid: 3, pixels: W * H, first: { x: 5, y: 6, channel: 'r', kind: 'nan' } })
  })

  it('asks nothing of the film for a frame of the loop', async () => {
    const f = await fake(shotsOf(cut), null)
    const run = new Run(f.session, { looks: false, say: () => {} })
    await run.frame(track('loop'), f.page, FRAME)
    expect(f.calls).toEqual([`renderLoopFrame ${FRAME} draft`, 'grab'])
  })

  it('draws a frame of one globe of a film that holds a globes shot as before', async () => {
    const f = await fake(shotsOf(cut), null)
    const run = new Run(f.session, { looks: false, say: () => {} })
    await run.frame(track('film'), f.page, FIRST - 1)
    expect(f.calls).toEqual(['film', `renderFilmFrame ${FIRST - 1} draft`, 'grab'])
  })

  const placedShot = (moves: boolean, shaken: boolean): Any => ({
    shot: 'pair',
    first: FIRST,
    last: FIRST + bar - 1,
    room: 'winter',
    moves,
    globes: [
      { id: 'left', season: 'winter', at: [-150, 0], shake: null },
      { id: 'right', season: 'spring', at: [150, 0], shake: shaken ? { to: 'summer', first: FIRST, landing: FIRST + bar } : null },
    ],
    camera: { position: [0, 180, 900], aim: [0, 60, 0], fovDeg: 30, focusMm: 900, apertureMm: 4 },
  })

  it('draws each globe of a frame in a globes shot by itself, its parts first, in the room and under the lamps the rules give, and lays them together', async () => {
    const f = await fake(shotsOf(cut), placedShot(true, true))
    const run = new Run(f.session, { looks: false, say: () => {} })
    const png = await run.frame({ ...track('film'), tier: 'review' }, f.page, FRAME)
    const call = (globe: number, tier: string) => JSON.stringify({ frame: FRAME, globe, room: 'winter', lamps: 'room', tier })
    expect(f.calls).toEqual([
      'film',
      `placed.shot ${FRAME}`,
      'parts',
      `placed.film ids ${call(0, 'draft')}`,
      'grab',
      `placed.film none ${call(0, 'review')}`,
      'sanity',
      'grab',
      `placed.film ids ${call(1, 'draft')}`,
      'grab',
      `placed.film none ${call(1, 'review')}`,
      'sanity',
      'grab',
    ])
    const meta = await sharp(png).metadata()
    expect([meta.width, meta.height, meta.format]).toEqual([W, H, 'png'])
    expect(await run.sanity(f.page)).toEqual({ invalid: 6, pixels: 2 * W * H, first: { x: 5, y: 6, channel: 'r', kind: 'nan' } })
    await run.frame(track('film'), f.page, FIRST - 1)
    expect(f.calls.slice(-2)).toEqual([`renderFilmFrame ${FIRST - 1} draft`, 'grab'])
    f.calls.length = 0
    expect(await run.sanity(f.page)).toEqual({ invalid: 3, pixels: W * H, first: { x: 5, y: 6, channel: 'r', kind: 'nan' } })
    expect(f.calls).toEqual(['sanity'])
  })

  it('keeps each globe under the lamps of its own season where no take of the shot moves, and counts nothing where it is not asked', async () => {
    const f = await fake(shotsOf(cut), placedShot(false, false))
    const got = await globesFrame({ session: f.session, page: f.page, index: FRAME, tier: TIER, format: FORMAT })
    expect(f.calls.filter((c) => c.startsWith('placed.film')).map((c) => JSON.parse(c.slice(c.indexOf('{'))).lamps)).toEqual(['own', 'own', 'own', 'own'])
    expect(f.calls.includes('sanity')).toBe(false)
    expect([got.sanity, got.shot, got.room, got.seasons]).toEqual([null, 'pair', 'winter', 'winter, spring'])
    expect(got.globes.map((g: Any) => [g.id, g.season])).toEqual([
      ['left', 'winter'],
      ['right', 'spring'],
    ])
  })

  it('lays a shot with a shaken globe together by the wider joins, and one at rest by the narrow ones', async () => {
    const laid = async (shaken: boolean): Promise<string> => {
      const f = await fake(shotsOf(cut), placedShot(false, shaken))
      return sha256((await globesFrame({ session: f.session, page: f.page, index: FRAME, tier: TIER, format: FORMAT })).png)
    }
    expect(JOINS.shaken).toBeGreaterThan(JOINS.atRest)
    expect(await laid(true)).not.toBe(await laid(false))
    expect(await laid(true)).toBe(await laid(true))
  })

  it('refuses a shot without a room, and two shaken globes that stand too near, before anything is drawn', async () => {
    const none = await fake(shotsOf(cut), { ...placedShot(false, false), room: undefined })
    await expect(globesFrame({ session: none.session, page: none.page, index: FRAME, tier: TIER, format: FORMAT })).rejects.toThrow(/^pair: a globes shot names its room/)
    expect(none.calls).toEqual([`placed.shot ${FRAME}`])
    const near = placedShot(false, true)
    near.globes[0].shake = { to: 'spring', first: FIRST, landing: FIRST + bar }
    near.globes[1].at = [SHAKEN_APART_MM - 150 - 1, 0]
    const f = await fake(shotsOf(cut), near)
    await expect(globesFrame({ session: f.session, page: f.page, index: FRAME, tier: TIER, format: FORMAT })).rejects.toThrow(/^pair: globes left and right move in the same frames and stand 239 mm apart/)
    expect(f.calls).toEqual([`placed.shot ${FRAME}`])
  })

  it('says so where the frame lies in no globes shot', async () => {
    const f = await fake(shotsOf(cut), null)
    await expect(globesFrame({ session: f.session, page: f.page, index: 3, tier: TIER, format: FORMAT })).rejects.toThrow('frame 3 lies in no globes shot')
  })
})

/** A mask of w by h grown by r px, or with r px taken off its edge. */
function spread(mask: Uint8Array, w: number, h: number, r: number, grow: boolean): Uint8Array {
  const pass = (from: Uint8Array, step: number, count: number, lines: number, lineStep: number): Uint8Array => {
    const to = new Uint8Array(from.length)
    for (let l = 0; l < lines; l++) {
      for (let i = 0; i < count; i++) {
        let found = false
        for (let d = -r; d <= r && !found; d++) found = (i + d >= 0 && i + d < count && from[l * lineStep + (i + d) * step] === 1) === grow
        to[l * lineStep + i * step] = found === grow ? 1 : 0
      }
    }
    return to
  }
  return pass(pass(mask, 1, w, h, w), w, h, w, 1)
}

const built = fs.existsSync(rel('dist', 'build.json')) && readJson(rel('dist', 'build.json')).engineHash === engineHash()
const ROOT = rel('out', 'work', 'tests', `globes-film-${process.pid}`)
const LONG = 20 * 60 * 1000

describe.skipIf(!built || renderBusy() !== null)('a globes shot drawn by the page, where the workspace holds a build of this source and no render runs', () => {
  const planFile = (p: Plan): string => {
    fs.mkdirSync(ROOT, { recursive: true })
    const file = path.join(ROOT, `${p.id}.json`)
    fs.writeFileSync(file, JSON.stringify(p, null, 2))
    return file
  }
  type Drawn = { png: Buffer; record: Any; files: string[] }
  /** The animatic opens a session of its own, so it is asked only where this file holds none. */
  const animatic = async (p: Plan, frame: number, into: string): Promise<Drawn> => {
    const dir = path.join(ROOT, into)
    await drawnAnimatic({ plan: planFile(p), tier: TIER, format: FORMAT, first: frame, last: frame, join: 'no', frames: dir }, () => {})
    return { png: fs.readFileSync(path.join(dir, frameName(frame))), record: readJson(path.join(dir, 'frames.json')), files: fs.readdirSync(dir).filter((f) => f.endsWith('.png')) }
  }
  let asked = 0
  let reference: Promise<Drawn> | null = null
  /** The frame of the small plan through the animatic: drawn by the first case that asks for it, in whatever order the cases run. */
  const first = (): Promise<Drawn> =>
    (reference ??= animatic(plan, FRAME, `first-${++asked}`).catch((err: unknown) => {
      reference = null
      throw err
    }))
  /** A session of one case: opened in it and closed in it, whatever the case finds, so that no lock is left behind. */
  const withSession = async (work: (session: Any) => Promise<void>): Promise<void> => {
    const session = await Session.open({ what: 'tests/globes-film.test.ts', say: () => {} })
    try {
      await work(session)
    } finally {
      await session.close()
    }
  }
  const pageOf = async (session: Any, p: Plan): Promise<Any> => {
    const page = await session.page({ format: FORMAT })
    await page.evaluate((q: unknown) => (window as Any).showcase.dev.usePlan(q), p)
    return page
  }
  const own = async (session: Any, page: Any, frame: number): Promise<Buffer> => {
    await page.evaluate(([i, t]: [number, string]) => (window as Any).showcase.renderFilmFrame(i, t), [frame, TIER])
    return session.grab(page)
  }
  const close = async (session: Any, page: Any): Promise<void> => {
    await page.context().close()
    session.pages.delete(page)
  }

  afterAll(() => {
    fs.rmSync(ROOT, { recursive: true, force: true })
  })

  it(
    'draws a frame of a globes shot of a small plan through the animatic: one picture of the format, written down under its shot with the seasons of its globes',
    async () => {
      const got = await first()
      expect(got.files).toEqual([frameName(FRAME)])
      const meta = await sharp(got.png).metadata()
      expect([meta.width, meta.height]).toEqual([W, H])
      const stats = await sharp(got.png).stats()
      expect(Math.min(...stats.channels.map((c) => c.stdev))).toBeGreaterThan(4)
      const entry = got.record.frames[FRAME]
      expect(entry.sha256).toBe(sha256(got.png))
      expect([entry.shot, entry.season]).toEqual(['pair', 'winter, spring'])
      expect(Object.keys(got.record.frames)).toEqual([String(FRAME)])
    },
    LONG,
  )

  it(
    'draws the same bytes on a second run into another folder',
    async () => {
      const once = await first()
      const again = await animatic(plan, FRAME, 'second')
      expect(sha256(again.png)).toBe(sha256(once.png))
    },
    LONG,
  )

  it(
    'draws the last picture of the shot four of order 469 through the animatic: four globes shaken one after another, each landed in its next season',
    async () => {
      const last = FIRST + 4 * bar - 1
      const got = await animatic(piecePlan('four-v2'), last, 'four')
      expect(got.files).toEqual([frameName(last)])
      const meta = await sharp(got.png).metadata()
      expect([meta.width, meta.height]).toEqual([W, H])
      const stats = await sharp(got.png).stats()
      expect(Math.min(...stats.channels.map((c) => c.stdev))).toBeGreaterThan(4)
      const entry = got.record.frames[last]
      expect(entry.sha256).toBe(sha256(got.png))
      expect([entry.shot, entry.season]).toEqual(['four-v2', 'spring, summer, fall, winter'])
    },
    LONG,
  )

  it(
    "shows every one of the four landed globes of the shot four: inside each body, as the picture of its parts gives it, the frame holds that globe's own pixels",
    async () => {
      const last = FIRST + 4 * bar - 1
      const names = (piecePlan('four-v2').shots[1] as Any).globes.map((g: Any) => g.id) as string[]
      expect(names.length).toBe(4)
      await withSession(async (session) => {
        const page = await pageOf(session, piecePlan('four-v2'))
        const grabbed: Buffer[] = []
        const grab = session.grab.bind(session)
        session.grab = async (p: Any): Promise<Buffer> => {
          const png = await grab(p)
          grabbed.push(png)
          return png
        }
        const run = new Run(session, { looks: false, say: () => {} })
        const frame = await rgbOf(await run.frame(track('film'), page, last))
        const body = new Set(bodyColours(await page.evaluate(() => (window as Any).showcase.dev.parts())).map((c: number[]) => (c[0]! << 16) | (c[1]! << 8) | c[2]!))
        await close(session, page)
        expect(grabbed.length, 'two pictures of each globe: its parts, then its own').toBe(2 * names.length)
        const bodies: Uint8Array[] = []
        const owns: Uint8Array[] = []
        for (let k = 0; k < names.length; k++) {
          const parts = await rgbOf(grabbed[2 * k]!)
          bodies.push(Uint8Array.from({ length: W * H }, (_, i) => (body.has((parts[i * 3]! << 16) | (parts[i * 3 + 1]! << 8) | parts[i * 3 + 2]!) ? 1 : 0)))
          owns.push(await rgbOf(grabbed[2 * k + 1]!))
        }
        for (let k = 0; k < names.length; k++) {
          const inner = spread(bodies[k]!, W, H, 3, false)
          const others = bodies.filter((_, j) => j !== k).map((m) => spread(m, W, H, 3, true))
          let inside = 0
          let off = 0
          for (let i = 0; i < W * H; i++) {
            if (!inner[i] || others.some((o) => o[i])) continue
            inside++
            if (frame[i * 3] !== owns[k]![i * 3] || frame[i * 3 + 1] !== owns[k]![i * 3 + 1] || frame[i * 3 + 2] !== owns[k]![i * 3 + 2]) off++
          }
          expect(inside, `pixels well inside the body of ${names[k]}`).toBeGreaterThan(10000)
          expect(off, `of the ${inside} pixels well inside the body of ${names[k]}, those that are not its own`).toBe(0)
        }
      })
    },
    LONG,
  )

  it(
    "gives the same bytes by the film's own drawing, from the camera the cut gives the frame, with the count summed over both globes",
    async () => {
      const through = await first()
      await withSession(async (session) => {
        const page = await pageOf(session, plan)
        const seen = await page.evaluate((i: number) => (window as Any).showcase.dev.placed.shot(i), FRAME)
        const pose = framePose(cut, FRAME)
        expect([seen.shot, seen.first, seen.last, seen.room, seen.moves]).toEqual(['pair', FIRST, FIRST + bar - 1, 'winter', true])
        expect(seen.globes).toEqual([
          { id: 'left', season: 'winter', at: [-150, 0], shake: null },
          { id: 'right', season: 'spring', at: [150, 0], shake: { to: 'summer', first: FIRST, landing: FIRST + bar } },
        ])
        const numbers = [...seen.camera.position, ...seen.camera.aim, seen.camera.fovDeg, seen.camera.focusMm, seen.camera.apertureMm]
        const wanted = [pose.position.x, pose.position.y, pose.position.z, pose.aim.x, pose.aim.y, pose.aim.z, pose.fovDeg, pose.focusMm, pose.apertureMm]
        numbers.forEach((v: number, k: number) => expect(v, `number ${k} of the camera`).toBeCloseTo(wanted[k], 9))
        expect(await page.evaluate((i: number) => (window as Any).showcase.dev.placed.shot(i), FIRST - 1)).toBe(null)
        const run = new Run(session, { looks: false, say: () => {} })
        const png = await run.frame(track('film'), page, FRAME)
        expect(sha256(png)).toBe(sha256(through.png))
        const sane = await run.sanity(page)
        expect([sane.invalid, sane.pixels, sane.first]).toEqual([0, 2 * (await page.evaluate(() => (window as Any).showcase.dev.sanity().pixels)), null])
        await expect(page.evaluate(([i, t]: [number, string]) => (window as Any).showcase.renderFilmFrame(i, t), [FRAME, TIER])).rejects.toThrow(`frame ${FRAME} lies in the globes shot pair: one call of the page draws one globe`)
        await close(session, page)
      })
    },
    LONG,
  )

  it(
    "draws a frame of one globe after a frame of several as the page's own call draws it on a page that has drawn nothing",
    async () => {
      await withSession(async (session) => {
        const page = await pageOf(session, plan)
        expect((await page.evaluate((i: number) => (window as Any).showcase.dev.placed.shot(i), FRAME)).shot).toBe('pair')
        const run = new Run(session, { looks: false, say: () => {} })
        const several = await run.frame(track('film'), page, FRAME)
        const after = await run.frame(track('film'), page, FIRST - 1)
        await close(session, page)
        const blank = await pageOf(session, plan)
        const fresh = await own(session, blank, FIRST - 1)
        await close(session, blank)
        expect(sha256(after)).toBe(sha256(fresh))
        expect(sha256(several)).not.toBe(sha256(after))
      })
    },
    LONG,
  )

  it(
    "draws a film without a globes shot as the page's own call draws it: through the animatic and by the film's own drawing, the same bytes",
    async () => {
      const got = await animatic(plain, 0, 'plain')
      expect([got.record.frames[0].shot, got.record.frames[0].season]).toEqual(['open', 'winter'])
      await withSession(async (session) => {
        const page = await pageOf(session, plain)
        const fresh = await own(session, page, 0)
        expect(sha256(got.png)).toBe(sha256(fresh))
        const run = new Run(session, { looks: false, say: () => {} })
        expect(sha256(await run.frame(track('film'), page, 0))).toBe(sha256(fresh))
        await close(session, page)
      })
    },
    LONG,
  )
})
