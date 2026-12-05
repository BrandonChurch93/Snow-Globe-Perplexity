import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MARGIN, WORDS } from '../src/loader/look'
import { baseOf, CLEAR, COLUMNS, contrastOn, CUT, easeOf, failedOf, firstPaint, floorsOf, foundOf, goingOf, INSET, judge, jumpOf, LEAVING, LEAVING_OFF, leavingOf, LOADS, moved, NAMED, NOTICE, NOTICE_FRESH, noticeFaults, PREMIUM, READ, RULE, ruleFailed, ruleLine, ruleOf, ruleRow, ruleWindows, seenTogether, sweepWindows, TAB, TORN, windowName, windowsOf, wordOf } from '../tools/loaderfit.mjs'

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

/**
 * The rule of the fit, as the maker ruled it on a fresh reader's findings: the unit never parts, two arrangements
 * and no third, the words read in their order, no letter is cut or stands at an edge, blocks keep their distance,
 * letters stay over their floors, and the still's amount. Held on layouts made by hand: each of the two arrangements
 * counts nothing, and every row counts what is set against it.
 */
describe('the rule of the fit, on layouts made by hand', () => {
  interface Line {
    word: string
    text: string
    x: number
    y: number
    r: number
    b: number
    px: number
    lx?: number
    ly?: number
    lr?: number
    lb?: number
    iy?: number
    ib?: number
  }
  interface Layout {
    w: number
    h: number
    live: number | null
    arc: { x: number; y: number; r: number; half: number; line: number }
    boxes: Line[]
    count?: { zero: Line[]; full: Line[] }
  }
  const line = (word: string, text: string, x: number, y: number, r: number, b: number, px: number): Line => ({ word, text, x, y, r, b, px })

  /** 1280 by 720: the headline, the sentences and the thanks in one column left of the arc, the unit right of it. */
  const wide = (): Layout => ({
    w: 1280,
    h: 720,
    live: 220,
    arc: { x: 640, y: 300, r: 233.2, half: 233.2, line: 233.2 },
    boxes: [
      line('head', 'Getting your', 60, 196, 262, 246, 34.8),
      line('head', 'snow globe ready', 60, 246, 352, 296, 34.8),
      line('body', 'This is a heavy application:', 60, 308, 290, 332, 16.4),
      line('body', 'four detailed 3D seasons,', 60, 332, 270, 356, 16.4),
      line('body', 'drawn live in your browser.', 60, 356, 280, 380, 16.4),
      line('body', 'That is why it takes a few moments to load.', 60, 380, 390, 404, 16.4),
      line('thanks', 'Thank you for your patience.', 60, 416, 285, 440, 16.4),
      line('num', '100', 900, 280, 985, 340, 40.9),
      line('num', '/ 100', 990, 312, 1040, 332, 13.4),
      line('step', 'READY', 900, 344, 975, 364, 13.4),
      line('again', 'Picking up again after a short interruption.', 900, 366, 1200, 386, 13.4),
    ],
  })
  const W = { head: 0, head2: 1, body: 2, body2: 3, thanks: 6, number: 7, per: 8, step: 9, again: 10 }
  const WIDE_BASE = { left: 421, top: 433, right: 860, bottom: 562 }

  /** 390 by 844 on a screen of 3 device px to one: one column on the arc's axis, the headline over the arc, the unit, the sentences and the thanks under the base. */
  const upright = (): Layout => ({
    w: 390,
    h: 844,
    live: 150,
    arc: { x: 195, y: 300, r: 159, half: 159, line: 159 },
    boxes: [
      line('head', 'Getting your', 95, 40, 295, 80, 28),
      line('head', 'snow globe ready', 75, 80, 315, 120, 28),
      line('num', '100', 150, 545, 215, 595, 34.5),
      line('num', '/ 100', 218, 570, 240, 590, 12),
      line('step', 'READY', 135, 599, 255, 617, 12),
      line('again', 'Picking up again after a short interruption.', 75, 619, 315, 637, 12.7),
      line('body', 'This is a heavy application:', 55, 650, 335, 672, 15.5),
      line('body', 'four detailed 3D seasons,', 65, 672, 325, 694, 15.5),
      line('body', 'drawn live in your browser.', 45, 694, 345, 716, 15.5),
      line('body', 'That is why it takes a few moments to load.', 85, 716, 305, 738, 15.5),
      line('thanks', 'Thank you for your patience.', 100, 750, 290, 772, 15.5),
    ],
  })
  const U = { head: 0, head2: 1, number: 2, per: 3, step: 4, again: 5, body: 6, body2: 7, body3: 8, body4: 9, thanks: 10 }
  const UNIT = [U.number, U.per, U.step, U.again]
  const UPRIGHT_BASE = { left: 45, top: 433, right: 346, bottom: 533 }

  const put = (layout: Layout, at: number, more: Partial<Line>): Layout => ({ ...layout, boxes: layout.boxes.map((b, i) => (i === at ? { ...b, ...more } : b)) })
  const drop = (layout: Layout, ...at: number[]): Layout => ({ ...layout, boxes: layout.boxes.filter((_, i) => !at.includes(i)) })
  const shift = (layout: Layout, at: number[], dx: number, dy: number): Layout => ({ ...layout, boxes: layout.boxes.map((b, i) => (at.includes(i) ? { ...b, x: b.x + dx, r: b.r + dx, y: b.y + dy, b: b.b + dy } : b)) })
  const onWide = (layout: Layout, premium = false) => ruleOf(layout, WIDE_BASE, floorsOf(1280, 720), premium)
  const onUpright = (layout: Layout, ratio = 3) => ruleOf(layout, UPRIGHT_BASE, floorsOf(390, 844, null, ratio))
  const CLEAN = { why: '', unit: 0, order: 0, cut: 0, edge: 0, apart: 0, type: 0, off: 0, torn: false, cols: false, cutThanks: false, amount: 1, aim: null, faults: [] }
  const said = (got: { faults: string[] }) => got.faults.join('\n')

  it('counts nothing against the two arrangements, and names which one stands', () => {
    expect(onWide(wide())).toMatchObject({ arr: 'WIDE', ...CLEAN, gap: 12, edges: { top: 196, right: 80, bottom: 280, left: 60 }, letters: { head: 34.8, unit: 13.4, body: 16.4, thanks: 16.4 } })
    expect(onUpright(upright())).toMatchObject({ arr: 'UPRIGHT', ...CLEAN, gap: 13, edges: { top: 40, right: 45, bottom: 72, left: 45 }, letters: { head: 28, unit: 12, body: 15.5, thanks: 15.5 } })
    // A first load has no line of a second load; nothing is counted for that.
    expect(onWide(drop(wide(), W.again))).toMatchObject({ arr: 'WIDE', ...CLEAN })
    expect(onUpright(drop(upright(), U.again))).toMatchObject({ arr: 'UPRIGHT', ...CLEAN, gap: 33 })
    // Upright, the sentences may stand over the arc with the headline, as a tall recording window has them.
    const over = upright()
    const rows = [
      [20, 45],
      [45, 70],
    ]
    const tall = { ...over, boxes: over.boxes.map((b, i) => (i < 2 ? { ...b, y: rows[i]![0]!, b: rows[i]![1]! } : i >= U.body && i <= U.body4 ? { ...b, y: 82 + 14.75 * (i - U.body), b: 82 + 14.75 * (i - U.body + 1) } : b)) }
    expect(onUpright(tall)).toMatchObject({ arr: 'UPRIGHT', ...CLEAN, gap: 12 })
  })

  it('unit: counts a number that stands apart from its step line, a number alone, lines out of order, far apart, or with another word among them', () => {
    // A reader's finding at a sideways phone: the number alone at the window's left edge, its step line elsewhere.
    const torn = onWide(put(put(wide(), W.number, { x: 8, r: 93 }), W.per, { x: 98, r: 148 }))
    expect(torn).toMatchObject({ arr: 'THIRD', torn: true, unit: 2 })
    expect(said(torn)).toContain('unit: its lines share no alignment, they miss one by 892.0 px')
    // What its lines span holds the words of the other blocks.
    expect(said(torn)).toContain('unit: "snow globe ready" stands inside it')
    expect(torn.why).toContain('the unit is not right of the arc')
    // One px off a shared alignment is taken, more is not.
    expect(onWide(put(wide(), W.step, { x: 901, r: 976 }))).toMatchObject({ arr: 'WIDE', ...CLEAN })
    expect(onWide(put(wide(), W.step, { x: 901.5, r: 976.5 }))).toMatchObject({ unit: 1, torn: true })
    // A number alone, and a step without its number.
    expect(onWide(drop(wide(), W.step, W.again))).toMatchObject({ arr: 'WIDE', unit: 1, torn: true, faults: ['unit: a number alone, no step line stands with it'] })
    expect(said(onWide(drop(wide(), W.number, W.per)))).toContain('unit: a step line without its number')
    // The order: the number, its "/ 100", the step, the line of a second load.
    expect(onWide(put(wide(), W.step, { y: 250, b: 270 }))).toMatchObject({ unit: 1, faults: ['unit: its lines stand in the order step, num, again'] })
    expect(onWide(shift(shift(wide(), [W.again], 0, -22), [W.step], 0, 22))).toMatchObject({ unit: 1, faults: ['unit: its lines stand in the order num, again, step'] })
    expect(said(onWide(put(wide(), W.per, { x: 876, r: 896 })))).toContain('unit: "/ 100" stands before the number')
    // No line stands farther from the next than the higher of the two is high.
    expect(onWide(shift(wide(), [W.step, W.again], 0, 56))).toMatchObject({ arr: 'WIDE', ...CLEAN })
    expect(onWide(shift(wide(), [W.step, W.again], 0, 57))).toMatchObject({ unit: 1, faults: ['unit: 61.0 px lie between its num line and its step line'] })
    // Nothing else stands among its lines.
    const among = onWide(put(wide(), W.thanks, { x: 905, y: 350, r: 1100, b: 362 }))
    expect(said(among)).toContain('unit: "Thank you for your patience." stands inside it')
  })

  it('arrangement: a third is named and counted, and a number that counts keeps its line on the axis', () => {
    // A reader's three islands: the headline left, the unit under the base.
    const islands = onWide(shift(wide(), [W.number, W.per, W.step, W.again], -340, 300))
    expect(islands).toMatchObject({ arr: 'THIRD' })
    expect(islands.why).toBe('not wide (the unit is not right of the arc, words stand under the base), not upright (the headline is not over the arc, the thanks is not under the base, the sentences are neither over the arc nor under the base, a line stands 479.0 px off the axis)')
    // Upright, every line stands on the arc's axis, within one px.
    expect(onUpright(shift(upright(), [U.thanks], 1, 0))).toMatchObject({ arr: 'UPRIGHT', ...CLEAN })
    const off = onUpright(shift(upright(), [U.thanks], 6, 0))
    expect(off).toMatchObject({ arr: 'THIRD' })
    expect(off.why).toBe('not wide (the headline is not left of the arc, the sentences are not left of the arc, the thanks is not left of the arc, the unit is not right of the arc, words stand under the base), not upright (a line stands 6.0 px off the axis)')
    // The number's row keeps the room of three digits: at 100 it stands 6 px left of the axis here and at 0 15 px right
    // of it. Read at 100 alone that is a line off the axis; with the row at 0 beside it the line reaches across the axis.
    const counts = shift(upright(), [U.number, U.per], -6, 0)
    expect(onUpright(counts)).toMatchObject({ arr: 'THIRD', unit: 1, torn: true })
    const zero = [line('num', '0', 190, 545, 230, 595, 34.5), line('num', '/ 100', 233, 570, 255, 590, 12)]
    const full = counts.boxes.filter((b) => b.word === 'num')
    expect(onUpright({ ...counts, count: { zero, full } })).toMatchObject({ arr: 'UPRIGHT', ...CLEAN })
    // A row that stands off the axis at 0 and at 100 alike is off it.
    expect(onUpright({ ...counts, count: { zero: full, full } })).toMatchObject({ arr: 'THIRD', torn: true })
  })

  it('order: counts sentences in two columns, blocks side by side under the base, a thanks that is not one last line, and words out of their order', () => {
    // A reader's finding at small squarish windows: the sentences in two columns 1.5 px apart, the thanks as the last line of the right one.
    let cols = upright()
    cols = put(put(cols, U.body, { x: 30, r: 193.5 }), U.body2, { x: 30, r: 193.5 })
    cols = put(put(cols, U.body3, { x: 195, r: 360, y: 650, b: 672 }), U.body4, { x: 195, r: 360, y: 672, b: 694 })
    cols = put(cols, U.thanks, { x: 195, r: 330, y: 694, b: 716 })
    const two = onUpright(cols)
    expect(two).toMatchObject({ arr: 'THIRD', cols: true })
    expect(two.order).toBeGreaterThan(0)
    expect(said(two)).toContain('order: the sentences stand in two columns: "This is a heavy application:" beside "drawn live in your browser.", 1.5 px apart')
    // Two blocks side by side under the base.
    let side = drop(upright(), U.again)
    side = put(put(put(side, U.number, { x: 30, r: 95 }), U.per, { x: 98, r: 120 }), U.step, { x: 30, r: 150 })
    side = { ...side, boxes: side.boxes.map((b) => (b.word === 'body' || b.word === 'thanks' ? { ...b, x: 200, r: 370, y: b.y - 105, b: b.b - 105 } : b)) }
    expect(said(onUpright(side))).toContain('order: two blocks stand side by side under the base: "100" and "This is a heavy application:"')
    // The thanks is one line, and the last.
    const twice = upright()
    twice.boxes.push(line('thanks', 'patience.', 150, 772, 240, 794, 15.5))
    expect(onUpright(twice)).toMatchObject({ arr: 'UPRIGHT', order: 1, faults: ['order: the thanks stands in 2 lines'] })
    const under = onUpright(shift(upright(), [U.body4], 0, 64))
    expect(under.faults).toEqual(['order: "That is why it takes a few moments to load." stands no higher than the thanks, which is the last line', 'order: from the top the boxes read hhnnsabbbtb'])
    // Upright, the sentences stand under the unit, never between the base and the unit.
    const between = onUpright(shift(shift(shift(upright(), UNIT, 0, 110), [U.body, U.body2, U.body3, U.body4], 0, -105), [U.thanks], 0, 10))
    expect(between).toMatchObject({ arr: 'UPRIGHT', order: 1, faults: ['order: from the top the boxes read hhbbbbnnsat'] })
    // Wide, the column left of the arc reads headline, sentences, thanks, on one alignment.
    const first = onWide(put(wide(), W.thanks, { y: 150, b: 174 }))
    expect(first.faults).toEqual(['order: "Getting your" stands no higher than the thanks, which is the last line', 'order: left of the arc the boxes read thhbbbb from the top'])
    expect(onWide(shift(wide(), [W.body2], 10, 0))).toMatchObject({ arr: 'WIDE', order: 1, faults: ['order: the lines left of the arc share no alignment, they miss one by 10.0 px'] })
  })

  it('cut and edge: counts a letter beyond the window by any fraction of a px, and letters nearer to an edge than the floor', () => {
    // The thanks at the lower edge. Its line's box reaches beyond the window; what counts is where its letters end:
    // their outlines (ly to lb), and the box the browser gives them in whole px (iy to ib).
    const low = (lb: number, ib: number) => onWide(put(wide(), W.thanks, { y: 698, b: 722, lx: 60.6, lr: 284.4, ly: lb - 12.2, lb, iy: ib - 13, ib }))
    expect(low(720.4, 721)).toMatchObject({ arr: 'WIDE', cut: 1, cutThanks: true, edge: 1, faults: ['cut: "Thank you for your patience." reaches 0.40 px beyond the window', 'edge: -0.4 px to the lower edge, where the floor is 24'] })
    expect(low(720.002, 720)).toMatchObject({ cut: 1, cutThanks: true })
    // A reader measured a cut of a fraction of a px that its print showed as 0.0: the outlines end inside the window, the whole px box does not.
    expect(low(719.84, 720.03)).toMatchObject({ cut: 1, cutThanks: true, edge: 1, faults: ['cut: "Thank you for your patience." reaches 0.03 px beyond the window on its letters\' box in whole px (their outlines end 0.16 px inside it)', 'edge: 0.2 px to the lower edge, where the floor is 24'] })
    // Letters that end on the window's last px row are whole, and far too near the edge.
    expect(low(719.7, 720)).toMatchObject({ cut: 0, cutThanks: false, edge: 1 })
    // Across, and at the upper edge.
    expect(onWide(put(wide(), W.head, { lx: -0.5 }))).toMatchObject({ cut: 1, cutThanks: false, edge: 1 })
    expect(onWide(put(wide(), W.again, { lr: 1280.2 }))).toMatchObject({ cut: 1, edge: 1 })
    expect(onWide(put(wide(), W.head, { ly: -0.1 }))).toMatchObject({ cut: 1, edge: 1 })
    // The floor at the lower edge is 24 px at every window.
    const above = (px: number) => onWide(put(wide(), W.thanks, { y: 680, b: 704, ly: 708 - px, lb: 720 - px }))
    expect(above(24)).toMatchObject({ arr: 'WIDE', ...CLEAN })
    expect(above(23.5)).toMatchObject({ cut: 0, edge: 1, faults: ['edge: 23.5 px to the lower edge, where the floor is 24'] })
    expect(onUpright(put(upright(), U.thanks, { lb: 820.5 }))).toMatchObject({ edge: 1, faults: ['edge: 23.5 px to the lower edge, where the floor is 24'] })
    // At the other three it is 24 px from a shorter side of 600 px on, and 16 px under that.
    expect(onWide(put(wide(), W.head, { lx: 24 }))).toMatchObject({ arr: 'WIDE', ...CLEAN })
    expect(onWide(put(wide(), W.head, { lx: 23 }))).toMatchObject({ edge: 1, faults: ['edge: 23.0 px to the left edge, where the floor is 24'] })
    expect(onUpright(put(upright(), U.body3, { lx: 16, lr: 374 }))).toMatchObject({ arr: 'UPRIGHT', ...CLEAN })
    expect(onUpright(put(upright(), U.body3, { lx: 15.5, lr: 374.5 }))).toMatchObject({ edge: 2, faults: ['edge: 15.5 px to the right edge, where the floor is 16', 'edge: 15.5 px to the left edge, where the floor is 16'] })
    expect(onUpright(put(upright(), U.head, { ly: 15 }))).toMatchObject({ edge: 1, faults: ['edge: 15.0 px to the upper edge, where the floor is 16'] })
    // An inset that is larger than the floor is the floor.
    expect(ruleOf(wide(), WIDE_BASE, floorsOf(1280, 720, { top: 0, right: 0, bottom: 0, left: 60 }))).toMatchObject({ arr: 'WIDE', ...CLEAN })
    expect(ruleOf(wide(), WIDE_BASE, floorsOf(1280, 720, { top: 0, right: 0, bottom: 0, left: 61 }))).toMatchObject({ edge: 1, faults: ['edge: 60.0 px to the left edge, where the floor is 61'] })
  })

  it('apart: counts every pair of blocks that stands nearer than 10 px, on the boxes of their lines', () => {
    expect(onWide(put(wide(), W.head2, { b: 298 }))).toMatchObject({ arr: 'WIDE', ...CLEAN, gap: 10 })
    expect(onWide(put(wide(), W.head2, { b: 298.02 }))).toMatchObject({ apart: 1, faults: ['apart: head and body stand 10.0 px apart'] })
    expect(onWide(put(wide(), W.head2, { b: 303 }))).toMatchObject({ apart: 1, gap: 5, faults: ['apart: head and body stand 5.0 px apart'] })
    // The line of a second load belongs to the unit: the sentences begin 10 px under its box or more.
    const second = put(upright(), U.again, { b: 645 })
    expect(onUpright(second)).toMatchObject({ arr: 'UPRIGHT', apart: 1, gap: 5, faults: ['apart: unit and body stand 5.0 px apart'] })
    expect(onUpright(drop(second, U.again))).toMatchObject({ arr: 'UPRIGHT', ...CLEAN })
    // Every pair: the headline and the unit, the unit and the thanks.
    expect(onUpright(shift(upright(), [U.head, U.head2], 0, 418))).toMatchObject({ apart: 1, gap: 7 })
    expect(said(onUpright(shift(upright(), [U.head, U.head2], 0, 418)))).toContain('apart: head and unit stand 7.0 px apart')
    expect(said(onUpright(drop(shift(upright(), [U.thanks], 0, -107), U.body, U.body2, U.body3, U.body4)))).toContain('apart: unit and thanks stand 6.0 px apart')
  })

  it('type: counts a block with a letter under its floor, and notes the aim on a small screen of one device px', () => {
    expect(onWide(put(wide(), W.body, { px: 14 }))).toMatchObject({ arr: 'WIDE', ...CLEAN, letters: { body: 14 } })
    expect(onWide(put(wide(), W.body, { px: 13.99 }))).toMatchObject({ type: 1, faults: ['type: the letters of body stand at 13.99 px, where the floor is 14'] })
    expect(onWide(put(wide(), W.thanks, { px: 13.9 }))).toMatchObject({ type: 1, faults: ['type: the letters of thanks stand at 13.90 px, where the floor is 14'] })
    expect(onWide(put(wide(), W.per, { px: 11.9 }))).toMatchObject({ type: 1, faults: ['type: the letters of unit stand at 11.90 px, where the floor is 12'] })
    expect(onWide(put(wide(), W.head, { px: 11 }))).toMatchObject({ type: 1, faults: ['type: the letters of head stand at 11.00 px, where the floor is 12'] })
    // Under a shorter side of 600 px the floor of the sentences and the thanks is the 12 px of every letter.
    expect(onUpright(put(upright(), U.body, { px: 12 }))).toMatchObject({ arr: 'UPRIGHT', ...CLEAN })
    expect(onUpright(put(upright(), U.body, { px: 11.99 }))).toMatchObject({ type: 1 })
    // There, on a screen with under 2 device px to one, 13 px is the aim: noted, not counted.
    expect(onUpright(put(upright(), U.thanks, { px: 12.4 }), 1)).toMatchObject({ arr: 'UPRIGHT', ...CLEAN, aim: 12.4 })
    expect(onUpright(put(upright(), U.thanks, { px: 12.4 }), 2)).toMatchObject({ arr: 'UPRIGHT', ...CLEAN, aim: null })
    expect(onUpright(upright(), 1)).toMatchObject({ arr: 'UPRIGHT', ...CLEAN, aim: null })
  })

  it('amount: the still stands at its live size or smaller, never under one half, and at its live size where a window keeps its look', () => {
    const sized = (k: number, premium = false) => onWide({ ...wide(), arc: { ...wide().arc, half: k * 233.2 } }, premium)
    expect(sized(1, true)).toMatchObject({ arr: 'WIDE', ...CLEAN })
    expect(sized(1).radius).toBeCloseTo(220, 6)
    expect(sized(0.8)).toMatchObject({ arr: 'WIDE', ...CLEAN, amount: 0.8 })
    expect(sized(0.8).radius).toBeCloseTo(176, 6)
    expect(sized(0.8, true)).toMatchObject({ off: 1, faults: ['off: the still stands at 0.8 of its live size at a window that keeps its look'] })
    expect(sized(0.5)).toMatchObject({ ...CLEAN, amount: 0.5 })
    expect(sized(0.49)).toMatchObject({ off: 1, faults: ['off: the still stands at 0.49 of its live size, under one half'] })
    expect(sized(1.002)).toMatchObject({ off: 1, faults: ['off: the still stands at 1.002 of its live size, larger than live'] })
    expect(onWide({ ...wide(), live: null })).toMatchObject({ off: 1, amount: null, faults: ['off: the page hands its loader no live glass'] })
    // The ring's line stands against the glass as the sheet sets it.
    const sheet = /--ring:calc\(var\(--\w+\)\*([\d.]+)\)/.exec(readFileSync('src/loader/look.ts', 'utf8'))
    expect(Number(sheet![1])).toBe(RULE.ring)
    // Between two windows one px apart the glass changes by one px of radius at most, but where the arrangement turns.
    expect(jumpOf({ radius: 100, arr: 'WIDE' }, { radius: 100.4, arr: 'WIDE' })).toEqual({ by: 0.4, turns: false, jump: false })
    expect(jumpOf({ radius: 100, arr: 'WIDE' }, { radius: 99, arr: 'WIDE' })).toEqual({ by: 1, turns: false, jump: false })
    expect(jumpOf({ radius: 100, arr: 'UPRIGHT' }, { radius: 101.5, arr: 'UPRIGHT' })).toEqual({ by: 1.5, turns: false, jump: true })
    expect(jumpOf({ radius: 100, arr: 'WIDE' }, { radius: 130, arr: 'UPRIGHT' })).toEqual({ by: 30, turns: true, jump: false })
  })

  it('a window’s row is the worst of its states, and a third, a turn between states, a jump, a lost base and untaken insets count against it', () => {
    const [win] = windowsOf('1280x720')
    const calm = { way: 'wider', by: 0.2, turns: false, jump: false }
    const good = ruleRow(win, { zero: onWide(drop(wide(), W.again)), second: onWide(wide()) }, { steps: [calm] })
    expect(good).toMatchObject({ name: '1280x720', w: 1280, h: 720, ratio: 1, insets: null, arr: 'WIDE', third: 0, unit: 0, order: 0, cut: 0, edge: 0, apart: 0, type: 0, off: 0, jumps: 0, bad: 0, torn: false, cols: false, amount: 1, gap: 12, aim: null, faults: [] })
    expect(ruleFailed([good])).toBe(0)
    expect(ruleLine(good)).toBe('1280x720               WIDE    unit 0 order 0 cut 0 edge 0 apart 0 type 0 amount 1.000 (wider 0.2) | edges 196.0 80.0 280.0 60.0 apart 12.0 letters 34.8 13.4 16.4 16.4')
    // The worst count and the least distance of the states, each fault with its state.
    const worse = ruleRow(win, { zero: onWide(wide()), second: onWide(put(put(wide(), W.head2, { b: 303 }), W.thanks, { px: 13 })) })
    expect(worse).toMatchObject({ arr: 'WIDE', third: 0, apart: 1, type: 1, gap: 5, letters: { thanks: 13 }, bad: 2, faults: ['second apart: head and body stand 5.0 px apart', 'second type: the letters of thanks stand at 13.00 px, where the floor is 14'] })
    expect(ruleFailed([good, worse])).toBe(1)
    expect(ruleLine(worse)).toBe('1280x720               WIDE    unit 0 order 0 cut 0 edge 0 apart 1 type 1 amount 1.000 | edges 196.0 80.0 280.0 60.0 apart 5.0 letters 34.8 13.4 16.4 13.0 :: second apart: head and body stand 5.0 px apart; second type: the letters of thanks stand at 13.00 px, where the floor is 14')
    // A third arrangement, and states that stand in different arrangements.
    const third = ruleRow(win, { zero: onWide(shift(wide(), [W.number, W.per, W.step, W.again], -340, 300)) })
    expect(third).toMatchObject({ arr: 'THIRD', third: 1 })
    expect(third.bad).toBeGreaterThan(0)
    expect(third.faults[0]).toMatch(/^zero arrangement: a third, not wide \(the unit is not right of the arc, words stand under the base\), not upright \(/)
    const turns = ruleRow(win, { zero: onWide(wide()), second: onUpright(upright()) })
    expect(turns).toMatchObject({ arr: 'WIDE/UPRIGHT', third: 1, bad: 1, faults: ['arrangement: its states stand in WIDE and UPRIGHT'] })
    // A jump of the still to a neighbour, a picture without a base, insets the browser did not take.
    const jump = ruleRow(win, { zero: onWide(wide()) }, { steps: [calm, { way: 'higher', by: 33, turns: false, jump: true }] })
    expect(jump).toMatchObject({ jumps: 1, bad: 1, faults: ['off: one px higher the glass\'s radius changes by 33 px'] })
    expect(ruleLine(jump)).toContain('amount 1.000 (wider 0.2; higher 33 JUMP) |')
    expect(ruleLine(ruleRow(win, { zero: onWide(wide()) }, { steps: [{ way: 'wider', by: 40, turns: true, jump: false }] }))).toContain('(wider 40, the arrangement turns) |')
    expect(ruleRow(win, { zero: onWide(wide()) }, { base: false })).toMatchObject({ bad: 1, faults: ['no base found in the picture'] })
    const [phone] = windowsOf('844x390@3+0+47+21+47')
    expect(ruleRow(phone, { zero: onWide(wide()) }, { told: { top: 0, right: 47, bottom: 21, left: 47 } })).toMatchObject({ name: '844x390@3+0+47+21+47', bad: 0 })
    expect(ruleRow(phone, { zero: onWide(wide()) }, { told: { top: 0, right: 0, bottom: 0, left: 0 } })).toMatchObject({ bad: 1, faults: ['the browser did not take the insets: the page reads 0, 0, 0, 0'] })
  })

  it('the floors follow the window: 24 px below, 16 or 24 px at the other edges, an inset where it is larger, and the letters', () => {
    expect(RULE).toEqual({ lower: 24, side: 16, sideFrom: 600, sideWide: 24, letter: 12, say: 14, aim: 13, apart: 10, align: 1, ring: 1.06, least: 0.5, named: 0.75, jump: 1 })
    expect(floorsOf(1280, 720)).toEqual({ top: 24, right: 24, bottom: 24, left: 24, letter: 12, say: 14, aim: null })
    expect(floorsOf(390, 844, null, 3)).toEqual({ top: 16, right: 16, bottom: 24, left: 16, letter: 12, say: 12, aim: null })
    expect(floorsOf(800, 768)).toMatchObject({ top: 24, left: 24, say: 14, aim: null })
    expect(floorsOf(600, 1024)).toMatchObject({ top: 24, left: 24, say: 14, aim: null })
    expect(floorsOf(599, 1024)).toMatchObject({ top: 16, left: 16, bottom: 24, say: 12, aim: 13 })
    expect(floorsOf(480, 320)).toMatchObject({ right: 16, say: 12, aim: 13 })
    expect(floorsOf(480, 320, null, 1.5)).toMatchObject({ aim: 13 })
    expect(floorsOf(480, 320, null, 2)).toMatchObject({ aim: null })
    expect(floorsOf(844, 390, { top: 0, right: 47, bottom: 21, left: 47 }, 3)).toEqual({ top: 16, right: 47, bottom: 24, left: 47, letter: 12, say: 12, aim: null })
    expect(floorsOf(390, 844, { top: 59, right: 0, bottom: 34, left: 0 }, 3)).toMatchObject({ top: 59, right: 16, bottom: 34, left: 16 })
  })

  it('the windows of the rule: a fresh reader’s 22, the windows of its three findings, and phones with insets', () => {
    expect(windowsOf('844x390@3+0+47+21+47,960x540,915x412@2.625')).toEqual([
      { w: 844, h: 390, ratio: 3, insets: { top: 0, right: 47, bottom: 21, left: 47 } },
      { w: 960, h: 540, ratio: 1, insets: null },
      { w: 915, h: 412, ratio: 2.625, insets: null },
    ])
    expect(() => windowsOf('844x390@')).toThrow(/is no window/)
    expect(() => windowsOf('844x390+47')).toThrow(/is no window/)
    expect([...READ, ...TORN, ...COLUMNS, ...CUT, ...INSET].map(windowName).join(',')).toBe([...READ, ...TORN, ...COLUMNS, ...CUT, ...INSET].map((win) => windowName(windowsOf(windowName(win))[0])).join(','))
    expect([READ.length, TORN.length, COLUMNS.length, CUT.length, INSET.length]).toEqual([22, 16, 6, 8, 4])
    expect(TORN.map(windowName).join(',')).toBe('844x390@3,568x320@2,932x430@3,740x360@3,800x360@3,915x412@2.625,896x414@2,736x414@3,812x375@3,653x280@3,960x540,844x340@3,750x340@3,812x325@3,932x380@3,667x325@2')
    expect(COLUMNS.map(windowName).join(',')).toBe('320x480,480x320,360x340,393x400,412x450,500x400')
    expect(CUT.map(windowName).join(',')).toBe('800x768,780x768,790x768,810x768,820x768,830x768,800x790,800x750')
    const names = ruleWindows().map(windowName)
    expect(names).toHaveLength(51)
    expect(new Set(names).size).toBe(51)
    for (const win of [...READ, ...TORN, ...COLUMNS, ...CUT, ...INSET]) expect(names).toContain(windowName(win))
    // The ten windows that keep their look are among the 22.
    expect(PREMIUM.map(([w, h]: number[]) => `${w}x${h}`).join(',')).toBe('1280x720,1366x768,1920x1080,2560x1080,390x844,320x568,540x960,600x1024,800x1280,1080x1920')
    for (const [w, h] of PREMIUM) expect(READ.some((read: { w: number; h: number }) => read.w === w && read.h === h)).toBe(true)
  })

  it('names a fresh reader’s three findings where the rows count them, and only where every window of them was asked for', () => {
    const torn = onWide(put(put(wide(), W.number, { x: 8, r: 93 }), W.per, { x: 98, r: 148 }))
    const two = onUpright(put(put(upright(), U.body, { x: 30, r: 193.5 }), U.body3, { x: 195, r: 360, y: 650, b: 672 }))
    const cut = onWide(put(wide(), W.thanks, { y: 698, b: 722, lb: 720.4 }))
    const other = onWide(put(wide(), W.head, { lx: -0.5 }))
    expect([torn.torn, two.cols, cut.cutThanks, other.cutThanks, other.cut]).toEqual([true, true, true, false, 1])
    const rowsOf = (a: unknown, b: unknown, c: unknown) => [...TORN.map((win) => ruleRow(win, { zero: a })), ...COLUMNS.map((win) => ruleRow(win, { zero: b })), ...CUT.map((win) => ruleRow(win, { zero: c }))]
    expect(foundOf(rowsOf(torn, two, cut))).toEqual({ torn: 16, tornOf: 16, columns: 6, columnsOf: 6, cut: 8, cutOf: 8 })
    expect(foundOf(rowsOf(onWide(wide()), onUpright(upright()), onWide(wide())))).toEqual({ torn: 0, tornOf: 16, columns: 0, columnsOf: 6, cut: 0, cutOf: 8 })
    // Each finding by its own mark: a cut headline is no cut thanks, a torn unit no pair of columns.
    expect(foundOf(rowsOf(two, torn, other))).toEqual({ torn: 0, tornOf: 16, columns: 0, columnsOf: 6, cut: 0, cutOf: 8 })
    expect(foundOf(rowsOf(torn, two, cut).slice(1))).toBeNull()
    expect(foundOf([])).toBeNull()
  })
})
