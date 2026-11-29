import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import type * as THREE from 'three'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { config, tierSamples } from '../src/config'
import { Assets, type AssetIndex } from '../src/core/assets'
import { pictureSet } from '../src/core/sampler'
import { prepareGroup } from '../src/core/textures'
import type { Moment } from '../src/core/stage'
import { cardSeason, loopLanding, loopSeconds, loopShakeStart } from '../src/film/loop'
import { cardMoment, loopMoment, timelineMoment } from '../src/film/moments'
import { beatSeconds, eventSeconds, filmTimeline, stateSeconds, stillTimeline, type ShakeEvent, type Timeline } from '../src/film/timeline'
import type { KitMoment } from '../src/seasons/kit'
import { HELD, landingClock, update as updateArrival } from '../src/seasons/spring/arrival'
import { FLOW, waterUniforms } from '../src/seasons/spring/base'
import * as slab from '../src/seasons/spring/slab'
import { poolFill } from '../src/seasons/spring/slab'
import { changeRamp, partChange } from '../src/shake/change'

// Order 355. In the films and on a usual visit every shake changes the season: spring has just come, its petals hop on the
// table at the landing and its pool fills as the first water reaches it. The card loop's one shake keeps its season. There
// nothing came: what lay on the table before the shake lies there through it and after it, as the season at rest draws it.

const root = path.resolve(__dirname, '..')
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')
const swap = config.shake.swapWindow
const FPS = 30
const FRAMES = Math.round(loopSeconds * FPS)
const SEASONS = ['winter', 'spring', 'summer', 'fall']
/**
 * The loop's card frames: the first whose own time is past the end of the swap window (frame 78 opens on the window's last
 * instant and its shutter runs on past it), the landing's, and the last while a hop would still show.
 */
const PAST_WINDOW = 79
const LANDING = 96
const HOP_OVER = 130
/** A time of the loop just past the end of the window, inside frame 78's shutter. */
const JUST_PAST = loopShakeStart + (swap.toBeat + 0.01) * beatSeconds

/** The last petal is back in its place this long after the jump's clock starts (src/seasons/spring/slab.ts: the longest wait and the longest flight). */
const PETALS_DOWN = slab.PETALS.farMm / slab.JUMP.shockMmPerSecond + 0.03 + slab.JUMP.flight[1] * 1.2

/**
 * What the stage hands the kit of the one season in a frame (src/scene/stage.ts, `render`): the same reading of the moment,
 * with `arrived` worked out as there.
 */
function kitMoment(m: Moment): KitMoment {
  const settled = Math.min(1, Math.max(0, m.sinceLanding / config.shake.settleCheckSeconds))
  const swapping = m.beat !== null && m.beat >= swap.fromBeat
  const arrived = !swapping ? settled : settled * (1 - partChange('shed', (m.beat! - swap.fromBeat) / (swap.toBeat - swap.fromBeat)))
  const frame = { from: m.from, to: m.to, change: m.change } as unknown as KitMoment['frame']
  return { time: m.time, period: m.period ?? config.scene.ambientPeriodSeconds, sinceLanding: m.sinceLanding, arrived, beat: m.beat, seed: m.seed, frame, kept: m.kept === true }
}

const loopKit = (frame: number, season = 'spring'): KitMoment => kitMoment(loopMoment(season, frame / FPS, 1))
/** The pool's fill as `update` in src/seasons/spring/arrival.ts sets it. */
const fillAt = (m: KitMoment): number => {
  const since = landingClock(m)
  return since >= HELD ? 1 : poolFill(since)
}
const contact = (m: KitMoment): number => (slab as unknown as { petalContact(m: KitMoment): number }).petalContact(m)
const poolWater = (m: KitMoment, trickle: number): number => (slab as unknown as { poolWater(m: KitMoment, trickle: number): number }).poolWater(m, trickle)

describe('the card loop keeps its season (order 355)', () => {
  it('is one season from end to end, and its moments say that the shake keeps it', () => {
    for (const season of SEASONS) {
      for (let k = 0; k < FRAMES; k++) {
        const m = loopMoment(season, k / FPS, 1)
        expect([m.season, m.from, m.to, m.change, m.left], `${season}, frame ${k}`).toEqual([season, season, season, 0, null])
        expect(m.kept, `${season}, frame ${k}`).toBe(true)
      }
    }
    expect(cardMoment(2.7, 1).kept).toBe(true)
    expect(cardMoment(2.7, 1).season).toBe(cardSeason())
  })

  it('no moment of a film or of a still says so: there a landing is an arrival', () => {
    const film = filmTimeline()
    for (let t = 0; t < 60; t += 0.05) expect(timelineMoment(film, t, 1, 1).kept, `film, ${t} s`).toBeUndefined()
    for (const season of SEASONS) {
      const still = stillTimeline(season)
      for (let t = 0; t < 16; t += 0.05) expect(timelineMoment(still, t, 1, 1).kept, `${season} still, ${t} s`).toBeUndefined()
    }
  })

  it('the stage hands the mark on to the kits', () => {
    expect(read('src/scene/stage.ts')).toMatch(/s\.kit\.update\?\.\(\{[^\n]*\bkept: moment\.kept === true[^\n]*\}\)/)
  })
})

describe("spring's table in a shake that keeps its season (order 355)", () => {
  it('past the swap window the petals lie in their rest places: they do not jump back to where a landing finds them', () => {
    expect(landingClock(kitMoment(loopMoment('spring', JUST_PAST, 1))), `${JUST_PAST} s`).toBe(HELD)
    for (let k = PAST_WINDOW; k < LANDING; k++) expect(landingClock(loopKit(k)), `frame ${k}`).toBe(HELD)
  })

  it('after the landing the petals do not hop: the clock of their jump is past its end on every frame', () => {
    for (let k = LANDING; k <= HOP_OVER; k++) expect(landingClock(loopKit(k)), `frame ${k}`).toBe(HELD)
    for (let k = 0; k < FRAMES; k++) expect(landingClock(loopKit(k)), `frame ${k}`).toBeGreaterThan(PETALS_DOWN)
  })

  it('the landing itself does not take the petals from their places', () => {
    for (let k = LANDING; k <= LANDING + 6; k++) expect(contact(loopKit(k)), `frame ${k}`).toBe(1)
    for (let k = 0; k < FRAMES; k++) expect(contact(loopKit(k)), `frame ${k}`).toBe(1)
  })

  it('the pool stands at its rest fill on every frame: it does not drain in the shake, and frame 0 is not still filling', () => {
    expect(fillAt(kitMoment(timelineMoment(stillTimeline('spring'), stateSeconds('rest'), 1, 1)))).toBe(1)
    expect(fillAt(loopKit(0)), 'frame 0').toBe(1)
    expect(fillAt(loopKit(PAST_WINDOW)), `frame ${PAST_WINDOW}`).toBe(1)
    expect(fillAt(loopKit(LANDING + 1)), `frame ${LANDING + 1}`).toBe(1)
    for (let k = 0; k < FRAMES; k++) expect(fillAt(loopKit(k)), `frame ${k}`).toBe(1)
  })

  it('the pool keeps its own water while the trickle leaves the base and comes back', () => {
    for (const trickle of [0, 0.4, 1]) for (const k of [0, 60, 66, 70, 77, PAST_WINDOW, LANDING, 160]) expect(poolWater(loopKit(k), trickle), `frame ${k}, trickle ${trickle}`).toBe(1)
  })
})

describe('where a shake brings spring, the table is as it was (order 355)', () => {
  const at = (tl: Timeline, e: ShakeEvent, beat: number): KitMoment => kitMoment(timelineMoment(tl, e.startSec + beat * beatSeconds, 1, 1))
  const after = (tl: Timeline, e: ShakeEvent, seconds: number): KitMoment => kitMoment(timelineMoment(tl, e.startSec + eventSeconds(e) + seconds, 1, 1))
  const film = filmTimeline()
  const intoSpring = film.events.find((e) => e.to === 'spring' && e.from !== 'spring')!
  const still = stillTimeline('spring')
  const cases: [string, Timeline, ShakeEvent][] = [
    ['the film, winter into spring', film, intoSpring],
    ['the test shake of a still', still, still.events[0]!],
  ]

  it('the petals wait where a landing finds them from the end of the window, and hop from the landing', () => {
    for (const [name, tl, e] of cases) {
      expect(landingClock(at(tl, e, swap.toBeat + 0.01)), name).toBe(0)
      expect(landingClock(at(tl, e, 3.9)), name).toBe(0)
      expect(landingClock(after(tl, e, 0.1)), name).toBeCloseTo(0.1, 9)
      expect(landingClock(after(tl, e, 0.1)), name).toBeLessThan(PETALS_DOWN)
      expect(landingClock(after(tl, e, 9)), name).toBeCloseTo(9, 9)
    }
  })

  it('the pool is empty until the first water reaches it and fills from there', () => {
    for (const [name, tl, e] of cases) {
      expect(fillAt(at(tl, e, swap.toBeat + 0.01)), name).toBe(0)
      expect(fillAt(after(tl, e, 0.5)), name).toBe(0)
      expect(fillAt(after(tl, e, loopSeconds - loopLanding)), name).toBeCloseTo(0.8046, 3)
      expect(fillAt(after(tl, e, 9)), name).toBe(1)
    }
  })

  it('the landing eases the jump in, and the pool takes the strength of the trickle', () => {
    for (const [name, tl, e] of cases) {
      expect(contact(after(tl, e, 0)), name).toBe(0)
      expect(contact(after(tl, e, slab.JUMP.contactEaseSeconds / 2)), name).toBeCloseTo(0.5, 9)
      expect(contact(after(tl, e, 1)), name).toBe(1)
      for (const trickle of [0, 0.4, 1]) expect(poolWater(at(tl, e, 2.3), trickle), name).toBe(trickle)
    }
  })

  it('a moment that says nothing of the shake is read as before', () => {
    const plain = (over: Partial<KitMoment>): KitMoment => ({ time: 0, period: 0, sinceLanding: 0, arrived: 1, beat: null, seed: 1, frame: { from: 'spring', to: 'spring', change: 0 } as unknown as KitMoment['frame'], ...over })
    expect(landingClock(plain({ beat: swap.toBeat + 0.01, arrived: 0, sinceLanding: 30 }))).toBe(0)
    expect(landingClock(plain({ sinceLanding: 0.4 }))).toBe(0.4)
    expect(landingClock(plain({ sinceLanding: Infinity }))).toBe(HELD)
    expect(landingClock(plain({ beat: swap.toBeat + 0.01, arrived: 0, sinceLanding: 30, kept: false }))).toBe(0)
  })
})

// Addition S5. In a shake that keeps its season the pool lies full, and its rings and shimmer follow the water that feeds
// them: they die when the trickle leaves the base, the pool is calm while no water reaches it, and they grow again from the
// instant the first water is back. Before, the rings ran on at full strength under a dry rock for 2.7 s.

const TIERS = ['draft', 'review', 'final']
const SHUTTER = config.film.shutterDegrees / 360 / config.film.fps
/** The times a picture of a card frame is drawn at (src/capture/showcase.ts, `picture`): the frame's own and on through its shutter, by the shares of the tier's set. */
function sampleTimes(frame: number, tier: string): number[] {
  const shares = pictureSet(tierSamples(tier), tierSamples('final')).map((s) => s.t)
  return shares.sort((a, b) => a - b).map((share) => frame / FPS + share * SHUTTER)
}
/** Every time a frame's shutter can stand at, whatever set it is drawn with. */
const shutterTimes = (frame: number): number[] => Array.from({ length: 201 }, (_, i) => frame / FPS + (i / 200) * SHUTTER)
const loopAt = (t: number): KitMoment => kitMoment(loopMoment('spring', t, 1))

type Uniforms = Record<string, { value: THREE.Vector4 }>
let pool: Uniforms
/**
 * What the slab's own pool mesh is handed: the one mesh of the dressing that reads a copy of the trickle's `uWater` and not
 * the trickle's own. The dressing reads two pictures when it is made, so they are prepared first, from the files the page
 * reads, with their sizes alone.
 */
async function poolUniforms(): Promise<Uniforms> {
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
  const found: Uniforms[] = []
  slab.dressing().traverse((o) => {
    const u = ((o as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms as Uniforms | undefined
    if (u?.uWater && u.uWater !== (waterUniforms.uWater as unknown) && u.uPoolIn) found.push(u)
  })
  expect(found.length, "meshes that read the pool's own water").toBe(1)
  return found[0]!
}
/** The strength of the rings and the shimmer as the pool's shader is handed it (`uPoolIn.w`; src/seasons/spring/arrival.ts, `update`). */
function ringsAt(m: KitMoment): number {
  updateArrival(m)
  return pool.uPoolIn!.value.w
}
/** The instant of the loop at which the trickle begins to leave the base (src/seasons/spring/base.ts, `update`: where the span `shed` begins), and the instant the first water is back at the pool. */
const LEAVES = loopShakeStart + (swap.fromBeat + (swap.toBeat - swap.fromBeat) * changeRamp('shed').start) * beatSeconds
const BACK = loopLanding + FLOW.startSeconds + 0.9 * FLOW.runSeconds
/** The card frames: the last that is whole before the way out, the first and the last of the calm, the first that is whole again. */
const LAST_WHOLE = 71
const CALM_FROM = 95
const CALM_TO = 156
const WHOLE_AGAIN = 228
/** The most the strength may change from one drawn instant to the next, of 1. */
const RINGS_STEP = 0.07

describe("the rings of spring's pool follow the water in a shake that keeps its season (order 355, S5)", () => {
  beforeAll(async () => {
    pool = await poolUniforms()
  })
  afterAll(() => {
    vi.unstubAllGlobals()
  })

  it("the pool's own water stays whole when the trickle's strength is taken to nothing", () => {
    const was = waterUniforms.uWater.value.w
    try {
      for (const k of [0, 60, 73, 74, 77, PAST_WINDOW, LANDING, 111, 160]) {
        waterUniforms.uWater.value.w = 0
        slab.update(loopKit(k))
        expect(pool.uWater!.value.w, `frame ${k}`).toBe(1)
        expect(waterUniforms.uWater.value.w, `frame ${k}: the trickle's own`).toBe(0)
      }
      // Where a landing brings spring the pool reads what the trickle reads.
      const film = filmTimeline()
      const e = film.events.find((x) => x.to === 'spring' && x.from !== 'spring')!
      for (const strength of [0, 0.4, 1]) {
        waterUniforms.uWater.value.w = strength
        slab.update(kitMoment(timelineMoment(film, e.startSec + 2.3 * beatSeconds, 1, 1)))
        expect(pool.uWater!.value.w, `the film, trickle ${strength}`).toBe(strength)
      }
    } finally {
      waterUniforms.uWater.value.w = was
    }
  })

  it('the pool is calm from the end of the way out until the first water is back', () => {
    for (let k = CALM_FROM; k <= CALM_TO; k++) {
      for (const tier of TIERS) for (const t of sampleTimes(k, tier)) expect(ringsAt(loopAt(t)), `frame ${k}, ${tier}, ${t} s`).toBe(0)
      for (const t of shutterTimes(k)) expect(ringsAt(loopAt(t)), `frame ${k}, ${t} s`).toBe(0)
    }
  })

  it('they are whole while the trickle runs whole, and whole again well before the seam', () => {
    const whole = [...Array.from({ length: LAST_WHOLE + 1 }, (_, k) => k), ...Array.from({ length: FRAMES - WHOLE_AGAIN }, (_, k) => WHOLE_AGAIN + k)]
    for (const k of whole) {
      for (const tier of TIERS) for (const t of sampleTimes(k, tier)) expect(ringsAt(loopAt(t)), `frame ${k}, ${tier}, ${t} s`).toBe(1)
      for (const t of shutterTimes(k)) expect(ringsAt(loopAt(t)), `frame ${k}, ${t} s`).toBe(1)
    }
  })

  it('the way out starts where the trickle begins to leave and is over by its length; the way in starts where the first water is back', () => {
    // A billionth of a second to either side of each of the four instants: the sums that make them are not exact to the last bit.
    const NEAR = 1e-9
    expect(LEAVES).toBeGreaterThan(LAST_WHOLE / FPS + SHUTTER)
    expect(BACK).toBeGreaterThanOrEqual(CALM_TO / FPS + SHUTTER)
    expect(ringsAt(loopAt(LEAVES - NEAR))).toBe(1)
    expect(ringsAt(loopAt(LEAVES + 1e-6))).toBeLessThan(1)
    expect(LEAVES + slab.POOL.calmSeconds).toBeLessThanOrEqual(CALM_FROM / FPS)
    expect(BACK + slab.POOL.wakeSeconds).toBeLessThanOrEqual(WHOLE_AGAIN / FPS)
    expect(ringsAt(loopAt(LEAVES + slab.POOL.calmSeconds / 2))).toBeCloseTo(0.5, 9)
    expect(ringsAt(loopAt(LEAVES + slab.POOL.calmSeconds + NEAR))).toBe(0)
    expect(ringsAt(loopAt(BACK - NEAR))).toBe(0)
    expect(ringsAt(loopAt(BACK + 1e-6))).toBeGreaterThan(0)
    expect(ringsAt(loopAt(BACK + slab.POOL.wakeSeconds / 2))).toBeCloseTo(0.5, 9)
    expect(ringsAt(loopAt(BACK + slab.POOL.wakeSeconds + NEAR))).toBe(1)
    // Down all the way out, up all the way in.
    for (let t = LEAVES, last = 1; t < CALM_FROM / FPS; t += 1 / 240) {
      const v = ringsAt(loopAt(t))
      expect(v, `${t} s`).toBeLessThanOrEqual(last)
      last = v
    }
    for (let t = BACK, last = 0; t < WHOLE_AGAIN / FPS; t += 1 / 240) {
      const v = ringsAt(loopAt(t))
      expect(v, `${t} s`).toBeGreaterThanOrEqual(last)
      last = v
    }
  })

  it('no step: from one drawn instant to the next the strength changes by less than the bound, round the whole loop and over the seam', () => {
    for (const tier of TIERS) {
      const times = Array.from({ length: FRAMES + 1 }, (_, k) => sampleTimes(k, tier)).flat()
      let worst = 0
      for (let i = 1; i < times.length; i++) worst = Math.max(worst, Math.abs(ringsAt(loopAt(times[i]!)) - ringsAt(loopAt(times[i - 1]!))))
      expect(worst, tier).toBeLessThan(RINGS_STEP)
      expect(worst, tier).toBeGreaterThan(0)
    }
    // And as finely as a shutter can be cut: 240 instants a second through the whole round.
    let worst = 0
    for (let i = 1; i <= FRAMES * 8; i++) worst = Math.max(worst, Math.abs(ringsAt(loopAt(i / 240)) - ringsAt(loopAt((i - 1) / 240))))
    expect(worst).toBeLessThan(RINGS_STEP / 8 + 1e-3)
  })

  it('a frame has its own value: asked for in a shuffled order, every instant gets what it got in order', () => {
    const times = Array.from({ length: FRAMES }, (_, k) => sampleTimes(k, 'review')).flat()
    const inOrder = times.map((t) => ringsAt(loopAt(t)))
    const order = times.map((_, i) => i)
    let seed = 355
    for (let i = order.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const j = seed % (i + 1)
      ;[order[i], order[j]] = [order[j]!, order[i]!]
    }
    expect(order.slice(0, 8)).not.toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    const shuffled = new Array<number>(times.length)
    for (const i of order) shuffled[i] = ringsAt(loopAt(times[i]!))
    expect(shuffled).toEqual(inOrder)
  })

  it("the two lengths are the rings' own: one turn to die, the way from the foot to the middle of the pool to grow", () => {
    // The rings turn `POOL_RING_RATE` radians a second and lie 1.9 radians a millimetre apart. The second number stands in the
    // pool's shader alone; tests/pool-shader.test.ts holds that shader's bytes, so it cannot change unseen.
    const perMm = 1.9
    const perSecond = slab.POOL_RING_RATE
    expect(slab.POOL.calmSeconds).toBeCloseTo((2 * Math.PI) / perSecond, 2)
    expect(slab.POOL.wakeSeconds).toBeCloseTo(slab.POOL.outMm / (perSecond / perMm), 2)
  })

  it('where a landing brings spring, and in a still, the rings are on or off as before: on from the instant the first water reaches the pool', () => {
    const before = (m: KitMoment): number => (landingClock(m) >= FLOW.startSeconds + 0.9 * FLOW.runSeconds ? 1 : 0)
    const film = filmTimeline()
    const seen = new Set<number>()
    for (let t = 0; t < 60; t += 1 / 60) {
      const m = kitMoment(timelineMoment(film, t, 1, 1))
      const v = ringsAt(m)
      seen.add(v)
      expect(v, `film, ${t} s`).toBe(before(m))
    }
    expect([...seen].sort()).toEqual([0, 1])
    for (const season of SEASONS) {
      const still = stillTimeline(season)
      for (let t = 0; t < 16; t += 0.05) {
        const m = kitMoment(timelineMoment(still, t, 1, 1))
        expect(ringsAt(m), `${season} still, ${t} s`).toBe(before(m))
      }
      for (const state of ['rest', 'landed'] as const) {
        const m = kitMoment(timelineMoment(still, stateSeconds(state), 1, 1))
        expect(ringsAt(m), `${season} still, ${state}`).toBe(before(m))
      }
    }
    expect(ringsAt(kitMoment(timelineMoment(stillTimeline('spring'), stateSeconds('rest'), 1, 1)))).toBe(1)
  })
})
