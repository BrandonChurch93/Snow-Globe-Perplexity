#!/usr/bin/env node
// The pre-loader's fit, measured in a real browser on the built page (Order 694).
//
//   node tools/loaderfit.mjs [--part=sweep,fresh,stills] [--sizes=1280x720,390x844] [--dist=dist] [--out=out/loaderfit]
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
//   stills   pictures of the windows of --stills (or of NAMED) with the measured boxes drawn on them.
//
// Nothing is written but under --out. The page is the one in --dist: run `npm run build` first.
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { launch } from './lib/browser.mjs'
import { serve } from './lib/server.mjs'
import { rel } from './lib/paths.mjs'

const KNOWN = ['part', 'sizes', 'dist', 'out', 'stills']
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

async function open(browser, url, [w, h], init) {
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)))
  if (init) await context.addInitScript(init)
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

async function main() {
  knownSwitches()
  const parts = opt('part', 'sweep,fresh,stills').split(',')
  const dist = path.resolve(opt('dist', rel('dist')))
  const out = path.resolve(opt('out', rel('out', 'loaderfit')))
  fs.mkdirSync(out, { recursive: true })
  const only = opt('sizes', '')
  const server = await serve({ dist })
  const browser = await launch({})
  const report = { dist, at: new Date().toISOString(), margin: 'max(8px, 0.03 of the glass\'s radius)' }
  let failed = 0
  try {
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
        const bad = worst(row, 'meet') + worst(row, 'near') + worst(row, 'clip') + worst(row, 'over') + (row.moved > 0.01 ? 1 : 0) + (row.base ? 0 : 1) + (size[0] >= 320 && size[1] >= 320 && (worst(row, 'lines') !== 1 || lineOf(row).includes(' gone ')) ? 1 : 0)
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
        console.log(`still ${lineOf(row)}`)
      }
      await context.close()
    }
  } finally {
    await browser.close()
    await server.close?.()
  }
  fs.writeFileSync(path.join(out, 'loaderfit.json'), JSON.stringify(report, null, 1))
  console.log(`${failed ? `FAILED: ${failed} windows` : 'all windows hold'}; written ${path.relative(process.cwd(), path.join(out, 'loaderfit.json'))}`)
  process.exit(failed ? 1 : 0)
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) await main()
