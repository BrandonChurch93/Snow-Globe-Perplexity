#!/usr/bin/env node
// The pre-loader's fit, measured in a real browser on the built page (Order 694).
//
//   node tools/loaderfit.mjs [--part=sweep,fresh,stills,notice,first,load,tab,scripts] [--sizes=1280x720,390x844]
//                            [--dist=dist] [--before=<dist of another head>] [--out=out/loaderfit]
//
// What it holds, for every window it is led through:
//   meet     text boxes of the loader that meet the arc round the glass (and so the glass in it) or the base   (0)
//   near     text boxes nearer to them than the clear margin (8px, or 3 hundredths of the glass's radius)      (0)
//   clip     text boxes cut by the window                                                                     (0)
//   over     pairs of text lines whose letters lie on each other                                              (0)
//   moved    px by which the coming of the second load's line moves any other word                            (0)
//   lines    lines the step at work stands in (1 at every window of at least 320 by 320 px)
//   least    the smallest letter, px
//   gone     the owner's words that gave way (none at a window of at least 320 by 320 px)
//
// A text box is a line of a text node as the browser laid it out (Range.getClientRects), so a paragraph of three lines
// is three boxes. The arc is the box of the arc's own node. THE BASE IS MEASURED FROM THE PICTURE: the page is
// photographed with the loader out of sight, and the base's box is where the picture has the two gold rims of the
// base under the glass (rows whose pixels are warmer than the room's, see `baseOf`). No number of the page's code is
// copied: where the code told the loader a wrong row, the words would stand on the picture's base and be counted.
//
// The parts:
//   sweep    one page whose scripts are held, led through the windows by resizing (the windows of SWEEP and NAMED).
//            At each: a first and a second load, at 30 with a step that names a season and at 100 with the widest
//            step. The number and the step are SET BY THE TOOL; the layout is the page's own.
//   fresh    at each window of NAMED a fresh load with the scripts held: the boxes of the fresh load against the boxes
//            after resizing to that window (equal within 1px), the base measured from that picture again, and the
//            pixels of glass and base with the loader's shade on against the bare picture (no shade lies over them).
//   stills   pictures of the windows of --stills (or of NAMED) with the measured boxes drawn on them. Each still is
//            a row as well: what it shows is counted as in the sweep, printed and written down with the rest.
//   notice   the notice of a page that stays on its still (src/ui/cannot.ts), in both its words: a page that is given
//            no WebGL2, and the same page in a tab that drew the globe before. Asked for by name; see `noticePart`.
//   first    the first paint: at each window of NAMED a fresh load with the scripts held, a first and a second one,
//            watched by the page's own frames from the first on. The loader is shown and told the glass in the first
//            frame, and no box of its text moves after it. Asked for by name; see `firstPart`.
//   load     the true loads, at the windows of LOADS: no request is held and nothing the loader shows is set, the
//            page counts to 100 by itself. Every state it shows is counted as in the sweep; when it told its loader
//            to go and when the nodes went is read as the page wrote it. The leaving itself is held frame by frame
//            against the curves of its transitions on the held page, SET BY THE TOOL as the loader's script sets it;
//            with --before=<dist of another head> it is held against that page's leaving as well. Asked for by name;
//            see `loadPart`.
//   tab      the tab: the title read from the document, the icon read from its link and drawn by the browser at 16
//            and at 32px on light and on dark strips (tab.png). With it the name the canvas carries for a reader,
//            read from the document: the piece has one name. Asked for by name; see `tabPart`.
//   scripts  no script that the built page sends opens an expression that looks behind itself: every script of the
//            built folder and the page's own text are read as they stand, and every script the page names must be one
//            of them. No page is opened for it. Asked for by name; see `scriptsPart`.
//
// THE LAST LINE says `all rows hold` only where no row of any part that ran counted against it: no meet, no near, no
// clip and no other fault (`failedOf`, `wordOf`). Else it says `FAILED: n rows`, and the tool ends with 1.
//
// Nothing is written but under --out. The page is the one in --dist: run `npm run build` first.
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { launch } from './lib/browser.mjs'
import { serve } from './lib/server.mjs'
import { rel } from './lib/paths.mjs'

const KNOWN = ['part', 'sizes', 'dist', 'out', 'stills', 'before']
const args = process.argv.slice(2)
/** The tool is run with the switches it knows and with no other. */
function knownSwitches() {
  for (const a of args) {
    const m = /^--([a-z]+)=(.+)$/.exec(a)
    if (!m || !KNOWN.includes(m[1])) {
      console.error(`loaderfit: ${a} is no switch of this tool. It knows: ${KNOWN.map((k) => `--${k}=`).join(' ')}`)
      process.exit(2)
    }
  }
}
const opt = (k, d) => {
  const a = args.find((x) => x.startsWith(`--${k}=`))
  return a ? a.slice(k.length + 3) : d
}
const sizesOf = (text) => text.split(',').filter(Boolean).map((s) => s.split('x').map(Number))

/** The windows the order names. */
export const NAMED = sizesOf('1280x720,1920x1080,1024x768,768x1024,390x844,667x375,1080x1920,562x375,563x375,375x375,480x270,320x180,1280x900,320x568,568x320,740x360,820x1180,1180x820')
/** More windows that are real phones and tablets, and the small squares. */
export const MORE = sizesOf('540x960,600x1024,800x1280,320x320,320x400,320x480,360x640,412x915,430x932,720x1280,1024x1366,1366x1024,844x390,932x430,320x240,400x300,640x360,2560x1440')
/** The sweep: every width against every shape from 9 to 21 up to 21 to 9, where the window is at least 180px high. */
const WIDTHS = [320, 360, 390, 430, 480, 540, 600, 667, 720, 768, 820, 900, 1024, 1180, 1280, 1366, 1440, 1600, 1920, 2560]
const SHAPES = [9 / 21, 9 / 19.5, 9 / 16, 5 / 8, 2 / 3, 3 / 4, 4 / 5, 1, 5 / 4, 4 / 3, 3 / 2, 16 / 10, 16 / 9, 2, 21 / 9]
export function sweepWindows() {
  const seen = new Set()
  const out = []
  const add = ([w, h]) => {
    const key = `${w}x${h}`
    if (h < 180 || seen.has(key)) return
    seen.add(key)
    out.push([w, h])
  }
  NAMED.forEach(add)
  MORE.forEach(add)
  for (const w of WIDTHS) for (const s of SHAPES) add([w, Math.round(w / s)])
  return out
}

/** The clear margin the loader keeps (src/loader/look.ts, `MARGIN`), in the tool's own numbers: tests/loader-fit.test.ts holds the two equal. */
export const CLEAR = { px: 8, ofArc: 0.03 / 1.06 }
/** The states a window is measured in. The widest step is found in the page's own type before the sweep. */
const STEP_30 = 'Preparing the light \u00b7 Summer'

/**
 * The base's box in a photograph of the picture under the glass. `rgb` is the raw picture (3 bytes a pixel) of the
 * rows from the arc's middle down, `ax` the arc's middle in it, `ar` the arc's radius. A row is warm where more than
 * a third of its pixels across the middle of the base are redder than blue by 12 of 255: the base's two gold rims are,
 * and neither the room, the frost nor the floor is. The lower rim's last warm row is where the base ends; the upper
 * rim's first is where it begins; it is as wide as the warm pixels of the lower rim reach from the middle.
 */
export function baseOf(rgb, width, height, ax, ar) {
  const warm = (x, y) => {
    const i = (y * width + x) * 3
    return rgb[i] - rgb[i + 2] > 12
  }
  const x0 = Math.max(0, Math.round(ax - 0.8 * ar))
  const x1 = Math.min(width - 1, Math.round(ax + 0.8 * ar))
  const share = new Float64Array(height)
  for (let y = 0; y < height; y++) {
    let n = 0
    for (let x = x0; x <= x1; x++) if (warm(x, y)) n++
    share[y] = n / Math.max(1, x1 - x0 + 1)
  }
  // The lower rim: the warmest row under the glass's lowest row, with the warm rows about it. A rim's rows are warm
  // but for a dip of a few rows where its cord lies in shade: a run of rows goes on over gaps under a thirtieth of the arc.
  let best = -1
  for (let y = Math.min(height - 1, Math.round(ar * 0.94)); y < Math.min(height, Math.round(ar * 2.2)); y++) if (best < 0 || share[y] > share[best]) best = y
  if (best < 0 || share[best] < 0.3) return null
  const bar = share[best] / 3
  const dip = Math.max(3, Math.round(ar / 30))
  const run = (from, step) => {
    let end = from
    for (let y = from + step, miss = 0; y >= 0 && y < height && miss <= dip; y += step) {
      if (share[y] >= bar) {
        end = y
        miss = 0
      } else miss++
    }
    return end
  }
  const bottom = run(best, 1)
  const rim = run(best, -1)
  // The upper rim: the warmest row between the glass's lowest part and the lower rim, with the warm rows about it. The
  // base begins with its first row. (The carving between the rims is warm too, but less so than a rim.)
  let upper = -1
  for (let y = Math.round(ar * 0.75); y < rim - dip - 2; y++) if (upper < 0 || share[y] > share[upper]) upper = y
  const top = upper >= 0 && share[upper] >= bar ? run(upper, -1) : rim
  // As wide as the lower rim reaches from the middle, over gaps no wider than a fortieth of the arc; and as wide on
  // either side, since snow lies on one end of the rim in some pictures and the base is round.
  const gap = Math.max(2, Math.round(ar / 40))
  let reach = 0
  for (let y = rim; y <= bottom; y++) {
    for (const step of [-1, 1]) {
      for (let x = Math.round(ax), miss = 0; x >= 0 && x < width && miss <= gap; x += step) {
        if (warm(x, y)) {
          miss = 0
          reach = Math.max(reach, Math.abs(x - ax))
        } else miss++
      }
    }
  }
  const left = Math.max(0, Math.floor(ax - reach))
  const right = Math.min(width - 1, Math.ceil(ax + reach))
  return { left, top, right: right + 1, bottom: bottom + 1 }
}

/** What the page is asked, in the page: the loader's text boxes, the arc's box and what the loader says of itself. */
function inPage() {
  const pre = document.getElementById('pre')
  if (!pre || pre.hidden) return null
  const ring = document.getElementById('pre-ring')
  const at = ring.getBoundingClientRect()
  const tip = ring.querySelector('.pre-tip>i')
  const boxes = []
  const gone = []
  const pen = document.createElement('canvas').getContext('2d')
  const walk = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT)
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    if (!t.textContent.trim()) continue
    const el = t.parentElement
    const word = (el.closest('p')?.className ?? '').replace('pre-', '')
    const s = getComputedStyle(el)
    const range = document.createRange()
    range.selectNodeContents(t)
    const rects = [...range.getClientRects()].filter((b) => b.width > 0.5 && b.height > 0.5)
    if (s.visibility === 'hidden' || !rects.length) {
      if (!gone.includes(word)) gone.push(word)
      continue
    }
    // Where the letters themselves stand in the line's box, as the face draws them (the box is higher than its letters).
    pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
    const ink = pen.measureText(s.textTransform === 'uppercase' ? t.textContent.trim().toUpperCase() : t.textContent.trim())
    for (const b of rects) boxes.push({ word, text: t.textContent.slice(0, 18), x: b.left, y: b.top, r: b.right, b: b.bottom, px: parseFloat(s.fontSize), iy: b.top + ink.fontBoundingBoxAscent - ink.actualBoundingBoxAscent, ib: b.top + ink.fontBoundingBoxAscent + ink.actualBoundingBoxDescent })
  }
  return {
    w: innerWidth,
    h: innerHeight,
    arc: { x: at.left + at.width / 2, y: at.top + at.height / 2, r: ring.offsetWidth / 2 + (tip ? tip.offsetWidth / 2 : 0), line: ring.offsetWidth / 2 },
    boxes,
    gone,
    again: pre.dataset.again !== undefined,
  }
}

const setState = ({ n, step, again }) => {
  document.getElementById('pre-n').textContent = String(n)
  document.getElementById('pre-step').textContent = step
  const pre = document.getElementById('pre')
  if (again) pre.dataset.again = '1'
  else delete pre.dataset.again
}

const frames = (page, n = 2) => page.evaluate((k) => new Promise((done) => {
  const step = (left) => (left ? requestAnimationFrame(() => step(left - 1)) : done())
  step(k)
}), n)

/** The picture is the still of this window, alone and whole: the still before it is gone, and every copy of it has come and is drawn. */
const pictureIn = (page) =>
  page
    .evaluate(async () => {
      const box = document.getElementById('first')
      const whole = () => box && box.children.length === 1 && [...box.querySelectorAll('img')].every((img) => img.complete && img.naturalWidth > 0)
      for (let i = 0; i < 160 && !whole(); i++) await new Promise((r) => setTimeout(r, 50))
      if (box) await Promise.all([...box.querySelectorAll('img')].map((img) => img.decode().catch(() => {})))
      // The sharp still comes in by a fade over the soft one: the picture is whole when nothing in it is on its way.
      const still = () => !box || !box.getAnimations || box.getAnimations({ subtree: true }).length === 0
      for (let i = 0; i < 100 && !still(); i++) await new Promise((r) => setTimeout(r, 50))
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    })
    .catch(() => {})

/** The base's box, measured from a photograph of the page's picture from the arc's middle down, with the loader out of sight. */
async function basePhoto(page, arc, w, h) {
  await page.evaluate(() => (document.getElementById('pre').style.visibility = 'hidden'))
  await frames(page, 2)
  const x = Math.max(0, Math.floor(arc.x - arc.r * 1.5))
  const y = Math.max(0, Math.floor(arc.y))
  const clip = { x, y, width: Math.min(w, Math.ceil(arc.x + arc.r * 1.5)) - x, height: h - y }
  const png = await page.screenshot({ clip })
  await page.evaluate(() => (document.getElementById('pre').style.visibility = ''))
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const box = baseOf(data, info.width, info.height, arc.x - x, arc.r)
  return box ? { left: box.left + x, top: box.top + y, right: box.right + x, bottom: box.bottom + y } : null
}

/** How far a box is from a disc and from a box: under 0 where they meet. */
const fromDisc = (b, c) => Math.hypot(Math.max(b.x, Math.min(c.x, b.r)) - c.x, Math.max(b.y, Math.min(c.y, b.b)) - c.y) - c.r
const fromBox = (b, q) => {
  const dx = Math.max(q.left - b.r, b.x - q.right, 0)
  const dy = Math.max(q.top - b.b, b.y - q.bottom, 0)
  return dx === 0 && dy === 0 ? -Math.min(b.r - q.left, q.right - b.x, b.b - q.top, q.bottom - b.y) : Math.hypot(dx, dy)
}

/** The counts of one state of one window. */
export function judge(info, base) {
  const margin = Math.max(CLEAR.px, info.arc.r * CLEAR.ofArc)
  // Glass or base: the arc's disc, and under its middle row all that is as wide as the base, down to the base's last
  // row. So the count does not hang on the row where the picture's upper rim was found.
  const under = base ? { ...base, top: Math.min(base.top, info.arc.y) } : null
  let meet = 0
  let near = 0
  let clip = 0
  let least = Infinity
  let clear = Infinity
  let nearest = ''
  for (const b of info.boxes) {
    least = Math.min(least, b.px)
    const d = Math.min(fromDisc(b, info.arc), under ? fromBox(b, under) : Infinity)
    if (d < clear) nearest = `${b.word} "${b.text}" ${b.x.toFixed(1)},${b.y.toFixed(1)}-${b.r.toFixed(1)},${b.b.toFixed(1)}`
    clear = Math.min(clear, d)
    if (d < 0) meet++
    else if (d < margin - 0.05) near++
    if (b.x < -0.05 || b.y < -0.05 || b.r > info.w + 0.05 || b.b > info.h + 0.05) clip++
  }
  const pairs = []
  const ink = info.boxes.map((b) => ({ ...b, y: b.iy, b: b.ib }))
  for (let i = 0; i < ink.length; i++) for (let j = i + 1; j < ink.length; j++) if (Math.min(ink[i].r, ink[j].r) - Math.max(ink[i].x, ink[j].x) > 0.5 && Math.min(ink[i].b, ink[j].b) - Math.max(ink[i].y, ink[j].y) > 0.5) pairs.push(`${ink[i].text} | ${ink[j].text}`)
  const over = pairs.length
  const lines = new Set(info.boxes.filter((b) => b.word === 'step').map((b) => Math.round(b.y))).size
  return { meet, near, clip, over, lines, least: Number.isFinite(least) ? +least.toFixed(2) : 0, clear: +clear.toFixed(1), margin: +margin.toFixed(1), nearest, gone: info.gone, ...(over ? { pairs } : {}) }
}

/** By how much the boxes of two states differ, word for word; the line of a second load is left out. */
export function moved(a, b) {
  const of = (info) => info.boxes.filter((x) => x.word !== 'again')
  const [p, q] = [of(a), of(b)]
  if (p.length !== q.length) return Infinity
  let most = 0
  p.forEach((x, i) => {
    for (const k of ['x', 'y', 'r', 'b']) most = Math.max(most, Math.abs(x[k] - q[i][k]))
  })
  return +most.toFixed(2)
}

/** Where a word stands against the globe: over the arc, under the base, or beside. */
function placeOf(info, base, word) {
  const own = info.boxes.filter((b) => b.word === word)
  if (!own.length) return '-'
  if (own.every((b) => b.b <= info.arc.y - info.arc.r)) return 'o'
  if (own.every((b) => b.y >= (base ? base.bottom : info.arc.y + info.arc.r))) return 'u'
  if (own.every((b) => b.r <= info.arc.x)) return 'l'
  if (own.every((b) => b.x >= info.arc.x)) return 'r'
  return '?'
}

async function open(browser, url, [w, h], ...inits) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)))
  for (const init of inits) if (init) await context.addInitScript(init)
  // The page's scripts are held: the loader stands, and the tool says what it shows.
  await page.route('**/assets/*.js', () => new Promise(() => {}))
  await page.goto(url, { waitUntil: 'commit' })
  await page.waitForFunction(() => document.getElementById('pre') && !document.getElementById('pre').hidden, null, { timeout: 15000 })
  await page.evaluate(() => document.fonts.ready)
  await frames(page, 2)
  return { context, page, errors }
}

/** The step that is widest in the step's own type, among all that the page can show: every step, with every name it can carry. */
async function widestStep(page, steps) {
  return page.evaluate((all) => {
    const el = document.getElementById('pre-step')
    const was = el.textContent
    const probe = document.createElement('span')
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap'
    el.append(probe)
    let best = { text: '', em: 0 }
    for (const text of all) {
      probe.textContent = text
      const em = probe.getBoundingClientRect().width / parseFloat(getComputedStyle(el).fontSize)
      if (em > best.em) best = { text, em: +em.toFixed(3) }
    }
    probe.remove()
    el.textContent = was
    return best
  }, steps)
}

/** Every step the page can show: the steps of the source, each with every name a step is given. */
function stepsOfSource() {
  const src = fs.readFileSync(rel('src', 'loader', 'look.ts'), 'utf8')
  const block = /export const STEPS = \{([\s\S]*?)\n\} as const/.exec(src)?.[1] ?? ''
  const texts = [...block.matchAll(/: '([^']*)'/g)].map((m) => m[1].replace(/\\u00b7/g, '\u00b7'))
  const names = ['Winter', 'Spring', 'Summer', 'Fall']
  return texts.flatMap((t) => (t.includes('%s') ? names.map((n) => t.replace('%s', n)) : [t]))
}

async function measure(page, [w, h], widest) {
  const first = await page.evaluate(inPage)
  if (!first) throw new Error(`no loader at ${w}x${h}`)
  // A picture that is still coming (a still that changes with the window) shows no base, or shows it in part: it is
  // photographed again until the base is whole, as wide as the glass at the least and ending under it.
  let base = null
  for (let i = 0; i < 8; i++) {
    base = await basePhoto(page, first.arc, w, h)
    if (base && base.right - base.left > first.arc.r && base.bottom > first.arc.y + first.arc.r) break
    await new Promise((r) => setTimeout(r, 300))
  }
  const states = {}
  for (const [name, state] of [
    ['first30', { n: 30, step: STEP_30, again: false }],
    ['second30', { n: 30, step: STEP_30, again: true }],
    ['first100', { n: 100, step: widest, again: false }],
    ['second100', { n: 100, step: widest, again: true }],
  ]) {
    await page.evaluate(setState, state)
    await frames(page, 1)
    states[name] = await page.evaluate(inPage)
  }
  const row = { w, h, arc: first.arc, base, foot: base ? +((base.bottom - first.arc.y) / first.arc.r).toFixed(3) : null }
  for (const [name, info] of Object.entries(states)) row[name] = judge(info, base)
  row.moved = Math.max(moved(states.first30, states.second30), moved(states.first100, states.second100))
  row.order = ['head', 'body', 'num', 'step', 'thanks'].map((word) => placeOf(states.first100, base, word)).join('')
  return { row, states }
}

const worst = (row, key) => Math.max(...['first30', 'second30', 'first100', 'second100'].map((s) => row[s][key]))
const lineOf = (row) => {
  const least = Math.min(...['first30', 'second30', 'first100', 'second100'].map((s) => row[s].least))
  const clear = Math.min(...['first30', 'second30', 'first100', 'second100'].map((s) => row[s].clear))
  const gone = [...new Set(['first30', 'second30', 'first100', 'second100'].flatMap((s) => row[s].gone.filter((g) => g !== 'again' || s.startsWith('second'))))]
  return `${`${row.w}x${row.h}`.padEnd(10)} meet ${worst(row, 'meet')} near ${worst(row, 'near')} clip ${worst(row, 'clip')} over ${worst(row, 'over')} moved ${row.moved} lines ${worst(row, 'lines')} least ${least.toFixed(2)} clear ${clear.toFixed(1)}/${row.first30.margin} base ${row.base ? `${row.base.left},${row.base.top}-${row.base.right},${row.base.bottom}` : 'NOT FOUND'} foot ${row.foot} order ${row.order}${gone.length ? ` gone ${gone.join('+')}` : ''}`
}

/** What a row of the loader counts against it: a box on glass, base or arc or inside the margin, cut or on another, a word moved, no base found, and at a window of at least 320 by 320 px a step in two lines or a word that gave way. */
const badRow = (row) => worst(row, 'meet') + worst(row, 'near') + worst(row, 'clip') + worst(row, 'over') + (row.moved > 0.01 ? 1 : 0) + (row.base ? 0 : 1) + (row.w >= 320 && row.h >= 320 && (worst(row, 'lines') !== 1 || lineOf(row).includes(' gone ')) ? 1 : 0)

/** How many of these rows of the loader count something against them. */
export function failedOf(rows) {
  return rows.filter((row) => badRow(row) > 0).length
}

/** The tool's last word: all rows hold only where none of them failed. */
export function wordOf(failed) {
  return failed ? `FAILED: ${failed} rows` : 'all rows hold'
}

/** A still of the window with the measured boxes drawn: the arc, the base as the picture has it, and every text box. */
async function still(page, info, base, file) {
  const png = await page.screenshot()
  const margin = Math.max(CLEAR.px, info.arc.r * CLEAR.ofArc)
  const marks = [
    `<circle cx="${info.arc.x}" cy="${info.arc.y}" r="${info.arc.r}" fill="none" stroke="#ffd400" stroke-width="1.5"/>`,
    `<circle cx="${info.arc.x}" cy="${info.arc.y}" r="${info.arc.r + margin}" fill="none" stroke="#ffd400" stroke-width="1" stroke-dasharray="4 4"/>`,
    base ? `<rect x="${base.left}" y="${base.top}" width="${base.right - base.left}" height="${base.bottom - base.top}" fill="none" stroke="#ff3ea5" stroke-width="1.5"/>` : '',
    base ? `<rect x="${base.left - margin}" y="${base.top - margin}" width="${base.right - base.left + 2 * margin}" height="${base.bottom - base.top + 2 * margin}" fill="none" stroke="#ff3ea5" stroke-width="1" stroke-dasharray="4 4"/>` : '',
    ...info.boxes.map((b) => `<rect x="${b.x}" y="${b.y}" width="${b.r - b.x}" height="${b.b - b.y}" fill="none" stroke="#38e8ff" stroke-width="1"/>`),
  ]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${info.w}" height="${info.h}">${marks.join('')}</svg>`
  await sharp(png).composite([{ input: Buffer.from(svg), left: 0, top: 0 }]).png().toFile(file)
}

// The notice (Order 694, N1 to N4).

/** The windows at which the notice is met on a fresh load, in each of its ways of coming. */
export const NOTICE_FRESH = sizesOf('1280x720,390x844,562x375,1280x900')
/** The least contrast of the notice's letters against what lies behind them, and the least height of its button, px. */
export const NOTICE = { contrast: 4.5, button: 44, letter: 12 }

/** The name under which a tab keeps that it drew the globe before (src/app/lost.ts, `MEMORY`), read out of the source. */
function memoryOfSource() {
  return /export const MEMORY = '([^']+)'/.exec(fs.readFileSync(rel('src', 'app', 'lost.ts'), 'utf8'))?.[1] ?? ''
}

/**
 * Set before the page's first script: a browser that gives the page no WebGL2, the tab's memory of an earlier load
 * where the words of a stopped globe are asked for, the animation interface taken away where the row says so, and a
 * watch that writes down at every frame how much of the loader's words and of the notice is painted (under 0: not in
 * the page).
 */
const noGlobe = ({ memory, animate }) => {
  const real = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    return kind === 'webgl2' ? null : real.call(this, kind, ...rest)
  }
  if (memory) {
    try {
      sessionStorage.setItem(memory, String(Date.now()))
    } catch {
      // A page without a memory says the other words, and the row fails by them.
    }
  }
  if (!animate) delete Element.prototype.animate
  // How much of a node is painted: its own opacity times that of all it stands in, 0 where it is not shown.
  const painted = (el) => {
    let o = 1
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const s = getComputedStyle(e)
      if (s.display === 'none' || (e === el && s.visibility === 'hidden')) return 0
      o *= parseFloat(s.opacity)
    }
    return o
  }
  const seen = (window.fitFrames = [])
  const frame = (t) => {
    const pre = document.getElementById('pre')
    const col = pre && !pre.hidden ? pre.querySelector('.pre-col') : null
    const says = document.querySelector('.says')
    seen.push([+t.toFixed(1), pre ? (col ? painted(col) : 0) : -1, says ? painted(says) : -1])
    if (seen.length < 3000) requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

/**
 * What the frames of a page say of the loader's words and of the notice. A frame is [ms, words, notice]: how much of
 * each is painted, under 0 where it is not in the page. `both` counts the frames in which both are painted at all,
 * `most` is the most that the fainter of the two had in any frame; the times are counted from the frame in which the
 * notice came into the page: when the loader's words began to fade, when they were out, when the notice was first seen
 * and when it was whole, and when the loader's nodes had gone.
 */
export function seenTogether(frames) {
  const shown = (v) => v > 0.004
  const at = frames.findIndex((f) => f[2] >= 0)
  if (at < 0) return null
  const after = frames.slice(at)
  const ms = (f) => (f ? Math.round(f[0] - frames[at][0]) : null)
  let both = 0
  let most = 0
  for (const [, words, notice] of frames) {
    if (shown(words) && shown(notice)) both++
    most = Math.max(most, Math.min(Math.max(words, 0), Math.max(notice, 0)))
  }
  return {
    frames: frames.length,
    before: frames.slice(0, at).filter((f) => shown(f[1])).length,
    both,
    most: +most.toFixed(3),
    fades: ms(after.find((f) => f[1] < 0.999)),
    wordsOut: ms(after.find((f) => !shown(f[1]))),
    comes: ms(after.find((f) => shown(f[2]))),
    whole: ms(after.find((f) => f[2] >= 0.999)),
    loaderGone: ms(after.find((f) => f[1] < 0)),
  }
}

/** The relative luminance of a colour of 0 to 255 a channel (WCAG 2). */
const luminance = (r, g, b) => {
  const lin = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/**
 * The contrast of letters against the picture behind them. `rgb` is the raw picture (3 bytes a pixel) with the letters
 * out of it, `ink` the letters' colour [r, g, b, alpha], `box` where they stand. The ink lies over each pixel with its
 * own alpha, and `least` is the contrast at the pixel where it is lowest. `lo` and `hi` are the darkest and the
 * lightest pixel behind the letters, the mean of the three channels.
 */
export function contrastOn(rgb, width, height, ink, box) {
  let least = Infinity
  let lo = 255
  let hi = 0
  for (let y = Math.max(0, Math.floor(box.y)); y < Math.min(height, Math.ceil(box.b)); y++) {
    for (let x = Math.max(0, Math.floor(box.x)); x < Math.min(width, Math.ceil(box.r)); x++) {
      const i = (y * width + x) * 3
      const behind = luminance(rgb[i], rgb[i + 1], rgb[i + 2])
      const letter = luminance(...[0, 1, 2].map((k) => ink[3] * ink[k] + (1 - ink[3]) * rgb[i + k]))
      least = Math.min(least, (Math.max(letter, behind) + 0.05) / (Math.min(letter, behind) + 0.05))
      const level = (rgb[i] + rgb[i + 1] + rgb[i + 2]) / 3
      lo = Math.min(lo, level)
      hi = Math.max(hi, level)
    }
  }
  return { least: Number.isFinite(least) ? +least.toFixed(2) : 0, lo: Math.round(lo), hi: Math.round(hi) }
}

/** What the page is asked of its notice, in the page: the lines of its words and its button as the browser laid them out, and what the page carries for it. */
function noticeIn() {
  const line = document.querySelector('.says')
  if (!line) return null
  const colour = (text) => {
    const v = (/rgba?\(([^)]+)\)/.exec(text)?.[1] ?? '0,0,0,1').split(/[\s,/]+/).filter(Boolean).map(Number)
    return [v[0], v[1], v[2], v[3] ?? 1]
  }
  const boxes = []
  const pen = document.createElement('canvas').getContext('2d')
  const words = line.querySelector('.says-words')
  const walk = document.createTreeWalker(words ?? line, NodeFilter.SHOW_TEXT)
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    if (!t.textContent.trim() || t.parentElement.closest('button')) continue
    const s = getComputedStyle(t.parentElement)
    const range = document.createRange()
    range.selectNodeContents(t)
    pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`
    const ink = pen.measureText(t.textContent.trim())
    for (const b of [...range.getClientRects()].filter((b) => b.width > 0.5 && b.height > 0.5)) {
      // Where the letters themselves stand in the line's box, as the face draws them (the box is higher than its letters).
      boxes.push({ word: 'says', text: t.textContent.slice(0, 18), x: b.left, y: b.top, r: b.right, b: b.bottom, px: parseFloat(s.fontSize), iy: b.top + ink.fontBoundingBoxAscent - ink.actualBoundingBoxAscent, ib: b.top + ink.fontBoundingBoxAscent + ink.actualBoundingBoxDescent, ink: colour(s.color), at: { x: b.left, y: b.top, r: b.right, b: b.bottom } })
    }
  }
  const buttons = [...line.querySelectorAll('button')]
  for (const again of buttons) {
    const b = again.getBoundingClientRect()
    const s = getComputedStyle(again)
    const range = document.createRange()
    range.selectNodeContents(again)
    const t = range.getBoundingClientRect()
    // The button is its whole box, rim and all; its letters are read where they stand in it.
    boxes.push({ word: 'again', text: again.textContent, x: b.left, y: b.top, r: b.right, b: b.bottom, px: parseFloat(s.fontSize), iy: b.top, ib: b.bottom, ink: colour(s.color), at: { x: t.left, y: t.top, r: t.right, b: t.bottom } })
  }
  const at = line.getBoundingClientRect()
  const sheets = [...document.querySelectorAll('style#says-css')]
  const loaderSheet = document.getElementById('pre-css')
  return {
    w: innerWidth,
    h: innerHeight,
    boxes,
    gone: [],
    lines: new Set(boxes.filter((b) => b.word === 'says').map((b) => Math.round(b.y))).size,
    words: (words ?? line).textContent,
    floor: { x: at.left, y: at.top, r: at.right, b: at.bottom },
    row: parseFloat(document.documentElement.style.getPropertyValue('--gb')),
    buttons: buttons.map((b) => ({ text: b.textContent, type: b.getAttribute('type'), high: b.getBoundingClientRect().height })),
    names: line.className,
    role: line.getAttribute('role'),
    styled: [line, ...line.querySelectorAll('*')].filter((el) => el.hasAttribute('style')).length,
    painted: parseFloat(getComputedStyle(line).opacity),
    sheet: { count: sheets.length, inHead: sheets.every((el) => el.parentElement === document.head), behindLoaders: loaderSheet ? sheets[0]?.previousElementSibling === loaderSheet : null },
    loader: document.getElementById('pre') !== null,
  }
}

/** A sheet of the tool's own in the page, for one photograph; '' takes it out again. */
const toolSheet = async (page, css) => {
  await page.evaluate((text) => {
    document.getElementById('fit-sheet')?.remove()
    if (!text) return
    const el = document.createElement('style')
    el.id = 'fit-sheet'
    el.textContent = text
    document.head.append(el)
  }, css)
  await frames(page, 2)
}
const rawShot = async (page, clip) => sharp(await page.screenshot(clip ? { clip } : {})).removeAlpha().raw().toBuffer({ resolveWithObject: true })

/**
 * One window of a page that shows its notice. The glass is the box of the arc's own node on the loader's page at the
 * same window (`arc`); THE BASE IS MEASURED FROM THIS PAGE'S PICTURE, photographed at its full light with the notice
 * out of sight. Then: the boxes of the notice's lines and of its button against glass and base, as the loader's are
 * judged; the contrast of its letters against a photograph of what lies behind them; and the pixels of glass and base
 * with the notice's shade against the picture without it.
 */
async function noticeAt(page, [w, h], { arc, letters: lettersOfLoader, told }) {
  let base = null
  for (let i = 0; i < 8; i++) {
    await toolSheet(page, '#first{opacity:1!important}.says,#pre{visibility:hidden!important}')
    const x = Math.max(0, Math.floor(arc.x - arc.r * 1.5))
    const y = Math.max(0, Math.floor(arc.y))
    const { data, info } = await rawShot(page, { x, y, width: Math.min(w, Math.ceil(arc.x + arc.r * 1.5)) - x, height: h - y })
    const box = baseOf(data, info.width, info.height, arc.x - x, arc.r)
    base = box ? { left: box.left + x, top: box.top + y, right: box.right + x, bottom: box.bottom + y } : null
    if (base && base.right - base.left > arc.r && base.bottom > arc.y + arc.r) break
    await new Promise((r) => setTimeout(r, 300))
  }
  await toolSheet(page, '')
  const info = await page.evaluate(noticeIn)
  if (!info) throw new Error(`no notice at ${w}x${h}`)
  info.arc = arc
  const got = judge(info, base)
  // What lies behind the letters, and whether the notice's shade lies on glass or base: the page without the notice,
  // and the page with the notice and no letters.
  await toolSheet(page, '.says{visibility:hidden!important}')
  const without = await rawShot(page)
  await toolSheet(page, '.says-words,.says-again{color:transparent!important;transition:none!important}')
  const behind = await rawShot(page)
  await toolSheet(page, '')
  let contrast = Infinity
  let lo = 255
  let hi = 0
  for (const b of info.boxes) {
    const c = contrastOn(behind.data, behind.info.width, behind.info.height, b.ink, b.word === 'says' ? { x: b.x, y: b.iy, r: b.r, b: b.ib } : b.at)
    b.contrast = c.least
    contrast = Math.min(contrast, c.least)
    if (b.word === 'says') {
      lo = Math.min(lo, c.lo)
      hi = Math.max(hi, c.hi)
    }
  }
  let shade = 0
  for (let y = 0; y < behind.info.height; y++) {
    for (let x = 0; x < behind.info.width; x++) {
      const inGlass = Math.hypot(x + 0.5 - arc.x, y + 0.5 - arc.y) <= arc.line
      const inBase = base && x >= base.left && x < base.right && y >= base.top && y < base.bottom
      if (!inGlass && !inBase) continue
      const i = (y * behind.info.width + x) * 3
      if (Math.max(Math.abs(without.data[i] - behind.data[i]), Math.abs(without.data[i + 1] - behind.data[i + 1]), Math.abs(without.data[i + 2] - behind.data[i + 2])) > 1) shade++
    }
  }
  const letters = Math.min(...info.boxes.filter((b) => b.word === 'says').map((b) => b.px))
  return {
    w,
    h,
    base,
    ...got,
    lines: info.lines,
    letters: +letters.toFixed(2),
    lettersOfLoader: lettersOfLoader === null ? null : +lettersOfLoader.toFixed(2),
    contrast: Number.isFinite(contrast) ? contrast : 0,
    behind: [lo, hi],
    shade,
    row: info.row,
    told,
    floor: info.floor,
    buttons: info.buttons,
    names: info.names,
    role: info.role,
    styled: info.styled,
    words: info.words,
    sheet: info.sheet,
    loader: info.loader,
    boxes: info.boxes.map((b) => ({ word: b.word, text: b.text, x: +b.x.toFixed(1), y: +b.y.toFixed(1), r: +b.r.toFixed(1), b: +b.b.toFixed(1), px: +b.px.toFixed(2), contrast: b.contrast })),
  }
}

/** What fails in a row of the notice: `face` is false where the face's file was withheld and the words stand in the next face of this machine. */
export function noticeFaults(row, which, face = true) {
  const faults = []
  if (!row.base) faults.push('no base found in the picture')
  if (row.meet) faults.push(`${row.meet} on glass or base`)
  if (row.near && face) faults.push(`${row.near} inside the margin`)
  if (row.clip) faults.push(`${row.clip} cut by the window`)
  if (row.over) faults.push(`${row.over} on each other`)
  if (row.least < NOTICE.letter) faults.push(`a letter of ${row.least}px`)
  if (row.lettersOfLoader !== null && face && row.letters < row.lettersOfLoader - 0.01) faults.push(`smaller than the loader's text (${row.lettersOfLoader}px)`)
  if (row.contrast < NOTICE.contrast) faults.push(`contrast ${row.contrast}`)
  if (row.shade) faults.push(`its shade on ${row.shade}px of glass or base`)
  if (!Number.isFinite(row.row)) faults.push('no row on the root element')
  else if (Math.abs(row.row - row.told) > 0.01) faults.push(`the root's row is not the one the loader is told at this window (${row.told})`)
  else if (row.base && row.row < row.base.bottom) faults.push('the root\'s row lies over the end of the base in the picture')
  if (Math.abs(row.floor.y - row.row - CLEAR.px) > 0.51) faults.push(`the notice's floor begins at ${row.floor.y.toFixed(1)}, not ${CLEAR.px}px under the root's row`)
  if (row.styled) faults.push(`${row.styled} nodes with a style of their own`)
  if (row.sheet.count !== 1 || !row.sheet.inHead || row.sheet.behindLoaders === false) faults.push('its sheet is not once in the head behind the loader\'s')
  const want = which === 'lost' ? 1 : 0
  if (row.buttons.length !== want) faults.push(`${row.buttons.length} buttons`)
  for (const b of row.buttons) if (b.high < NOTICE.button - 0.01 || b.type !== 'button' || !/^\S+$/.test(b.text)) faults.push(`a button ${b.high}px high, type ${b.type}, "${b.text}"`)
  if (/\bsays-lost\b/.test(row.names) !== (which === 'lost')) faults.push(`the other words (${row.names})`)
  return faults
}

const noticeLine = (row) =>
  `${`${row.w}x${row.h}`.padEnd(10)} meet ${row.meet} near ${row.near} clip ${row.clip} over ${row.over} lines ${row.lines} letters ${row.letters.toFixed(2)}${row.lettersOfLoader === null ? '' : ` (loader's ${row.lettersOfLoader.toFixed(2)})`} least ${row.least.toFixed(2)} clear ${row.clear.toFixed(1)}/${row.margin} contrast ${row.contrast.toFixed(2)} behind ${row.behind[0]}..${row.behind[1]} shade ${row.shade} root's row ${Number.isFinite(row.row) ? row.row.toFixed(1) : 'NONE'} (the loader's ${Number.isFinite(row.told) ? row.told.toFixed(1) : 'NONE'}) floor from ${row.floor.y.toFixed(1)} base ${row.base ? `${row.base.left},${row.base.top}-${row.base.right},${row.base.bottom}` : 'NOT FOUND'}${row.buttons.map((b) => ` button ${b.high.toFixed(1)} high`).join('')}`

/** A still of a page that shows its notice, with the measured boxes drawn: the arc, the base as the picture has it, the notice's floor and every box of it. */
async function noticeStill(page, row, arc, file) {
  const png = await page.screenshot()
  await sharp(png).png().toFile(file)
  const margin = Math.max(CLEAR.px, arc.r * CLEAR.ofArc)
  const base = row.base
  const marks = [
    `<circle cx="${arc.x}" cy="${arc.y}" r="${arc.r}" fill="none" stroke="#ffd400" stroke-width="1.5"/>`,
    base ? `<rect x="${base.left}" y="${base.top}" width="${base.right - base.left}" height="${base.bottom - base.top}" fill="none" stroke="#ff3ea5" stroke-width="1.5"/>` : '',
    base ? `<rect x="${base.left - margin}" y="${base.top - margin}" width="${base.right - base.left + 2 * margin}" height="${base.bottom - base.top + 2 * margin}" fill="none" stroke="#ff3ea5" stroke-width="1" stroke-dasharray="4 4"/>` : '',
    `<rect x="${row.floor.x + 0.5}" y="${row.floor.y}" width="${row.floor.r - row.floor.x - 1}" height="${row.floor.b - row.floor.y - 0.5}" fill="none" stroke="#7dff8a" stroke-width="1" stroke-dasharray="2 5"/>`,
    ...row.boxes.map((b) => `<rect x="${b.x}" y="${b.y}" width="${b.r - b.x}" height="${b.b - b.y}" fill="none" stroke="#38e8ff" stroke-width="1"/>`),
  ]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${row.w}" height="${row.h}">${marks.join('')}</svg>`
  await sharp(png).composite([{ input: Buffer.from(svg), left: 0, top: 0 }]).png().toFile(file.replace(/\.png$/, '-boxes.png'))
}

/** A page that is given no WebGL2 and shows its notice: in a tab that drew the globe before (`lost`) or in one that never did (`cannot`). Its scripts run. */
async function openNotice(browser, url, [w, h], which, { animate = true, reduced = false, face = true } = {}) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, reducedMotion: reduced ? 'reduce' : 'no-preference' })
  await context.addInitScript(noGlobe, { memory: which === 'lost' ? memoryOfSource() : '', animate })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)))
  // The face of the words withheld: they stand in the next face of the list.
  if (!face) await page.route('**/*.woff2', (route) => route.abort())
  await page.goto(url, { waitUntil: 'commit' })
  await page.waitForFunction(() => document.querySelector('.says') !== null, null, { timeout: 30000 })
  return { context, page, errors }
}

/** The notice is whole and the loader has gone: the frames say so, or the time is over and the row fails by what they say. */
const noticeWhole = (page) =>
  page
    .waitForFunction(() => {
      const last = window.fitFrames[window.fitFrames.length - 1]
      return last && last[1] < 0 && last[2] >= 0.999
    }, null, { timeout: 10000 })
    .catch(() => {})

/**
 * THE NOTICE. Three kinds of rows:
 *   COMES    a fresh load at each window of NOTICE_FRESH, for both words, as the browser is, with the animation
 *            interface taken away, and where the visitor's system asks for less motion: by the page's own frames,
 *            whether the loader's words and the notice were ever painted in one frame, and when each went and came.
 *            With it the notice's sheet (once, in the head, behind the loader's, and there when the loader has gone),
 *            and for a globe that stopped the button: one press of Tab reaches it, Enter loads the page again, and so
 *            does a click.
 *   NOTICE   the same fresh pages, and then one page for each of the words led through the windows by resizing (the
 *            loader has gone by then): the boxes of its lines and its button against glass, base and window, the
 *            least letter, the letters against the loader's text at that window, the contrast on the picture, the
 *            notice's shade on glass or base, and the row the page's first script keeps on the root element.
 *   NOFACE   one page for each of the words with the face's file withheld, led through the named windows and the
 *            further phones, tablets and small squares: the words in the next face of this machine are neither cut
 *            nor on glass or base.
 */
async function noticePart(browser, url, out, only, stills, report) {
  let failed = 0
  report.notice = { comes: [], fresh: [], led: [], noface: [] }
  const fresh = only ? sizesOf(only) : NOTICE_FRESH
  const led = only ? sizesOf(only) : sweepWindows()
  const named = only ? sizesOf(only) : NAMED
  // The loader's page with its scripts held, led beside: the arc's box and the loader's sentences at each window.
  const held = await open(browser, url, fresh[0])
  const glassAt = async (size) => {
    await held.page.setViewportSize({ width: size[0], height: size[1] })
    await frames(held.page, 2)
    const info = await held.page.evaluate(inPage)
    const body = info.boxes.filter((b) => b.word === 'body').map((b) => b.px)
    // The row that place() tells the loader at this window: the notice's page keeps the same on its root element.
    const told = await held.page.evaluate(() => parseFloat(document.getElementById('pre').style.getPropertyValue('--gb')))
    return { arc: info.arc, letters: body.length ? Math.min(...body) : null, told }
  }
  const HOW = [
    ['as the browser is', {}],
    ['animate taken away', { animate: false }],
    ['less motion asked', { reduced: true }],
  ]
  for (const which of ['cannot', 'lost']) {
    for (const size of fresh) {
      const key = `${size[0]}x${size[1]}`
      const glass = await glassAt(size)
      // The loader's page beside draws without end: at its smallest while a fresh page is timed, so that the times
      // are the page's and not those of two pages on one machine.
      await held.page.setViewportSize({ width: 320, height: 180 })
      for (const [how, options] of HOW) {
        const { context, page, errors } = await openNotice(browser, url, size, which, options)
        // While the loader stands: the notice's sheet stands directly behind the loader's.
        const early = await page.evaluate(() => {
          const sheet = document.getElementById('says-css')
          return { loaderSheet: document.getElementById('pre-css') !== null, behind: sheet?.previousElementSibling?.id ?? null }
        })
        await noticeWhole(page)
        const seen = seenTogether(await page.evaluate(() => window.fitFrames)) ?? {}
        const animateThere = await page.evaluate(() => typeof Element.prototype.animate === 'function')
        await pictureIn(page)
        const row = await noticeAt(page, size, glass)
        const faults = noticeFaults(row, which)
        if (row.loader || row.sheet.behindLoaders !== null) faults.push('the loader has not gone')
        if (early.loaderSheet && early.behind !== 'pre-css') faults.push(`the notice's sheet stands behind ${early.behind}`)
        if (!(seen.before > 0)) faults.push('the loader\'s words were not seen before the notice')
        if (seen.both !== 0) faults.push(`${seen.both} frames with both`)
        if (seen.whole === null || seen.whole === undefined) faults.push('the notice did not come whole')
        if (animateThere !== (options.animate !== false)) faults.push('the animation interface is not as the row says')
        const come = { which, w: size[0], h: size[1], how, ...seen, animate: animateThere, sheetBehindLoaders: early.loaderSheet ? early.behind === 'pre-css' : null, sheetAfterLoader: row.sheet }
        // The button of a globe that stopped: the keyboard reaches it and it loads the page again; so does a click.
        if (which === 'lost' && how === HOW[0][0]) {
          await page.keyboard.press('Tab')
          const focus = await page.evaluate(() => {
            const el = document.activeElement
            window.fitMark = 1
            return { again: el?.classList.contains('says-again') === true, ring: el?.matches(':focus-visible') === true ? getComputedStyle(el).outlineWidth : '0px' }
          })
          const load = async (press) => {
            await Promise.all([page.waitForEvent('load', { timeout: 20000 }), press()])
            await page.waitForFunction(() => document.querySelector('.says') !== null, null, { timeout: 30000 })
            return page.evaluate(() => window.fitMark === undefined)
          }
          const byEnter = await load(() => page.keyboard.press('Enter')).catch(() => false)
          await page.evaluate(() => (window.fitMark = 1))
          const byClick = await load(() => page.click('.says-again', { timeout: 15000 })).catch(() => false)
          come.button = { tab: focus.again, ring: focus.ring, enter: byEnter, click: byClick }
          if (!focus.again) faults.push('one press of Tab does not reach the button')
          if (!(parseFloat(focus.ring) >= 2)) faults.push('the button shows no ring under the keyboard')
          if (!byEnter) faults.push('Enter does not load the page again')
          if (!byClick) faults.push('a click does not load the page again')
          await noticeWhole(page)
        }
        if (stills && how === HOW[0][0]) await noticeStill(page, row, glass.arc, path.join(out, `notice-${which}-${key}.png`))
        if (errors.length) faults.push(`page errors: ${errors.join(' | ')}`)
        report.notice.comes.push(come)
        report.notice.fresh.push({ which, how, ...row })
        if (faults.length) failed++
        console.log(`${faults.length ? 'FAIL ' : 'ok   '}COMES  ${which.padEnd(6)} ${key.padEnd(9)} ${how.padEnd(18)} words before ${seen.before} frames; both in ${seen.both} frames (most ${seen.most}); words fade from ${seen.fades} ms and are out at ${seen.wordsOut} ms, notice seen ${seen.comes} ms, whole ${seen.whole} ms, loader gone ${seen.loaderGone} ms; sheet behind the loader's ${come.sheetBehindLoaders}, after it ${row.sheet.count} in the head ${row.sheet.inHead}${come.button ? `; button: Tab ${come.button.tab}, ring ${come.button.ring}, Enter loads again ${come.button.enter}, click ${come.button.click}` : ''}`)
        console.log(`${faults.length ? 'FAIL ' : 'ok   '}NOTICE ${which.padEnd(6)} ${noticeLine(row)} (fresh, ${how})${faults.length ? ` FAULTS: ${faults.join('; ')}` : ''}`)
        await context.close()
      }
    }
    // One page led through the windows by resizing, the loader gone: a turned phone, a window that is drawn out.
    for (const [kind, windows, face] of [
      ['led', led, true],
      ['noface', only ? named : [...NAMED, ...MORE], false],
    ]) {
      const { context, page, errors } = await openNotice(browser, url, windows[0], which, { face })
      await noticeWhole(page)
      for (const size of windows) {
        const glass = await glassAt(size)
        await page.setViewportSize({ width: size[0], height: size[1] })
        await frames(page, 2)
        await pictureIn(page)
        const row = await noticeAt(page, size, glass)
        const faults = noticeFaults(row, which, face)
        if (row.loader) faults.push('the loader has not gone')
        report.notice[kind].push({ which, ...row })
        if (faults.length) failed++
        console.log(`${faults.length ? 'FAIL ' : 'ok   '}${face ? 'NOTICE' : 'NOFACE'} ${which.padEnd(6)} ${noticeLine(row)} (${face ? 'by resizing, the loader gone' : 'the face withheld'})${faults.length ? ` FAULTS: ${faults.join('; ')}` : ''}`)
      }
      if (errors.length) console.log('page errors:', errors)
      await context.close()
    }
  }
  await held.context.close()
  const all = [...report.notice.fresh, ...report.notice.led]
  const sum = (key) => all.reduce((n, r) => n + r[key], 0)
  report.notice.sum = {
    windows: new Set(report.notice.led.map((r) => `${r.w}x${r.h}`)).size,
    rows: all.length,
    meet: sum('meet'),
    near: sum('near'),
    clip: sum('clip'),
    over: sum('over'),
    shade: sum('shade'),
    leastLetter: Math.min(...all.map((r) => r.least)),
    leastContrast: Math.min(...all.map((r) => r.contrast)),
    leastButton: Math.min(...all.flatMap((r) => r.buttons.map((b) => b.high))),
    framesWithBoth: report.notice.comes.reduce((n, r) => n + (r.both ?? 1), 0),
    noface: { rows: report.notice.noface.length, meet: report.notice.noface.reduce((n, r) => n + r.meet, 0), clip: report.notice.noface.reduce((n, r) => n + r.clip, 0), near: report.notice.noface.reduce((n, r) => n + r.near, 0) },
  }
  console.log(`NOTICE (both words; fresh loads and one page led by resizing): ${JSON.stringify(report.notice.sum)}`)
  return failed
}

// The first paint, the true loads with the loader's leaving, and the tab (Order 694, the proofs d, e and f).

/** The page's own measure, set before its first script: the watches of the parts first and load call it at a frame. */
const IN_PAGE = `window.fitInPage = ${inPage}`
/** A second load is told to the page as the page itself tells it: by the mark in the window's name. */
const markAgain = () => {
  try {
    window.name = 'again:1'
  } catch {}
}

/**
 * Set before the page's first script: what every frame from the first on shows of the loader. The time, whether the
 * loader is shown, whether the page's first script has told it the glass, whether its face is loaded, and the boxes of
 * its text (null where they are the boxes of the frame before).
 */
const firstWatch = () => {
  const out = (window.fitFirst = { frames: [], paints: {}, stop: false })
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) out.paints[e.name] = +e.startTime.toFixed(1)
    }).observe({ type: 'paint', buffered: true })
  } catch {}
  let was = ''
  const tick = (t) => {
    const pre = document.getElementById('pre')
    const shown = !!pre && !pre.hidden
    let info = null
    try {
      info = shown ? window.fitInPage() : null
    } catch {}
    const boxes = info ? info.boxes.map((b) => [b.x, b.y, b.r, b.b].map((v) => +v.toFixed(2))) : []
    const key = JSON.stringify(boxes)
    out.frames.push({ t: +t.toFixed(1), shown, placed: shown && pre.style.getPropertyValue('--gx') !== '', face: [...document.fonts].some((f) => /Jost Pre/.test(f.family) && f.status === 'loaded'), boxes: key === was ? null : boxes })
    was = key
    if (out.frames.length < 1200 && !out.stop) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/**
 * The first paint, by the page's own frames (`firstWatch`). It holds where the loader is shown in the first frame and
 * is told the glass there already, and where every frame from the first with the loader's face on has the same boxes
 * within 1px: no word is painted in one place and then in another. `unseen` counts the frames in which the loader is
 * shown and its face is not yet loaded (the sheet asks the browser to paint no letter until it is), and `early` is how
 * far the boxes of those frames stand from the first frame with the face, px.
 */
export function firstPaint(frames) {
  const faults = []
  const shownAt = frames.findIndex((f) => f.shown)
  const seenAt = frames.findIndex((f) => f.shown && f.face)
  const first = shownAt < 0 ? null : frames[shownAt]
  if (shownAt < 0) faults.push('the loader is in no frame')
  else if (shownAt > 0) faults.push(`the loader comes in frame ${shownAt + 1}, not in the first`)
  if (first && !first.placed) faults.push('the first frame is painted before the page told the loader the glass')
  if (first && seenAt < 0) faults.push('the loader\'s face is loaded in no frame')
  // The boxes of every frame: a frame without boxes of its own has those of the frame before.
  const all = []
  let now = []
  for (const f of frames) {
    if (f.boxes) now = f.boxes
    all.push(f.shown ? now : [])
  }
  const ref = seenAt < 0 ? [] : all[seenAt]
  if (seenAt >= 0 && !ref.length) faults.push('the first frame with the loader\'s face has no words')
  const far = (boxes) => (boxes.length !== ref.length ? Infinity : Math.max(0, ...boxes.flatMap((b, j) => b.map((v, k) => Math.abs(v - ref[j][k])))))
  let most = 0
  let at = -1
  let early = 0
  let went = false
  for (let i = Math.max(0, shownAt); seenAt >= 0 && i < frames.length; i++) {
    if (!frames[i].shown) {
      went = true
      continue
    }
    const d = far(all[i])
    if (i < seenAt) early = Math.max(early, d)
    else if (d > most) {
      most = d
      at = i
    }
  }
  if (went) faults.push('the loader goes out of the page')
  if (most === Infinity) faults.push(`the count of text boxes changes in frame ${at + 1}`)
  else if (most > 1) faults.push(`a box moves by ${most.toFixed(2)}px in frame ${at + 1}`)
  return {
    frames: frames.length,
    shownAt,
    seenAt,
    placed: !!first?.placed,
    boxes: ref.length,
    moved: most === Infinity ? null : +most.toFixed(2),
    unseen: seenAt < 0 ? 0 : seenAt - shownAt,
    early: early === Infinity ? null : +early.toFixed(2),
    ms: frames.length ? +(frames[frames.length - 1].t - frames[0].t).toFixed(0) : 0,
    faults,
  }
}

/** THE FIRST PAINT: a fresh load at each named window with the scripts held, a first and a second one, watched from its first frame until the picture is whole and 30 frames more. */
async function firstPart(browser, url, only, report) {
  let failed = 0
  report.first = []
  for (const size of only ? sizesOf(only) : NAMED) {
    for (const again of [false, true]) {
      const { context, page } = await open(browser, url, size, IN_PAGE, firstWatch, again ? markAgain : null)
      await pictureIn(page)
      await frames(page, 30)
      const got = await page.evaluate(() => {
        window.fitFirst.stop = true
        return window.fitFirst
      })
      const marked = (await page.evaluate(inPage))?.again ?? false
      await context.close()
      const row = { w: size[0], h: size[1], again, marked, ...firstPaint(got.frames), firstFrame: got.frames[0]?.t ?? null, paints: got.paints }
      if (marked !== again) row.faults.push(`the mark of a second load is ${marked}`)
      // The browser's own word for its first paint: no paint came before the first frame the tool saw.
      const paint = got.paints['first-paint']
      if (paint !== undefined && row.firstFrame !== null && paint < row.firstFrame - 0.5) row.faults.push(`the browser painted at ${paint} ms, before the first frame the tool saw (${row.firstFrame} ms)`)
      report.first.push(row)
      if (row.faults.length) failed++
      console.log(`${row.faults.length ? 'FAIL ' : 'ok   '}FIRST ${`${size[0]}x${size[1]}`.padEnd(10)} ${again ? 'second' : 'first '} load: ${row.frames} frames in ${row.ms} ms (the first at ${row.firstFrame} ms, the browser's first paint at ${paint ?? 'no time'} ms); the loader in frame ${row.shownAt + 1}, told the glass there: ${row.placed}; its face on from frame ${row.seenAt + 1}${row.unseen ? ` (${row.unseen} frames before it paint no letter; their boxes stand ${row.early ?? 'a line'}px off)` : ''}; ${row.boxes} boxes, moved from there on by ${row.moved ?? 'a line'}px at the most${row.faults.length ? ` | ${row.faults.join('; ')}` : ''}`)
    }
  }
  return failed
}

/** A timing function as the browser names it (linear, ease, cubic-bezier(a, b, c, d)), as a function of the share of the time; null where it is none of these. */
export function easeOf(text) {
  const named = { linear: [0, 0, 1, 1], ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1], 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1] }
  const m = /^cubic-bezier\(([^)]+)\)$/.exec(String(text).trim())
  const p = named[String(text).trim()] ?? (m ? m[1].split(',').map(Number) : null)
  if (!p || p.length !== 4 || p.some((v) => !Number.isFinite(v))) return null
  const [x1, y1, x2, y2] = p
  const at = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  return (x) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let lo = 0
    let hi = 1
    for (let i = 0; i < 48; i++) {
      const mid = (lo + hi) / 2
      if (at(x1, x2, mid) < x) lo = mid
      else hi = mid
    }
    return at(y1, y2, (lo + hi) / 2)
  }
}

/** What leaves, and by what: the shade, the arc and the words go out of sight, and the words sink as they go. */
export const LEAVING = ['shade:opacity', 'arc:opacity', 'words:opacity', 'words:transform']
/** How far a frame of the leaving may stand from its curve: in opacity, and in px for the sinking. */
export const LEAVING_OFF = { opacity: 0.02, px: 0.3 }

/**
 * The loader's leaving, by the page's own frames (`loadWatch`). `transitions` are the browser's own transitions of the
 * three nodes as it names them (duration, delay, timing function); `rest` is what the three showed in the last frame
 * before they were told to go (their opacities, and how far down the words stood, px); each frame of `leave` holds what
 * was painted and how far into each transition the frame stood. It holds where the browser names all four transitions
 * of LEAVING, where every frame stands on the curve of its transition, and where the nodes go out of the page in the
 * end. `depth` is how far the words sink in the end, in em of their own size.
 */
export function leavingOf({ transitions, leave, removed, em, rest }) {
  const faults = []
  const all = leave ?? []
  const was = { shade: 1, arc: 1, words: 1, sunk: 0, ...(rest ?? {}) }
  const by = Object.fromEntries((transitions ?? []).map((t) => [t.on, t]))
  for (const name of LEAVING) {
    if (!by[name]) faults.push(`no transition of ${name}`)
    else if (!easeOf(by[name].easing)) faults.push(`${name} has the timing function ${by[name].easing}, which the tool does not know`)
  }
  if (removed === null || removed === undefined) faults.push('the nodes never went')
  else if (removed < 0) faults.push('the loader went without its leaving')
  if (all.length < 3) faults.push(`${all.length} frames of the leaving: too few to tell`)
  // How far into each transition a frame stands, as a share of its time. A transition the browser no longer names
  // has run out; one it has not named yet has not begun.
  const seen = new Set()
  const shares = all.map((f) =>
    Object.fromEntries(
      LEAVING.map((name) => {
        const t = by[name]
        const into = f.at?.[name]
        if (into !== undefined && into !== null) seen.add(name)
        return [name, !t ? 0 : into === undefined || into === null ? (seen.has(name) ? 1 : 0) : t.duration > 0 ? Math.min(1, Math.max(0, (into - t.delay) / t.duration)) : 1]
      }),
    ),
  )
  // The sinking has no end the tool knows ahead: it is read from the last frame, by that frame's own share of the curve.
  const sinkEase = by['words:transform'] ? easeOf(by['words:transform'].easing) : null
  const last = all[all.length - 1]
  const lastShare = last && sinkEase ? sinkEase(shares[all.length - 1]['words:transform']) : 0
  const depth = last && lastShare > 0.5 ? (last.sunk - was.sunk) / lastShare : null
  if (all.length && sinkEase && depth === null) faults.push('the sinking is not past its half in the last frame: its end cannot be told')
  const off = Object.fromEntries(LEAVING.map((name) => [name, 0]))
  all.forEach((f, i) => {
    for (const name of LEAVING) {
      const ease = by[name] ? easeOf(by[name].easing) : null
      if (!ease) continue
      const [node, what] = name.split(':')
      const share = ease(shares[i][name])
      if (what === 'opacity') off[name] = Math.max(off[name], Math.abs(f[node] - was[node] * (1 - share)))
      else if (depth !== null) off[name] = Math.max(off[name], Math.abs(f.sunk - was.sunk - depth * share))
    }
  })
  for (const name of LEAVING) {
    const px = name.endsWith(':transform')
    if (off[name] > (px ? LEAVING_OFF.px : LEAVING_OFF.opacity)) faults.push(`${name} stands ${off[name].toFixed(3)}${px ? 'px' : ''} off its curve`)
  }
  return {
    frames: all.length,
    off: Object.fromEntries(LEAVING.map((name) => [name, +off[name].toFixed(4)])),
    depth: depth !== null && em ? +(depth / em).toFixed(3) : null,
    rest: was,
    last: last ? { ms: last.ms, shade: last.shade, arc: last.arc, words: last.words } : null,
    removed: removed ?? null,
    faults,
  }
}

/** The leaving in one line, as the browser names its transitions. */
const leavingLine = (transitions) =>
  [...LEAVING, ...(transitions ?? []).map((t) => t.on).filter((on) => !LEAVING.includes(on))]
    .map((name) => {
      const t = (transitions ?? []).find((x) => x.on === name)
      return t ? `${name} ${t.duration}ms ${t.easing}${t.delay ? ` after ${t.delay}ms` : ''}` : `${name} none`
    })
    .join(', ')

/**
 * Set before the page's first script: every state the loader shows on its way (a new one whenever the number, the
 * step, the mark of a second load or the place the page told it changes), what its three nodes show at rest, and from
 * the moment the loader is told to go every frame of its leaving. The moment itself (`said`) and the moment its nodes
 * are out of the page (`went`, ms after `said`) are read as the page writes them and not by frames: a page whose own
 * picture is slow to draw may paint no frame in between. `ahead` is the last frame before the loader was told to go,
 * `behind` the first after its nodes went.
 */
const loadWatch = () => {
  const out = (window.fitLoad = { states: [], leave: [], transitions: [], rest: null, mark: null, removed: null, em: null, told: '', busy: false, title: '', said: null, went: null, ahead: null, behind: null })
  const known = {}
  let was = ''
  let pre = null
  new MutationObserver(() => {
    pre = document.getElementById('pre') ?? pre
    if (!pre) return
    if (out.said === null && pre.isConnected && pre.dataset.pre === 'out') out.said = +performance.now().toFixed(1)
    if (out.went === null && !pre.isConnected) out.went = out.said === null ? -1 : +(performance.now() - out.said).toFixed(1)
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-pre'] })
  const tick = (t) => {
    pre = document.getElementById('pre') ?? pre
    if (pre && !pre.isConnected) {
      out.removed = out.mark === null ? -1 : +(t - out.mark).toFixed(1)
      out.behind = +t.toFixed(1)
      out.title = document.title
      return
    }
    if (pre && !pre.hidden) {
      const el = { shade: pre.querySelector('.pre-veil'), arc: pre.querySelector('.pre-ring'), words: pre.querySelector('.pre-col') }
      const look = (k) => (el[k] ? getComputedStyle(el[k]) : null)
      const of = (k) => +(look(k)?.opacity ?? 1)
      const seen = { shade: of('shade'), arc: of('arc'), words: of('words'), sunk: el.words ? +new DOMMatrixReadOnly(look('words').transform).m42.toFixed(3) : 0 }
      if (pre.dataset.pre === 'out') {
        if (out.mark === null) out.mark = t
        const nameOf = (a) => `${Object.keys(el).find((k) => el[k] === a.effect.target)}:${a.transitionProperty}`
        const moves = pre.getAnimations({ subtree: true }).filter((a) => a.transitionProperty && a.effect && Object.values(el).includes(a.effect.target))
        for (const a of moves) {
          const name = nameOf(a)
          if (known[name]) continue
          const timing = a.effect.getTiming()
          // The browser keeps a transition's timing function on its first keyframe, or on the effect.
          const curve = [timing.easing, a.effect.getKeyframes()[0]?.easing].find((e) => e && e !== 'linear') ?? 'linear'
          known[name] = { on: name, duration: timing.duration, delay: timing.delay, easing: curve }
          out.transitions = Object.values(known).sort((p, q) => (p.on < q.on ? -1 : 1))
        }
        if (out.em === null && el.words) out.em = parseFloat(look('words').fontSize)
        out.leave.push({ ms: +(t - out.mark).toFixed(1), ...seen, at: Object.fromEntries(moves.map((a) => [nameOf(a), a.currentTime === null ? null : +Number(a.currentTime).toFixed(1)])) })
      } else {
        out.rest = seen
        out.ahead = +t.toFixed(1)
        if (!out.busy) {
          const told = ['--gx', '--gy', '--gr', '--gb'].map((k) => pre.style.getPropertyValue(k)).join(' ')
          const n = document.getElementById('pre-n')?.textContent ?? ''
          const step = document.getElementById('pre-step')?.textContent ?? ''
          const key = [n, step, pre.dataset.again ?? '', told, innerWidth, innerHeight].join('|')
          if (key !== was) {
            was = key
            out.told = told
            let info = null
            try {
              info = window.fitInPage()
            } catch {}
            if (info) out.states.push({ t: +t.toFixed(1), n, step, told, info })
          }
        }
      }
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/** The windows of the two true loads. */
export const LOADS = sizesOf('1280x720,390x844')

/** The base's box in the page's picture, photographed until it is whole: as wide as the glass at the least and ending under it. */
async function baseWhole(page, arc, w, h) {
  let base = null
  for (let i = 0; i < 8; i++) {
    base = await basePhoto(page, arc, w, h)
    if (base && base.right - base.left > arc.r && base.bottom > arc.y + arc.r) break
    await new Promise((r) => setTimeout(r, 300))
  }
  return base
}

/**
 * One true load: no request is held and nothing the loader shows is set. The page counts to 100 by itself and the
 * loader leaves. While it counts, the base is measured from the page's own picture (the loader is out of sight for
 * that photograph), again whenever the page tells the loader another place.
 */
async function trueLoad(browser, url, [w, h]) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
  await context.addInitScript(IN_PAGE)
  await context.addInitScript(loadWatch)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)))
  const began = Date.now()
  await page.goto(url, { waitUntil: 'commit' })
  const bases = {}
  for (;;) {
    const now = await page.evaluate(() => ({ told: window.fitLoad.told, mark: window.fitLoad.mark !== null, removed: window.fitLoad.removed !== null })).catch(() => null)
    if (!now || now.removed || Date.now() - began > 600000) break
    if (!now.mark && now.told && !(now.told in bases)) {
      bases[now.told] = null
      try {
        await pictureIn(page)
        const info = await page.evaluate(inPage)
        await page.evaluate(() => (window.fitLoad.busy = true))
        if (info) bases[now.told] = await baseWhole(page, info.arc, w, h)
      } catch {}
      await page.evaluate(() => (window.fitLoad.busy = false)).catch(() => {})
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  const got = await page.evaluate(() => window.fitLoad).catch(() => null)
  await context.close()
  return { got, bases, errors, seconds: +((Date.now() - began) / 1000).toFixed(1) }
}

/** What a true load showed on its way to the mark, counted as the sweep counts. */
function loadRow([w, h], { got, bases, errors, seconds }) {
  const faults = []
  const states = got?.states ?? []
  const sum = { meet: 0, near: 0, clip: 0, over: 0 }
  let least = Infinity
  let lines = 0
  let noBase = 0
  for (const s of states) {
    const base = bases[s.told] ?? null
    if (!base) noBase++
    const j = judge(s.info, base)
    for (const k of Object.keys(sum)) sum[k] += j[k]
    least = Math.min(least, j.least)
    lines = Math.max(lines, j.lines)
  }
  // The owner's words: the headline, the two sentences and the thanks, from the first state to the last before the mark.
  const own = (s) => s.info.boxes.filter((b) => ['head', 'body', 'thanks'].includes(b.word))
  let still = 0
  if (states.length) {
    const a = own(states[0])
    for (const s of states) {
      const b = own(s)
      if (a.length !== b.length) still = Infinity
      else a.forEach((x, i) => ['x', 'y', 'r', 'b'].forEach((k) => (still = Math.max(still, Math.abs(x[k] - b[i][k])))))
    }
  }
  const steps = states.map((s) => s.step).filter((s, i, all) => s !== all[i - 1])
  const numbers = states.map((s) => Number(s.n))
  const told = [...new Set(states.map((s) => s.told))]
  if (!got) faults.push('the page was gone before it could be read')
  if (!states.length) faults.push('the loader showed no state')
  if (states.length && Math.max(...numbers) !== 100) faults.push(`the number reached ${Math.max(...numbers)}`)
  if (numbers.some((n, i) => i && n < numbers[i - 1])) faults.push('the number went back')
  if (sum.meet + sum.near + sum.clip + sum.over) faults.push('a box meets the globe, stands inside the margin, is cut or lies on another')
  if (noBase) faults.push(`no base found in the picture for ${noBase} states`)
  if (states.length && lines !== 1) faults.push(`the step stands in ${lines} lines`)
  if (still > 1) faults.push(`the owner's words move by ${still === Infinity ? 'a line' : `${still.toFixed(2)}px`}`)
  if (states.some((s) => s.info.again)) faults.push('the page carries the mark of a second load')
  if (errors.length) faults.push(`page errors: ${errors.join(' | ')}`)
  return { w, h, seconds, states: states.length, reached: states.length ? Math.max(...numbers) : null, steps, ...sum, lines, least: Number.isFinite(least) ? least : 0, told, still: still === Infinity ? null : +still.toFixed(2), title: got?.title ?? '', faults }
}

const leavingWords = (key, l, transitions, end = '') =>
  `${key} ${l.frames} frames; ${leavingLine(transitions)}; at rest shade ${l.rest.shade}, arc ${l.rest.arc}, words ${l.rest.words}; farthest from its curve: ${LEAVING.map((n) => `${n} ${l.off[n]}${n.endsWith(':transform') ? 'px' : ''}`).join(', ')}; the words sink ${l.depth} em; the last frame ${l.last ? `${l.last.ms} ms after the first: shade ${l.last.shade}, arc ${l.last.arc}, words ${l.last.words}` : 'none'}${end}${l.faults.length ? ` | ${l.faults.join('; ')}` : ''}`

/**
 * The loader's going on a true load, as the page wrote it (`loadWatch`): when it told its nodes to go, when they were
 * out of the page, and how many frames the page drew in between. `longest` is the time the longest transition of the
 * leaving takes, as the browser names it: nodes that go before it has run are cut away in the middle of their fade.
 * `before` is how long before the telling the page's last frame stood, `after` how long after the going its next.
 */
export function goingOf(got, longest) {
  const faults = []
  const said = got?.said ?? null
  const went = got?.went ?? null
  if (!got) faults.push('the page was gone before it could be read')
  else if (went !== null && went < 0) faults.push('the nodes went without being told to go')
  else if (said === null) faults.push('the loader was never told to go')
  else if (went === null) faults.push('the nodes never went')
  else if (typeof longest === 'number' && went < longest) faults.push(`the nodes went ${went} ms after they were told to go, before the ${longest} ms of the leaving had run`)
  const told = said !== null && went !== null && went >= 0
  return {
    said,
    went,
    frames: got?.leave?.length ?? 0,
    before: said !== null && (got?.ahead ?? null) !== null ? +(said - got.ahead).toFixed(1) : null,
    after: told && (got?.behind ?? null) !== null ? +(got.behind - said - went).toFixed(1) : null,
    faults,
  }
}

const goingWords = (key, g, longest) =>
  `${key} reached by the page: told to go ${g.said === null ? 'never' : `${(g.said / 1000).toFixed(1)} s after the page began`}; its nodes out of the page ${g.went === null ? 'never' : g.went < 0 ? 'untold' : `${g.went} ms later`} (the longest transition of the leaving takes ${longest ?? 'an unknown count of'} ms); the page drew ${g.frames} frame${g.frames === 1 ? '' : 's'} in between${g.before !== null && g.after !== null ? `: its last frame before stood ${g.before} ms before the telling, its next ${g.after} ms after the going` : ''}${g.faults.length ? ` | ${g.faults.join('; ')}` : ''}`

/** The time the longest transition of the leaving takes, as the browser names them; null where it names none. */
const longestOf = (transitions) => {
  const all = (transitions ?? []).filter((t) => LEAVING.includes(t.on)).map((t) => t.delay + t.duration)
  return all.length ? Math.max(...all) : null
}

/**
 * The leaving by frames, SET BY THE TOOL. On the page whose scripts are held the loader stands as the first paint
 * shows it, and the tool tells its nodes to go by the two lines the loader's own script tells them by
 * (src/loader/index.ts, `fade`: aria-hidden, and data-pre set to out). That page draws nothing else, so every frame
 * of the leaving is seen; it is watched until the browser names no transition of the three nodes any more.
 */
async function leavingSet(browser, url, size) {
  const { context, page, errors } = await open(browser, url, size, IN_PAGE, loadWatch)
  await pictureIn(page)
  await frames(page, 6)
  await page.evaluate(() => {
    const pre = document.getElementById('pre')
    pre.setAttribute('aria-hidden', 'true')
    pre.dataset.pre = 'out'
  })
  const began = Date.now()
  let got = null
  for (;;) {
    got = await page.evaluate(() => window.fitLoad)
    const run = got.transitions.length > 0 && got.leave.length >= 6 && got.leave.slice(-3).every((f) => !Object.keys(f.at).length)
    if (run || Date.now() - began > 8000) break
    await new Promise((r) => setTimeout(r, 100))
  }
  await context.close()
  return { ...got, removed: got.leave.length ? got.leave[got.leave.length - 1].ms : null, errors }
}

/**
 * THE TRUE LOADS AND THE LEAVING. At each window of LOADS the built page is opened as a visitor opens it. LOAD: every
 * state the page itself reached on its way to 100 is counted as the sweep counts, with the base measured from that
 * page's picture; the headline, the sentences and the thanks stand still from the first state to the mark. GOING: when
 * that page told its loader to go and when the nodes were out of the page, as the page wrote it, and how many frames
 * it drew in between; where they are three or more they are held against the curves as well. LEAVING: the frames of
 * the leaving on the held page, set by the tool (`leavingSet`), each held against the curve of its transition. With
 * --before=<dist of another head> GOING and LEAVING run on that page too, and UNCHANGED holds the two leavings equal:
 * the same transitions of the three nodes, each with its time and its curve, the same look at rest and the same depth
 * of the sinking.
 */
async function loadPart(browser, url, beforeUrl, only, report) {
  let failed = 0
  report.load = []
  for (const size of only ? sizesOf(only) : LOADS) {
    const key = `${size[0]}x${size[1]}`.padEnd(10)
    const run = await trueLoad(browser, url, size)
    const row = loadRow(size, run)
    const set = await leavingSet(browser, url, size)
    const leaving = leavingOf(set)
    const longest = longestOf(set.transitions)
    const going = goingOf(run.got, longest)
    // The page's own frames of its leaving, where it drew enough of them to tell.
    const own = going.frames >= 3 ? leavingOf({ ...run.got, removed: run.got.went }) : null
    const entry = { ...row, going, own: own ? { ...own, transitions: run.got.transitions, byFrame: run.got.leave } : null, leaving: { ...leaving, transitions: set.transitions, em: set.em, byFrame: set.leave, errors: set.errors } }
    if (set.errors.length) leaving.faults.push(`page errors: ${set.errors.join(' | ')}`)
    failed += [row.faults, going.faults, own?.faults ?? [], leaving.faults].filter((f) => f.length).length
    console.log(`${row.faults.length ? 'FAIL ' : 'ok   '}LOAD ${key} reached by the page: ${row.reached} in ${row.seconds} s, ${row.states} states; meet ${row.meet} near ${row.near} clip ${row.clip} over ${row.over}, step lines ${row.lines}, least ${row.least}; the page told the loader ${row.told.length} place${row.told.length === 1 ? '' : 's'}; headline, sentences and thanks moved ${row.still ?? 'a line'}px from the first state to the mark; title "${row.title}"${row.faults.length ? ` | ${row.faults.join('; ')}` : ''}`)
    console.log(`     steps: ${row.steps.join(' > ')}`)
    console.log(`     told: ${row.told.join(' | ')}`)
    console.log(`${going.faults.length ? 'FAIL ' : 'ok   '}GOING ${goingWords(key, going, longest)}`)
    if (own) console.log(`${own.faults.length ? 'FAIL ' : 'ok   '}GOING ${key} by the page's own frames: ${leavingWords('', own, run.got.transitions).trim()}`)
    else console.log(`     the page drew too few frames of its own leaving to judge them by the curves (${going.frames}); the row LEAVING judges them, set by the tool`)
    console.log(`${leaving.faults.length ? 'FAIL ' : 'ok   '}LEAVING ${leavingWords(key, leaving, set.transitions, `; set by the tool on the held page, watched for ${set.removed} ms`)}`)
    if (beforeUrl) {
      const was = await trueLoad(browser, beforeUrl, size)
      const wasSet = await leavingSet(browser, beforeUrl, size)
      const old = leavingOf(wasSet)
      const oldLongest = longestOf(wasSet.transitions)
      const oldGoing = goingOf(was.got, oldLongest)
      entry.before = { seconds: was.seconds, going: oldGoing, leaving: { ...old, transitions: wasSet.transitions, em: wasSet.em, byFrame: wasSet.leave } }
      console.log(`     BEFORE  GOING ${goingWords(key, oldGoing, oldLongest)}`)
      console.log(`     BEFORE  LEAVING ${leavingWords(key, old, wasSet.transitions, `; set by the tool on the held page, watched for ${wasSet.removed} ms`)}`)
      const same = JSON.stringify(set.transitions) === JSON.stringify(wasSet.transitions) && LEAVING.every((name) => set.transitions.some((t) => t.on === name))
      const depth = leaving.depth !== null && old.depth !== null && Math.abs(leaving.depth - old.depth) <= 0.01
      const rest = ['shade', 'arc', 'words'].every((k) => Math.abs(leaving.rest[k] - old.rest[k]) <= 0.005)
      const bad = !same || !depth || !rest || old.faults.length > 0 || oldGoing.faults.length > 0
      entry.unchanged = { transitions: same, depth, rest, before: [...old.faults, ...oldGoing.faults] }
      if (bad) failed++
      console.log(`${bad ? 'FAIL ' : 'ok   '}UNCHANGED ${key} the transitions of the leaving are ${same ? `the same ${set.transitions.length}` : 'NOT the same'} on both pages; at rest the three stand ${rest ? 'as before' : 'NOT as before'}; the words sink ${leaving.depth} em here and ${old.depth} em there; the nodes go ${going.went} ms after the telling here and ${oldGoing.went} ms there; frames of the page in between ${going.frames} here and ${oldGoing.frames} there${entry.unchanged.before.length ? ` | the page before: ${entry.unchanged.before.join('; ')}` : ''}`)
    }
    report.load.push(entry)
  }
  return failed
}

/** The tab: its title, the strips of a browser's tab bar the sign is held against (two light, two dark), and the least share of the sign's pixels that stand out on a strip at 3 to 1 or more. */
export const TAB = { title: 'Snow Globe Seasons', side: 32, strips: ['#dee1e6', '#ffffff', '#202124', '#35363a'], share: 0.25 }

/**
 * THE TAB. The title is read from the document, and with it the name the canvas carries for a reader, which is the
 * same: one name for one piece. The page has one icon link, a PNG as a data address; its width and height are read
 * from the file. The browser draws it at 16 and at 32px on each strip of TAB, and that picture is written 8 times
 * enlarged (tab.png). On each strip, at 16px: the share of the sign's pixels that stand out against the strip at 3
 * to 1 or more.
 */
async function tabPart(browser, url, out, report) {
  const { context, page } = await open(browser, url, [1280, 720])
  const got = await page.evaluate(() => ({ title: document.title, label: document.getElementById('view')?.getAttribute('aria-label') ?? '', icons: [...document.querySelectorAll('link[rel~="icon"]')].map((l) => l.getAttribute('href') ?? '') }))
  await context.close()
  const faults = []
  if (got.title !== TAB.title) faults.push(`the title is "${got.title}"`)
  if (got.label !== TAB.title) faults.push(`the canvas is named "${got.label}"`)
  if (got.icons.length !== 1) faults.push(`${got.icons.length} icon links`)
  const m = /^data:image\/png;base64,([A-Za-z0-9+/]+=*)$/.exec(got.icons[0] ?? '')
  if (!m) faults.push('the icon is no PNG as a data address')
  const row = { title: got.title, label: got.label, links: got.icons.length, bytes: 0, width: 0, height: 0, strips: [], faults }
  if (m) {
    const png = Buffer.from(m[1], 'base64')
    const meta = await sharp(png).metadata()
    Object.assign(row, { bytes: png.length, width: meta.width, height: meta.height })
    if (meta.format !== 'png' || meta.width !== TAB.side || meta.height !== TAB.side) faults.push(`the icon is ${meta.format}, ${meta.width} by ${meta.height}px`)
    // A strip is 96 by 48px: the sign at 16px from (12, 16) and at 32px from (48, 8), drawn by the browser.
    const html = `<!doctype html><body style="margin:0;display:flex">${TAB.strips.map((c) => `<div style="position:relative;width:96px;height:48px;background:${c}"><img src="${got.icons[0]}" width="16" height="16" style="position:absolute;left:12px;top:16px"><img src="${got.icons[0]}" width="32" height="32" style="position:absolute;left:48px;top:8px"></div>`).join('')}</body>`
    const strip = await browser.newContext({ viewport: { width: 96 * TAB.strips.length, height: 48 }, deviceScaleFactor: 1 })
    const sheet = await strip.newPage()
    await sheet.setContent(html)
    await sheet.evaluate(() => Promise.all([...document.images].map((img) => img.decode())))
    const shot = await sheet.screenshot()
    await strip.close()
    const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    await sharp(shot).resize({ width: info.width * 8, kernel: 'nearest' }).png().toFile(path.join(out, 'tab.png'))
    TAB.strips.forEach((colour, i) => {
      const back = [1, 3, 5].map((k) => parseInt(colour.slice(k, k + 2), 16))
      let drawn = 0
      let strong = 0
      for (let y = 16; y < 32; y++) {
        for (let x = i * 96 + 12; x < i * 96 + 28; x++) {
          const at = (y * info.width + x) * 3
          const px = [data[at], data[at + 1], data[at + 2]]
          if (Math.max(...px.map((v, k) => Math.abs(v - back[k]))) <= 6) continue
          drawn++
          const [a, b] = [luminance(...px), luminance(...back)]
          if ((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 3) strong++
        }
      }
      row.strips.push({ colour, drawn, strong, share: drawn ? +(strong / drawn).toFixed(3) : 0 })
      if (!drawn || strong / drawn < TAB.share) faults.push(`on ${colour} ${strong} of ${drawn} pixels stand out`)
    })
  }
  report.tab = row
  console.log(`${faults.length ? 'FAIL ' : 'ok   '}TAB title "${row.title}"; the canvas is named "${row.label}"; ${row.links} icon link, a PNG of ${row.bytes} bytes, ${row.width} by ${row.height}px; at 16px, the sign's pixels at 3 to 1 or more against the strip: ${row.strips.map((s) => `${s.colour} ${s.strong} of ${s.drawn}`).join(', ')}; enlarged 8 times: ${path.relative(process.cwd(), path.join(out, 'tab.png'))}${faults.length ? ` | ${faults.join('; ')}` : ''}`)
  return faults.length ? 1 : 0
}

/** The four characters that open an expression that looks behind itself: the positive one and its negative twin. */
export const BEHIND = ['(?<=', '(?<!']

/** Every place where a text opens an expression that looks behind itself: its line and its column, counted from 1, which of the two it opens, and the text round it. */
export function lookbehinds(text) {
  const found = []
  text.split('\n').forEach((line, i) => {
    for (const open of BEHIND) {
      for (let at = line.indexOf(open); at >= 0; at = line.indexOf(open, at + 1)) found.push({ line: i + 1, column: at + 1, open, near: line.slice(Math.max(0, at - 40), at + 60) })
    }
  })
  return found.sort((a, b) => a.line - b.line || a.column - b.column)
}

/** A file of a built folder that goes to the browser as script, by its name: a script, or a page, whose own scripts and handlers stand in its text. */
export const sentAsScript = (file) => /\.(?:[cm]?js|html?)$/i.test(file)
const isPage = (file) => /\.html?$/i.test(file)

/** The scripts a page names: what its script elements ask for, and what it has the browser fetch ahead as a module. */
export function namedScripts(html) {
  const asked = [...html.matchAll(/<script\b[^>]*?\bsrc\s*=\s*["']?([^"'\s>]+)/gi)].map((m) => m[1])
  const ahead = [...html.matchAll(/<link\b[^>]*>/gi)].filter((m) => /\brel\s*=\s*["']?modulepreload\b/i.test(m[0])).map((m) => /\bhref\s*=\s*["']?([^"'\s>]+)/i.exec(m[0])?.[1] ?? '')
  return [...asked, ...ahead]
}

/**
 * THE SCRIPTS OF THE BUILT PAGE, read for expressions that look behind themselves (Order 694, N5). `files` are the files
 * of a built folder that go to the browser as script (`sentAsScript`), each with its path from the folder and its text.
 * One row a file: its bytes and every place where it opens such an expression. The faults: each such place, by file,
 * line and column; a script that a page names and that is not among the files read (it comes from elsewhere or is
 * missing, and the row cannot speak for it); and a folder without a page or without a script, which is no built page.
 */
export function scriptsOf(files) {
  const slash = (file) => file.split(path.sep).join('/')
  const rows = files.map(({ file, text }) => ({ file: slash(file), bytes: Buffer.byteLength(text), behind: lookbehinds(text) }))
  const faults = rows.flatMap((row) => row.behind.map((b) => `${row.file} line ${b.line} column ${b.column} opens ${b.open} in: ${b.near}`))
  const read = new Set(rows.map((row) => row.file))
  const named = []
  const unread = []
  for (const { file, text } of files) {
    if (!isPage(file)) continue
    for (const name of namedScripts(text)) {
      named.push(name)
      // A name with a scheme or a host of its own is no file of this folder.
      const elsewhere = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(name)
      const at = elsewhere ? '' : path.posix.normalize(path.posix.join(path.posix.dirname(slash(file)), name.replace(/[?#].*$/, '')))
      if (!read.has(at)) unread.push(`${slash(file)} names a script that was not read: ${name}`)
    }
  }
  faults.push(...unread)
  if (!rows.some((row) => isPage(row.file))) faults.push('the folder has no page')
  if (!rows.some((row) => !isPage(row.file))) faults.push('the folder has no script')
  return { rows, named, unread, faults }
}

/** Every file under a folder, each with its path from that folder. */
const filesUnder = (dir, from = '') => fs.readdirSync(path.join(dir, from), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesUnder(dir, path.join(from, e.name)) : [path.join(from, e.name)]))

/**
 * THE SCRIPTS (Order 694, N5). No script that the built page sends opens an expression that looks behind itself. An
 * engine that does not know such an expression refuses the whole script that carries one as it reads it, so a visitor
 * with such a browser would get neither the globe nor the line that says why. The built folder is read as it stands
 * (`scriptsOf`): no page is opened, since a script counts whether or not one visit asks for it.
 */
function scriptsPart(dist, report) {
  const files = filesUnder(dist).filter(sentAsScript).sort().map((file) => ({ file, text: fs.readFileSync(path.join(dist, file), 'utf8') }))
  const { rows, named, unread, faults } = scriptsOf(files)
  report.scripts = { files: rows, named, faults }
  const sum = (of) => rows.reduce((n, row) => n + of(row), 0)
  console.log(`${faults.length ? 'FAIL ' : 'ok   '}SCRIPTS ${rows.length} files of the built folder go to the browser as script, ${rows.filter((row) => isPage(row.file)).length} of them a page, ${sum((row) => row.bytes)} bytes; places that open an expression that looks behind itself: ${sum((row) => row.behind.length)}; scripts the page names: ${named.length}, of them not read: ${unread.length}`)
  for (const fault of faults) console.log(`     ${fault}`)
  return faults.length ? 1 : 0
}

async function main() {
  knownSwitches()
  const parts = opt('part', 'sweep,fresh,stills').split(',')
  const dist = path.resolve(opt('dist', rel('dist')))
  const out = path.resolve(opt('out', rel('out', 'loaderfit')))
  fs.mkdirSync(out, { recursive: true })
  const only = opt('sizes', '')
  // The part scripts reads the built folder as it stands: asked for alone, no page is served and no browser is started.
  const reading = parts.every((p) => p === 'scripts')
  const server = reading ? null : await serve({ dist })
  // The page of another head, for the part load: its leaving is what this page's leaving is held against.
  const before = !reading && opt('before', '') ? await serve({ dist: path.resolve(opt('before', '')) }) : null
  const browser = reading ? null : await launch({})
  const report = { dist, at: new Date().toISOString(), margin: 'max(8px, 0.03 of the glass\'s radius)' }
  let failed = 0
  try {
    if (parts.includes('scripts')) failed += scriptsPart(dist, report)
    const windows = only ? sizesOf(only) : sweepWindows()
    const named = only ? sizesOf(only) : NAMED
    let widest = null
    const resized = new Map()
    if (parts.includes('sweep') || parts.includes('fresh')) {
      const { context, page, errors } = await open(browser, server.url, windows[0])
      widest = await widestStep(page, stepsOfSource())
      report.widest = widest
      console.log(`widest step in the step's type: "${widest.text}", ${widest.em} em of its size`)
      report.sweep = []
      for (const size of windows) {
        await page.setViewportSize({ width: size[0], height: size[1] })
        await frames(page, 2)
        await pictureIn(page)
        const { row, states } = await measure(page, size, widest.text)
        resized.set(`${size[0]}x${size[1]}`, states)
        report.sweep.push(row)
        const bad = badRow(row)
        if (bad) failed++
        console.log(`${bad ? 'FAIL ' : 'ok   '}${lineOf(row)}`)
      }
      if (errors.length) console.log('page errors:', errors)
      await context.close()
      const rows = report.sweep
      const sum = (key) => rows.reduce((n, r) => n + worst(r, key), 0)
      report.sweepSum = { windows: rows.length, meet: sum('meet'), near: sum('near'), clip: sum('clip'), over: sum('over'), moved: Math.max(...rows.map((r) => r.moved)), least: Math.min(...rows.flatMap((r) => ['first30', 'second30', 'first100', 'second100'].map((s) => r[s].least))), baseNotFound: rows.filter((r) => !r.base).length, foot: [Math.min(...rows.map((r) => r.foot ?? 9)), Math.max(...rows.map((r) => r.foot ?? 0))] }
      console.log(`SWEEP (set by the tool, by resizing): ${JSON.stringify(report.sweepSum)}`)
    }
    if (parts.includes('fresh')) {
      report.fresh = []
      for (const size of named) {
        const key = `${size[0]}x${size[1]}`
        const row = { w: size[0], h: size[1] }
        for (const again of [false, true]) {
          // A second load is told to the page as the page itself tells it: by the mark in the window's name.
          const { context, page } = await open(browser, server.url, size, again ? () => { try { window.name = 'again:1' } catch {} } : null)
          await pictureIn(page)
          const natural = await page.evaluate(inPage)
          const { row: got, states } = await measure(page, size, widest.text)
          const was = resized.get(key)
          const which = again ? ['second30', 'second100'] : ['first30', 'first100']
          row[again ? 'second' : 'first'] = { marked: natural.again, ...Object.fromEntries(which.map((s) => [s, got[s]])), base: got.base, foot: got.foot, order: got.order, againstResize: was ? Math.max(...which.map((s) => (states[s].boxes.length === was[s].boxes.length ? Math.max(0, ...states[s].boxes.map((b, i) => Math.max(...['x', 'y', 'r', 'b'].map((k) => Math.abs(b[k] - was[s].boxes[i][k]))))) : Infinity))) : null }
          if (!again) {
            // No shade over glass or base: the picture with the loader's shade on, against the bare picture, pixel for pixel.
            const arc = states.first100.arc
            const shot = async (what) => {
              await page.evaluate((show) => {
                const pre = document.getElementById('pre')
                pre.style.visibility = show === 'bare' ? 'hidden' : ''
                for (const el of pre.querySelectorAll('.pre-col,.pre-ring')) el.style.visibility = show === 'shade' ? 'hidden' : ''
              }, what)
              await frames(page, 2)
              const { data, info } = await sharp(await page.screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true })
              return { data, info }
            }
            const bare = await shot('bare')
            const shade = await shot('shade')
            await shot('all')
            // The glass is what the arc's line runs round, a hundredth of the picture's detail inside it: the arc's own box, less the light at its end.
            const glass = states.first100.arc.line
            let changed = 0
            let most = 0
            const at = (x, y) => (y * bare.info.width + x) * 3
            for (let y = 0; y < bare.info.height; y++) {
              for (let x = 0; x < bare.info.width; x++) {
                const inGlass = Math.hypot(x + 0.5 - arc.x, y + 0.5 - arc.y) <= glass
                const inBase = got.base && x >= got.base.left && x < got.base.right && y >= got.base.top && y < got.base.bottom
                if (!inGlass && !inBase) continue
                const i = at(x, y)
                const d = Math.max(Math.abs(bare.data[i] - shade.data[i]), Math.abs(bare.data[i + 1] - shade.data[i + 1]), Math.abs(bare.data[i + 2] - shade.data[i + 2]))
                if (d > 1) changed++
                most = Math.max(most, d)
              }
            }
            row.shade = { pixelsChanged: changed, most }
          }
          if (parts.includes('stills') && !opt('stills', '')) {
            // The still shows the state its boxes were measured in: 100 and the widest step, with or without the line of a second load.
            await page.evaluate(setState, { n: 100, step: widest.text, again })
            await frames(page, 2)
            await still(page, states[again ? 'second100' : 'first100'], got.base, path.join(out, `fit-${key}-${again ? 'second' : 'first'}.png`))
          }
          await context.close()
        }
        report.fresh.push(row)
        const f = row.first
        const s = row.second
        const bad = ['first30', 'first100'].some((k) => f[k].meet + f[k].near + f[k].clip + f[k].over) || ['second30', 'second100'].some((k) => s[k].meet + s[k].near + s[k].clip + s[k].over) || !s.marked || f.againstResize > 1 || s.againstResize > 1 || row.shade.pixelsChanged > 0
        if (bad) failed++
        console.log(`${bad ? 'FAIL ' : 'ok   '}FRESH ${key.padEnd(10)} first: meet ${f.first100.meet + f.first30.meet} near ${f.first100.near + f.first30.near} clip ${f.first100.clip + f.first30.clip} over ${f.first100.over + f.first30.over} least ${Math.min(f.first30.least, f.first100.least)} | second (marked ${s.marked}): meet ${s.second100.meet + s.second30.meet} near ${s.second100.near + s.second30.near} clip ${s.second100.clip + s.second30.clip} over ${s.second100.over + s.second30.over} least ${Math.min(s.second30.least, s.second100.least)} | against the resize ${f.againstResize} and ${s.againstResize} px | base ${f.base ? `${f.base.left},${f.base.top}-${f.base.right},${f.base.bottom}` : 'NOT FOUND'} foot ${f.foot} | shade on glass or base: ${row.shade.pixelsChanged} px changed`)
      }
    }
    if (parts.includes('stills') && opt('stills', '')) {
      const { context, page } = await open(browser, server.url, sizesOf(opt('stills', ''))[0])
      widest = widest ?? (await widestStep(page, stepsOfSource()))
      for (const size of sizesOf(opt('stills', ''))) {
        await page.setViewportSize({ width: size[0], height: size[1] })
        await frames(page, 2)
        await pictureIn(page)
        const { row, states } = await measure(page, size, widest.text)
        for (const name of ['first30', 'second100']) {
          await page.evaluate(setState, name === 'first30' ? { n: 30, step: STEP_30, again: false } : { n: 100, step: widest.text, again: true })
          await frames(page, 2)
          await still(page, states[name], row.base, path.join(out, `fit-${size[0]}x${size[1]}-${name}.png`))
        }
        // A still is a row as well: what it shows is counted, and written down with the rest.
        ;(report.stills ??= []).push(row)
        console.log(`${failedOf([row]) ? 'FAIL ' : 'ok   '}STILL ${lineOf(row)}`)
      }
      // The part has no word of its own: a still whose row counts a meet, a near or a clip is a row that failed.
      failed += failedOf(report.stills ?? [])
      await context.close()
    }
    if (parts.includes('notice')) failed += await noticePart(browser, server.url, out, only, parts.includes('stills'), report)
    if (parts.includes('first')) failed += await firstPart(browser, server.url, only, report)
    if (parts.includes('load')) failed += await loadPart(browser, server.url, before?.url ?? null, only, report)
    if (parts.includes('tab')) failed += await tabPart(browser, server.url, out, report)
  } finally {
    await browser?.close()
    await server?.close?.()
    await before?.close?.()
  }
  fs.writeFileSync(path.join(out, 'loaderfit.json'), JSON.stringify(report, null, 1))
  console.log(`${wordOf(failed)}; written ${path.relative(process.cwd(), path.join(out, 'loaderfit.json'))}`)
  process.exit(failed ? 1 : 0)
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) await main()
