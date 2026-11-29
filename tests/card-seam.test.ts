import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { SEAM_STEP, seamStep } from '../tools/lib/seam.mjs'

// Order 355, addition S2. G14 drew its frame one past the last at frame 0's own time, so it held nothing but that a frame
// is drawn the same twice. Now the loop is handed the frame's own time, and the readers of that time must bring it round.
// A second line holds the step across the seam against the steps beside it, in the whole frame and cell by cell.

const root = path.resolve(__dirname, '..')
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')

describe("the loop is handed a frame's own time (order 355, S2)", () => {
  const capture = read('src/capture/showcase.ts')
  const body = capture.slice(capture.indexOf('async renderLoopFrame(i, t) {'), capture.indexOf('dev: {'))

  it('the time of the picture is the index over the frames a second, not wrapped', () => {
    expect(body).toContain('await picture(around, i / fpsFilm, shutter, loopPose, f.samples, 100000 + w, f.travel)')
    expect(body).not.toContain('picture(around, w / fpsFilm')
  })

  it('what is counted by the frame comes round: the salt and the count of samples go by the wrapped index', () => {
    expect(body).toContain('const w = wrapFrame(i)')
    expect(body).toContain('100000 + w')
    expect(body).toContain('const f = shot(t, w / fpsFilm, loopGlobe, loopPose)')
    // The page says the same count of samples for the frame when it is asked.
    expect(capture).toContain('shutterTravelPx(wrapFrame(i) / fpsFilm, shutter, loopGlobe, loopPose, format.width, format.height)')
  })

  it('G14 draws the four frames beside the seam at the pace of the card and holds both lines', () => {
    const checks = read('tools/lib/checks.mjs')
    const g14 = checks.slice(checks.indexOf('checks.G14 = {'), checks.indexOf('checks.G15 = {'))
    expect(g14).toContain('const step = cfg.film.fps / cfg.deliver.cardLoop.fps')
    expect(g14).toContain('[0, n, n - 2 * step, n - step, step]')
    expect(g14).toContain('compareFiles(file(0), file(n))')
    expect(g14).toContain('seamStep([')
    expect(g14).toMatch(/pass: d\.identical && seam\.pass\b/)
  })
})

describe("the seam's step, cell by cell (order 355, S2)", () => {
  const W = SEAM_STEP.columns * 10
  const H = SEAM_STEP.rows * 10
  type Cell = { col: number; row: number; level: number; pixels?: number }
  /** A picture of one grey level; in a cell (10 by 10 pixels) the first `pixels` pixels, all 100 when not said, have another. */
  const picture = (level: number, cells: Cell[] = []): { width: number; height: number; data: Uint8Array } => {
    const data = new Uint8Array(W * H * 4).fill(level)
    for (const c of cells) {
      for (let k = 0; k < (c.pixels ?? 100); k++) {
        const x = c.col * 10 + (k % 10)
        const y = c.row * 10 + Math.floor(k / 10)
        data.fill(c.level, (y * W + x) * 4, (y * W + x) * 4 + 3)
      }
    }
    return { width: W, height: H, data }
  }

  it('the grid, the factor and the floor are the ones measured', () => {
    expect(SEAM_STEP).toEqual({ columns: 32, rows: 18, times: 1.3, floor: 1.2 })
  })

  it('passes a loop that steps across its seam as it steps beside it', () => {
    const r = seamStep([picture(100), picture(104), picture(108), picture(112)])
    expect(r.pass).toBe(true)
    expect(r.cells).toBe(SEAM_STEP.columns * SEAM_STEP.rows)
    expect(r.whole).toMatchObject({ before: 4, seam: 4, after: 4, ratio: 1 })
    expect(r.over).toBe(0)
    expect(r.line).toContain('the largest ratio is 1.000')
  })

  it('fails a loop that jumps in one cell only, and names that cell in pixels with its three numbers', () => {
    // Every cell steps by 4 levels a frame; one cell steps by 4, then by 40 across the seam, then by 4.
    const r = seamStep([picture(100), picture(104), picture(108, [{ col: 5, row: 3, level: 144 }]), picture(112, [{ col: 5, row: 3, level: 148 }])])
    expect(r.pass).toBe(false)
    expect(r.over).toBe(1)
    expect(r.worst).toMatchObject({ x0: 50, y0: 30, x1: 60, y1: 40, before: 4, seam: 40, after: 4, ratio: 10 })
    // The whole frame hardly shows it: that is why the cells are held one by one.
    expect(r.whole.ratio).toBeLessThan(1.02)
    expect(r.line).toContain('in 1 of 576 cells:')
    expect(r.line).toContain('the worst cell is x 50 to 60, y 30 to 40, 40.000 across the seam beside 4.000 before and 4.000 after, 10.000 times')
    expect(r.line).not.toContain('and in the whole frame')
  })

  it('holds the whole frame too', () => {
    const r = seamStep([picture(100), picture(102), picture(122), picture(124)])
    expect(r.pass).toBe(false)
    expect(r.whole).toMatchObject({ before: 2, seam: 20, after: 2, ratio: 10 })
    expect(r.line).toContain('cells and in the whole frame:')
    expect(r.line).toContain('the whole frame steps 20.000 across the seam beside 2.000 before and 2.000 after')
  })

  it('the larger of the two steps beside the seam counts, not their mean and not the smaller', () => {
    // 2 before, 6 across, 5 after: 1.2 times the larger. 2 before, 8 across, 5 after: 1.6 times.
    expect(seamStep([picture(100), picture(102), picture(108), picture(113)]).pass).toBe(true)
    const r = seamStep([picture(100), picture(102), picture(110), picture(115)])
    expect(r.pass).toBe(false)
    expect(r.whole.ratio).toBeCloseTo(1.6, 12)
  })

  it('where almost nothing moves a small step is no jump: a step beside the seam counts as the floor at least', () => {
    // One cell is still on both sides of the seam and steps across it by two levels in some of its 100 pixels.
    const most = Math.round((SEAM_STEP.floor * SEAM_STEP.times * 100) / 2)
    expect(most).toBeLessThan(95)
    const quiet = (pixels: number) => seamStep([picture(100), picture(100), picture(100, [{ col: 0, row: 0, level: 102, pixels }]), picture(100, [{ col: 0, row: 0, level: 102, pixels }])])
    const under = quiet(most - 5)
    expect(under.pass).toBe(true)
    expect(under.worst).toMatchObject({ x0: 0, y0: 0, x1: 10, y1: 10, before: 0, after: 0 })
    expect(under.worst.seam).toBeCloseTo((2 * (most - 5)) / 100, 12)
    const over = quiet(most + 5)
    expect(over.pass).toBe(false)
    expect(over.over).toBe(1)
    expect(over.worst).toMatchObject({ x0: 0, y0: 0, before: 0, after: 0 })
    // A loop that does not move at all passes.
    expect(seamStep([picture(7), picture(7), picture(7), picture(7)]).pass).toBe(true)
  })

  it('cuts a frame of any size into the same count of cells', () => {
    const odd = (level: number) => ({ width: 100, height: 55, data: new Uint8Array(100 * 55 * 4).fill(level) })
    const r = seamStep([odd(1), odd(2), odd(3), odd(4)])
    expect(r.cells).toBe(SEAM_STEP.columns * SEAM_STEP.rows)
    expect(r.pass).toBe(true)
  })

  it('takes four pictures of one size and nothing else', () => {
    expect(() => seamStep([picture(1), picture(1), picture(1)])).toThrow(/four pictures/)
    expect(() => seamStep([picture(1), picture(1), picture(1), { width: 4, height: 4, data: new Uint8Array(64) }])).toThrow(/one size/)
  })
})

// Order 355, addition S8 c. What the rule of the cells is: a check at draft that holds the mended seam from coming back.
// It proves neither that every reader of the time closes nor every seam an eye can see. The second reader of the mend
// MEASURED where it is wrong both ways; the two kinds are held here on made pictures of the gate's own size, where a
// cell is 60 by 60 pixels.
describe('what the rule of the cells does not catch (order 355, S8 c)', () => {
  const W = 1920
  const H = 1080
  type Patch = { x: number; y: number; w: number; h: number }
  /** A black picture in hd with white patches. */
  const black = (patches: Patch[] = []): { width: number; height: number; data: Uint8Array } => {
    const data = new Uint8Array(W * H * 4)
    for (const p of patches) for (let y = p.y; y < p.y + p.h; y++) data.fill(255, (y * W + p.x) * 4, (y * W + p.x + p.w) * 4)
    return { width: W, height: H, data }
  }
  /** A picture of one grey level in hd. */
  const grey = (level: number) => ({ width: W, height: H, data: new Uint8Array(W * H * 4).fill(level) })
  const still = black()

  it('a patch that appears at the seam inside one quiet cell fails', () => {
    // 6 by 6 white pixels in a cell of 60 by 60: 36 * 765 / 10800 = 2.55 across the seam, beside the floor of 1.2.
    const patch = black([{ x: 627, y: 987, w: 6, h: 6 }])
    const r = seamStep([still, still, patch, patch])
    expect(r.pass).toBe(false)
    expect(r.over).toBe(1)
    expect(r.worst).toMatchObject({ x0: 600, y0: 960, x1: 660, y1: 1020, before: 0, after: 0 })
    expect(r.worst.ratio).toBeCloseTo(2.125, 12)
  })

  it('the same patch split over the border of two cells passes: each cell holds half of it', () => {
    // The border of two cells lies at x 660. Three columns of the patch fall on each side: 18 * 765 / 10800 = 1.275.
    const split = black([{ x: 657, y: 987, w: 6, h: 6 }])
    const r = seamStep([still, still, split, split])
    expect(r.pass).toBe(true)
    expect(r.over).toBe(0)
    expect(r.worst.seam).toBeCloseTo(1.275, 12)
    expect(r.worst.ratio).toBeCloseTo(1.0625, 12)
    // Over the corner of four cells a larger patch passes too: 8 by 8, 16 pixels in each cell, 16 * 765 / 10800 = 1.133.
    const corner = black([{ x: 656, y: 956, w: 8, h: 8 }])
    const c = seamStep([still, still, corner, corner])
    expect(c.pass).toBe(true)
    expect(c.worst.ratio).toBeCloseTo(1.1333333333333333 / 1.2, 12)
  })

  it('an ordinary smooth ramp that steps 2, 3 and 2 fails, where no eye sees a seam', () => {
    const r = seamStep([grey(100), grey(102), grey(105), grey(107)])
    expect(r.pass).toBe(false)
    expect(r.over).toBe(SEAM_STEP.columns * SEAM_STEP.rows)
    expect(r.whole).toMatchObject({ before: 2, seam: 3, after: 2 })
    expect(r.whole.ratio).toBeCloseTo(1.5, 12)
    expect(r.line).toContain('cells and in the whole frame:')
  })
})
