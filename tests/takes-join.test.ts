import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { config, type CameraGiven, type Shot, type TakeGiven } from '../src/config'
import { buildCut, cutList, filmCut, usePlan, type AudioMap, type Cut, type Plan } from '../src/film/cut'
import { JOIN_GAP, byFrame, cameraKeys, cutProblems, cutsIn, easeAt, framePose, frameRig, joinsNext, loopCamera, poseGap, poseOfRig, rigGiven, rigOf, shotNotes, takeCameras } from '../src/film/moves'
import { planProblems, type ShotRules } from '../src/film/shots'
import { probePose } from '../src/capture/showcase'
import { lastFrameWords, takeHead, takesSection } from '../tools/lib/takewords.mjs'

const rules: ShotRules = { seasons: config.seasons, cameras: Object.keys(config.cameras), beatsPerBar: config.film.beatsPerBar, globeMm: Math.max(config.globe.sphereDiameterMm, config.globe.baseDiameterMm) }
const fps = config.film.fps
const beat = Math.round((60 / config.film.defaultBpm) * fps)
const n = 4 * beat
const shutter = config.film.shutterDegrees / 360 / fps
const cameras: Record<string, CameraGiven> = { door: { camera: 'macro', yawDeg: -26, aimXMm: -12, aimZMm: 18 } }
const door = (yawDeg: number, more: Record<string, number> = {}): CameraGiven => ({ camera: 'door', yawDeg, ...more })
const rig = (c: CameraGiven) => rigGiven(c, cameras)
const pull: TakeGiven = { id: 'pull', beats: 8, shows: 'the pull back from the macro camera', from: 'macro', to: 'hero', ease: 'pull' }
const move = (id: string, from: number, to: number, more: Partial<TakeGiven> = {}): TakeGiven => ({ id, beats: 4, shows: `the door from ${from} to ${to} degrees`, from: door(from), to: door(to), ...more })

function filmOf(takes: TakeGiven[], after: Shot[] = [], table: Record<string, CameraGiven> = cameras, map: AudioMap | null = null): Cut {
  const all = [pull, ...takes]
  const plan: Plan = { id: 'test-join', cameras: table, shots: [{ id: 'open', kind: 'hold', season: 'winter', bars: all.reduce((sum, t) => sum + t.beats, 0) / config.film.beatsPerBar, takes: all }, ...after] }
  expect(planProblems(plan, rules)).toEqual([])
  const cut = buildCut(map, fps, plan)
  expect(cutProblems(cut)).toEqual([])
  return cut
}

const at = (cut: Cut, id: string) => cut.takes.findIndex((t) => t.id === id)
const take = (cut: Cut, id: string) => cut.takes[at(cut, id)]!
const yaw = (cut: Cut, f: number): number => frameRig(cut, f).yawDeg
const step = (cut: Cut, f: number): number => {
  const p = framePose(cut, f).position
  const q = framePose(cut, f + 1).position
  return Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z)
}
const steps = (cut: Cut, first: number, last: number): number[] => Array.from({ length: last - first }, (_, i) => step(cut, first + i))
const unevenness = (list: number[]): number => Math.max(...list.slice(1).map((v, i) => Math.abs(v - list[i]!)))

describe('a join: the move goes on over it and no frame stands (ruling 474)', () => {
  it('lays a moving take that the next take is joined to over one frame more, so two linear takes of one pace move evenly over the join', () => {
    const cut = filmOf([move('a', 0, 36), move('b', 36, 36 + (36 / n) * (n - 1))])
    const a = take(cut, 'a')
    const b = take(cut, 'b')
    expect(a.last - a.first + 1).toBe(n)
    expect(joinsNext(cut, at(cut, 'a'))).toBe(true)
    expect(joinsNext(cut, at(cut, 'b'))).toBe(false)
    expect(cutsIn(cut, at(cut, 'b'))).toBe(false)
    expect(frameRig(cut, a.first)).toEqual(rig(door(0)))
    expect(frameRig(cut, b.first)).toEqual(rig(door(36)))
    expect(frameRig(cut, b.last)).toEqual(rig(door(36 + (36 / n) * (n - 1))))
    expect(yaw(cut, a.last)).toBeCloseTo((36 / n) * (n - 1), 9)
    for (let f = a.first; f <= b.last; f++) expect(yaw(cut, f)).toBeCloseTo((36 / n) * (f - a.first), 9)
    const three = [step(cut, a.last - 1), step(cut, a.last), step(cut, b.first)]
    expect(three[1]).toBeGreaterThan(0.1)
    expect(Math.abs(three[1]! - three[0]!)).toBeLessThan(1e-9)
    expect(Math.abs(three[2]! - three[1]!)).toBeLessThan(1e-9)
    expect(unevenness(steps(cut, a.first, b.last))).toBeLessThan(1e-9)
  })

  it('leaves the pace of each take to the plan: two equal takes written plainly meet at the join with paces of n and n - 1 steps', () => {
    const cut = filmOf([move('a', 0, 36), move('b', 36, 72)])
    const a = take(cut, 'a')
    const b = take(cut, 'b')
    expect(Math.abs(step(cut, a.last) - step(cut, a.last - 1))).toBeLessThan(1e-9)
    expect(step(cut, a.last)).toBeGreaterThan(0.1)
    expect(step(cut, b.first) / step(cut, a.last)).toBeCloseTo(n / (n - 1), 6)
    expect(frameRig(cut, b.last)).toEqual(rig(door(72)))
  })

  it('brings a take with ease out to rest on its last camera on the first frame of the next take, which moves on from there', () => {
    const cut = filmOf([move('a', 0, 36, { ease: 'out' }), move('b', 36, 72)])
    const a = take(cut, 'a')
    const b = take(cut, 'b')
    expect(joinsNext(cut, at(cut, 'a'))).toBe(true)
    expect(cutsIn(cut, at(cut, 'b'))).toBe(false)
    expect(frameRig(cut, b.first)).toEqual(rig(door(36)))
    expect(yaw(cut, a.last)).toBeCloseTo(36 * (1 - 1 / (n * n)), 9)
    const turn = Array.from({ length: b.last - a.first }, (_, i) => yaw(cut, a.first + i + 1) - yaw(cut, a.first + i))
    for (const d of turn) expect(d).toBeGreaterThan(0)
    for (let i = 1; i < n; i++) expect(turn[i]!).toBeLessThan(turn[i - 1]!)
    expect(turn[n - 1]!).toBeCloseTo(36 / (n * n), 9)
    expect(turn[n]!).toBeCloseTo(36 / (n - 1), 9)
  })

  it('does the same for ease inOut: from rest, to rest on the first frame of the next take, and no frame stands', () => {
    const cut = filmOf([move('a', 0, 36, { ease: 'inOut' }), move('b', 36, 72)])
    const a = take(cut, 'a')
    const b = take(cut, 'b')
    expect(joinsNext(cut, at(cut, 'a'))).toBe(true)
    expect(frameRig(cut, b.first)).toEqual(rig(door(36)))
    expect(yaw(cut, a.last)).toBeCloseTo(36 * easeAt('inOut', (n - 1) / n), 9)
    expect(yaw(cut, a.first + n / 2)).toBeCloseTo(18, 9)
    for (let f = a.first; f < b.last; f++) expect(yaw(cut, f + 1) - yaw(cut, f)).toBeGreaterThan(0)
  })

  it('goes through the middle camera of a joined take at half its longer way, which is a frame of the film', () => {
    const via = door(10, { distanceMm: 60 })
    const cut = filmOf([move('a', 0, 36, { via }), move('b', 36, 72)])
    const a = take(cut, 'a')
    const b = take(cut, 'b')
    expect(joinsNext(cut, at(cut, 'a'))).toBe(true)
    expect(cutsIn(cut, at(cut, 'b'))).toBe(false)
    expect(poseGap(framePose(cut, a.first + n / 2), poseOfRig(rig(via)))).toBeLessThan(1e-9)
    expect(frameRig(cut, a.first)).toEqual(rig(door(0)))
    expect(frameRig(cut, b.first)).toEqual(rig(door(36)))
    expect(poseGap(framePose(cut, a.last), poseOfRig(rig(door(36))))).toBeGreaterThan(JOIN_GAP)
    for (let f = a.first; f < b.last; f++) expect(step(cut, f)).toBeGreaterThan(0)
    expect(cameraKeys(cut).filter((k) => k.take === 'a').map((k) => [k.what, k.frame])).toEqual([['first frame', a.first], ['the middle camera', a.first + n / 2], ['last frame', a.last]])
  })

  it('arrives on a take that stands still on its last camera on that take\'s first frame, and stands from there', () => {
    const cut = filmOf([move('a', 0, 36), { id: 'still', beats: 4, shows: 'the door, standing', camera: door(36) }])
    const a = take(cut, 'a')
    const still = take(cut, 'still')
    expect(joinsNext(cut, at(cut, 'a'))).toBe(true)
    expect(joinsNext(cut, at(cut, 'still'))).toBe(false)
    expect(cutsIn(cut, at(cut, 'still'))).toBe(false)
    expect(yaw(cut, a.last)).toBeCloseTo((36 / n) * (n - 1), 9)
    expect(unevenness(steps(cut, a.first, still.first))).toBeLessThan(1e-9)
    expect(step(cut, a.last)).toBeGreaterThan(0.1)
    for (let f = still.first; f <= still.last; f++) expect(frameRig(cut, f)).toEqual(rig(door(36)))
  })

  it('carries three takes joined in a row at one pace without a frame that stands or jumps', () => {
    const cut = filmOf([move('a', 0, 36), move('b', 36, 72), move('c', 72, 72 + (36 / n) * (n - 1))])
    const [a, b, c] = [take(cut, 'a'), take(cut, 'b'), take(cut, 'c')]
    expect(['a', 'b', 'c'].map((id) => joinsNext(cut, at(cut, id)))).toEqual([true, true, false])
    expect(['b', 'c'].map((id) => cutsIn(cut, at(cut, id)))).toEqual([false, false])
    expect(frameRig(cut, b.first)).toEqual(rig(door(36)))
    expect(frameRig(cut, c.first)).toEqual(rig(door(72)))
    expect(frameRig(cut, c.last)).toEqual(rig(door(72 + (36 / n) * (n - 1))))
    for (let f = a.first; f <= c.last; f++) expect(yaw(cut, f)).toBeCloseTo((36 / n) * (f - a.first), 9)
    const all = steps(cut, a.first, c.last)
    expect(Math.min(...all)).toBeGreaterThan(0.1)
    expect(unevenness(all)).toBeLessThan(1e-9)
  })
})

describe('a join: every other take is drawn as before (ruling 474)', () => {
  it('ends a take that a cut follows exactly on its last camera on its own last frame', () => {
    const cut = filmOf([move('a', 0, 36), move('b', 100, 120)])
    const a = take(cut, 'a')
    expect(joinsNext(cut, at(cut, 'a'))).toBe(false)
    expect(cutsIn(cut, at(cut, 'b'))).toBe(true)
    expect(frameRig(cut, a.last)).toEqual(rig(door(36)))
    expect(yaw(cut, a.last - 1)).toBeCloseTo((36 / (n - 1)) * (n - 2), 9)
  })

  it('ends the last take of a hold on its last camera on its own last frame, before a shake and before another hold', () => {
    const home: TakeGiven = { id: 'home', beats: 4, shows: 'back to the hero camera', from: door(0), to: 'hero' }
    const shaken = filmOf([home], [{ id: 'shake-1', kind: 'shake', from: 'winter', to: 'spring', bars: 1 }])
    expect(joinsNext(shaken, at(shaken, 'home'))).toBe(false)
    expect(frameRig(shaken, take(shaken, 'home').last)).toEqual(rigOf('hero'))
    expect(frameRig(shaken, take(shaken, 'shake-1').first)).toEqual(rigOf('hero'))
    const held = filmOf([home], [{ id: 'more', kind: 'hold', season: 'winter', bars: 1, takes: [{ id: 'on', beats: 4, shows: 'on from the hero camera', from: 'hero', to: door(50) }] }])
    expect(joinsNext(held, at(held, 'home'))).toBe(false)
    expect(cutsIn(held, at(held, 'on'))).toBe(false)
    expect(frameRig(held, take(held, 'home').last)).toEqual(rigOf('hero'))
    expect(frameRig(held, take(held, 'on').first)).toEqual(rigOf('hero'))
  })

  it('takes the older way of writing a join as joined and does not move it a second time: a next take that begins one frame further on the way', () => {
    const pace = 36 / (n - 1)
    const cut = filmOf([move('a', 0, 36), move('b', 36 + pace, 36 + pace * n)])
    const a = take(cut, 'a')
    const b = take(cut, 'b')
    expect(joinsNext(cut, at(cut, 'a'))).toBe(false)
    expect(cutsIn(cut, at(cut, 'b'))).toBe(false)
    expect(frameRig(cut, a.last)).toEqual(rig(door(36)))
    for (let f = a.first; f <= b.last; f++) expect(yaw(cut, f)).toBeCloseTo(pace * (f - a.first), 9)
    expect(unevenness(steps(cut, a.first, b.last))).toBeLessThan(1e-9)
  })

  it('joins no take of the film of the config and none of the trial, so both are drawn as they were', () => {
    const film = buildCut(null)
    expect(byFrame(film)).toBe(false)
    expect(film.takes.some((_, i) => joinsNext(film, i))).toBe(false)
    const trial = buildCut(null, fps, JSON.parse(fs.readFileSync(new URL('../cut/TRIAL-451.json', import.meta.url), 'utf8')) as Plan)
    expect(byFrame(trial)).toBe(true)
    expect(trial.takes.filter((t) => t.given !== null).length).toBeGreaterThan(5)
    expect(trial.takes.some((_, i) => joinsNext(trial, i))).toBe(false)
  })
})

describe('a join: an exact match goes on over it, and a take written the older way keeps its way to the bit (order 478, must 1)', () => {
  const table: Record<string, CameraGiven> = { door: { camera: 'macro', distanceMm: 120, pitchDeg: 8, aimHeightMm: 64, aimXMm: -7.5, aimZMm: -2 } }
  const d = (yawDeg: number): CameraGiven => ({ camera: 'door', yawDeg })
  const r = (c: CameraGiven) => rigGiven(c, table)
  const VIA = 26.933949826388645
  const curved = (more: Partial<TakeGiven> = {}): TakeGiven => ({ id: 'a', beats: 4, shows: 'the door on a curved way that is slow at its end', from: d(0), via: d(VIA), to: d(36), ...more })
  const straight = (id: string, from: number, to: number, more: Partial<TakeGiven> = {}): TakeGiven => ({ id, beats: 4, shows: `the door from ${from} to ${to} degrees`, from: d(from), to: d(to), ...more })
  const stands = (yawDeg: number): TakeGiven => ({ id: 'b', beats: 4, shows: 'the door, standing', camera: d(yawDeg) })
  const elsewhere: TakeGiven = { id: 'b', beats: 4, shows: 'the hero camera, after a cut', camera: 'hero' }
  const film = (...takes: TakeGiven[]): Cut => filmOf(takes, [], table)
  const apart = (a: Cut, b: Cut, f: number): number => {
    const p = framePose(a, f).position
    const q = framePose(b, f).position
    return Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z)
  }

  it('keeps the old span of a curved take, slow at its end, where the next take stands one frame further on its way inside the gap: every frame is the frame of the take before a cut, to the bit, and there is no cut', () => {
    const cut = film(curved(), stands(36.0001))
    const lone = film(curved(), elsewhere)
    const longer = film(curved(), stands(36))
    const a = take(cut, 'a')
    const mid = a.first + n / 2
    const gap = poseGap(poseOfRig(r(d(36))), poseOfRig(r(d(36.0001))))
    expect(gap).toBeCloseTo(0.0001678, 7)
    expect(gap).toBeLessThan(JOIN_GAP)
    expect([joinsNext(cut, at(cut, 'a')), joinsNext(lone, at(lone, 'a')), joinsNext(longer, at(longer, 'a'))]).toEqual([false, false, true])
    expect([cutsIn(cut, at(cut, 'b')), cutsIn(lone, at(lone, 'b')), cutsIn(longer, at(longer, 'b'))]).toEqual([false, true, false])
    expect(frameRig(cut, a.last)).toEqual(r(d(36)))
    for (let f = a.first; f <= a.last; f++) expect(frameRig(cut, f), `frame ${f}`).toEqual(frameRig(lone, f))
    for (const share of [0.25, 0.5, 0.999]) expect(frameRig(cut, mid, mid / fps + share * shutter)).toEqual(frameRig(lone, mid, mid / fps + share * shutter))
    const w = (mid - a.first) / (a.last - a.first)
    expect(yaw(cut, mid)).toBeCloseTo(VIA * -4 * w * (w - 1) + 36 * 2 * w * (w - 0.5), 12)
    expect(apart(cut, lone, mid)).toBe(0)
    expect(apart(cut, longer, mid)).toBeCloseTo(0.26016, 4)
    expect(poseGap(framePose(cut, a.last, (a.last + 1) / fps), poseOfRig(r(d(36.0001))))).toBeLessThan(1e-7)
  })

  it('leaves the older way that was measured for ruling 474 unmoved, steps of 0.522129 mm: the next take begins far outside the gap', () => {
    const pace = 36 / (n - 1)
    const cut = film(straight('a', 0, 36), straight('b', 36 + pace, 36 + pace * n))
    const lone = film(straight('a', 0, 36), elsewhere)
    const a = take(cut, 'a')
    expect(step(cut, a.last)).toBeCloseTo(0.522129, 6)
    expect(poseGap(poseOfRig(r(d(36))), poseOfRig(r(d(36 + pace))))).toBeGreaterThan(100 * JOIN_GAP)
    expect(joinsNext(cut, at(cut, 'a'))).toBe(false)
    expect(cutsIn(cut, at(cut, 'b'))).toBe(false)
    for (let f = a.first; f <= a.last; f++) expect(frameRig(cut, f), `frame ${f}`).toEqual(frameRig(lone, f))
    expect(unevenness(steps(cut, a.first, take(cut, 'b').last))).toBeLessThan(1e-9)
  })

  it('lays the same curved take over the longer way where the next take is given its last camera exactly, by the name or in full', () => {
    for (const next of [stands(36), { id: 'b', beats: 4, shows: 'the same camera, given in full', camera: { ...r(d(36)) } } as TakeGiven]) {
      const cut = film(curved(), next)
      const a = take(cut, 'a')
      const b = take(cut, 'b')
      expect(joinsNext(cut, at(cut, 'a'))).toBe(true)
      expect(cutsIn(cut, at(cut, 'b'))).toBe(false)
      expect(frameRig(cut, b.first)).toEqual(r(d(36)))
      expect(poseGap(framePose(cut, a.first + n / 2), poseOfRig(r(d(VIA))))).toBeLessThan(1e-9)
      expect(yaw(cut, a.last)).toBeLessThan(36)
      expect(poseGap(framePose(cut, a.last, b.first / fps), poseOfRig(r(d(36))))).toBeLessThan(1e-9)
    }
  })

  it('takes a near match for a plain join where the next camera is nearer to the last camera than to the way carried one frame on, and for the older way where it is nearer to that', () => {
    const joined = (yawDeg: number): boolean => {
      const cut = film(curved(), stands(yawDeg))
      expect(poseGap(poseOfRig(r(d(36))), poseOfRig(r(d(yawDeg)))), `yaw ${yawDeg}`).toBeLessThan(JOIN_GAP)
      expect(cutsIn(cut, at(cut, 'b')), `yaw ${yawDeg}`).toBe(false)
      const on = joinsNext(cut, at(cut, 'a'))
      expect(poseGap(framePose(cut, take(cut, 'a').last), poseOfRig(r(d(36)))) === 0, `yaw ${yawDeg}`).toBe(!on)
      return on
    }
    expect([35.9998, 35.9999, 35.99996, 36.00004].map(joined)).toEqual([true, true, true, true])
    expect([36.00006, 36.0001, 36.00014, 36.0003].map(joined)).toEqual([false, false, false, false])
  })

  it('decides from the cameras as given and the declared way alone: the decision asks no frame, no way and no cut, so the longer way cannot change it', () => {
    const source = fs.readFileSync(new URL('../src/film/moves.ts', import.meta.url), 'utf8')
    const from = source.indexOf('export function joinsNext(')
    const body = source.slice(from, source.indexOf('\n}\n', from))
    expect(from).toBeGreaterThan(0)
    expect(body).toContain('take.last - take.first')
    expect(body.match(/\b(frameRig|framePose|filmRig|filmPose|wayOf|cutsIn|takeAt|takeKeyFrames|cameraKeys)\b/g)).toBe(null)
    expect(body.match(/\b(legOf|legRig|easeAt|poseOfRig|poseGap)\(/g)!.sort()).toEqual(['easeAt(', 'legOf(', 'legOf(', 'legRig(', 'poseGap(', 'poseGap(', 'poseOfRig(', 'poseOfRig(', 'poseOfRig('])
    const helpers = source.slice(source.indexOf('function legRig('), source.indexOf('const legs = new WeakMap'))
    expect(helpers.match(/\b(frameRig|framePose|wayOf|cutsIn)\b/g)).toBe(null)
  })

  it('lays a take that comes to rest on the join over the longer way, into an exact match and into a near one: its way carried on is its last camera, a tie', () => {
    for (const ease of ['out', 'inOut'] as const) {
      for (const first of [curved({ ease }), straight('a', 0, 36, { ease })]) {
        for (const yawDeg of [36, 36.0001, 35.9999]) {
          const cut = film(first, stands(yawDeg))
          const b = take(cut, 'b')
          expect(joinsNext(cut, at(cut, 'a')), `${ease} into ${yawDeg}`).toBe(true)
          expect(cutsIn(cut, at(cut, 'b')), `${ease} into ${yawDeg}`).toBe(false)
          expect(frameRig(cut, b.first)).toEqual(r(d(yawDeg)))
          expect(yaw(cut, b.first - 1)).toBeLessThan(36)
          expect(poseGap(framePose(cut, b.first - 1, b.first / fps), poseOfRig(r(d(36))))).toBeLessThan(1e-9)
        }
      }
    }
  })
})

describe('a join: the shutter and what speaks about a take (ruling 474)', () => {
  const cut = filmOf([move('a', 0, 36), move('b', 36, 36 + (36 / n) * (n - 1))])
  const a = take(cut, 'a')
  const b = take(cut, 'b')

  it('keeps every sample of the open shutter of the last frame before a join inside the take\'s own way, short of its last camera', () => {
    for (const share of [0, 0.25, 0.5, 0.999]) {
      const r = frameRig(cut, a.last, a.last / fps + share * shutter)
      expect(r.yawDeg).toBeCloseTo((36 / n) * (n - 1 + share * shutter * fps), 9)
      expect(r.yawDeg).toBeLessThan(36)
    }
    expect(poseGap(framePose(cut, a.last, b.first / fps), poseOfRig(rig(door(36))))).toBeLessThan(1e-9)
  })

  it('draws the samples of the first frame after a join on from the camera the take before arrives on', () => {
    for (const share of [0, 0.25, 0.5, 0.999]) expect(frameRig(cut, b.first, b.first / fps + share * shutter).yawDeg).toBeCloseTo(36 + (36 / n) * share * shutter * fps, 9)
  })

  it('names the last frame of a joined take with the camera of that frame, and its last camera as the plan gives it', () => {
    const list = takeCameras(cut)
    const mine = list.find((t) => t.id === 'a')!
    const next = list.find((t) => t.id === 'b')!
    expect([mine.cut, next.cut]).toEqual([true, false])
    expect(mine.cameras!.to.yawDeg).toBe(36)
    expect(mine.keys.map((k) => [k.what, k.frame])).toEqual([['first frame', a.first], ['last frame', a.last]])
    const lastKey = mine.keys[1]!
    const lastPose = framePose(cut, a.last)
    expect(lastKey.camera[0]).toBeCloseTo(lastPose.position.x, 3)
    expect(lastKey.camera[2]).toBeCloseTo(lastPose.position.z, 3)
    const firstKey = next.keys[0]!
    const arrived = poseOfRig(rig(door(36)))
    expect([firstKey.what, firstKey.frame]).toEqual(['first frame', b.first])
    expect(firstKey.camera[0]).toBeCloseTo(arrived.position.x, 3)
    expect(firstKey.camera[2]).toBeCloseTo(arrived.position.z, 3)
    expect(Math.hypot(lastKey.camera[0]! - firstKey.camera[0]!, lastKey.camera[2]! - firstKey.camera[2]!)).toBeGreaterThan(0.1)
    const sheet = cutList(cut, cameraKeys(cut), loopCamera(), list) as { cuts: { frame: number }[]; takes: { id: string; cut: boolean }[] }
    expect(sheet.cuts.map((c) => c.frame)).toEqual([a.first])
    expect(sheet.takes.find((t) => t.id === 'b')!.cut).toBe(false)
    const note = shotNotes(cut).find((s) => s.shot === 'open')!
    expect(note.keys.filter((k) => k.what.startsWith('take a:')).map((k) => [k.what, k.frame])).toEqual([['take a: first frame', a.first], ['take a: last frame', a.last]])
    expect(note.move).toContain('a, 4 beats, moves, linear')
  })
})

describe('the pace and the spread before a join are measured on the take that goes on into it (order 478, should 1)', () => {
  const back = [0.5, 0.25, 1 / 16, 1e-3]
  const on = [0, 0.25, 0.5, 1, 7.5]

  it('reads a time before the first frame of a joined take from the take before, on its longer way, and every time from that frame on from the take itself', () => {
    for (const ease of ['linear', 'in'] as const) {
      const cut = filmOf([move('a', 0, 36), move('b', 36, 72, { ease })])
      const a = take(cut, 'a')
      const b = take(cut, 'b')
      expect(joinsNext(cut, at(cut, 'a'))).toBe(true)
      for (const k of back) {
        const t = (b.first - k) / fps
        expect(probePose(cut, b.first, t), `${ease}, ${k} of a frame before`).toEqual(framePose(cut, a.last, t))
        expect(frameRig(cut, a.last, t).yawDeg).toBeCloseTo(36 - (36 / n) * k, 9)
        expect(probePose(cut, b.first + 3, t)).toEqual(framePose(cut, a.last, t))
      }
      for (const k of on) {
        const t = (b.first + k) / fps
        expect(probePose(cut, b.first, t), `${ease}, ${k} of a frame on`).toEqual(framePose(cut, b.first, t))
      }
      for (const k of [...back.map((v) => -v), ...on]) {
        expect(probePose(cut, a.last, (a.last + k) / fps)).toEqual(framePose(cut, a.last, (a.last + k) / fps))
        expect(probePose(cut, a.first, (a.first + k) / fps)).toEqual(framePose(cut, a.first, (a.first + k) / fps))
      }
    }
    const rest = filmOf([move('a', 0, 36), move('b', 36, 72, { ease: 'in' })])
    const b = take(rest, 'b')
    const half = (b.first - 0.5) / fps
    expect(frameRig(rest, b.first, half).yawDeg).toBe(36)
    expect(poseGap(probePose(rest, b.first, half), framePose(rest, b.first, half))).toBeGreaterThan(0.1)
  })

  it('is the camera of the frame\'s own take, as it was, wherever no take goes on over a join: after a cut, after a take written the older way, between two holds, in the trial plan and in the film of the config', () => {
    const pace = 36 / (n - 1)
    const second = { id: 'second', kind: 'hold', season: 'winter', bars: 1, takes: [move('c', 36, 72)] } as Shot
    const trial = JSON.parse(fs.readFileSync(new URL('../cut/TRIAL-451.json', import.meta.url), 'utf8')) as Plan
    const cuts: [string, Cut][] = [
      ['a cut', filmOf([move('a', 0, 36), move('b', 90, 126)])],
      ['the older way', filmOf([move('a', 0, 36), move('b', 36 + pace, 36 + pace * n)])],
      ['the older way inside the gap', filmOf([move('a', 0, 36, { via: door(26.933949826388645) }), { id: 'b', beats: 4, shows: 'the door, one frame further', camera: door(36.0001) }])],
      ['two holds', filmOf([move('a', 0, 36)], [second])],
      ['the trial plan', buildCut(null, fps, trial)],
      ['the film of the config', buildCut(null)],
    ]
    for (const [name, cut] of cuts) {
      expect(cut.takes.filter((_, i) => joinsNext(cut, i)).map((t) => t.id), name).toEqual([])
      let asked = 0
      for (const t of cut.takes) {
        for (const f of [t.first, t.first + 1, t.last]) {
          for (const k of [...back.map((v) => -v), ...on]) {
            const sec = (f + k) / fps
            expect(probePose(cut, f, sec), `${name}, frame ${f}, ${k} of a frame beside it`).toEqual(framePose(cut, f, sec))
            asked++
          }
        }
      }
      expect(asked).toBe(cut.takes.length * 27)
    }
  })

  it('hands that camera to the pace and to the spread alone: every sample is drawn with the camera of the frame\'s own take, and so is the travel that counts the samples', () => {
    const page = fs.readFileSync(new URL('../src/capture/showcase.ts', import.meta.url), 'utf8')
    expect(page).toContain('stage.drawSample(acc.sample, pose(t), s, moment, done === 0 || shutterSec > 0)')
    expect(page).toContain('spreadAt(t, shutterSec / set.length, travel.globe, travel.probe, format.width, format.height, travel.reach)')
    expect(page).toContain('pace: (sec) => centrePacePx(sec, shutter, globe, probe, format.width, format.height)')
    expect(page).toContain('shutterTravelPx(from, shutter, globe, pose, format.width, format.height)')
    expect(page).toContain('const camera = frameCamera(i)\n      const f = filmShot(t, i, camera, probeCamera(i))\n      await picture(along(getFilm()), frameTime(i), shutter, camera, f.samples, i + 1, f.travel)')
    expect(page.match(/probePose\(/g)!.length).toBe(2)
    expect(page.match(/probeCamera\(/g)!.length).toBe(1)
  })
})

describe('a join: a take of an odd number of frames through a middle camera, a middle take of one beat, the two sides of 0.001 and a chain of takes of a globes shot (order 478, should 2)', () => {
  const listOf = (cut: Cut) => cutList(cut, cameraKeys(cut), loopCamera(), takeCameras(cut)) as { cuts: { frame: number; from: string; to: string }[]; takes: { id: string; kind: string; cut: boolean }[]; globes: { shot: string; takes: string[] }[] }

  function grid(bars: number[]): AudioMap {
    const barLines = bars.map((_, i) => bars.slice(0, i).reduce((sum, f) => sum + f, 0) / fps)
    const seconds = bars.reduce((sum, f) => sum + f, 0) / fps
    return { version: 1, file: 'music.wav', sha256: '', seconds, method: 'tracked', bpm: config.film.defaultBpm, beatsPerBar: config.film.beatsPerBar, beats: [], barLines, bars: bars.length, sections: [{ start: 0, end: seconds, loudness: -14 }], loudestSectionStart: 0 }
  }

  it('passes the middle camera of a joined take of an odd number of frames between two frames: no frame is on it, the list names one of the two beside it, and the join is as it is with an even number', () => {
    const via = door(10, { distanceMm: 60 })
    const middle = poseOfRig(rig(via))
    const odd = grid([n, n, n + 1, n])
    const cut = filmOf([move('a', 0, 36, { via }), move('b', 36, 72)], [], cameras, odd)
    const a = take(cut, 'a')
    const b = take(cut, 'b')
    expect(a.last - a.first + 1).toBe(n + 1)
    expect((n + 1) % 2).toBe(1)
    expect(joinsNext(cut, at(cut, 'a'))).toBe(true)
    expect(cutsIn(cut, at(cut, 'b'))).toBe(false)
    expect(frameRig(cut, a.first)).toEqual(rig(door(0)))
    expect(frameRig(cut, b.first)).toEqual(rig(door(36)))
    expect(poseGap(framePose(cut, a.last, b.first / fps), poseOfRig(rig(door(36))))).toBeLessThan(1e-9)
    const half = a.first + (n + 1) / 2
    expect(Number.isInteger(half)).toBe(false)
    expect(poseGap(framePose(cut, Math.floor(half), half / fps), middle)).toBeLessThan(1e-9)
    const gaps = Array.from({ length: n + 1 }, (_, i) => poseGap(framePose(cut, a.first + i), middle))
    expect(Math.min(...gaps)).toBeGreaterThan(100 * JOIN_GAP)
    const keys = cameraKeys(cut).filter((k) => k.take === 'a')
    expect(keys.map((k) => k.what)).toEqual(['first frame', 'the middle camera', 'last frame'])
    expect([Math.floor(half), Math.ceil(half)]).toContain(keys[1]!.frame)
    expect([keys[0]!.frame, keys[2]!.frame]).toEqual([a.first, a.last])
    for (let f = a.first; f < b.last; f++) expect(step(cut, f)).toBeGreaterThan(0)
    const lone = filmOf([move('a', 0, 36, { via }), move('b', 100, 120)], [], cameras, odd)
    expect(joinsNext(lone, at(lone, 'a'))).toBe(false)
    expect(frameRig(lone, take(lone, 'a').last)).toEqual(rig(door(36)))
    expect(poseGap(framePose(lone, a.first + n / 2), middle)).toBeLessThan(1e-9)
    expect(cameraKeys(lone).filter((k) => k.take === 'a').map((k) => k.frame)).toEqual([a.first, a.first + n / 2, a.last])
  })

  it('carries a middle take of one beat that is joined on both sides: it begins on the camera it is given, moves its change in as many steps as it has frames, and three takes of one pace move evenly through it', () => {
    const pace = 36 / n
    const cut = filmOf([move('a', 0, 36), move('b', 36, 36 + pace * beat, { beats: 1 }), move('c', 36 + pace * beat, 36 + pace * (4 * beat - 1), { beats: 3 })])
    const [a, b, c] = [take(cut, 'a'), take(cut, 'b'), take(cut, 'c')]
    expect([b.beats, b.last - b.first + 1]).toEqual([1, beat])
    expect(['a', 'b', 'c'].map((id) => joinsNext(cut, at(cut, id)))).toEqual([true, true, false])
    expect(['b', 'c'].map((id) => cutsIn(cut, at(cut, id)))).toEqual([false, false])
    expect(frameRig(cut, b.first)).toEqual(rig(door(36)))
    expect(frameRig(cut, c.first)).toEqual(rig(door(36 + pace * beat)))
    expect(frameRig(cut, c.last)).toEqual(rig(door(36 + pace * (4 * beat - 1))))
    expect(yaw(cut, b.last)).toBeCloseTo(36 + pace * (beat - 1), 9)
    for (let f = a.first; f <= c.last; f++) expect(yaw(cut, f)).toBeCloseTo(pace * (f - a.first), 9)
    const all = steps(cut, a.first, c.last)
    expect(Math.min(...all)).toBeGreaterThan(0.1)
    expect(unevenness(all)).toBeLessThan(1e-9)
    expect(cameraKeys(cut).filter((k) => k.take === 'b').map((k) => [k.what, k.frame])).toEqual([['first frame', b.first], ['last frame', b.last]])
    expect(listOf(cut).cuts.map((x) => x.to)).toEqual(['a'])
    const arc = door(40, { distanceMm: 60 })
    const curved = filmOf([move('a', 0, 36), move('b', 36, 45, { beats: 1, via: arc }), move('c', 45, 60, { beats: 3 })])
    expect(['a', 'b', 'c'].map((id) => joinsNext(curved, at(curved, id)))).toEqual([true, true, false])
    expect(poseGap(framePose(curved, take(curved, 'b').first + beat / 2), poseOfRig(rig(arc)))).toBeLessThan(1e-9)
    expect(frameRig(curved, take(curved, 'c').first)).toEqual(rig(door(45)))
    const ends = filmOf([move('a', 0, 36), move('b', 36, 45, { beats: 1 }), { id: 'c', beats: 3, shows: 'the hero camera, after a cut', camera: 'hero' }])
    expect(['a', 'b'].map((id) => joinsNext(ends, at(ends, id)))).toEqual([true, false])
    expect(frameRig(ends, take(ends, 'b').last)).toEqual(rig(door(45)))
    expect(yaw(ends, take(ends, 'b').first + 1) - 36).toBeCloseTo(9 / (beat - 1), 9)
  })

  it('draws the line at 0.001 on both sides, in mm at the aim point and the lens and in degrees at the field of view: a next take given a camera 0.00099 from the last one is joined, and one 0.00101 from it is cut onto', () => {
    const last = rig(door(36))
    const kinds: [string, (g: number) => Record<string, number>][] = [
      ['the aim point and the lens', (g) => ({ aimHeightMm: last.aimHeightMm + g })],
      ['the field of view', (g) => ({ fovDeg: last.fovDeg + g })],
    ]
    let asked = 0
    for (const [what, more] of kinds) {
      for (const sign of [1, -1]) {
        for (const stands of [false, true]) {
          const next = (g: number): TakeGiven => (stands ? { id: 'b', beats: 4, shows: 'the door, standing', camera: door(36, more(g)) } : { id: 'b', beats: 4, shows: 'the door, moving on', from: door(36, more(g)), to: door(72, more(g)) })
          const say = `${what}, ${sign > 0 ? 'more' : 'less'}, the next take ${stands ? 'stands' : 'moves'}`
          const near = filmOf([move('a', 0, 36), next(sign * 0.00099)])
          const far = filmOf([move('a', 0, 36), next(sign * 0.00101)])
          const [a, b] = [take(near, 'a'), take(near, 'b')]
          const inside = poseGap(poseOfRig(last), poseOfRig(rig(door(36, more(sign * 0.00099)))))
          const outside = poseGap(poseOfRig(last), poseOfRig(rig(door(36, more(sign * 0.00101)))))
          expect(inside, say).toBeGreaterThan(0.00098)
          expect(inside, say).toBeLessThan(JOIN_GAP)
          expect(outside, say).toBeGreaterThan(JOIN_GAP)
          expect(outside, say).toBeLessThan(0.00102)
          expect([joinsNext(near, at(near, 'a')), cutsIn(near, at(near, 'b'))], say).toEqual([true, false])
          expect([joinsNext(far, at(far, 'a')), cutsIn(far, at(far, 'b'))], say).toEqual([false, true])
          expect(yaw(near, a.last), say).toBeCloseTo((36 / n) * (n - 1), 9)
          expect(frameRig(far, a.last), say).toEqual(last)
          expect(frameRig(near, b.first), say).toEqual(rig(door(36, more(sign * 0.00099))))
          expect(frameRig(far, b.first), say).toEqual(rig(door(36, more(sign * 0.00101))))
          expect(listOf(near).cuts.map((x) => [x.frame, x.from, x.to]), say).toEqual([[a.first, 'pull', 'a']])
          expect(listOf(far).cuts.map((x) => [x.frame, x.from, x.to]), say).toEqual([[a.first, 'pull', 'a'], [b.first, 'a', 'b']])
          asked++
        }
      }
    }
    expect(asked).toBe(8)
  })

  it('joins the takes of a globes shot as it joins those of a hold: a chain of three that the plan\'s check accepts goes on over both joins, the picture cuts onto the shot and nowhere inside it, and a shot of one take ends on its last camera', () => {
    const wide = (aimXMm: number): CameraGiven => ({ camera: 'hero', distanceMm: 1500, aimHeightMm: 60, aimXMm })
    const globes = [
      { id: 'one', season: 'winter', xMm: -270, zMm: 0 },
      { id: 'two', season: 'spring', xMm: -90, zMm: 0, shake: { beat: 1, to: 'summer' } },
      { id: 'three', season: 'summer', xMm: 90, zMm: 0 },
      { id: 'four', season: 'fall', xMm: 270, zMm: 0 },
    ]
    const row = {
      id: 'row',
      kind: 'globes',
      bars: 2,
      shows: 'four globes in a row',
      room: 'winter',
      music: 'spring',
      ambience: 'spring',
      takes: [
        { id: 'row-a', beats: 2, shows: 'along the row, its first part', from: wide(0), to: wide(144) },
        { id: 'row-b', beats: 2, shows: 'along the row, its second part', from: wide(144), to: wide(288) },
        { id: 'row-c', beats: 4, shows: 'the end of the row, the camera standing', camera: wide(288) },
      ],
      globes,
    } as Shot
    const cut = filmOf([], [row])
    const [a, b, c] = [take(cut, 'row-a'), take(cut, 'row-b'), take(cut, 'row-c')]
    expect([a, b, c].map((t) => [t.kind, t.shot, t.last - t.first + 1])).toEqual([['globes', 'row', 2 * beat], ['globes', 'row', 2 * beat], ['globes', 'row', 4 * beat]])
    expect(['row-a', 'row-b', 'row-c'].map((id) => joinsNext(cut, at(cut, id)))).toEqual([true, true, false])
    expect(['row-a', 'row-b', 'row-c'].map((id) => cutsIn(cut, at(cut, id)))).toEqual([true, false, false])
    const x = (f: number): number => frameRig(cut, f).aimXMm!
    const each = 144 / (2 * beat)
    expect(frameRig(cut, a.first)).toEqual(rigGiven(wide(0)))
    expect(x(a.last)).toBeCloseTo(144 - each, 9)
    expect(frameRig(cut, b.first)).toEqual(rigGiven(wide(144)))
    expect(x(b.last)).toBeCloseTo(288 - each, 9)
    for (let f = c.first; f <= c.last; f++) expect(frameRig(cut, f)).toEqual(rigGiven(wide(288)))
    for (let f = a.first; f < c.first; f++) expect(x(f + 1) - x(f)).toBeCloseTo(each, 9)
    const list = listOf(cut)
    expect(list.cuts.map((k) => [k.frame, k.from, k.to])).toEqual([[a.first, 'pull', 'row-a']])
    expect(list.takes.filter((t) => t.kind === 'globes').map((t) => [t.id, t.cut])).toEqual([['row-a', true], ['row-b', false], ['row-c', false]])
    expect(list.globes.map((g) => [g.shot, g.takes])).toEqual([['row', ['row-a', 'row-b', 'row-c']]])
    const two = cut.globes[0]!.globes.find((g) => g.id === 'two')!.shake!
    expect(two.first).toBeLessThan(a.last)
    expect(two.landing).toBeGreaterThan(c.first)
    const lone = filmOf([], [{ id: 'row', kind: 'globes', bars: 2, shows: 'four globes in a row', room: 'winter', music: 'spring', from: wide(0), to: wide(144), globes } as Shot])
    const only = lone.takes.find((t) => t.shot === 'row')!
    expect(joinsNext(lone, lone.takes.indexOf(only))).toBe(false)
    expect(frameRig(lone, only.last)).toEqual(rigGiven(wide(144)))
    expect(frameRig(lone, only.last - 1).aimXMm).toBeCloseTo(144 - 144 / (8 * beat - 1), 9)
  })
})

describe('a take that goes on over its join has a mark of its own in the list, in the table of takes and on the sheet, and no other take has it (order 478, should 3)', () => {
  type Listed = { id: string; first: number; last: number; cut: boolean; goesOnOverJoin?: true }
  const text = (file: string): string => fs.readFileSync(new URL(file, import.meta.url), 'utf8')
  const listOf = (cut: Cut) => JSON.parse(JSON.stringify(cutList(cut, cameraKeys(cut), loopCamera(), takeCameras(cut)))) as { takes: Listed[] }
  const pace = 36 / (n - 1)
  const second = { id: 'second', kind: 'hold', season: 'winter', bars: 1, takes: [move('f', 136 + pace * n, 200)] } as Shot
  const cut = filmOf([move('a', 0, 36), move('b', 36, 72), move('c', 100, 136), move('d', 136 + pace, 136 + pace * n)], [second])
  const list = listOf(cut)
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => list.takes.find((t) => t.id === id)!) as [Listed, Listed, Listed, Listed]

  it('marks in the cut list the one take that goes on over its join: not the take a cut follows, not the take written the older way, not the last take of a shot before a camera that matches', () => {
    expect(list.takes.map((t) => [t.id, t.cut, t.goesOnOverJoin])).toEqual([['pull', false, undefined], ['a', true, true], ['b', false, undefined], ['c', true, undefined], ['d', false, undefined], ['f', false, undefined]])
    expect(list.takes.map((t) => t.goesOnOverJoin === true)).toEqual(cut.takes.map((_, i) => joinsNext(cut, i)))
    const keys = Object.keys(a)
    expect(keys[keys.indexOf('cut') + 1]).toBe('goesOnOverJoin')
    for (const t of list.takes) expect('goesOnOverJoin' in t, t.id).toBe(t.id === 'a')
    expect(JSON.stringify(list).match(/goesOnOverJoin/g)!.length).toBe(1)
    expect(frameRig(cut, a.last).yawDeg).toBeLessThan(36)
    for (const [id, yawDeg] of [['b', 72], ['c', 136], ['d', 136 + pace * n]] as [string, number][]) expect(frameRig(cut, take(cut, id).last), id).toEqual(rig(door(yawDeg)))
  })

  it('writes the mark only where it is so: the lists of the film of the config and of the trial plan do not hold the word, and neither do their saved files', () => {
    const trial = JSON.parse(text('../cut/TRIAL-451.json')) as Plan
    for (const made of [buildCut(null), buildCut(null, fps, trial)]) {
      expect(made.takes.some((_, i) => joinsNext(made, i))).toBe(false)
      expect(JSON.stringify(listOf(made))).not.toContain('goesOnOverJoin')
    }
    for (const file of ['../cut/CUTLIST.json', '../cut/trial-451/CUTLIST.json', '../cut/CUES.md', '../cut/trial-451/CUES.md']) expect(text(file), file).not.toMatch(/goesOnOverJoin|Goes on over the join|on over a join/)
  })

  it('gives the table of takes a column and a sentence for it, and leaves the table of a plan without such a take as it is saved, to the byte', () => {
    const lines = takesSection(list) as string[]
    const said = lines.join('\n')
    expect(said).toContain('| Take | Shot | Kind | Starts | Bar and beat | Beats | Frames | Cut onto | Goes on over the join | Camera | Shows |')
    const row = (id: string): string[] => said.split('\n').find((l) => l.startsWith(`| \`${id}\` |`))!.split(' | ')
    expect(['pull', 'a', 'b', 'c', 'd', 'f'].map((id) => [row(id)[7], row(id)[8]])).toEqual([['', ''], ['yes', 'yes'], ['', ''], ['yes', ''], ['', ''], ['', '']])
    expect(row('a')[9]).toBe('moves, linear')
    expect(lines.at(-2)).toBe('1 take goes on over a join: `a` into `b`. Such a take does not end on its last camera: its way is laid over one frame more than the take has, so on its own last frame it is one step short, and it arrives on the first frame of the take after it, which is drawn with the camera that take gives. Every other take that is given cameras is on its last camera on its own last frame, also where no cut follows it.')
    expect(lines.at(-1)).toBe('')
    const chain = listOf(filmOf([move('a', 0, 36), move('b', 36, 72), move('c', 72, 100)]))
    expect((takesSection(chain) as string[]).at(-2)).toMatch(/^2 takes go on over a join: `a` into `b`, `b` into `c`\. Such a take /)
    const saved = text('../cut/trial-451/CUES.md')
    const from = saved.indexOf('## Takes and cuts')
    expect(from).toBeGreaterThan(0)
    expect(`${(takesSection(JSON.parse(text('../cut/trial-451/CUTLIST.json'))) as string[]).join('\n')}`).toBe(saved.slice(from, saved.indexOf('\n## ', from)))
    expect(takesSection(JSON.parse(text('../cut/CUTLIST.json')))).toEqual([])
    expect(text('../cut/CUES.md')).not.toContain('## Takes and cuts')
    expect(text('../tools/cut.mjs')).toContain('out.push(...takesSection(c))')
  })

  it('says it on the sheet of takes in the line of that take and under its last frame, and leaves the words of every other take as they were', () => {
    expect(takeHead(a, false, 'easing linear', b)).toBe(`a: frames ${a.first} to ${a.last}, from bar 2 beat 0, 4 beats, a hard cut onto its first frame, easing linear, goes on over the join into b`)
    expect(takeHead(b, false, 'easing linear', c)).toBe(`b: frames ${b.first} to ${b.last}, from bar 3 beat 0, 4 beats, joined to the take before it, no cut, easing linear`)
    expect(takeHead(d, false, 'easing linear', undefined)).toBe(`d: frames ${d.first} to ${d.last}, from bar 5 beat 0, 4 beats, joined to the take before it, no cut, easing linear`)
    expect(takeHead(list.takes[0], true, 'easing pull', a)).toBe(`pull: frames 0 to ${a.first - 1}, from bar 0 beat 0, 8 beats, the first take, easing pull`)
    expect([a, b, c, d].map((t) => lastFrameWords(t))).toEqual([`last frame, ${a.last}, one step short of its last camera`, `last frame, ${b.last}`, `last frame, ${c.last}`, `last frame, ${d.last}`])
    const sheet = text('../tools/lib/drawn.mjs')
    expect(sheet).toContain('${xml(takeHead(t, o + r === 0, how, list.takes[o + r + 1]))}')
    expect(sheet).toContain('own.at(-1) === t.last ? lastFrameWords(t) : `last drawn frame, ${own.at(-1)} (the take ends on ${t.last})`')
  })
})

describe('the words that stay in the part of the join (order 478, should 4 and should 5)', () => {
  const lines = fs.readFileSync(new URL('../src/film/moves.ts', import.meta.url), 'utf8').split('\n')
  const legs = lines.indexOf('const legs = new WeakMap<Cut, Map<string, Leg | null>>()')

  it('says in one line where the two maps are kept what they rest on, and both things are so: takes that share an id are refused by the check, and another plan is another cut', () => {
    expect(legs).toBeGreaterThan(0)
    expect(lines[legs - 1]).toBe("/** A cut is never changed once it is built, and its takes' ids are checked to be unique before this map and `ways` are asked. */")
    expect(lines.filter((l) => l === 'const ways = new WeakMap<Cut, Map<string, number>>()').length).toBe(1)
    const shots = (takes: TakeGiven[]): Shot[] => [{ id: 'open', kind: 'hold', season: 'winter', bars: 4, takes: [pull, ...takes] }]
    expect(planProblems({ id: 'test-join', cameras, shots: shots([move('a', 0, 36), move('a', 36, 72)]) }, rules)).toEqual(['two shots or takes share the id a'])
    try {
      usePlan({ id: 'test-join', cameras, shots: shots([move('a', 0, 36), move('b', 36, 72)]) })
      const one = filmCut()
      expect(filmCut()).toBe(one)
      expect(joinsNext(one, at(one, 'a'))).toBe(true)
      usePlan({ id: 'test-join', cameras, shots: shots([move('a', 0, 36), move('b', 100, 120)]) })
      const other = filmCut()
      expect(other).not.toBe(one)
      expect([joinsNext(other, at(other, 'a')), joinsNext(one, at(one, 'a'))]).toEqual([false, true])
      expect([frameRig(other, take(other, 'a').last).yawDeg === 36, frameRig(one, take(one, 'a').last).yawDeg < 36]).toEqual([true, true])
    } finally {
      usePlan(null)
    }
  })

  it('keeps one short comment on joinsNext, which says why it asks no frame, and none on wayOf: with the line of the maps and the older one on byFrame that is every comment from the maps to wayOf', () => {
    const joins = lines.findIndex((l) => l.startsWith('export function joinsNext('))
    const way = lines.findIndex((l) => l.startsWith('function wayOf('))
    expect(lines[joins - 1]).toBe('/** Decided from the cameras as given and the declared way, never from a frame, so the longer way cannot change its own decision. */')
    expect(lines.slice(way - 2, way)).toEqual(['const ways = new WeakMap<Cut, Map<string, number>>()', ''])
    const said = lines.slice(legs - 1, way).filter((l) => /^\s*(\/\*|\*|\/\/)/.test(l))
    expect(said.length).toBe(3)
    expect(said.map((l) => l.split(' ').slice(0, 3).join(' '))).toEqual(['/** A cut', '/** With one', '/** Decided from'])
    expect(lines.slice(joins, way).some((l) => l.includes('//') || l.includes('/*'))).toBe(false)
  })
})
