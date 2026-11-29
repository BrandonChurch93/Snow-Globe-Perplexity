import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { config } from '../src/config'
import { eventAt, globePoseAt, stateSeconds, stillTimeline } from '../src/film/timeline'
import { VEIL_LOOK } from '../src/core/chunks/veil'
import { Liquid, LIQUID_LENGTH, LIQUID_ROLL, LIQUID_SWIRL, LIQUID_TURBULENCE } from '../src/globe/liquid'
import { ParticleEngine } from '../src/particles/engine/engine'
import { LoopPaths, loopTimeline } from '../src/particles/engine/loop'

// Order 355, addition S4. Between the card's frames 192 and 193 a soft pink cloud in spring's glass went out in one frame.
// The liquid's swirl is an angle, kept within one turn: past a whole turn it begins again from nothing, which is nothing to
// see. The loop brings all the liquid does to nothing before its end by a window, and it brought the swirl there as a plain
// number. Where the swirl passed a whole turn while the window was under 1 (0.87 at that step), the turn taken off was 0.87
// of a turn, and the mist that is drawn by the angle jumped round by the rest: 0.83 of a radian in that step, 0.84 from the
// card's frame 192 to its frame 193. Now the swirl is brought to the whole turns it has still to pass.

const HZ = config.sim.stepHz
const DT = 1 / HZ
const SECONDS = config.deliver.cardLoop.seconds
const STEPS = Math.round(SECONDS * HZ)
const TAU = Math.PI * 2
const SEASON = config.deliver.cardLoop.season
/** Sim steps from one frame of the card to the next. */
const PER_FRAME = HZ / config.deliver.cardLoop.fps
const root = path.resolve(__dirname, '..')

/** The change of an angle the short way round. */
const short = (d: number): number => d - TAU * Math.round(d / TAU)

/** The liquid's own state at every step of the loop, stepped as the loop steps it (src/particles/engine/loop.ts). */
const own: Float64Array[] = []
/** What the loop hands on at every step. */
const drawn: Float64Array[] = []
/** The window at every step, read off the turbulence the loop hands on; 1 where the liquid has none. */
const windowAt: number[] = []
/** How many whole turns the liquid's swirl has still to pass after each step. */
const ahead: number[] = []
/** The steps on which the liquid's swirl has just passed a whole turn. */
const turns: number[] = []

beforeAll(() => {
  const rest = new ParticleEngine({ season: SEASON, fraction: 0.04 })
  rest.reset(SEASON)
  rest.advanceTo(Math.round(stateSeconds('rest') * HZ), stillTimeline(SEASON))
  const loop = new LoopPaths(rest)
  const tl = loopTimeline(SEASON)
  const model = new Liquid()
  for (let j = 0; j <= STEPS; j++) {
    const t = j * DT
    own.push(model.state.slice())
    loop.setTime(t)
    drawn.push(loop.liquid.slice())
    const before = model.state[LIQUID_SWIRL]!
    model.step(globePoseAt(tl, t - DT), globePoseAt(tl, t), globePoseAt(tl, t + DT), t, eventAt(tl, t)?.beat ?? null)
    if (model.state[LIQUID_SWIRL]! < before && model.state[LIQUID_ROLL]! > 0) turns.push(j + 1)
  }
  for (let j = 0; j <= STEPS; j++) {
    const turbulence = own[j]![LIQUID_TURBULENCE]!
    windowAt.push(turbulence > 0 ? drawn[j]![LIQUID_TURBULENCE]! / turbulence : 1)
    ahead.push(turns.filter((at) => at > j).length)
  }
}, 120_000)

describe("the loop brings the liquid's swirl to a whole turn, not to a part of one (order 355, S4)", () => {
  it('the case is there: the swirl passes a whole turn while the window falls, between the frames 192 and 193', () => {
    const falling = turns.filter((at) => windowAt[at]! < 1 && windowAt[at]! > 0)
    expect(falling.length).toBeGreaterThan(0)
    const last = turns[turns.length - 1]!
    expect(falling).toContain(last)
    expect(Math.floor((last - 1) / PER_FRAME)).toBe(192)
    expect(windowAt[last]!).toBeGreaterThan(0.8)
    expect(windowAt[last]!).toBeLessThan(0.9)
    // The window is whole at the start, nothing at the end, and the liquid has stopped rolling by then.
    expect(windowAt[0]).toBe(1)
    expect(drawn[STEPS]![LIQUID_SWIRL]).toBe(0)
    expect(own[STEPS]![LIQUID_ROLL]).toBe(0)
  })

  it('from step to step the swirl handed on turns no further than the liquid turns, the short way round', () => {
    let worst = 0
    for (let j = 0; j < STEPS; j++) {
      const handed = Math.abs(short(drawn[j + 1]![LIQUID_SWIRL]! - drawn[j]![LIQUID_SWIRL]!))
      const liquid = Math.abs(short(own[j + 1]![LIQUID_SWIRL]! - own[j]![LIQUID_SWIRL]!))
      // The window's own fall adds a little to a step, under a hundredth of a turn.
      expect(handed, `step ${j} to ${j + 1}`).toBeLessThan(liquid + TAU / 100)
      worst = Math.max(worst, handed - liquid)
    }
    expect(worst).toBeLessThan(0.03)
  })

  it("between the card's frames 192 and 193 the swirl turns as far as it does beside them", () => {
    const at = (frame: number): number => drawn[frame * PER_FRAME]![LIQUID_SWIRL]!
    const turn = (frame: number): number => short(at(frame + 1) - at(frame))
    // Read on 774c36f1, before the mend: 5.4786 at frame 192 and 0.0391 at frame 193, which is 0.84 of a radian the short way.
    expect(Math.abs(turn(192))).toBeLessThan(0.1)
    expect(turn(192)).toBeGreaterThan(Math.min(turn(191), turn(193)) - 0.01)
    expect(turn(192)).toBeLessThan(Math.max(turn(191), turn(193)) + 0.01)
    for (let frame = 180; frame < 230; frame++) expect(Math.abs(turn(frame)), `frame ${frame}`).toBeLessThan(0.14)
  })

  it('the law: the window times the swirl, and for each whole turn still to pass the share of a turn the window took off', () => {
    for (let j = 0; j <= STEPS; j++) {
      const w = windowAt[j]!
      expect(drawn[j]![LIQUID_SWIRL]!, `step ${j}`).toBeCloseTo(w * own[j]![LIQUID_SWIRL]! + TAU * ahead[j]! * (1 - w), 9)
    }
  })

  it('nothing else moved: past its last turn and wherever the window is whole the swirl is the window times the swirl, and every other value of the liquid is as it was', () => {
    const last = turns[turns.length - 1]!
    /** The first step on which the window has begun to fall. */
    const first = windowAt.findIndex((w) => w < 1 - 1e-9)
    for (let j = 0; j <= STEPS; j++) {
      const w = windowAt[j]!
      if (j < first || j >= last) expect(drawn[j]![LIQUID_SWIRL]!, `step ${j}`).toBeCloseTo(w * own[j]![LIQUID_SWIRL]!, 12)
      for (let c = 0; c < LIQUID_LENGTH; c++) if (c !== LIQUID_SWIRL) expect(Math.abs(drawn[j]![c]! - w * own[j]![c]!), `step ${j}, value ${c}`).toBeLessThanOrEqual(1e-9 * Math.max(1, Math.abs(own[j]![c]!)))
    }
    // What changed lies between the first step of the window's fall and the swirl's last turn: the card's frames 182 to 192.
    expect(Math.ceil(first / PER_FRAME)).toBe(182)
    expect(Math.floor((last - 1) / PER_FRAME)).toBe(192)
  })

  it("who draws by it takes it as an angle: spring's mist turns its place by the cosine and the sine of it", () => {
    const veil = fs.readFileSync(path.join(root, 'src/seasons/spring/veil.ts'), 'utf8')
    expect(veil).toContain('stormUniforms.uStorm.value.set(air.thick, moment.frame.liquid[LIQUID_SWIRL] ?? 0,')
    expect(veil).toContain('float cs = cos(uStorm.y);')
    expect(veil).toContain('float sn = sin(uStorm.y);')
    const liquid = fs.readFileSync(path.join(root, 'src/globe/liquid.ts'), 'utf8')
    expect(liquid).toContain('if (swirl >= TAU) swirl -= TAU')
  })

  it('the other reader takes it as an angle too: the shared veil reads it as a share of a turn, times whole counts, in a noise that repeats', () => {
    const shared = fs.readFileSync(path.join(root, 'src/core/chunks/veil.ts'), 'utf8')
    expect(shared).toContain('const pa = f.liquid[LIQUID_SWIRL] ?? 0')
    expect(shared).toContain('u.uVeilDrift.value.y = pa / TAU')
    expect(shared).toContain('u.uVeilFlow.value.set((pa / TAU) * L.arcTurns,')
    expect(shared).toContain('t.wrapR = THREE.RepeatWrapping')
    const L = VEIL_LOOK
    for (const count of [L.arcTurns, L.fibreTurns, L.fibreFineLong, L.lieTurns, L.lieFineLong, L.milkTurns, L.milkFineLong]) expect(Number.isInteger(count), `${count}`).toBe(true)
  })
})
