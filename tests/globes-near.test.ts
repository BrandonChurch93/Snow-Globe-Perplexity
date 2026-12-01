import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { config } from '../src/config'
import { buildCut, type Plan } from '../src/film/cut'
import { shotTimeline } from '../src/film/globetime'
import { cutProblems, framePose } from '../src/film/moves'
import { NEAREST_MM, NEAR_ROOM_MM, leastDepthMm } from '../src/film/near'
import { planProblems, type ShotRules } from '../src/film/shots'
import { globePoseAt, prerollSeconds } from '../src/film/timeline'
import { NEAR_MM, poseById } from '../src/scene/cameras'
import { REST_POSE } from '../src/shake/table'
import { trialNear } from '../tools/lib/globes-near.mjs'
import { JOINS, shotLayout } from '../tools/lib/globes-shot.mjs'
import { readJson, rel } from '../tools/lib/paths.mjs'

type Any = Record<string, any>
const fps = config.film.fps
const R = config.globe.sphereDiameterMm / 2
const rules: ShotRules = { seasons: config.seasons, cameras: Object.keys(config.cameras), beatsPerBar: config.film.beatsPerBar, globeMm: Math.max(config.globe.sphereDiameterMm, config.globe.baseDiameterMm) }
const FILE = rel('tests', 'fixtures', 'globe-on-the-lens-plane.json')
const given = readJson(FILE) as Plan
/**
 * The fixture with its second globe at rest or shaken, its nearest point `mm` before the lens's plane. The fixture's
 * camera stands at 0, 70, 0 and looks down -Z, level, and a shake's strokes run across the table, along X: so with
 * `side` the camera looks down -X from the same place, and a shake brings the globe nearer.
 */
const before = (mm: number, shake = false, side = false): Plan => {
  const shot = given.shots[1] as Any
  const place = (d: number): { xMm: number; zMm: number } => (side ? { xMm: -d, zMm: 0 } : { xMm: 0, zMm: -d })
  const globes = [
    { id: 'far', season: 'winter', ...place(600) },
    { id: 'near', season: 'spring', ...place(mm + R), ...(shake ? { shake: { beat: 0 } } : {}) },
  ]
  return { ...given, shots: [given.shots[0]!, { ...shot, camera: side ? { ...shot.camera, yawDeg: 90, aimXMm: -600, aimZMm: 0 } : shot.camera, globes } as Plan['shots'][number]] }
}
const cutWords = (p: Plan): string[] => {
  expect(planProblems(p, rules), 'the plan is in the form').toEqual([])
  return cutProblems(buildCut(null, fps, p))
}
const trialWords = (p: Plan): Promise<string[]> => {
  const s = shotLayout(p, 'two')
  return trialNear({ id: s.layout.id, globes: s.layout.globes, frames: s.filmFrames, cameraAt: s.cameraAt })
}
const KEPT = `; a globe of a picture of several globes, its ball, its base and their image in the table, stays ${NEAREST_MM} mm before that plane: the camera's near plane at ${NEAR_MM} mm and ${NEAR_ROOM_MM} mm of room`

/** A script run by itself, with an end set to it: what it printed, or that it was stopped. */
const alone = (script: string): { status: number | null; stopped: boolean; out: string; err: string } => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: rel(), encoding: 'utf8', timeout: 20000 })
  return { status: r.status, stopped: r.signal !== null, out: r.stdout, err: r.stderr }
}
const LAID = `
import sharp from 'sharp'
import { laid } from './tools/lib/globes.mjs'
const png = await sharp(Buffer.alloc(8 * 6 * 3, 90), { raw: { width: 8, height: 6, channels: 3 } }).png().toBuffer()
const camera = { position: [0, 70, 0], aim: [0, 70, -600], fovDeg: 16, focusMm: 600, apertureMm: 3 }
const said = []
for (const [far, beside] of PLACES) {
  try {
    const r = await laid({ globes: [{ id: 'far', at: far }, { id: 'beside', at: beside }], camera, width: 8, height: 6, softness: 0.6, soften: 1, even: true, drawn: [{ png, samples: 1 }, { png, samples: 1 }], what: 'frame 300, in the globes shot two' })
    said.push('written: ' + [...(await sharp(r.png).raw().toBuffer())].slice(0, 3).join(' '))
  } catch (err) {
    said.push(err.message)
  }
}
console.log(JSON.stringify(said))
`
const laidAt = (places: [number, number][][]) => alone(LAID.replace('PLACES', JSON.stringify(places)))

describe('a globe of a picture of several globes and the lens: the rule of the cut', () => {
  it('keeps a globe 60 mm before the near plane of 20 mm, where the disc it is laid by is under half a join narrower than its outline, and no nearer than the film shows one globe', () => {
    expect([NEAR_MM, NEAR_ROOM_MM, NEAREST_MM]).toEqual([20, 60, 80])
    const wider = (centreMm: number): number => 1 / Math.sqrt(1 - (R / centreMm) ** 2) - 1
    expect(wider(NEAREST_MM + R)).toBeLessThan(JOINS.atRest / 2)
    expect(wider(NEAREST_MM + R)).toBeCloseTo(0.1068, 4)
    expect(wider(NEAR_MM + 40 + R)).toBeGreaterThan(JOINS.atRest / 2)
    const film = Object.keys(config.cameras).map((id) => {
      const p = poseById(id)
      return leastDepthMm(p.position.toArray(), p.aim.toArray(), [0, 0], REST_POSE)
    })
    expect(Math.min(...film)).toBeGreaterThan(NEAREST_MM)
    expect(Math.min(...film)).toBeCloseTo(88.64, 2)
  })

  it('measures the nearest point of the ball, of the base and of their image in the table, where the stage has them', () => {
    const level = (z: number, pose = REST_POSE): number => leastDepthMm([0, 70, 0], [0, 70, -600], [0, z], pose)
    expect(level(-600)).toBeCloseTo(600 - R, 9)
    expect(level(-600, { ...REST_POSE, z: 25 })).toBeCloseTo(600 - R - 25, 9)
    expect(level(-600, { ...REST_POSE, y: 7.25 })).toBeCloseTo(600 - R, 9)
    // tilted toward the lens about its foot, the ball's middle comes nearer by its height times the sine
    const tilt = (6 * Math.PI) / 180
    expect(level(-600, { ...REST_POSE, tiltX: tilt })).toBeCloseTo(600 - R - (config.globe.baseHeightMm - config.globe.collarDepthMm + R) * Math.sin(tilt), 9)
    // from straight above the top of the ball is the nearest, and the image in the table lies under it
    const down = leastDepthMm([0, 500, 0], [0, 0, -1e-9], [0, 0], REST_POSE)
    expect(down).toBeCloseTo(500 - (config.globe.baseHeightMm - config.globe.collarDepthMm + 2 * R), 6)
    // from under the table the top of the ball's image is the nearest
    const up = leastDepthMm([0, -300, 0], [0, 0, -1e-9], [0, 0], REST_POSE)
    expect(up).toBeCloseTo(300 - (config.globe.baseHeightMm - config.globe.collarDepthMm + 2 * R), 6)
    // a base's rim beside the axis: a wide flat base seen along the table reaches its radius toward the lens
    expect(leastDepthMm([0, 10, 0], [0, 10, -600], [0, -100], REST_POSE)).toBeCloseTo(100 - R, 9)
    expect(leastDepthMm([0, 70, 0], [0, 70, 0], [0, -600], REST_POSE)).toBeNaN()
  })

  it("refuses the reviewer's plan: a shaken globe at 200, 0 with the middle of its ball on the plane of a lens at 0, 70, 0 that looks down -Z", () => {
    const shot = (given.shots[1] as Any).camera
    expect([shot.aimXMm, shot.aimHeightMm, shot.aimZMm + shot.distanceMm, shot.yawDeg, shot.pitchDeg]).toEqual([0, 70, 0, 0, 0])
    const cut = buildCut(null, fps, given)
    const pose = framePose(cut, cut.globes[0]!.first)
    expect(pose.position.toArray()).toEqual([0, 70, 0])
    expect(pose.aim.toArray()).toEqual([0, 70, -600])
    const words = cutWords(given)
    expect(words).toHaveLength(1)
    expect(words[0]).toMatch(/^two: globe beside reaches \d+(\.\d)? mm behind the lens's plane at frame \d+, and is too near from frame 288; a globe of a picture of several globes/)
    expect(words[0]!.endsWith(KEPT)).toBe(true)
    const reach = Number(/reaches ([\d.]+) mm/.exec(words[0]!)![1])
    expect(reach).toBeGreaterThanOrEqual(R)
    expect(reach).toBeLessThan(R + config.shake.strokeMm + 15)
  })

  it('refuses a globe a little behind the lens, the middle of its ball or only its nearest point', () => {
    expect(cutWords(before(-R - 10))).toEqual([`two: globe near reaches ${R + 10} mm behind the lens's plane at frame 288${KEPT}`])
    expect(cutWords(before(-1))).toEqual([`two: globe near reaches 1 mm behind the lens's plane at frame 288${KEPT}`])
    expect(cutWords(before(0))).toEqual([`two: globe near comes within 0 mm of the lens's plane at frame 288${KEPT}`])
  })

  it('refuses a globe 1 mm nearer than the rule allows and takes one that stands on the limit or 1 mm further', () => {
    expect(cutWords(before(NEAREST_MM - 1))).toEqual([`two: globe near comes within ${NEAREST_MM - 1} mm of the lens's plane at frame 288${KEPT}`])
    expect(cutWords(before(NEAREST_MM - 0.004))).toEqual([`two: globe near comes within 79.996 mm of the lens's plane at frame 288${KEPT}`])
    expect(cutWords(before(NEAREST_MM))).toEqual([])
    expect(cutWords(before(NEAREST_MM + 1))).toEqual([])
  })

  it("reads a globe anywhere on its shake's way: one that rests far enough and is shaken nearer is refused, with a frame of its shake", () => {
    const shaken = buildCut(null, fps, before(200, true, true))
    const shot = shaken.globes[0]!
    const g = shot.globes[1]!
    const tl = shotTimeline(shaken, shot, g)
    const shutter = config.film.shutterDegrees / 360 / fps
    let least = Infinity
    let at = -1
    for (let f = shot.first; f <= shot.last; f++) {
      for (const u of [0, 0.5, 1]) {
        const p = framePose(shaken, f, f / fps + u * shutter)
        const d = leastDepthMm(p.position.toArray(), p.aim.toArray(), [g.xMm, g.zMm], globePoseAt(tl, prerollSeconds + (f - shot.first) / fps + u * shutter))
        if (d < least) [least, at] = [d, f]
      }
    }
    const nearer = 200 - least
    expect(nearer, 'how much nearer its shake brings it, mm').toBeGreaterThan(4)
    expect(at).toBeGreaterThan(g.shake!.first)
    expect(at).toBeLessThan(g.shake!.landing + Math.round(fps * 60 / config.film.defaultBpm))
    const rests = NEAREST_MM + nearer / 2
    expect(cutWords(before(rests, false, true))).toEqual([])
    const words = cutWords(before(rests, true, true))
    expect(words).toHaveLength(1)
    expect(words[0]).toMatch(new RegExp(`^two: globe near comes within [\\d.]+ mm of the lens's plane at frame ${at}, and is too near from frame \\d+; `))
    expect(Number(/within ([\d.]+) mm/.exec(words[0]!)![1])).toBeCloseTo(NEAREST_MM - nearer / 2, 1)
    expect(cutWords(before(NEAREST_MM + nearer + 0.5, true, true))).toEqual([])
  })

  it('leaves the shots of the tree as they are, each with its least depth', () => {
    for (const [name, least] of [['four-v2', 941.09], ['four-v1', 941.09], ['three-seen', 882.06]] as const) {
      const file = readJson(rel('cut', 'globes', `${name}.json`))
      const cut = buildCut(null, fps, { id: `test-${name}`, cameras: file.cameras, shots: [given.shots[0]!, ...file.shots] })
      expect(cutProblems(cut), name).toEqual([])
      const shot = cut.globes[0]!
      const shutter = config.film.shutterDegrees / 360 / fps
      let found = Infinity
      for (const g of shot.globes) {
        const tl = shotTimeline(cut, shot, g)
        for (let f = shot.first; f <= shot.last; f++) {
          for (const u of [0, 0.5, 1]) {
            const p = framePose(cut, f, f / fps + u * shutter)
            found = Math.min(found, leastDepthMm(p.position.toArray(), p.aim.toArray(), [g.xMm, g.zMm], globePoseAt(tl, prerollSeconds + (f - shot.first) / fps + u * shutter)))
          }
        }
      }
      expect(found, name).toBeCloseTo(least, 2)
    }
  })
})

describe('a globe of a picture of several globes and the lens: the same rule in a trial', () => {
  it("refuses the reviewer's plan and the globe 1 mm too near in the cut's own words, and takes what the cut takes", async () => {
    const frames = (s: string): string => s.replace(/frame (\d+) of its own/g, (_, f) => `frame ${Number(f) + 288}`)
    for (const p of [given, before(-R - 10), before(-1), before(NEAREST_MM - 1), before(NEAREST_MM), before(NEAREST_MM + 1), before(NEAREST_MM + 3, true, true)]) {
      const words = await trialWords(p)
      expect(words.map(frames)).toEqual(cutWords(p))
    }
    expect(await trialWords(given)).toHaveLength(1)
    expect(await trialWords(before(NEAREST_MM + 3, true, true))).toHaveLength(1)
  })

  it('reads a still layout and a layout that moves by its own camera', async () => {
    const camera = { position: [0, 70, 0], aim: [0, 70, -600], fovDeg: 16, focusMm: 600, apertureMm: 3 }
    const globes = (mm: number): Any[] => [
      { season: 'winter', at: [0, -600], state: 'rest' },
      { season: 'spring', at: [0, -(mm + R)], state: 'landed' },
    ]
    expect(await trialNear({ id: 'pair', globes: globes(NEAREST_MM + 12), frames: null, cameraAt: () => camera })).toEqual([])
    expect(await trialNear({ id: 'pair', globes: globes(NEAREST_MM - 1), frames: null, cameraAt: () => camera })).toEqual([`pair: globe 1 (spring) comes within ${NEAREST_MM - 1} mm of the lens's plane at its one picture${KEPT}`])
    const moved = (f: number) => ({ ...camera, position: [0, 70, -f], aim: [0, 70, -600 - f] })
    const moving = globes(NEAREST_MM + 30).map((g) => ({ season: g.season, at: g.at }))
    expect(await trialNear({ id: 'pair', globes: moving, frames: 30, cameraAt: moved })).toEqual([])
    const words = await trialNear({ id: 'pair', globes: moving, frames: 36, cameraAt: moved })
    expect(words).toHaveLength(1)
    expect(words[0]).toMatch(/^pair: globe 1 \(spring\) comes within 7[45](\.\d+)? mm of the lens's plane at frame 35 of its own, and is too near from frame 3[01] of its own; /)
  })

  it("stops the tool before it draws: the reviewer's plan", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'globes-near-'))
    try {
      const r = spawnSync(process.execPath, [rel('tools', 'globes.mjs'), '--shot', FILE, '--frames', '0-0', '--tier', 'draft', '--format', 'preview', '--out', path.join(dir, 'never.png')], { encoding: 'utf8', timeout: 120000 })
      expect(r.signal).toBeNull()
      expect(r.status).not.toBe(0)
      expect(r.stderr).toMatch(/two: globe beside reaches \d+(\.\d)? mm behind the lens's plane at frame \d+ of its own, and is too near from frame 0 of its own; /)
      expect(fs.readdirSync(dir)).toEqual([])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('the pictures laid together: nothing without an end, and no value that is no number', () => {
  it('refuses a globe on the plane of the lens and one behind it before anything is laid together, with the frame and the globe', () => {
    const r = laidAt([[[0, -600], [200, 0]], [[0, -600], [200, 200]], [[0, -600], [200, -600]]])
    expect(r.stopped, 'the work has an end').toBe(false)
    expect(r.status).toBe(0)
    expect(JSON.parse(r.out)).toEqual([
      "frame 300, in the globes shot two: globe beside has no place on the picture, a point of its figure stands on the lens's plane. Nothing is laid together and nothing is written.",
      "frame 300, in the globes shot two: globe beside has no place on the picture, a point of its figure stands 200 mm behind the lens's plane. Nothing is laid together and nothing is written.",
      expect.stringMatching(/^written: \d+ \d+ \d+$/),
    ])
  })

  it('refuses a picture laid together with a value that is no number where every figure is a number, with the frame and the globe: nothing is written as black', () => {
    const r = laidAt([[[0, -1e30], [200, -1e30]]])
    expect(r.stopped).toBe(false)
    expect(JSON.parse(r.out)).toEqual(['frame 300, in the globes shot two: 144 of the 144 values of the picture laid together are no numbers, the first at pixel 0, 0, in the part of globe far. Nothing is written.'])
  })

  it('gives every blur an end: a radius that is no finite number is refused, and one wider than the picture is the widest the picture holds', () => {
    const r = alone(`
import { blur1 } from './tools/lib/globes.mjs'
const src = Float32Array.from({ length: 8 * 6 }, (_, i) => (i * 37) % 11)
const said = []
for (const radius of [Infinity, -Infinity, NaN]) {
  try {
    blur1(src, 8, 6, radius)
    said.push('blurred')
  } catch (err) {
    said.push(err.message)
  }
}
const bound = blur1(src, 8, 6, 8 * 1.7)
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i])
said.push(same(blur1(src, 8, 6, 1e12), bound), same(blur1(src, 8, 6, 1e300), bound), same(blur1(src, 8, 6, 2), bound), blur1(src, 8, 6, 0.4) === src)
console.log(JSON.stringify(said))
`)
    expect(r.stopped, 'the work has an end').toBe(false)
    expect(r.status).toBe(0)
    expect(JSON.parse(r.out)).toEqual([
      "a blur's radius is a finite number of px, and this one is Infinity",
      "a blur's radius is a finite number of px, and this one is -Infinity",
      "a blur's radius is a finite number of px, and this one is NaN",
      true,
      true,
      false,
      true,
    ])
  })
})
