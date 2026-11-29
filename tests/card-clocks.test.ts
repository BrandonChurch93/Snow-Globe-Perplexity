import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import * as THREE from 'three'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { heldUniforms, type Held } from '../src/capture/handed'
import { config, tierSamples } from '../src/config'
import { Assets, type AssetIndex } from '../src/core/assets'
import { pictureSet } from '../src/core/sampler'
import type { Moment } from '../src/core/stage'
import { prepareGroup } from '../src/core/textures'
import { loopPlan } from '../src/film/judged'
import { loopSeconds, wrapLoop } from '../src/film/loop'
import { loopMoment, timelineMoment } from '../src/film/moments'
import { filmTimeline, stateSeconds, stillTimeline } from '../src/film/timeline'
import { ParticleEngine } from '../src/particles/engine/engine'
import { lazyLoop, LoopPaths } from '../src/particles/engine/loop'
import type { KitMoment } from '../src/seasons/kit'
import { poolClock, poolRings, update as updateArrival, wholeTurns } from '../src/seasons/spring/arrival'
import { FLOW, waterClock, waterUniforms } from '../src/seasons/spring/base'
import * as slab from '../src/seasons/spring/slab'
import { partChange } from '../src/shake/change'
import { betweenFrames, CLOCK_EDGE, foldedClock, loopWater, NAMED_AT_MOST, SPRING_WATER, WATER_UNIFORMS, wholeTurns as toolTurns } from '../tools/lib/water.mjs'

// Order 355, addition S8 b. The tests of the loop's clocks read functions and the spelling of the lines that call them, and
// three changes of the built page went past them: the time brought round inside the loop's own road, paths made for another
// season, and a second line that writes over both clocks of the water. Now the page says what the loop was handed for the
// sample it drew last (`dev.loopHanded`), read where it is taken and where the shaders read it, and G14 holds it on the built
// page (tools/lib/water.mjs). These tests hold the parts of that road that run in node.

const root = path.resolve(__dirname, '..')
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')
const swap = config.shake.swapWindow
const FPS = config.film.fps
const STEP = FPS / config.deliver.cardLoop.fps
const N = Math.round(loopSeconds * FPS)
const SHUTTER = config.film.shutterDegrees / 360 / FPS
/** The gate's own numbers: the landing from the page's plan, in the page's frames. */
const LANDING = loopPlan().shake.landing
const RULE = { period: N / FPS, landing: LANDING / FPS, frame: STEP / FPS, shutter: SHUTTER, fps: FPS, season: 'spring' }
/** The shutter's share of the last sample of a draft frame where the ball lies still: one set for every picture, sorted by time (src/capture/showcase.ts, `picture`). */
const LAST = Math.max(...pictureSet(tierSamples('draft'), tierSamples('final')).map((s) => s.t))
const SEAM = [N - 2 * STEP, N - STEP, N, 0, STEP]
const AROUND = [-2, -1, 0, 1, 2].map((k) => (Math.ceil(LANDING / STEP) + k) * STEP)
// The two frames the gate reads between the seam and the landing, from the same plan (order 394, S-1).
const BETWEEN = betweenFrames(loopPlan().shake, STEP, FPS)

/** What the stage hands the kit of the one season in a frame (src/scene/stage.ts, `render`), as tests/card-petals.test.ts has it. */
function kitMoment(m: Moment): KitMoment {
  const settled = Math.min(1, Math.max(0, m.sinceLanding / config.shake.settleCheckSeconds))
  const swapping = m.beat !== null && m.beat >= swap.fromBeat
  const arrived = !swapping ? settled : settled * (1 - partChange('shed', (m.beat! - swap.fromBeat) / (swap.toBeat - swap.fromBeat)))
  const frame = { from: m.from, to: m.to, change: m.change } as unknown as KitMoment['frame']
  return { time: m.time, period: m.period ?? config.scene.ambientPeriodSeconds, sinceLanding: m.sinceLanding, arrived, beat: m.beat, seed: m.seed, frame, kept: m.kept === true }
}

describe('the loop keeps the time it was asked for, as it came (order 355, S8 b)', () => {
  it("a moment of the loop says it beside the time it brought round, and a film's moment says none", () => {
    for (const t of [0, 0.004, 3.2, 7.99, loopSeconds, loopSeconds + 0.004, 3 * loopSeconds + 1.25, -0.5]) {
      const m = loopMoment('spring', t, 1)
      expect(m.rawTime, `${t} s`).toBe(t)
      expect(m.time, `${t} s`).toBe(wrapLoop(t))
      expect(m.time, `${t} s`).toBeLessThan(loopSeconds)
    }
    expect('rawTime' in timelineMoment(filmTimeline(), 12, 1, 1)).toBe(false)
  })

  it('the paths keep it too, and what they play is the time brought round', () => {
    const season = config.deliver.cardLoop.season === 'auto' ? config.defaultSeason : config.deliver.cardLoop.season
    const rest = new ParticleEngine({ season, fraction: 0.02 })
    rest.reset(season)
    rest.advanceTo(Math.round(stateSeconds('rest') * config.sim.stepHz), stillTimeline(season))
    const paths = new LoopPaths(rest)
    for (const t of [0.25, loopSeconds + 0.25, 2 * loopSeconds + 0.25]) {
      paths.setTime(t)
      expect(paths.rawTime, `${t} s`).toBe(t)
      expect(paths.time, `${t} s`).toBeCloseTo(0.25, 9)
    }
    const first = paths.pos.slice()
    paths.setTime(0.25)
    expect(paths.rawTime).toBe(0.25)
    expect(Array.from(paths.pos)).toEqual(Array.from(first))
  })

  it('the lazy loop reads it from the paths at hand, not from what it was passed', () => {
    // Paths that bring the time round before they keep it are named by the reading.
    const stub = (keep: (t: number) => number): LoopPaths => {
      const p = { season: 'spring', rawTime: null as number | null, setTime: (t: number) => void (p.rawTime = keep(t)) }
      return p as unknown as LoopPaths
    }
    const loop = lazyLoop(() => stub((t) => t), { first: 'spring' })
    expect(loop.rawTime).toBeNull()
    loop.setTime(loopSeconds + 0.5)
    expect(loop.rawTime).toBe(loopSeconds + 0.5)
    const round = lazyLoop(() => stub(wrapLoop), { first: 'spring' })
    round.setTime(loopSeconds + 0.5)
    expect(round.rawTime).toBe(0.5)
    const engine = read('src/particles/engine/loop.ts')
    expect(engine).toMatch(/setTime\(seconds: number\): void \{\n\s+this\.rawTime = seconds\n/)
    expect(engine).toMatch(/get rawTime\(\): number \| null \{\s*return made \? made\.paths\.rawTime : null\s*\}/)
  })

  it("the page's reply is those two readings and what the scene's materials hold, and the loop's road brings no time round", () => {
    const capture = read('src/capture/showcase.ts')
    expect(capture).toContain('loopHanded: (names) => ({ paths: loop.rawTime ?? null, moment: handedMoment?.rawTime ?? null, uniforms: heldUniforms((stage as unknown as { scene: Parameters<typeof heldUniforms>[0] }).scene, names) }),')
    const around = capture.slice(capture.indexOf('const around: At = async (t, seed) => {'), capture.indexOf('const count = (done: number) => {'))
    expect(around).toContain('loop.setTime(t)')
    expect(around).toContain('const moment = cardMoment(t, seed)')
    expect(around).toContain('handedMoment = moment')
    expect(around).not.toMatch(/wrapLoop|wrapFrame|%|\bt = /)
  })
})

describe('what the materials of a scene hold is read as it stands (order 355, S8 b)', () => {
  const shader = (uniforms: Record<string, { value: unknown }>): THREE.Mesh => new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms }))

  it('lists each uniform object once with its value, the meshes that hold it and how many of them are drawn', () => {
    const shared = { value: new THREE.Vector4(1, 2, 3, 4) }
    const own = { value: new THREE.Vector4(5, 6, 7, 8) }
    const a = shader({ uClock: shared, uOther: { value: 9 } })
    const b = shader({ uClock: shared })
    const c = shader({ uClock: own, uTint: { value: new THREE.Color(0.25, 0.5, 0.75) }, uMap: { value: null } })
    const hidden = new THREE.Group().add(b)
    hidden.visible = false
    const scene = new THREE.Group().add(a, hidden, c, new THREE.Mesh(new THREE.BufferGeometry(), [new THREE.MeshBasicMaterial(), new THREE.ShaderMaterial({ uniforms: { uOther: { value: 11 } } })]))
    const held = heldUniforms(scene, ['uClock', 'uOther', 'uTint', 'uMap', 'uNone'])
    expect(held.uClock).toEqual([
      { value: [1, 2, 3, 4], meshes: 2, drawn: 1 },
      { value: [5, 6, 7, 8], meshes: 1, drawn: 1 },
    ])
    expect(held.uOther).toEqual([
      { value: [9], meshes: 1, drawn: 1 },
      { value: [11], meshes: 1, drawn: 1 },
    ])
    expect(held.uTint).toEqual([{ value: [0.25, 0.5, 0.75], meshes: 1, drawn: 1 }])
    expect(held.uMap).toEqual([{ value: [], meshes: 1, drawn: 1 }])
    expect(held.uNone).toEqual([])
    // It reads what stands there now, and it writes nothing.
    shared.value.y = 20
    expect(heldUniforms(scene, ['uClock']).uClock![0]!.value).toEqual([1, 20, 3, 4])
    expect(shared.value.toArray()).toEqual([1, 20, 3, 4])
    expect(hidden.visible).toBe(false)
  })
})

describe("the gate's rule of the water's clocks is the kit's (order 355, S8 b)", () => {
  it('the rate of the rings is written twice and is one number', () => {
    expect(SPRING_WATER.ringRate).toBe(slab.POOL_RING_RATE)
    for (const period of [loopSeconds, 4, 6.5, 12]) expect(toolTurns(SPRING_WATER.ringRate, period), `${period} s`).toBe(wholeTurns(slab.POOL_RING_RATE, period))
    // 11 turns in the card's 8 seconds.
    expect((SPRING_WATER.ringRate * toolTurns(SPRING_WATER.ringRate, loopSeconds) * loopSeconds) / (2 * Math.PI)).toBeCloseTo(11, 12)
    expect(WATER_UNIFORMS).toEqual(['uWater', 'uPoolIn'])
  })

  it("at every drawn instant of the card at draft, review and final the gate's clock is the trickle's and the pool's", () => {
    const factor = toolTurns(SPRING_WATER.ringRate, RULE.period)
    let checked = 0
    let onEdge = 0
    for (const tier of ['draft', 'review', 'final']) {
      const shares = pictureSet(tierSamples(tier), tierSamples('final')).map((s) => s.t)
      for (let i = 0; i <= N; i += STEP) {
        for (const share of [0, ...shares, 1]) {
          const t = i / FPS + share * SHUTTER
          const m = kitMoment(loopMoment('spring', t, 1))
          const want = foldedClock(t, RULE.period, RULE.landing)
          const near = (x: number, scale: number): boolean => Math.abs(x - want.clock * scale) <= CLOCK_EDGE || (want.both && Math.abs(x - want.other * scale) <= CLOCK_EDGE)
          expect(near(waterClock(m), 1), `${tier}, page frame ${i}, ${t} s: ${waterClock(m)} against ${want.clock}`).toBe(true)
          expect(near(poolClock(m), factor), `${tier}, page frame ${i}, ${t} s: the pool`).toBe(true)
          if (want.both) onEdge++
          checked++
        }
      }
    }
    expect(checked).toBeGreaterThan(8000)
    // The landing's own instant is the one drawn instant on the edge: brought round it lies a hair before the landing.
    expect(onEdge).toBe(3)
    expect(wrapLoop(RULE.landing)).toBeLessThan(RULE.landing)
    expect(foldedClock(RULE.landing, RULE.period, RULE.landing).both).toBe(true)
  })
})

describe('what the page hands the water is held as the order has it (order 355, S8 b)', () => {
  type Handed = { paths: number | null; moment: number | null; uniforms: Record<string, Held[]> }
  type Row = { name: string; index: number; part: string; handed: Handed | null }
  let scene: THREE.Group
  let pool: Record<string, { value: THREE.Vector4 }>
  /** The pool's own copy of the trickle's uniform (slab.ts, `poolUniform`): the one `uWater` in the slab that is not the trickle's. */
  let own: { value: THREE.Vector4 }

  beforeAll(async () => {
    vi.stubGlobal('createImageBitmap', async (image: Blob) => {
      const { width, height } = await sharp(Buffer.from(await image.arrayBuffer())).metadata()
      return { width, height, close() {} }
    })
    const files = path.join(root, 'public', 'assets')
    const assets = new Assets()
    assets.use(JSON.parse(read('public/assets/index.json')) as AssetIndex, 'web')
    assets.fetchFile = async (file) => Uint8Array.from(fs.readFileSync(path.join(files, file))).buffer
    await prepareGroup(assets, 'shared')
    await prepareGroup(assets, 'spring')
    // The slab's own meshes, and one mesh that reads the trickle's uniform as the trickle's own material does (base.ts).
    scene = new THREE.Group().add(slab.dressing(), new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms: { uWater: waterUniforms.uWater } })))
    slab.dressing().traverse((o) => {
      const u = ((o as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms as Record<string, { value: THREE.Vector4 }> | undefined
      if (u?.uPoolIn) pool = u
      if (u?.uWater && u.uWater !== waterUniforms.uWater) own = u.uWater
    })
  })
  afterAll(() => {
    vi.unstubAllGlobals()
  })

  /**
   * The trickle's strength in a shake that keeps its season, as base.ts sets it (`update`): whole, nothing once what the shake
   * sheds has run `FLOW.leaveLead` of its way, and whole again from the end of the swap window on, where the front is gone.
   */
  const trickleStrength = (m: KitMoment): number => {
    if (m.beat === null || m.beat < swap.fromBeat) return 1
    const through = (m.beat - swap.fromBeat) / (swap.toBeat - swap.fromBeat)
    return through >= 1 ? 1 : 1 - Math.min(1, partChange('shed', through) / FLOW.leaveLead)
  }

  /** A frame as the page draws its last sample, and what the page then says. `time` is what the loop's road passes on; `after` runs after the kit's own lines. */
  const drawn = (index: number, part: string, time: (t: number) => number = (t) => t, after: (m: KitMoment) => void = () => undefined): Row => {
    const t = time(index / FPS + LAST * SHUTTER)
    const moment = loopMoment('spring', t, 1)
    const m = kitMoment(moment)
    // The kit's own lines: the base sets the trickle's clock and its strength (base.ts, `update`), then the arrival and the slab set the pool.
    waterUniforms.uWater.value.y = waterClock(m)
    waterUniforms.uWater.value.w = trickleStrength(m)
    updateArrival(m)
    slab.update(m)
    after(m)
    return { name: index === N ? `${index / STEP} (one past the last)` : `${index / STEP}`, index, part, handed: { paths: t, moment: moment.rawTime ?? null, uniforms: heldUniforms(scene, WATER_UNIFORMS) } }
  }
  const rows = (time?: (t: number) => number, after?: (m: KitMoment) => void): Row[] => [...SEAM.map((i) => drawn(i, 'seam', time, after)), ...AROUND.map((i) => drawn(i, 'landing', time, after)), drawn(BETWEEN.dry, 'dry', time, after), drawn(BETWEEN.waking, 'waking', time, after)]

  it('the frames the gate reads are the card 238, 239, 240, 0, 1 and 94 to 98, and 76 and 186 between them', () => {
    expect(SEAM.map((i) => i / STEP)).toEqual([238, 239, 240, 0, 1])
    expect(AROUND.map((i) => i / STEP)).toEqual([94, 95, 96, 97, 98])
    // Two card frames before the strokes of the plan end, and three seconds after its landing.
    expect(loopPlan().shake.strokesEnd / STEP).toBe(78)
    expect(LANDING / STEP).toBe(96)
    expect([BETWEEN.dry / STEP, BETWEEN.waking / STEP]).toEqual([76, 186])
  })

  it('as the kit hands it, every line holds and the line says what was read', () => {
    const all = rows()
    const held = loopWater(all, RULE)
    expect(held.problems).toEqual([])
    expect(held.pass).toBe(true)
    expect(held.line).toContain("the loop is handed each frame's own time, not a time brought round (")
    expect(held.line).toContain(' s for the frame one past the last)')
    expect(held.line).toContain("the trickle's clock runs through the seam in steps of one frame (")
    expect(held.line).toContain("and folds once, from ")
    expect(held.line).toContain(" s between the card's frames 95 and 96")
    expect(held.line).toContain("the pool's clock is the trickle's times 1.016398 at all 12 frames read, its rings whole beside the seam and nothing at the card's frames 95, 96, 97 and 98; at the card's frame 76, where no water runs, the water that is drawn has the strengths 0 and 1; at the card's frame 186, where the rings wake, their strength is 0.5369")
    expect(held.line.endsWith('their strength is 0.5369')).toBe(true)
    // What was read is what the kit's functions say, and the pool's own water carries the trickle's clock.
    for (const row of all) {
      const m = kitMoment(loopMoment('spring', row.handed!.paths!, 1))
      const u = row.handed!.uniforms
      expect(u.uWater!.length, `frame ${row.name}`).toBe(2)
      for (const w of u.uWater!) expect(w.value[1], `frame ${row.name}`).toBe(waterClock(m))
      expect(u.uPoolIn!.length, `frame ${row.name}`).toBe(1)
      expect(u.uPoolIn![0]!.value[2], `frame ${row.name}`).toBe(poolClock(m))
      expect(u.uPoolIn![0]!.value[3], `frame ${row.name}`).toBe(poolRings(m))
    }
    // The frame one past the last was asked for at the loop's length and on.
    expect(all[2]!.handed!.paths).toBeGreaterThanOrEqual(loopSeconds)
  })

  it('a time brought round on the way into the loop is named at the frame one past the last', () => {
    const held = loopWater(rows(wrapLoop), RULE)
    expect(held.pass).toBe(false)
    expect(held.problems.length).toBe(2)
    expect(held.problems[0]).toMatch(/^the loop's particle paths were asked for 0\.00\d\d s at the card's frame 240 \(one past the last\), whose own time is 8\.0000 to 8\.0083 s: the time is brought round before it enters the loop$/)
    expect(held.problems[1]).toMatch(/^the loop's moment was asked for 0\.00\d\d s at the card's frame 240 /)
    // Two things wrong: the line names both.
    expect(held.line).toBe(`${held.problems[0]} and ${held.problems[1]}`)
  })

  it('a second line that writes the moment\'s time over both clocks is named, at the seam and at the landing', () => {
    const over = (m: KitMoment): void => {
      waterUniforms.uWater.value.y = m.time
      pool.uPoolIn!.value.z = m.time
      slab.update(m)
    }
    const held = loopWater(rows(undefined, over), RULE)
    expect(held.pass).toBe(false)
    const text = held.problems.join('\n')
    // From the landing on the moment's time is a period ahead of the water's clock: the frames 238, 239, 96 to 98 and 186.
    expect(text).toMatch(/the trickle's clock is 7\.9\d\d\d s at the card's frame 238, where the time 7\.9\d\d\d s from the landing on makes it -0\.0\d\d\d s/)
    expect(text).toMatch(/the trickle's clock is 3\.2\d\d\d s at the card's frame 96, where the time 3\.2\d\d\d s from the landing on makes it -4\.7\d\d\d s/)
    expect(text).toMatch(/the pool's clock is 7\.9\d\d\d s at the card's frame 239, where the trickle's clock times 1\.016398 makes it -0\.0\d\d\d s/)
    expect(held.problems.filter((p) => p.startsWith("the trickle's clock is")).length).toBe(6)
    // One wrong line shows at every frame read. The line names the first three and counts the rest; `problems` keeps them all.
    expect(NAMED_AT_MOST).toBe(3)
    expect(held.problems.length).toBeGreaterThan(NAMED_AT_MOST)
    expect(held.line).toBe(`${held.problems.slice(0, NAMED_AT_MOST).join(', ')} and ${held.problems.length - NAMED_AT_MOST} more of the kind (${held.problems.length} in all)`)
    expect(held.line.length).toBeLessThan(600)
    // Only one of the two clocks written over is named as well.
    const one = loopWater(rows(undefined, (m) => void (pool.uPoolIn!.value.z = m.time)), RULE)
    expect(one.pass).toBe(false)
    expect(one.problems.every((p) => p.startsWith("the pool's clock is"))).toBe(true)
    expect(one.problems.length).toBe(12)
  })

  it('rings left whole at the fold, a page that says nothing and a material that is not drawn are each named', () => {
    const whole = loopWater(rows(undefined, () => void (pool.uPoolIn!.value.w = 1)), RULE)
    expect(whole.pass).toBe(false)
    expect(whole.problems).toEqual([...[95, 96, 97, 98].map((k) => `the pool's rings have the strength 1.0000 at the card's frame ${k}, at the fold of their clock, where they are nothing (0)`), "the pool's rings have the strength 1.0000 at the card's frame 186, while they wake, where they lie between nothing (0) and whole (1)"])
    const silent = rows().map((r, i) => (i === 0 ? { ...r, handed: null } : r))
    expect(loopWater(silent, RULE).problems).toEqual(["the page does not say what the loop was handed at the card's frame 238"])
    expect(loopWater(rows().map((r) => ({ ...r, handed: null })), RULE).problems).toEqual(['the page does not say what the loop was handed'])
    const apart = rows().map((r, i) => (i === 3 ? { ...r, handed: { ...r.handed!, moment: r.handed!.paths! + 0.001 } } : r))
    expect(loopWater(apart, RULE).problems).toEqual([`at the card's frame 0 the loop's particle paths were asked for ${LAST * SHUTTER} s and its moment for ${LAST * SHUTTER + 0.001} s`])
    const noTime = rows().map((r, i) => (i === 1 ? { ...r, handed: { ...r.handed!, moment: null } } : r))
    expect(loopWater(noTime, RULE).problems).toEqual(["the page does not say which time the loop's moment was asked for at the card's frame 239"])
    const hidden = rows().map((r) => ({ ...r, handed: { ...r.handed!, uniforms: { ...r.handed!.uniforms, uWater: r.handed!.uniforms.uWater!.map((u) => ({ ...u, drawn: 0 })) } } }))
    const dark = loopWater(hidden, RULE)
    expect(dark.pass).toBe(false)
    expect(dark.problems[0]).toBe("at the card's frame 238 no material that is drawn holds uWater, the trickle's clock")
    // A clock that does not fold: the time as it is brought round, handed on through the landing.
    const flat = loopWater(rows(undefined, (m) => void ((waterUniforms.uWater.value.y = m.time), slab.update(m))), RULE)
    expect(flat.problems.some((p) => p.includes("at the card's frame 96,"))).toBe(true)
    expect(loopWater(rows().filter((r) => r.part === 'seam'), RULE).problems).toEqual(['the frames read at the landing (none) do not lie on both sides of it once'])
  })

  it("a pool whose own water takes the trickle's strength is named at the frame where no water runs (order 394, S-1 a)", () => {
    const strengths = (r: Row): number[] => r.handed!.uniforms.uWater!.map((u) => u.value[3]!).sort()
    // As the kit hands it: at the card's frame 76 the trickle's water is nothing and the pool's own copy of it is whole.
    const dry = rows().find((r) => r.part === 'dry')!
    expect(dry.name).toBe('76')
    expect(strengths(dry)).toEqual([0, 1])
    // The pool's copy made to take the trickle's fourth number (slab.ts, `update`). At every other frame read both are whole.
    const follows = rows(undefined, () => void own.value.setW(waterUniforms.uWater.value.w))
    expect(follows.filter((r) => r.part !== 'dry').every((r) => strengths(r).join() === '1,1')).toBe(true)
    const held = loopWater(follows, RULE)
    expect(held.pass).toBe(false)
    expect(held.problems).toEqual(["the water that is drawn has the strengths 0 and 0 at the card's frame 76, while no water runs, where the trickle's is nothing (0) and the pool's own is whole (1)"])
    expect(held.line).toBe(held.problems[0])
    // A trickle that keeps its strength there is named too: the frame is read while no water runs.
    const stays = loopWater(rows(undefined, (m) => void ((waterUniforms.uWater.value.w = 1), slab.update(m))), RULE)
    expect(stays.problems).toEqual(["the water that is drawn has the strengths 1 and 1 at the card's frame 76, while no water runs, where the trickle's is nothing (0) and the pool's own is whole (1)"])
    // Without such a frame the line fails and says so.
    expect(loopWater(rows().filter((r) => r.part !== 'dry'), RULE).problems).toEqual(['no frame was read while no water runs'])
  })

  it('rings that wake all at once, or from the landing, are named at the frame where they wake (order 394, S-1 b)', () => {
    // As the kit hands it: at the card's frame 186 the rings are neither nothing nor whole.
    const waking = rows().find((r) => r.part === 'waking')!
    expect(waking.name).toBe('186')
    const kit = waking.handed!.uniforms.uPoolIn![0]!.value[3]!
    expect(kit).toBeGreaterThan(0.4)
    expect(kit).toBeLessThan(0.7)
    // Rings that wake all at once are still nothing there (0), and rings that wake from the landing are whole already (1).
    const handedRings = (made: number): Row[] => rows().map((r) => (r.part === 'waking' ? { ...r, handed: { ...r.handed!, uniforms: { ...r.handed!.uniforms, uPoolIn: r.handed!.uniforms.uPoolIn!.map((u) => ({ ...u, value: [u.value[0]!, u.value[1]!, u.value[2]!, made] })) } } } : r))
    for (const [made, text] of [[0, '0.0000'], [1, '1.0000']] as const) {
      const held = loopWater(handedRings(made), RULE)
      expect(held.pass, `rings ${made}`).toBe(false)
      expect(held.problems, `rings ${made}`).toEqual([`the pool's rings have the strength ${text} at the card's frame 186, while they wake, where they lie between nothing (0) and whole (1)`])
    }
    // The kit's own strength handed back holds, and so does any share strictly between.
    expect(loopWater(handedRings(kit), RULE).pass).toBe(true)
    expect(loopWater(handedRings(0.001), RULE).pass).toBe(true)
    // Without such a frame the line fails and says so.
    expect(loopWater(rows().filter((r) => r.part !== 'waking'), RULE).problems).toEqual(["no frame was read while the pool's rings wake"])
  })

  it('frames beside the seam drawn at other shares of the shutter are named as that, not as a clock that jumps', () => {
    // The last frame's last sample a thousandth of a second early: still in its own shutter, and its clocks are right for it.
    const all = rows()
    all[1] = drawn(N - STEP, 'seam', (t) => t - 0.001)
    const held = loopWater(all, RULE)
    expect(held.pass).toBe(false)
    expect(held.problems).toEqual([
      "the last samples of the card's frames 238 and 239 lie 0.0323 s apart, not one frame (0.0333 s): the clock's steps beside the seam cannot be held to one frame",
      "the last samples of the card's frames 239 and 240 (one past the last) lie 0.0343 s apart, not one frame (0.0333 s): the clock's steps beside the seam cannot be held to one frame",
    ])
  })

  it('in a loop of another season the time is held and no clock of the water is read', () => {
    const held = loopWater(rows().map((r) => ({ ...r, handed: { ...r.handed!, uniforms: {} } })), { ...RULE, season: 'winter' })
    expect(held.pass).toBe(true)
    expect(held.line).toMatch(/^the loop is handed each frame's own time, not a time brought round \(8\.00\d\d s for the frame one past the last\); the water's clocks are spring's and none is read for winter$/)
    expect(loopWater(rows(wrapLoop), { ...RULE, season: 'winter' }).pass).toBe(false)
  })
})

describe('G14 asks the built page what the loop was handed (order 355, S8 b)', () => {
  const checks = read('tools/lib/checks.mjs')
  const g14 = checks.slice(checks.indexOf('checks.G14 = {'), checks.indexOf('checks.G15 = {'))

  it('after each frame is drawn, in the same call, at the seam, at the landing and at the two frames between', () => {
    const drawn = g14.indexOf('await window.showcase.renderLoopFrame(index, t)')
    const asked = g14.indexOf('handed: window.showcase.dev.loopHanded?.(names) ?? null')
    expect(drawn).toBeGreaterThan(0)
    expect(asked).toBeGreaterThan(drawn)
    expect(asked - drawn).toBeLessThan(120)
    // The plan is read once, and the landing and the two frames between come from that one reply.
    expect(g14).toContain('const shake = await page.evaluate(() => window.showcase.dev.loopPlan().shake)')
    expect(g14.split('loopPlan()').length - 1).toBe(1)
    expect(g14).toContain('landing = shake.landing')
    expect(g14).toContain('between = betweenFrames(shake, step, cfg.film.fps)')
    expect(g14).toContain('around = [-2, -1, 0, 1, 2].map((k) => (Math.ceil(landing / step) + k) * step)')
    expect(g14).toContain('for (const i of [...around, between.dry, between.waking]) await draw(i)')
    expect(g14).toContain('[i, tier, WATER_UNIFORMS]')
  })

  it('and holds it with the other three lines', () => {
    expect(g14).toContain("loopWater([...[n - 2 * step, n - step, n, 0, step].map(row('seam')), ...around.map(row('landing')), row('dry')(between.dry), row('waking')(between.waking)], { period: n / fps, landing: landing / fps, frame: step / fps, shutter: cfg.film.shutterDegrees / 360 / fps, fps, season })")
    expect(g14).toMatch(/pass: d\.identical && seam\.pass && made === season && water\.pass\b/)
  })
})
