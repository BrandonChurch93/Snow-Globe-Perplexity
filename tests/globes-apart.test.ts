import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { config } from '../src/config'
import { SPREAD } from '../src/core/accumulator'
import { APART_MM, apartProblems, bodyOf, cutGaps, roomMm, type Body } from '../src/film/apart'
import { buildCut, type Plan } from '../src/film/cut'
import type { PosedGlobe } from '../src/film/globetime'
import { cutProblems } from '../src/film/moves'
import { planProblems, type ShotRules } from '../src/film/shots'
import { rideMatrix } from '../src/particles/draw/points'
import { sphereCentreHeightMm, sphereRadiusMm } from '../src/scene/framing'
import { REST_POSE, makeShake, type GlobePose } from '../src/shake/table'
import { planCut } from '../tools/lib/drawn.mjs'
import { readJson, rel } from '../tools/lib/paths.mjs'

type Any = Record<string, any>
const fps = config.film.fps
const BASE_R = config.globe.baseDiameterMm / 2
const BASE_H = config.globe.baseHeightMm
const DEG = Math.PI / 180
const rules: ShotRules = { seasons: config.seasons, cameras: Object.keys(config.cameras), beatsPerBar: config.film.beatsPerBar, globeMm: Math.max(config.globe.sphereDiameterMm, config.globe.baseDiameterMm) }
const given = readJson(rel('tests', 'fixtures', 'globe-beside-a-shaken-one.json')) as Plan
const KEPT = `; two globes of one picture keep ${APART_MM} mm of room between them, ball and base, at every frame, at rest and shaken`

const pair = (mm: number, beats: [number | null, number | null] = [null, 0], bars = 2): Plan => {
  const shot = given.shots[1] as Any
  const globes = [
    { id: 'left', season: 'winter', xMm: -mm / 2, zMm: -600, ...(beats[0] === null ? {} : { shake: { beat: beats[0] } }) },
    { id: 'right', season: 'spring', xMm: mm / 2, zMm: -600, ...(beats[1] === null ? {} : { shake: { beat: beats[1] } }) },
  ]
  return { ...given, shots: [given.shots[0]!, { ...shot, bars, globes } as Plan['shots'][number]] }
}
const cutOf = (p: Plan) => {
  expect(planProblems(p, rules), "the plan is in the form, and the plan's own rules take it").toEqual([])
  return buildCut(null, fps, p)
}
const cutWords = (p: Plan): string[] => cutProblems(cutOf(p))
const least = (p: Plan) => cutGaps(cutOf(p))[0]!.gaps[0]!

const engineAt = (at: readonly [number, number], g: GlobePose, y: number): THREE.Vector3 => new THREE.Vector3(0, y, 0).applyMatrix4(rideMatrix(REST_POSE, g, new THREE.Matrix4())).add(new THREE.Vector3(at[0], sphereCentreHeightMm, at[1]))

function away(p: THREE.Vector3, b: Body): number {
  const up = b.top.clone().sub(b.foot).normalize()
  const v = p.clone().sub(b.foot)
  const h = v.dot(up)
  const out = Math.sqrt(Math.max(0, v.lengthSq() - h * h))
  return Math.max(0, Math.min(p.distanceTo(b.ball) - sphereRadiusMm, Math.hypot(Math.max(0, out - BASE_R), Math.max(0, -h, h - BASE_H))))
}

function pointsOn(b: Body): THREE.Vector3[] {
  const out: THREE.Vector3[] = []
  const n = 6000
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n
    const r = Math.sqrt(1 - y * y)
    const a = i * Math.PI * (3 - Math.sqrt(5))
    out.push(new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a)).multiplyScalar(sphereRadiusMm).add(b.ball))
  }
  const up = b.top.clone().sub(b.foot).normalize()
  const side = new THREE.Vector3(0, 0, 1).cross(up).normalize()
  const other = up.clone().cross(side)
  const ring = (h: number, r: number, count: number): void => {
    for (let k = 0; k < count; k++) {
      const a = (k / count) * 2 * Math.PI
      out.push(b.foot.clone().addScaledVector(up, h).addScaledVector(side, r * Math.cos(a)).addScaledVector(other, r * Math.sin(a)))
    }
  }
  for (let h = 0; h <= BASE_H; h += 0.25) ring(h, BASE_R, 1440)
  for (const h of [0, BASE_H]) for (let r = 0; r < BASE_R; r += 1) ring(h, r, 360)
  return out
}

// By points on each body held against the other: never less than there is.
function sampled(a: Body, b: Body): number {
  let found = Infinity
  for (const p of pointsOn(a)) found = Math.min(found, away(p, b))
  for (const p of pointsOn(b)) found = Math.min(found, away(p, a))
  return found
}

const spring = makeShake('globes-spring-summer')
const made = (g: Partial<GlobePose>): GlobePose => ({ ...REST_POSE, ...g })

describe('two globes of one picture stand apart: the room between two bodies', () => {
  it('keeps 10 mm between the plain shapes, which leaves two bodies room with all the engine gives each beyond its shape', () => {
    expect(APART_MM).toBe(10)
    expect(APART_MM - 2 * SPREAD.baseMarginMm).toBeGreaterThanOrEqual(2)
    expect(APART_MM - 2 * SPREAD.sphereMarginMm).toBeGreaterThanOrEqual(2)
  })

  it("puts a body where the engine's own matrix puts the ball: its foot, the top of its base and the middle of its ball, at rest and on a shake's way", () => {
    const poses = [REST_POSE, made({ x: 12, y: 7, z: -5, tiltX: 4 * DEG, tiltZ: -6 * DEG, twist: 0.4 }), ...[0.4, 1.19, 1.7, 2.3, 2.9, 3.6].map((beat) => spring.poseAt(beat))]
    expect(poses.filter((g) => g.x !== 0 && g.tiltZ !== 0).length).toBeGreaterThanOrEqual(5)
    for (const g of poses) {
      const at = [215, -340] as const
      const b = bodyOf(at, g)
      expect(b.ball.distanceTo(engineAt(at, g, 0))).toBeLessThan(1e-9)
      expect(b.foot.distanceTo(engineAt(at, g, -sphereCentreHeightMm))).toBeLessThan(1e-9)
      expect(b.top.distanceTo(engineAt(at, g, BASE_H - sphereCentreHeightMm))).toBeLessThan(1e-9)
    }
  })

  it('says the room between two bodies, and never more than there is: held against points on both bodies', () => {
    const cases: [string, readonly [number, number], GlobePose, readonly [number, number], GlobePose, string][] = [
      ['at rest, 130 mm from axis to axis', [0, 0], REST_POSE, [130, 0], REST_POSE, 'ball to ball'],
      ['carried toward its neighbour and tilted toward it', [0, 0], made({ x: 25, y: 7, tiltZ: -6 * DEG }), [175, 0], REST_POSE, 'ball to ball'],
      ['carried toward its neighbour and tilted away from it', [0, 0], made({ x: 25, y: 7, tiltZ: 6 * DEG }), [160, 0], REST_POSE, 'base to base'],
      ['both carried, tilted about both axes and turned', [0, 0], made({ x: 20, y: 5, z: 12, tiltX: 5 * DEG, tiltZ: 6 * DEG, twist: 0.5 }), [150, 130], made({ x: -18, y: 7, z: -15, tiltX: -6 * DEG, tiltZ: -4 * DEG }), ''],
      ['held up over the table beside its neighbour', [0, 0], REST_POSE, [150, 0], made({ y: 62, tiltZ: -6 * DEG }), 'ball to base'],
      ['the same two the other way round', [150, 0], made({ y: 62, tiltZ: -6 * DEG }), [0, 0], REST_POSE, 'base to ball'],
      ...[1.19, 1.7, 2.3, 2.9].map((beat): [string, readonly [number, number], GlobePose, readonly [number, number], GlobePose, string] => [`on spring's shake at beat ${beat}, beside one at rest`, [0, 0], spring.poseAt(beat), [beat < 2 ? -165 : 165, 20], REST_POSE, '']),
    ]
    for (const [name, atA, poseA, atB, poseB, parts] of cases) {
      const [a, b] = [bodyOf(atA, poseA), bodyOf(atB, poseB)]
      const said = roomMm(a, b)
      const found = sampled(a, b)
      expect(found, name).toBeGreaterThan(1)
      expect(said.mm, name).toBeLessThanOrEqual(found)
      expect(found - said.mm, name).toBeLessThan(0.5)
      if (parts) expect(said.parts, name).toBe(parts)
    }
  })

  it('names the two globes, the parts that are nearest and the frame, and says where one stands in the other or touches it', () => {
    const still = (id: string, x: number, g: GlobePose = REST_POSE): PosedGlobe => ({ id, at: [x, 0], pose: () => g })
    const frames = { first: 300, last: 302 }
    expect(apartProblems('two', frames, [still('a', 0), still('b', 130)])).toEqual([])
    expect(apartProblems('two', frames, [still('a', 0), still('b', 129)])).toEqual([`two: globes a and b come within 9 mm of one another at frame 300, ball to ball${KEPT}`])
    expect(apartProblems('two', frames, [still('a', 0), still('b', 120)])).toEqual([`two: globes a and b touch at frame 300, ball to ball${KEPT}`])
    expect(apartProblems('two', frames, [still('a', 0), still('b', 100)])).toEqual([`two: globes a and b stand 20 mm inside one another at frame 300, ball to ball${KEPT}`])
    expect(apartProblems('two', frames, [still('a', 0, made({ x: 25, y: 7, tiltZ: 6 * DEG })), still('b', 150)])).toEqual([`two: globes a and b come within 9 mm of one another at frame 300, base to base${KEPT}`])
    expect(apartProblems('two', frames, [still('a', 0), still('b', 125, made({ y: 62, tiltZ: -6 * DEG }))])[0]).toMatch(/^two: globes a and b come within [\d.]+ mm of one another at frame 300, the ball of a to the base of b; /)
    const moving: PosedGlobe = { id: 'b', at: [150, 0], pose: (f, u) => made({ x: f === 301 ? -25 - 5 * u : f === 302 ? -15 : 0 }) }
    expect(apartProblems('two', frames, [still('a', 0), moving])).toEqual([`two: globes a and b touch at frame 301, ball to ball${KEPT}`])
    const nearer: PosedGlobe = { id: 'b', at: [150, 0], pose: (f) => made({ x: f === 300 ? -21 : f === 301 ? -22 : -26 }) }
    expect(apartProblems('two', frames, [still('a', 0), nearer, still('c', 400)])).toEqual([`two: globes a and b come within 4 mm of one another at frame 302, ball to ball, and are too near from frame 300${KEPT}`])
  })
})

describe('two globes of one picture stand apart: the rule of the cut', () => {
  it("refuses the reviewer's plan, which the plan's own rules take: axes 120.01 mm apart, one globe at rest and one shaken", () => {
    expect(cutWords(given)).toEqual([`two: globes still and shaken stand 29.7 mm inside one another at frame 331, ball to ball, and are too near from frame 288${KEPT}`])
  })

  it('takes two globes at rest with 10 mm between their balls and refuses them with 9.9 mm', () => {
    expect(cutWords(pair(130, [null, null]))).toEqual([])
    expect(least(pair(130, [null, null])).mm).toBeCloseTo(10, 9)
    expect(cutWords(pair(129.9, [null, null]))).toEqual([`two: globes left and right come within 9.9 mm of one another at frame 288, ball to ball${KEPT}`])
  })

  it("reads a shake's way: a globe that rests far enough from its neighbour and is shaken into its room is refused, with the frame", () => {
    expect(cutWords(pair(150))).toEqual([`two: globes left and right come within 0.04 mm of one another at frame 331, ball to ball, and are too near from frame 328${KEPT}`])
    expect(cutWords(pair(160))).toEqual([`two: globes left and right come within 9.98 mm of one another at frame 331, ball to ball${KEPT}`])
    expect(cutWords(pair(162))).toEqual([])
    expect(least(pair(162)).mm).toBeCloseTo(11.97, 2)
  })

  it("reads the travel the stage draws and no number of its own: the least room on the shake's own path, read finely, is what the frames say", () => {
    for (const mm of [150, 162, 200]) {
      const still = bodyOf([-mm / 2, -600], REST_POSE)
      let fine = Infinity
      for (let beat = 0; beat <= config.film.beatsPerBar; beat += 1 / 4000) fine = Math.min(fine, roomMm(still, bodyOf([mm / 2, -600], spring.poseAt(beat))).mm)
      const read = least(pair(mm)).mm
      expect(read, `${mm} mm`).toBeGreaterThanOrEqual(fine)
      expect(read - fine, `${mm} mm`).toBeLessThan(0.05)
    }
  })

  it('reads two globes shaken one after another, each beside the other at rest, and two that move at once', () => {
    expect(cutWords(pair(160, [0, 5], 3))).toEqual([`two: globes left and right come within 9.98 mm of one another at frame 511, ball to ball${KEPT}`])
    expect(cutWords(pair(170, [0, 5], 3))).toEqual([])
    expect(cutWords(pair(240, [0, 0]))).toEqual([])
    expect(least(pair(240, [0, 0])).mm).toBeGreaterThan(50)
  })

  it('leaves the three shots of the tree as they are, each with its least room', () => {
    for (const [name, mm, a, b, frame] of [['four-v2', 87.65, 'second', 'third', 562], ['four-v1', 56.15, 'second', 'third', 680], ['three-seen', 78.73, 'second', 'third', 288]] as const) {
      const file = readJson(rel('cut', 'globes', `${name}.json`))
      const cut = buildCut(null, fps, { id: `test-${name}`, cameras: file.cameras, shots: [given.shots[0]!, ...file.shots] })
      expect(cutProblems(cut), name).toEqual([])
      const gaps = cutGaps(cut)[0]!.gaps
      const found = gaps.reduce((x, y) => (y.mm < x.mm ? y : x))
      expect(found.mm, name).toBeCloseTo(mm, 2)
      expect([found.a, found.b, found.frame, found.parts, found.from], name).toEqual([a, b, frame, 'ball to ball', -1])
    }
  })

  it("stops the animatic before a page is opened: the reviewer's plan", async () => {
    await expect(planCut(given)).rejects.toThrow("the plan's cut is not valid:\n- two: globes still and shaken stand 29.7 mm inside one another at frame 331, ball to ball, and are too near from frame 288")
  })
})
