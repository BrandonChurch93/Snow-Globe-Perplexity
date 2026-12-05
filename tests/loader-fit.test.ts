import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MARGIN, WORDS } from '../src/loader/look'
import { baseOf, CLEAR, contrastOn, easeOf, failedOf, firstPaint, goingOf, judge, LEAVING, LEAVING_OFF, leavingOf, LOADS, moved, NAMED, NOTICE, NOTICE_FRESH, noticeFaults, seenTogether, sweepWindows, TAB, wordOf } from '../tools/loaderfit.mjs'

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

describe('the tool’s last word (tools/loaderfit.mjs, Order 694)', () => {
  /** A row as the sweep and the stills part make it: the four states of one window, each judged. */
  const row = (boxes: Box[], base: typeof BASE | null = BASE): Record<string, unknown> => {
    const state = judge(info(boxes), base)
    return { w: 400, h: 400, base, foot: 1.5, order: '', moved: 0, first30: state, second30: state, first100: state, second100: state }
  }
  const step = box('step', 100, 342, 300, 358, 12)
  const clear = row([step, box('thanks', 100, 362, 300, 382)])

  it('says that all rows hold where no row counts anything against it', () => {
    expect(failedOf([clear])).toBe(0)
    expect(failedOf([clear, clear, clear])).toBe(0)
    expect(wordOf(0)).toBe('all rows hold')
    expect(wordOf(failedOf([clear]))).toBe('all rows hold')
  })

  it('does not say so where a row counts a meet, a near or a clip, in the stills part as in every other', () => {
    const meets = row([step, box('num', 150, 260, 250, 280)])
    const nears = row([step, box('thanks', 100, 304, 300, 320)])
    const clips = row([step, box('body', 320, 320, 401, 340)])
    for (const [bad, count] of [
      [meets, 'meet'],
      [nears, 'near'],
      [clips, 'clip'],
    ] as const) {
      // The row counts that one thing and nothing else.
      const state = bad.first30 as Record<string, number>
      expect(['meet', 'near', 'clip', 'over'].filter((k) => state[k]! > 0)).toEqual([count])
      expect(failedOf([bad])).toBe(1)
      expect(failedOf([clear, bad, clear])).toBe(1)
      expect(wordOf(failedOf([clear, bad, clear]))).toBe('FAILED: 1 rows')
      expect(wordOf(failedOf([clear, bad, clear]))).not.toContain('hold')
    }
    expect(wordOf(failedOf([meets, nears, clips, clear]))).toBe('FAILED: 3 rows')
    // So is a window where no base is found in the picture, a word that moved, and a step in two lines.
    expect(failedOf([row([step, box('thanks', 100, 362, 300, 382)], null)])).toBe(1)
    expect(failedOf([{ ...clear, moved: 7.77 }])).toBe(1)
    expect(failedOf([row([step, box('step', 100, 360, 300, 376, 12)])])).toBe(1)
    // The stills part has no word of its own. Its rows are counted by `failedOf`, and the tool's one last line says
    // what `wordOf` makes of the count of every part that ran.
    const tool = readFileSync('tools/loaderfit.mjs', 'utf8')
    const stills = tool.slice(tool.indexOf("if (parts.includes('stills') && opt('stills', ''))"), tool.indexOf("if (parts.includes('notice'))"))
    expect(stills).toContain('(report.stills ??= []).push(row)')
    expect(stills).toContain('failed += failedOf(report.stills ?? [])')
    expect(stills).not.toMatch(/hold/)
    const says = tool.split('\n').filter((l) => l.includes('console.log') && /hold|wordOf/.test(l))
    expect(says).toHaveLength(1)
    expect(says[0]!.trim().startsWith('console.log(`${wordOf(failed)}; written ')).toBe(true)
    expect(tool).toContain('  process.exit(failed ? 1 : 0)\n')
    // On the page of the head that was reviewed (3d2ba6e1), where the words lay on the base, the part says so:
    // `node tools/loaderfit.mjs --part=stills --stills=1024x768,768x1024,1080x1920` on a build of that head.
  })
})

describe('the measure of the notice (tools/loaderfit.mjs, the part notice; Order 694, N1 and N2)', () => {
  it('holds the bars the order names: 4.5 to 1 against the picture, a button of 44 px for a finger, no letter under 12 px', () => {
    expect(NOTICE).toEqual({ contrast: 4.5, button: 44, letter: 12 })
    expect((NOTICE_FRESH as number[][]).map((size) => `${size[0]}x${size[1]}`)).toEqual(['1280x720', '390x844', '562x375', '1280x900'])
  })

  it('counts the frames in which the loader’s words and the notice are both painted, and tells when each went and came', () => {
    // A frame is [ms, words, notice]: how much of each is painted, under 0 where it is not in the page.
    // The notice comes into the page at 32 ms. The words fade from the next frame and are out at 64; the notice is
    // first seen at 80 and whole at 96; the loader's nodes are gone at 112.
    const apart: [number, number, number][] = [
      [0, 1, -1],
      [16, 1, -1],
      [32, 1, 0],
      [48, 0.5, 0],
      [64, 0, 0],
      [80, 0, 0.3],
      [96, 0, 1],
      [112, -1, 1],
    ]
    expect(seenTogether(apart)).toEqual({ frames: 8, before: 2, both: 0, most: 0, fades: 16, wordsOut: 32, comes: 48, whole: 64, loaderGone: 80 })
    // A notice that comes while the words still stand is seen with them: two frames, the fainter of the two at one half.
    const together: [number, number, number][] = [
      [0, 1, -1],
      [16, 1, 0.2],
      [32, 0.5, 0.6],
      [48, 0, 1],
    ]
    expect(seenTogether(together)).toEqual({ frames: 4, before: 1, both: 2, most: 0.5, fades: 16, wordsOut: 32, comes: 0, whole: 32, loaderGone: null })
    // One frame is enough to be counted.
    expect(seenTogether([[0, 1, -1], [16, 0.01, 0.01], [32, 0, 1]])!.both).toBe(1)
    // A page whose notice never came has nothing to tell, and its row fails by that.
    expect(seenTogether([[0, 1, -1], [16, 1, -1]])).toBeNull()
  })

  it('measures the contrast of the letters at the pixel where it is lowest, on the picture behind them', () => {
    const white = [255, 255, 255, 1]
    const all = { x: 0, y: 0, r: 4, b: 2 }
    // White letters on black: 21 to 1.
    const black = new Uint8Array(4 * 2 * 3)
    expect(contrastOn(black, 4, 2, white, all)).toEqual({ least: 21, lo: 0, hi: 0 })
    // One grey pixel of 119 behind them brings the least under 4.5 to 1: a light spot of the floor is not averaged away.
    const spot = new Uint8Array(4 * 2 * 3)
    spot.fill(119, 3 * 5, 3 * 6)
    expect(contrastOn(spot, 4, 2, white, all)).toEqual({ least: 4.48, lo: 0, hi: 119 })
    expect(contrastOn(spot, 4, 2, white, all).least).toBeLessThan(NOTICE.contrast)
    // Only what lies behind the letters counts.
    expect(contrastOn(spot, 4, 2, white, { x: 0, y: 0, r: 1, b: 1 })).toEqual({ least: 21, lo: 0, hi: 0 })
    // Ink that is not whole lies over the picture with its own share: the loader's ink at .86 on that spot.
    expect(contrastOn(spot, 4, 2, [255, 242, 222, 0.86], all).least).toBe(3.46)
    // Letters that are not painted have no contrast, and letters outside the picture none that could pass.
    expect(contrastOn(spot, 4, 2, [255, 255, 255, 0], all).least).toBe(1)
    expect(contrastOn(spot, 4, 2, white, { x: 10, y: 10, r: 12, b: 12 }).least).toBe(0)
  })

  it('fails a row of the notice by each thing the order rules, and by nothing in a row that holds', () => {
    // A row as the part makes it at one window: the root's row at 300, where the picture's base ends, the notice's
    // floor 8 px under it, letters of 17 px against the loader's 16, one button of 46 px.
    const good = {
      base: BASE,
      meet: 0,
      near: 0,
      clip: 0,
      over: 0,
      least: 17,
      letters: 17,
      lettersOfLoader: 16 as number | null,
      contrast: 12.4,
      shade: 0,
      row: 300,
      told: 300,
      floor: { x: 0, y: 308, r: 400, b: 400 },
      styled: 0,
      sheet: { count: 1, inHead: true, behindLoaders: true as boolean | null },
      buttons: [{ high: 46, type: 'button', text: 'Reload' }],
      names: 'says says-lost',
    }
    const cannot = { ...good, buttons: [], names: 'says' }
    expect(noticeFaults(good, 'lost')).toEqual([])
    expect(noticeFaults(cannot, 'cannot')).toEqual([])
    // The loader's sheet is gone with the loader: the notice's own is then once in the head, behind none.
    expect(noticeFaults({ ...good, sheet: { count: 1, inHead: true, behindLoaders: null }, lettersOfLoader: null }, 'lost')).toEqual([])
    const fails = (change: Record<string, unknown>, which: 'lost' | 'cannot' = 'lost', face = true): string[] => noticeFaults({ ...(which === 'lost' ? good : cannot), ...change }, which, face)
    // N1, the place: never on the glass, the base or the icicles, never cut, and its shade on none of them.
    expect(fails({ meet: 2 })).toEqual(['2 on glass or base'])
    expect(fails({ near: 1 })).toEqual(['1 inside the margin'])
    expect(fails({ clip: 1 })).toEqual(['1 cut by the window'])
    expect(fails({ over: 1 })).toEqual(['1 on each other'])
    expect(fails({ shade: 12 })).toEqual(['its shade on 12px of glass or base'])
    expect(fails({ base: null })).toEqual(['no base found in the picture'])
    // The row the page's first script keeps on the root element: there, the loader's own, and not over the picture's base.
    expect(fails({ row: NaN })).toEqual(['no row on the root element'])
    expect(fails({ told: 296 })).toEqual(['the root’s row is not the one the loader is told at this window (296)'.replace('’', "'")])
    expect(fails({ row: 290, told: 290, floor: { x: 0, y: 298, r: 400, b: 400 } })).toEqual(["the root's row lies over the end of the base in the picture"])
    expect(fails({ floor: { x: 0, y: 320, r: 400, b: 400 } })).toEqual(["the notice's floor begins at 320.0, not 8px under the root's row"])
    // N1, the letters: 4.5 to 1 on the picture, none under 12 px, and not smaller than the loader's text.
    expect(fails({ contrast: 4.2 })).toEqual(['contrast 4.2'])
    expect(fails({ least: 11.5 })).toEqual(['a letter of 11.5px'])
    expect(fails({ letters: 15 })).toEqual(["smaller than the loader's text (16px)"])
    // N4, one look: no node with a style of its own, and the sheet once in the head behind the loader's.
    expect(fails({ styled: 1 })).toEqual(['1 nodes with a style of their own'])
    for (const sheet of [
      { count: 2, inHead: true, behindLoaders: true },
      { count: 0, inHead: false, behindLoaders: null },
      { count: 1, inHead: false, behindLoaders: true },
      { count: 1, inHead: true, behindLoaders: false },
    ])
      expect(fails({ sheet })).toEqual(["its sheet is not once in the head behind the loader's"])
    // N2, the button: one for a globe that stopped, none for a browser that cannot draw; 44 px, a button, one word.
    expect(fails({ buttons: [] })).toEqual(['0 buttons'])
    expect(fails({ buttons: good.buttons }, 'cannot')).toEqual(['1 buttons'])
    expect(fails({ buttons: [{ high: 43, type: 'button', text: 'Reload' }] })).toEqual(['a button 43px high, type button, "Reload"'])
    expect(fails({ buttons: [{ high: 46, type: 'submit', text: 'Reload' }] })).toEqual(['a button 46px high, type submit, "Reload"'])
    expect(fails({ buttons: [{ high: 46, type: 'button', text: 'Load again' }] })).toEqual(['a button 46px high, type button, "Load again"'])
    // The words are the ones the row asked for.
    expect(fails({ names: 'says' })).toEqual(['the other words (says)'])
    expect(fails({ names: 'says says-lost' }, 'cannot')).toEqual(['the other words (says says-lost)'])
    // Where the face's file is withheld the words stand in another face of the machine: wider or narrower letters
    // may come nearer than the margin or be smaller than the loader's, and neither is counted there; a meet and a
    // cut are.
    expect(fails({ near: 1, letters: 15 }, 'lost', false)).toEqual([])
    expect(fails({ meet: 1, clip: 1 }, 'lost', false)).toEqual(['1 on glass or base', '1 cut by the window'])
  })
})

describe('the first paint, the true loads and the tab (tools/loaderfit.mjs, the parts first, load and tab; Order 694)', () => {
  type Boxes = number[][]
  const frame = (shown: boolean, face: boolean, boxes: Boxes | null, t = 0, placed = shown) => ({ t, shown, placed, face, boxes })
  const A: Boxes = [
    [10, 20, 110, 40],
    [10, 50, 90, 70],
  ]

  it('holds the first paint where the loader stands in the first frame, told the glass, and no box moves after it', () => {
    const got = firstPaint([frame(true, true, A, 16), frame(true, true, null, 33), frame(true, true, null, 50)])
    expect(got).toEqual({ frames: 3, shownAt: 0, seenAt: 0, placed: true, boxes: 2, moved: 0, unseen: 0, early: 0, ms: 34, faults: [] })
    // Less than a pixel is no jump.
    const near: Boxes = [
      [10, 20.6, 110, 40.6],
      [10, 50, 90, 70],
    ]
    expect(firstPaint([frame(true, true, A), frame(true, true, near)])).toMatchObject({ moved: 0.6, faults: [] })
  })

  it('does not hold it where a box moves, the count of boxes changes, the loader comes late or goes, or it is painted before it is told the glass', () => {
    const jump: Boxes = [
      [10, 22.5, 110, 42.5],
      [10, 50, 90, 70],
    ]
    expect(firstPaint([frame(true, true, A), frame(true, true, null), frame(true, true, jump)]).faults).toEqual(['a box moves by 2.50px in frame 3'])
    expect(firstPaint([frame(true, true, A), frame(true, true, [A[0]])]).faults).toEqual(['the count of text boxes changes in frame 2'])
    expect(firstPaint([frame(false, false, []), frame(true, true, A)]).faults).toEqual(['the loader comes in frame 2, not in the first'])
    expect(firstPaint([frame(true, true, A), frame(false, true, [])]).faults).toEqual(['the loader goes out of the page'])
    expect(firstPaint([frame(true, true, A, 0, false), frame(true, true, null)]).faults).toEqual(['the first frame is painted before the page told the loader the glass'])
    expect(firstPaint([frame(true, true, [])]).faults).toEqual(["the first frame with the loader's face has no words"])
    expect(firstPaint([frame(false, false, [])]).faults).toEqual(['the loader is in no frame'])
    expect(firstPaint([]).faults).toEqual(['the loader is in no frame'])
  })

  it('counts the frames before the loader’s face is loaded apart, and tells how far their boxes stand off', () => {
    const other: Boxes = [
      [12, 20, 118, 40],
      [10, 50, 96, 70],
    ]
    const got = firstPaint([frame(true, false, other), frame(true, false, null), frame(true, true, A), frame(true, true, null)])
    expect(got).toMatchObject({ shownAt: 0, seenAt: 2, unseen: 2, early: 8, moved: 0, boxes: 2, faults: [] })
    expect(firstPaint([frame(true, false, A), frame(true, false, null)]).faults).toEqual(["the loader's face is loaded in no frame"])
  })

  const bezier = (a: number, b: number, s: number): number => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3

  it('reads a timing function as the browser names it, and none that it does not know', () => {
    const curves: [string, number[]][] = [
      ['linear', [0, 0, 1, 1]],
      ['ease', [0.25, 0.1, 0.25, 1]],
      ['cubic-bezier(0.4, 0, 0.2, 1)', [0.4, 0, 0.2, 1]],
      ['cubic-bezier(0.3, 0, 0.2, 1)', [0.3, 0, 0.2, 1]],
    ]
    for (const [text, [x1, y1, x2, y2]] of curves) {
      const ease = easeOf(text)
      expect(ease, text).not.toBeNull()
      // Every point of the curve itself: where it stands across is where the function is asked, and it answers how high.
      for (let i = 0; i <= 20; i++) expect(ease!(bezier(x1, x2, i / 20)), `${text} at ${i / 20}`).toBeCloseTo(bezier(y1, y2, i / 20), 6)
      expect(ease!(-1)).toBe(0)
      expect(ease!(2)).toBe(1)
    }
    expect(easeOf('ease')!(0.5)).toBeCloseTo(0.8024, 4)
    expect(easeOf('steps(4, end)')).toBeNull()
    expect(easeOf('cubic-bezier(0.4, 0, 0.2)')).toBeNull()
  })

  /** The four transitions of the leaving as the sheet sets them, and frames that stand on their curves. */
  const FOUR = [
    { on: 'arc:opacity', duration: 700, delay: 0, easing: 'ease' },
    { on: 'shade:opacity', duration: 1100, delay: 0, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' },
    { on: 'words:opacity', duration: 420, delay: 0, easing: 'ease' },
    { on: 'words:transform', duration: 700, delay: 0, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' },
  ]
  const REST = { shade: 1, arc: 1, words: 1, sunk: 0 }
  const leave = (times: number[], depth = 9.6, rest = REST) =>
    times.map((ms) => {
      const share = (on: string): number => {
        const t = FOUR.find((x) => x.on === on)!
        return easeOf(t.easing)!(Math.min(1, ms / t.duration))
      }
      return {
        ms,
        shade: rest.shade * (1 - share('shade:opacity')),
        arc: rest.arc * (1 - share('arc:opacity')),
        words: rest.words * (1 - share('words:opacity')),
        sunk: rest.sunk + depth * share('words:transform'),
        // A transition that has run out is no longer named by the browser.
        at: Object.fromEntries(FOUR.filter((t) => ms < t.duration).map((t) => [t.on, ms])),
      }
    })
  const TIMES = [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100]

  it('names what leaves, and how far a frame may stand from its curve', () => {
    expect(LEAVING).toEqual(['shade:opacity', 'arc:opacity', 'words:opacity', 'words:transform'])
    expect(LEAVING_OFF).toEqual({ opacity: 0.02, px: 0.3 })
    expect(LOADS).toEqual([
      [1280, 720],
      [390, 844],
    ])
  })

  it('holds a leaving whose every frame stands on the curve of its transition, and tells how far the words sink', () => {
    const got = leavingOf({ transitions: FOUR, leave: leave(TIMES), removed: 1160, em: 16, rest: REST })
    expect(got.faults).toEqual([])
    expect(got).toMatchObject({ frames: 12, depth: 0.6, removed: 1160, off: { 'shade:opacity': 0, 'arc:opacity': 0, 'words:opacity': 0, 'words:transform': 0 } })
    expect(got.last).toMatchObject({ ms: 1100, shade: 0, arc: 0, words: 0 })
    // Few frames, as a slow machine gives them, and the last of them before the sinking has ended: the same depth.
    expect(leavingOf({ transitions: FOUR, leave: leave([0, 260, 610]), removed: 1150, em: 16, rest: REST })).toMatchObject({ frames: 3, depth: 0.6, faults: [] })
    // Nodes that do not stand whole at rest, and words that stand lower: each goes from where it stood.
    const rest = { shade: 0.9, arc: 0.8, words: 1, sunk: 5 }
    expect(leavingOf({ transitions: FOUR, leave: leave(TIMES, 16, rest), removed: 1160, em: 16, rest })).toMatchObject({ depth: 1, faults: [] })
  })

  it('does not hold a leaving with a frame off its curve, without one of its transitions, or whose nodes never went', () => {
    const bent = leave(TIMES)
    bent[2].words += 0.1
    expect(leavingOf({ transitions: FOUR, leave: bent, removed: 1160, em: 16, rest: REST }).faults).toEqual(['words:opacity stands 0.100 off its curve'])
    const low = leave(TIMES)
    low[3].sunk += 1.5
    expect(leavingOf({ transitions: FOUR, leave: low, removed: 1160, em: 16, rest: REST }).faults).toEqual(['words:transform stands 1.500px off its curve'])
    // The curve itself changed: frames of another curve do not stand on the one the browser names.
    const other = leave(TIMES).map((f) => ({ ...f, arc: 1 - Math.min(1, f.ms / 700) }))
    expect(leavingOf({ transitions: FOUR, leave: other, removed: 1160, em: 16, rest: REST }).faults).toHaveLength(1)
    expect(leavingOf({ transitions: FOUR.slice(1), leave: leave(TIMES), removed: 1160, em: 16, rest: REST }).faults).toContain('no transition of arc:opacity')
    expect(leavingOf({ transitions: FOUR, leave: leave(TIMES), removed: null, em: 16, rest: REST }).faults).toEqual(['the nodes never went'])
    expect(leavingOf({ transitions: FOUR, leave: [], removed: -1, em: null, rest: null }).faults).toEqual(['the loader went without its leaving', '0 frames of the leaving: too few to tell'])
    expect(leavingOf({ transitions: FOUR, leave: leave([0, 100]), removed: 1160, em: 16, rest: REST }).faults).toEqual(['2 frames of the leaving: too few to tell', 'the sinking is not past its half in the last frame: its end cannot be told'])
    const steps = FOUR.map((t) => (t.on === 'words:opacity' ? { ...t, easing: 'steps(2)' } : t))
    expect(leavingOf({ transitions: steps, leave: leave(TIMES), removed: 1160, em: 16, rest: REST }).faults).toEqual(['words:opacity has the timing function steps(2), which the tool does not know'])
  })

  it('reads the loader’s going on a true load as the page wrote it, and holds the nodes until the leaving has run', () => {
    // Told to go 85 s after the page began; the nodes out 1161.2 ms later; one frame 10 ms before the telling, the next 29.3 ms after the going.
    const got = { said: 85000, went: 1161.2, ahead: 84990, behind: 86190.5, leave: [] as unknown[] }
    expect(goingOf(got, 1100)).toEqual({ said: 85000, went: 1161.2, frames: 0, before: 10, after: 29.3, faults: [] })
    expect(goingOf({ ...got, leave: [{}, {}, {}] }, 1100)).toMatchObject({ frames: 3, faults: [] })
    // Nodes that go before the longest transition has run are cut away in the middle of their fade.
    expect(goingOf({ ...got, went: 900 }, 1100).faults).toEqual(['the nodes went 900 ms after they were told to go, before the 1100 ms of the leaving had run'])
    expect(goingOf({ ...got, went: 900 }).faults).toEqual([])
    expect(goingOf({ ...got, said: null, went: -1 }, 1100).faults).toEqual(['the nodes went without being told to go'])
    expect(goingOf({ ...got, said: null, went: null }, 1100).faults).toEqual(['the loader was never told to go'])
    expect(goingOf({ ...got, went: null }, 1100)).toMatchObject({ after: null, faults: ['the nodes never went'] })
    expect(goingOf(null, 1100).faults).toEqual(['the page was gone before it could be read'])
  })

  it('reads the tab by the loader’s own name, on two light and two dark strips', () => {
    expect(TAB).toEqual({ title: WORDS.name, side: 32, strips: ['#dee1e6', '#ffffff', '#202124', '#35363a'], share: 0.25 })
  })
})
