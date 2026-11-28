import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { config } from '../src/config'
import type { Moment } from '../src/core/stage'
import { cardSeason, loopLanding, loopSeconds, loopShakeStart } from '../src/film/loop'
import { cardMoment, loopMoment, timelineMoment } from '../src/film/moments'
import { beatSeconds, eventSeconds, filmTimeline, stateSeconds, stillTimeline, type ShakeEvent, type Timeline } from '../src/film/timeline'
import type { KitMoment } from '../src/seasons/kit'
import { HELD, landingClock } from '../src/seasons/spring/arrival'
import * as slab from '../src/seasons/spring/slab'
import { poolFill } from '../src/seasons/spring/slab'
import { partChange } from '../src/shake/change'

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
