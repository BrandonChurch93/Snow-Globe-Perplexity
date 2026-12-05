import { describe, expect, it } from 'vitest'
import { MARGIN } from '../src/loader/look'
import { baseOf, CLEAR, judge, moved, NAMED, sweepWindows } from '../tools/loaderfit.mjs'

/**
 * The tool that measures the pre-loader's fit in a real browser on the built page (tools/loaderfit.mjs, Order 694).
 * What it counts is held here on pictures and boxes made by hand, so that a count of 0 on the built page is a count
 * and no blind spot: a box on the base is counted, a base is found where a picture has one, and none where it has none.
 */

interface Box {
  word: string
  text: string
  x: number
  y: number
  r: number
  b: number
  px: number
  iy: number
  ib: number
}
const box = (word: string, x: number, y: number, r: number, b: number, px = 16): Box => ({ word, text: word, x, y, r, b, px, iy: y + 2, ib: b - 2 })
/** A window of 400 by 400 with the arc about (200, 150), 100 px in radius. */
const info = (boxes: Box[], gone: string[] = []): { w: number; h: number; arc: { x: number; y: number; r: number; line: number }; boxes: Box[]; gone: string[]; again: boolean } => ({ w: 400, h: 400, arc: { x: 200, y: 150, r: 100, line: 98 }, boxes, gone, again: false })
const BASE = { left: 120, top: 240, right: 280, bottom: 300 }

/** A picture from the arc's middle down, 3 bytes a pixel: a cool room, and rows that are gold where `gold` says so. */
function picture(width: number, height: number, gold: (x: number, y: number) => boolean): Uint8Array {
  const rgb = new Uint8Array(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3
      const [r, g, b] = gold(x, y) ? [190, 140, 70] : [40, 44, 60]
      rgb[i] = r!
      rgb[i + 1] = g!
      rgb[i + 2] = b!
    }
  }
  return rgb
}

describe('the measure of the loader’s fit (tools/loaderfit.mjs)', () => {
  it('keeps the margin the sheet keeps', () => {
    expect(CLEAR.px).toBe(MARGIN.px)
    // The tool reckons from the arc's radius, the sheet from the glass's: the arc's is 1.06 of the glass's.
    expect(CLEAR.ofArc * 1.06).toBeCloseTo(MARGIN.ofGlass, 12)
  })

  it('sweeps at least 150 windows from 320 to 2560 px wide and from 9 to 21 up to 21 to 9, with every window the order names', () => {
    const key = (size: number[]): string => `${size[0]}x${size[1]}`
    const windows: number[][] = sweepWindows()
    expect(windows.length).toBeGreaterThanOrEqual(150)
    expect(new Set(windows.map(key)).size).toBe(windows.length)
    const widths = windows.map((size) => size[0]!)
    expect(Math.min(...widths)).toBe(320)
    expect(Math.max(...widths)).toBe(2560)
    const shapes = windows.map((size) => size[0]! / size[1]!)
    expect(Math.min(...shapes)).toBeLessThanOrEqual(9 / 21 + 0.002)
    expect(Math.max(...shapes)).toBeGreaterThanOrEqual(21 / 9 - 0.002)
    const named = '1280x720 1920x1080 1024x768 768x1024 390x844 667x375 1080x1920 562x375 563x375 375x375 480x270 320x180 1280x900 320x568 568x320 740x360 820x1180 1180x820'.split(' ')
    expect((NAMED as number[][]).map(key)).toEqual(named)
    for (const size of named) expect(windows.map(key), size).toContain(size)
    // The real phones and tablets between them, where a first plan clipped a line.
    for (const size of ['540x960', '600x1024', '800x1280', '320x320']) expect(windows.map(key), size).toContain(size)
  })

  it('finds the base in a picture by its two gold rims: where it begins, where it ends, and how wide it is', () => {
    // The arc's middle is the picture's first row; its radius is 100. An upper rim on rows 100 to 108, a lower rim on
    // rows 140 to 152, a little gold of the carving between them.
    const rims = (x: number, y: number): boolean => (y >= 100 && y <= 108 && x >= 130 && x <= 270) || (y >= 140 && y <= 152 && x >= 110 && x <= 290) || (y > 108 && y < 140 && x % 10 === 0 && x > 150 && x < 250)
    expect(baseOf(picture(400, 300, rims), 400, 300, 200, 100)).toEqual({ left: 110, top: 100, right: 291, bottom: 153 })
    // A cord in shade across the lower rim, and snow on its right end: the base ends where it ended, and is as wide.
    const worn = (x: number, y: number): boolean => rims(x, y) && !(y >= 145 && y <= 146) && !(y >= 140 && x > 270)
    expect(baseOf(picture(400, 300, worn), 400, 300, 200, 100)).toEqual({ left: 110, top: 100, right: 291, bottom: 153 })
    // A base with one rim begins at that rim.
    const one = (x: number, y: number): boolean => y >= 140 && y <= 152 && x >= 110 && x <= 290
    expect(baseOf(picture(400, 300, one), 400, 300, 200, 100)).toEqual({ left: 110, top: 140, right: 291, bottom: 153 })
    // The base is where the picture has it, not where a number says: moved down by 30 rows, it is found 30 rows lower.
    const lower = (x: number, y: number): boolean => rims(x, y - 30)
    expect(baseOf(picture(400, 300, lower), 400, 300, 200, 100)).toEqual({ left: 110, top: 130, right: 291, bottom: 183 })
  })

  it('finds no base where the picture has none, and a window without a base is no window that holds', () => {
    expect(baseOf(picture(400, 300, () => false), 400, 300, 200, 100)).toBeNull()
    // Gold on a tenth of a row is no rim.
    expect(baseOf(picture(400, 300, (x, y) => y === 150 && x > 190 && x < 206), 400, 300, 200, 100)).toBeNull()
  })

  it('counts a text box on the glass, on the base, and between the two as one that meets the globe', () => {
    const clear = judge(info([box('thanks', 100, 310, 300, 330)]), BASE)
    expect([clear.meet, clear.near, clear.clip, clear.over]).toEqual([0, 0, 0, 0])
    expect(clear.margin).toBe(8)
    expect(clear.clear).toBe(10)
    expect(judge(info([box('num', 190, 60, 210, 70)]), BASE).meet).toBe(1)
    expect(judge(info([box('num', 150, 260, 250, 280)]), BASE).meet).toBe(1)
    // Under the glass's lowest row and over the base's first: between the icicles. The picture's upper rim does not
    // decide it.
    expect(judge(info([box('step', 180, 252, 220, 262)]), BASE).meet).toBe(1)
    // The arc's light at its end is part of the arc: a box that only touches the disc from outside is near, not on it.
    const beside = judge(info([box('head', 20, 140, 96, 160)]), BASE)
    expect([beside.meet, beside.near]).toEqual([0, 1])
    expect(beside.clear).toBe(4)
  })

  it('counts a box nearer than the margin, a box cut by the window, and letters that lie on each other', () => {
    const near = judge(info([box('thanks', 100, 304, 300, 320)]), BASE)
    expect([near.meet, near.near]).toEqual([0, 1])
    expect(judge(info([box('thanks', 100, 308, 300, 324)]), BASE).near).toBe(0)
    // The margin grows with the glass: 3 hundredths of the glass's radius where that is more than 8 px.
    const large = { ...info([box('thanks', 900, 1210, 1100, 1230)]), w: 2000, h: 2000, arc: { x: 1000, y: 600, r: 530, line: 520 } }
    expect(judge(large, { left: 700, top: 1000, right: 1300, bottom: 1200 }).margin).toBe(15)
    expect(judge(large, { left: 700, top: 1000, right: 1300, bottom: 1200 }).near).toBe(1)
    for (const cut of [box('body', -1, 320, 100, 340), box('body', 320, 320, 401, 340), box('body', 10, 390, 100, 401), box('body', 10, -1, 60, 12)]) expect(judge(info([cut]), null).clip).toBe(1)
    expect(judge(info([box('body', 0, 320, 400, 400)]), null).clip).toBe(0)
    // Letters on letters: the lines' boxes lie 8 px on each other, their letters 4 px.
    const two = judge(info([box('step', 100, 310, 300, 330), box('again', 100, 322, 300, 342)]), BASE)
    expect(two.over).toBe(1)
    expect(two.pairs).toEqual(['step | again'])
    // Line boxes may lie on each other where their letters do not: a line's box is higher than its letters.
    expect(judge(info([box('step', 100, 310, 300, 330), box('again', 100, 327, 300, 347)]), BASE).over).toBe(0)
  })

  it('tells the smallest letter, the lines of the step, and the words that gave way', () => {
    const got = judge(info([box('num', 100, 310, 200, 340, 40), box('step', 100, 342, 300, 358, 12), box('step', 100, 360, 300, 376, 12)], ['body']), BASE)
    expect(got.least).toBe(12)
    expect(got.lines).toBe(2)
    expect(got.gone).toEqual(['body'])
  })

  it('measures by how much the coming of the second load’s line moves any other word', () => {
    const first = info([box('step', 100, 310, 300, 330), box('thanks', 100, 350, 300, 370)])
    const same = info([box('step', 100, 310, 300, 330), box('again', 100, 330, 300, 346), box('thanks', 100, 350, 300, 370)])
    expect(moved(first, same)).toBe(0)
    const pushed = info([box('step', 100, 310, 300, 330), box('again', 100, 330, 300, 346), box('thanks', 100, 357.77, 300, 377.77)])
    expect(moved(first, pushed)).toBe(7.77)
    // A word that broke into one more line is a word that moved.
    const broken = info([box('step', 100, 310, 300, 330), box('thanks', 100, 350, 300, 370), box('thanks', 100, 370, 300, 390)])
    expect(moved(first, broken)).toBe(Infinity)
  })
})
