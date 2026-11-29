import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import type * as THREE from 'three'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { LiveSession, type LiveSim } from '../src/app/session'
import { config } from '../src/config'
import { Assets, type AssetIndex } from '../src/core/assets'
import { baseRoom } from '../src/core/materials'
import { setMeshLevel } from '../src/core/models'
import { levels } from '../src/core/quality'
import type { Moment } from '../src/core/stage'
import { prepareGroup } from '../src/core/textures'
import { loopSeconds } from '../src/film/loop'
import { loopMoment, timelineMoment } from '../src/film/moments'
import { barSeconds, eventBeat, eventSeconds, filmTimeline, stateSeconds, stillTimeline, type ShakeEvent, type Timeline } from '../src/film/timeline'
import * as fallArrival from '../src/seasons/fall/arrival'
import * as fallBase from '../src/seasons/fall/base'
import * as fallSlab from '../src/seasons/fall/slab'
import type { KitMoment } from '../src/seasons/kit'
import { HELD, landingClock } from '../src/seasons/spring/arrival'
import * as springSlab from '../src/seasons/spring/slab'
import { seasonsIn } from '../src/scene/steps'
import { partChange } from '../src/shake/change'

// Order 368. On the page a shake changes the season. A shake that waits for a season that does not come gives up
// (src/app/session.ts, `hold`) and lands in the season it left. Nothing came with that landing: what lay on the table before
// the shake lies there through it and after it, as in the card loop (order 355, tests/card-petals.test.ts). The session says
// so with the mark `kept` (src/core/stage.ts), from the step it gives up until the next shake starts.

const HZ = config.sim.stepHz
const FRAME_S = 1 / 60
const swap = config.shake.swapWindow
const SEASONS = config.seasons
const after = (s: string): string => SEASONS[(SEASONS.indexOf(s) + 1) % SEASONS.length]!

class FakeSim implements LiveSim {
  step = 0
  advanceTo(step: number): void {
    this.step = Math.max(this.step, step)
  }
  reset(): void {
    this.step = 0
  }
}

interface Step {
  clock: number
  /** The moment the session hands out. */
  moment: Moment
  /**
   * The moment as the session of the base commit made it (src/app/session.ts at 7325855e, `moment`): the timeline's moment at
   * the session's clock with the time since the session's own last landing, and no mark. It is worked out here from what the
   * session shows of itself, its timeline and its clock, and from the landings this visit has seen.
   */
  plain: Moment
  shaking: ShakeEvent | null
  /** The shake in progress has given up waiting: it now goes into the season it left. */
  gaveUp: boolean
  /** The beat of the shake in progress on its path, null at rest. */
  beat: number | null
}

/** A visit to the page: a session ticked a frame at a time, with every moment it hands out. */
class Visit {
  readonly sim = new FakeSim()
  readonly s: LiveSession
  readonly steps: Step[] = []
  private landed = -config.states.settledSeconds

  constructor(season: string, ready: (season: string) => boolean = () => true) {
    this.s = new LiveSession(this.sim, season, ready)
  }

  private take(): Step {
    const s = this.s
    const e = s.shaking
    const plain: Moment = { ...timelineMoment(s.tl, s.clock, 1, 1), sinceLanding: s.clock - this.landed }
    const step: Step = { clock: s.clock, moment: s.moment(1, 1), plain, shaking: e, gaveUp: e !== null && e.to === e.from, beat: e && s.clock >= e.startSec ? eventBeat(e, s.clock) : null }
    this.steps.push(step)
    return step
  }

  tick(): Step {
    const before = this.s.shaking
    this.s.tick(FRAME_S)
    if (before && !this.s.shaking) this.landed = before.startSec + eventSeconds(before)
    return this.take()
  }

  run(seconds: number): Step[] {
    const out: Step[] = []
    for (let i = 0; i < Math.round(seconds / FRAME_S); i++) out.push(this.tick())
    return out
  }

  /** Ticks until a step answers `test`, and gives that step. */
  until(test: (step: Step) => boolean, what: string, mostSeconds = 30): Step {
    for (let i = 0; i < Math.round(mostSeconds / FRAME_S); i++) {
      const step = this.tick()
      if (test(step)) return step
    }
    throw new Error(`never came: ${what}`)
  }

  /** A shake to its landing: the step on which the session is no longer busy. */
  land(): Step {
    return this.until((step) => step.shaking === null, 'the landing')
  }

  /** The still's test shake inside the session (`setState`), drawn slice by slice as the page draws it while it skips ahead. */
  still(state: string): Step[] {
    this.s.setState(state)
    this.landed = eventSeconds(this.s.tl.events[0]!)
    const out: Step[] = []
    while (this.s.skipping) {
      let asked = 0
      this.s.skip(() => asked++, 0.5)
      out.push(this.take())
    }
    return out
  }
}

/** A visit to `season` whose next season never gets ready, with the shake pressed and run to the step on which it gives up. */
function heldVisit(season: string): { v: Visit; e: ShakeEvent; before: Step[]; gaveUp: Step } {
  const v = new Visit(season, (s) => s === season)
  v.run(1)
  expect(v.s.shake()).toBe(after(season))
  const e = v.s.shaking!
  const from = v.steps.length
  const gaveUp = v.until((step) => step.gaveUp, 'the step on which the shake gives up')
  return { v, e, before: v.steps.slice(from, -1), gaveUp }
}

const marks = (steps: Step[]): (boolean | undefined)[] => [...new Set(steps.map((step) => step.moment.kept))]
const unmarked = (m: Moment): Moment => {
  const { kept: _mark, ...rest } = m
  return rest
}

/**
 * What the stage hands the kit of `season` in a frame of `m` (src/scene/stage.ts, `drawSample`), null where the frame does not
 * show that season. A frame of one season hands its kit how far it has arrived; in the middle of a change the season that
 * leaves has all of it and no landing, and the one that comes has none of it yet.
 */
function kitMomentOf(m: Moment, season: string = m.season): KitMoment | null {
  const [first, second] = seasonsIn(m)
  if (season !== first && season !== second) return null
  const single = second === undefined
  const settled = Math.min(1, Math.max(0, m.sinceLanding / config.shake.settleCheckSeconds))
  const swapping = m.beat !== null && m.beat >= swap.fromBeat
  const arrived = !swapping ? settled : single ? settled * (1 - partChange('shed', (m.beat! - swap.fromBeat) / (swap.toBeat - swap.fromBeat))) : 0
  const here = single ? arrived : season === first ? 1 : 0
  const frame = { from: m.from, to: m.to, change: single ? 0 : m.change, sample: null } as unknown as KitMoment['frame']
  return { time: m.time, period: m.period ?? config.scene.ambientPeriodSeconds, sinceLanding: single || season === second ? m.sinceLanding : Infinity, arrived: here, beat: m.beat, seed: m.seed, frame, kept: m.kept === true }
}

const kitMoment = (m: Moment): KitMoment => kitMomentOf(m)!

describe('a live shake that gives up waiting keeps its season, and says so (order 368, S6)', () => {
  it('gives up, and from that step its moments say that the shake keeps its season: through the window, at the landing and after it', () => {
    for (const season of SEASONS) {
      const { v, e, before, gaveUp } = heldVisit(season)
      expect(marks(before), `${season}, before it gives up`).toEqual([undefined])
      expect(before.length, season).toBeGreaterThan(60)
      expect(gaveUp.moment.kept, `${season}, the step it gives up`).toBe(true)
      expect(gaveUp.beat!, season).toBeLessThan(swap.fromBeat)
      expect([e.from, e.to, v.s.target], season).toEqual([season, season, null])

      const from = v.steps.length
      const landing = v.land()
      const air = v.steps.slice(from, -1)
      expect(air.some((step) => step.beat! > swap.fromBeat && step.beat! < swap.toBeat), `${season}, steps in the swap window`).toBe(true)
      expect(air.some((step) => step.beat! >= swap.toBeat), `${season}, steps past the swap window`).toBe(true)
      expect(marks(air), `${season}, from the give up to the landing`).toEqual([true])
      expect(landing.moment.kept, `${season}, the landing`).toBe(true)
      expect(landing.moment.sinceLanding, `${season}, the landing still counts as one`).toBeGreaterThanOrEqual(0)
      expect(landing.moment.sinceLanding, season).toBeLessThan(2 * FRAME_S)
      expect(v.s.season, season).toBe(season)

      const second = v.run(1)
      expect(marks(second), `${season}, the second after the landing`).toEqual([true])
      expect(second.at(-1)!.moment.sinceLanding, season).toBeCloseTo(1, 1)
      expect(marks(v.run(config.states.restSeconds)), `${season}, at rest after it`).toEqual([true])
    }
  })

  it('no longer says so once the next shake has started, and says so until then', () => {
    for (const quick of [true, false]) {
      const { v } = heldVisit('spring')
      v.land()
      if (!quick) v.run(1.5)
      // Pressed on the landing's own step the next shake waits for the tilt to settle: it starts landSettleSeconds after the landing.
      expect(v.s.shake()).toBe('summer')
      const next = v.s.shaking!
      const from = v.steps.length
      v.until((step) => step.clock >= next.startSec, 'the start of the next shake')
      const waiting = v.steps.slice(from, -1)
      if (quick) expect(waiting.length, 'steps between the press and the start').toBeGreaterThan(10)
      for (const step of waiting) expect(step.moment.kept, `quick ${quick}, ${step.clock} s, before the start at ${next.startSec} s`).toBe(true)
      const started = v.steps.at(-1)!
      expect(started.moment.kept, `quick ${quick}, the first step of the next shake`).toBeUndefined()
      // The next shake waits in its turn and gives up in its turn: unmarked until it does, marked from there.
      const again = v.until((step) => step.gaveUp, 'the next shake gives up')
      expect(marks(v.steps.slice(from + waiting.length, -1)), `quick ${quick}, the next shake before it gives up`).toEqual([undefined])
      expect(again.moment.kept).toBe(true)
      expect(v.land().moment.kept).toBe(true)
    }
  })

  it('a shake after it that changes the season is unmarked from its first step to long after its landing', () => {
    const ready = new Set(['spring'])
    const v = new Visit('spring', (s) => ready.has(s))
    v.run(1)
    v.s.shake()
    v.until((step) => step.gaveUp, 'the give up')
    v.land()
    expect(v.run(2).at(-1)!.moment.kept).toBe(true)
    ready.add('summer')
    expect(v.s.shake()).toBe('summer')
    const from = v.steps.length
    v.land()
    v.run(config.states.restSeconds)
    expect(v.s.season).toBe('summer')
    expect(marks(v.steps.slice(from))).toEqual([undefined])
  })

  it('a session whose season is ready never says so, in any season, in the air or landed', () => {
    const v = new Visit(config.defaultSeason)
    v.run(1)
    for (let i = 0; i < SEASONS.length + 1; i++) {
      const to = v.s.shake()
      expect(to).toBe(after(v.s.season))
      v.land()
      expect(v.s.season).toBe(to)
      expect(v.s.shaking).toBeNull()
      v.run(i % 2 ? 0.2 : 2)
    }
    expect(v.steps.length).toBeGreaterThan(5 * (barSeconds / FRAME_S))
    expect(marks(v.steps)).toEqual([undefined])
    for (const step of v.steps) expect('kept' in step.moment, `${step.clock} s`).toBe(false)
  })

  it('a first visit says nothing of it, and neither does a session made anew for the season the last one stood in', () => {
    for (const season of SEASONS) expect(marks(new Visit(season).run(3)), season).toEqual([undefined])
    const { v } = heldVisit('spring')
    v.land()
    expect(v.tick().moment.kept).toBe(true)
    // src/app/app.ts, `start`: the page makes its session anew for the season it stands in when it comes back to the live picture.
    const anew = new LiveSession(new FakeSim(), v.s.season, () => true)
    for (let i = 0; i < 180; i++) {
      anew.tick(FRAME_S)
      expect(anew.moment(1, 1).kept, `step ${i}`).toBeUndefined()
    }
  })

  it("the still's test shake inside the session does not say so: its landing is an arrival, also right after a shake that gave up", () => {
    for (const season of SEASONS) {
      for (const state of ['landed', 'rest', 'settled']) {
        const fresh = new Visit(season)
        fresh.run(0.5)
        const drawn = fresh.still(state)
        expect(drawn.length, `${season} ${state}`).toBeGreaterThan(barSeconds * HZ * 0.08)
        expect(fresh.s.tl.events[0]!.from, `${season} ${state}`).toBe(fresh.s.tl.events[0]!.to)
        expect(marks([...drawn, ...fresh.run(1)]), `${season} ${state}`).toEqual([undefined])
      }
    }
    const { v } = heldVisit('spring')
    v.land()
    expect(v.tick().moment.kept).toBe(true)
    expect(marks([...v.still('landed'), ...v.run(1)])).toEqual([undefined])
  })

  it('a jump to a season, and a change with reduced motion, take the mark away with the shake that had it', () => {
    const jumped = heldVisit('spring').v
    jumped.land()
    expect(jumped.tick().moment.kept).toBe(true)
    jumped.s.jump('fall')
    expect(marks(jumped.run(1))).toEqual([undefined])

    const still = heldVisit('spring').v
    still.land()
    still.s.reduced = true
    expect(still.s.shake()).toBe('summer')
    // The picture has not changed yet: summer is not ready, the globe stands in the spring the shake kept.
    expect(marks(still.run(1))).toEqual([true])
    still.run(config.live.loadWaitSeconds)
    expect(still.s.season).toBe('spring')
    expect(still.tick().moment.kept).toBe(true)

    const changed = new Visit('spring', (s) => s !== 'summer')
    changed.run(1)
    changed.s.shake()
    changed.until((step) => step.gaveUp, 'the give up')
    changed.land()
    expect(changed.tick().moment.kept).toBe(true)
    changed.s.reduced = true
    expect(changed.s.goTo('winter')).toBe('winter')
    const from = changed.steps.length
    changed.until(() => changed.s.season === 'winter', 'the change with reduced motion')
    expect(marks(changed.steps.slice(from, -1))).toEqual([true])
    expect(marks([changed.steps.at(-1)!, ...changed.run(1)])).toEqual([undefined])
  })
})

describe('the mark is all that a shake that gave up adds to a moment (order 368, S6)', () => {
  /** Every visit of this file's tests in one walk: held shakes in every season, a quick press after one, ready shakes all round, stills, a jump. */
  function walk(): Step[] {
    const out: Step[] = []
    for (const season of SEASONS) {
      const { v } = heldVisit(season)
      v.land()
      v.s.shake()
      v.run(1)
      v.until((step) => step.gaveUp, 'the next give up')
      v.land()
      v.run(1.5)
      out.push(...v.steps)
    }
    const round = new Visit(config.defaultSeason)
    round.run(1)
    for (let i = 0; i < SEASONS.length; i++) {
      round.s.shake()
      round.land()
      round.run(0.7)
    }
    round.still('landed')
    round.run(0.5)
    round.s.jump('fall')
    round.run(0.5)
    out.push(...round.steps)
    return out
  }

  it('every other field is what the session of the base commit handed out, on every step of every visit', () => {
    const steps = walk()
    expect(steps.length).toBeGreaterThan(3000)
    expect(steps.filter((step) => step.moment.kept).length).toBeGreaterThan(1000)
    for (const step of steps) {
      expect(unmarked(step.moment), `${step.clock} s`).toStrictEqual(step.plain)
      if (!step.moment.kept) expect(Object.keys(step.moment), `${step.clock} s`).toEqual(Object.keys(step.plain))
    }
  })

  it('and their bytes are the ones measured on the base commit', () => {
    // The sha256 of the JSON of every moment of the walk without its mark, MEASURED on the base commit 7325855e by this test
    // (there the session knows no mark, and this is the digest of what it hands out).
    const digest = createHash('sha256')
    for (const step of walk()) digest.update(JSON.stringify(unmarked(step.moment)) + '\n')
    expect(digest.digest('hex')).toBe('6425d3b849ebdd5406fb8318ab1d394765b207f7432bab733f69f63a8279f0e1')
  })
})

describe("spring's table in a live shake that gave up (order 368, S6)", () => {
  const fill = (m: KitMoment): number => {
    const since = landingClock(m)
    return since >= HELD ? 1 : springSlab.poolFill(since)
  }
  const PETALS_DOWN = springSlab.PETALS.farMm / springSlab.JUMP.shockMmPerSecond + 0.03 + springSlab.JUMP.flight[1] * 1.2

  it('the petals lie in their rest places and the pool stands full: past the swap window, at the landing, a second after it', () => {
    const { v, gaveUp } = heldVisit('spring')
    const from = v.steps.length - 1
    const landing = v.land()
    const past = v.steps.slice(from).find((step) => step.beat !== null && step.beat >= swap.toBeat)!
    const later = v.run(1).at(-1)!
    v.run(config.states.restSeconds)
    const named: [string, Step][] = [
      ['the step it gives up', gaveUp],
      ['the first step past the swap window', past],
      ['the landing', landing],
      ['a second after the landing', later],
    ]
    for (const [name, step] of named) {
      const k = kitMoment(step.moment)
      expect(landingClock(k), name).toBe(HELD)
      expect(springSlab.petalContact(k), name).toBe(1)
      expect(fill(k), name).toBe(1)
      for (const trickle of [0, 0.4, 1]) expect(springSlab.poolWater(k, trickle), name).toBe(1)
    }
    for (const step of v.steps.slice(from)) {
      const k = kitMoment(step.moment)
      expect([landingClock(k), springSlab.petalContact(k), fill(k), springSlab.poolWater(k, 0.4)], `${step.clock} s`).toEqual([HELD, 1, 1, 1])
    }
  })

  it('the landing still counts for the water on the base: it leaves in the window and comes again after the landing', () => {
    const { v } = heldVisit('spring')
    const from = v.steps.length - 1
    const landing = v.land()
    const past = v.steps.slice(from).find((step) => step.beat !== null && step.beat >= swap.toBeat)!
    expect(kitMoment(past.moment).arrived, 'past the window').toBe(0)
    expect(kitMoment(landing.moment).arrived, 'the landing').toBeLessThan(0.02)
    expect(kitMoment(v.run(config.shake.settleCheckSeconds + 0.1).at(-1)!.moment).arrived, 'settled').toBe(1)
  })

  it('before it gives up nothing is marked, and spring reads the time since its last landing as it did', () => {
    const { before } = heldVisit('spring')
    for (const step of before) {
      const k = kitMoment(step.moment)
      expect(k.kept, `${step.clock} s`).toBe(false)
      expect(landingClock(k), `${step.clock} s`).toBe(Math.min(step.clock + config.states.settledSeconds, HELD))
    }
  })

  it('a usual shake into spring is an arrival as before: the petals wait from the end of the window and hop from the landing', () => {
    const v = new Visit('winter')
    v.run(1)
    expect(v.s.shake()).toBe('spring')
    const from = v.steps.length
    const landing = v.land()
    const past = v.steps.slice(from).filter((step) => step.beat !== null && step.beat >= swap.toBeat)
    expect(past.length).toBeGreaterThan(20)
    for (const step of past) expect(landingClock(kitMoment(step.moment)), `${step.clock} s`).toBe(0)
    expect(landingClock(kitMoment(landing.moment))).toBe(landing.moment.sinceLanding)
    expect(springSlab.petalContact(kitMoment(landing.moment))).toBeLessThan(0.1)
    const hop = v.run(0.3).at(-1)!
    expect(landingClock(kitMoment(hop.moment))).toBe(hop.moment.sinceLanding)
    expect(landingClock(kitMoment(hop.moment))).toBeLessThan(PETALS_DOWN)
    expect(springSlab.petalContact(kitMoment(hop.moment))).toBe(1)
    expect(fill(kitMoment(hop.moment))).toBe(0)
    expect(fill(kitMoment(v.run(8).at(-1)!.moment))).toBe(1)
  })
})

// Fall reads the mark (order 382, S7f). Where a moment says the shake keeps its season, the seconds that fall's leaves and
// candles answer are those of the season at rest: the leaves do not go back to where they lay before a thump and out again,
// the candles do not go out and take light again. Where a moment does not say so, the reading is what the base commit
// 7325855e gave, to the bit. Summer does not read the mark, and fall's glass (its fog and its crack) does not either.

const LOOP_FPS = config.deliver.cardLoop.fps
const LOOP_FRAMES = Math.round(loopSeconds * LOOP_FPS)

// The reading as the base commit worked it out (src/seasons/fall/arrival.ts:14 to 19 at 7325855e), written out again here:
// no mark is read.
function secondsBefore(k: KitMoment): number {
  const inAir = k.beat !== null && k.beat >= swap.fromBeat && k.arrived < 0.5
  if (inAir) return 0
  return k.sinceLanding < Infinity ? Math.max(0, k.sinceLanding) : 1e3
}

/** The season at rest with no landing behind it, as a season that leaves is handed to its kit: the rest reading is what it gives. */
const atRest = (season: string): KitMoment => kitMoment({ season, from: season, to: season, change: 0, sinceLanding: Infinity, globe: { x: 0, y: 0, z: 0, tiltX: 0, tiltZ: 0 }, mix: 1, seed: 1, time: 3, beat: null, period: null, left: null })

describe('fall holds its leaves and candles through a shake that keeps its season (order 382, S7f)', () => {
  it("a marked moment reads fall's own rest whatever its beat, its arrival and its landing say: every leaf at rest, every candle lit", () => {
    const rest = fallArrival.seconds(atRest('fall'))
    expect(rest).toBeGreaterThanOrEqual(config.states.settledSeconds)
    for (let i = 0; i < 8; i++) expect(fallBase.faceLevel(i, rest), `face ${i}`).toBeCloseTo(1, 9)
    // In the air past the window with nothing arrived, at the landing, and a little after it.
    const marked: KitMoment[] = [
      { ...atRest('fall'), kept: true, beat: swap.toBeat, arrived: 0, sinceLanding: -0.4 },
      { ...atRest('fall'), kept: true, beat: null, arrived: 0, sinceLanding: 0 },
      { ...atRest('fall'), kept: true, beat: null, arrived: 0.1, sinceLanding: 0.3 },
    ]
    for (const k of marked) {
      expect(secondsBefore(k), 'with no mark this moment is an arrival').toBeLessThan(1)
      expect(fallArrival.seconds(k), `beat ${k.beat}, ${k.sinceLanding} s`).toBe(rest)
    }
  })

  it('the loop of fall gives the rest reading on all 240 frames', () => {
    expect(LOOP_FRAMES).toBe(240)
    const rest = fallArrival.seconds(atRest('fall'))
    for (let i = 0; i < LOOP_FRAMES; i++) {
      const m = loopMoment('fall', i / LOOP_FPS, 1)
      expect(m.kept, `frame ${i}`).toBe(true)
      expect(fallArrival.seconds(kitMoment(m)), `frame ${i}`).toBe(rest)
    }
  })

  it('between the frames too: at every step of the simulation through the loop', () => {
    const rest = fallArrival.seconds(atRest('fall'))
    for (let n = 0; n < loopSeconds * HZ; n++) expect(fallArrival.seconds(kitMoment(loopMoment('fall', n / HZ, 1))), `${n / HZ} s`).toBe(rest)
  })

  it('a live shake that gave up holds it from that step on: through the window, at the landing, after it', () => {
    const rest = fallArrival.seconds(atRest('fall'))
    const { v, before } = heldVisit('fall')
    const from = v.steps.length - 1
    v.land()
    v.run(5)
    const held = v.steps.slice(from)
    expect(held.some((step) => step.beat !== null && step.beat > swap.fromBeat && step.beat < swap.toBeat)).toBe(true)
    expect(held.some((step) => step.beat === null)).toBe(true)
    for (const step of held) expect(fallArrival.seconds(kitMoment(step.moment)), `${step.clock} s`).toBe(rest)
    // Before it gives up the shake is as any other: the reading is the one of the base commit.
    for (const step of before) {
      const k = kitMoment(step.moment)
      expect(k.kept, `${step.clock} s`).toBe(false)
      expect(fallArrival.seconds(k), `${step.clock} s`).toBe(secondsBefore(k))
    }
  })
})

describe('where no moment says so, fall reads what the base commit read (order 382, S7f)', () => {
  interface Sample {
    what: string
    t: number
    k: KitMoment
  }

  /** The moments of one shake of a timeline, a step of the simulation apart: from its start through the whole swap window to five seconds after its landing, as the stage hands them to the kit of `season`. */
  function around(tl: Timeline, e: ShakeEvent, season: string, what: string): Sample[] {
    const out: Sample[] = []
    const steps = Math.round((eventSeconds(e) + 5) * HZ)
    for (let n = 0; n <= steps; n++) {
      const t = e.startSec + n / HZ
      const k = kitMomentOf(timelineMoment(tl, t, 1, 1), season)
      if (k) out.push({ what, t, k })
    }
    return out
  }

  function samples(season: string): Sample[] {
    const film = filmTimeline()
    const into = film.events.find((e) => e.to === season && e.from !== season)!
    const outOf = film.events.find((e) => e.from === season && e.to !== season)!
    const still = stillTimeline(season)
    const visit = new Visit(SEASONS[(SEASONS.indexOf(season) + SEASONS.length - 1) % SEASONS.length]!)
    visit.run(1)
    visit.s.shake()
    visit.land()
    visit.run(5)
    return [
      ...around(film, into, season, `the film's landing into ${season}`),
      ...around(film, outOf, season, `the film's shake out of ${season}`),
      ...around(still, still.events[0]!, season, `the still's test shake in ${season}`),
      ...visit.steps.flatMap((step) => {
        const k = kitMomentOf(step.moment, season)
        return k ? [{ what: `a visit's shake into ${season}`, t: step.clock, k }] : []
      }),
    ]
  }

  it('through the whole swap window and five seconds after each landing of the film, of a still and of a visit, none of them marked', () => {
    const all = samples('fall')
    for (const what of ["the film's landing into fall", "the still's test shake in fall", "a visit's shake into fall"]) {
      const one = all.filter((x) => x.what === what)
      const inWindow = one.filter((x) => x.k.beat !== null && x.k.beat >= swap.fromBeat && x.k.beat <= swap.toBeat)
      expect(inWindow.length, what).toBeGreaterThan(20)
      expect(Math.min(...inWindow.map((x) => x.k.beat!)), what).toBeLessThan(swap.fromBeat + 0.03)
      expect(Math.max(...inWindow.map((x) => x.k.beat!)), what).toBeGreaterThan(swap.toBeat - 0.03)
      const landed = one.filter((x) => x.k.beat === null && x.k.sinceLanding >= 0 && x.k.sinceLanding < Infinity)
      expect(Math.max(...landed.map((x) => x.k.sinceLanding)), what).toBeGreaterThan(4.9)
      expect(Math.min(...landed.map((x) => x.k.sinceLanding)), what).toBeLessThan(0.02)
    }
    expect(all.length).toBeGreaterThan(4000)
    expect(all.filter((x) => x.k.kept).length).toBe(0)
    expect(stateSeconds('landed') - barSeconds, 'the landed still is inside the five seconds').toBeLessThan(5)
    const digest = createHash('sha256')
    let inAir = 0
    let skitter = 0
    for (const x of all) {
      const seconds = fallArrival.seconds(x.k)
      expect(seconds, `${x.what}, ${x.t} s`).toBe(secondsBefore(x.k))
      if (x.k.beat !== null && seconds === 0) inAir++
      if (x.k.beat === null && seconds < 1) skitter++
      digest.update(`${x.what} ${x.t} ${[seconds, ...[0, 1, 2, 3].map((i) => fallBase.faceLevel(i, seconds))].map(String).join(' ')}\n`)
    }
    // An arrival is still an arrival: the candles are out while the globe is in the air and the leaves skitter after the landing.
    expect(inAir).toBeGreaterThan(300)
    expect(skitter).toBeGreaterThan(300)
    // MEASURED on the base commit 7325855e by this test.
    expect(digest.digest('hex')).toBe('474514ef36024ca9023c6b2caffa4bff183026f6db56275d2b3df5c43f714dec')
  })
})

// What the update hands on (order 397). The tests above hold the seconds that fall reads. The update of fall's arrival
// (src/seasons/fall/arrival.ts, `update`) hands those seconds to the leaves and to the candles, and a slip between the reading
// and the two it is handed to leaves every test above green: so it was with the seconds right and zero handed to both on a
// marked moment (STATED by the reader of S7F; MEASURED again by hand for this order). So here the real update is run on the
// real parts, built from the files of the page as the page builds them, and what is held is what the shaders are given: the
// leaves' time (`uLeafTime.x`) and the light of each face (`uFaceGlow`, the one list that the faces on the base and their
// pools on the table are drawn with), both read off the material that draws the leaves on the table.

describe("what fall's arrival hands to its leaves and its candles (order 397)", () => {
  interface Sample {
    what: string
    k: KitMoment
  }

  // The seconds of fall at rest. READ src/seasons/fall/arrival.ts, `REST`; the reader of S7F read the same off the leaves.
  const REST = 1000
  const root = new URL('../public/assets/', import.meta.url)
  let leafTime: THREE.Vector4
  let glow: () => number[]
  let front: number[]

  beforeAll(async () => {
    // Under node no picture is decoded: a texture is given the size of its picture and nothing else.
    vi.stubGlobal('createImageBitmap', async (image: Blob) => {
      const { width, height } = await sharp(Buffer.from(await image.arrayBuffer())).metadata()
      return { width, height, close() {} }
    })
    const assets = new Assets()
    assets.use(JSON.parse(await readFile(new URL('index.json', root), 'utf8')) as AssetIndex, 'web')
    assets.fetchFile = async (file) => Uint8Array.from(await readFile(new URL(file, root))).buffer
    await prepareGroup(assets, 'shared')
    await prepareGroup(assets, 'fall')
    await Promise.all([fallBase.prepare(), fallSlab.prepare()])
    setMeshLevel(levels[0]!.id)
    // The base first: it reads the faces off the model and gives each candle its own flicker. Then the table's dressing,
    // whose leaves are drawn with the leaves' time and with the faces' light.
    fallBase.base()
    const drawn: THREE.ShaderMaterial[] = []
    fallSlab.dressing().traverse((part) => {
      const material = (part as THREE.Mesh).material as THREE.ShaderMaterial | undefined
      if (material?.uniforms?.uLeafTime) drawn.push(material)
    })
    if (drawn.length !== 1) throw new Error(`${drawn.length} materials on fall's table read the leaves' time, 1 is looked for`)
    const given = drawn[0]!.uniforms
    leafTime = given.uLeafTime!.value as THREE.Vector4
    glow = () => given.uFaceGlow!.value as number[]
    front = fallBase.faces().flatMap((face, i) => (face.seen ? [i] : []))
  })

  afterAll(() => {
    vi.unstubAllGlobals()
  })

  /** What the real update leaves in what the shaders read, for one moment. */
  function handed(k: KitMoment): { leaves: number; faces: number[] } {
    // First a value that no moment gives, so that what is read after it is what this update wrote.
    leafTime.x = -1
    glow().fill(-1)
    fallArrival.update(k)
    return { leaves: leafTime.x, faces: [...glow()] }
  }

  /** The candles as fall's base lights them `seconds` after a landing, at the time of `k`: the base asked by itself, with no arrival between. */
  function candlesAt(k: KitMoment, seconds: number): number[] {
    glow().fill(-1)
    fallBase.setCandles(k, seconds)
    return [...glow()]
  }

  /** In the air past the window with nothing arrived, at the landing, and a little after it: with the mark or without it. */
  const byHand = (kept: boolean): Sample[] => [
    { what: 'in the air past the window', k: { ...atRest('fall'), kept, beat: swap.toBeat, arrived: 0, sinceLanding: -0.4 } },
    { what: 'at the landing', k: { ...atRest('fall'), kept, beat: null, arrived: 0, sinceLanding: 0 } },
    { what: '0.3 s after the landing', k: { ...atRest('fall'), kept, beat: null, arrived: 0.1, sinceLanding: 0.3 } },
  ]

  /** Marked moments of fall: the three by hand, a visit's shake that gave up from that step to five seconds after its landing, and every frame of the loop. */
  function marked(): Sample[] {
    const { v } = heldVisit('fall')
    const from = v.steps.length - 1
    v.land()
    v.run(5)
    const out = [
      ...byHand(true),
      ...v.steps.slice(from).map((step) => ({ what: `the visit at ${step.clock} s`, k: kitMoment(step.moment) })),
      ...Array.from({ length: LOOP_FRAMES }, (_, i) => ({ what: `frame ${i} of the loop`, k: kitMoment(loopMoment('fall', i / LOOP_FPS, 1)) })),
    ]
    expect(out.length).toBeGreaterThan(3 + 300 + 240)
    for (const { what, k } of out) expect(k.kept, what).toBe(true)
    return out
  }

  it('is run with no cover, on the parts of the page: the table reads the light of the faces the base lights, three of them in front', () => {
    expect(baseRoom.hold).toBe(1)
    expect(glow()).toBe(fallBase.faceGlow())
    expect(glow().length).toBe(fallBase.FACE_COUNT)
    expect(front).toEqual([0, 1, 2])
    expect(fallArrival.seconds(atRest('fall'))).toBe(REST)
  })

  it('hands the leaves the time of rest on every marked moment: in the air, at the landing, after it, and on all 240 frames of the loop', () => {
    expect(LOOP_FRAMES).toBe(240)
    for (const { what, k } of marked()) expect(handed(k).leaves, `the leaves' time, ${what}`).toBe(REST)
  })

  it('hands the candles the light of rest on every marked moment: no face in front is given zero', () => {
    for (const { what, k } of marked()) {
      const faces = handed(k).faces
      for (const i of front) expect(faces[i], `the light of face ${i}, ${what}`).toBeGreaterThan(0)
      expect(faces, what).toEqual(candlesAt(k, REST))
    }
  })

  it('hands a moment with no mark what it handed before: in the air no candle lit and the leaves held, then the time since the landing', () => {
    // By hand. In the air the leaves are held at 0 and no face has light. 0.3 s after the landing the leaves have run 0.3 s
    // and the three faces in front have caught, the four behind not yet.
    const [air, landing, after] = byHand(false).map(({ k }) => handed(k))
    expect(air).toEqual({ leaves: 0, faces: [0, 0, 0, 0, 0, 0, 0] })
    expect(landing).toEqual({ leaves: 0, faces: [0, 0, 0, 0, 0, 0, 0] })
    expect(after!.leaves).toBe(0.3)
    expect(after!.faces.map((light) => light > 0)).toEqual([true, true, true, false, false, false, false])

    // A shake that gives up, before it does, and a usual shake from summer into fall to five seconds after its landing: the
    // leaves get the seconds the base commit read, the candles what the base lights for those seconds.
    const { before } = heldVisit('fall')
    const visit = new Visit('summer')
    visit.run(1)
    expect(visit.s.shake()).toBe('fall')
    visit.land()
    visit.run(5)
    const plain: Sample[] = [
      ...byHand(false),
      ...before.map((step) => ({ what: `the visit that gives up, before it does, at ${step.clock} s`, k: kitMoment(step.moment) })),
      ...visit.steps.flatMap((step) => {
        const k = kitMomentOf(step.moment, 'fall')
        return k ? [{ what: `a shake from summer into fall at ${step.clock} s`, k }] : []
      }),
    ]
    let inAir = 0
    let skitter = 0
    for (const { what, k } of plain) {
      expect(k.kept, what).toBe(false)
      const seconds = secondsBefore(k)
      const candles = candlesAt(k, seconds)
      const got = handed(k)
      expect(got.leaves, `the leaves' time, ${what}`).toBe(seconds)
      expect(got.faces, what).toEqual(candles)
      if (k.beat !== null && seconds === 0) {
        inAir++
        expect(got.faces, what).toEqual([0, 0, 0, 0, 0, 0, 0])
      }
      if (k.beat === null && seconds < 1) skitter++
    }
    expect(inAir).toBeGreaterThan(20)
    expect(skitter).toBeGreaterThan(20)
  })
})
