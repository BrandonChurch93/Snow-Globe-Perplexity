import fs from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { config, tierSamples } from '../src/config'
import { pictureSet } from '../src/core/sampler'
import type { Moment } from '../src/core/stage'
import { loopLanding, loopSeconds, loopShakeStart } from '../src/film/loop'
import { loopMoment, timelineMoment } from '../src/film/moments'
import { beatSeconds, filmTimeline, stateSeconds, stillTimeline } from '../src/film/timeline'
import type { KitMoment } from '../src/seasons/kit'
import { poolClock, wholeTurns } from '../src/seasons/spring/arrival'
import { FLOW, update as updateBase, waterClock, waterUniforms } from '../src/seasons/spring/base'
import { POOL_RING_RATE } from '../src/seasons/spring/slab'
import { partChange } from '../src/shake/change'

// Order 355, addition S3. The card loop's time starts again at the seam, in full view. Spring's trickle and the rings of its
// pool read that time, so their patterns started again there too: a step on the last frame of every round. Their clock now
// folds at the landing, where no trickle is drawn, and runs through the seam.

const root = path.resolve(__dirname, '..')
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')
const swap = config.shake.swapWindow
const TAU = 2 * Math.PI
const FPS = config.deliver.cardLoop.fps
const FRAMES = Math.round(loopSeconds * FPS)
const SHUTTER = config.film.shutterDegrees / 360 / config.film.fps
const LANDING = Math.round(loopLanding * FPS)
const SEASONS = ['winter', 'spring', 'summer', 'fall']
const TIERS = ['draft', 'review', 'final']

/** What the stage hands the kit of the one season in a frame (src/scene/stage.ts, `render`), with the lights a base reads. */
function kitMoment(m: Moment): KitMoment {
  const settled = Math.min(1, Math.max(0, m.sinceLanding / config.shake.settleCheckSeconds))
  const swapping = m.beat !== null && m.beat >= swap.fromBeat
  const arrived = !swapping ? settled : settled * (1 - partChange('shed', (m.beat! - swap.fromBeat) / (swap.toBeat - swap.fromBeat)))
  const frame = { from: m.from, to: m.to, change: m.change, keyDir: new THREE.Vector3(0, 1, 0), keyCol: new THREE.Color(1, 1, 1), rimDir: new THREE.Vector3(0, 1, 0), rimCol: new THREE.Color(1, 1, 1), sky: new THREE.Color(1, 1, 1), fill: 1 } as unknown as KitMoment['frame']
  return { time: m.time, period: m.period ?? config.scene.ambientPeriodSeconds, sinceLanding: m.sinceLanding, arrived, beat: m.beat, seed: m.seed, frame, kept: m.kept === true }
}

const loopAt = (t: number): KitMoment => kitMoment(loopMoment('spring', t, 1))
/** The times a picture of a card frame is drawn at (src/capture/showcase.ts, `picture`): the frame's own and on through its shutter, by the shares of the tier's set. */
function sampleTimes(frame: number, tier: string): number[] {
  const shares = pictureSet(tierSamples(tier), tierSamples('final')).map((s) => s.t)
  return shares.sort((a, b) => a - b).map((share) => frame / FPS + share * SHUTTER)
}
/** Every time a frame's shutter can stand at, whatever set it is drawn with: a picture that travels takes even times in place of the set's own. */
const shutterTimes = (frame: number): number[] => Array.from({ length: 201 }, (_, i) => frame / FPS + (i / 200) * SHUTTER)
/** The trickle as the base sets it for a moment (src/seasons/spring/base.ts, `update`). */
function trickleAt(m: KitMoment): { front: number; clock: number; strength: number } {
  updateBase(m)
  const w = waterUniforms.uWater.value
  return { front: w.x, clock: w.y, strength: w.w }
}

describe("the clock of spring's water (order 355, S3)", () => {
  it("outside the loop it is the moment's own time: a film, a still and a visit read what they read before", () => {
    const film = filmTimeline()
    for (let t = 0; t < 60; t += 0.05) {
      const m = kitMoment(timelineMoment(film, t, 1, 1))
      expect(waterClock(m), `film, ${t} s`).toBe(t)
      expect(poolClock(m), `film, ${t} s`).toBe(t)
      expect(trickleAt(m).clock, `film, ${t} s`).toBe(t)
    }
    for (const season of SEASONS) {
      const still = stillTimeline(season)
      for (const t of [0, 1.3, stateSeconds('rest'), stateSeconds('landed'), 15.95]) {
        const m = kitMoment(timelineMoment(still, t, 1, 1))
        expect(waterClock(m), `${season} still, ${t} s`).toBe(t)
        expect(poolClock(m), `${season} still, ${t} s`).toBe(t)
      }
    }
    // A moment with a period that does not say it keeps its season is no loop either.
    expect(waterClock({ time: 5, period: 8, sinceLanding: 1.8, kept: false })).toBe(5)
    expect(poolClock({ time: 5, period: 8, sinceLanding: 1.8 })).toBe(5)
  })

  it("in the loop it is the loop's time before the landing and the time less the period from the landing on", () => {
    for (let i = 0; i < 2 * FRAMES; i++) {
      const t = i / (2 * FPS)
      const m = loopAt(t)
      expect(m.kept, `${t} s`).toBe(true)
      // The moment's own word for the landing: the shake's beat has ended (src/film/loop.ts, `loopBeat`).
      const landed = m.time >= loopShakeStart && m.beat === null
      expect(waterClock(m), `${t} s`).toBe(landed ? m.time - loopSeconds : m.time)
      expect(landed, `${t} s`).toBe(m.time >= loopLanding)
    }
    expect(waterClock(loopAt(loopLanding + 1e-9))).toBeCloseTo(loopLanding - loopSeconds, 8)
    expect(waterClock(loopAt(loopLanding - 1e-9))).toBeCloseTo(loopLanding, 8)
    // A second and a third round read as the first does.
    for (const t of [0.4, 2.9, loopLanding, 6.1]) for (const round of [1, 2]) expect(waterClock(loopAt(t + round * loopSeconds)), `${t} s, round ${round}`).toBeCloseTo(waterClock(loopAt(t)), 9)
  })

  it('frames 0 to 95 keep the clock they had, at every sample of every tier', () => {
    for (let k = 0; k < LANDING; k++) {
      for (const tier of TIERS) {
        for (const t of sampleTimes(k, tier)) {
          const m = loopAt(t)
          expect(waterClock(m), `frame ${k}, ${tier}, ${t} s`).toBe(m.time)
          expect(trickleAt(m).clock, `frame ${k}, ${tier}, ${t} s`).toBe(m.time)
        }
      }
    }
  })

  it('runs through the seam without a jump, and folds once in a round, on the frame of the landing', () => {
    // A frame's clock is read in the middle of its shutter, where its samples lie.
    const at = (k: number): number => waterClock(loopAt(k / FPS + 0.5 * SHUTTER))
    const step = 1 / FPS
    expect(at(FRAMES) - at(FRAMES - 1), 'frame 239 to frame 240, which is frame 0').toBeCloseTo(step, 9)
    expect(at(0) - at(FRAMES - 1), 'frame 239 to frame 0').toBeCloseTo(step, 9)
    expect(at(1) - at(0)).toBeCloseTo(step, 9)
    expect(at(FRAMES - 1) - at(FRAMES - 2)).toBeCloseTo(step, 9)
    const folds: number[] = []
    for (let k = 0; k < FRAMES; k++) {
      const d = at((k + 1) % FRAMES) - at(k)
      if (Math.abs(d - step) > 1e-9) folds.push(k + 1)
    }
    expect(folds).toEqual([LANDING])
    // Inside the last frame's shutter and across the seam itself the clock goes on as it went.
    const eps = 1e-6
    expect(waterClock(loopAt(0)) - waterClock(loopAt(loopSeconds - eps))).toBeCloseTo(eps, 9)
  })

  it('on the fold nothing of the trickle is drawn: its front is 0 at every sample time of frames 94 to 98, at each tier', () => {
    const drawn: string[] = []
    for (let k = LANDING - 2; k <= LANDING + 2; k++) {
      const times = [...TIERS.flatMap((tier) => sampleTimes(k, tier)), ...shutterTimes(k)]
      for (const t of times) {
        const w = trickleAt(loopAt(t))
        if (!(w.front === 0 || w.strength <= 0)) drawn.push(`frame ${k}, ${t} s: front ${w.front}, strength ${w.strength}`)
      }
    }
    expect(drawn).toEqual([])
    // The reason: the trickle has left the base by the end of the swap window and starts again `FLOW.startSeconds` after the landing.
    const gone = loopShakeStart + swap.toBeat * beatSeconds
    expect(gone).toBeLessThan((LANDING - 2) / FPS)
    expect(loopLanding + FLOW.startSeconds).toBeGreaterThan((LANDING + 2) / FPS + SHUTTER)
    for (let t = gone; t <= loopLanding + FLOW.startSeconds; t += 0.001) {
      const w = trickleAt(loopAt(t))
      expect(w.front === 0 || w.strength === 0, `${t} s: front ${w.front}, strength ${w.strength}`).toBe(true)
    }
    // And it is drawn on both sides of the seam, which is why the seam must not be where the clock starts again.
    for (const t of [loopSeconds - 1 / FPS, loopSeconds - 1e-6, 0, 1 / FPS]) {
      const w = trickleAt(loopAt(t))
      expect(w.front, `${t} s`).toBe(1)
      expect(w.strength, `${t} s`).toBe(1)
    }
  })
})

describe("the rings of spring's pool in the card loop (order 355, S3)", () => {
  const factor = wholeTurns(POOL_RING_RATE, loopSeconds)

  it("the rate is the one constant the pool's shader is written from (tests/pool-shader.test.ts holds the shader's bytes)", () => {
    expect(read('src/seasons/spring/slab.ts').split('uPoolIn.z * ${glslFloat(POOL_RING_RATE)};')).toHaveLength(2)
    expect(read('src/seasons/spring/arrival.ts')).toContain('waterClock(moment) * wholeTurns(POOL_RING_RATE, moment.period)')
    expect(POOL_RING_RATE).toBeGreaterThan(0)
  })

  it('the clock is stretched by the factor nearest to 1 that makes the turns in a period whole', () => {
    const turns = (POOL_RING_RATE * loopSeconds * factor) / TAU
    expect(Math.abs(turns - Math.round(turns))).toBeLessThan(1e-9)
    expect(Math.round(turns)).toBe(Math.round((POOL_RING_RATE * loopSeconds) / TAU))
    expect(Math.abs(factor - 1)).toBeLessThan(0.5 / Math.round(turns) + 1e-12)
    for (const [rate, period] of [[8.5, 8], [1, 8], [0.2, 8], [40, 3]] as const) {
      const f = wholeTurns(rate, period)
      const n = (rate * period * f) / TAU
      expect(Math.abs(n - Math.round(n)), `${rate} a second in ${period} s`).toBeLessThan(1e-9)
      expect(Math.round(n), `${rate} a second in ${period} s`).toBeGreaterThanOrEqual(1)
    }
  })

  it("in the loop it is the water's clock times that factor, on every frame", () => {
    for (let k = 0; k < FRAMES; k++) {
      const m = loopAt(k / FPS)
      expect(poolClock(m), `frame ${k}`).toBe(waterClock(m) * factor)
    }
  })

  it('the rings run through the seam, and stand after the fold as they stood before it', () => {
    const phase = (t: number): number => POOL_RING_RATE * poolClock(loopAt(t))
    const step = (POOL_RING_RATE * factor) / FPS
    const last = (FRAMES - 1) / FPS
    expect(phase(0) - phase(last)).toBeCloseTo(step, 9)
    expect(phase(1 / FPS) - phase(0)).toBeCloseTo(step, 9)
    const eps = 1e-7
    const before = phase(loopLanding - eps)
    const after = phase(loopLanding + eps)
    expect((before - after) / TAU).toBeCloseTo(Math.round((POOL_RING_RATE * loopSeconds) / TAU), 5)
    expect(Math.cos(after)).toBeCloseTo(Math.cos(before), 5)
    expect(Math.sin(after)).toBeCloseTo(Math.sin(before), 5)
  })

  // Addition S5 changed the last value of this line by order: in a shake that keeps its season the rings are handed their
  // strength (tests/card-petals.test.ts holds its rule). The clocks are handed on as before.
  it('the base and the arrival hand these clocks on; of the moment the arrival reads one thing more, the strength of the rings in a shake that keeps its season', () => {
    expect(read('src/seasons/spring/base.ts')).toContain('u.uWater.value.y = waterClock(moment)')
    expect(read('src/seasons/spring/arrival.ts')).toMatch(/setPool\(trickle\.foot, [^\n]*, poolClock\(moment\), moment\.kept \? poolRings\(moment\) : reached\)/)
  })
})
