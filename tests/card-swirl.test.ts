import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { config } from '../src/config'
import { eventAt, globePoseAt, stateSeconds, stillTimeline } from '../src/film/timeline'
import { VEIL_LOOK } from '../src/core/chunks/veil'
import { Liquid, LIQUID_LENGTH, LIQUID_PHASE, LIQUID_PHASE_B, LIQUID_ROLL, LIQUID_SWIRL, LIQUID_TURBULENCE } from '../src/globe/liquid'
import { ParticleEngine } from '../src/particles/engine/engine'
import { LIQUID_ANGLES, LoopPaths, loopTimeline } from '../src/particles/engine/loop'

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
/** The loop itself, for what it hands on between two steps. */
let loop: LoopPaths

beforeAll(() => {
  const rest = new ParticleEngine({ season: SEASON, fraction: 0.04 })
  rest.reset(SEASON)
  rest.advanceTo(Math.round(stateSeconds('rest') * HZ), stillTimeline(SEASON))
  loop = new LoopPaths(rest)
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

// Order 355, addition S4b. The loop keeps what the liquid does step by step and lays a moment between two steps as a plain
// number between the two. The swirl is an angle kept within one turn, so of two neighbouring steps one may lie just before a
// whole turn and the other just past it. Laid as a plain number the angle then ran back through the whole turn, and a sample
// of a frame that fell between the two was drawn with the mist turned by up to half a turn. A frame's shutter is open for
// two steps of its eight, and four whole turns lie inside it: in the card's frames 82, 97, 112 and 129 half the samples
// were so drawn. Now the swirl is laid the shortest way round.

/** Steps the shutter of a frame is open for. */
const SHUTTER = (config.film.shutterDegrees / 360 / config.film.fps) * HZ
/** The parts of the way from one step to the next that are tried. */
const PARTS = [0.05, 0.25, 0.5, 0.75, 0.95]
/** The steps `j` whose swirl and the next step's lie on two sides of a whole turn, as the loop hands them on. */
const across = (): number[] => {
  const list: number[] = []
  for (let j = 0; j < STEPS; j++) if (Math.abs(drawn[j + 1]![LIQUID_SWIRL]! - drawn[j]![LIQUID_SWIRL]!) > Math.PI) list.push(j)
  return list
}
/** What the loop hands on at the part `m` of the way from step `j` to the next. */
const between = (j: number, m: number): Float64Array => {
  loop.setTime((j + m) * DT)
  return loop.liquid.slice()
}

describe('between two steps the loop lays the swirl the shortest way round (order 355, S4b)', () => {
  it("the case is there: whole turns of the swirl lie inside the shutter of the card's frames 82, 97, 112 and 129", () => {
    expect(SHUTTER).toBe(2)
    const inShutter = across().filter((j) => j % PER_FRAME < SHUTTER)
    expect(inShutter.map((j) => Math.floor(j / PER_FRAME))).toEqual([82, 97, 112, 129])
    // Every whole turn the liquid passes is one of them, and so is the step on which the liquid begins to roll.
    for (const at of turns) expect(across()).toContain(at - 1)
    expect(across().length).toBe(turns.length + 1)
  })

  it('across a whole turn the swirl lies between its two steps the short way round, and within one turn', () => {
    for (const j of across()) {
      const a = drawn[j]![LIQUID_SWIRL]!
      const turn = short(drawn[j + 1]![LIQUID_SWIRL]! - a)
      for (const m of PARTS) {
        const got = between(j, m)[LIQUID_SWIRL]!
        expect(got, `step ${j} and ${m}`).toBeGreaterThanOrEqual(0)
        expect(got, `step ${j} and ${m}`).toBeLessThan(TAU)
        expect(Math.abs(short(got - (a + turn * m))), `step ${j} and ${m}`).toBeLessThan(1e-9)
      }
    }
  })

  it('at no moment between two steps does the swirl stand further from either than the two stand from each other', () => {
    for (let j = 0; j < STEPS; j++) {
      const a = drawn[j]![LIQUID_SWIRL]!
      const b = drawn[j + 1]![LIQUID_SWIRL]!
      const apart = Math.abs(short(b - a))
      const got = between(j, 0.5)[LIQUID_SWIRL]!
      expect(Math.abs(short(got - a)), `step ${j}`).toBeLessThanOrEqual(apart + 1e-9)
      expect(Math.abs(short(got - b)), `step ${j}`).toBeLessThanOrEqual(apart + 1e-9)
    }
  })

  it("in the shutter of the card's frames 82, 97, 112 and 129 the swirl turns on evenly, as it does in the frames beside them", () => {
    for (const frame of [81, 82, 83, 96, 97, 98, 111, 112, 113, 128, 129, 130]) {
      const first = frame * PER_FRAME
      const open = drawn[first]![LIQUID_SWIRL]!
      const whole = short(drawn[first + SHUTTER]![LIQUID_SWIRL]! - open)
      expect(whole, `frame ${frame}`).toBeGreaterThan(0)
      for (let k = 0; k <= 24; k++) {
        const share = k / 24
        loop.setTime((first + share * SHUTTER) * DT)
        const turned = short(loop.liquid[LIQUID_SWIRL]! - open)
        // The liquid's pace changes little within two steps, so the angle is near the share of the whole turn of the shutter.
        expect(Math.abs(turned - whole * share), `frame ${frame}, share ${share.toFixed(3)}`).toBeLessThan(0.002)
      }
    }
  })

  it('nothing else moved: where no whole turn of an angle lies between two steps every value is the plain number between them, bit for bit, and a value that is no angle is so everywhere', () => {
    /** The steps as the loop keeps them. */
    const kept = (loop as unknown as { trace: Float64Array }).trace
    const turnsAt = new Set(across())
    for (let j = 0; j < STEPS; j++) {
      for (const m of turnsAt.has(j) ? PARTS : [0.5]) {
        const got = between(j, m)
        // The loop finds the step and the part of the way from the time it is given; both are taken as it takes them.
        const f = (j + m) * DT * HZ
        const step = Math.floor(f)
        const part = f - step
        expect(step, `step ${j} and ${m}`).toBe(j)
        for (let c = 0; c < LIQUID_LENGTH; c++) {
          const a = kept[step * LIQUID_LENGTH + c]!
          const b = kept[(step + 1) * LIQUID_LENGTH + c]!
          // Since S4c the two phases of the eddies are laid as the swirl is: an angle across a whole turn is not the plain number.
          if (LIQUID_ANGLES.includes(c) && Math.abs(b - a) > Math.PI) continue
          expect(got[c], `step ${j} and ${m}, value ${c}`).toBe(a + (b - a) * part)
        }
      }
    }
    // The swirl is laid another way between nine pairs of steps of the 1,920 and nowhere else.
    let other = 0
    for (let j = 0; j < STEPS; j++) if (Math.abs(kept[(j + 1) * LIQUID_LENGTH + LIQUID_SWIRL]! - kept[j * LIQUID_LENGTH + LIQUID_SWIRL]!) > Math.PI) other++
    expect(other).toBe(turnsAt.size)
    expect(other).toBe(9)
  })
})

// Order 355, addition S4c. The swirl is not the only angle the liquid keeps within one turn: the two phases of its eddies
// are too (src/globe/liquid.ts, LIQUID_PHASE and LIQUID_PHASE_B). In the loop the first of them passes one whole turn,
// between the steps 884 and 885, half way through the card's frame 110, where no shutter of a card frame is open: no frame
// of the card was drawn wrong by it. But the page's player asks the loop at the display's own times (src/app/players.ts),
// and a draw of the page can fall between those two steps: laid as a plain number the phase then ran back through the
// whole turn. So every angle of the liquid is laid the shortest way round, in one form.

describe('between two steps the loop lays every angle of the liquid the shortest way round (order 355, S4c)', () => {
  /** The steps `j` whose value `c` and the next step's lie on two sides of a whole turn, as the loop hands them on. */
  const acrossOf = (c: number): number[] => {
    const list: number[] = []
    for (let j = 0; j < STEPS; j++) if (Math.abs(drawn[j + 1]![c]! - drawn[j]![c]!) > Math.PI) list.push(j)
    return list
  }

  it('the angles are the two phases of the eddies and the swirl: the values the liquid brings back below a whole turn, and no other', () => {
    expect([...LIQUID_ANGLES]).toEqual([LIQUID_PHASE, LIQUID_PHASE_B, LIQUID_SWIRL])
    expect([LIQUID_PHASE, LIQUID_PHASE_B, LIQUID_SWIRL]).toEqual([7, 8, 16])
    const liquid = fs.readFileSync(path.join(root, 'src/globe/liquid.ts'), 'utf8')
    expect(liquid).toContain('L[7] = (L[7]! + turb * PHASE_RATE * DT) % TAU')
    expect(liquid).toContain('L[8] = (L[8]! + turb * PHASE_RATE_B * DT) % TAU')
    expect(liquid).toContain('if (swirl >= TAU) swirl -= TAU')
    expect(liquid).toContain('L[16] = swirl')
    // Nothing else is brought back within a turn where the liquid steps.
    expect(liquid.split('% TAU').length - 1).toBe(2)
    expect(liquid.split('-= TAU').length - 1).toBe(1)
  })

  it('the case is there: the first phase passes one whole turn, between the steps 884 and 885, where no shutter of a card frame is open, and the second passes none', () => {
    expect(acrossOf(LIQUID_PHASE)).toEqual([884])
    expect(acrossOf(LIQUID_PHASE_B)).toEqual([])
    expect(Math.floor(884 / PER_FRAME)).toBe(110)
    // A shutter is open for the first two steps of a frame's eight; this pair begins on the fifth.
    expect(884 % PER_FRAME).toBe(4)
    expect(884 % PER_FRAME).toBeGreaterThanOrEqual(SHUTTER)
  })

  it('between the steps 884 and 885 the first phase lies on the short way round at a quarter, a half and three quarters of the way', () => {
    const a = drawn[884]![LIQUID_PHASE]!
    const b = drawn[885]![LIQUID_PHASE]!
    const turn = short(b - a)
    expect(Math.abs(b - a)).toBeGreaterThan(Math.PI)
    expect(turn).toBeGreaterThan(0)
    expect(turn).toBeLessThan(0.02)
    for (const m of [0.25, 0.5, 0.75]) {
      const got = between(884, m)[LIQUID_PHASE]!
      expect(got, `share ${m}`).toBeGreaterThanOrEqual(0)
      expect(got, `share ${m}`).toBeLessThan(TAU)
      expect(Math.abs(short(got - (a + turn * m))), `share ${m}`).toBeLessThan(1e-9)
      // It stands no further from either step than the two stand from each other. Laid as a plain number it stood a
      // quarter of a turn, half a turn and a quarter of a turn from them.
      expect(Math.abs(short(got - a)), `share ${m}`).toBeLessThanOrEqual(turn + 1e-9)
      expect(Math.abs(short(got - b)), `share ${m}`).toBeLessThanOrEqual(turn + 1e-9)
    }
  })

  it('one form for all of them: a whole turn put between two steps of any angle is laid the short way round, and of no other value', () => {
    const kept = (loop as unknown as { trace: Float64Array }).trace
    // A pair of steps in a still part of the loop, with the shutter of no frame of the card on it.
    const j = 12
    const before = TAU - 0.1
    const after = 0.3
    for (let c = 0; c < LIQUID_LENGTH; c++) {
      const a = kept[j * LIQUID_LENGTH + c]!
      const b = kept[(j + 1) * LIQUID_LENGTH + c]!
      kept[j * LIQUID_LENGTH + c] = before
      kept[(j + 1) * LIQUID_LENGTH + c] = after
      try {
        for (const m of [0.25, 0.5, 0.75]) {
          const got = between(j, m)[c]!
          const f = (j + m) * DT * HZ
          const part = f - Math.floor(f)
          if (LIQUID_ANGLES.includes(c)) {
            // 0.4 of a radian the short way, through the whole turn.
            const want = before + 0.4 * part
            expect(Math.abs(got - (want - TAU * Math.floor(want / TAU))), `value ${c}, share ${m}`).toBeLessThan(1e-12)
          } else {
            expect(got, `value ${c}, share ${m}`).toBe(before + (after - before) * part)
          }
        }
      } finally {
        kept[j * LIQUID_LENGTH + c] = a
        kept[(j + 1) * LIQUID_LENGTH + c] = b
      }
    }
  })

  it('no frame of the card changes: no whole turn of either phase begins on a step with a shutter of the card open, so every sample of every frame at every tier gets the plain number it got', () => {
    for (const c of [LIQUID_PHASE, LIQUID_PHASE_B]) for (const j of acrossOf(c)) expect(j % PER_FRAME, `value ${c}, step ${j}`).toBeGreaterThanOrEqual(SHUTTER)
    // Every sample time of a card frame lies within its shutter: the first two steps of its eight, at any tier. There the
    // phases are the plain number between their two steps, bit for bit.
    const kept = (loop as unknown as { trace: Float64Array }).trace
    for (let frame = 0; frame < STEPS / PER_FRAME; frame++) {
      for (let k = 0; k <= 16; k++) {
        const at = frame * PER_FRAME + (k / 16) * SHUTTER
        loop.setTime(at * DT)
        const f = at * DT * HZ
        const step = Math.floor(f)
        const part = f - step
        for (const c of [LIQUID_PHASE, LIQUID_PHASE_B]) {
          const a = kept[step * LIQUID_LENGTH + c]!
          const b = kept[(step + 1) * LIQUID_LENGTH + c]!
          expect(loop.liquid[c], `frame ${frame}, share ${k / 16}, value ${c}`).toBe(a + (b - a) * part)
        }
      }
    }
  })
})
